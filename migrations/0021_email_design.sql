-- «Μαζικά email»: the designed layout of a campaign (lib/campaigns/design.ts), '' = the plain text of `body`. The draft text
-- stays in `body`, so a design can be thrown away or made again.
ALTER TABLE email_campaigns ADD COLUMN design TEXT NOT NULL DEFAULT '';
-- How many designs were asked for that day (the paid DeepSeek ones too): a limit against a runaway page.
ALTER TABLE email_review_usage ADD COLUMN runs INTEGER NOT NULL DEFAULT 0;
