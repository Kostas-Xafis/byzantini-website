import { z } from "astro/zod";
import {
	z_Campaign,
	z_CampaignAction,
	z_CampaignAudienceCount,
	z_CampaignDesign,
	z_CampaignDesignInput,
	z_CampaignFile,
	z_CampaignFileUpload,
	z_CampaignOptions,
	z_CampaignSave,
	z_CampaignSend,
	z_CampaignSummary,
	z_Audience,
	z_Design,
	z_EmailOptout,
	z_MailLimitSettings,
	z_MailLimitsView,
	z_ViberPost,
	z_ViberPostRow,
	z_Id,
} from "@lib/api/schemas";
import { getEnv } from "@env/env";
import { Bucket } from "@lib/bucket";
import { isUploadImageType } from "@lib/bucket/publicFiles";
import { resolveAudience } from "@lib/campaigns/audience.server";
import { designText, type Design } from "@lib/campaigns/design";
import { designCampaign } from "@lib/campaigns/design.server";
import { ATTACHMENT_TYPES, MAX_ATTACHMENTS_BYTES, MAX_IMAGE_BYTES } from "@lib/campaigns/files";
import { renderCampaignHtml, renderCampaignText, type CampaignFile } from "@lib/campaigns/render";
import { executeBatch, executeQuery } from "@lib/utils.server";
import { postCampaign } from "@lib/viber/post.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult, HTTP } from "./APIServer";
import { callCampaignService } from "./emailService";
import { authenticateMiddleware, currentSession, requirePermission } from "./middleware/authenticate";

/**
 * «Μαζικά email» (migrations 0020 and 0021, every admin): write an email, pick who gets it, have it designed, send it.
 *
 * - `save` keeps the draft; only a draft can be edited or deleted. `audience` counts the recipients of the chosen groups.
 * - `design` is the assistant (lib/campaigns/design.server.ts): corrects and designs a draft, or changes the design as asked
 *   in the chat. It stores nothing: the panel saves the design with the draft.
 * - `test` mails one copy to the signed-in admin.
 * - `send` freezes the email and its recipients in one batch. The emails worker's cron sends them
 *   (services/emailWorker/src/campaignQueue.ts); `action` pauses, resumes, cancels or retries the failed ones.
 * - `viberPost` posts it to the school's Viber channels at once (lib/viber/post.server.ts), a draft or a sent one alike.
 * - `limits` shows MailerSend's limits (the emails worker asks MailerSend, mailLimits.ts); `saveLimits` sets the plan's
 *   numbers (owner, sysadmin). The worker's queue never sends past them.
 * - `optouts*`: the addresses that never get a campaign, whatever group they are in.
 */

type Row = Omit<z.infer<typeof z_Campaign>, "audience" | "files" | "design" | "problems" | "viber"> & { audience: string; files: string; design: string };

const SUMMARY = `c.id, c.status, c.subject, c.dry_run, c.pause_reason, c.not_before, c.created_by, c.sent_by, c.updated_at, c.started_at, c.finished_at,
	COUNT(r.email) AS total, COALESCE(SUM(r.status = 'sent'), 0) AS sent, COALESCE(SUM(r.status = 'failed'), 0) AS failed, COALESCE(SUM(r.status = 'skipped'), 0) AS skipped`;
const FROM = "FROM email_campaigns c LEFT JOIN email_campaign_recipients r ON r.campaign_id = c.id";

async function campaignOr404(id: number) {
	const [row] = await executeQuery<Row>(
		`SELECT ${SUMMARY}, c.body, c.button_label, c.button_url, c.audience, c.files, c.design, c.html ${FROM} WHERE c.id = ? GROUP BY c.id`,
		[id],
	);
	if (!row) throw APIError.notFound("Το email δεν βρέθηκε");
	return {
		...row,
		audience: z_Audience.parse(JSON.parse(row.audience)),
		files: z.array(z_CampaignFile).parse(JSON.parse(row.files)),
		design: row.design ? z_Design.parse(JSON.parse(row.design)) : null,
	};
}

const attachmentsSize = (files: readonly CampaignFile[]) => files.reduce((sum, file) => sum + (file.kind === "attachment" ? file.size : 0), 0);

