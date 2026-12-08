import { expect, test } from "bun:test";
import { answerJson, designEmail } from "../src/design";
import { DESIGN_INSTRUCTIONS, POLYTONIC_RULES, type DesignRequest } from "../src/designPrompt";

const request: DesignRequest = { today: "2026-12-08", audience: "μαθητές", script: "monotonic", subject: "α", draft: "β", images: [], attachments: [], recent_layouts: [] };
const completion = (content: unknown, finish_reason = "stop") => ({ choices: [{ message: { content }, finish_reason }], usage: { neurons: 300 } });
const AI = { run: async () => completion('{"blocks":["cloudflare"]}') };

test("reads the JSON of an answer; blanks, prose or a cut answer are errors", () => {
	expect(answerJson(completion('```json\n{"a":1}\n```'))).toEqual({ a: 1 });
	expect(answerJson({ response: { a: 1 } })).toEqual({ a: 1 });
	for (const bad of [completion("   "), completion("Συγγνώμη"), completion('{"a":1}', "length")]) expect(() => answerJson(bad)).toThrow();
});

test("DeepSeek with the key; the same model on Cloudflare without it or when DeepSeek fails", async () => {
	const calls: { url: string; init: RequestInit }[] = [];
	const deepseek = (status: number) => async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return Response.json(completion('{"blocks":["deepseek"]}'), { status });
	};
	expect(await designEmail({ DEEPSEEK_API_KEY: "k", AI }, request, deepseek(200))).toEqual({ design: { blocks: ["deepseek"] }, neurons: 0, provider: "deepseek" });
	expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ model: "deepseek-flash", response_format: { type: "json_object" } });
	expect(await designEmail({ DEEPSEEK_API_KEY: "k", AI }, request, deepseek(402))).toMatchObject({ provider: "cloudflare", neurons: 300 });
	expect((await designEmail({ AI }, request, deepseek(200))).provider).toBe("cloudflare");
	expect(calls).toHaveLength(2);
	expect(designEmail({ DEEPSEEK_API_KEY: "k" }, request, deepseek(500))).rejects.toThrow();
});

test("a first design thinks, a small edit does not; a polytonic draft is proofread first", async () => {
	const bodies: any[] = [];
	const deepseek = async (_: string, init: RequestInit) => {
		bodies.push(JSON.parse(init.body as string));
		return Response.json(completion('{"subject":"ἀ","draft":"β","blocks":[]}'));
	};
	const env = { DEEPSEEK_API_KEY: "k" };
	await designEmail(env, request, deepseek);
	await designEmail(env, { ...request, current: {}, request: "γ" }, deepseek);
	expect(bodies.map((b) => b.thinking.type)).toEqual(["enabled", "disabled"]);
	await designEmail(env, { ...request, script: "polytonic" }, deepseek);
	expect(bodies).toHaveLength(4);
	expect(JSON.parse(bodies[3].messages[1].content).subject).toBe("ἀ");
	expect(bodies[3].messages[0].content).toContain(POLYTONIC_RULES);
});

test("the instructions follow the owner's rule: no long dash anywhere the model could copy it from", () => {
	expect(DESIGN_INSTRUCTIONS).not.toContain("—");
});
