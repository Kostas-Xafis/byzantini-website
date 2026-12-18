import { APIRequestError, buildAPIRequest, readAPIResponse } from "@lib/api/transport";
import { onSessionExpired } from "@lib/auth/sessionExpiry.client";
import { documentFileName } from "@lib/documents/email";
import { APIEndpoints } from "@routes/index.client";
import { signaturesTrimmed } from "../examSheets/signatureTrim";

/**
 * A previewed document as a PDF file. The pages (`.exam-sheet`, the A4 papers of paperKit) are copied exactly as they
 * are on screen, fitted text, cropped signatures and corrections included, into one self-contained HTML page: the
 * stylesheets, the school's own fonts and every image inlined (the signatures, the stamp and «Anna Byzant» are private,
 * so whoever prints the page could not load them). The server has headless Chrome print it (`Documents.pdf` /
 * `Documents.email`), which gives the same result as «Εκτύπωση» → «Αποθήκευση ως PDF».
 */

/** The papers inside an element (a preview box, the print page), without the register's hidden measuring copies. */
export const papersIn = (root: HTMLElement | undefined | null) => (root ? [...root.querySelectorAll<HTMLElement>(".exam-sheet:not(.register--measure)")] : []);

/** A blank the paper prints as dots: something nobody has filled in yet. */
export const hasBlanks = (papers: HTMLElement[]) => papers.some((paper) => !!paper.querySelector(".blank"));

/** Resolves once the fonts, the cropped signatures and every image of the page have loaded. */
export async function documentLoaded() {
	await document.fonts.ready;
	await signaturesTrimmed();
	await new Promise((resolve) => requestAnimationFrame(resolve));
	await Promise.all([...document.images].map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
}

const dataUrlOf = (blob: Blob) =>
	new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error ?? new Error("unreadable file"));
		reader.readAsDataURL(blob);
	});

async function fetchDataUrl(url: string) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`${new URL(url, document.baseURI).pathname} answered ${response.status}`);
	return dataUrlOf(await response.blob());
}

/** An image as a data: URL. A cropped signature is a blob: URL, which the dashboard's CSP lets be shown but not fetched. */
async function imageDataUrl(img: HTMLImageElement) {
	if (img.src.startsWith("data:")) return img.src;
	if (!img.src.startsWith("blob:")) return fetchDataUrl(img.src);
	const canvas = document.createElement("canvas");
	canvas.width = img.naturalWidth;
	canvas.height = img.naturalHeight;
	canvas.getContext("2d")!.drawImage(img, 0, 0);
	return canvas.toDataURL("image/png");
}

const plainFamily = (family: string) => family.trim().replace(/^["']|["']$/g, "");

/** Every font family the papers name. */
function familiesOf(papers: HTMLElement[]) {
	const lists = new Set<string>();
	for (const paper of papers) for (const el of [paper, ...paper.querySelectorAll("*")]) lists.add(getComputedStyle(el).fontFamily);
	return new Set([...lists].flatMap((list) => list.split(",").map(plainFamily)));
}

/** The one font a server may not have (it is not in the repository): the letterhead falls back to Anaktoria. */
const OPTIONAL_FONT = "Anna Byzant";

/** The page's own stylesheets as text, with the fonts of `families` inlined; Google Fonts stay links. */
async function stylesOf(families: Set<string>) {
	const rules: string[] = [];
	const fonts: Promise<string>[] = [];
	const links: string[] = [];
	for (const sheet of document.styleSheets) {
		if (sheet.href?.startsWith("https://fonts.googleapis.com/")) {
			links.push(sheet.href);
			continue;
		}
		let list: CSSRuleList;
		try {
			list = sheet.cssRules;
		} catch {
			continue; // another origin's stylesheet: nothing of the papers is in it
		}
		for (const rule of list) {
			if (!(rule instanceof CSSFontFaceRule)) {
				rules.push(rule.cssText);
				continue;
			}
			const source = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(rule.style.getPropertyValue("src") || rule.cssText)?.[1];
			const family = plainFamily(rule.style.getPropertyValue("font-family"));
			if (!source || !families.has(family)) continue;
			const url = new URL(source, sheet.href ?? document.baseURI).href;
			fonts.push(
				fetchDataUrl(url).then(
					(data) => rule.cssText.replace(source, data),
					(error) => {
						// Never a school document in another font without a word about it.
						if (family === OPTIONAL_FONT) return "";
						throw error;
					},
				),
			);
		}
	}
	return { css: [...(await Promise.all(fonts)), ...rules].join("\n"), links };
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The page rules of the print pages (PrintLayout.astro), and the dashboard's scrolling undone. */
const PAGE_CSS = `
@page { size: A4; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; overflow: visible !important; background: #fff !important; }
.print-sheet { display: block !important; box-shadow: none !important; break-after: page; }
.print-sheet:last-child { break-after: auto; }
`;

/** How long to wait for a page that is laying itself out again (the register, when a font arrives late). */
const LAYOUT_WAIT_MS = 15_000;

/**
 * The papers as one self-contained HTML page, one printed sheet each. `papers` is read only once everything has loaded,
 * and the pages are copied in the same step: a page may be rebuilt meanwhile, and a page no longer on screen has no
 * styles to read.
 */
export async function documentHtml(papers: () => HTMLElement[], title: string): Promise<string> {
	const giveUp = Date.now() + LAYOUT_WAIT_MS;
	await documentLoaded();
	while (papers().length === 0) {
		if (Date.now() > giveUp) throw new Error("Το έγγραφο δεν φορτώθηκε. Δοκιμάστε ξανά.");
		await new Promise((resolve) => setTimeout(resolve, 100));
		await documentLoaded();
	}
	const originals = papers();
	const families = familiesOf(originals);
	const copies = originals.map((paper) => {
		const sheet = document.createElement("div");
		// The register's sheets name their landscape page with a class of their own.
		sheet.className = paper.closest(".print-sheet")?.className ?? "print-sheet";
		sheet.appendChild(paper.cloneNode(true));
		return { sheet, images: [...paper.querySelectorAll("img")] };
	});

	const [{ css, links }] = await Promise.all([
		stylesOf(families),
		...copies.map(async ({ sheet, images }) => {
			const data = await Promise.all(images.map(imageDataUrl));
			sheet.querySelectorAll("img").forEach((img, i) => (img.src = data[i]!));
		}),
	]);
	return [
		`<!doctype html><html lang="el"><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title>`,
		...links.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`),
		// `</style` cannot appear in parsed CSS text outside a string; split it if it ever does.
		`<style>${css.replace(/<\/style/gi, "<\\/style")}\n${PAGE_CSS}</style></head><body>${copies.map(({ sheet }) => sheet.outerHTML).join("")}</body></html>`,
	].join("\n");
}

/** Has the papers printed to PDF and saves the file as «<title>.pdf». */
export async function downloadDocumentPdf(papers: () => HTMLElement[], title: string) {
	const html = await documentHtml(papers, title);
	const { path, init } = buildAPIRequest(APIEndpoints["Documents.pdf"], { RequestObject: { html } });
	const response = await fetch(`/api${path}`, init);
	if (response.status === 401) onSessionExpired();
	if (!response.ok || !(response.headers.get("Content-Type") ?? "").startsWith("application/pdf")) {
		await readAPIResponse(response);
		throw new APIRequestError(response.status, "Αποτυχία δημιουργίας του PDF.", { envelope: false });
	}
	const url = URL.createObjectURL(await response.blob());
	const a = document.createElement("a");
	a.href = url;
	a.download = documentFileName(title);
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
