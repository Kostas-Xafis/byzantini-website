import { z } from "astro/zod";
import { APIServer, HTTP } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";
import { pdfResponse, requestPdf } from "./pdfService";

/**
 * Pdf — service-binding proxy for registration-form PDF generation.
 *
 * The old flow posted straight from the browser to the PDF worker's public URL
 * (`VITE_PDF_SERVICE_URL`) with `Authorization: Bearer <session_id>`, and the
 * worker validated that session with an HTTP back-call to the site. With the
 * worker reached through a service binding (worker↔worker only), the browser
 * now posts here (same-origin, session cookie) and this route proxies to the
 * `PDF_SERVICE` binding. The worker authenticates the internal call with the
 * shared `PDF_SERVICE_AUTH_TOKEN` secret — no HTTP back-call anywhere.
 */

// Loose structural check only — the PDF worker validates the payload in depth
// (request type, isMultiple shape, ...) and answers with the PDF bytes.
const pdfReqSchema = z.object({
	type: z.literal("registration"),
	request: z.any(),
});

export const pdfRoutes = {
	generate: new APIServer({ method: "POST", path: "/pdf", schema: pdfReqSchema }, [authenticateMiddleware], async ({ body, env }) => {
		const result = await requestPdf(env, body);
		return "pdf" in result ? pdfResponse(result.pdf) : APIServer.jsonError(result.error, HTTP.BAD_GATEWAY);
	}),
};
