import { renderInline } from "@lib/announcements/format";
import { blockLines, designIsPolytonic, eventDate, type Design, type DesignBlock, type Tone } from "./design";
import { BRAND, escapeHtml, FONT, inline, publicUrl, TEXT, type CampaignFile } from "./emailHtml";

/**
 * A designed email's blocks → HTML for mail clients (client-safe): tables and inline styles only, since Outlook and Gmail
 * drop most other CSS. The school's frame goes around it (render.ts).
 */

/** `deep`: banners, tiles and edges. `soft` / `line`: the box behind dark text. */
const PALETTE: Record<Tone, { deep: string; soft: string; line: string; title: string; on: string }> = {
	red: { deep: "#9c1006", soft: "#fdf1eb", line: "#ecd3c8", title: "#9c1006", on: "#ffe9df" },
	gold: { deep: "#8a6100", soft: "#fff8e1", line: "#e6c860", title: "#7a5c00", on: "#fff0c2" },
	green: { deep: "#1e6b40", soft: "#eaf5ee", line: "#cfe6d8", title: "#1e6b40", on: "#d9f2e3" },
	blue: { deep: "#1f4e79", soft: "#eaf2fa", line: "#c9dcee", title: "#1f4e79", on: "#d8e9f8" },
	grey: { deep: "#5b534a", soft: "#f6f2ec", line: "#e8e2d9", title: "#4a433b", on: "#f1ebe2" },
};

const table = (style: string, rows: string, attributes = "") =>
	`<table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;${style}"${attributes}><tbody>${rows}</tbody></table>`;
/** Typed text: marks → HTML, new lines kept. */
const rich = (value: string) =>
	value
		.split("\n")
		.map((part) => inline(renderInline(part)))
		.join("<br>");
const boxTitle = (title: string, color: string) =>
	title ? `<p style="${FONT};font-size:15px;font-weight:700;line-height:1.4;letter-spacing:.2px;color:${color};margin:0 0 8px">${rich(title)}</p>` : "";

const IMAGE_WIDTH = { small: 240, medium: 380, large: 520 } as const;

