import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Publishes the built html_templates into the R2 bucket the emails worker reads its templates from (binding `BUCKET`
 * → `byzantini-bucket`, keys `html_templates/<name>`) with `wrangler r2 object put`, spawned per file the way
 * src/db.ts spawns `wrangler d1 execute`: the existing `wrangler login`, no API token, no S3 credentials, and no call
 * to the worker (it has no public URL any more).
 *
 *  - `prod`: `--remote`, the production bucket.
 *  - `dev`: `--local --persist-to <state>`, the local R2 that `wrangler dev --config wrangler.jsonc` run in this folder
 *    reads. Wrangler keeps local state in `.wrangler/state` next to the config file unless `--persist-to` says
 *    otherwise (`getLocalPersistencePath` in wrangler), so the default is services/emailWorker/.wrangler/state; a
 *    `wrangler dev --persist-to <dir>` session needs `templates:build --dev --persist-to <dir>`.
 *
 * Same keys and content type as the worker's retired `POST /html-templates` route wrote.
 */

export const WORKER_DIR = path.resolve(import.meta.dir, "..");
export const WORKER_CONFIG = path.join(WORKER_DIR, "wrangler.jsonc");
/** The bucket bound as `BUCKET` in wrangler.jsonc (checked against the config before anything is written). */
export const TEMPLATE_BUCKET = "byzantini-bucket";
export const TEMPLATE_CONTENT_TYPE = "text/html; charset=utf-8";
/** Where `wrangler dev --config wrangler.jsonc` keeps its local R2 when no `--persist-to` is given. */
export const DEFAULT_LOCAL_STATE = path.join(WORKER_DIR, ".wrangler", "state");
/** Only built templates, never a path outside `html_templates/` (the old route's rule). */
const TEMPLATE_KEY_PATTERN = /^html_templates\/[a-zA-Z0-9_./-]+$/;
/** A few wrangler processes at once: each one is a Node start-up, and the local state is one SQLite store. */
const PARALLEL_UPLOADS = { prod: 4, dev: 1 } as const;

export type PublishTarget = { kind: "prod" } | { kind: "dev"; persistTo: string };
export type TemplateFile = { key: string; path: string };

/** The `wrangler` arguments that write one template (no secret is ever on this command line). */
export function wranglerPutArgs(file: TemplateFile, target: PublishTarget): string[] {
	if (!TEMPLATE_KEY_PATTERN.test(file.key) || file.key.includes("..")) throw new Error(`Refusing to publish the key ${file.key}`);
	const where = target.kind === "prod" ? ["--remote"] : ["--local", "--persist-to", target.persistTo];
	return [
		"r2",
		"object",
		"put",
		`${TEMPLATE_BUCKET}/${file.key}`,
		"--file",
		file.path,
		"--content-type",
		TEMPLATE_CONTENT_TYPE,
		"--config",
		WORKER_CONFIG,
		...where,
	];
}

export function describeTarget(target: PublishTarget): string {
	return target.kind === "prod" ? `r2://${TEMPLATE_BUCKET} (production, --remote)` : `the local R2 in ${target.persistTo} (--local)`;
}

/** Fails when wrangler.jsonc no longer binds `BUCKET` to the bucket written here, so a rename cannot go unnoticed. */
export function assertBucketBinding(configText: string): void {
	const binding = new RegExp(`"binding"\\s*:\\s*"BUCKET"\\s*,\\s*"bucket_name"\\s*:\\s*"${TEMPLATE_BUCKET}"`);
	if (!binding.test(configText)) throw new Error(`wrangler.jsonc does not bind BUCKET to ${TEMPLATE_BUCKET}: update scripts/publishTemplates.ts.`);
}

async function putOne(file: TemplateFile, target: PublishTarget): Promise<void> {
	const wranglerBin = path.join(WORKER_DIR, "node_modules/wrangler/bin/wrangler.js");
	const proc = Bun.spawn({
		cmd: ["node", wranglerBin, ...wranglerPutArgs(file, target)],
		cwd: WORKER_DIR,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	const exitCode = await proc.exited;
	if (exitCode !== 0) throw new Error(`wrangler r2 object put ${file.key} failed (exit ${exitCode}):\n${(stderr.trim() || stdout.trim()).slice(-2000)}`);
}

/** Writes every file; stops scheduling new writes after the first failure and throws it. */
export async function publishTemplates(files: TemplateFile[], target: PublishTarget): Promise<void> {
	assertBucketBinding(readFileSync(WORKER_CONFIG, "utf8"));
	const queue = [...files];
	let failure: unknown = null;
	let done = 0;
	const worker = async () => {
		while (queue.length > 0 && !failure) {
			const file = queue.shift()!;
			try {
				await putOne(file, target);
				done += 1;
				console.log(`Published ${file.key} (${done}/${files.length})`);
			} catch (error) {
				failure ??= error;
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(PARALLEL_UPLOADS[target.kind], files.length) }, worker));
	if (failure) throw failure;
}
