import { sha256Hex } from "@lib/auth/passwords";
import { Random as R } from "@lib/random";
import { CONFIRM_TTL_MS } from "./confirmation";

/**
 * Newsletter double opt-in (migration 0017). A sign-up from the public newsletter page is stored unconfirmed and
 * counts only after its owner opens the link emailed to the address; campaigns read confirmed rows only. The rows
 * the registration form writes, and every row from before 0017, are confirmed (the column defaults).
 *
 * The statements live here, apart from the routes (EmailSubscriptions.emailSubscribe / emailConfirm*), so that
 * tests/unit/newsletterConfirm.test.ts can run them on an in-memory SQLite built from migrations/. Each one is a
 * single statement, so two requests at once can neither store an address twice nor send two links.
 * Continuation lines start with a tab: `executeQuery` strips newlines.
 */

/**
 * An unconfirmed address that asks again gets a new link (the old one stops working), but at most this often:
 * the sign-up form must not become a way to flood someone's inbox. Within it, the earlier link keeps working.
 */
export const RESEND_AFTER_MS = 15 * 60 * 1000;

/** Runs one statement and answers its rows (`executeQuery` on the site, bun:sqlite in the unit test). */
export type SubscriptionQuery = (sql: string, args: unknown[]) => Promise<unknown[]>;

export const SUBSCRIPTION_SQL = {
	/** Unconfirmed sign-ups whose link has expired. Args: the oldest request time still valid. */
	pruneExpired: "DELETE FROM email_subscriptions WHERE confirmed = 0 AND (confirm_requested_at IS NULL OR confirm_requested_at < ?)",
	/**
	 * A new address, stored unconfirmed with the link's hash. Writes nothing when any spelling of the address is
	 * stored (rows from before addresses were lower-cased may differ in capitals). Args: email, unsubscribe token,
	 * link hash, now, email.
	 */
	insertUnconfirmed: `INSERT INTO email_subscriptions (email, unsubscribe_token, confirmed, confirm_token, confirm_requested_at)
	SELECT ?, ?, 0, ?, ? WHERE NOT EXISTS (SELECT 1 FROM email_subscriptions WHERE LOWER(TRIM(email)) = ?)
	ON CONFLICT DO NOTHING RETURNING email`,
	/**
	 * An unconfirmed address that asks again: a new link replaces the old one, when the old one was sent at least
	 * `RESEND_AFTER_MS` ago. Never on a confirmed address. Args: link hash, now, email, latest earlier request, email.
	 */
	renewLink: `UPDATE email_subscriptions SET confirm_token = ?, confirm_requested_at = ?
	WHERE LOWER(TRIM(email)) = ? AND confirmed = 0 AND confirm_requested_at <= ?
	AND NOT EXISTS (SELECT 1 FROM email_subscriptions c WHERE LOWER(TRIM(c.email)) = ? AND c.confirmed = 1)
	RETURNING email`,
	/** Whether a link still confirms something. Args: link hash, the oldest request time still valid. */
	confirmable: "SELECT 1 AS ok FROM email_subscriptions WHERE confirm_token = ? AND confirmed = 0 AND confirm_requested_at >= ? LIMIT 1",
	/** Confirms the link's sign-up; the link is used up. Args: now, link hash, the oldest request time still valid. */
	confirm: `UPDATE email_subscriptions SET confirmed = 1, confirmed_at = ?, confirm_token = NULL
	WHERE confirm_token = ? AND confirmed = 0 AND confirm_requested_at >= ?
	RETURNING email`,
} as const;

/**
 * Records a sign-up of `email` (normalised) and answers the link token to email, or null when there is nothing to
 * send: the address is confirmed already, or its link went out less than `RESEND_AFTER_MS` ago. The caller answers
 * the same in every case.
 */
export async function requestSubscription(query: SubscriptionQuery, email: string, now: number): Promise<string | null> {
	await query(SUBSCRIPTION_SQL.pruneExpired, [now - CONFIRM_TTL_MS]);
	const token = R.link(43);
	const hash = await sha256Hex(token);
	const inserted = await query(SUBSCRIPTION_SQL.insertUnconfirmed, [email, R.link(16), hash, now, email]);
	if (inserted.length > 0) return token;
	const renewed = await query(SUBSCRIPTION_SQL.renewLink, [hash, now, email, now - RESEND_AFTER_MS, email]);
	return renewed.length > 0 ? token : null;
}

/** Whether `token` is a link that can still confirm a sign-up (unknown, used and expired links cannot). */
export async function isConfirmable(query: SubscriptionQuery, token: string, now: number): Promise<boolean> {
	const rows = await query(SUBSCRIPTION_SQL.confirmable, [await sha256Hex(token), now - CONFIRM_TTL_MS]);
	return rows.length > 0;
}

/** Confirms the sign-up behind `token`; false for an unknown, used or expired link. */
export async function confirmSubscription(query: SubscriptionQuery, token: string, now: number): Promise<boolean> {
	const rows = await query(SUBSCRIPTION_SQL.confirm, [now, await sha256Hex(token), now - CONFIRM_TTL_MS]);
	return rows.length > 0;
}
