/** The «Μαζικά email» queue on an in-memory SQLite with the site's migrations. Nothing here can send: `send` is a fake. */
import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { attachmentsJson, BATCH, DAILY_CAP, MAX_FAILURES_IN_A_ROW, personalise, runCampaignQueue, type CampaignEmail, type QueueDb, type SendResult } from "../src/campaignQueue";

const MIGRATIONS = path.resolve(import.meta.dir, "../../../migrations");
const NOW = Date.UTC(2026, 11, 8, 12);
const HTML = "<p>Γεια</p><!--unsubscribe--><a href='/unsubscribe?token={{token}}'>Απεγγραφή</a><!--/unsubscribe-->";

let sqlite: Database;
let db: QueueDb;
let outbox: CampaignEmail[];
beforeEach(() => {
	sqlite = new Database(":memory:");
	for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) sqlite.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
	db = {
		prepare: (sql) => ({
			bind: (...args) => ({
				all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) as never[] }),
				run: async () => sqlite.prepare(sql).run(...(args as never[])),
			}),
		}),
	};
	outbox = [];
});

function campaign(emails: string[], { kind = "list", files = "[]" } = {}): number {
	const { lastInsertRowid } = sqlite
		.prepare("INSERT INTO email_campaigns (status, subject, html, text, files, started_at) VALUES ('sending', 'Τίτλος', ?, 'Γεια', ?, ?)")
		.run(HTML, files, NOW);
	for (const email of emails) {
		sqlite.prepare("INSERT INTO email_campaign_recipients (campaign_id, email, kind) VALUES (?, ?, ?)").run(lastInsertRowid, email, kind);
		if (kind === "list") sqlite.prepare("INSERT OR IGNORE INTO email_subscriptions (email, unsubscribe_token) VALUES (?, ?)").run(email, `t-${email}`);
	}
	return Number(lastInsertRowid);
}
const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}@example.com`);
const statusOf = (id: number) => sqlite.prepare("SELECT status, pause_reason, not_before, lease_until, dry_run FROM email_campaigns WHERE id = ?").get(id) as any;
const tally = (id: number) =>
	Object.fromEntries(
		(sqlite.prepare("SELECT status, COUNT(*) AS n FROM email_campaign_recipients WHERE campaign_id = ? GROUP BY status").all(id) as any[]).map((r) => [r.status, r.n]),
	);
const run = (answer: (email: CampaignEmail) => SendResult | Promise<SendResult> = () => ({ ok: true }), { now = NOW, dryRun = false, file = null as ArrayBuffer | null } = {}) =>
	runCampaignQueue(db, {
		dryRun,
		now: () => now,
		sleep: async () => {},
		loadFile: async () => file,
		send: async (email) => {
			outbox.push(email);
			return answer(email);
		},
	});

test("sends in batches, each address once, then finishes", async () => {
	const id = campaign(people(BATCH + 5));
	await run();
	expect(outbox).toHaveLength(BATCH);
	expect(statusOf(id).status).toBe("sending");
	await run();
	await run();
	expect(new Set(outbox.map((e) => e.to)).size).toBe(BATCH + 5);
	expect(outbox).toHaveLength(BATCH + 5);
	expect(statusOf(id)).toMatchObject({ status: "sent", lease_until: 0, dry_run: 0 });
});

test("a subscriber gets their own unsubscribe link, a teacher none", async () => {
	campaign(["a@example.com"]);
	campaign(["t@example.com"], { kind: "teacher" });
	await run();
	await run();
	expect(outbox[0]!.html).toContain("token=t-a%40example.com");
	expect(outbox[1]!.html).toBe("<p>Γεια</p>");
	expect(personalise(HTML, "x")).not.toContain("{{");
});

test("whoever unsubscribed or asked never to be emailed after the campaign was queued gets nothing", async () => {
	const id = campaign(["in@example.com", "left@example.com", "never@example.com"]);
	sqlite.run("DELETE FROM email_subscriptions WHERE email = 'left@example.com'");
	sqlite.run("INSERT INTO email_optouts (email) VALUES ('NEVER@example.com')");
	await run();
	expect(outbox.map((e) => e.to)).toEqual(["in@example.com"]);
	expect(tally(id)).toEqual({ sent: 1, skipped: 2 });
});

test("MailerSend's limit: the refused one waits, nothing is lost or doubled", async () => {
	const id = campaign(people(4));
	await run((email) => (email.to === "p2@example.com" ? { ok: false, status: 429, detail: "", retryAfterMs: 1000 } : { ok: true }));
	expect(tally(id)).toEqual({ pending: 2, sent: 2 });
	await run();
	expect(outbox).toHaveLength(3);
	await run(undefined, { now: statusOf(id).not_before });
	expect(tally(id)).toEqual({ sent: 4 });
});

test("an unclear answer is never retried by itself; a claim left behind by a dead run neither", async () => {
	const id = campaign(people(3));
	sqlite.prepare("UPDATE email_campaign_recipients SET status = 'sending', updated_at = ? WHERE email = 'p0@example.com'").run(NOW - 60 * 60 * 1000);
	await run((email) => {
		if (email.to === "p1@example.com") throw new Error("connection lost");
		return { ok: true };
	});
	await run();
	expect(outbox.map((e) => e.to)).toEqual(["p1@example.com", "p2@example.com"]);
	expect(tally(id)).toEqual({ failed: 2, sent: 1 });
	expect(statusOf(id).status).toBe("sent");
});

test("stops by itself when the account is refused or everything fails", async () => {
	const refused = campaign(people(10));
	await run(() => ({ ok: false, status: 401, detail: "" }));
	expect(statusOf(refused)).toMatchObject({ status: "paused", pause_reason: "account" });
	expect(tally(refused)).toEqual({ pending: 10 });
	outbox = [];
	const failing = campaign(people(10));
	await run(() => ({ ok: false, status: 422, detail: "" }));
	expect(outbox).toHaveLength(MAX_FAILURES_IN_A_ROW);
	expect(statusOf(failing)).toMatchObject({ status: "paused", pause_reason: "failures" });
});

test("«Παύση» stops the batch that is already running", async () => {
	const id = campaign(people(5));
	await run((email) => {
		if (email.to === "p1@example.com") sqlite.prepare("UPDATE email_campaigns SET status = 'paused' WHERE id = ?").run(id);
		return { ok: true };
	});
	expect(tally(id)).toEqual({ pending: 3, sent: 2 });
	expect(statusOf(id).status).toBe("paused");
});

test("one run at a time, and the daily cap", async () => {
	const id = campaign(people(3));
	let inner = 0;
	await run(async () => {
		if (inner++ === 0) expect(await run()).toMatchObject({ campaign: null });
		return { ok: true };
	});
	expect(tally(id)).toEqual({ sent: 3 });
	const full = campaign(Array.from({ length: DAILY_CAP }, (_, i) => `old${i}@example.com`));
	sqlite.prepare("UPDATE email_campaign_recipients SET status = 'sent', updated_at = ? WHERE campaign_id = ?").run(NOW - 1000, full);
	sqlite.prepare("UPDATE email_campaigns SET status = 'sent' WHERE id = ?").run(full);
	const next = campaign(people(2));
	outbox = [];
	await run();
	expect(outbox).toHaveLength(0);
	expect(statusOf(next)).toMatchObject({ status: "sending", lease_until: 0 });
	expect(statusOf(next).not_before).toBeGreaterThan(NOW);
});

test("attachments travel with the email; a missing one stops the campaign before anyone gets it", async () => {
	const files = JSON.stringify([{ key: "emails/attachments/x.pdf", name: "Πρόγραμμα.pdf", kind: "attachment" }]);
	const id = campaign(people(1), { files });
	await run();
	expect(outbox).toHaveLength(0);
	expect(statusOf(id)).toMatchObject({ status: "paused", pause_reason: "attachment" });
	sqlite.prepare("UPDATE email_campaigns SET status = 'sending' WHERE id = ?").run(id);
	await run(undefined, { file: new TextEncoder().encode("pdf").buffer as ArrayBuffer, dryRun: true });
	expect(JSON.parse(new TextDecoder().decode(outbox[0]!.attachments))).toEqual([{ filename: "Πρόγραμμα.pdf", content: btoa("pdf"), disposition: "attachment" }]);
	expect(statusOf(id).dry_run).toBe(1);
});

test("the attachments' JSON holds every byte of every file", async () => {
	const sizes = [0, 1, 2, 3, 0x6000, 0x6001, 100_000];
	const files = sizes.map((size) => crypto.getRandomValues(new Uint8Array(Math.min(size, 65_536))));
	files.push(new Uint8Array(1_000_000).map((_, i) => i * 7));
	const json = await attachmentsJson(
		files.map((_, i) => ({ key: String(i), name: `«${i}» "α".pdf`, kind: "attachment" })),
		async (key) => files[Number(key)]!.slice().buffer as ArrayBuffer,
	);
	const parsed = JSON.parse(new TextDecoder().decode(json)) as { filename: string; content: string }[];
	expect(parsed.map((a) => a.filename)).toEqual(files.map((_, i) => `«${i}» "α".pdf`));
	parsed.forEach((a, i) => expect(Buffer.from(a.content, "base64").equals(files[i]!)).toBe(true));
	expect(await attachmentsJson([{ key: "x", name: "x", kind: "image" }], async () => null)).toHaveLength(0);
});
