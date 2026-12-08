/**
 * «Μαζικά email»: who a group reaches, the checks on the text, the rendered email, and the one-batch «send», on an
 * in-memory SQLite with every migration (tests/fakeD1.ts). The sending itself is tested in the emails worker.
 */
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { getRoute, type APIEndpointNames } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import * as sessions from "@lib/auth/sessions";
import { emptyGroup, type AudienceGroup, type StudentsGroup } from "@lib/campaigns/audience";
import { resolveAudience } from "@lib/campaigns/audience.server";
import { changedFacts, checkCampaign, wrongWeekdays } from "@lib/campaigns/checks";
import { diffWords } from "@lib/campaigns/diff";
import { renderCampaignHtml, renderCampaignText } from "@lib/campaigns/render";
import { setTestDatabase } from "@lib/db";
import { FakeD1 } from "../fakeD1";

let db: FakeD1;
beforeEach(() => {
	db = new FakeD1();
	setTestDatabase(db.asD1());
	spyOn(sessions, "resolveSession").mockImplementation(async () => ({ id: "s", userId: 1, email: "admin@example.com", role: "secretary" }) as never);
});
afterEach(() => mock.restore());
afterAll(() => setTestDatabase(undefined));

type Enrollment = { year: string; class_id?: number; class_year?: string; evaluation?: number; teacher?: number; instrument?: number };
function pupil(email: string, enrollments: Enrollment[], subscribed: 0 | 1 | null = 1) {
	const { lastInsertRowid } = db.run("INSERT INTO pupils (first_name, last_name, email) VALUES ('Α', 'Β', ?)", email);
	for (const e of enrollments)
		db.run(
			"INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, class_year, evaluation, teacher_id, instrument_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
			lastInsertRowid,
			e.year,
			e.class_id ?? 0,
			e.class_year ?? "",
			e.evaluation ?? 0,
			e.teacher ?? -1,
			e.instrument ?? 0,
		);
	if (subscribed !== null)
		db.run(
			"INSERT OR IGNORE INTO email_subscriptions (email, unsubscribe_token, confirmed) VALUES (?, ?, ?)",
			email.toLowerCase(),
			`t-${email}`.slice(0, 16),
			subscribed,
		);
}
const teacher = (email: string, { visible = 1, former = 0, classes = [0] } = {}) => {
	const { lastInsertRowid } = db.run("INSERT INTO teachers (fullname, email, visible, former) VALUES ('Κ', ?, ?, ?)", email, visible, former);
	for (const id of classes) db.run("INSERT INTO teacher_classes (teacher_id, class_id) VALUES (?, ?)", lastInsertRowid, id);
	return Number(lastInsertRowid);
};
const students = (patch: Partial<StudentsGroup> = {}): StudentsGroup => ({ ...emptyGroup.students("2026-2027"), ...patch });
const reached = async (...groups: AudienceGroup[]) => (await resolveAudience(groups)).recipients.map((r) => r.email).sort();

async function call(endpoint: APIEndpointNames, body?: unknown, params: Record<string, unknown> = {}) {
	const route = getRoute(endpoint) as unknown as APIServer;
	const parsed = route.schema ? await (route.schema as any).parseAsync(body) : body;
	const request = new Request(`http://unit.test/api${route.path}`, { method: route.method });
	let response: Response;
	try {
		response = await route.handler({ params, body: parsed, request, cookies: new ServerCookies(request), env: undefined } as never);
	} catch (error) {
		response = APIServer.errorResponse(error);
	}
	return { status: response.status, json: (await response.json()) as { data?: any; message?: string; error?: string } };
}

test("a students group: every choice must hold on the same enrollment, an empty one means all", async () => {
	pupil("byz3@example.com", [{ year: "2026-2027", class_year: "Γ' Έτος", teacher: 7 }]);
	pupil("placed@example.com", [{ year: "2026-2027", evaluation: 1 }]);
	pupil("violin@example.com", [{ year: "2026-2027", class_id: 1, class_year: "Α' Μέση", instrument: 4 }]);
	pupil("split@example.com", [
		{ year: "2025-2026", class_year: "Γ' Έτος" },
		{ year: "2026-2027", class_id: 2 },
	]);
	expect(await reached(students())).toHaveLength(4);
	expect(await reached(students({ years: [] }))).toHaveLength(4);
	expect(await reached(students({ departments: [{ class_id: 0, class_years: [] }] }))).toEqual(["byz3@example.com", "placed@example.com"]);
	expect(await reached(students({ departments: [{ class_id: 0, class_years: ["Γ' Έτος"] }] }))).toEqual(["byz3@example.com"]);
	expect(
		await reached(
			students({
				departments: [
					{ class_id: 0, class_years: ["Υπό Κατάταξη"] },
					{ class_id: 1, class_years: [] },
				],
			}),
		),
	).toEqual(["placed@example.com", "violin@example.com"]);
	expect(await reached(students({ teacher_ids: [7] }))).toEqual(["byz3@example.com"]);
	expect(await reached(students({ instrument_ids: [4] }))).toEqual(["violin@example.com"]);
	expect(await reached(students({ years: ["2025-2026"], not_enrolled_in: "2026-2027" }))).toEqual([]);
});

