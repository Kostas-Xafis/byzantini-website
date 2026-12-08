import { EmailLayout } from "../parts/EmailLayout";

/**
 * The frame of the emails the secretariat writes in the admin panel («Μαζικά email»): the school's layout around
 * `{{content}}`. scripts/buildCampaignShell.tsx renders it into the site's lib/campaigns/shell.ts; the site fills it
 * (lib/campaigns/render.ts), so the preview in the panel is the email that leaves.
 */
export function SchoolMessage({ token }: { token?: string }) {
	return (
		<EmailLayout token={token} preview="{{preview}}">
			{"{{content}}"}
		</EmailLayout>
	);
}
