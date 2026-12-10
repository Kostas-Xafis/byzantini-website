/**
 * MailerSend's limits (Hobby plan): 1,000 API requests a day (every email the site sends is one; the day ends at midnight
 * UTC) and 5,000 emails per 30 days (more are charged, $1.50 per 1,000). MailerSend itself says how many requests are left
 * today (`/v1/api-quota`, free to ask) and how many emails left each day (`/v1/analytics/date`, one request), so every
 * sender counts: the panel's campaigns, the site's own emails, the campaign CLI.
 *
 * Campaigns never use the last `daily_reserve` requests of a day or the last `reserve` emails of the 30 days: those stay
 * for registrations and invites. Whatever does not fit waits; the queue goes on by itself when there is room again.
 */

const API = "https://api.mailersend.com/v1";
const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;
/** MailerSend's count is read again after this long (each reading is one of the day's requests). */
const CHECK_EVERY_MS = 10 * 60 * 1000;
/** Without an answer from MailerSend: its plan's daily requests. */
export const DAILY_QUOTA = 1000;

export type LimitSettings = { allowance: number; period_start: string; reserve: number; daily_reserve: number };
export const DEFAULT_LIMITS: LimitSettings = { allowance: 5000, period_start: "", reserve: 300, daily_reserve: 100 };

export type Quota = { quota: number; remaining: number; reset: string };
/** Emails MailerSend sent on a UTC day. */
export type DaySent = { date: string; sent: number };

