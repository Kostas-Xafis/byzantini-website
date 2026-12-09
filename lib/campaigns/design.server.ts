import type { z } from "astro/zod";
import { APIError } from "@lib/api/routes/APIError";
import { callCampaignService } from "@lib/api/routes/emailService";
import type { z_CampaignDesign, z_CampaignDesignInput } from "@lib/api/schemas";
import { executeQuery } from "@lib/utils.server";
import { changedFacts, wrongWeekdays } from "./checks";
import { designText, isPolytonic, layoutOf, readDesign, wordChanges, type Design } from "./design";
import { SITE_URL } from "./emailHtml";

/**
 * The assistant of «Μαζικά email»: the draft goes to the emails worker's model (services/emailWorker/src/design.ts) and the
 * answer comes back as blocks, with what changed in the facts and the words. A first design that lost a fact is asked for
 * once more. Nothing is stored here: the panel saves the design with the draft.
 *
 * Limits: DAILY_RUNS against a runaway page (the school pays DeepSeek, well under a cent per run) and DAILY_NEURONS so that
 * the spare Cloudflare model stays inside its free 10,000 a day.
 */
const DAILY_RUNS = 150;
const DAILY_NEURONS = 8000;
/** A second try only when the first one was quick: the page waits for both. */
const RETRY_WITHIN_MS = 40_000;

type Input = z.infer<typeof z_CampaignDesignInput>;
type Output = z.infer<typeof z_CampaignDesign>;
type Answer = { design: Record<string, unknown>; neurons: number };

const AUDIENCE = {
	students: "μαθητές κάθε ηλικίας, παιδιά και ενήλικες (για τους ανήλικους, και οι γονείς τους)",
	teachers: "καθηγητές",
	newsletter: "φίλοι της Σχολής (λίστα ενημερώσεων)",
} as const;
/** Pages the secretariat may ask for by name in the chat. */
const SCHOOL_LINKS = { ιστοσελίδα: `${SITE_URL}/`, εγγραφές: `${SITE_URL}/eggrafes/`, επικοινωνία: `${SITE_URL}/epikoinonia/` };

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim() !== "") : []);

async function askWorker(env: Record<string, any> | undefined, request: object): Promise<Answer> {
	const day = new Date().toISOString().slice(0, 10);
	const [usage] = await executeQuery<{ neurons: number; runs: number }>(
		"INSERT INTO email_review_usage (day, runs) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET runs = runs + 1 RETURNING neurons, runs",
		[day],
	);
	if (usage && (usage.runs > DAILY_RUNS || usage.neurons >= DAILY_NEURONS))
		throw APIError.conflict("Ο βοηθός έφτασε το σημερινό όριο. Δοκιμάστε ξανά αύριο· το email στέλνεται και χωρίς αυτόν.");
	const response = await callCampaignService(env, "/design", { request }).catch((error) => {
		console.error("[campaign-design]", error);
		return null;
	});
	if (!response?.ok) throw APIError.conflict("Ο βοηθός δεν απάντησε. Δοκιμάστε ξανά σε λίγο· το email στέλνεται και χωρίς αυτόν.");
	const answer = (await response.json()) as Answer;
	if (answer.neurons) await executeQuery("UPDATE email_review_usage SET neurons = neurons + ? WHERE day = ?", [answer.neurons, day]);
	return answer;
}

export async function designCampaign(env: Record<string, any> | undefined, input: Input): Promise<Output> {
	const { message } = input;
	const written = input.design ? designText(input.design) : input.body;
	if (!written.trim()) throw APIError.badRequest("Γράψτε πρώτα το κείμενο");
	const current = input.again ? null : input.design;
	if (current && !message) throw APIError.badRequest("Γράψτε τι να αλλάξει");

	const images = input.files.filter((file) => file.kind === "image");
	const button = input.design || !input.button_url ? undefined : { label: input.button_label, url: input.button_url };
	const before = [input.subject, written, button && `${button.label} ${button.url}`].filter(Boolean).join("\n");
	const recent = await executeQuery<{ design: string }>("SELECT design FROM email_campaigns WHERE design <> '' AND id <> ? ORDER BY id DESC LIMIT 4", [
		input.id ?? 0,
	]);
	const layouts = recent.map((row) => layoutOf(JSON.parse(row.design) as Design));
	const request = {
		today: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Athens" }),
		audience: [...new Set(input.audience.map((group) => AUDIENCE[group.type]))].join(", "),
		script: /τονικ/i.test(message) ? "as requested" : isPolytonic(written) ? "polytonic" : "monotonic",
		subject: input.subject,
		draft: current ? "" : written,
		button,
		images: images.map((image) => image.name),
		attachments: input.files.filter((file) => file.kind === "attachment").map((file) => file.name),
		recent_layouts: input.again && input.design ? [layoutOf(input.design), ...layouts] : layouts,
		...(message ? { request: message } : {}),
		...(current
			? {
					current: {
						badge: current.badge,
						blocks: current.blocks.map((block) =>
							block.t === "image"
								? { t: "image", n: images.findIndex((image) => image.key === block.key) + 1, size: block.size, caption: block.caption }
								: block,
						),
					},
					chat: input.chat,
					school_links: SCHOOL_LINKS,
				}
			: {}),
	};
	const source = [before, input.body, input.button_url, message, ...input.chat, ...(current ? Object.values(SCHOOL_LINKS) : [])].join("\n");

	const read = ({ design: raw }: Answer) => {
		const design = readDesign(raw, { images: images.map((image) => image.key), source, first: !current });
		const subject =
			(typeof raw?.subject === "string" &&
				raw.subject
					.replace(/\s*—\s*/g, ", ")
					.trim()
					.slice(0, 200)) ||
			input.subject;
		const after = design ? `${subject}\n${design.badge}\n${designText(design)}` : before;
		// The card prints no year, and «20/12» becomes «20 Δεκεμβρίου»: its date counts as kept. The year of the event
		// is not news either (a badge «Χριστούγεννα 2026»).
		const dates = design?.blocks.map((block) => (block.t === "event" ? block.date.replace(/-/g, " ") : "")).join(" ");
		const facts = {
			lost: changedFacts(before, `${after}\n${dates}`).lost,
			added: changedFacts(`${before}\n${message}\n${dates?.replace(/(\d{4}) \d+ \d+/g, "$1")}`, after).added,
		};
		return { raw, design, subject, after, facts };
	};
	const started = Date.now();
	let answer = read(await askWorker(env, request));
	if (!current && (!answer.design || answer.facts.lost.length) && Date.now() - started < RETRY_WITHIN_MS) {
		const problem = answer.design ? `Your first answer left out: ${answer.facts.lost.join(", ")}` : "Your first answer had no usable blocks.";
		const second = await askWorker(env, { ...request, problem }).then(read, () => null);
		if (second?.design && (!answer.design || second.facts.lost.length < answer.facts.lost.length)) answer = second;
	}
	const { raw, design, subject, after, facts } = answer;
	const reply = typeof raw?.reply === "string" ? raw.reply.replace(/\s*—\s*/g, ", ").trim() : "";
	if (!design && !(current && reply)) throw APIError.conflict("Ο βοηθός δεν τα κατάφερε αυτή τη φορά. Δοκιμάστε ξανά.");
	return {
		subject: design ? subject : input.subject,
		design,
		reply,
		notes: [...(current ? [] : wrongWeekdays(before)), ...strings(raw.notes)].slice(0, 8),
		facts,
		words: design ? wordChanges(before, after) : { fixed: [], lost: [], added: [] },
	};
}
