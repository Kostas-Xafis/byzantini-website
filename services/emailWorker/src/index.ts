import { decideDryRun, type DryRunDecision } from "./dryRun";
import { runErrorDigest } from "./errorDigest";
import { logRequest, toErrorMessage, NONE, type RequestOutcome } from "./observability";

export interface Env {
	/**
	 * R2 bucket (byzantini-bucket): per-send template reads (`html_templates/<name>`). The templates are written by
	 * `bun run templates:build --prod` with `wrangler r2 object put`, never through this worker.
	 */
	BUCKET: R2Bucket;
	/** MailerSend API key (secret via `wrangler secret put`). */
	MAILERSEND_API_KEY?: string;
	/** Shared secret the website sends as `authToken` in the request body. */
	SERVICE_AUTH_TOKEN?: string;
	/**
	 * The production switch (Cloudflare secret, never in a file): `false` is the only value that lets this worker send;
	 * `true` forces a dry run; unset is a dry run too. See `decideDryRun` (dryRun.ts).
	 */
	DRY_RUN?: string;
	/** Legacy: `development` (older local `.dev.vars` files) keeps a dry run. It can never turn sending on. */
	ENVIRONMENT?: string;
	/**
	 * Analytics Engine dataset for lite request telemetry (see observability.ts).
	 * Optional so the worker still runs if the binding is unavailable.
	 */
	ANALYTICS?: AnalyticsEngineDataset;
	/**
	 * The website's D1 database (byzantini-db) — read by the «Σφάλματα» digest cron only (`sys_errors`,
	 * `sys_users`). Optional so `fetch` keeps working where the binding is absent.
	 */
	DB?: D1Database;
}

interface MailRequest {
	authToken?: string;
	to?: string;
	subject?: string;
	htmlTemplateName?: string;
	templateData?: Record<string, string | number | undefined>;
	/** Optional reply address (e.g. the family that filled in the site's «Δήλωση Ενδιαφέροντος»); default: the sender. */
	replyTo?: { email?: string; name?: string };
	/** `true`: render and log only (the preview site sends it, `EMAIL_DRY_RUN=1`). It can only turn sending off. */
	dryRun?: boolean;
}

const SENDER_EMAIL = "no-reply@musicschool-metamorfosi.gr";
const SENDER_NAME = "Σχολή Βυζαντινής & Παραδοσιακής Μουσικής";
// Only filename-ish template names (fixed internal templates, no path traversal).
const TEMPLATE_NAME_PATTERN = /^[a-zA-Z0-9_./-]+$/;

/** Request details gathered while handling, recorded in the telemetry line. */
interface RequestMeta {
	endpoint: string;
	template: string;
	count: number;
}

/** A handled request: the response, plus how it should be recorded. */
interface HandledRequest {
	response: Response;
	outcome: RequestOutcome;
	/** Short, non-sensitive failure reason (defaults to `NONE`). */
	error?: string;
}

export default {
	async fetch(request: Request<unknown, IncomingRequestCfProperties>, env: Env): Promise<Response> {
		const startedAt = Date.now();
		// Correlates the response, the log line and the Analytics Engine point.
		const requestId = crypto.randomUUID();
		const meta: RequestMeta = { endpoint: NONE, template: NONE, count: 0 };

		let handled: HandledRequest;
		try {
			handled = await handleRequest(request, env, meta);
		} catch (e) {
			// Unexpected failure: keep the 500 contract the worker had before
			// observability, but make sure it is recorded.
			console.error("Unhandled error while handling email request", { requestId, error: e });
			handled = {
				response: new Response("Internal service error", { status: 500 }),
				outcome: "error",
				error: toErrorMessage(e),
			};
		}

		logRequest(env, {
			requestId,
			outcome: handled.outcome,
			status: handled.response.status,
			durationMs: Date.now() - startedAt,
			endpoint: meta.endpoint,
			template: meta.template,
			count: meta.count,
			colo: request.cf?.colo ?? NONE,
			error: handled.error ?? NONE,
		});

		// Re-wrap so a response can be correlated with its log line. The body
		// stream passes through untouched (no buffering).
		const headers = new Headers(handled.response.headers);
		headers.set("X-Request-Id", requestId);
		return new Response(handled.response.body, {
			status: handled.response.status,
			statusText: handled.response.statusText,
			headers,
		});
	},
	/** Cron (wrangler.jsonc `triggers`): emails the sysadmins new server errors — see errorDigest.ts. */
	async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
		if (!env.DB) {
			console.warn("[errors] no DB binding — digest skipped");
			return;
		}
		// Like a send: real emails only with the production switch (the secret DRY_RUN=false), so a local
		// `--test-scheduled` run only logs.
		const dryRun = decideDryRun(env);
		ctx.waitUntil(runErrorDigest(env.DB, (email) => deliverEmail(env, email, dryRun)).catch((error) => console.error("[errors] digest failed", error)));
	},
} satisfies ExportedHandler<Env>;

