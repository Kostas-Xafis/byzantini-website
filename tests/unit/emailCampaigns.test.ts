/**
 * «Μαζικά email»: who a group reaches, the checks on the text, the rendered email, and the one-batch «send», on an
 * in-memory SQLite with every migration (tests/fakeD1.ts). The sending itself is tested in the emails worker.
 */
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { getRoute, type APIEndpointNames } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import * as sessions from "@lib/auth/sessions";
import { describeGroup, emptyGroup, groupDetails, type AudienceGroup, type StudentsGroup } from "@lib/campaigns/audience";
import { resolveAudience } from "@lib/campaigns/audience.server";
import { changedFacts, checkCampaign, wrongWeekdays } from "@lib/campaigns/checks";
import { designText, eventDate, isPolytonic, plainDesign, readDesign, wordChanges } from "@lib/campaigns/design";
import { designCampaign } from "@lib/campaigns/design.server";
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

test("each group's choices under their own label, the same in the send confirmation", () => {
	const names = { teachers: new Map([[3, "Παπαδόπουλος Γιώργος"]]), instruments: new Map([[7, "Λαούτο"]]) };
	const students: AudienceGroup = {
		...emptyGroup.students("2026-2027"),
		departments: [
			{ class_id: 0, class_years: ["Α' Έτος", "Β' Έτος"] },
			{ class_id: 1, class_years: [] },
		],
		teacher_ids: [3],
		instrument_ids: [7],
		not_enrolled_in: "2027-2028",
	};
	expect(groupDetails(students, names)).toEqual({
		title: "Μαθητές",
		summary: "Όλοι οι μαθητές",
		rows: [
			{ label: "Σχολικά έτη", value: ["2026-2027"] },
			{ label: "Είδος μουσικής", value: ["Βυζαντινή Μουσική: Α' Έτος, Β' Έτος", "Παραδοσιακή Μουσική, όλες οι τάξεις"] },
			{ label: "Όργανο ή μάθημα", value: ["Λαούτο"] },
			{ label: "Καθηγητές", value: ["Παπαδόπουλος Γιώργος"] },
			{ label: "Χωρίς", value: ["όσους έχουν ήδη εγγραφεί στο 2027-2028"] },
		],
	});
	expect(describeGroup(emptyGroup.teachers(), names)).toBe("Όλοι οι καθηγητές");
	expect(describeGroup(emptyGroup.newsletter(), names)).toBe("Όλη η λίστα ενημερώσεων");
	expect(describeGroup({ ...emptyGroup.teachers(), class_ids: [0] }, names)).toBe("Καθηγητές\n   Διδάσκουν: Βυζαντινή Μουσική");
});

test("weekdays that do not match their date", () => {
	const now = new Date("2026-12-08T12:00:00Z");
	expect(wrongWeekdays("την Κυριακή 20 Δεκεμβρίου και το ΣΑΒΒΑΤΟ 19/12/2026", now)).toEqual([]);
	expect(wrongWeekdays("την **Τετάρτη 3 Δεκεμβρίου**", now)).toEqual(["Η 3/12/2026 είναι Πέμπτη, όχι Τετάρτη."]);
	expect(wrongWeekdays("Δευτέρα 11 Ιανουαρίου, Παρασκευή 7 Μαΐου, Δευτέρα 1 Μαρτίου", now)).toEqual([]);
	expect(wrongWeekdays("Κυριακή 31/11", now)).toEqual(["Η ημερομηνία 31/11 δεν υπάρχει."]);
});

