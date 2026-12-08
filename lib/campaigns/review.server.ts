import { callCampaignService } from "@lib/api/routes/emailService";
import { APIError } from "@lib/api/routes/APIError";
import { executeQuery } from "@lib/utils.server";
import { changedFacts } from "./checks";

/**
 * The proofreading of a draft (services/emailWorker/src/review.ts) and its daily limit. Cloudflare gives 10,000 neurons a
 * day for free and a run takes at most about 1,000, so stopping at 8,000 keeps the feature free on any plan.
 */
export const DAILY_NEURONS = 8000;
/** Counted for a run that failed without saying what it used. */
const FAILED_RUN_NEURONS = 300;

const utcDay = () => new Date().toISOString().slice(0, 10);
const addNeurons = (neurons: number) =>
	executeQuery("INSERT INTO email_review_usage (day, neurons) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET neurons = neurons + excluded.neurons", [
		utcDay(),
		neurons,
	]);

export async function reviewCampaign(env: Record<string, any> | undefined, draft: { subject: string; body: string }) {
	const [usage] = await executeQuery<{ neurons: number }>("SELECT neurons FROM email_review_usage WHERE day = ?", [utcDay()]);
	if ((usage?.neurons ?? 0) >= DAILY_NEURONS) throw APIError.conflict("Ο αυτόματος έλεγχος έφτασε το σημερινό δωρεάν όριο. Δοκιμάστε ξανά αύριο.");
	const response = await callCampaignService(env, "/review", draft).catch((error) => {
		console.error("[campaign-review]", error);
		return null;
	});
	if (!response?.ok) {
		if (response) await addNeurons(FAILED_RUN_NEURONS);
		throw APIError.conflict("Ο αυτόματος έλεγχος δεν απάντησε. Δοκιμάστε ξανά σε λίγο· το email στέλνεται και χωρίς αυτόν.");
	}
	const { neurons, ...review } = (await response.json()) as { subject: string; body: string; notes: string[]; neurons: number };
	await addNeurons(neurons || FAILED_RUN_NEURONS);
	return { ...review, ...changedFacts(`${draft.subject}\n${draft.body}`, `${review.subject}\n${review.body}`) };
}
