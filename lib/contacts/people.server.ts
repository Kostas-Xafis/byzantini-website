import {
	CLIENT_DATA_KEY,
	OWN_EMAILS_KEY,
	OWN_PHONES_KEY,
	phoneKey,
	phoneKeys,
	type DesiredContact,
	type ExistingContact,
	type GroupKey,
	type OwnParts,
} from "./plan";

/**
 * Google People API (contacts of the connected school account) — server-only, plain `fetch` with the access
 * token from lib/contacts/link.server.ts. Only what the sync needs: list contacts and labels, create labels,
 * and batch create / update / delete contacts (Google's batch limits: 200, 200 and 500 per call).
 *
 * Google asks for writes of one account to be sent one after the other; the sync does that. 429/503 answers
 * are retried with a short backoff.
 */

const API = "https://people.googleapis.com/v1";
const PERSON_FIELDS = "names,phoneNumbers,emailAddresses,biographies,memberships,clientData,metadata";
const UPDATE_FIELDS = "names,phoneNumbers,emailAddresses,biographies,memberships,clientData";
export const MY_CONTACTS = "contactGroups/myContacts";

export class PeopleAPIError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
		this.name = "PeopleAPIError";
	}
}

export type Person = {
	resourceName?: string;
	etag?: string;
	names?: { givenName?: string; familyName?: string; displayName?: string; metadata?: { primary?: boolean } }[];
	phoneNumbers?: { value?: string; canonicalForm?: string; type?: string }[];
	emailAddresses?: { value?: string }[];
	biographies?: { value?: string; contentType?: string }[];
	memberships?: { contactGroupMembership?: { contactGroupResourceName?: string } }[];
	clientData?: { key?: string; value?: string }[];
};

export type ContactGroup = { resourceName: string; name: string; groupType?: string; memberCount?: number };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		const res = await fetch(`${API}${path}`, {
			...init,
			headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
		});
		if (res.ok) return (res.status === 204 ? {} : await res.json()) as T;
		if ((res.status === 429 || res.status === 503) && attempt < 3) {
			await sleep(1000 * 2 ** attempt);
			continue;
		}
		const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
		throw new PeopleAPIError(res.status, body?.error?.message ?? `People API ${res.status}`);
	}
}

/** Every contact of the account, as the raw API objects (also what the backup stores). */
export async function listPeople(token: string): Promise<Person[]> {
	const people: Person[] = [];
	let pageToken = "";
	do {
		const query = new URLSearchParams({ personFields: PERSON_FIELDS, pageSize: "1000", sortOrder: "FIRST_NAME_ASCENDING" });
		if (pageToken) query.set("pageToken", pageToken);
		const page = await call<{ connections?: Person[]; nextPageToken?: string }>(token, `/people/me/connections?${query}`);
		people.push(...(page.connections ?? []));
		pageToken = page.nextPageToken ?? "";
	} while (pageToken);
	return people;
}

type PhoneNumber = NonNullable<Person["phoneNumbers"]>[number];

/** The phone keys of one number field. Earlier imports put two numbers in one field («6912345678-6987654321», the same one twice…). */
function keysOf(phone: PhoneNumber): string[] {
	const canonical = phoneKey(phone.canonicalForm);
	return canonical ? [canonical] : phoneKeys(phone.value);
}

const clientList = (person: Person, key: string) =>
	(person.clientData?.find((d) => d.key === key)?.value ?? "")
		.split(",")
		.map((v) => v.trim())
		.filter(Boolean);

/** A raw contact, reduced for `planContacts`. */
export function toExisting(person: Person): ExistingContact {
	const name = person.names?.find((n) => n.metadata?.primary) ?? person.names?.[0];
	let unparsedPhones = 0;
	const phones = new Map<string, "mobile" | "home">();
	for (const phone of person.phoneNumbers ?? []) {
		const keys = keysOf(phone);
		if (!keys.length) unparsedPhones++;
		for (const key of keys) if (!phones.has(key)) phones.set(key, phone.type === "home" ? "home" : "mobile");
	}
	const note = person.biographies?.[0]?.value ?? "";
	return {
		resourceName: person.resourceName ?? "",
		etag: person.etag ?? "",
		displayName: name?.displayName ?? "",
		givenName: name?.givenName ?? "",
		familyName: name?.familyName ?? "",
		phones: [...phones].map(([key, type]) => ({ key, type })),
		unparsedPhones,
		emails: [...new Set((person.emailAddresses ?? []).map((e) => (e.value ?? "").trim().toLowerCase()).filter(Boolean))],
		note: note.replace(/\r\n/g, "\n"),
		groups: (person.memberships ?? []).map((m) => m.contactGroupMembership?.contactGroupResourceName ?? "").filter(Boolean),
		managedKey: person.clientData?.find((d) => d.key === CLIENT_DATA_KEY)?.value ?? null,
		ownPhones: clientList(person, OWN_PHONES_KEY),
		ownEmails: clientList(person, OWN_EMAILS_KEY),
	};
}