export type Limits = {
	daily: { quota: number; remaining: number; reset: string; room: number; exact: boolean };
	period: {
		allowance: number;
		reserve: number;
		used: number;
		room: number;
		/** ms; `end` is null when the renewal day is unknown (the last 30 days are counted). */
		start: number;
		end: number | null;
		exact: boolean;
	};
	/** The days of the window with emails, for the panel's estimates (old days leave a rolling window). */
	days: DaySent[];
	settings: LimitSettings;
};

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
const get = async <T>(key: string, path: string, fetcher: Fetcher): Promise<T | null> => {
	try {
		const response = await fetcher(`${API}${path}`, {
			headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok) {
			console.warn(`[limits] ${path.split("?")[0]} answered ${response.status}`);
			await response.body?.cancel();
			return null;
		}
		return (await response.json()) as T;
	} catch (error) {
		console.warn("[limits]", String(error));
		return null;
	}
};

export const fetchQuota = (key: string, fetcher: Fetcher = fetch) => get<Quota>(key, "/api-quota", fetcher);

export async function fetchSentDays(key: string, from: number, to: number, fetcher: Fetcher = fetch): Promise<DaySent[] | null> {
	const query = `date_from=${Math.floor(from / 1000)}&date_to=${Math.floor(to / 1000)}&event[]=sent&group_by=days`;
	const answer = await get<{ data?: { stats?: { date: number | string; sent?: number }[] } }>(key, `/analytics/date?${query}`, fetcher);
	const stats = answer?.data?.stats;
	if (!Array.isArray(stats)) return null;
	return stats
		.map((day) => ({ date: new Date(Number(day.date) * 1000).toISOString().slice(0, 10), sent: Number(day.sent) || 0 }))
		.filter((day) => day.sent > 0);
}

export const utcDay = (ms: number) => Date.UTC(new Date(ms).getUTCFullYear(), new Date(ms).getUTCMonth(), new Date(ms).getUTCDate());

/** The 30 days MailerSend counts now: from the last renewal when it is known, otherwise the last 30 days with today. */
export function periodWindow(settings: LimitSettings, now: number): { start: number; end: number | null } {
	const renewal = /^\d{4}-\d{2}-\d{2}$/.test(settings.period_start) ? Date.parse(`${settings.period_start}T00:00:00Z`) : NaN;
	if (Number.isNaN(renewal) || renewal > now) return { start: utcDay(now) - (PERIOD_DAYS - 1) * DAY_MS, end: null };
	const start = renewal + Math.floor((now - renewal) / (PERIOD_DAYS * DAY_MS)) * PERIOD_DAYS * DAY_MS;
	return { start, end: start + PERIOD_DAYS * DAY_MS };
}

export const sentSince = (days: DaySent[], start: number) => days.reduce((sum, day) => sum + (Date.parse(`${day.date}T00:00:00Z`) >= start ? day.sent : 0), 0);

/** The numbers from what is known: MailerSend's answers when there are some, our own count otherwise. */
export function computeLimits(
	settings: LimitSettings,
	input: { quota: Quota | null; used: number | null; days: DaySent[]; localToday: number; localPeriod: number },
	now: number,
): Limits {
	const window = periodWindow(settings, now);
	const remaining = input.quota?.remaining ?? Math.max(0, DAILY_QUOTA - input.localToday);
	const used = input.used ?? input.localPeriod;
	return {
		daily: {
			quota: input.quota?.quota ?? DAILY_QUOTA,
			remaining,
			reset: input.quota?.reset ?? new Date(utcDay(now) + DAY_MS).toISOString(),
			room: Math.max(0, remaining - settings.daily_reserve),
			exact: input.quota !== null,
		},
		period: {
			allowance: settings.allowance,
			reserve: settings.reserve,
			used,
			room: Math.max(0, settings.allowance - settings.reserve - used),
			start: window.start,
			end: window.end,
			exact: input.used !== null,
		},
		days: input.days.filter((day) => Date.parse(`${day.date}T00:00:00Z`) >= window.start),
		settings,
	};
}

/** When a campaign that has no room may try again, and why. */
export function nextTry(limits: Limits, now: number): { at: number; reason: "daily" | "period" } {
	if (limits.period.room <= 0)
		// A known renewal frees everything at once; in a rolling window the oldest day leaves at the next midnight.
		return { at: (limits.period.end ?? utcDay(now) + DAY_MS) + 2 * 60 * 1000, reason: "period" };
	return { at: Date.parse(limits.daily.reset) + 2 * 60 * 1000 || now + 15 * 60 * 1000, reason: "daily" };
}

// ---- reading them, for the worker ------------------------------------------------------------------------------------

/** The slice of D1 used here. */
export interface LimitsDb {
	prepare(query: string): { bind(...values: unknown[]): { all<T = Record<string, unknown>>(): Promise<{ results: T[] }>; run(): Promise<unknown> } };
}

type Row = LimitSettings & { period_used: number; checked_at: number; checked_start: number; period_days: string };

/**
 * The limits now. MailerSend's daily quota is asked every time (free); its 30-day count at most every 10 minutes, with the
 * campaign emails sent since added from our own table.
 */
export async function readLimits(db: LimitsDb, key: string | undefined, now = Date.now(), fetcher: Fetcher = fetch, fresh = false): Promise<Limits> {
	const all = async <T>(sql: string, ...args: unknown[]) =>
		(
			await db
				.prepare(sql)
				.bind(...args)
				.all<T>()
		).results;
	const [row] = await all<Row>(
		"SELECT allowance, period_start, reserve, daily_reserve, period_used, checked_at, checked_start, period_days FROM mail_limits WHERE id = 1",
	);
	const settings: LimitSettings = row
		? { allowance: row.allowance, period_start: row.period_start, reserve: row.reserve, daily_reserve: row.daily_reserve }
		: DEFAULT_LIMITS;
	const window = periodWindow(settings, now);
	const campaignSent = async (since: number) =>
		(await all<{ n: number }>("SELECT COUNT(*) AS n FROM email_campaign_recipients WHERE status = 'sent' AND updated_at >= ?", since))[0]?.n ?? 0;

	const quota = key ? await fetchQuota(key, fetcher) : null;
	let used: number | null = null;
	let days: DaySent[] = [];
	const cached = row && row.checked_start === window.start && now - row.checked_at < CHECK_EVERY_MS && !fresh;
	if (key && !cached) {
		const read = await fetchSentDays(key, window.start, now, fetcher);
		if (read) {
			days = read;
			used = sentSince(read, window.start);
			await db
				.prepare("UPDATE mail_limits SET period_used = ?, checked_at = ?, checked_start = ?, period_days = ? WHERE id = 1")
				.bind(used, now, window.start, JSON.stringify(read))
				.run();
		}
	}
	if (used === null && row && row.checked_start === window.start && row.checked_at) {
		used = row.period_used + (await campaignSent(row.checked_at));
		days = (JSON.parse(row.period_days || "[]") as DaySent[]) ?? [];
	}
	return computeLimits(settings, { quota, used, days, localToday: await campaignSent(utcDay(now)), localPeriod: await campaignSent(window.start) }, now);
}
