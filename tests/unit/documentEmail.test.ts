/**
 * «Αποστολή με email» of a student's document (lib/documents/email.ts, lib/api/routes/documents.ts): every kind has its
 * own built template with the placeholders the route fills, and the route sends the PDF it had made, to the address it
 * was given. The handler runs on an in-memory SQLite; the two workers are fakes. No dev server.
 */
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as environment from "@env/env";
import { getRoute } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import { setTestDatabase } from "@lib/db";
import { DOCUMENT_EMAILS, DOCUMENT_EMAIL_KINDS, documentFileName, documentMessage } from "@lib/documents/email";
import { FakeD1 } from "../fakeD1";

const TEMPLATES = path.resolve(import.meta.dir, "../../services/emailWorker/html_templates");
const REGISTRY = readFileSync(path.resolve(import.meta.dir, "../../services/emailWorker/render/index.tsx"), "utf8");

let db: FakeD1;
beforeEach(() => {
	db = new FakeD1();
	setTestDatabase(db.asD1());
	spyOn(environment, "getEnv").mockImplementation(() => ({ PDF_SERVICE_AUTH_TOKEN: "pdf", AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN: "mail" }) as never);
	db.sqlite.run(
		"INSERT INTO pupils (id, am, first_name, last_name, email, registration_url) VALUES (7, 12, 'Δοκιμαστικός', 'Μαθητής', ' test@example.com ', 'x')",
	);
	db.sqlite.run("INSERT INTO instruments (id, name, type, isInstrument) VALUES (900, 'Λαούτο', 'par', 1)");
});
afterEach(() => mock.restore());
afterAll(() => setTestDatabase(undefined));

const PDF = "%PDF-1.7 fake";
/** The two service bindings; `pdf` / `mail` replace an answer. */
function workers({ pdf, mail }: { pdf?: () => Response; mail?: () => Response } = {}) {
	const calls: { pdf: any[]; mail: any[] } = { pdf: [], mail: [] };
	const fake = (name: "pdf" | "mail", answer: () => Response) => ({
		fetch: async (_url: string, init: RequestInit) => {
			calls[name].push(JSON.parse(init.body as string));
			return answer();
		},
	});
	return {
		calls,
		env: {
			PDF_SERVICE: fake("pdf", pdf ?? (() => new Response(PDF, { headers: { "Content-Type": "application/pdf" } }))),
			EMAIL_SERVICE: fake("mail", mail ?? (() => new Response("Success", { headers: { "X-Dry-Run": "0" } }))),
		},
	};
}

const BODY = {
	kind: "degree",
	pupil_id: 7,
	class_id: 1,
	instrument_id: 900,
	school_year: "2025-2026",
	exam_kind: "diploma",
	title: "Δίπλωμα Λαούτο, Μαθητής Δοκιμαστικός",
	email: "someone@example.com",
	message: " Καλή συνέχεια. ",
	html: "<p>x</p>",
};
async function call(endpoint: "Documents.email" | "Documents.recipient", env: object, body?: object, params: object = {}) {
	const route = getRoute(endpoint) as unknown as APIServer;
	const request = new Request(`http://unit.test/api${route.path}`, { method: route.method });
	let response: Response;
	try {
		const parsed = route.schema ? await (route.schema as any).parseAsync(body) : undefined;
		response = await route.handler({ params, body: parsed, request, cookies: new ServerCookies(request), env } as never);
	} catch (error) {
		response = APIServer.errorResponse(error);
	}
	return { status: response.status, json: (await response.json()) as any };
}

test("every kind has its own template, declared and built, with the placeholders the route fills", () => {
	const names = DOCUMENT_EMAIL_KINDS.map((kind) => DOCUMENT_EMAILS[kind].template);
	expect(new Set(names).size).toBe(DOCUMENT_EMAIL_KINDS.length);
	for (const name of names) {
		expect(REGISTRY).toContain(`"${name}"`);
		expect(existsSync(path.join(TEMPLATES, name)), `${name} is not built (bun run templates:build)`).toBe(true);
		const html = readFileSync(path.join(TEMPLATES, name), "utf8");
		const used = new Set([...html.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]!));
		for (const key of ["student", "am", "department", "message"]) expect(used.has(key), `${name}: ${key}`).toBe(true);
		for (const key of used) expect(["student", "am", "department", "school_year", "exam", "message"]).toContain(key);
		expect(html).not.toContain("—");
	}
});

test("the PDF is attached to the kind's template and goes to the address given; a reply goes to the department", async () => {
	const { calls, env } = workers();
	expect(await call("Documents.email", env, BODY)).toEqual({ status: 200, json: { data: { dry_run: false } } });
	expect(calls.pdf).toEqual([{ type: "document", html: "<p>x</p>" }]);
	expect(calls.mail[0]).toMatchObject({
		to: "someone@example.com",
		subject: "Τίτλος σπουδών: Μαθητής Δοκιμαστικός",
		htmlTemplateName: "documents/titlos_spoudon.html",
		templateData: {
			student: "Μαθητής Δοκιμαστικός",
			am: 12,
			department: "Παραδοσιακή Μουσική · Λαούτο",
			school_year: "2025-2026",
			exam: "Δίπλωμα",
			message: "\n\nΚαλή συνέχεια.",
		},
		replyTo: { email: "music@inmm.gr" },
		attachments: [{ filename: "Δίπλωμα Λαούτο, Μαθητής Δοκιμαστικός.pdf", content: btoa(PDF) }],
	});
	await call("Documents.email", env, { ...BODY, kind: "study", class_id: 0, instrument_id: 0, school_year: "", exam_kind: undefined });
	expect(calls.mail[1]).toMatchObject({ templateData: { department: "Βυζαντινή Μουσική" }, replyTo: { email: "byzscholemousikhs@gmail.com" } });
});

test("no PDF, no email; a refused email is an error, a trial run says so", async () => {
	spyOn(console, "error").mockImplementation(() => {});
	const noPdf = workers({ pdf: () => new Response("limit", { status: 502 }) });
	expect((await call("Documents.email", noPdf.env, BODY)).status).toBe(502);
	expect(noPdf.calls.mail).toHaveLength(0);
	expect((await call("Documents.email", workers({ mail: () => new Response("Failed request", { status: 400 }) }).env, BODY)).status).toBe(502);
	const trial = await call("Documents.email", workers({ mail: () => new Response("Success", { headers: { "X-Dry-Run": "1" } }) }).env, BODY);
	expect(trial.json.data).toEqual({ dry_run: true });
});

test("refuses a bad address, an unknown kind or an unknown pupil before any PDF is made", async () => {
	const { calls, env } = workers();
	for (const bad of [{ email: "no-address" }, { kind: "letter" }, { html: "" }, { school_year: "2025" }])
		expect((await call("Documents.email", env, { ...BODY, ...bad })).status).toBe(400);
	expect((await call("Documents.email", env, { ...BODY, pupil_id: 99 })).status).toBe(404);
	expect(calls.pdf).toHaveLength(0);
});

test("the address offered is the one in the Μαθητολόγιο", async () => {
	expect((await call("Documents.recipient", {}, undefined, { id: 7 })).json.data).toEqual({ name: "Μαθητής Δοκιμαστικός", email: "test@example.com" });
	expect((await call("Documents.recipient", {}, undefined, { id: 99 })).status).toBe(404);
});

test("file names and messages", () => {
	expect(documentFileName("Βεβαίωση: α/β  γ")).toBe("Βεβαίωση α β γ.pdf");
	expect(documentFileName(" ? ")).toBe("Έγγραφο.pdf");
	expect(documentMessage("  ")).toBe("");
});