/**
 * The number fields an update keeps as the card has them: the card's own numbers (`own.phones`, with their
 * label as it is) and any field that does not parse. A field holding both one of the register's numbers and
 * one of the card's own keeps only the card's own, as its own field (the register's is written anyway).
 */
export function keptPhoneNumbers(person: Person, own: Pick<OwnParts, "phones">): PhoneNumber[] {
	const ownKeys = new Set(own.phones);
	const kept: PhoneNumber[] = [];
	const done = new Set<string>();
	for (const phone of person.phoneNumbers ?? []) {
		const keys = keysOf(phone);
		const mine = keys.filter((key) => ownKeys.has(key) && !done.has(key));
		if (keys.length && !mine.length) continue;
		if (!keys.length || mine.length === keys.length) kept.push({ value: phone.value, type: phone.type });
		else kept.push(...mine.map((value) => ({ value, type: phone.type })));
		for (const key of mine) done.add(key);
	}
	return kept;
}

export async function listGroups(token: string): Promise<ContactGroup[]> {
	const page = await call<{ contactGroups?: ContactGroup[] }>(token, `/contactGroups?pageSize=1000&groupFields=name,groupType,memberCount`);
	return page.contactGroups ?? [];
}

export async function createGroup(token: string, name: string): Promise<ContactGroup> {
	return call<ContactGroup>(token, `/contactGroups`, { method: "POST", body: JSON.stringify({ contactGroup: { name } }) });
}

/**
 * The People API body of a desired contact. `keepGroups`: memberships to keep (labels the school added, starred…).
 * `own`: what the card keeps of its own (already in `desired`); `keepPhones`: its number fields to keep as they are.
 */
export function personBody(
	desired: DesiredContact,
	groupIds: Record<GroupKey, string>,
	keepGroups: string[] = [],
	own: Pick<OwnParts, "phones" | "emails"> = { phones: [], emails: [] },
	keepPhones: PhoneNumber[] = [],
): Person {
	const groups = new Set([MY_CONTACTS, ...keepGroups, ...desired.groups.map((g) => groupIds[g])]);
	const clientData = [{ key: CLIENT_DATA_KEY, value: desired.key }];
	if (own.phones.length) clientData.push({ key: OWN_PHONES_KEY, value: own.phones.join(",") });
	if (own.emails.length) clientData.push({ key: OWN_EMAILS_KEY, value: own.emails.join(",") });
	return {
		names: [{ givenName: desired.givenName, familyName: desired.familyName }],
		phoneNumbers: [...desired.phones.filter((p) => !own.phones.includes(p.key)).map((p) => ({ value: p.key, type: p.type })), ...keepPhones],
		emailAddresses: desired.emails.map((value) => ({ value })),
		biographies: [{ value: desired.note, contentType: "TEXT_PLAIN" }],
		memberships: [...groups].map((contactGroupResourceName) => ({ contactGroupMembership: { contactGroupResourceName } })),
		clientData,
	};
}

const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, i * size + size));

export async function batchCreate(token: string, contacts: DesiredContact[], groupIds: Record<GroupKey, string>) {
	let done = 0;
	for (const batch of chunks(contacts, 200)) {
		await call(token, `/people:batchCreateContacts`, {
			method: "POST",
			body: JSON.stringify({ contacts: batch.map((c) => ({ contactPerson: personBody(c, groupIds) })), readMask: "names" }),
		});
		done += batch.length;
	}
	return done;
}

export type UpdateItem = {
	resourceName: string;
	etag: string;
	desired: DesiredContact;
	keepGroups: string[];
	own: Pick<OwnParts, "phones" | "emails">;
	keepPhones: PhoneNumber[];
};

export async function batchUpdate(token: string, items: UpdateItem[], groupIds: Record<GroupKey, string>) {
	let done = 0;
	for (const batch of chunks(items, 200)) {
		const contacts = Object.fromEntries(
			batch.map((item) => [item.resourceName, { ...personBody(item.desired, groupIds, item.keepGroups, item.own, item.keepPhones), etag: item.etag }]),
		);
		await call(token, `/people:batchUpdateContacts`, {
			method: "POST",
			body: JSON.stringify({ contacts, updateMask: UPDATE_FIELDS, readMask: "names" }),
		});
		done += batch.length;
	}
	return done;
}

export async function batchDelete(token: string, resourceNames: string[]) {
	let done = 0;
	for (const batch of chunks(resourceNames, 500)) {
		await call(token, `/people:batchDeleteContacts`, { method: "POST", body: JSON.stringify({ resourceNames: batch }) });
		done += batch.length;
	}
	return done;
}