async function handleRequest(request: Request, env: Env, meta: RequestMeta): Promise<HandledRequest> {
	if (request.method !== "POST")
		return {
			response: new Response("Invalid request. This service accepts only POST requests", { status: 400 }),
			outcome: "bad_request",
			error: "method_not_post",
		};

	if (!env.SERVICE_AUTH_TOKEN)
		return {
			response: new Response("Internal service error", { status: 500 }),
			outcome: "error",
			error: "auth_token_not_configured",
		};

	// The one endpoint: the site's EMAIL_SERVICE binding posts to `/`. (`POST /html-templates` is gone: the templates
	// are published with `wrangler r2 object put`, scripts/buildTemplates.ts.)
	if (new URL(request.url).pathname !== "/")
		return {
			response: new Response("Not found", { status: 404 }),
			outcome: "bad_request",
			error: "unknown_path",
		};

	// Transactional email send.
	meta.endpoint = "send";
	const body = (await request.json().catch(() => null)) as MailRequest | null;
	if (!body)
		return {
			response: new Response("Malformed request, please check the request body.", { status: 400 }),
			outcome: "bad_request",
			error: "malformed_body",
		};

	// Template name only — never the recipient or the subject (see observability.ts).
	meta.template = body.htmlTemplateName ?? NONE;

	try {
		await mailService(body, env, request);
		meta.count = 1;
		return { response: new Response("Success", { status: 200 }), outcome: "ok" };
	} catch (e) {
		if (e instanceof Error && e.message === "Invalid authentication token")
			return {
				response: new Response("Invalid authentication token", { status: 401 }),
				outcome: "unauthorized",
				error: "invalid_token",
			};
		// The upstream detail is only ever logged (already masked in mailService), never echoed to the caller.
		console.error("Email send failed:", toErrorMessage(e));
		return {
			response: new Response("Failed request", { status: 400 }),
			outcome: "error",
			error: toErrorMessage(e),
		};
	}
}

/** Renders the template and sends the email (mirrors email/src/mailserend.ts mailService). */
export async function mailService(body: MailRequest, env: Env, request?: Request): Promise<void> {
	const { authToken, to, subject, htmlTemplateName, templateData = {}, replyTo, dryRun } = body;

	if (!env.SERVICE_AUTH_TOKEN) throw new Error("No service auth token configured");
	const valid = await constantTimeEqual(authToken ?? "", env.SERVICE_AUTH_TOKEN);
	if (!valid) throw new Error("Invalid authentication token");

	if (!to) throw new Error("No recipient provided");
	if (!subject) throw new Error("No subject provided");
	if (!htmlTemplateName) throw new Error("No HTML template name provided");
	if (!TEMPLATE_NAME_PATTERN.test(htmlTemplateName) || htmlTemplateName.includes("..")) throw new Error(`Invalid HTML template name: ${htmlTemplateName}`);

	// Templates live in the worker's R2 bucket (keys `html_templates/<name>`, written by `templates:build --prod`).
	// Read them from the binding directly: no HTTP fetch from the website's file proxy.
	const html = await getHTMLTemplate(env, htmlTemplateName, templateData);

	// A reply address must look like one; anything else falls back to the sender (never fails the send).
	const reply = replyTo?.email && REPLY_TO_PATTERN.test(replyTo.email) ? { email: replyTo.email, name: replyTo.name?.slice(0, 120) } : undefined;

	// `dryRun: true` from the caller (the preview site) can only turn sending off.
	await deliverEmail(env, { to, subject, html, label: htmlTemplateName, replyTo: reply }, decideDryRun(env, { request, requested: dryRun === true }));
}

