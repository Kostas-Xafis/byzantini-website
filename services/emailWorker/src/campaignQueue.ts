/**
 * The admin panel's «Μαζικά email»: sends what the site queued in D1 (site migration 0020).
 *
 * The site freezes a campaign (its HTML, its text, one row per recipient) and this worker's cron, every minute, sends the
 * next few pending rows: slowly enough for MailerSend's rate limit, and never more than MailerSend's limits leave
 * (`room`, mailLimits.ts: the day's requests and the 30 days' emails, minus what is kept for the site's own emails). A
 * campaign that has no room waits with the reason in `pause_reason` ('daily' | 'period') and goes on by itself.
 *
 * Never twice: a row is claimed ('sending') before MailerSend is called and goes back to 'pending' only when MailerSend
 * certainly refused it (rate limit, account). Anything unclear is 'failed', and only an admin retries it.
 */

/** The slice of D1 this module uses (the tests pass an in-memory SQLite). */
export interface QueueDb {
	prepare(query: string): {
		bind(...values: unknown[]): {
			all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
			run(): Promise<unknown>;
		};
	};
}

export interface CampaignEmail {
	to: string;
	subject: string;
	html: string;
	text: string;
	/**
	 * The `attachments` array of MailerSend's request as JSON bytes (empty = none): built once and shared by every
	 * recipient. 15 MB of files are 20 MB here, and the worker has 128 MB in all, so nothing may copy it per email.
	 */
	attachments: Uint8Array;
}

/** `status`: MailerSend's HTTP status, 0 when there was no answer. */
export type SendResult = { ok: true } | { ok: false; status: number; detail: string; retryAfterMs?: number };
export type SendFn = (email: CampaignEmail) => Promise<SendResult>;

export interface QueueOptions {
	send: SendFn;
	loadFile: (key: string) => Promise<ArrayBuffer | null>;
	/** Nothing really leaves (no send switch): recorded on the campaign, so the panel says so. */
	dryRun: boolean;
	/** How many may go now, else when to try again (mailLimits.ts). Without it: DAILY_CAP a UTC day, our own count. */
	room?: () => Promise<{ room: number; at: number; reason: "daily" | "period" }>;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
}

/** With the pace, half a minute per run. */
export const BATCH = 35;
export const PACE_MS = 800;
/** Only when MailerSend cannot be asked: its 1,000 requests a day, less the site's own emails. */
export const DAILY_CAP = 900;
/** So many failures in a row are not about the recipients: stop and tell the secretariat. */
export const MAX_FAILURES_IN_A_ROW = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const LEASE_MS = 5 * 60 * 1000;
const STUCK_MS = 10 * 60 * 1000;
/** Big attachments make a batch slow: it ends well before its lease does. */
const RUN_MS = 3 * 60 * 1000;

type Campaign = { id: number; subject: string; html: string; text: string; files: string };
type StoredFile = { key: string; name: string; kind: string };

/** The recipient's own copy: the unsubscribe link filled in, or (a teacher: staff, not a subscriber) left out. */
export function personalise(template: string, token: string | null): string {
	if (token === null) return template.replace(/<!--unsubscribe-->[\s\S]*?<!--\/unsubscribe-->/g, "");
	return template.replace(/<!--\/?unsubscribe-->/g, "").replaceAll("{{token}}", encodeURIComponent(token));
}

/** Writes the file's base64 into `out` from `offset` and answers where it ended: no string of the whole file is made. */
function writeBase64(file: Uint8Array, out: Uint8Array, offset: number): number {
	const encoder = new TextEncoder();
	// A multiple of 3, so only the last piece is padded.
	const step = 0x6000;
	for (let i = 0; i < file.length; i += step) {
		const piece = btoa(String.fromCharCode(...file.subarray(i, i + step)));
		offset += encoder.encodeInto(piece, out.subarray(offset)).written;
	}
	return offset;
}

