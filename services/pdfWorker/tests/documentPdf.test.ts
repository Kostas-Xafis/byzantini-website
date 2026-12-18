import { describe, expect, test } from "bun:test";
import worker, { type Env } from "../src/index";
import type { PdfBrowser } from "../src/documentPdf";

/** `{ type: "document" }`: the dashboard's document pages printed by Browser Run. The binding is a fake: no Chrome here. */
const TOKEN = "pdf-worker-test-token";
const PDF_BYTES = "%PDF-1.7\nfake";

function browser(answer: () => Response | Promise<Response>) {
	const calls: BrowserRunPDFOptions[] = [];
	const binding: PdfBrowser = {
		quickAction: async (_action, options) => {
			calls.push(options);
			return answer();
		},
	};
	return { binding, calls };
}

const call = (body: unknown, BROWSER?: PdfBrowser, token = TOKEN) =>
	worker.fetch(
		new Request("https://pdf-service.internal/", {
			method: "POST",
			headers: { Authorization: `Bearer ${token}` },
			body: JSON.stringify(body),
		}) as Parameters<typeof worker.fetch>[0],
		{ SERVICE_AUTH_TOKEN: TOKEN, ASSETS: {} as Fetcher, BROWSER } satisfies Env,
	);

describe("document PDFs", () => {
	test("prints the HTML it was given: no scripts, nothing cached, no request but Google Fonts", async () => {
		const { binding, calls } = browser(() => new Response(PDF_BYTES));
		const response = await call({ type: "document", html: "<p>Βεβαίωση</p>" }, binding);
		expect(response.status).toBe(200);
		expect(response.headers.get("Content-Type")).toBe("application/pdf");
		expect(await response.text()).toBe(PDF_BYTES);

		const [options] = calls;
		expect(options).toMatchObject({ html: "<p>Βεβαίωση</p>", setJavaScriptEnabled: false, cacheTTL: 0, pdfOptions: { preferCSSPageSize: true } });
		const allowed = (url: string) => options!.allowRequestPattern!.some((pattern) => new RegExp(pattern).test(url));
		expect(allowed("https://fonts.googleapis.com/css2?family=Noto+Serif")).toBe(true);
		expect(allowed("https://fonts.gstatic.com/s/notoserif/x.woff2")).toBe(true);
		for (const url of [
			"https://evil.example/?https://fonts.gstatic.com/",
			"https://fonts.gstatic.com.evil.example/",
			"http://169.254.169.254/",
			"file:///etc/passwd",
		])
			expect(allowed(url)).toBe(false);
	});

	test("an error or a non-PDF answer of the browser is a 502, never a broken PDF", async () => {
		for (const answer of [() => new Response("limit", { status: 429 }), () => new Response("<html>"), () => Promise.reject(new Error("down"))]) {
			const response = await call({ type: "document", html: "<p>x</p>" }, browser(answer).binding);
			expect(response.status).toBe(502);
			expect(response.headers.get("Content-Type")).not.toBe("application/pdf");
		}
	});

	test("needs the token, some HTML and the binding", async () => {
		const { binding, calls } = browser(() => new Response(PDF_BYTES));
		expect((await call({ type: "document", html: "<p>x</p>" }, binding, "wrong")).status).toBe(401);
		for (const html of [undefined, "", 5]) expect((await call({ type: "document", html }, binding)).status).toBe(400);
		expect(calls).toHaveLength(0);
		expect((await call({ type: "document", html: "<p>x</p>" })).status).toBe(500);
	});
});