/**
 * Sends one rendered email through MailerSend — or, in a dry run, only logs it (masked recipient, truncated HTML).
 * `label` names the email in the logs (the template name), never its content.
 */
export async function deliverEmail(
	env: Env,
	{ to, subject, html, label, replyTo }: { to: string; subject: string; html: string; label: string; replyTo?: { email: string; name?: string } },
	dryRun: DryRunDecision,
): Promise<void> {
	if (dryRun.on) {
		// Nothing is sent without the production switch (dryRun.ts): a local `wrangler dev` and the preview site
		// only render and log. Real recipients are masked; the auth token is never logged; the HTML is truncated.
		console.log(`[dry-run:${dryRun.reason}] would send to=${maskEmail(to)} subject=${subject} template=${label} html=${html.length}b`);
		console.log(html.slice(0, 500));
		return;
	}

	if (!env.MAILERSEND_API_KEY) throw new Error("No MailerSend API key provided");

	const res = await fetch("https://api.mailersend.com/v1/email", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${env.MAILERSEND_API_KEY}`,
		},
		body: JSON.stringify({
			from: { email: SENDER_EMAIL, name: SENDER_NAME },
			to: [{ email: to }],
			reply_to: replyTo ? { email: replyTo.email, ...(replyTo.name ? { name: replyTo.name } : {}) } : { email: SENDER_EMAIL, name: SENDER_NAME },
			subject,
			html,
		}),
	});
	if (!res.ok) {
		// The upstream detail can repeat the recipient: mask every address in it before it reaches a log.
		const detail = (await res.text().catch(() => "")).replace(/[^\s"'<>,;:()]+@[^\s"'<>,;:()]+/g, (m) => maskEmail(m));
		throw new Error(`MailerSend responded ${res.status}: ${detail.slice(0, 200)}`);
	}
	console.log(`[mail] to=${maskEmail(to)} subject=${subject} template=${label}`);
}

/**
 * Masks a recipient so dry-run logs stay useful without writing full personal
 * data into the logs: `kostas@example.com` → `ko***@example.com`.
 */
export function maskEmail(value: string): string {
	const at = value.lastIndexOf("@");
	if (at <= 0) return value.length <= 2 ? "***" : `${value.slice(0, 2)}***`;
	const local = value.slice(0, at);
	const domain = value.slice(at);
	const shown = local.slice(0, Math.min(2, local.length));
	return `${shown}***${domain}`;
}

const getHTMLTemplate = async (env: Env, name: string, data: Record<string, string | number | undefined>) => {
	const template = await env.BUCKET.get(`html_templates/${name}`);
	if (!template) throw new Error(`Could not find the HTML template (${name}) in the bucket.`);
	return applyToTemplate(await template.text(), data);
};

/** A plausible single email address (no spaces, one @, a dot in the domain). */
const REPLY_TO_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Template values are text, never markup: a submitted form field must not be able to inject HTML/links into a school email. */
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const applyToTemplate = (template: string, data: Record<string, string | number | undefined>) => {
	const regex = /{{\s*([a-zA-Z0-9_]+)\s*}}/g;
	return template.replace(regex, (_, match: string) => escapeHtml(String(data[match] ?? "")));
};

/** Constant-time-ish secret comparison via SHA-256 (no early exit on length/content). */
const constantTimeEqual = async (a: string, b: string): Promise<boolean> => {
	const enc = new TextEncoder();
	const [da, db] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
	const ua = new Uint8Array(da);
	const ub = new Uint8Array(db);
	if (ua.length !== ub.length) return false;
	return ua.every((v, i) => v === ub[i]);
};
