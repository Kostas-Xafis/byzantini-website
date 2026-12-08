-- «Μαζικά email» (lib/campaigns, EmailCampaigns.*): the emails the secretariat writes and sends from the admin panel.
--
-- A campaign is a draft until it is sent. Sending freezes it: the rendered email (`html`, `text`) and one row per
-- recipient are written in one batch, and the emails worker's cron (services/emailWorker/src/campaignQueue.ts) sends the
-- pending rows a few at a time.
CREATE TABLE IF NOT EXISTS email_campaigns (
	id            INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	status        TEXT    NOT NULL DEFAULT 'draft',  -- 'draft' | 'sending' | 'paused' | 'sent' | 'cancelled'
	subject       TEXT    NOT NULL DEFAULT '',
	body          TEXT    NOT NULL DEFAULT '',       -- the marks of lib/announcements/format.ts
	button_label  TEXT    NOT NULL DEFAULT '',
	button_url    TEXT    NOT NULL DEFAULT '',
	audience      TEXT    NOT NULL DEFAULT '[]',     -- JSON: the groups (lib/campaigns/audience.ts)
	files         TEXT    NOT NULL DEFAULT '[]',     -- JSON: [{ key, name, type, size, kind: 'image' | 'attachment' }]
	html          TEXT    NOT NULL DEFAULT '',       -- frozen when sent; holds the {{token}} of the unsubscribe link
	text          TEXT    NOT NULL DEFAULT '',
	dry_run       INTEGER NOT NULL DEFAULT 0,        -- 1: the worker had no send switch, nothing really left (local runs)
	pause_reason  TEXT    NOT NULL DEFAULT '',       -- why the worker stopped by itself ('' = an admin paused it)
	not_before    INTEGER NOT NULL DEFAULT 0,        -- the worker waits until then (the provider's limit)
	lease_until   INTEGER NOT NULL DEFAULT 0,        -- one cron run at a time
	created_by    TEXT    NOT NULL DEFAULT '',
	sent_by       TEXT    NOT NULL DEFAULT '',
	created_at    INTEGER NOT NULL DEFAULT 0,
	updated_at    INTEGER NOT NULL DEFAULT 0,
	started_at    INTEGER,
	finished_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_status ON email_campaigns (status);

-- One row per address. A row is claimed ('sending') before the provider is called and never goes back to 'pending' after
-- an unclear answer, so a crash can lose an email but never send it twice.
CREATE TABLE IF NOT EXISTS email_campaign_recipients (
	campaign_id INTEGER NOT NULL REFERENCES email_campaigns (id) ON DELETE CASCADE,
	email       TEXT    NOT NULL COLLATE NOCASE,
	kind        TEXT    NOT NULL,                    -- 'list' (may unsubscribe) | 'teacher' (staff: no unsubscribe link)
	status      TEXT    NOT NULL DEFAULT 'pending',  -- 'pending' | 'sending' | 'sent' | 'failed' | 'skipped'
	attempts    INTEGER NOT NULL DEFAULT 0,
	error       TEXT    NOT NULL DEFAULT '',
	updated_at  INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (campaign_id, email)
);
CREATE INDEX IF NOT EXISTS idx_email_campaign_recipients_status ON email_campaign_recipients (status, updated_at);

-- Addresses that asked the secretariat never to be emailed (the campaign CLI's campaign-blocklist.json, which is not in
-- the repository). Unlike an unsubscribe, it also holds when the family registers again.
CREATE TABLE IF NOT EXISTS email_optouts (
	email      TEXT    NOT NULL COLLATE NOCASE PRIMARY KEY,
	created_at INTEGER NOT NULL DEFAULT 0
);

-- What the proofreading model used per UTC day, in Cloudflare «neurons» (10,000 a day are free, reset at 00:00 UTC): the
-- limit in lib/campaigns/review.server.ts keeps it inside the free part.
CREATE TABLE IF NOT EXISTS email_review_usage (
	day     TEXT NOT NULL PRIMARY KEY,
	neurons REAL NOT NULL DEFAULT 0
);