/** The attachments as MailerSend's JSON. A missing file throws: an email that says «συνημμένα» must carry them. */
export async function attachmentsJson(files: StoredFile[], loadFile: QueueOptions["loadFile"]): Promise<Uint8Array> {
	const attached = files.filter((file) => file.kind === "attachment");
	if (!attached.length) return new Uint8Array();
	const encoder = new TextEncoder();
	const parts: { before: Uint8Array; file: Uint8Array }[] = [];
	for (const [i, { key, name }] of attached.entries()) {
		const content = await loadFile(key);
		if (!content) throw new Error(`missing attachment ${key}`);
		const before = `${i ? '"},' : "["}{"disposition":"attachment","filename":${JSON.stringify(name)},"content":"`;
		parts.push({ before: encoder.encode(before), file: new Uint8Array(content) });
	}
	const end = encoder.encode('"}]');
	const json = new Uint8Array(parts.reduce((size, part) => size + part.before.length + 4 * Math.ceil(part.file.length / 3), end.length));
	let offset = 0;
	for (const part of parts) {
		json.set(part.before, offset);
		offset = writeBase64(part.file, json, offset + part.before.length);
	}
	json.set(end, offset);
	return json;
}

export interface QueueRun {
	campaign: number | null;
	sent: number;
	failed: number;
}

