import { getEnv } from "@env/env";

/**
 * Calls the PDF worker (`byzantini-website-pdf-gen`, `PDF_SERVICE` binding) with the shared bearer token. Used by
 * `PDF.generate` (registration forms) and `Documents.*` (the school's documents). Never throws: `error` is the public
 * Greek message, the cause is logged.
 */
export async function requestPdf(env: Record<string, any> | undefined, body: object): Promise<{ pdf: ArrayBuffer } | { error: string }> {
	const service = (env ?? {})["PDF_SERVICE"] as Fetcher | undefined;
	// Token via getEnv() (dev: `.env`; prod: the CF secret, which wins in the merge).
	const authToken = getEnv().PDF_SERVICE_AUTH_TOKEN;
	if (!service || !authToken) return { error: "Unauthorized access to the PDF service" };

	let upstream: Response;
	let pdf: ArrayBuffer;
	try {
		upstream = await service.fetch("https://pdf-service.internal/", {
			method: "POST",
			headers: {
				Authorization: `Bearer ${authToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
		});
		// Buffered (not streamed through): a worker killed mid-response (e.g. "exceeded CPU time
		// limit") must become an error here, not a 200 with an empty body saved as a blank .pdf.
		pdf = await upstream.arrayBuffer();
	} catch (e) {
		// PDF worker not running / unreachable (e.g. missing local dev session) or aborted.
		console.error("PDF service call failed:", e);
		return { error: "Η υπηρεσία δημιουργίας PDF δεν είναι διαθέσιμη" };
	}

	const isPdf = upstream.ok && pdf.byteLength > 0 && (upstream.headers.get("Content-Type") ?? "").startsWith("application/pdf");
	if (!isPdf) {
		const detail = upstream.ok ? `empty or non-PDF body (${pdf.byteLength} bytes)` : new TextDecoder().decode(pdf).slice(0, 200);
		console.error(`PDF service answered ${upstream.status}: ${detail}`, { requestId: upstream.headers.get("X-Request-Id") });
		return { error: "Αποτυχία δημιουργίας του PDF" };
	}
	return { pdf };
}

export const pdfResponse = (pdf: ArrayBuffer) => new Response(pdf, { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
