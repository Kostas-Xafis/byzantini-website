/**
 * Newsletter double opt-in (lib/newsletter/confirmation*.ts, migration 0017), no server needed: the statements the
 * routes run are executed on an in-memory SQLite built from migrations/, so the column defaults, the resend limit,
 * the expiry and the pruning are checked on the real schema. The routes themselves are covered by
 * tests/api/emailSubscriptions.test.ts.
 */
import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sha256Hex } from "@lib/auth/passwords";
import { CONFIRM_PAGE_PATH, CONFIRM_TTL_MS, confirmationUrl } from "@lib/newsletter/confirmation";
import { confirmSubscription, isConfirmable, requestSubscription, RESEND_AFTER_MS, type SubscriptionQuery } from "@lib/newsletter/confirmation.server";
import { trailingSlashRedirect } from "@utilities/trailingSlash";

const MIGRATIONS = path.resolve(import.meta.dir, "../../migrations");

function migratedDb(): Database {
	const db = new Database(":memory:");
	for (const file of readdirSync(MIGRATIONS)
		.filter((name) => name.endsWith(".sql"))
		.sort())
		db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
	return db;
}

type Row = {
	email: string;
	unsubscribe_token: string;
	confirmed: number;
	confirm_token: string | null;
	confirm_requested_at: number | null;
	confirmed_at: number | null;
};

let db: Database;
let query: SubscriptionQuery;
const rows = () => db.query("SELECT * FROM email_subscriptions ORDER BY email").all() as Row[];
const rowOf = (email: string) => db.query("SELECT * FROM email_subscriptions WHERE email = ?").get(email) as Row | null;
/** The registration form's insert (Pupils.post), unchanged by 0017. */
const formInsert = (email: string) => db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES (?, ?)", [email, "form-token"]);

const T0 = Date.UTC(2026, 11, 1, 10);
const NEW = "family@example.com";

beforeEach(() => {
	db = migratedDb();
	query = async (sql, args) => db.query(sql).all(...(args as never[]));
});

describe("migration 0017", () => {
	test("rows already stored stay confirmed", () => {
		const fresh = new Database(":memory:");
		const files = readdirSync(MIGRATIONS)
			.filter((name) => name.endsWith(".sql"))
			.sort();
		for (const file of files.filter((name) => name < "0017")) fresh.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
		fresh.run("INSERT INTO email_subscriptions (email, unsubscribe_token, unrelated) VALUES ('old@example.com', 'tok', 1)");
		for (const file of files.filter((name) => name >= "0017")) fresh.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
		expect(fresh.query("SELECT confirmed, confirm_token, confirmed_at FROM email_subscriptions").get()).toEqual({
			confirmed: 1,
			confirm_token: null,
			confirmed_at: null,
		});
	});

	test("the registration form's insert, unchanged, writes a confirmed row", () => {
		formInsert(NEW);
		expect(rowOf(NEW)).toMatchObject({ confirmed: 1, confirm_token: null, confirm_requested_at: null });
	});
});

