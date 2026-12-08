import { DESIGN_INSTRUCTIONS, POLYTONIC_PROOFREADING, POLYTONIC_RULES, type DesignRequest } from "./designPrompt";

/**
 * Lays a «Μαζικά email» draft out as a designed email (the brief: designPrompt.ts). DeepSeek V4.1 Flash, on the school's own
 * DeepSeek account (secret `DEEPSEEK_API_KEY`, well under a cent per email); without a key, or when DeepSeek fails, the same
 * model on Cloudflare's free daily allowance.
 *
 * Only the draft goes to the model, with the names of its files: never recipients. The answer is raw JSON: the site
 * reads it into blocks (lib/campaigns/design.ts), checks the facts and may ask again (lib/campaigns/review.server.ts).
 */

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const DEEPSEEK_MODEL = "deepseek-flash";
const CLOUDFLARE_MODEL = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";
const TIMEOUT_MS = 60_000;
const MAX_TOKENS = 12_000;

/** The slice of the `AI` binding used here. */
export interface DesignAi {
	run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface DesignAnswer {
	design: unknown;
	/** Cloudflare's free units, 0 when DeepSeek answered. */
	neurons: number;
	provider: "deepseek" | "cloudflare";
}

type Completion = { response?: unknown; choices?: { message?: { content?: unknown }; finish_reason?: string }[]; usage?: { neurons?: number } };

/** The JSON object in a chat answer; throws when there is none (JSON mode may answer only blanks) or it was cut off. */
export function answerJson(completion: unknown): unknown {
	const out = completion as Completion;
	const choice = out.choices?.[0];
	if (choice?.finish_reason === "length") throw new Error("the answer was cut off");
	const raw = out.response ?? choice?.message?.content;
	if (typeof raw === "object" && raw !== null) return raw;
	const text = String(raw ?? "");
	const start = text.indexOf("{");
	if (start < 0) throw new Error("no JSON in the answer");
	return JSON.parse(text.slice(start, text.lastIndexOf("}") + 1));
}

type Env = { DEEPSEEK_API_KEY?: string; AI?: DesignAi };
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** One question to the model. `think` makes it plan first: a better layout, three times the wait. */
async function ask(env: Env, system: string, user: object, think: boolean, fetcher: Fetcher): Promise<DesignAnswer> {
	const messages = [
		{ role: "system", content: system },
		{ role: "user", content: JSON.stringify(user) },
	];
	if (env.DEEPSEEK_API_KEY) {
		try {
			const response = await fetcher(DEEPSEEK_URL, {
				method: "POST",
				headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
				body: JSON.stringify({
					model: DEEPSEEK_MODEL,
					messages,
					thinking: { type: think ? "enabled" : "disabled" },
					...(think ? { reasoning_effort: "low" } : {}),
					response_format: { type: "json_object" },
					max_tokens: MAX_TOKENS,
				}),
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			// 401 a wrong key, 402 no balance: worth a line in the logs, the free copy answers meanwhile.
			if (!response.ok) throw new Error(`DeepSeek responded ${response.status}`);
			return { design: answerJson(await response.json()), neurons: 0, provider: "deepseek" };
		} catch (error) {
			console.warn("[design]", String(error));
		}
	}
	if (!env.AI) throw new Error("no model available");
	const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Cloudflare AI: no answer")), TIMEOUT_MS));
	const effort = think ? { reasoning_effort: "low" } : { reasoning_effort: "none", chat_template_kwargs: { thinking: false } };
	const completion = await Promise.race([env.AI.run(CLOUDFLARE_MODEL, { messages, max_tokens: MAX_TOKENS, ...effort }), timeout]);
	return { design: answerJson(completion), neurons: (completion as Completion).usage?.neurons ?? 0, provider: "cloudflare" };
}

/**
 * The first design thinks; a small edit (`current`) answers at once. Thinking about polytonic accents never ends (14,000
 * tokens for half a page), while without it the model corrects them all: so a polytonic draft is proofread first.
 */
export async function designEmail(env: Env, request: DesignRequest, fetcher: Fetcher = (url, init) => fetch(url, init)): Promise<DesignAnswer> {
	if (request.script === "monotonic") return ask(env, DESIGN_INSTRUCTIONS, request, !request.current, fetcher);
	let neurons = 0;
	if (request.script === "polytonic" && !request.current) {
		const { subject, draft } = request;
		const proofread = await ask(env, POLYTONIC_PROOFREADING, { subject, draft }, false, fetcher);
		const corrected = proofread.design as { subject?: unknown; draft?: unknown };
		neurons = proofread.neurons;
		if (typeof corrected.subject === "string" && typeof corrected.draft === "string" && corrected.draft.length > draft.length * 0.9)
			request = { ...request, subject: corrected.subject, draft: corrected.draft };
	}
	const answer = await ask(env, `${DESIGN_INSTRUCTIONS}\n\n${POLYTONIC_RULES}`, request, !request.current, fetcher);
	return { ...answer, neurons: answer.neurons + neurons };
}
