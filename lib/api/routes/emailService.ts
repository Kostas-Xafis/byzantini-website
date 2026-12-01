/**
 * Shared transactional-email sender (server-side, not a route group).
 *
 * Calls the emails worker (`byzantini-website-emails`) through the
 * `EMAIL_SERVICE` service binding instead of the retired
 * `AUTOMATED_EMAILS_SERVICE_URL` HTTP endpoint. The worker still authenticates
 * every call with the shared auth token — its URL stays publicly reachable for
 * the `templates:build` CLI (`POST /html-templates`), so the token is passed
 * in the body exactly as before.
 *
 * Usage mirrors the old code: `await sendAutomatedEmail(env, payload)` — a
 * missing binding/token rejects ("Unauthorized access to the email service",
 * same message as the old guard; never a synchronous throw, so a caller's
 * `.catch` always sees it) and the worker's response is not inspected.
 * A send that must not hold up or fail the answer (a registration that is
 * already written) goes through `sendAutomatedEmailInBackground`: handed to
 * the request's `waitUntil`, so the edge does not cancel it once the response
 * is out, and logged (never thrown) when it fails.
 *
 * Token source: `getEnv()` (dev: `.env`; production: the CF secret, which wins
 * in the merge). The binding itself always comes from `env` (service bindings
 * exist only in the workerd runtime env).
 */

import { getEnv } from "@env/env";
import { runInBackground } from "@env/runtime";

export interface AutomatedEmailPayload {
	to: string;
	subject: string;
	htmlTemplateName: string;
	templateData?: Record<string, string | number | undefined>;
	/** Where a reply goes (default: the school's sender address) — e.g. the family that filled in a form. */
	replyTo?: { email: string; name?: string };
}

export async function sendAutomatedEmail(env: Record<string, any> | undefined, payload: AutomatedEmailPayload): Promise<Response> {
	const service = (env ?? {})["EMAIL_SERVICE"] as Fetcher | undefined;
	const authToken = getEnv().AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN;
	if (!service || !authToken) throw new Error("Unauthorized access to the email service");
	return service.fetch("https://email-service.internal/", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body: JSON.stringify({ authToken, ...payload }),
	});
}

/**
 * Sends after the response, without holding it up: the send is handed to `waitUntil`
 * (`runInBackground`), and a failure, or a non-2xx answer of the emails worker, is
 * logged under `label`, never thrown.
 */
export function sendAutomatedEmailInBackground(env: Record<string, any> | undefined, payload: AutomatedEmailPayload, label: string): void {
	runInBackground(
		sendAutomatedEmail(env, payload).then((response) => {
			if (!response.ok) throw new Error(`emails worker answered ${response.status}`);
		}),
		label,
	);
}
