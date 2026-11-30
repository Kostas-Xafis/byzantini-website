/**
 * Loads the teachers' scanned signatures for the «Δελτία Υποψηφίων» in one go (instead of one upload each in the
 * admin page «Δελτία Υποψηφίων» → «Υπογραφές και αποφάσεις»).
 *
 *   bun scripts/examSignatures.ts <folder>                 # dry run against the local dev database
 *   bun scripts/examSignatures.ts <folder> --apply         # writes the local R2 + D1
 *   bun scripts/examSignatures.ts <folder> --remote        # production: dry run first, then --apply (back up first)
 *
 * <folder> holds the PNG files and a `signatures.json`:
 *   { "director": "<teachers.fullname>", "signatures": [{ "fullname": "…", "file": "x.png", "signature_name": "Πρωτ. …" }] }
 * Teachers are matched by their exact `fullname` in the target database (ids differ between databases). The folder is
 * personal data: keep it out of the repository (deltia-mathiton/ is gitignored).
 *
 * Each file goes to R2 under `signatures/` (private: not a public prefix) as `<teacher id>-<content hash>.png`, and the
 * teacher row gets `signature` + `signature_name`; the director goes to `exam_sheet_settings`. A teacher's previous
 * signature file is left in the bucket (harmless; the admin page's own upload deletes it).
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const folder = args.find((a) => !a.startsWith("--"));
const remote = flag("--remote");
const apply = flag("--apply");

if (!folder) {
	console.error("Usage: bun scripts/examSignatures.ts <folder> [--remote] [--apply]");
	process.exit(1);
}

type Manifest = { director?: string; signatures: { fullname: string; file: string; signature_name: string }[] };

async function run(cmd: string[]): Promise<string> {
	const proc = Bun.spawn(["bunx", "wrangler", ...cmd], { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`wrangler ${cmd.slice(0, 3).join(" ")} failed (${code}):\n${err || out}`);
	return out;
}

const target = remote ? "--remote" : "--local";
const query = async <T>(sql: string): Promise<T[]> =>
	(JSON.parse(await run(["d1", "execute", "DB", target, "--json", "--command", sql])) as { results: T[] }[])[0]?.results ?? [];
const sqlString = (value: string) => `'${value.replaceAll("'", "''")}'`;

const manifest = JSON.parse(await readFile(join(folder, "signatures.json"), "utf8")) as Manifest;
const teachers = await query<{ id: number; fullname: string }>("SELECT id, fullname FROM teachers");
const byName = new Map(teachers.map((t) => [t.fullname, t.id]));

const statements: string[] = [];
const uploads: { key: string; path: string }[] = [];
let missing = 0;
for (const s of manifest.signatures) {
	const id = byName.get(s.fullname);
	if (!id) {
		console.warn(`  ✗ no teacher named «${s.fullname}»`);
		missing++;
		continue;
	}
	const path = join(folder, s.file);
	const hash = createHash("sha256")
		.update(await readFile(path))
		.digest("hex")
		.slice(0, 12);
	const file = `${id}-${hash}.png`;
	uploads.push({ key: `signatures/${file}`, path });
	statements.push(`UPDATE teachers SET signature = ${sqlString(file)}, signature_name = ${sqlString(s.signature_name)} WHERE id = ${id};`);
	console.log(`  ✓ ${s.fullname} (#${id}) → ${file}, «${s.signature_name}»`);
}
if (manifest.director) {
	const id = byName.get(manifest.director);
	if (id) {
		statements.push(
			`INSERT INTO exam_sheet_settings (key, value) VALUES ('director_teacher_id', '${id}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;`,
		);
		console.log(`  ✓ Διευθυντής: ${manifest.director} (#${id})`);
	} else console.warn(`  ✗ no teacher named «${manifest.director}» (director)`);
}

console.log(`\n${uploads.length} signatures, ${missing} unmatched, target: ${remote ? "PRODUCTION" : "local dev"}`);
if (!apply) {
	console.log("Dry run: nothing written. Add --apply to write.");
	process.exit(0);
}

for (const { key, path } of uploads) await run(["r2", "object", "put", `byzantini-bucket/${key}`, "--file", path, "--content-type", "image/png", target]);
const sqlFile = join(REPO_ROOT, ".wrangler", `exam-signatures-${Date.now()}.sql`);
await Bun.write(sqlFile, statements.join("\n") + "\n");
await run(["d1", "execute", "DB", target, "--file", sqlFile, ...(remote ? ["-y"] : [])]);
console.log("Done.");
