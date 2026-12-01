import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { decideDryRun, type DryRunEnv } from "../src/dryRun";

/**
 * The worker's send decision (src/dryRun.ts): it sends only with the production switch, the Cloudflare secret
 * `DRY_RUN=false`. Pure function, no workerd, no network.
 */

const KEY = "mlsn.test-key-never-used";
/** What production holds once the switch is set: the secret and the MailerSend key, no ENVIRONMENT. */
const PRODUCTION: DryRunEnv = { DRY_RUN: "false", MAILERSEND_API_KEY: KEY };
/** The site's EMAIL_SERVICE binding addresses the worker like this (lib/api/routes/emailService.ts); no CF-Connecting-IP. */
const bindingRequest = () => new Request("https://email-service.internal/", { method: "POST" });

describe("decideDryRun", () => {
	test("production with the switch sends, for a binding call and for the cron", () => {
		expect(decideDryRun(PRODUCTION, { request: bindingRequest() })).toEqual({ on: false, reason: "send_switch" });
		expect(decideDryRun(PRODUCTION)).toEqual({ on: false, reason: "send_switch" });
	});

	test("without the switch nothing is sent, even with a real key and the old ENVIRONMENT=production", () => {
		for (const env of [{ MAILERSEND_API_KEY: KEY }, { MAILERSEND_API_KEY: KEY, ENVIRONMENT: "production" }, { MAILERSEND_API_KEY: KEY, DRY_RUN: "" }]) {
			expect(decideDryRun(env, { request: bindingRequest() })).toEqual({ on: true, reason: "no_send_switch" });
			expect(decideDryRun(env)).toEqual({ on: true, reason: "no_send_switch" });
		}
	});

	test("a local .dev.vars with a MailerSend key but no ENVIRONMENT line never sends", () => {
		const local = new Request("http://127.0.0.1:8788/", { method: "POST" });
		expect(decideDryRun({ MAILERSEND_API_KEY: KEY, SERVICE_AUTH_TOKEN: "t" } as DryRunEnv, { request: local })).toEqual({
			on: true,
			reason: "no_send_switch",
		});
	});

	test("DRY_RUN=true forces a dry run; any other value than true/false is a dry run", () => {
		expect(decideDryRun({ ...PRODUCTION, DRY_RUN: "true" })).toEqual({ on: true, reason: "dry_run_var" });
		expect(decideDryRun({ ...PRODUCTION, DRY_RUN: " TRUE " })).toEqual({ on: true, reason: "dry_run_var" });
		for (const value of ["0", "no", "off", "1", "yes", "flase"])
			expect(decideDryRun({ ...PRODUCTION, DRY_RUN: value })).toEqual({ on: true, reason: "dry_run_unrecognised" });
		expect(decideDryRun({ ...PRODUCTION, DRY_RUN: " False " })).toEqual({ on: false, reason: "send_switch" });
	});

	test("a request can only turn sending off (the preview site's dryRun: true)", () => {
		expect(decideDryRun(PRODUCTION, { request: bindingRequest(), requested: true })).toEqual({ on: true, reason: "request" });
		expect(decideDryRun(PRODUCTION, { request: bindingRequest(), requested: false })).toEqual({ on: false, reason: "send_switch" });
		// Asking for a real send does not override a missing switch.
		expect(decideDryRun({ MAILERSEND_API_KEY: KEY }, { request: bindingRequest(), requested: false })).toEqual({ on: true, reason: "no_send_switch" });
	});

	test("with the switch: no key, a declared dev environment or a localhost call still stay dry runs", () => {
		expect(decideDryRun({ DRY_RUN: "false" })).toEqual({ on: true, reason: "no_api_key" });
		for (const ENVIRONMENT of ["development", "dev", "local", "Development"])
			expect(decideDryRun({ ...PRODUCTION, ENVIRONMENT })).toEqual({ on: true, reason: "declared_dev" });
		for (const url of ["http://localhost:8788/", "http://127.0.0.1:8788/", "http://[::1]:8788/", "http://e2e.localhost:8788/"])
			expect(decideDryRun(PRODUCTION, { request: new Request(url, { method: "POST" }) })).toEqual({ on: true, reason: "localhost_host" });
	});
});

describe("wrangler.jsonc", () => {
	const config = readFileSync(path.resolve(import.meta.dir, "../wrangler.jsonc"), "utf8");

	test("has no public address: only the site's service binding reaches the worker", () => {
		expect(config).toMatch(/"workers_dev"\s*:\s*false/);
		expect(config).toMatch(/"preview_urls"\s*:\s*false/);
	});

	test("declares no vars, so the send switch can only be the Cloudflare secret", () => {
		expect(config).not.toMatch(/"vars"\s*:/);
		expect(config).not.toMatch(/"DRY_RUN"\s*:/);
	});
});
