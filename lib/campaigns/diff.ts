/**
 * What the proofreading changed, word by word (client-safe). Only accents, capitals, punctuation and layout may change
 * silently: every other difference is marked, so whoever accepts the text sees a lost or swapped word at a glance.
 */

export type DiffPart = { text: string; change: "same" | "added" | "removed" };

/** The text as read: links as «κείμενο (διεύθυνση)», no marks. */
const readable = (text: string) =>
	text
		.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "$1 ($2)")
		.replace(/\*\*/g, "")
		.replace(/^#{1,3}\s+/gm, "")
		.replace(/^[-*]\s+/gm, "• ");

const keyOf = (word: string) =>
	word
		.normalize("NFD")
		.replace(/[^\p{L}\p{N}]/gu, "")
		.toLowerCase()
		.replace(/ς/g, "σ");

export function diffWords(before: string, after: string): DiffPart[] {
	const old = readable(before)
		.split(/\s+/)
		.map((text) => ({ text, key: keyOf(text) }))
		.filter((word) => word.key);
	// The words of the new text with the space after each, so it reads as it is laid out.
	const next = (readable(after).match(/\S+\s*/g) ?? []).map((text) => ({ text, key: keyOf(text) }));
	const words = next.filter((word) => word.key);

	// Longest common subsequence, from the end.
	const width = words.length + 1;
	const common = new Uint16Array((old.length + 1) * width);
	for (let i = old.length - 1; i >= 0; i--)
		for (let j = words.length - 1; j >= 0; j--)
			common[i * width + j] =
				old[i]!.key === words[j]!.key ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);

	const parts: DiffPart[] = [];
	const push = (text: string, change: DiffPart["change"]) => {
		const last = parts.at(-1);
		if (last?.change === change) last.text += text;
		else parts.push({ text, change });
	};
	let i = 0;
	let j = 0;
	for (const word of next) {
		if (!word.key) {
			push(word.text, "same");
			continue;
		}
		while (i < old.length && old[i]!.key !== word.key && common[(i + 1) * width + j]! >= common[i * width + j + 1]!) push(`${old[i++]!.text} `, "removed");
		if (i < old.length && old[i]!.key === word.key) {
			push(word.text, "same");
			i++;
		} else push(word.text, "added");
		j++;
	}
	while (i < old.length) push(` ${old[i++]!.text}`, "removed");
	return parts;
}
