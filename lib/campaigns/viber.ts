import { blockLines, designIsPolytonic, eventDate, type DesignBlock } from "./design";
import type { CampaignContent, CampaignFile } from "./render";

/**
 * A campaign as a Viber channel post (client-safe: the panel shows the same text). Viber messages are plain text with its
 * own marks (*έντονα*, _πλάγια_), so the blocks become lines with a symbol each; the pictures and files go as messages of
 * their own (lib/viber/post.server.ts).
 */

/** Viber's limits: a text message, a picture's caption. */
export const VIBER_TEXT_MAX = 7000;
export const VIBER_CAPTION_MAX = 768;

/** The announcements' marks → Viber's: **έντονα** → *έντονα*, *πλάγια* → _πλάγια_, [κείμενο](σύνδεσμος) → κείμενο: σύνδεσμος. */
export function viberMarks(text: string): string {
	return text
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) => (label === url ? url : `${label}: ${url}`))
		.replace(/\*\*(.+?)\*\*/g, "\u0001$1\u0001")
		.replace(/(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, "_$1_")
		.replace(/\u0001/g, "*");
}

/** Bold that the italic rule below leaves alone (`viberMarks` turns \u0001 into Viber's *). */
const bold = (text: string) => (text ? `\u0001${text.replace(/\*\*/g, "")}\u0001` : "");

function blockText(block: DesignBlock, polytonic: boolean): string {
	switch (block.t) {
		case "hero":
			return [block.kicker, bold(block.title), block.subtitle].filter(Boolean).join("\n");
		case "heading":
		case "center":
			return bold(block.text);
		case "event": {
			const when = eventDate(block.date, polytonic);
			const day = when ? `${when.weekday} ${when.day} ${when.month}` : "";
			return [`📅 ${[day, block.time].filter(Boolean).join(", ")}`, block.place && `📍 ${block.place}`, block.extra].filter(Boolean).join("\n");
		}
		case "box":
			return [block.title && bold(block.title), ...block.items.map((item) => `${item.icon || "▪️"} ${item.text}`)].filter(Boolean).join("\n");
		case "steps":
			return [block.title && bold(block.title), ...block.items.map((item, i) => `${i + 1}. ${item}`)].filter(Boolean).join("\n");
		case "schedule":
			return [block.title && bold(block.title), ...block.rows.map((row) => `${row.time ? `${bold(row.time)} ` : ""}${row.text}`)]
				.filter(Boolean)
				.join("\n");
		case "quote":
			return [`_${block.text}_`, block.source && `(${block.source})`].filter(Boolean).join("\n");
		case "button":
			return block.url ? `👉 ${block.label}: ${block.url}` : "";
		case "image":
			return "";
		case "divider":
			return "✦ ✦ ✦";
		default:
			return blockLines(block).filter(Boolean).join("\n");
	}
}

/** The body's lines: headings in bold, list marks as bullets. */
function plainText(body: string): string {
	return body
		.split("\n")
		.map((line) => line.replace(/^#{1,4}\s+(.+)$/, (_, text: string) => bold(text)).replace(/^\s*[-•]\s+/, "▪️ "))
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export type ViberPost = {
	text: string;
	/** In the order they come in the email. */
	images: CampaignFile[];
	files: CampaignFile[];
};

export function viberPost(content: CampaignContent): ViberPost {
	const { design } = content;
	const parts: string[] = [];
	if (!design?.blocks.some((block) => block.t === "hero")) parts.push(bold(content.subject));
	if (design) {
		const polytonic = designIsPolytonic(design);
		parts.push(...design.blocks.map((block) => blockText(block, polytonic)));
	} else {
		parts.push(plainText(content.body));
		if (content.button_url) parts.push(`👉 ${content.button_label || "Περισσότερα"}: ${content.button_url}`);
	}
	const keys = design?.blocks.flatMap((block) => (block.t === "image" ? [block.key] : []));
	const images = content.files.filter((file) => file.kind === "image" && (!keys || keys.includes(file.key)));
	if (keys) images.sort((a, b) => keys.indexOf(a.key) - keys.indexOf(b.key));
	return {
		text: viberMarks(parts.filter(Boolean).join("\n\n")).trim(),
		images,
		files: content.files.filter((file) => file.kind === "attachment"),
	};
}
