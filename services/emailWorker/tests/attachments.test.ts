/** `POST /` with a file (the site's `Documents.email`): it reaches MailerSend as sent, and a malformed one sends nothing. */
import { afterEach, beforeEach, expect, test } from "bun:test";
import worker, { type Env } from "../src/index";

const realFetch = globalThis.fetch;
let sent: any[] = [];
beforeEach(() => {
	sent = [];
	globalThis.fetch = (async (url: string, init: RequestInit) => {
		expect(url).toBe("https://api.mailersend.com/v1/email");
		sent.push(JSON.parse(init.body as string));
		return new Response(null, { status: 202 });
	}) as unknown as typeof fetch;
});
afterEach(() => void (globalThis.fetch = realFetch));

const env = (extra: Partial<Env> = {}) =>
	({
		SERVICE_AUTH_TOKEN: "token",
		MAILERSEND_API_KEY: "key",
		DRY_RUN: "false",
		BUCKET: { get: async () => ({ text: async () => "<p>{{student}}{{message}}</p>" }) },
		...extra,
	}) as unknown as Env;

const post = (body: object, on = env()) =>
	worker.fetch(
		new Request("https://email-service.internal/", {
			method: "POST",
			body: JSON.stringify({
				authToken: "token",
				to: "student@example.com",
				subject: "Βεβαίωση σπουδών",
				htmlTemplateName: "documents/vevaiosi_spoudon.html",
				templateData: { student: "Μαθητής Δοκιμαστικός", message: "" },
				...body,
			}),
		}) as Parameters<typeof worker.fetch>[0],
		on,
	);
const file = { filename: "Βεβαίωση σπουδών, Μαθητής Δοκιμαστικός.pdf", content: btoa("%PDF-1.7") };

test("the file goes out with the email, and the answer says it really left", async () => {
	const response = await post({ attachments: [file] });
	expect(response.status).toBe(200);
	expect(response.headers.get("X-Dry-Run")).toBe("0");
	expect(sent).toHaveLength(1);
	expect(sent[0]).toMatchObject({ html: "<p>Μαθητής Δοκιμαστικός</p>", attachments: [{ ...file, disposition: "attachment" }] });
});

test("without a file the email is as before", async () => {
	expect((await post({})).status).toBe(200);
	expect(sent[0]).not.toHaveProperty("attachments");
});

test("a dry run says so and sends nothing", async () => {
	for (const response of [await post({ attachments: [file], dryRun: true }), await post({ attachments: [file] }, env({ DRY_RUN: undefined }))]) {
		expect(response.status).toBe(200);
		expect(response.headers.get("X-Dry-Run")).toBe("1");
	}
	expect(sent).toHaveLength(0);
});

test("a malformed file fails the send: an email never leaves without its document", async () => {
	for (const attachments of [
		"x",
		[{}],
		[{ ...file, content: "" }],
		[{ ...file, content: "not base64!" }],
		[{ ...file, filename: " " }],
		[{ ...file, content: "A".repeat(15_000_004) }],
	])
		expect((await post({ attachments })).status).toBe(400);
	expect(sent).toHaveLength(0);
});

test("a path in the file's name is flattened", async () => {
	await post({ attachments: [{ ...file, filename: "../../a\\b.pdf" }] });
	expect(sent[0].attachments[0].filename).toBe(".. .. a b.pdf");
});
