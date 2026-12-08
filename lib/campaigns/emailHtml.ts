/** What the plain and the designed emails share: addresses, fonts, escaping (client-safe). */

export const SITE_URL = "https://musicschool-metamorfosi.gr";

export type CampaignFile = {
	/** R2 key: `emails/files/…` (public: mail clients load it) or `emails/attachments/…` (private: the worker attaches it). */
	key: string;
	name: string;
	type: string;
	size: number;
	kind: "image" | "attachment";
};

export const FONT = "font-family:'Helvetica Neue',Helvetica,Arial,'Segoe UI',Tahoma,sans-serif";
export const BRAND = "#9c1006";
export const TEXT = `${FONT};font-size:18px;line-height:1.6;color:#222222`;

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** The worker fills `{{token}}`: typed braces must not reach it. */
export const noBraces = (html: string) => html.replace(/\{\{/g, "&#123;&#123;");
export const publicUrl = (key: string, origin: string) => `${origin}/${key.split("/").map(encodeURIComponent).join("/")}`;

export const inline = (html: string) =>
	html.replace(/<a href="\/(?!\/)/g, `<a href="${SITE_URL}/`).replace(/<a /g, `<a style="color:${BRAND};font-weight:700" `);
