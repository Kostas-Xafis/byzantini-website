import { expect, test } from "bun:test";
import { parseReview, reviewDraft } from "../src/review";

const answer = (content: unknown, finish_reason = "stop") => ({ choices: [{ message: { content }, finish_reason }], usage: { neurons: 84 } });

test("reads the draft out of the model's answer and drops a heading that repeats the title", () => {
	const draft = { subject: "Πρόσκληση — εκδήλωση", body: "## Πρόσκληση, εκδήλωση\n\nΑγαπητοί,\nελάτε — όλοι.", notes: ["Λείπει η ώρα.", "", 3] };
	expect(parseReview(answer("```json\n" + JSON.stringify(draft) + "\n```"))).toEqual({
		subject: "Πρόσκληση, εκδήλωση",
		body: "Αγαπητοί,\nελάτε, όλοι.",
		notes: ["Λείπει η ώρα."],
		neurons: 84,
	});
});

test("refuses an answer that was cut off or is no draft", () => {
	expect(() => parseReview(answer('{"subject":"α","body":"β"}', "length"))).toThrow();
	expect(() => parseReview(answer("Συγγνώμη, δεν μπορώ."))).toThrow();
	expect(() => parseReview(answer({ subject: "α", body: " " }))).toThrow();
});

test("a link shown as its own address becomes a plain one, or the word before it", () => {
	const url = "https://forms.gle/a";
	expect(parseReview(answer({ subject: "α", body: `Πατήστε εδώ [${url}](${url}) ή [${url}](${url}).` })).body).toBe(`Πατήστε [εδώ](${url}) ή ${url}.`);
});

test("the second model checks the first one's text; either alone is enough", async () => {
	const asked: string[] = [];
	const ai = (fail: RegExp) => ({
		run: async (model: string, input: any) => {
			asked.push(JSON.parse(input.messages[1].content).body);
			if (fail.test(model)) throw new Error("down");
			return answer({ subject: "α", body: model.includes("gemma") ? "πρώτο" : "δεύτερο", notes: [] });
		},
	});
	expect(await reviewDraft(ai(/none/), { subject: "α", body: "πρόχειρο" })).toMatchObject({ body: "δεύτερο", neurons: 168 });
	expect(asked).toEqual(["πρόχειρο", "πρώτο"]);
	expect((await reviewDraft(ai(/gpt/), { subject: "α", body: "πρόχειρο" })).body).toBe("πρώτο");
	expect((await reviewDraft(ai(/gemma/), { subject: "α", body: "πρόχειρο" })).body).toBe("δεύτερο");
	expect(reviewDraft(ai(/./), { subject: "α", body: "πρόχειρο" })).rejects.toThrow();
});
