/**
 * The school's documents (certificates, candidate sheets, titles, minutes, register, letters) as PDF: the dashboard
 * posts the pages exactly as previewed (one self-contained HTML document: styles, the school's own fonts and every
 * image inlined, `src/components/admin/documents/documentPdf.client.ts`) and Cloudflare's headless Chrome (Browser Run,
 * the `BROWSER` binding) prints it, so the file is the same as the print: real text, A4 pages from the CSS `@page`.
 *
 * The HTML is an admin's, but it is still only drawn: scripts are off and the page may load nothing but Google Fonts.
 * Nothing is cached (`cacheTTL: 0`): the pages hold personal data.
 */

/** Generous: the whole register with its fonts is a few MB (Browser Run itself refuses more than 50 MB). */
export const MAX_HTML_LENGTH = 30_000_000;

/** The slice of the binding this module needs (tests pass their own). */
export interface PdfBrowser {
	quickAction(action: "pdf", options: BrowserRunPDFOptions): Promise<Response>;
}

export function documentPdfOptions(html: string): BrowserRunPDFOptions {
	return {
		html,
		setJavaScriptEnabled: false,
		allowRequestPattern: ["^https://fonts\\.googleapis\\.com/", "^https://fonts\\.gstatic\\.com/", "^data:"],
		// Noto Serif (polytonic) comes from Google Fonts: wait for it, or the text would print in a fallback font.
		gotoOptions: { waitUntil: "networkidle0", timeout: 30_000 },
		pdfOptions: { preferCSSPageSize: true, printBackground: true },
		cacheTTL: 0,
	};
}

/** The PDF's bytes; throws when the browser failed or answered anything but a PDF (the caller logs and answers). */
export async function renderDocumentPdf(browser: PdfBrowser, html: string): Promise<ArrayBuffer> {
	const response = await browser.quickAction("pdf", documentPdfOptions(html));
	const bytes = await response.arrayBuffer();
	const isPdf = new TextDecoder("latin1").decode(bytes.slice(0, 5)) === "%PDF-";
	if (!response.ok || !isPdf) throw new Error(`Browser Run answered ${response.status}: ${new TextDecoder().decode(bytes.slice(0, 200))}`);
	return bytes;
}
