import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
	getLastThreeYearsStudentRecipients,
	getRecentStudentsRecipients,
	getRenewalRecipients,
	getReturningStudentsRecipients,
	getSeminarRecipients,
	getTeacherRecipients,
} from "../src/campaign/queries";
import type { DbConnection } from "../src/db";

/**
 * Newsletter double opt-in (the site's migration 0017): a sign-up from the newsletter page is stored with
 * `confirmed = 0` until its owner opens the emailed link, and no campaign may reach it before then.
 *
 * Every recipient query runs here on an in-memory SQLite built from the site's own migrations (the schema of the
 * D1 database the CLI reads), through the same `DbConnection` interface `wrangler d1 execute` implements. Offline:
 * nothing talks to D1, MailerSend or Bird.
 */
const MIGRATIONS = path.resolve(import.meta.dir, "../../../migrations");

let db: Database;
let conn: DbConnection;

beforeAll(() => {
	db = new Database(":memory:");
	for (const file of readdirSync(MIGRATIONS)
		.filter((name) => name.endsWith(".sql"))
		.sort())
		db.exec(readFileSync(path.join(MIGRATIONS, file), "utf8"));
	conn = {
		async execute({ sql, args = [] }) {
			return { rows: db.query(sql).all(...(args as never[])) as Record<string, unknown>[], rowsAffected: 0 };
		},
	};

	const pupil = db.prepare("INSERT INTO pupils (am, first_name, last_name, email) VALUES (?, ?, ?, ?) RETURNING id");
	const enroll = db.prepare("INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id) VALUES (?, ?, ?)");
	for (const [am, first, email] of [
		[1, "Άννα", "confirmed@example.com"],
		[2, "Βασίλης", "pending@example.com"],
	] as const) {
		const { id } = pupil.get(am, first, "Δοκιμαστική", email) as { id: number };
		enroll.run(id, "2025-2026", 0);
	}
	// What the registration form writes (unchanged by 0017): confirmed by the column default.
	db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES ('confirmed@example.com', 'tok-confirmed')");
	db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES ('legacy@example.com', 'tok-legacy')");
	db.run("INSERT INTO email_subscriptions (email, unsubscribe_token) VALUES ('teacher.confirmed@example.com', 'tok-teacher')");
	// Sign-ups from the newsletter page that nobody confirmed.
	for (const email of ["pending@example.com", "legacy.pending@example.com", "teacher.pending@example.com"])
		db.run("INSERT INTO email_subscriptions (email, unsubscribe_token, confirmed, confirm_token, confirm_requested_at) VALUES (?, ?, 0, ?, ?)", [
			email,
			`tok-${email}`,
			`hash-${email}`,
			Date.now(),
		]);
	for (const email of ["teacher.confirmed@example.com", "teacher.pending@example.com"])
		db.run("INSERT INTO teachers (fullname, email) VALUES ('Δοκιμαστικός Καθηγητής', ?)", [email]);
});

const emails = (recipients: { email: string }[]) => recipients.map((r) => r.email).sort();

describe("campaigns reach confirmed subscriptions only", () => {
	test("student campaigns skip an unconfirmed address", async () => {
		expect(emails(await getRenewalRecipients("2025-2026", "2026-2027", conn))).toEqual(["confirmed@example.com"]);
		expect(emails(await getRecentStudentsRecipients(conn))).toEqual(["confirmed@example.com"]);
		expect(emails(await getLastThreeYearsStudentRecipients(conn))).toEqual(["confirmed@example.com"]);
		expect(emails(await getSeminarRecipients(conn))).toEqual(["confirmed@example.com"]);
	});

	test("the whole mailing list skips an unconfirmed address", async () => {
		// The pupils of 2024 onwards and the teachers are left out of this list by design, confirmed or not.
		expect(emails(await getReturningStudentsRecipients(conn))).toEqual(["legacy@example.com"]);
	});

	test("teachers are staff, reached either way, but only a confirmed subscription lends its unsubscribe token", async () => {
		const teachers = await getTeacherRecipients(conn);
		expect(teachers.map((t) => [t.email, t.templateData.token])).toEqual([
			["teacher.confirmed@example.com", "tok-teacher"],
			["teacher.pending@example.com", ""],
		]);
	});
});
