import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
	assertBucketBinding,
	DEFAULT_LOCAL_STATE,
	TEMPLATE_BUCKET,
	TEMPLATE_CONTENT_TYPE,
	WORKER_CONFIG,
	WORKER_DIR,
	wranglerPutArgs,
} from "../scripts/publishTemplates";

/** `templates:build --prod/--dev` (scripts/publishTemplates.ts): the wrangler command lines only, nothing is spawned. */

const file = { key: "html_templates/epitixis/epitixis_eggrafi.html", path: "/tmp/epitixis_eggrafi.html" };

describe("wranglerPutArgs", () => {
	test("--prod writes the production bucket with the old route's key and content type", () => {
		const args = wranglerPutArgs(file, { kind: "prod" });
		expect(args.slice(0, 4)).toEqual(["r2", "object", "put", "byzantini-bucket/html_templates/epitixis/epitixis_eggrafi.html"]);
		expect(args).toContain("--remote");
		expect(args).not.toContain("--local");
		expect(args[args.indexOf("--content-type") + 1]).toBe("text/html; charset=utf-8");
		expect(args[args.indexOf("--file") + 1]).toBe(file.path);
		expect(args[args.indexOf("--config") + 1]).toBe(WORKER_CONFIG);
	});

	test("--dev writes the local state that `wrangler dev --config wrangler.jsonc` reads in this folder", () => {
		expect(DEFAULT_LOCAL_STATE).toBe(path.join(WORKER_DIR, ".wrangler", "state"));
		const args = wranglerPutArgs(file, { kind: "dev", persistTo: DEFAULT_LOCAL_STATE });
		expect(args).toContain("--local");
		expect(args).not.toContain("--remote");
		expect(args[args.indexOf("--persist-to") + 1]).toBe(DEFAULT_LOCAL_STATE);
	});

	test("refuses a key outside html_templates/", () => {
		for (const key of ["pdf_templates/x.pdf", "html_templates/../secrets.json", "html_templates/a b.html", "x.html"])
			expect(() => wranglerPutArgs({ key, path: "/tmp/x" }, { kind: "prod" })).toThrow();
	});
});

describe("assertBucketBinding", () => {
	test("matches the worker's own wrangler.jsonc", () => {
		expect(TEMPLATE_BUCKET).toBe("byzantini-bucket");
		expect(TEMPLATE_CONTENT_TYPE).toBe("text/html; charset=utf-8");
		expect(() => assertBucketBinding(readFileSync(WORKER_CONFIG, "utf8"))).not.toThrow();
	});

	test("fails when BUCKET points at another bucket", () => {
		expect(() => assertBucketBinding(`"r2_buckets": [{ "binding": "BUCKET", "bucket_name": "byzantini-bucket-dev" }]`)).toThrow();
	});
});
