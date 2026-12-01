/**
 * Newsletter subscription routes — moved out of the retired `Registrations`
 * group into `EmailSubscriptions` (paths unchanged, see
 * lib/api/routes/emailSubscriptions.ts).
 *
 * These are the flows behind the unsubscribe links in every sent email, so the
 * round trip (subscribe → token → validate → unsubscribe → validate) is covered
 * end to end. No route answers a token by email any more: the token is read from
 * the local dev database (the tests that need it are skipped without one).
 *
 * Double opt-in (migration 0017): a sign-up is stored unconfirmed until the link
 * emailed to the address is opened. The tests cannot read that email and the
 * database keeps only the link's SHA-256, so they plant the hash of a link of
 * their own on the row (as the email would carry it) and confirm with that.
 * The unsubscribe round trip above runs on an unconfirmed row: unsubscribing
 * works confirmed or not.
 */
import { sha256Hex } from "@lib/auth/passwords.ts";
import { CONFIRM_PAGE_PATH, CONFIRM_TTL_MS } from "@lib/newsletter/confirmation.ts";
import { RESEND_AFTER_MS } from "@lib/newsletter/confirmation.server.ts";
import { Random as R } from "@lib/random.ts";
import { type APIResponse } from "@lib/routes/index.client.ts";
import { afterAll, expect, test } from "bun:test";
import { z } from "astro/zod";
import { rawAPI } from "../rawAPI.ts";
import { withLocalDb } from "../localDb.ts";
import { expectBody, getJson, testEnv, useTestAPI } from "../testHelpers.ts";

/** Every stored row of an address, whatever its capitals; null without the local dev database. */
const rowsOf = (email: string) =>
	withLocalDb(
		(db) =>
			db.query("SELECT email, unsubscribe_token FROM email_subscriptions WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) ORDER BY email").all(email) as {
				email: string;
				unsubscribe_token: string;
			}[],
	);

