import { describe, expect, test } from "bun:test";
import { emailServiceBody } from "../../lib/api/routes/emailService";
import { previewDeployConfig } from "../../scripts/cf";

/**
 * Preview never sends email: `scripts/cf.ts deploy:preview` sets EMAIL_DRY_RUN=1 on the preview worker, and the site then
 * asks the (production) emails worker for a dry run on every send. No network, no build: a production-like config shape.
 */

const payload = { to: "family@example.com", subject: "Επιτυχής εγγραφή", htmlTemplateName: "epitixis/epitixis_eggrafi.html" };

describe("emailServiceBody", () => {
	test("EMAIL_DRY_RUN=1 asks the worker for a dry run", () => {
		expect(emailServiceBody("token", payload, { EMAIL_DRY_RUN: "1" })).toEqual({ authToken: "token", ...payload, dryRun: true });
	});

	test("without it (production, local dev) the body is unchanged: the worker's own switch decides", () => {
		for (const EMAIL_DRY_RUN of [undefined, "", "0", "true"]) {
			const body = emailServiceBody("token", payload, { EMAIL_DRY_RUN });
			expect(body).toEqual({ authToken: "token", ...payload });
			expect("dryRun" in body).toBe(false);
		}
	});
});

describe("previewDeployConfig", () => {
	/** The shape of dist/server/wrangler.json after `CLOUDFLARE_ENV=production astro build`. */
	const production = {
		name: "byzantini-website",
		routes: [{ pattern: "musicschool-metamorfosi.gr", custom_domain: true }],
		vars: {},
		d1_databases: [{ binding: "DB", database_name: "byzantini-db", database_id: "20e4783b-f1b4-4362-ba76-7694c91cacce" }],
		r2_buckets: [{ binding: "S3_BUCKET", bucket_name: "byzantini-bucket" }],
		services: [
			{ binding: "EMAIL_SERVICE", service: "byzantini-website-emails" },
			{ binding: "PDF_SERVICE", service: "byzantini-website-pdf-gen" },
		],
		ratelimits: [{ name: "PUBLIC_LIMITER", namespace_id: "1001", simple: { limit: 10, period: 60 } }],
	};
	const preview = previewDeployConfig(production);

	test("asks for email dry runs and serves the drafts", () => {
		expect(preview.vars).toEqual({ DRAFT_PAGES: "1", EMAIL_DRY_RUN: "1" });
	});

	test("has its own rate-limit namespace, preview data and no custom domain", () => {
		expect(preview.ratelimits).toEqual([{ name: "PUBLIC_LIMITER", namespace_id: "1002", simple: { limit: 10, period: 60 } }]);
		expect(preview.name).toBe("byzantini-website-preview");
		expect(preview.routes).toBeUndefined();
		expect(preview.d1_databases[0].database_name).toBe("byzantini-db-preview");
		expect(preview.r2_buckets[0].bucket_name).toBe("byzantini-bucket-dev");
	});

	test("leaves the production config untouched", () => {
		expect(production.ratelimits[0].namespace_id).toBe("1001");
		expect(production.vars).toEqual({});
		expect(production.routes).toHaveLength(1);
	});
});