test("never an unsubscribed, unconfirmed, opted-out or staff address; a family address once", async () => {
	pupil("Family@Example.com", [{ year: "2026-2027" }]);
	pupil("family@example.com", [{ year: "2026-2027" }]);
	pupil("left@example.com", [{ year: "2026-2027" }], null);
	pupil("unconfirmed@example.com", [{ year: "2026-2027" }], 0);
	pupil("never@example.com", [{ year: "2026-2027" }]);
	pupil("teacher@example.com", [{ year: "2026-2027" }]);
	db.run("INSERT INTO email_optouts (email) VALUES ('Never@example.com')");
	teacher("Teacher@example.com");
	expect(await reached(students())).toEqual(["family@example.com"]);
	const both = await resolveAudience([students(), emptyGroup.teachers(), emptyGroup.newsletter()]);
	expect(both.counts).toEqual([1, 1, 1]);
	expect(both.recipients).toEqual([
		{ email: "family@example.com", kind: "list" },
		{ email: "Teacher@example.com", kind: "teacher" },
	]);
});

test("teachers: the current ones, by department; the newsletter without the recently enrolled", async () => {
	teacher("byz@example.com");
	teacher("trad@example.com", { classes: [1] });
	teacher("former@example.com", { visible: 0, former: 1 });
	expect(await reached(emptyGroup.teachers())).toEqual(["byz@example.com", "trad@example.com"]);
	expect(await reached({ ...emptyGroup.teachers(), class_ids: [1] })).toEqual(["trad@example.com"]);
	pupil("old@example.com", [{ year: "2019-2020" }]);
	pupil("now@example.com", [{ year: "2026-2027" }]);
	expect(await reached({ type: "newsletter", not_enrolled_since: "2024-2025" })).toEqual(["old@example.com"]);
});

test("weekdays that do not match their date", () => {
	const now = new Date("2026-12-08T12:00:00Z");
	expect(wrongWeekdays("την Κυριακή 20 Δεκεμβρίου και το ΣΑΒΒΑΤΟ 19/12/2026", now)).toEqual([]);
	expect(wrongWeekdays("την **Τετάρτη 3 Δεκεμβρίου**", now)).toEqual(["Η 3/12/2026 είναι Πέμπτη, όχι Τετάρτη."]);
	expect(wrongWeekdays("Δευτέρα 11 Ιανουαρίου, Παρασκευή 7 Μαΐου, Δευτέρα 1 Μαρτίου", now)).toEqual([]);
	expect(wrongWeekdays("Κυριακή 31/11", now)).toEqual(["Η ημερομηνία 31/11 δεν υπάρχει."]);
});

test("the other checks, and what the proofreading lost or made up", () => {
	const draft = { subject: "ΠΡΟΣΚΛΗΣΗ ΣΕ ΟΛΟΥΣ", body: "Δείτε το συνημμένο και πατήστε εδώ", button_label: "", button_url: "", images: 0, attachments: 0 };
	expect(checkCampaign(draft)).toHaveLength(3);
	expect(checkCampaign({ ...draft, subject: "Πρόσκληση", button_url: "https://a.gr", attachments: 1 })).toEqual([]);
	const before = "Στις 18:30, https://forms.gle/abc. Τηλ. 2102828048, a@b.gr";
	expect(changedFacts(before, "1. Στις **18:30** [εδώ](https://forms.gle/abc), τηλ. 2102828048, a@b.gr")).toEqual({ lost: [], added: [] });
	expect(changedFacts(before, "Στις 19:30 https://forms.gle/abd, 2102828048, a@b.gr")).toEqual({
		lost: ["https://forms.gle/abc", "18"],
		added: ["https://forms.gle/abd", "19"],
	});
});

