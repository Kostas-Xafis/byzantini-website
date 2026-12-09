/**
 * Viber channels: the post text, connecting a channel (the token stays sealed), posting a campaign and recording it. Viber
 * itself is a mocked `fetch`; nothing leaves the machine.
 */
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { getRoute, type APIEndpointNames } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import * as sessions from "@lib/auth/sessions";
import { plainDesign } from "@lib/campaigns/design";
import { viberMarks, viberPost } from "@lib/campaigns/viber";
import { setTestDatabase } from "@lib/db";
import { FakeD1 } from "../fakeD1";

process.env.SECRET ??= "unit-test-secret";
const TOKEN = "4a5b6c7d8e9f0a1b-1234567890abcdef-abcdef1234567890";

let db: FakeD1;
let calls: { path: string; body: any }[];
/** Viber's answers by call, in order; `post` answers 0 unless told otherwise. */
let answers: Record<string, any[]>;
beforeEach(() => {
	db = new FakeD1();
	setTestDatabase(db.asD1());
	spyOn(sessions, "resolveSession").mockImplementation(async () => ({ id: "s", userId: 1, email: "admin@example.com", role: "secretary" }) as never);
	calls = [];
	answers = {};
	spyOn(globalThis, "fetch").mockImplementation((async (url: string, init: RequestInit) => {
		const path = String(url).split("/pa/")[1]!;
		const body = JSON.parse(init.body as string);
		calls.push({ path, body });
		const answer = answers[path]?.shift() ?? { status: 0 };
		return Response.json(answer);
	}) as never);
});
afterEach(() => mock.restore());
afterAll(() => setTestDatabase(undefined));

const ACCOUNT = {
	status: 0,
	id: "pa:123",
	name: "Σχολή Βυζαντινής",
	uri: "byzantini",
	icon: "https://media-direct.cdn.viber.com/x.jpg",
	subscribers_count: 40,
	webhook: "",
	members: [
		{ id: "admin-1", role: "admin" },
		{ id: "super-1", role: "superadmin" },
	],
};

async function call(endpoint: APIEndpointNames, body?: unknown, url = "https://musicschool-metamorfosi.gr/api") {
	const route = getRoute(endpoint) as unknown as APIServer;
	const parsed = route.schema ? await (route.schema as any).parseAsync(body) : body;
	const request = new Request(`${url}${route.path}`, { method: route.method });
	let response: Response;
	try {
		response = await route.handler({ params: {}, body: parsed, request, cookies: new ServerCookies(request), env: undefined } as never);
	} catch (error) {
		response = APIServer.errorResponse(error);
	}
	return { status: response.status, json: (await response.json()) as { data?: any; message?: string; error?: string } };
}

test("the announcements' marks become Viber's, a designed email becomes lines with symbols", () => {
	expect(viberMarks("**Κυριακή** και *πλάγια*, [εδώ](https://a.gr) ή https://b.gr")).toBe("*Κυριακή* και _πλάγια_, εδώ: https://a.gr ή https://b.gr");
	const content = {
		subject: "Συναυλία",
		body: "",
		button_label: "",
		button_url: "",
		files: [
			{ key: "emails/files/b.jpeg", name: "β", type: "image/jpeg", size: 1, kind: "image" as const },
			{ key: "emails/files/a.png", name: "α", type: "image/png", size: 1, kind: "image" as const },
			{ key: "emails/attachments/c.pdf", name: "Πρόγραμμα.pdf", type: "application/pdf", size: 1, kind: "attachment" as const },
		],
		design: {
			badge: "",
			blocks: [
				{ t: "hero" as const, tone: "red" as const, kicker: "Χριστούγεννα", title: "Συναυλία", subtitle: "" },
				{ t: "image" as const, key: "emails/files/a.png", size: "medium" as const, caption: "" },
				{ t: "event" as const, tone: "red" as const, date: "2026-12-20", time: "18:30", place: "Ναός", extra: "" },
				{ t: "box" as const, tone: "gold" as const, title: "Για όσους παίζουν", items: [{ icon: "🎻", text: "Στις **17:00**" }] },
				{ t: "button" as const, label: "Δήλωση", url: "https://forms.gle/x", style: "primary" as const },
			],
		},
	};
	const post = viberPost(content);
	expect(post.text).toBe(
		"Χριστούγεννα\n*Συναυλία*\n\n📅 Κυριακή 20 Δεκεμβρίου, 18:30\n📍 Ναός\n\n*Για όσους παίζουν*\n🎻 Στις *17:00*\n\n👉 Δήλωση: https://forms.gle/x",
	);
	// Only the pictures the design shows, in its order; the files after.
	expect(post.images.map((image) => image.name)).toEqual(["α"]);
	expect(post.files.map((file) => file.name)).toEqual(["Πρόγραμμα.pdf"]);
	// A plain email: the title on top, list marks as bullets, the button last.
	const plain = viberPost({ ...content, design: null, body: "Γεια σας\n## Πρόγραμμα\n- ένα", button_url: "https://a.gr", button_label: "Δείτε" });
	expect(plain.text).toBe("*Συναυλία*\n\nΓεια σας\n*Πρόγραμμα*\n▪️ ένα\n\n👉 Δείτε: https://a.gr");
	expect(plain.images).toHaveLength(2);
});

