-- MailerSend's limits for «Μαζικά email» (services/emailWorker/src/mailLimits.ts): the plan's emails per 30 days, the day
-- it renews ('' = unknown: the last 30 days are counted, which is never less than MailerSend's own count), and the room
-- kept for the site's own emails (registrations, invites). One row. The worker also keeps its last reading of MailerSend's
-- count here (`period_used`), so it asks MailerSend at most every few minutes.
CREATE TABLE IF NOT EXISTS mail_limits (
	id            INTEGER NOT NULL PRIMARY KEY CHECK (id = 1),
	allowance     INTEGER NOT NULL DEFAULT 5000,   -- emails per 30 days in the plan (Hobby)
	period_start  TEXT    NOT NULL DEFAULT '',     -- yyyy-mm-dd, a day the plan renewed on
	reserve       INTEGER NOT NULL DEFAULT 300,    -- of the 30 days' emails, never used by campaigns
	daily_reserve INTEGER NOT NULL DEFAULT 100,    -- of the day's 1,000 requests, never used by campaigns
	period_used   INTEGER NOT NULL DEFAULT 0,
	checked_at    INTEGER NOT NULL DEFAULT 0,
	checked_start INTEGER NOT NULL DEFAULT 0,
	period_days   TEXT    NOT NULL DEFAULT '[]',  -- JSON [{date, sent}] of that reading, for the panel's estimates
	updated_by    TEXT    NOT NULL DEFAULT '',
	updated_at    INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO mail_limits (id) VALUES (1);
