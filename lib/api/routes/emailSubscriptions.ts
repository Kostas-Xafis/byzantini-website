import { z } from "astro/zod";
import type { EmailSubscriptions } from "@_types/entities";
import { executeQuery } from "@lib/utils.server";
import { Random as R } from "@lib/random";
import { APIServer, handlerResult } from "./APIServer";
import { rateLimitMiddleware } from "./middleware/rateLimit";

/**
 * Newsletter subscriptions — moved out of the retired `Registrations` group.
 *
 * Paths are UNCHANGED (`/registrations/email-*`) on purpose: unsubscribe links
 * already sit in thousands of sent emails and in the static templates, so the
 * URL is part of the public contract. Only the internal group key changed
 * (`Registrations.emailUnsubscribe` → `EmailSubscriptions.emailUnsubscribe`).
 *
 * These routes are deliberately unauthenticated — they are reached from email
 * links by people who have no admin session. None of them says whether an
 * address is subscribed (no token lookup by email: that told anyone who is a
 * school family and let them unsubscribe anyone).
 *
 * Addresses are stored trimmed + lower-case (`normalizeSubscriptionEmail`);
 * older rows may differ only in capitals, so lookups and the unsubscribe match
 * `LOWER(TRIM(email))`.
 */

/** The stored form of a newsletter address (also used by `Pupils.post`). */
export const normalizeSubscriptionEmail = (email: string) => email.trim().toLowerCase();

const z_Email = z.object({ email: z.string().trim().pipe(z.email("Μη έγκυρο email")) });
const z_EmailToken = z.object({ token: z.string() });

export const emailSubscriptionsRoutes = {
	emailSubscribe: new APIServer(
		{ method: "POST", path: "/registrations/email-subscribe", schema: z_Email, responseSchema: z.object({ subscribed: z.boolean() }) },
		[rateLimitMiddleware("subscribe")],
		({ body }) =>
			handlerResult(async () => {
				const email = normalizeSubscriptionEmail(body.email);
				// Already subscribed (any capitals): the same answer, nothing written.
				await executeQuery(
					`INSERT INTO email_subscriptions (email, unsubscribe_token) SELECT ?, ?
					WHERE NOT EXISTS (SELECT 1 FROM email_subscriptions WHERE LOWER(TRIM(email)) = ?)
					ON CONFLICT DO NOTHING`,
					[email, R.link(16), email],
				);
				return { subscribed: true };
			}, "Σφάλμα κατά την εγγραφή στο newsletter"),
	),
	emailUnsubscribeValidate: new APIServer(
		{ method: "POST", path: "/registrations/email-unsubscribe/validate", schema: z_EmailToken, responseSchema: z.object({ isValid: z.boolean() }) },
		[],
		({ body }) =>
			handlerResult(async () => {
				const [isSubscribed] = await executeQuery<EmailSubscriptions>("SELECT * FROM email_subscriptions WHERE unsubscribe_token = ?", [body.token]);
				return { isValid: Boolean(isSubscribed) };
			}, "Σφάλμα κατά τον έλεγχο του token απεγγραφής"),
	),
	emailUnsubscribe: new APIServer(
		{ method: "POST", path: "/registrations/email-unsubscribe", schema: z_EmailToken, responseSchema: z.object({ isValid: z.boolean() }) },
		[],
		({ body }) =>
			handlerResult(async (T) => {
				const [subscription] = await T.executeQuery<EmailSubscriptions>("SELECT * FROM email_subscriptions WHERE unsubscribe_token = ?", [body.token]);
				if (!subscription) return { isValid: false };
				// Every row of the address, whatever its capitals (some are stored twice).
				await T.executeQuery("DELETE FROM email_subscriptions WHERE unsubscribe_token = ? OR LOWER(TRIM(email)) = LOWER(TRIM(?))", [
					body.token,
					subscription.email,
				]);
				return { isValid: true };
			}, "Σφάλμα κατά την απεγγραφή από το newsletter"),
	),
};
