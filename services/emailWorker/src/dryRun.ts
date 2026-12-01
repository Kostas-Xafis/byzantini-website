/**
 * Whether an email is only rendered and logged (a dry run) or really sent through MailerSend.
 *
 * Sending is OFF unless the deployed worker carries the production switch: the Cloudflare secret `DRY_RUN` set to
 * `false` (`bunx wrangler secret put DRY_RUN --config wrangler.jsonc`). The switch is in no file of the repository
 * (wrangler.jsonc has no `vars`) and in no local env file, so a local `wrangler dev` only renders and logs whatever its
 * `.dev.vars` holds, a real MailerSend key included. Every branch but the last is a dry run: the decision fails safe.
 *
 * Precedence:
 *  1. the caller asked for a dry run (`dryRun: true` in the request body: the preview site) → `request`. A request can
 *     only turn sending off, never on.
 *  2. `DRY_RUN` = `true` → `dry_run_var` (a forced dry run).
 *  3. `DRY_RUN` unset → `no_send_switch`; any value other than `true` / `false` → `dry_run_unrecognised`.
 *  4. no `MAILERSEND_API_KEY` → `no_api_key` (nothing to send with, and failing would only break the caller's flow).
 *  5. `ENVIRONMENT` = dev / development / local (older local `.dev.vars` files carry it) → `declared_dev`.
 *  6. a request addressed to localhost (a direct call to `wrangler dev`) → `localhost_host`.
 *  7. otherwise send (`send_switch`).
 *
 * No request header can tell production apart: the site reaches the worker only through its `EMAIL_SERVICE` service
 * binding, whose requests carry no `CF-Connecting-IP`, and the error-digest cron (`scheduled`) has no request at all.
 * Hence the explicit switch.
 */

/** The slice of the worker's `Env` the decision reads. */
export interface DryRunEnv {
	DRY_RUN?: string;
	MAILERSEND_API_KEY?: string;
	ENVIRONMENT?: string;
}

export type DryRunReason =
	"request" | "dry_run_var" | "no_send_switch" | "dry_run_unrecognised" | "no_api_key" | "declared_dev" | "localhost_host" | "send_switch";

export interface DryRunDecision {
	/** `true`: render and log only, never send. */
	on: boolean;
	/** Logged as `[dry-run:<reason>]`. */
	reason: DryRunReason;
}

const LOCAL_ENVIRONMENTS = new Set(["dev", "development", "local"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function decideDryRun(env: DryRunEnv, { request, requested }: { request?: Request; requested?: boolean } = {}): DryRunDecision {
	if (requested === true) return { on: true, reason: "request" };

	const dryRun = (env.DRY_RUN ?? "").trim().toLowerCase();
	if (dryRun === "true") return { on: true, reason: "dry_run_var" };
	if (dryRun !== "false") return { on: true, reason: dryRun ? "dry_run_unrecognised" : "no_send_switch" };

	if (!env.MAILERSEND_API_KEY) return { on: true, reason: "no_api_key" };
	if (LOCAL_ENVIRONMENTS.has((env.ENVIRONMENT ?? "").trim().toLowerCase())) return { on: true, reason: "declared_dev" };
	if (request) {
		const host = new URL(request.url).hostname;
		if (LOCAL_HOSTS.has(host) || host.endsWith(".localhost")) return { on: true, reason: "localhost_host" };
	}
	return { on: false, reason: "send_switch" };
}