test("the other checks, and what the assistant lost or made up", () => {
	const draft = { subject: "ΠΡΟΣΚΛΗΣΗ ΣΕ ΟΛΟΥΣ", body: "Δείτε το συνημμένο και πατήστε εδώ", button_label: "", button_url: "", images: 0, attachments: 0 };
	expect(checkCampaign(draft)).toHaveLength(3);
	expect(checkCampaign({ ...draft, subject: "Πρόσκληση", button_url: "https://a.gr", attachments: 1 })).toEqual([]);
	const before = "Στις 18:30, https://forms.gle/abc. Τηλ. 2102828048, a@b.gr";
	expect(changedFacts(before, "1. Στις **18:30** [εδώ](https://forms.gle/abc), τηλ. 2102828048, a@b.gr")).toEqual({ lost: [], added: [] });
	expect(changedFacts(before, "Στις 19:30 https://forms.gle/abd, 2102828048, a@b.gr")).toEqual({
		lost: ["https://forms.gle/abc", "18:30"],
		added: ["https://forms.gle/abd", "19:30"],
	});
});

test("what the assistant did to the words, wherever it moved them", () => {
	expect(wordChanges("οι μαθητές μας, πατήστε εδώ https://a.gr/x", "Πατήστε [εδώ](https://a.gr/x)\n- οι **μαθητές** μας")).toEqual({
		fixed: [],
		lost: [],
		added: [],
	});
	expect(wordChanges("ὁ Διευθηντὴς καὶ ὕμνοι, ὔμνους ἐγκέρως", "ὕμνους, ὁ Διευθυντής, καί ὕμνοι ἐγκαίρως").fixed).toEqual([
		["ὔμνους", "ὕμνους"],
		["Διευθηντὴς", "Διευθυντής"],
		["ἐγκέρως", "ἐγκαίρως"],
	]);
	expect(wordChanges("ο πατήρ Σωτήριος θα είναι πάντα", "Ο Σωτήριος θα είναι απόψε")).toEqual({ fixed: [], lost: ["πατήρ", "πάντα"], added: ["απόψε"] });
});

test("the assistant's answer becomes blocks: no made-up link, image or date, no long dash", () => {
	const answer = {
		badge: "Χριστούγεννα — 2026",
		blocks: [
			{ type: "p", text: "Δείτε [εδώ](https://evil.gr) ή [εκεί](https://a.gr/x)" },
			{ t: "event", date: "2026-02-31", place: "Ναός" },
			{ t: "event", date: "2026-12-20", time: "18:30", tone: "pink" },
			{ t: "button", label: "Α", url: "https://evil.gr" },
			{ t: "button", label: "Β", url: "https://a.gr/x" },
			{ t: "image", n: 3 },
			{ t: "script", text: "x" },
			{ t: "sign", name: "Η Διεύθυνση" },
		],
	};
	const context = { images: ["emails/files/1.png"], source: "το https://a.gr/x", first: true };
	const design = readDesign(answer, context)!;
	expect(design.badge).toBe("Χριστούγεννα, 2026");
	expect(design.blocks.map((block) => block.t)).toEqual(["p", "event", "button", "image", "sign"]);
	expect(design.blocks[0]).toEqual({ t: "p", text: "Δείτε εδώ ή [εκεί](https://a.gr/x)" });
	expect(designText(design)).toContain("Κυριακή 20 Δεκεμβρίου, 18:30");
	// A small edit may leave an image out.
	expect(readDesign(answer, { ...context, first: false })!.blocks.map((block) => block.t)).not.toContain("image");
	expect(readDesign({ blocks: [{ t: "divider" }] }, context)).toBeNull();
});

test("polytonic emails: a hymn alone does not count, the date card follows", () => {
	expect(isPolytonic("Μὲ ἰδιαίτερη χαρὰ σᾶς προσκαλοῦμε στὴν ἐκδήλωση")).toBe(true);
	expect(isPolytonic("Σας ευχόμαστε καλή χρονιά και υγεία σε όλους, «Χριστὸς γεννᾶται»")).toBe(false);
	expect([4, 6, 8, 10].map((month) => eventDate(`2026-${String(month).padStart(2, "0")}-01`, true)!.month)).toEqual([
		"Ἀπριλίου",
		"Ἰουνίου",
		"Αὐγούστου",
		"Ὀκτωβρίου",
	]);
});

