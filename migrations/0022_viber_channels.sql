-- «Μαζικά email» on Viber: the school's Viber Channels (lib/viber) and what was posted to them. Viber offers no way to post
-- into group chats, only into Channels, through each channel's own token.
CREATE TABLE IF NOT EXISTS viber_channels (
	id           INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	viber_id     TEXT    NOT NULL UNIQUE,            -- the channel's id (get_account_info)
	name         TEXT    NOT NULL DEFAULT '',
	uri          TEXT    NOT NULL DEFAULT '',        -- the channel's public name, for its link
	icon         TEXT    NOT NULL DEFAULT '',
	subscribers  INTEGER NOT NULL DEFAULT 0,
	token        TEXT    NOT NULL,                   -- sealed with a key derived from SECRET (lib/utilities/seal.server.ts)
	connected_by TEXT    NOT NULL DEFAULT '',
	connected_at INTEGER NOT NULL DEFAULT 0
);

-- One row per campaign and channel posted to. A campaign may be posted again (a correction): each time is a row.
CREATE TABLE IF NOT EXISTS viber_posts (
	id           INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
	campaign_id  INTEGER NOT NULL REFERENCES email_campaigns (id) ON DELETE CASCADE,
	channel_id   INTEGER REFERENCES viber_channels (id) ON DELETE SET NULL,
	channel_name TEXT    NOT NULL DEFAULT '',
	status       TEXT    NOT NULL,                   -- 'sent' | 'partial' (some messages went) | 'failed'
	error        TEXT    NOT NULL DEFAULT '',
	posted_by    TEXT    NOT NULL DEFAULT '',
	posted_at    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_viber_posts_campaign ON viber_posts (campaign_id);
