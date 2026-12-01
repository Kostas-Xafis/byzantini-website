import { render } from "@react-email/render";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { templates } from "../render/index";
import { smsTemplates } from "../render/sms/index";
import { loadEnvFile } from "../src/loadEnvFile";
import { estimateSegments } from "../src/sms/segments";
import { DEFAULT_LOCAL_STATE, describeTarget, publishTemplates, TEMPLATE_BUCKET, type PublishTarget } from "./publishTemplates";

/**
 * Compiles the React Email template registry into static HTML files under
 * html_templates/ and, when PROJECT_ABSOLUTE_PATH is set, mirrors them into
 * bucket/latest/html_templates/.
 *
 * The same run compiles the SMS registry (render/sms/index.tsx) to plain text
 * under sms_templates/ — see the SMS section near the bottom.
 *
 * Usage:
 *   bun run templates:build              # local files only
 *   bun run templates:build --prod       # also publish to the production R2 bucket (wrangler r2 object put --remote)
 *   bun run templates:build --dev        # also publish to the local R2 of this folder's `wrangler dev`
 *   bun run templates:build --dev --persist-to ../../.wrangler/state   # ...of a `wrangler dev --persist-to` session
 *   bun run templates:build --prod --dry-run   # show what would be written and stop before publishing
 *
 * Publishing writes each built file with `wrangler r2 object put` to
 * `byzantini-bucket/html_templates/<name>`, the keys the emails worker's
 * per-send reads use (scripts/publishTemplates.ts). It needs the existing
 * `wrangler login`, no token and no worker URL.
 * SMS bodies are never published; they stay local to the CLI.
 */
const args = process.argv.slice(2);
const wantsProd = args.includes("--prod");
const wantsDev = args.includes("--dev");
if (wantsProd && wantsDev) throw new Error("Pass either --prod or --dev, not both.");
const uploadTarget: "prod" | "dev" | null = wantsProd ? "prod" : wantsDev ? "dev" : null;
/** `--dry-run`: build + report what would be published, but write nothing to any bucket. */
const dryRun = args.includes("--dry-run");
/** `--persist-to <dir>` (with `--dev`): the local state folder of a `wrangler dev` started with the same flag. */
const persistIndex = args.indexOf("--persist-to");
const persistTo = persistIndex === -1 ? null : args[persistIndex + 1];
if (persistIndex !== -1 && (!persistTo || persistTo.startsWith("--"))) throw new Error("--persist-to needs a folder.");
if (persistTo && uploadTarget !== "dev") throw new Error("--persist-to applies to --dev only.");
const publishTarget: PublishTarget | null =
	uploadTarget === "prod"
		? { kind: "prod" }
		: uploadTarget === "dev"
			? { kind: "dev", persistTo: persistTo ? path.resolve(persistTo) : DEFAULT_LOCAL_STATE }
			: null;

/** Bird rejects a free-text SMS above 12 segments outright, so warn when a body approaches it. */
const SMS_HARD_CAP = 12;

const envDir = path.resolve(import.meta.dir, "../src/..");
const envFile = uploadTarget === "prod" ? ".env.production" : uploadTarget === "dev" ? ".env.development" : null;

// `override: true` — the target was picked explicitly on the command line, so
// the matching env file MUST win over the `.env.development` Bun auto-loaded
// before this script started (e.g. its PROJECT_ABSOLUTE_PATH). See
// src/loadEnvFile.ts.
if (envFile) loadEnvFile(path.join(envDir, envFile), { override: true });

const templatesDir = path.resolve(import.meta.dir, "../html_templates");
const projectPath = process.env.PROJECT_ABSOLUTE_PATH;
const bucketTemplatesDir = projectPath ? path.resolve(projectPath, "bucket/latest/html_templates") : null;

const produced: { key: string; path: string }[] = [];

for (const t of templates) {
	const html = await render(t.build(), { pretty: true });
	const target = path.join(templatesDir, t.name);
	await mkdir(path.dirname(target), { recursive: true });
	await writeFile(target, html, "utf8");
	produced.push({ key: `html_templates/${t.name}`, path: target });
	console.log(`Wrote  ${path.relative(process.cwd(), target)} (${html.length} bytes)`);

	if (bucketTemplatesDir) {
		const bucketTarget = path.join(bucketTemplatesDir, t.name);
		await mkdir(path.dirname(bucketTarget), { recursive: true });
		await writeFile(bucketTarget, await readFile(target, "utf8"));
		console.log(`Synced ${path.join("bucket/latest/html_templates", t.name)}`);
	}
}

/**
 * SMS bodies: the same React Email components, rendered to plain text instead
 * of HTML and written to sms_templates/, where the campaign CLI reads them.
 *
 * Deliberately NOT published to R2: the website serves emails to mail clients,
 * and nothing outside this repo ever needs an SMS body.
 */
const smsDir = path.resolve(import.meta.dir, "../sms_templates");
const smsReport: { name: string; count: number; encoding: string; characters: number }[] = [];

for (const t of smsTemplates) {
	const text = await render(t.build(), { plainText: true });
	const target = path.join(smsDir, t.name);
	await mkdir(path.dirname(target), { recursive: true });
	// A trailing newline makes the artefact a well-formed text file (so `git diff`
	// and `wc -l` behave, and editors do not warn); renderSmsText trims it back off
	// before sending, so it never reaches a recipient.
	await writeFile(target, `${text}\n`, "utf8");
	const segments = estimateSegments(text);
	smsReport.push({ name: t.name, ...segments });
	// Greek is UCS-2, so the segment count IS the cost story — print it beside
	// every file so an over-long edit shows up here rather than mid-campaign.
	console.log(`Wrote  ${path.relative(process.cwd(), target)} (${segments.count} segment(s), ${segments.characters} ${segments.encoding} chars)`);
}

if (smsReport.length > 0) {
	const worst = smsReport.reduce((a, b) => (b.count > a.count ? b : a));
	console.log(`SMS bodies: ${smsReport.length} built; largest is ${worst.count} segment(s) (${worst.name}).`);
	if (worst.count > SMS_HARD_CAP) {
		console.warn(`WARNING: Bird rejects a body above ${SMS_HARD_CAP} segments — shorten ${worst.name} (or split the campaign).`);
	}
}

if (publishTarget && dryRun) {
	console.log(`\n[dry-run] would write ${produced.length} file(s) to ${describeTarget(publishTarget)}:`);
	for (const file of produced) console.log(`  ${TEMPLATE_BUCKET}/${file.key}`);
} else if (publishTarget) {
	console.log(`\nPublishing ${produced.length} file(s) to ${describeTarget(publishTarget)}…`);
	await publishTemplates(produced, publishTarget);
	console.log(`\nDone — ${produced.length} template(s) published to ${describeTarget(publishTarget)}.`);
}

if (!bucketTemplatesDir && !uploadTarget) {
	console.log("\nTip: set PROJECT_ABSOLUTE_PATH in the env file to also sync to bucket/latest/html_templates/.");
}
if (!uploadTarget) {
	console.log("\nTip: add --prod (or --dev) to upload the built templates to the R2 bucket.");
}
