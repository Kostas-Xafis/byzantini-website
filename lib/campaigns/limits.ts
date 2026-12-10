import type { z } from "astro/zod";
import type { z_MailLimitsView } from "@lib/api/schemas";

/**
 * What MailerSend's limits mean for one campaign (client-safe): how many of its emails fit in the 30 days' allowance,
 * by when they are out (the day's requests: about 900 a day), and from when the rest can go. The numbers come from
 * `EmailCampaigns.limits` (services/emailWorker/src/mailLimits.ts); the queue keeps to them whatever this says.
 */

export type MailLimitsView = z.infer<typeof z_MailLimitsView>;
type Limits = NonNullable<MailLimitsView["limits"]>;

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;

export type SendingPlan = {
	/** Emails of this campaign that fit in the 30 days now (the queued ones go first). */
	fits: number;
	/** The rest: they wait for the allowance. */
	later: number;
	/** The last day the fitting part is sent (a UTC day, ms); today when it all goes today. */
	finishBy: number;
	/** From when the rest can start (ms); null when nothing waits. */
	laterFrom: number | null;
};

export function sendingPlan(total: number, limits: Limits, settings: MailLimitsView["settings"], pending: number, now = Date.now()): SendingPlan {
	const today = now - (now % DAY_MS);
	const perDay = Math.max(1, limits.daily.quota - settings.daily_reserve);
	const fits = Math.max(0, Math.min(total, limits.period.room - pending));
	const later = total - fits;
	let left = pending + fits - limits.daily.room;
	let days = 0;
	while (left > 0) {
		days++;
		left -= perDay;
	}
	let laterFrom: number | null = null;
	if (later > 0) {
		if (limits.period.end !== null) laterFrom = limits.period.end;
		else {
			// The last 30 days: each day's emails leave the count 30 days later.
			const need = pending + total - limits.period.room;
			let freed = 0;
			for (const day of [...limits.days].sort((a, b) => a.date.localeCompare(b.date))) {
				freed += day.sent;
				if (freed >= need) {
					laterFrom = Date.parse(`${day.date}T00:00:00Z`) + PERIOD_DAYS * DAY_MS;
					break;
				}
			}
			laterFrom ??= today + PERIOD_DAYS * DAY_MS;
		}
	}
	return { fits, later, finishBy: today + days * DAY_MS, laterFrom };
}

const dayLabel = (ms: number) => new Date(ms).toLocaleDateString("el-GR", { weekday: "long", day: "numeric", month: "long" });

/** The plan in words, for the send confirmation and the editor. */
export function describePlan(total: number, plan: SendingPlan, now = Date.now()): string {
	const today = now - (now % DAY_MS);
	const parts: string[] = [];
	if (plan.fits)
		parts.push(
			plan.finishBy <= today ? `Φεύγουν όλα σήμερα.` : `Θα σταλούν σταδιακά, έως ${dayLabel(plan.finishBy)} (όριο MailerSend: περίπου 900 την ημέρα).`,
		);
	if (plan.later)
		parts.push(
			`${plan.later === total ? "Κανένα δεν χωράει" : `${plan.later} από τα ${total} δεν χωρούν`} στο πακέτο των 30 ημερών: περιμένουν και φεύγουν μόνα τους από ${dayLabel(plan.laterFrom!)}, χωρίς χρέωση.`,
		);
	return parts.join(" ");
}