function emailSubscriptionsTest() {
	const email = `subscriptions.test.${R.hex(6)}@example.com`;
	const mixedCase = `Subscriptions.Test.${R.hex(6)}@Example.com`;
	let token = "";

	afterAll(() => {
		for (const address of [email, mixedCase])
			withLocalDb((db) => db.run("DELETE FROM email_subscriptions WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))", [address]));
	});

	test("--email-subscriptions-- #1 subscribe is public", async () => {
		const res = await useTestAPI("EmailSubscriptions.emailSubscribe", { RequestObject: { email } }, false);
		const json = await getJson<APIResponse["EmailSubscriptions.emailSubscribe"]>(res);
		expectBody(json, z.object({ subscribed: z.boolean() }));
		expect(json.data.subscribed).toBe(true);
	});

	test("--email-subscriptions-- #2 subscribing again answers the same and stores one row", async () => {
		const res = await useTestAPI("EmailSubscriptions.emailSubscribe", { RequestObject: { email: ` ${email.toUpperCase()} ` } }, false);
		expect(res.status).toBe(200);
		expect((await getJson<APIResponse["EmailSubscriptions.emailSubscribe"]>(res)).data.subscribed).toBe(true);
		const rows = rowsOf(email);
		if (!rows) return; // local dev DB not reachable from the tests
		expect(rows.map((row) => row.email)).toEqual([email]);
		token = rows[0].unsubscribe_token;
		expect(token.length).toBeGreaterThan(0);
	});

	test("--email-subscriptions-- #3 subscribe refuses what is not an email address", async () => {
		for (const bad of ["", "not-an-email", "a@", "<script>@x"])
			expect((await rawAPI("POST", "/registrations/email-subscribe", { email: bad })).status).toBe(400);
	});

	test("--email-subscriptions-- #4 no route answers the token of an address", async () => {
		expect((await rawAPI("POST", "/registrations/email-subscribe/token", { email })).status).toBe(404);
	});

	test("--email-subscriptions-- #5 an address is stored trimmed and in lower case", async () => {
		await getJson(await useTestAPI("EmailSubscriptions.emailSubscribe", { RequestObject: { email: `  ${mixedCase}  ` } }, false));
		const rows = rowsOf(mixedCase);
		if (!rows) return;
		expect(rows.map((row) => row.email)).toEqual([mixedCase.toLowerCase()]);
	});

	test("--email-subscriptions-- #6 validate accepts a real token", async () => {
		if (!token) return;
		const res = await useTestAPI("EmailSubscriptions.emailUnsubscribeValidate", { RequestObject: { token } }, false);
		const json = await getJson<APIResponse["EmailSubscriptions.emailUnsubscribeValidate"]>(res);
		expectBody(json, z.object({ isValid: z.boolean() }));
		expect(json.data.isValid).toBe(true);
	});

	test("--email-subscriptions-- #7 unsubscribe removes every spelling of the address", async () => {
		if (!token) return;
		// An older row of the same address with other capitals (stored before addresses were lower-cased).
		withLocalDb((db) => db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES (?, ?)", [email.toUpperCase(), R.link(16)]));
		expect(rowsOf(email)?.length).toBe(2);

		const res = await useTestAPI("EmailSubscriptions.emailUnsubscribe", { RequestObject: { token } }, false);
		const json = await getJson<APIResponse["EmailSubscriptions.emailUnsubscribe"]>(res);
		expectBody(json, z.object({ isValid: z.boolean() }));
		expect(json.data.isValid).toBe(true);
		expect(rowsOf(email)).toEqual([]);
	});

	test("--email-subscriptions-- #8 validate rejects the consumed token", async () => {
		if (!token) return;
		const res = await useTestAPI("EmailSubscriptions.emailUnsubscribeValidate", { RequestObject: { token } }, false);
		const json = await getJson<APIResponse["EmailSubscriptions.emailUnsubscribeValidate"]>(res);
		expectBody(json, z.object({ isValid: z.boolean() }));
		expect(json.data.isValid).toBe(false);
	});

	test("--email-subscriptions-- #9 unsubscribe with an unknown token is a no-op", async () => {
		const res = await useTestAPI("EmailSubscriptions.emailUnsubscribe", { RequestObject: { token: `nope-${R.hex(8)}` } }, false);
		const json = await getJson<APIResponse["EmailSubscriptions.emailUnsubscribe"]>(res);
		expectBody(json, z.object({ isValid: z.boolean() }));
		expect(json.data.isValid).toBe(false);
	});
}

type ConfirmRow = { email: string; confirmed: number; confirm_token: string | null; confirm_requested_at: number | null; confirmed_at: number | null };

/** The stored row of an address; null without the local dev database, undefined when there is none. */
const confirmRowOf = (email: string) =>
	withLocalDb(
		(db) =>
			(db
				.query("SELECT email, confirmed, confirm_token, confirm_requested_at, confirmed_at FROM email_subscriptions WHERE email = ?")
				.get(email) as ConfirmRow | null) ?? undefined,
	);

/** Plants the hash of a known link on the row, as if it were the link the confirmation email carried. */
async function plantLink(email: string, requestedAt = Date.now()) {
	const link = R.link(43);
	const hash = await sha256Hex(link);
	withLocalDb((db) => db.run("UPDATE email_subscriptions SET confirm_token = ?, confirm_requested_at = ? WHERE email = ?", [hash, requestedAt, email]));
	return link;
}

const subscribe = async (email: string) => {
	const res = await useTestAPI("EmailSubscriptions.emailSubscribe", { RequestObject: { email } }, false);
	expect(res.status).toBe(200);
	const json = await getJson<APIResponse["EmailSubscriptions.emailSubscribe"]>(res);
	expectBody(json, z.object({ subscribed: z.boolean() }));
	return json.data;
};
const confirm = async (token: string) =>
	(await getJson<APIResponse["EmailSubscriptions.emailConfirm"]>(await useTestAPI("EmailSubscriptions.emailConfirm", { RequestObject: { token } }, false)))
		.data.confirmed;
const confirmable = async (token: string) =>
	(
		await getJson<APIResponse["EmailSubscriptions.emailConfirmValidate"]>(
			await useTestAPI("EmailSubscriptions.emailConfirmValidate", { RequestObject: { token } }, false),
		)
	).data.isValid;

const pageBase = (testEnv.VITE_URL ?? "http://localhost:4321/").replace(/\/+$/, "");
const page = (pathAndQuery: string, init: RequestInit = {}) => fetch(pageBase + pathAndQuery, { redirect: "manual", ...init });

function newsletterConfirmTest() {
	const email = `subscriptions.test.${R.hex(6)}@example.com`;
	const expired = `subscriptions.test.${R.hex(6)}@example.com`;
	const sameAnswer = { subscribed: true };

	afterAll(() => {
		for (const address of [email, expired]) withLocalDb((db) => db.run("DELETE FROM email_subscriptions WHERE LOWER(TRIM(email)) = ?", [address]));
	});

	test("--newsletter-confirm-- #1 a new address is stored unconfirmed, with a link hash, and the same answer", async () => {
		expect(await subscribe(email)).toEqual(sameAnswer);
		const row = confirmRowOf(email);
		if (row === null) return; // local dev DB not reachable from the tests
		expect(row).toMatchObject({ confirmed: 0, confirmed_at: null });
		expect(row!.confirm_token).toMatch(/^[0-9a-f]{64}$/);
		expect(Date.now() - row!.confirm_requested_at!).toBeLessThan(60_000);
	});

	test("--newsletter-confirm-- #2 asking again soon sends no new link; later a new one replaces it", async () => {
		const before = confirmRowOf(email);
		if (!before) return;
		expect(await subscribe(email.toUpperCase())).toEqual(sameAnswer);
		expect(confirmRowOf(email)!.confirm_token).toBe(before.confirm_token);

		const old = await plantLink(email, Date.now() - RESEND_AFTER_MS - 1000);
		expect(await subscribe(email)).toEqual(sameAnswer);
		const renewed = confirmRowOf(email)!;
		expect(renewed.confirm_token).not.toBe(await sha256Hex(old));
		expect(renewed.confirmed).toBe(0);
		expect(await confirmable(old)).toBe(false);
	});

	test("--newsletter-confirm-- #3 the confirmation page shows the button for a live link and the friendly message otherwise", async () => {
		if (!confirmRowOf(email)) return;
		const link = await plantLink(email);
		const live = await page(`${CONFIRM_PAGE_PATH}?token=${link}`);
		expect(live.status).toBe(200);
		expect(live.headers.get("cache-control")).toBe("no-store");
		// Never `no-referrer`: browsers then send `Origin: null` with the button's POST and the cross-site form check
		// answers 403 (#4 sets Origin by hand, so only this catches it). `same-origin` keeps the token off other sites.
		expect(live.headers.get("referrer-policy")).toBe("same-origin");
		const html = await live.text();
		// The button's form carries the link.
		expect(html).toContain(`name="token" value="${link}"`);
		expect(html).toMatch(/<meta[^>]*name="robots"[^>]*content="noindex/);
		expect(html).not.toContain("Ο σύνδεσμος δεν ισχύει");

		for (const bad of [`${CONFIRM_PAGE_PATH}?token=nope-${R.hex(8)}`, CONFIRM_PAGE_PATH, `${CONFIRM_PAGE_PATH}?token=${"x".repeat(300)}`]) {
			const res = await page(bad);
			expect(res.status).toBe(200);
			const body = await res.text();
			expect(body).toContain("Ο σύνδεσμος δεν ισχύει");
			expect(body).not.toContain('name="token"');
		}
		// Typed without the slash: 301 to the page, token kept.
		const noSlash = await page(`/subscriptions/confirm?token=${link}`);
		expect(noSlash.status).toBe(301);
		expect(noSlash.headers.get("location")).toBe(`${pageBase}${CONFIRM_PAGE_PATH}?token=${link}`);
		// Opening the page confirmed nothing: only the button does.
		expect(confirmRowOf(email)!.confirmed).toBe(0);
	});

	test("--newsletter-confirm-- #4 the page's button confirms; the used link then shows the friendly message", async () => {
		if (!confirmRowOf(email)) return;
		const link = await plantLink(email);
		const res = await page(CONFIRM_PAGE_PATH, {
			method: "POST",
			headers: { Origin: pageBase, "Content-Type": "application/x-www-form-urlencoded" },
			body: new URLSearchParams({ token: link }).toString(),
		});
		expect(res.status).toBe(303);
		expect(res.headers.get("location")).toBe(`${CONFIRM_PAGE_PATH}?confirmed=1`);
		const row = confirmRowOf(email)!;
		expect(row).toMatchObject({ confirmed: 1, confirm_token: null });
		expect(row.confirmed_at).toBeNumber();

		expect(await (await page(`${CONFIRM_PAGE_PATH}?confirmed=1`)).text()).toContain("Η εγγραφή σας επιβεβαιώθηκε");
		expect(await confirmable(link)).toBe(false);
		expect(await confirm(link)).toBe(false);
		expect(await (await page(`${CONFIRM_PAGE_PATH}?token=${link}`)).text()).toContain("Ο σύνδεσμος δεν ισχύει");
	});

	test("--newsletter-confirm-- #5 a confirmed address subscribing again gets the same answer and stays confirmed", async () => {
		const before = confirmRowOf(email);
		if (!before) return;
		expect(await subscribe(email)).toEqual(sameAnswer);
		expect(confirmRowOf(email)).toEqual(before);
	});

	test("--newsletter-confirm-- #6 the route confirms a live link once, and never an expired or unknown one", async () => {
		expect(await subscribe(expired)).toEqual(sameAnswer);
		if (!confirmRowOf(expired)) return;
		const stale = await plantLink(expired, Date.now() - CONFIRM_TTL_MS - 60_000);
		expect(await confirmable(stale)).toBe(false);
		expect(await confirm(stale)).toBe(false);
		expect(confirmRowOf(expired)!.confirmed).toBe(0);

		const live = await plantLink(expired);
		expect(await confirmable(live)).toBe(true);
		expect(await confirm(live)).toBe(true);
		expect(await confirm(live)).toBe(false);
		expect(confirmRowOf(expired)!.confirmed).toBe(1);
	});

	test("--newsletter-confirm-- #7 garbage links confirm nothing; an empty one is a bad request", async () => {
		expect(await confirm(`nope-${R.hex(16)}`)).toBe(false);
		expect(await confirmable(`nope-${R.hex(16)}`)).toBe(false);
		expect((await rawAPI("POST", "/registrations/email-confirm", { token: "" })).status).toBe(400);
		expect((await rawAPI("POST", "/registrations/email-confirm", {})).status).toBe(400);
	});

	test("--newsletter-confirm-- #8 an unsubscribe link works on a confirmed row too", async () => {
		const token = withLocalDb(
			(db) =>
				(db.query("SELECT unsubscribe_token FROM email_subscriptions WHERE email = ?").get(expired) as { unsubscribe_token: string } | null)
					?.unsubscribe_token,
		);
		if (!token) return;
		const res = await useTestAPI("EmailSubscriptions.emailUnsubscribe", { RequestObject: { token } }, false);
		expect((await getJson<APIResponse["EmailSubscriptions.emailUnsubscribe"]>(res)).data.isValid).toBe(true);
		expect(confirmRowOf(expired)).toBeUndefined();
	});
}

emailSubscriptionsTest();
newsletterConfirmTest();