test("connecting: a wrong code or one that is not a super admin's is refused; the code is stored sealed; again = updated", async () => {
	answers.get_account_info = [{ status: 2, status_message: "invalidAuthToken" }];
	expect(await call("ViberChannels.connect", { token: TOKEN })).toMatchObject({ status: 400 });
	answers.get_account_info = [{ ...ACCOUNT, members: [{ id: "a", role: "admin" }] }];
	expect((await call("ViberChannels.connect", { token: TOKEN })).status).toBe(400);
	expect((await call("ViberChannels.connect", { token: "not a token" }).catch(() => ({ status: 400 }))).status).toBe(400);

	answers.get_account_info = [ACCOUNT];
	const connected = await call("ViberChannels.connect", { token: TOKEN });
	expect(connected.json.data).toMatchObject({ name: "Σχολή Βυζαντινής", subscribers: 40, connected_by: "admin@example.com" });
	expect(calls.at(-1)).toEqual({ path: "set_webhook", body: { url: "https://musicschool-metamorfosi.gr/api/viber/webhook", auth_token: TOKEN } });
	const [row] = db.rows("SELECT token FROM viber_channels") as { token: string }[];
	expect(row!.token).toStartWith("v1.");
	expect(row!.token).not.toContain(TOKEN.slice(0, 10));

	calls = [];
	answers.get_account_info = [{ ...ACCOUNT, name: "Νέο όνομα", webhook: "https://musicschool-metamorfosi.gr/api/viber/webhook" }];
	await call("ViberChannels.connect", { token: TOKEN });
	expect(calls.map((c) => c.path)).toEqual(["get_account_info"]);
	expect(db.rows("SELECT name FROM viber_channels")).toEqual([{ name: "Νέο όνομα" }]);
	expect((await call("ViberChannels.list")).json.data).toHaveLength(1);
	expect((await call("ViberChannels.webhook", { event: "webhook" })).status).toBe(200);
});

test("posting: picture with the text as its caption, as the super admin; a channel that fails half-way is partial", async () => {
	answers.get_account_info = [ACCOUNT];
	const channel = (await call("ViberChannels.connect", { token: TOKEN })).json.data.id as number;
	const files = [{ key: "emails/files/poster.jpeg", name: "Αφίσα", type: "image/jpeg", size: 2000, kind: "image" as const }];
	const draft = { subject: "Συναυλία", body: "Ελάτε **όλοι**", button_label: "", button_url: "", audience: [], files, design: null };
	const id = (await call("EmailCampaigns.save", draft)).json.data.id as number;

	calls = [];
	answers.get_account_info = [ACCOUNT];
	const posted = await call("EmailCampaigns.viberPost", { id, channel_ids: [channel] });
	expect(posted.json.data).toMatchObject([{ channel_name: "Σχολή Βυζαντινής", status: "sent", error: "" }]);
	expect(calls.map((c) => c.path)).toEqual(["get_account_info", "post"]);
	expect(calls[1]!.body).toEqual({
		auth_token: TOKEN,
		from: "super-1",
		type: "picture",
		media: "https://musicschool-metamorfosi.gr/emails/files/poster.jpeg",
		text: "*Συναυλία*\n\nΕλάτε *όλοι*",
	});

	// Two pictures: no caption, the text after them; Viber refuses the second message.
	const two = [...files, { ...files[0]!, key: "emails/files/second.jpeg" }];
	await call("EmailCampaigns.save", { ...draft, id, files: two });
	answers.get_account_info = [ACCOUNT];
	answers.post = [{ status: 0 }, { status: 12, status_message: "tooManyRequests" }];
	const partial = await call("EmailCampaigns.viberPost", { id, channel_ids: [channel] });
	expect(partial.json.data[0]).toMatchObject({ status: "partial", error: expect.stringContaining("Πάρα πολλές") });

	expect(db.rows("SELECT status FROM viber_posts ORDER BY id")).toEqual([{ status: "sent" }, { status: "partial" }]);

	// Each post reads the channel again: a new name or more members show at once.
	answers.get_account_info = [{ ...ACCOUNT, name: "Βυζαντινή Μουσική", subscribers_count: 55 }];
	await call("EmailCampaigns.viberPost", { id, channel_ids: [channel] });
	expect(db.rows("SELECT name, subscribers FROM viber_channels")).toEqual([{ name: "Βυζαντινή Μουσική", subscribers: 55 }]);
});

test("only a complete email is posted", async () => {
	answers.get_account_info = [ACCOUNT];
	const channel = (await call("ViberChannels.connect", { token: TOKEN })).json.data.id as number;
	const draft = {
		subject: "",
		body: "Κείμενο",
		button_label: "",
		button_url: "",
		audience: [],
		files: [],
		design: plainDesign({ body: "", button_label: "", button_url: "", files: [] }),
	};
	const id = (await call("EmailCampaigns.save", draft)).json.data.id as number;
	expect((await call("EmailCampaigns.viberPost", { id, channel_ids: [channel] })).status).toBe(400);
	expect(calls.filter((c) => c.path === "post")).toHaveLength(0);
});
