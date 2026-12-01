/**
 * Newsletter double opt-in, the client-safe part (the pages and the privacy policy state these; the statements are in
 * confirmation.server.ts).
 */

/** How long a confirmation link works. Unconfirmed sign-ups older than this are deleted on the next sign-up. */
export const CONFIRM_TTL_DAYS = 7;
export const CONFIRM_TTL_MS = CONFIRM_TTL_DAYS * 24 * 60 * 60 * 1000;

/** The public page the emailed link opens (a public page, so it ends with a slash). */
export const CONFIRM_PAGE_PATH = "/subscriptions/confirm/";

/** The link of the confirmation email. */
export const confirmationUrl = (origin: string, token: string) => `${origin}${CONFIRM_PAGE_PATH}?token=${encodeURIComponent(token)}`;
