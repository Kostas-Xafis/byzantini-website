/** MailerSend's limits: the 30-day window, the room left, the 10-minute reading, and the queue waiting for room. */
import { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { runCampaignQueue, type QueueDb } from "../src/campaignQueue";
import { computeLimits, DEFAULT_LIMITS, nextTry, periodWindow, readLimits, sentSince } from "../src/mailLimits";

const MIGRATIONS = path.resolve(import.meta.dir, "../../../migrations");
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 10, 15);

let sqlite: Database;
let db: QueueDb;
beforeEach(() => {
	sqlite = new Database(":memory:");
	for (const file of readdirSync(MIGRATIONS)
		.filter((f) => f.endsWith(".sql"))
		.sort())
		sqlite.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
	db = {
		prepare: (sql) => ({
			bind: (...args) => ({
				all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) as never[] }),
				run: async () => sqlite.prepare(sql).run(...(args as never[])),
			}),
		}),
	};
});

test("the window: from the last renewal when it is known, else the last 30 days with today", () => {
	expect(periodWindow({ ...DEFAULT_LIMITS, period_start: "2026-11-20" }, NOW)).toEqual({ start: Date.UTC(2026, 10, 20), end: Date.UTC(2026, 11, 20) });
	expect(periodWindow({ ...DEFAULT_LIMITS, period_start: "2026-10-01" }, NOW)).toEqual({ start: Date.UTC(2026, 10, 30), end: Date.UTC(2026, 11, 30) });
	expect(periodWindow(DEFAULT_LIMITS, NOW)).toEqual({ start: Date.UTC(2026, 10, 11), end: null });
	expect(
		sentSince(
			[
				{ date: "2026-11-10", sent: 5 },
				{ date: "2026-11-26", sent: 697 },
			],
			Date.UTC(2026, 10, 11),
		),
	).toBe(697);
});

test("the room: the day's requests and the 30 days' emails, less what is kept for the site's own emails", () => {
	const limits = computeLimits(
		DEFAULT_LIMITS,
		{ quota: { quota: 1000, remaining: 946, reset: "2026-12-11T00:00:00Z" }, used: 1384, days: [], localToday: 0, localPeriod: 0 },
		NOW,
	);
	expect(limits.daily).toMatchObject({ remaining: 946, room: 846, exact: true });
	expect(limits.period).toMatchObject({ used: 1384, room: 5000 - 300 - 1384, exact: true, end: null });
	// Without MailerSend: our own count.
	const guess = computeLimits(DEFAULT_LIMITS, { quota: null, used: null, days: [], localToday: 30, localPeriod: 4800 }, NOW);
	expect(guess.daily).toMatchObject({ remaining: 970, room: 870, exact: false });
	expect(guess.period).toMatchObject({ used: 4800, room: 0, exact: false });
	expect(nextTry(guess, NOW)).toEqual({ at: Date.UTC(2026, 11, 11) + 120_000, reason: "period" });
	expect(nextTry({ ...limits, daily: { ...limits.daily, room: 0 } }, NOW)).toEqual({ at: Date.UTC(2026, 11, 11) + 120_000, reason: "daily" });
});

test("MailerSend's count is read at most every 10 minutes; the campaign emails sent since are added", async () => {
	const calls: string[] = [];
	const fetcher = async (url: string) => {
		calls.push(url.split("?")[0]!.split("/v1")[1]!);
		if (url.includes("api-quota")) return Response.json({ quota: 1000, remaining: 900, reset: "2026-12-11T00:00:00Z" });
		return Response.json({
			data: {
				stats: [
					{ date: (NOW - 2 * DAY) / 1000, sent: 600 },
					{ date: (NOW - 40 * DAY) / 1000, sent: 9 },
				],
			},
		});
	};
	expect((await readLimits(db, "key", NOW, fetcher)).period).toMatchObject({ used: 600, exact: true });
	sqlite.exec("INSERT INTO email_campaigns (id, status) VALUES (1, 'sending')");
	sqlite
		.prepare("INSERT INTO email_campaign_recipients (campaign_id, email, kind, status, updated_at) VALUES (1, 'a@x.gr', 'list', 'sent', ?)")
		.run(NOW + 60_000);
	const later = await readLimits(db, "key", NOW + 5 * 60_000, fetcher);
	expect(later.period.used).toBe(601);
	expect(later.days).toEqual([{ date: new Date(NOW - 2 * DAY).toISOString().slice(0, 10), sent: 600 }]);
	expect(calls).toEqual(["/api-quota", "/analytics/date", "/api-quota"]);
	await readLimits(db, "key", NOW + 11 * 60_000, fetcher);
	expect(calls.at(-1)).toBe("/analytics/date");
	// The panel's settings are read from the table.
	sqlite.exec("UPDATE mail_limits SET allowance = 3000, reserve = 0");
	expect((await readLimits(db, undefined, NOW)).period).toMatchObject({ allowance: 3000, exact: true });
});

test("a campaign without room waits, says why, and goes on when there is room", async () => {
	sqlite.prepare("INSERT INTO email_campaigns (id, status, subject, html, text, started_at) VALUES (1, 'sending', 'Τ', '<p>x</p>', 'x', ?)").run(NOW);
	for (const email of ["a@x.gr", "b@x.gr", "c@x.gr"])
		sqlite.prepare("INSERT INTO email_campaign_recipients (campaign_id, email, kind) VALUES (1, ?, 'teacher')").run(email);
	const sent: string[] = [];
	const run = (room: number, now = NOW) =>
		runCampaignQueue(db, {
			dryRun: false,
			now: () => now,
			sleep: async () => {},
			loadFile: async () => null,
			send: async (email) => (sent.push(email.to), { ok: true }),
			room: async () => ({ room, at: NOW + DAY, reason: "period" }),
		});
	await run(0);
	expect(sent).toEqual([]);
	expect(sqlite.prepare("SELECT pause_reason, not_before, status FROM email_campaigns").get()).toEqual({
		pause_reason: "period",
		not_before: NOW + DAY,
		status: "sending",
	});
	await run(2, NOW + DAY);
	expect(sent).toHaveLength(2);
	expect(sqlite.prepare("SELECT pause_reason FROM email_campaigns").get()).toEqual({ pause_reason: "" });
});