function blockHtml(block: DesignBlock, files: readonly CampaignFile[], origin: string, polytonic: boolean): string {
	// A block nobody has filled in yet.
	if (block.t !== "image" && block.t !== "divider" && !blockLines(block).some((line) => line.replace(/^(-|1\.) $/, ""))) return "";
	switch (block.t) {
		case "hero": {
			const tone = PALETTE[block.tone];
			return table(
				`background-color:${tone.deep};border-radius:10px;margin:0 0 22px`,
				`<tr><td align="center" style="padding:30px 24px">` +
					(block.kicker
						? `<p style="${FONT};font-size:13px;font-weight:700;letter-spacing:1.5px;color:${tone.on};margin:0 0 8px">${rich(block.kicker)}</p>`
						: "") +
					`<p style="${FONT};font-size:27px;font-weight:700;line-height:1.3;color:#ffffff;margin:0">${rich(block.title)}</p>` +
					(block.subtitle ? `<p style="${FONT};font-size:17px;line-height:1.5;color:${tone.on};margin:10px 0 0">${rich(block.subtitle)}</p>` : "") +
					`</td></tr>`,
				` bgcolor="${tone.deep}"`,
			);
		}
		case "p":
			return `<p style="${TEXT};margin:0 0 16px">${rich(block.text)}</p>`;
		case "heading":
			return `<h2 style="${FONT};font-size:21px;line-height:1.35;color:${BRAND};margin:26px 0 10px">${rich(block.text)}</h2>`;
		case "center":
			return `<p style="${FONT};font-size:22px;font-weight:700;line-height:1.4;color:${BRAND};text-align:center;margin:8px 0 20px">${rich(block.text)}</p>`;
		case "event": {
			const tone = PALETTE[block.tone];
			const when = eventDate(block.date, polytonic);
			const tile = when
				? `<td width="104" align="center" valign="middle" bgcolor="${tone.deep}" style="width:104px;background-color:${tone.deep};border-radius:9px 0 0 9px;padding:16px 8px">` +
					`<p style="${FONT};font-size:13px;font-weight:700;color:${tone.on};margin:0">${when.weekday}</p>` +
					`<p style="${FONT};font-size:40px;font-weight:700;line-height:1.15;color:#ffffff;margin:0">${when.day}</p>` +
					`<p style="${FONT};font-size:13px;font-weight:700;color:${tone.on};margin:0">${when.month}</p></td>`
				: "";
			const row = (value: string, style: string) => (value ? `<p style="${FONT};${style};margin:0 0 4px">${rich(value)}</p>` : "");
			return table(
				`background-color:${tone.soft};border:1px solid ${tone.line};border-radius:10px;margin:4px 0 22px`,
				`<tr>${tile}<td valign="middle" style="padding:16px 20px">` +
					row(block.time, `font-size:21px;font-weight:700;line-height:1.35;color:${tone.title}`) +
					row(block.place, "font-size:17px;line-height:1.5;color:#222222") +
					row(block.extra, "font-size:15px;line-height:1.5;color:#555555") +
					`</td></tr>`,
			);
		}
		case "box": {
			const tone = PALETTE[block.tone];
			const icons = block.items.some((item) => item.icon);
			const rows = block.items
				.map(
					(item) =>
						`<tr>${icons ? `<td width="32" valign="top" style="width:32px;${FONT};font-size:17px;line-height:1.6;padding:4px 4px 4px 0">${escapeHtml(item.icon || "•")}</td>` : ""}` +
						`<td valign="top" style="${TEXT};font-size:17px;padding:4px 0">${rich(item.text)}</td></tr>`,
				)
				.join("");
			return table(
				`background-color:${tone.soft};border:1px solid ${tone.line};border-left:4px solid ${tone.deep};border-radius:8px;margin:4px 0 20px`,
				`<tr><td style="padding:16px 20px">${boxTitle(block.title, tone.title)}${table("", rows)}</td></tr>`,
			);
		}
		case "steps": {
			const rows = block.items
				.map(
					(item, i) =>
						`<tr><td width="44" valign="top" style="width:44px;padding:5px 0"><div style="${FONT};width:30px;height:30px;line-height:30px;border-radius:15px;background-color:${BRAND};color:#ffffff;font-size:15px;font-weight:700;text-align:center">${i + 1}</div></td>` +
						`<td valign="top" style="${TEXT};font-size:17px;padding:6px 0 8px">${rich(item)}</td></tr>`,
				)
				.join("");
			return boxTitle(block.title, BRAND) + table("margin:0 0 18px", rows);
		}
		case "schedule": {
			const rows = block.rows
				.map((row, i) => {
					const edge = i ? "border-top:1px solid #e8e2d9;" : "";
					return (
						`<tr><td width="112" valign="top" style="width:112px;${edge}${FONT};font-size:17px;font-weight:700;line-height:1.5;color:${BRAND};padding:10px 12px 10px 0">${rich(row.time)}</td>` +
						`<td valign="top" style="${edge}${TEXT};font-size:17px;line-height:1.5;padding:10px 0">${rich(row.text)}</td></tr>`
					);
				})
				.join("");
			return boxTitle(block.title, BRAND) + table("margin:0 0 20px", rows);
		}
		case "quote":
			return table(
				"margin:6px 0 22px",
				`<tr><td align="center" style="padding:6px 26px"><p style="font-family:Georgia,'Times New Roman',serif;font-size:21px;font-style:italic;line-height:1.55;color:#5b1a12;margin:0">${rich(block.text)}</p>` +
					(block.source ? `<p style="${FONT};font-size:14px;color:#777777;margin:8px 0 0">${rich(block.source)}</p>` : "") +
					`</td></tr>`,
			);
		case "image": {
			const file = files.find((f) => f.key === block.key);
			if (!file) return "";
			const url = escapeHtml(publicUrl(file.key, origin));
			const width = IMAGE_WIDTH[block.size];
			return (
				`<div style="text-align:center;margin:6px 0 22px"><a href="${url}" target="_blank"><img src="${url}" alt="${escapeHtml(block.caption || file.name)}" width="${width}" ` +
				`style="display:block;margin:0 auto;width:100%;max-width:${width}px;height:auto;border:0;border-radius:8px"></a>` +
				(block.caption ? `<p style="${FONT};font-size:14px;color:#777777;margin:8px 0 0">${rich(block.caption)}</p>` : "") +
				`</div>`
			);
		}
		case "button": {
			const look =
				block.style === "outline"
					? `background-color:#ffffff;color:${BRAND};border:2px solid ${BRAND};padding:11px 28px`
					: `background-color:${BRAND};color:#ffffff;border:2px solid ${BRAND};padding:12px 30px`;
			return /^https?:\/\//i.test(block.url)
				? `<p style="text-align:center;margin:8px 0 24px"><a href="${escapeHtml(block.url)}" target="_blank" style="${FONT};display:inline-block;border-radius:6px;font-size:16px;font-weight:700;text-decoration:none;${look}">${escapeHtml(block.label)}</a></p>`
				: "";
		}
		case "divider":
			return `<p style="text-align:center;font-size:16px;letter-spacing:10px;color:#d9b9a8;margin:10px 0 22px">✦✦✦</p>`;
		case "note":
			return `<p style="${TEXT};font-size:15px;color:#555555;margin:0 0 16px">${rich(block.text)}</p>`;
		case "sign":
			return (
				`<p style="${FONT};font-size:15px;line-height:1.5;text-align:right;color:#555555;margin:24px 0 2px">${rich(block.greeting)}</p>` +
				`<p style="${FONT};font-size:15px;font-weight:700;line-height:1.5;text-align:right;color:#444444;margin:0 0 6px">${rich(block.name)}</p>`
			);
	}
}

export const badgeHtml = (badge: string) =>
	badge
		? `<p style="margin:0 0 18px"><span style="${FONT};display:inline-block;font-size:12px;font-weight:700;letter-spacing:.6px;line-height:1.4;padding:5px 12px;border-radius:99px;background-color:#fdf1eb;color:${BRAND}">${escapeHtml(badge)}</span></p>`
		: "";

/**
 * `attachments`: the line that names them, set above the signature. `marks`: every block in a `data-block` element, for the
 * panel's preview.
 */
export function designHtml(design: Design, files: readonly CampaignFile[], origin: string, attachments: string, marks = false): string {
	const polytonic = designIsPolytonic(design);
	const html = design.blocks.map((block, i) => {
		const drawn = blockHtml(block, files, origin, polytonic);
		return marks && drawn ? `<div data-block="${i}">${drawn}</div>` : drawn;
	});
	const closing = design.blocks.at(-1)?.t === "sign" ? html.pop()! : "";
	return badgeHtml(design.badge) + html.join("") + attachments + closing;
}
