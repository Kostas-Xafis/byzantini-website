import { announcementPlainText, parseAnnouncement } from "@lib/announcements/format";
import { designText, type Design } from "./design";
import { designHtml } from "./designHtml";
import { BRAND, escapeHtml, FONT, inline, noBraces, publicUrl, SITE_URL, TEXT, type CampaignFile } from "./emailHtml";
import { CAMPAIGN_SHELL } from "./shell";

/**
 * A campaign → the email (client-safe: the panel's preview and the server freeze the same HTML). The body uses the marks
 * of the announcements (lib/announcements/format.ts), or a design draws it (design.ts), so nothing typed can inject
 * markup. The result keeps `{{token}}` and the `<!--unsubscribe-->` comments: the emails worker fills or drops the
 * unsubscribe link per recipient.
 */

export { SITE_URL, type CampaignFile };

export type CampaignContent = {
	subject: string;
	body: string;
	button_label: string;
	button_url: string;
	files: CampaignFile[];
	/** The designed layout; null = the plain text of `body`, then the button and the images. */
	design: Design | null;
};

/** `origin`: where the images load from. The panel passes its own address (and `marks`), the sent email has the site's. */
export function renderCampaignHtml(content: CampaignContent, origin = SITE_URL, marks = false): string {
	const attached = content.files.filter((file) => file.kind === "attachment");
	const attachments = attached.length
		? `<p style="${TEXT};font-size:15px;color:#555555;margin:0 0 16px">📎 Συνημμένα: ${attached.map((file) => escapeHtml(file.name)).join(", ")}</p>`
		: "";
	const html = content.design ? designHtml(content.design, content.files, origin, attachments, marks) : plainHtml(content, origin) + attachments;
	// The inbox shows the beginning next to the title.
	const beginning = announcementPlainText(content.design ? designText(content.design) : content.body);
	return CAMPAIGN_SHELL.replace("{{preview}}", () => noBraces(escapeHtml(beginning.slice(0, 140) || content.subject))).replace("{{content}}", () =>
		noBraces(html),
	);
}

function plainHtml(content: CampaignContent, origin: string): string {
	const html = parseAnnouncement(content.body).map((block) => {
		if (block.kind === "ul" || block.kind === "ol") {
			const items = block.items.map((item) => `<li style="margin:0 0 8px">${inline(item.html)}</li>`).join("");
			const start = block.kind === "ol" && block.start !== 1 ? ` start="${block.start}"` : "";
			return `<${block.kind}${start} style="${TEXT};margin:0 0 16px;padding-left:26px">${items}</${block.kind}>`;
		}
		if (block.kind === "p") return `<p style="${TEXT};margin:0 0 16px">${inline(block.html)}</p>`;
		return `<${block.kind} style="${FONT};font-size:${block.kind === "h2" ? 21 : 18}px;line-height:1.35;color:${BRAND};margin:24px 0 10px">${inline(block.html)}</${block.kind}>`;
	});
	if (content.button_url)
		html.push(
			`<p style="text-align:center;margin:10px 0 24px"><a href="${escapeHtml(content.button_url)}" target="_blank" ` +
				`style="${FONT};display:inline-block;background-color:${BRAND};color:#ffffff;border-radius:6px;padding:13px 30px;font-size:16px;font-weight:700;text-decoration:none">` +
				`${escapeHtml(content.button_label || "Περισσότερα")}</a></p>`,
		);
	for (const image of content.files.filter((file) => file.kind === "image")) {
		const url = escapeHtml(publicUrl(image.key, origin));
		html.push(
			`<p style="text-align:center;margin:0 0 20px"><a href="${url}" target="_blank"><img src="${url}" alt="${escapeHtml(image.name)}" width="480" ` +
				`style="display:block;margin:0 auto;width:100%;max-width:480px;height:auto;border:0;border-radius:6px"></a></p>`,
		);
	}
	return html.join("");
}

/** The plain-text part that goes with the HTML (spam filters look for it). */
export function renderCampaignText(content: CampaignContent): string {
	const links = (html: string, text: string) => {
		const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&").replace(/^\//, `${SITE_URL}/`));
		const missing = hrefs.filter((href) => !text.includes(href.replace(/^mailto:/, "")));
		return missing.length ? `${text} (${missing.join(", ")})` : text;
	};
	const parts = parseAnnouncement(content.design ? designText(content.design) : content.body).map((block) =>
		"items" in block
			? block.items.map((item, i) => `${block.kind === "ol" ? `${block.start + i}.` : "-"} ${links(item.html, item.text)}`).join("\n")
			: links(block.html, block.text),
	);
	if (content.button_url && !content.design) parts.push(`${content.button_label || "Περισσότερα"}: ${content.button_url}`);
	const placed = (key: string) => !content.design || content.design.blocks.some((block) => block.t === "image" && block.key === key);
	for (const image of content.files.filter((file) => file.kind === "image" && placed(file.key)))
		parts.push(`${image.name}: ${publicUrl(image.key, SITE_URL)}`);
	parts.push("Σχολή Βυζαντινής & Παραδοσιακής Μουσικής\nΙερού Ναού Μεταμορφώσεως του Σωτήρος\n" + SITE_URL);
	return (
		parts.join("\n\n").replace(/\{\{/g, "{ {") +
		`<!--unsubscribe-->\n\nΑπεγγραφή από τις ενημερώσεις: ${SITE_URL}/unsubscribe?token={{token}}<!--/unsubscribe-->`
	);
}