export async function runCampaignQueue(db: QueueDb, options: QueueOptions): Promise<QueueRun> {
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	const all = async <T>(sql: string, ...args: unknown[]) =>
		(
			await db
				.prepare(sql)
				.bind(...args)
				.all<T>()
		).results;
	const run = (sql: string, ...args: unknown[]) =>
		db
			.prepare(sql)
			.bind(...args)
			.run();

	// One campaign at a time, one run at a time: the lease of a run that died ends by itself.
	const [campaign] = await all<Campaign>(
		`UPDATE email_campaigns SET lease_until = ? WHERE id = (
			SELECT id FROM email_campaigns WHERE status = 'sending' AND not_before <= ? ORDER BY started_at, id LIMIT 1
		) AND NOT EXISTS (SELECT 1 FROM email_campaigns WHERE lease_until > ?)
		RETURNING id, subject, html, text, files`,
		now() + LEASE_MS,
		now(),
		now(),
	);
	if (!campaign) return { campaign: null, sent: 0, failed: 0 };

	const result: QueueRun = { campaign: campaign.id, sent: 0, failed: 0 };
	const stop = (reason: string) =>
		run("UPDATE email_campaigns SET status = 'paused', pause_reason = ? WHERE id = ? AND status = 'sending'", reason, campaign.id);
	try {
		// Claimed by a run that died: nobody knows whether it left.
		await run(
			"UPDATE email_campaign_recipients SET status = 'failed', error = 'interrupted', updated_at = ? WHERE campaign_id = ? AND status = 'sending' AND updated_at < ?",
			now(),
			campaign.id,
			now() - STUCK_MS,
		);
		const allowed = options.room
			? await options.room()
			: await (async () => {
					const dayStart = now() - (now() % DAY_MS);
					const [{ sent: today }] = (await all<{ sent: number }>(
						"SELECT COUNT(*) AS sent FROM email_campaign_recipients WHERE status = 'sent' AND updated_at >= ?",
						dayStart,
					)) as [{ sent: number }];
					return { room: DAILY_CAP - today, at: dayStart + DAY_MS + 2 * 60 * 1000, reason: "daily" as const };
				})();
		const room = Math.min(BATCH, allowed.room);
		if (room <= 0) {
			await run("UPDATE email_campaigns SET not_before = ?, pause_reason = ? WHERE id = ?", allowed.at, allowed.reason, campaign.id);
			return result;
		}
		await run("UPDATE email_campaigns SET pause_reason = '' WHERE id = ? AND status = 'sending' AND pause_reason <> ''", campaign.id);
		// The unsubscribe link is read now, not when the campaign was queued: whoever left meanwhile gets nothing.
		const rows = await all<{ email: string; kind: string; token: string | null; blocked: number }>(
			`SELECT r.email, r.kind, es.unsubscribe_token AS token, EXISTS (SELECT 1 FROM email_optouts o WHERE o.email = r.email) AS blocked
			FROM email_campaign_recipients r
			LEFT JOIN email_subscriptions es ON es.email = r.email COLLATE BINARY AND es.confirmed = 1
			WHERE r.campaign_id = ? AND r.status = 'pending' ORDER BY r.rowid LIMIT ?`,
			campaign.id,
			room,
		);
		const mark = (email: string, status: string, error = "") =>
			run(
				"UPDATE email_campaign_recipients SET status = ?, error = ?, updated_at = ? WHERE campaign_id = ? AND email = ?",
				status,
				error,
				now(),
				campaign.id,
				email,
			);

		let attachments: Uint8Array;
		try {
			attachments = rows.length ? await attachmentsJson(JSON.parse(campaign.files) as StoredFile[], options.loadFile) : new Uint8Array();
		} catch (error) {
			console.error("[campaign] attachments", error);
			await stop("attachment");
			return result;
		}
		if (rows.length && options.dryRun) await run("UPDATE email_campaigns SET dry_run = 1 WHERE id = ?", campaign.id);

		let inARow = 0;
		const startedAt = now();
		for (const row of rows) {
			if (now() - startedAt > RUN_MS) break;
			const teacher = row.kind === "teacher";
			if (row.blocked || (!teacher && !row.token)) {
				await mark(row.email, "skipped", row.blocked ? "optout" : "unsubscribed");
				continue;
			}
			// The claim: also where a «Παύση» pressed meanwhile takes effect.
			const claimed = await all(
				`UPDATE email_campaign_recipients SET status = 'sending', attempts = attempts + 1, updated_at = ?
				WHERE campaign_id = ? AND email = ? AND status = 'pending'
					AND EXISTS (SELECT 1 FROM email_campaigns WHERE id = ? AND status = 'sending') RETURNING email`,
				now(),
				campaign.id,
				row.email,
				campaign.id,
			);
			if (!claimed.length) break;
			const token = teacher ? null : row.token;
			const answer = await options
				.send({
					to: row.email,
					subject: campaign.subject,
					html: personalise(campaign.html, token),
					text: personalise(campaign.text, token),
					attachments,
				})
				.catch((error): SendResult => ({ ok: false, status: 0, detail: String(error) }));
			if (answer.ok) {
				await mark(row.email, "sent");
				result.sent++;
				inARow = 0;
			} else if (answer.status === 429) {
				await mark(row.email, "pending");
				await run("UPDATE email_campaigns SET not_before = ? WHERE id = ?", now() + Math.max(answer.retryAfterMs ?? 0, 5 * 60 * 1000), campaign.id);
				break;
			} else if ([401, 402, 403].includes(answer.status)) {
				await mark(row.email, "pending");
				await stop("account");
				break;
			} else {
				await mark(row.email, "failed", `${answer.status} ${answer.detail}`.slice(0, 200));
				result.failed++;
				if (++inARow >= MAX_FAILURES_IN_A_ROW) {
					await stop("failures");
					break;
				}
			}
			await sleep(PACE_MS);
		}
		await run(
			`UPDATE email_campaigns SET status = 'sent', finished_at = ? WHERE id = ? AND status = 'sending'
			AND NOT EXISTS (SELECT 1 FROM email_campaign_recipients WHERE campaign_id = ? AND status IN ('pending', 'sending'))`,
			now(),
			campaign.id,
			campaign.id,
		);
	} finally {
		await run("UPDATE email_campaigns SET lease_until = 0 WHERE id = ?", campaign.id);
	}
	console.log(`[campaign] ${campaign.id}: ${result.sent} sent, ${result.failed} failed${options.dryRun ? " (dry run)" : ""}`);
	return result;
}
