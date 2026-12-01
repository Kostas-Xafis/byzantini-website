/**
 * Newsletter subscription routes — moved out of the retired `Registrations`
 * group into `EmailSubscriptions` (paths unchanged, see
 * lib/api/routes/emailSubscriptions.ts).
 *
 * These are the flows behind the unsubscribe links in every sent email, so the
 * round trip (subscribe → token → validate → unsubscribe → validate) is covered
 * end to end. No route answers a token by email any more: the token is read from
 * the local dev database (the tests that need it are skipped without one).
 */
import { Random as R } from "@lib/random.ts";
import { type APIResponse } from "@lib/routes/index.client.ts";
import { afterAll, expect, test } from "bun:test";
import { z } from "astro/zod";
import { rawAPI } from "../rawAPI.ts";
import { withLocalDb } from "../localDb.ts";
import { expectBody, getJson, useTestAPI } from "../testHelpers.ts";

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

emailSubscriptionsTest();