/** A copied campaign shares its files: they go only when no campaign lists them any more. */
async function deleteUnusedFiles(files: readonly CampaignFile[]) {
	const unused: string[] = [];
	for (const { key } of files) {
		const [used] = await executeQuery<{ id: number }>("SELECT id FROM email_campaigns WHERE INSTR(files, ?) > 0 LIMIT 1", [JSON.stringify(key)]);
		// With the copies made for Viber (lib/viber/post.server.ts).
		if (!used) unused.push(key, `${key}.viber.jpeg`, key.replace(/^emails\/attachments\//, "emails/files/"));
	}
	await Bucket.deleteUnreferenced(unused);
}

function assertComplete(campaign: { subject: string; body: string; design: Design | null }) {
	if (!campaign.subject.trim()) throw APIError.badRequest("Γράψτε τον τίτλο του email");
	if (!(campaign.design ? designText(campaign.design) : campaign.body).trim()) throw APIError.badRequest("Γράψτε το κείμενο του email");
}

export const emailCampaignsRoutes = {
	list: new APIServer({ method: "GET", path: "/email-campaigns", responseSchema: z.array(z_CampaignSummary) }, [authenticateMiddleware], () =>
		handlerResult(
			() =>
				executeQuery<z.infer<typeof z_CampaignSummary>>(
					`SELECT ${SUMMARY} ${FROM} GROUP BY c.id ORDER BY c.status = 'draft' DESC, c.id DESC LIMIT 100`,
				),
			"Σφάλμα κατά την ανάκτηση των email",
		),
	),
	options: new APIServer({ method: "GET", path: "/email-campaigns/options", responseSchema: z_CampaignOptions }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const [years, teachers, instruments] = await Promise.all([
				executeQuery<{ year: string }>("SELECT DISTINCT registration_year AS year FROM pupil_enrollments ORDER BY year DESC"),
				executeQuery<{ id: number; fullname: string; former: number }>("SELECT id, fullname, former FROM teachers ORDER BY former, fullname"),
				executeQuery<{ id: number; name: string; type: string }>("SELECT id, name, type FROM instruments ORDER BY type, name"),
			]);
			return {
				years: years.map((row) => row.year).filter((year) => /^\d{4}-\d{4}$/.test(year)),
				teachers: teachers.map((t) => ({ ...t, former: !!t.former })),
				instruments,
			};
		}, "Σφάλμα κατά την ανάκτηση των επιλογών"),
	),
	get: new APIServer({ method: "GET", path: "/email-campaigns/[id:number]", responseSchema: z_Campaign }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const campaign = await campaignOr404(params.id);
			const problems = await executeQuery<{ email: string; status: string; error: string }>(
				"SELECT email, status, error FROM email_campaign_recipients WHERE campaign_id = ? AND status IN ('failed', 'skipped') ORDER BY status, email LIMIT 500",
				[campaign.id],
			);
			const viber = await executeQuery<z.infer<typeof z_ViberPostRow>>(
				"SELECT channel_name, status, error, posted_by, posted_at FROM viber_posts WHERE campaign_id = ? ORDER BY id DESC LIMIT 50",
				[campaign.id],
			);
			return { ...campaign, problems, viber };
		}, "Σφάλμα κατά την ανάκτηση του email"),
	),
	save: new APIServer(
		{ method: "POST", path: "/email-campaigns", schema: z_CampaignSave, responseSchema: z.object({ id: z.number().int() }) },
		[authenticateMiddleware],
		({ body, cookies }) =>
			handlerResult(async () => {
				if (attachmentsSize(body.files) > MAX_ATTACHMENTS_BYTES)
					throw APIError.badRequest(`Τα συνημμένα ξεπερνούν συνολικά τα ${MAX_ATTACHMENTS_BYTES / 1024 / 1024} MB`);
				const { email } = await currentSession(cookies);
				const { id, audience, files, design, ...fields } = body;
				const now = Date.now();
				const row = { ...fields, audience: JSON.stringify(audience), files: JSON.stringify(files), design: design ? JSON.stringify(design) : "" };
				if (!id) {
					const { insertId } = await executeQuery(
						"INSERT INTO email_campaigns (subject, body, button_label, button_url, audience, files, design, updated_at, created_by, created_at) VALUES (???)",
						[row.subject, row.body, row.button_label, row.button_url, row.audience, row.files, row.design, now, email, now],
					);
					return { id: insertId };
				}
				const before = await campaignOr404(id);
				const [updated] = await executeBatch(
					[
						[
							"UPDATE email_campaigns SET subject = ?, body = ?, button_label = ?, button_url = ?, audience = ?, files = ?, design = ?, updated_at = ? WHERE id = ? AND status = 'draft'",
							[row.subject, row.body, row.button_label, row.button_url, row.audience, row.files, row.design, now, id],
						],
					],
					{ log: false },
				);
				if (!updated!.changes) throw APIError.conflict("Το email έχει ήδη σταλεί και δεν αλλάζει. Φτιάξτε αντίγραφο.");
				const kept = new Set(files.map((file) => file.key));
				await deleteUnusedFiles(before.files.filter((file) => !kept.has(file.key)));
				return { id };
			}, "Σφάλμα κατά την αποθήκευση του email"),
	),
	delete: new APIServer({ method: "DELETE", path: "/email-campaigns", schema: z.object({ id: z_Id }) }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const campaign = await campaignOr404(body.id);
			const [deleted] = await executeBatch([["DELETE FROM email_campaigns WHERE id = ? AND status = 'draft'", [body.id]]]);
			if (!deleted!.changes) throw APIError.conflict("Μόνο τα πρόχειρα διαγράφονται: τα απεσταλμένα μένουν στο ιστορικό");
			await deleteUnusedFiles(campaign.files);
			return "Το πρόχειρο διαγράφηκε";
		}, "Σφάλμα κατά τη διαγραφή του email"),
	),
	fileUpload: new APIServer(
		{ method: "POST", path: "/email-campaigns/files", multipart: true, schema: z_CampaignFileUpload, responseSchema: z_CampaignFile },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const { name, kind, fileType, fileData } = body;
				const extension = kind === "image" ? (isUploadImageType(fileType) ? fileType.slice("image/".length) : undefined) : ATTACHMENT_TYPES[fileType];
				if (!extension)
					throw new APIError(
						HTTP.UNSUPPORTED_MEDIA_TYPE,
						kind === "image" ? "Η εικόνα πρέπει να είναι JPEG, PNG, WebP ή GIF" : "Επισυνάπτονται PDF, Word, Excel, PowerPoint και εικόνες",
					);
				const limit = kind === "image" ? MAX_IMAGE_BYTES : MAX_ATTACHMENTS_BYTES;
				if (fileData.size > limit) throw new APIError(HTTP.PAYLOAD_TOO_LARGE, `Το αρχείο είναι πολύ μεγάλο (έως ${limit / 1024 / 1024} MB)`);
				// An unguessable name: the images are public (mail clients load them), the attachments are not.
				const key = `emails/${kind === "image" ? "files" : "attachments"}/${crypto.randomUUID()}.${extension}`;
				await Bucket.put(await fileData.arrayBuffer(), key, fileType);
				return { key, name: name.replace(/[\u0000-\u001f\u007f/\\]+/g, " ").trim() || `file.${extension}`, type: fileType, size: fileData.size, kind };
			}, "Σφάλμα κατά το ανέβασμα του αρχείου"),
	),
	audience: new APIServer(
		{ method: "POST", path: "/email-campaigns/audience", schema: z.object({ groups: z_Audience }), responseSchema: z_CampaignAudienceCount },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const { recipients, counts } = await resolveAudience(body.groups);
				return { total: recipients.length, teachers: recipients.filter((r) => r.kind === "teacher").length, counts };
			}, "Σφάλμα κατά τον υπολογισμό των παραληπτών"),
	),
	design: new APIServer(
		{ method: "POST", path: "/email-campaigns/design", schema: z_CampaignDesignInput, responseSchema: z_CampaignDesign },
		[authenticateMiddleware],
		({ body, env }) => handlerResult(() => designCampaign(env, body), "Σφάλμα κατά τη σχεδίαση του email"),
	),
	test: new APIServer({ method: "POST", path: "/email-campaigns/test", schema: z.object({ id: z_Id }) }, [authenticateMiddleware], ({ body, cookies, env }) =>
		handlerResult(async () => {
			const campaign = await campaignOr404(body.id);
			assertComplete(campaign);
			const { email } = await currentSession(cookies);
			const response = await callCampaignService(env, "/campaign-test", {
				to: email,
				subject: `ΔΟΚΙΜΗ: ${campaign.subject}`,
				html: renderCampaignHtml(campaign),
				text: renderCampaignText(campaign),
				files: campaign.files,
			});
			if (!response.ok) throw new Error(`emails worker answered ${response.status}`);
			const { dryRun } = (await response.json()) as { dryRun: boolean };
			return dryRun ? "Δοκιμαστικό περιβάλλον: το email ετοιμάστηκε, αλλά δεν στάλθηκε" : `Το δοκιμαστικό στάλθηκε στο ${email}`;
		}, "Το δοκιμαστικό email δεν στάλθηκε"),
	),
	send: new APIServer({ method: "POST", path: "/email-campaigns/send", schema: z_CampaignSend }, [authenticateMiddleware], ({ body, cookies }) =>
		handlerResult(async () => {
			// Preview has its own database, which the production worker's cron never reads: it would wait forever.
			if (getEnv().EMAIL_DRY_RUN === "1") throw APIError.conflict("Στη δοκιμαστική ιστοσελίδα δεν στέλνονται email");
			const campaign = await campaignOr404(body.id);
			assertComplete(campaign);
			const { email } = await currentSession(cookies);
			const { recipients } = await resolveAudience(campaign.audience);
			if (recipients.length !== body.total)
				throw APIError.conflict(`Οι παραλήπτες άλλαξαν: τώρα είναι ${recipients.length}. Ελέγξτε τους και πατήστε ξανά αποστολή.`);
			const now = Date.now();
			// One batch: the second statement adds rows only when the first one took the draft (two presses, two admins).
			const [taken] = await executeBatch(
				[
					[
						"UPDATE email_campaigns SET status = 'sending', html = ?, text = ?, sent_by = ?, started_at = ?, updated_at = ? WHERE id = ? AND status = 'draft' AND updated_at = ?",
						[renderCampaignHtml(campaign), renderCampaignText(campaign), email, now, now, body.id, campaign.updated_at],
					],
					[
						`INSERT OR IGNORE INTO email_campaign_recipients (campaign_id, email, kind, updated_at)
						SELECT ?, json_extract(value, '$.email'), json_extract(value, '$.kind'), ? FROM json_each(?)
						WHERE EXISTS (SELECT 1 FROM email_campaigns WHERE id = ? AND status = 'sending' AND started_at = ?)`,
						[body.id, now, JSON.stringify(recipients), body.id, now],
					],
				],
				{ log: false },
			);
			if (!taken!.changes) throw APIError.conflict("Το email έχει ήδη σταλεί ή άλλαξε στο μεταξύ. Ανοίξτε το ξανά.");
			return `Η αποστολή ξεκίνησε: ${recipients.length} παραλήπτες`;
		}, "Σφάλμα κατά την έναρξη της αποστολής"),
	),
	viberPost: new APIServer(
		{ method: "POST", path: "/email-campaigns/viber", schema: z_ViberPost, responseSchema: z.array(z_ViberPostRow) },
		[authenticateMiddleware],
		({ body, cookies, request }) =>
			handlerResult(async () => {
				if (getEnv().EMAIL_DRY_RUN === "1") throw APIError.conflict("Στη δοκιμαστική ιστοσελίδα δεν γίνονται δημοσιεύσεις στο Viber");
				const campaign = await campaignOr404(body.id);
				assertComplete(campaign);
				const { email } = await currentSession(cookies);
				const results = await postCampaign(campaign, body.channel_ids, new URL(request.url).origin, email);
				if (!results.length) throw APIError.notFound("Τα κανάλια δεν βρέθηκαν. Ανανεώστε τη σελίδα.");
				const now = Date.now();
				return results.map(({ channel_name, status, error }) => ({ channel_name, status, error, posted_by: email, posted_at: now }));
			}, "Σφάλμα κατά τη δημοσίευση στο Viber"),
	),
	action: new APIServer({ method: "POST", path: "/email-campaigns/action", schema: z_CampaignAction }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const { id, action } = body;
			const now = Date.now();
			const restart = "UPDATE email_campaigns SET status = 'sending', pause_reason = '', not_before = 0, finished_at = NULL, updated_at = ? WHERE id = ?";
			const statements = {
				pause: [["UPDATE email_campaigns SET status = 'paused', pause_reason = '', updated_at = ? WHERE id = ? AND status = 'sending'", [now, id]]],
				resume: [[`${restart} AND status = 'paused'`, [now, id]]],
				cancel: [
					[
						"UPDATE email_campaigns SET status = 'cancelled', finished_at = ?, updated_at = ? WHERE id = ? AND status IN ('sending', 'paused')",
						[now, now, id],
					],
				],
				retry: [
					[
						`${restart} AND status IN ('sent', 'paused') AND EXISTS (SELECT 1 FROM email_campaign_recipients WHERE campaign_id = ? AND status = 'failed')`,
						[now, id, id],
					],
					[
						"UPDATE email_campaign_recipients SET status = 'pending', error = '', updated_at = ? WHERE campaign_id = ? AND status = 'failed' AND EXISTS (SELECT 1 FROM email_campaigns WHERE id = ? AND status = 'sending' AND updated_at = ?)",
						[now, id, id, now],
					],
				],
			} as const;
			const [result] = await executeBatch(
				statements[action].map(([sql, args]) => [sql, [...args]] as const),
				{ log: false },
			);
			if (!result!.changes) throw APIError.conflict("Η κατάσταση του email έχει αλλάξει. Ανανεώστε τη σελίδα.");
			return {
				pause: "Η αποστολή σταμάτησε προσωρινά",
				resume: "Η αποστολή συνεχίζεται",
				cancel: "Η αποστολή ακυρώθηκε",
				retry: "Νέα προσπάθεια για όσα απέτυχαν",
			}[action];
		}, "Σφάλμα κατά την αλλαγή της αποστολής"),
	),
	limits: new APIServer({ method: "GET", path: "/email-campaigns/limits", responseSchema: z_MailLimitsView }, [authenticateMiddleware], ({ env }) =>
		handlerResult(async () => {
			const [[settings], [queued], limits] = await Promise.all([
				executeQuery<z.infer<typeof z_MailLimitSettings>>("SELECT allowance, period_start, reserve, daily_reserve FROM mail_limits WHERE id = 1"),
				executeQuery<{ n: number }>(
					"SELECT COUNT(*) AS n FROM email_campaign_recipients r JOIN email_campaigns c ON c.id = r.campaign_id WHERE r.status = 'pending' AND c.status IN ('sending', 'paused')",
				),
				callCampaignService(env, "/usage", {})
					.then((response) => (response.ok ? response.json() : null))
					.catch((error) => {
						console.error("[mail-limits]", error);
						return null;
					}),
			]);
			return {
				limits: limits ? z_MailLimitsView.shape.limits.parse(limits) : null,
				settings: settings ?? { allowance: 5000, period_start: "", reserve: 300, daily_reserve: 100 },
				pending: queued?.n ?? 0,
			};
		}, "Σφάλμα κατά την ανάκτηση των ορίων αποστολής"),
	),
	saveLimits: new APIServer(
		{ method: "POST", path: "/email-campaigns/limits", schema: z_MailLimitSettings },
		[authenticateMiddleware, requirePermission("mailLimits")],
		({ body, cookies }) =>
			handlerResult(async () => {
				const { email } = await currentSession(cookies);
				// checked_at = 0: the worker reads MailerSend's count again for the new window.
				await executeQuery(
					"UPDATE mail_limits SET allowance = ?, period_start = ?, reserve = ?, daily_reserve = ?, checked_at = 0, updated_by = ?, updated_at = ? WHERE id = 1",
					[body.allowance, body.period_start, body.reserve, body.daily_reserve, email, Date.now()],
				);
				return "Τα όρια αποστολής αποθηκεύτηκαν";
			}, "Σφάλμα κατά την αποθήκευση των ορίων"),
	),
	optouts: new APIServer(
		{ method: "GET", path: "/email-campaigns/optouts", responseSchema: z.array(z.object({ email: z.string() })) },
		[authenticateMiddleware],
		() => handlerResult(() => executeQuery<{ email: string }>("SELECT email FROM email_optouts ORDER BY email"), "Σφάλμα κατά την ανάκτηση της λίστας"),
	),
	optoutAdd: new APIServer({ method: "POST", path: "/email-campaigns/optouts", schema: z_EmailOptout }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			await executeQuery("INSERT OR IGNORE INTO email_optouts (email, created_at) VALUES (?, ?)", [body.email, Date.now()]);
			return "Η διεύθυνση δεν θα λαμβάνει μαζικά email";
		}, "Σφάλμα κατά την προσθήκη της διεύθυνσης"),
	),
	optoutDelete: new APIServer({ method: "DELETE", path: "/email-campaigns/optouts", schema: z_EmailOptout }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			await executeQuery("DELETE FROM email_optouts WHERE email = ?", [body.email]);
			return "Η διεύθυνση θα λαμβάνει ξανά μαζικά email";
		}, "Σφάλμα κατά την αφαίρεση της διεύθυνσης"),
	),
};
