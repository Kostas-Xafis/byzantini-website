#!/usr/bin/env bun
/**
 * cleanDevTestData.ts — remove the rows the API test suite leaves behind.
 *
 * The tests write real rows (that is the point: they exercise live routes), so
 * after `bun run test` the local dev database holds fixtures such as pupils
 * with ΑΜ 9000-9999 ("Δοκιμαστικός Μαθητής"), a couple of test payments and
 * `pupils.test.*@example.com` / `subscriptions.test.*@example.com` newsletter subscriptions, plus the «Ιστορικό
 * ενεργειών» entries those runs write (`sys_activity`). The e2e smoke suite
 * (e2e/) and the API suites register «Δοκιμαστικός Μαθητής» pupils (a real-range ΑΜ, given automatically, with a
 * `pupils.test.*@example.com` email) and the e2e suite creates throwaway
 * `e2e.*@example.com` admins; it deletes them itself, these are the safety
 * net for a run that was killed half-way. They pollute the admin UI and the
 * counts, so this script removes them and re-derives the `total_enrollments`
 * counter.
 *
 * Local only — it never talks to Cloudflare.
 *
 * Usage:
 *   bun scripts/cleanDevTestData.ts            # report what would be removed
 *   bun scripts/cleanDevTestData.ts --apply    # remove it
 */
import { Database } from "bun:sqlite";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const REPO_ROOT = path.resolve(import.meta.dir, "..");
const D1_STATE_DIR = path.join(REPO_ROOT, ".wrangler/state/v3/d1/miniflare-D1DatabaseObject");

/** Fixtures the test suites create. Keep in sync with tests/api/*.test.ts and e2e/*.spec.ts. */
const TEST_PUPIL_WHERE = "(am BETWEEN 9000 AND 9999 OR email LIKE 'pupils.test.%@example.com' OR (last_name = 'Μαθητής' AND first_name = 'Δοκιμαστικός'))";
/** `subscriptions.test.*`: the newsletter suite's sign-ups (tests/api/emailSubscriptions.test.ts). */
const TEST_EMAIL_LIKE = ["pupils.test.%@example.com", "test.%example.com", "subscriptions.test.%@example.com"];
/** The e2e suite's throwaway admins (e2e/support/fixtures.ts). */
const TEST_ADMIN_EMAIL_LIKE = "e2e.%@example.com";
/** «Δηλώσεις ενδιαφέροντος» the API suite posts (tests/api/interestDeclarations.test.ts). */
const TEST_INTEREST_EMAIL_LIKE = "interest.test.%@example.com";
/**
 * Activity rows of test runs: made by a throwaway `@example.com` admin, or naming a test fixture (an invite to /
 * pupil with an `@example.com` address, a «Δοκιμαστικός Μαθητής»). Not every row of the harness admin — once the
 * local DB is a production replica it also holds the real history.
 */
const TEST_ACTIVITY_WHERE = "user_email LIKE '%@example.com' OR summary LIKE '%@example.com%' OR summary LIKE '%Δοκιμαστικός%'";

function findDbFile(): string {
	if (!existsSync(D1_STATE_DIR)) throw new Error(`Local D1 directory not found: ${D1_STATE_DIR}`);
	const files = readdirSync(D1_STATE_DIR)
		.filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"))
		.map((name) => path.join(D1_STATE_DIR, name))
		.filter((file) => statSync(file).size > 0)
		.sort((a, b) => statSync(b).size - statSync(a).size);
	if (files.length === 0) throw new Error(`No .sqlite file found in ${D1_STATE_DIR}`);
	return files[0]!;
}

const apply = process.argv.includes("--apply");
const dbFile = findDbFile();
const db = new Database(dbFile);

