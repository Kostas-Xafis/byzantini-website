/** What MailerSend's limits mean for one campaign: how much fits, until when it goes, from when the rest can. */
import { expect, test } from "bun:test";
import { describePlan, sendingPlan, type MailLimitsView } from "@lib/campaigns/limits";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 10, 15);
const settings = { allowance: 5000, period_start: "", reserve: 300, daily_reserve: 100 };
const limits = (room: { daily: number; period: number }, end: number | null = null): NonNullable<MailLimitsView["limits"]> => ({
	daily: { quota: 1000, remaining: room.daily + 100, reset: "2026-12-11T00:00:00Z", room: room.daily, exact: true },
	period: { allowance: 5000, reserve: 300, used: 4700 - room.period, room: room.period, start: NOW - 29 * DAY, end, exact: true },
	days: [
		{ date: "2026-11-26", sent: 697 },
		{ date: "2026-12-05", sent: 630 },
	],
});

test("all of it today, or over several days at about 900 a day", () => {
	expect(sendingPlan(500, limits({ daily: 846, period: 3300 }), settings, 0, NOW)).toEqual({
		fits: 500,
		later: 0,
		finishBy: Date.UTC(2026, 11, 10),
		laterFrom: null,
	});
	// 846 today, then 900 a day; the 200 queued before it go first.
	const big = sendingPlan(2500, limits({ daily: 846, period: 3300 }), settings, 200, NOW);
	expect(big).toMatchObject({ fits: 2500, later: 0, finishBy: Date.UTC(2026, 11, 13) });
	expect(describePlan(2500, big, NOW)).toContain("έως");
});

test("what does not fit in the 30 days waits: for the renewal, or for old days to leave the count", () => {
	const known = sendingPlan(1000, limits({ daily: 846, period: 600 }, Date.UTC(2026, 11, 20)), settings, 0, NOW);
	expect(known).toMatchObject({ fits: 600, later: 400, laterFrom: Date.UTC(2026, 11, 20) });
	// Rolling: the 697 of 26 November leave on 26 December, which frees the 400.
	const rolling = sendingPlan(1000, limits({ daily: 846, period: 600 }), settings, 0, NOW);
	expect(rolling).toMatchObject({ fits: 600, later: 400, laterFrom: Date.UTC(2026, 11, 26) });
	expect(describePlan(1000, rolling, NOW)).toContain("400 από τα 1000 δεν χωρούν");
	expect(sendingPlan(100, limits({ daily: 0, period: 0 }), settings, 0, NOW).fits).toBe(0);
});
