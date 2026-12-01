-- Newsletter double opt-in: a sign-up from the public newsletter page (EmailSubscriptions.emailSubscribe) counts only
-- after its owner opens the link emailed to the address (EmailSubscriptions.emailConfirm). Until then the row is
-- `confirmed = 0` and no campaign reads it (services/emailWorker/src/campaign/queries.ts).
--
-- The defaults keep every other writer unchanged: the rows already here, and the row the registration form writes
-- (`INSERT INTO email_subscriptions (email, unsubscribe_token)` in Pupils.post), are confirmed.
ALTER TABLE email_subscriptions ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1;
-- SHA-256 (hex) of the link's token, like the other emailed links (sessions, invites, password resets): a database dump
-- holds no usable link. NULL once confirmed; a new request replaces it (the old link stops working).
ALTER TABLE email_subscriptions ADD COLUMN confirm_token TEXT;
-- When the link was sent (ms). The link works for 7 days; unconfirmed rows older than that are deleted on the next sign-up.
ALTER TABLE email_subscriptions ADD COLUMN confirm_requested_at INTEGER;
-- When the owner confirmed (ms): the record of consent. NULL on the rows from before this migration and the form's rows.
ALTER TABLE email_subscriptions ADD COLUMN confirmed_at INTEGER;
CREATE UNIQUE INDEX email_subscriptions_confirm_token ON email_subscriptions (confirm_token) WHERE confirm_token IS NOT NULL;