const emailFilter = TEST_EMAIL_LIKE.map(() => "email LIKE ?").join(" OR ");
const counts = {
	pupils: (db.query(`SELECT COUNT(*) AS c FROM pupils WHERE ${TEST_PUPIL_WHERE}`).get() as { c: number }).c,
	enrollments: (
		db.query(`SELECT COUNT(*) AS c FROM pupil_enrollments WHERE pupil_id IN (SELECT id FROM pupils WHERE ${TEST_PUPIL_WHERE})`).get() as {
			c: number;
		}
	).c,
	subscriptions: (db.query(`SELECT COUNT(*) AS c FROM email_subscriptions WHERE ${emailFilter}`).get(...TEST_EMAIL_LIKE) as { c: number }).c,
	admins: (db.query("SELECT COUNT(*) AS c FROM sys_users WHERE email LIKE ?").get(TEST_ADMIN_EMAIL_LIKE) as { c: number }).c,
	invites: (db.query("SELECT COUNT(*) AS c FROM sys_user_register_links WHERE email LIKE ?").get(TEST_ADMIN_EMAIL_LIKE) as { c: number }).c,
	activity: (db.query(`SELECT COUNT(*) AS c FROM sys_activity WHERE ${TEST_ACTIVITY_WHERE}`).get() as { c: number }).c,
	interest: (db.query("SELECT COUNT(*) AS c FROM interest_declarations WHERE email LIKE ?").get(TEST_INTEREST_EMAIL_LIKE) as { c: number }).c,
};

console.log(`Database: ${dbFile}`);
console.log(`Mode    : ${apply ? "APPLY" : "DRY RUN"}`);
console.log(`  test pupils        : ${counts.pupils}`);
console.log(`  test enrollments   : ${counts.enrollments}`);
console.log(`  test subscriptions : ${counts.subscriptions}`);
console.log(`  test admins        : ${counts.admins}`);
console.log(`  test invites       : ${counts.invites}`);
console.log(`  test activity rows : ${counts.activity}`);
console.log(`  test interest rows : ${counts.interest}`);

if (!apply) {
	console.log("\nDRY RUN — nothing removed. Re-run with --apply.");
	db.close();
	process.exit(0);
}

const tx = db.transaction(() => {
	db.run(`DELETE FROM pupil_enrollments WHERE pupil_id IN (SELECT id FROM pupils WHERE ${TEST_PUPIL_WHERE})`);
	db.run(`DELETE FROM pupils WHERE ${TEST_PUPIL_WHERE}`);
	db.run(`DELETE FROM email_subscriptions WHERE ${emailFilter}`, TEST_EMAIL_LIKE);
	const testAdmins = "SELECT id FROM sys_users WHERE email LIKE ?";
	for (const table of ["sys_user_sessions", "sys_user_identities", "sys_user_password_resets"]) {
		db.run(`DELETE FROM ${table} WHERE user_id IN (${testAdmins})`, [TEST_ADMIN_EMAIL_LIKE]);
	}
	db.run("DELETE FROM sys_users WHERE email LIKE ?", [TEST_ADMIN_EMAIL_LIKE]);
	db.run("DELETE FROM sys_user_register_links WHERE email LIKE ?", [TEST_ADMIN_EMAIL_LIKE]);
	db.run(`DELETE FROM sys_activity WHERE ${TEST_ACTIVITY_WHERE}`);
	db.run("DELETE FROM interest_declarations WHERE email LIKE ?", [TEST_INTEREST_EMAIL_LIKE]);
	db.run("UPDATE total_enrollments SET amount = (SELECT COUNT(*) FROM pupil_enrollments)");
});
tx();

const after = db
	.query("SELECT (SELECT COUNT(*) FROM pupils) pupils, (SELECT COUNT(*) FROM pupil_enrollments) enrollments, (SELECT amount FROM total_enrollments) counter")
	.get() as {
	pupils: number;
	enrollments: number;
	counter: number;
};
db.close();
console.log(`\nDone. pupils=${after.pupils} enrollments=${after.enrollments} counter=${after.counter}`);