describe("requestSubscription", () => {
	test("a new address is stored unconfirmed with the hash of the link it is sent, never the link", async () => {
		const token = await requestSubscription(query, NEW, T0);
		expect(token).toBeString();
		expect(token!.length).toBeGreaterThanOrEqual(40);
		const row = rowOf(NEW)!;
		expect(row).toMatchObject({ confirmed: 0, confirm_requested_at: T0, confirmed_at: null });
		expect(row.confirm_token).toBe(await sha256Hex(token!));
		expect(JSON.stringify(rows())).not.toContain(token!);
		expect(row.unsubscribe_token.length).toBe(16);
	});

	test("asking again within the resend limit sends nothing and keeps the first link", async () => {
		const first = await requestSubscription(query, NEW, T0);
		expect(await requestSubscription(query, NEW, T0 + RESEND_AFTER_MS - 1)).toBeNull();
		expect(rowOf(NEW)!.confirm_token).toBe(await sha256Hex(first!));
		expect(rows()).toHaveLength(1);
	});

	test("after the limit an unconfirmed address gets a new link and the old one dies", async () => {
		const first = (await requestSubscription(query, NEW, T0))!;
		const later = T0 + RESEND_AFTER_MS;
		const second = (await requestSubscription(query, NEW, later))!;
		expect(second).not.toBe(first);
		expect(rowOf(NEW)).toMatchObject({ confirmed: 0, confirm_requested_at: later });
		expect(await confirmSubscription(query, first, later)).toBe(false);
		expect(await confirmSubscription(query, second, later)).toBe(true);
	});

	test("a confirmed address gets nothing new and stays confirmed", async () => {
		const token = (await requestSubscription(query, NEW, T0))!;
		await confirmSubscription(query, token, T0 + 1000);
		const before = rowOf(NEW);
		expect(await requestSubscription(query, NEW, T0 + 2 * CONFIRM_TTL_MS)).toBeNull();
		expect(rowOf(NEW)).toEqual(before);
	});

	test("an address on the list from the registration form, or stored with other capitals, gets nothing", async () => {
		formInsert(NEW);
		db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES ('Old.Family@Example.com', 'legacy')");
		expect(await requestSubscription(query, NEW, T0)).toBeNull();
		expect(await requestSubscription(query, "old.family@example.com", T0)).toBeNull();
		expect(rows().map((row) => [row.email, row.confirmed])).toEqual([
			["Old.Family@Example.com", 1],
			[NEW, 1],
		]);
	});

	test("expired sign-ups are pruned on the next sign-up; confirmed rows and fresh sign-ups stay", async () => {
		formInsert("form@example.com");
		await requestSubscription(query, "stale@example.com", T0);
		const fresh = T0 + CONFIRM_TTL_MS;
		await requestSubscription(query, "fresh@example.com", fresh);
		await requestSubscription(query, "other@example.com", fresh + 1);
		expect(rows().map((row) => row.email)).toEqual(["form@example.com", "fresh@example.com", "other@example.com"]);
	});

	test("an expired sign-up of the same address starts over as a new one", async () => {
		const first = (await requestSubscription(query, NEW, T0))!;
		const again = (await requestSubscription(query, NEW, T0 + CONFIRM_TTL_MS + 1))!;
		expect(again).not.toBe(first);
		expect(rowOf(NEW)).toMatchObject({ confirmed: 0, confirm_requested_at: T0 + CONFIRM_TTL_MS + 1 });
	});
});

describe("confirming", () => {
	test("the link confirms once and records when", async () => {
		const token = (await requestSubscription(query, NEW, T0))!;
		expect(await isConfirmable(query, token, T0 + 1)).toBe(true);
		expect(await confirmSubscription(query, token, T0 + 5)).toBe(true);
		expect(rowOf(NEW)).toMatchObject({ confirmed: 1, confirm_token: null, confirmed_at: T0 + 5 });
		// Used: the same link no longer works (the page shows the friendly message).
		expect(await isConfirmable(query, token, T0 + 6)).toBe(false);
		expect(await confirmSubscription(query, token, T0 + 6)).toBe(false);
	});

	test("an expired link does not confirm", async () => {
		const token = (await requestSubscription(query, NEW, T0))!;
		expect(await isConfirmable(query, token, T0 + CONFIRM_TTL_MS)).toBe(true);
		expect(await isConfirmable(query, token, T0 + CONFIRM_TTL_MS + 1)).toBe(false);
		expect(await confirmSubscription(query, token, T0 + CONFIRM_TTL_MS + 1)).toBe(false);
		expect(rowOf(NEW)!.confirmed).toBe(0);
	});

	test("an unknown link, or the unsubscribe token, confirms nothing", async () => {
		await requestSubscription(query, NEW, T0);
		for (const garbage of ["nope", "x".repeat(43), rowOf(NEW)!.unsubscribe_token, rowOf(NEW)!.confirm_token!]) {
			expect(await isConfirmable(query, garbage, T0 + 1)).toBe(false);
			expect(await confirmSubscription(query, garbage, T0 + 1)).toBe(false);
		}
		expect(rowOf(NEW)!.confirmed).toBe(0);
	});
});

describe("the link", () => {
	test("opens the public confirmation page, which already ends with a slash", () => {
		const url = confirmationUrl("https://musicschool-metamorfosi.gr", "aB3");
		expect(url).toBe("https://musicschool-metamorfosi.gr/subscriptions/confirm/?token=aB3");
		expect(trailingSlashRedirect("GET", new URL(url))).toBeNull();
		// Typed without the slash, it still arrives with its token.
		expect(trailingSlashRedirect("GET", new URL("https://musicschool-metamorfosi.gr/subscriptions/confirm?token=aB3"))).toBe(
			`https://musicschool-metamorfosi.gr${CONFIRM_PAGE_PATH}?token=aB3`,
		);
	});
});
