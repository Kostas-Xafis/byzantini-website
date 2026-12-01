import { z } from "astro/zod";
import type { EmailSubscriptions } from "@_types/entities";
import { confirmationUrl } from "@lib/newsletter/confirmation";
import { confirmSubscription, isConfirmable, requestSubscription, type SubscriptionQuery } from "@lib/newsletter/confirmation.server";
import { executeQuery } from "@lib/utils.server";
import { APIServer, handlerResult } from "./APIServer";
import { sendAutomatedEmailInBackground } from "./emailService";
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
 * Double opt-in (migration 0017, lib/newsletter/confirmation.server.ts): a sign-up
 * is stored unconfirmed and the address is emailed a 7-day link to
 * `/subscriptions/confirm/`, which confirms it through `emailConfirm`. Campaigns
 * read confirmed rows only. The registration form's own subscription (`Pupils.post`)
 * is confirmed as before.
 *
 * Addresses are stored trimmed + lower-case (`normalizeSubscriptionEmail`);
 * older rows may differ only in capitals, so lookups and the unsubscribe match
 * `LOWER(TRIM(email))`.
 */

/** The stored form of a newsletter address (also used by `Pupils.post`). */
export const normalizeSubscriptionEmail = (email: string) => email.trim().toLowerCase();

const z_Email = z.object({ email: z.string().trim().pipe(z.email("Μη έγκυρο email")) });
const z_EmailToken = z.object({ token: z.string() });
const z_ConfirmToken = z.object({ token: z.string().trim().min(1, "Μη έγκυρος σύνδεσμος").max(200, "Μη έγκυρος σύνδεσμος") });

const query: SubscriptionQuery = (sql, args) => executeQuery<unknown>(sql, args);

export const emailSubscriptionsRoutes = {
	/**
	 * A sign-up from the newsletter page. A new address is stored unconfirmed and emailed a confirmation link; an
	 * unconfirmed one gets a new link (at most every 15 minutes); a confirmed one gets nothing. The answer is the
	 * same in every case, and the email goes out after it: a failed send is logged, never an error.
	 */
	emailSubscribe: new APIServer(
		{ method: "POST", path: "/registrations/email-subscribe", schema: z_Email, responseSchema: z.object({ subscribed: z.boolean() }) },
		[rateLimitMiddleware("subscribe")],
		({ body, env, request }) =>
			handlerResult(async () => {
				const email = normalizeSubscriptionEmail(body.email);
				const token = await requestSubscription(query, email, Date.now());
				if (token)
					sendAutomatedEmailInBackground(
						env,
						{
							to: email,
							subject: "Επιβεβαίωση εγγραφής στη λίστα ενημερώσεων της Σχολής",
							htmlTemplateName: "newsletter_confirm.html",
							templateData: { link: confirmationUrl(new URL(request.url).origin, token) },
						},
						"newsletter confirmation email",
					);
				return { subscribed: true };
			}, "Σφάλμα κατά την εγγραφή στο newsletter"),
	),
	/** Whether a confirmation link still works (the page shows the button or the expired-link message). */
	emailConfirmValidate: new APIServer(
		{ method: "POST", path: "/registrations/email-confirm/validate", schema: z_ConfirmToken, responseSchema: z.object({ isValid: z.boolean() }) },
		[rateLimitMiddleware("subscribe-confirm")],
		({ body }) =>
			handlerResult(async () => ({ isValid: await isConfirmable(query, body.token, Date.now()) }), "Σφάλμα κατά τον έλεγχο του συνδέσμου επιβεβαίωσης"),
	),
	/** Confirms the sign-up behind an emailed link; `confirmed: false` for an unknown, used or expired link. */
	emailConfirm: new APIServer(
		{ method: "POST", path: "/registrations/email-confirm", schema: z_ConfirmToken, responseSchema: z.object({ confirmed: z.boolean() }) },
		[rateLimitMiddleware("subscribe-confirm")],
		({ body }) =>
			handlerResult(async () => ({ confirmed: await confirmSubscription(query, body.token, Date.now()) }), "Σφάλμα κατά την επιβεβαίωση της εγγραφής"),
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
	/** Confirmed or not, the address is removed (every spelling of it). */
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