test("the proofreading's changes: accents and layout pass, a lost or swapped word is marked", () => {
	const marked = (before: string, after: string) =>
		diffWords(before, after)
			.filter((part) => part.change !== "same")
			.map((part) => `${part.change === "added" ? "+" : "-"}${part.text.trim()}`);
	expect(marked("οι μαθητες μας, πατηστε εδώ https://a.gr/x", "Οι **μαθητές** μας:\n- πατήστε [εδώ](https://a.gr/x).")).toEqual([]);
	expect(marked("γ) ποιοι χρωστανε διδακτρα", "- γ) οι χρωστάνε δίδακτρα")).toEqual(["-ποιοι", "+οι"]);
	expect(marked("ο πατηρ Σωτηριος θα ειναι εδω παντα", "Ο πατέρας Σωτήριος θα είναι εδώ")).toEqual(["-πατηρ", "+πατέρας", "-παντα"]);
	expect(
		diffWords("α β", "α γ β")
			.map((part) => part.text)
			.join(""),
	).toBe("α γ β");
});

test("the email: escaped text, absolute links, files, one unsubscribe link", () => {
	const content = {
		subject: "Τίτλος",
		body: "Αγαπητοί,\n- <b>ένα</b> {{token}}\n[σελίδα](/eggrafes/)",
		button_label: "Δήλωση",
		button_url: "https://forms.gle/a?b=1&c=2",
		files: [
			{ key: "emails/files/x.png", name: "Αφίσα", type: "image/png", size: 1, kind: "image" as const },
			{ key: "emails/attachments/y.pdf", name: "Πρόγραμμα.pdf", type: "application/pdf", size: 1, kind: "attachment" as const },
		],
	};
	const html = renderCampaignHtml(content);
	expect(html).toContain("&lt;b&gt;ένα&lt;/b&gt;");
	expect(html).toContain('href="https://musicschool-metamorfosi.gr/eggrafes/"');
	expect(html).toContain('src="https://musicschool-metamorfosi.gr/emails/files/x.png"');
	expect(html).toContain('href="https://forms.gle/a?b=1&amp;c=2"');
	expect(html).toContain("Πρόγραμμα.pdf");
	expect(html).not.toContain("y.pdf");
	expect(html.split("{{")).toHaveLength(2);
	const text = renderCampaignText(content);
	expect(text).toContain("σελίδα (https://musicschool-metamorfosi.gr/eggrafes/)");
	expect(text.split("{{token}}")).toHaveLength(2);
});

test("send: freezes the email and its recipients once, and only for the confirmed number", async () => {
	pupil("a@example.com", [{ year: "2026-2027" }]);
	pupil("b@example.com", [{ year: "2026-2027" }]);
	const draft = { subject: "Τίτλος", body: "Κείμενο", button_label: "", button_url: "", audience: [students()], files: [] };
	const { json } = await call("EmailCampaigns.save", draft);
	const id = json.data.id as number;
	expect((await call("EmailCampaigns.send", { id, total: 3 })).status).toBe(409);
	expect(db.rows("SELECT * FROM email_campaign_recipients")).toHaveLength(0);
	expect((await call("EmailCampaigns.send", { id, total: 2 })).status).toBe(200);
	expect((await call("EmailCampaigns.send", { id, total: 2 })).status).toBe(409);
	expect(db.rows("SELECT email, kind, status FROM email_campaign_recipients")).toEqual([
		{ email: "a@example.com", kind: "list", status: "pending" },
		{ email: "b@example.com", kind: "list", status: "pending" },
	]);
	expect((await call("EmailCampaigns.save", { ...draft, id, subject: "Άλλος" })).status).toBe(409);
	expect((await call("EmailCampaigns.delete", { id })).status).toBe(409);
	expect((await call("EmailCampaigns.get", undefined, { id })).json.data).toMatchObject({
		status: "sending",
		subject: "Τίτλος",
		total: 2,
		sent: 0,
		sent_by: "admin@example.com",
	});
});

test("pause, resume, cancel and retry only from the right state", async () => {
	db.run("INSERT INTO email_campaigns (id, status) VALUES (1, 'sending')");
	db.run("INSERT INTO email_campaign_recipients (campaign_id, email, kind, status) VALUES (1, 'x@example.com', 'list', 'failed')");
	const act = async (action: string) => (await call("EmailCampaigns.action", { id: 1, action })).status;
	expect(await act("resume")).toBe(409);
	expect(await act("pause")).toBe(200);
	expect(await act("retry")).toBe(200);
	expect(db.rows("SELECT status FROM email_campaign_recipients")).toEqual([{ status: "pending" }]);
	expect(await act("cancel")).toBe(200);
	expect(await act("retry")).toBe(409);
});
