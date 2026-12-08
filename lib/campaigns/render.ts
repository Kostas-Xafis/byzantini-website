import { parseAnnouncement } from "@lib/announcements/format";
import { CAMPAIGN_SHELL } from "./shell";

/**
 * A campaign's text → the email (client-safe: the panel's preview and the server freeze the same HTML). The body uses the
 * marks of the announcements (lib/announcements/format.ts), so nothing typed there can inject markup. The result keeps
 * `{{token}}` and the `<!--unsubscribe-->` comments: the emails worker fills or drops the unsubscribe link per recipient.
 */

export const SITE_URL = "https://musicschool-metamorfosi.gr";

export type CampaignFile = {
	/** R2 key: `emails/files/…` (public: mail clients load it) or `emails/attachments/…` (private: the worker attaches it). */
	key: string;
	name: string;
	type: string;
	size: number;
	kind: "image" | "attachment";
};

export type CampaignContent = { subject: string; body: string; button_label: string; button_url: string; files: CampaignFile[] };

const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,'Segoe UI',Tahoma,sans-serif";
const BRAND = "#9c1006";
const TEXT = `${FONT};font-size:18px;line-height:1.6;color:#222222`;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** The worker fills `{{token}}`: typed braces must not reach it. */
const noBraces = (html: string) => html.replace(/\{\{/g, "&#123;&#123;");
const publicUrl = (key: string, origin: string) => `${origin}/${key.split("/").map(encodeURIComponent).join("/")}`;

const inline = (html: string) => html.replace(/<a href="\/(?!\/)/g, `<a href="${SITE_URL}/`).replace(/<a /g, `<a style="color:${BRAND};font-weight:700" `);

/** `origin`: where the images load from. The panel passes its own address, the sent email has the site's. */
export function renderCampaignHtml(content: CampaignContent, origin = SITE_URL): string {
	const blocks = parseAnnouncement(content.body);
	const html = blocks.map((block) => {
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
	const attached = content.files.filter((file) => file.kind === "attachment");
	if (attached.length)
		html.push(
			`<p style="${TEXT};font-size:15px;color:#555555;margin:0 0 16px">📎 Συνημμένα: ${attached.map((file) => escapeHtml(file.name)).join(", ")}</p>`,
		);

	const first = blocks[0] ? ("items" in blocks[0] ? blocks[0].items[0]!.text : blocks[0].text) : "";
	// The inbox shows this next to the title: the greeting says nothing, so the second paragraph follows it.
	const second = blocks[1] ? ("items" in blocks[1] ? blocks[1].items[0]!.text : blocks[1].text) : "";
	const preview = (first.length < 70 ? `${first} ${second}` : first).trim().slice(0, 140) || content.subject;
	return CAMPAIGN_SHELL.replace("{{preview}}", () => noBraces(escapeHtml(preview))).replace("{{content}}", () => noBraces(html.join("")));
}

/** The plain-text part that goes with the HTML (spam filters look for it). */
export function renderCampaignText(content: CampaignContent): string {
	const links = (html: string, text: string) => {
		const hrefs = [...html.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]!.replace(/&amp;/g, "&").replace(/^\//, `${SITE_URL}/`));
		const missing = hrefs.filter((href) => !text.includes(href.replace(/^mailto:/, "")));
		return missing.length ? `${text} (${missing.join(", ")})` : text;
	};
	const parts = parseAnnouncement(content.body).map((block) =>
		"items" in block
			? block.items.map((item, i) => `${block.kind === "ol" ? `${block.start + i}.` : "-"} ${links(item.html, item.text)}`).join("\n")
			: links(block.html, block.text),
	);
	if (content.button_url) parts.push(`${content.button_label || "Περισσότερα"}: ${content.button_url}`);
	for (const image of content.files.filter((file) => file.kind === "image")) parts.push(`${image.name}: ${publicUrl(image.key, SITE_URL)}`);
	parts.push("Σχολή Βυζαντινής & Παραδοσιακής Μουσικής\nΙερού Ναού Μεταμορφώσεως του Σωτήρος\n" + SITE_URL);
	return (
		parts.join("\n\n").replace(/\{\{/g, "{ {") +
		`<!--unsubscribe-->\n\nΑπεγγραφή από τις ενημερώσεις: ${SITE_URL}/unsubscribe?token={{token}}<!--/unsubscribe-->`
	);
}