test("the plain fields as blocks, for a design by hand", () => {
	const files = [{ key: "emails/files/1.png", kind: "image" }];
	const { blocks } = plainDesign({ body: "Γεια\n\n## Τίτλος\n- α\n- β\n1. γ", button_label: "", button_url: "https://a.gr", files });
	expect(blocks.map((block) => block.t)).toEqual(["p", "heading", "box", "steps", "button", "image"]);
});

test("the assistant: a lost fact is asked for again, a small edit may change facts, a question changes nothing", async () => {
	const answers: object[] = [];
	const requests: any[] = [];
	const env = {
		EMAIL_SERVICE: {
			fetch: async (_: string, init: RequestInit) => {
				requests.push(JSON.parse(init.body as string).request);
				return Response.json({ design: answers.shift(), neurons: 10 });
			},
		},
	};
	process.env.AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN ??= "test";
	const input = {
		...{ subject: "Συναυλία", body: "Κυριακή 20/12/2026 στις 18:30, 50 θέσεις", button_label: "", button_url: "", audience: [students()], files: [] },
		...{ design: null, message: "", chat: [], again: false },
	};
	const event = { t: "event", tone: "red", date: "2026-12-20", time: "18:30", place: "", extra: "" };
	answers.push({ blocks: [{ t: "p", text: "Ελάτε" }, event] }, { blocks: [{ t: "p", text: "50 θέσεις" }, event] });
	const first = await designCampaign(env, input);
	expect(requests[1].problem).toContain("50");
	expect(first.facts).toEqual({ lost: [], added: [] });
	expect(requests[0]).toMatchObject({ script: "monotonic", audience: expect.stringContaining("μαθητές κάθε ηλικίας") });

	answers.push({
		reply: "Έγινε 19:00.",
		subject: "Συναυλία",
		blocks: [
			{ t: "p", text: "50 θέσεις" },
			{ ...event, time: "19:00" },
		],
	});
	const edit = await designCampaign(env, { ...input, design: first.design, message: "Η ώρα είναι 19:00, σε πολυτονικό" });
	expect(edit.facts).toEqual({ lost: ["18:30"], added: [] });
	expect(requests[2]).toMatchObject({ draft: "", script: "as requested", request: "Η ώρα είναι 19:00, σε πολυτονικό" });

	answers.push({ reply: "Δεν στέλνω εγώ το email." });
	expect(await designCampaign(env, { ...input, design: first.design, message: "Στείλε το" })).toMatchObject({ design: null, subject: "Συναυλία" });
	expect(db.rows("SELECT runs, neurons FROM email_review_usage")).toEqual([{ runs: 4, neurons: 40 }]);
	db.run("UPDATE email_review_usage SET runs = 999");
	expect(designCampaign(env, input)).rejects.toThrow("όριο");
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
		design: null,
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

	const designed = { ...content, design: plainDesign({ ...content, files: [] }) };
	const designedHtml = renderCampaignHtml(designed);
	expect(designedHtml).toContain("&lt;b&gt;ένα&lt;/b&gt;");
	expect(designedHtml).toContain('href="https://forms.gle/a?b=1&amp;c=2"');
	expect(designedHtml).not.toContain("x.png");
	expect(designedHtml).not.toContain("data-block");
	expect(designedHtml.split("{{")).toHaveLength(2);
	expect(renderCampaignText(designed)).not.toContain("x.png");
});

test("send: freezes the email and its recipients once, and only for the confirmed number", async () => {
	pupil("a@example.com", [{ year: "2026-2027" }]);
	pupil("b@example.com", [{ year: "2026-2027" }]);
	const draft = {
		subject: "Τίτλος",
		body: "Κείμενο",
		button_label: "",
		button_url: "",
		audience: [students()],
		files: [],
		design: plainDesign({ body: "Κείμενο", button_label: "", button_url: "", files: [] }),
	};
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
