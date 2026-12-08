import { EVALUATION_LABEL } from "@lib/classYears";
import { executeQuery } from "@lib/utils.server";
import type { AudienceGroup, StudentsGroup, TeachersGroup } from "./audience";

/**
 * The addresses of an audience (audience.ts), with the rules of the campaign CLI
 * (services/emailWorker/src/campaign/queries.ts):
 *
 * - students and the newsletter list: only a confirmed `email_subscriptions` row (an unsubscribed address has none),
 *   never a teacher's or an admin's address;
 * - teachers: the current ones (visible, not former), subscription or not: they are staff;
 * - nobody in `email_optouts`, no malformed address, each address once. An address in both kinds is a teacher's.
 *
 * The addresses are matched here and not in SQL: they differ in case between the tables, and a join on LOWER() reads
 * every subscription once per pupil.
 */

export type Recipient = { email: string; kind: "list" | "teacher" };

type Sql = { sql: string; args: (string | number)[] };

const marks = (values: readonly unknown[]) => values.map(() => "?").join(", ");
const keyOf = (email: string) => email.trim().toLowerCase();

/** The addresses of the pupils with a matching enrollment (subscribed or not). */
function studentsSql(group: StudentsGroup): Sql {
	const where: string[] = [];
	const args: (string | number)[] = [];
	if (group.years.length) {
		where.push(`e.registration_year IN (${marks(group.years)})`);
		args.push(...group.years);
	}
	if (group.departments.length) {
		const choices = group.departments.map((department) => {
			args.push(department.class_id);
			if (!department.class_years.length) return "e.class_id = ?";
			// «Υπό Κατάταξη» is a status (evaluation = 1, no class yet), not a class year.
			const classes = department.class_years.filter((year) => year !== EVALUATION_LABEL);
			const parts: string[] = [];
			if (classes.length) {
				parts.push(`e.class_year IN (${marks(classes)})`);
				args.push(...classes);
			}
			if (classes.length < department.class_years.length) parts.push("(e.evaluation = 1 AND e.class_year = '')");
			return `(e.class_id = ? AND (${parts.join(" OR ")}))`;
		});
		where.push(`(${choices.join(" OR ")})`);
	}
	if (group.teacher_ids.length) {
		where.push(`e.teacher_id IN (${marks(group.teacher_ids)})`);
		args.push(...group.teacher_ids);
	}
	if (group.instrument_ids.length) {
		where.push(`e.instrument_id IN (${marks(group.instrument_ids)})`);
		args.push(...group.instrument_ids);
	}
	if (group.not_enrolled_in) {
		where.push("NOT EXISTS (SELECT 1 FROM pupil_enrollments other WHERE other.pupil_id = p.id AND other.registration_year = ?)");
		args.push(group.not_enrolled_in);
	}
	return {
		sql: `SELECT DISTINCT p.email FROM pupils p JOIN pupil_enrollments e ON e.pupil_id = p.id WHERE p.email <> ''${where.map((c) => ` AND ${c}`).join("")}`,
		args,
	};
}

function teachersSql(group: TeachersGroup): Sql {
	const where: string[] = [];
	const args: number[] = [];
	if (group.class_ids.length) {
		where.push(`EXISTS (SELECT 1 FROM teacher_classes tc WHERE tc.teacher_id = t.id AND tc.class_id IN (${marks(group.class_ids)}))`);
		args.push(...group.class_ids);
	}
	if (group.teacher_ids.length) {
		where.push(`t.id IN (${marks(group.teacher_ids)})`);
		args.push(...group.teacher_ids);
	}
	return {
		sql: `SELECT TRIM(t.email) AS email FROM teachers t WHERE t.email IS NOT NULL AND t.visible = 1 AND t.former = 0${where.map((c) => ` AND ${c}`).join("")}`,
		args,
	};
}

/** One plain address: what the provider accepts, and nothing that could carry a second recipient. */
export const ADDRESS = /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+\.[^\s@<>,;:"().]{2,}$/;

const emails = (sql: string, args: (string | number)[] = []) => executeQuery<{ email: string }>(sql, args);

/** Every address of the audience, once, and how many each group holds by itself. */
export async function resolveAudience(groups: readonly AudienceGroup[]): Promise<{ recipients: Recipient[]; counts: number[] }> {
	const [optouts, subscriptions, staff, ...rows] = await Promise.all([
		emails("SELECT email FROM email_optouts"),
		emails("SELECT email FROM email_subscriptions WHERE confirmed = 1 ORDER BY unrelated, email"),
		emails("SELECT email FROM teachers WHERE email IS NOT NULL UNION SELECT email FROM sys_users"),
		...groups.map((group) => {
			if (group.type === "newsletter")
				return group.not_enrolled_since
					? emails("SELECT DISTINCT p.email FROM pupils p JOIN pupil_enrollments e ON e.pupil_id = p.id WHERE e.registration_year >= ?", [
							group.not_enrolled_since,
						])
					: Promise.resolve([]);
			const { sql, args } = group.type === "students" ? studentsSql(group) : teachersSql(group);
			return emails(sql, args);
		}),
	]);
	const blocked = new Set(optouts.map((row) => keyOf(row.email)));
	const staffKeys = new Set(staff.map((row) => keyOf(row.email)));
	/** Who may get a list email: the address exactly as subscribed (the worker looks its unsubscribe link up by it). */
	const list = new Map<string, string>();
	for (const { email } of subscriptions) {
		const key = keyOf(email);
		if (ADDRESS.test(email) && !blocked.has(key) && !staffKeys.has(key) && !list.has(key)) list.set(key, email);
	}

	const recipients = new Map<string, Recipient>();
	const counts = groups.map((group, i) => {
		const found = new Map<string, Recipient>();
		const keys = new Set(rows[i]!.map((row) => keyOf(row.email)));
		if (group.type === "teachers") {
			for (const { email } of rows[i]!) if (ADDRESS.test(email) && !blocked.has(keyOf(email))) found.set(keyOf(email), { email, kind: "teacher" });
		} else {
			// A students group keeps the subscribed pupils; the newsletter group drops the recently enrolled ones.
			const keep = group.type === "students";
			for (const [key, email] of list) if (keys.has(key) === keep) found.set(key, { email, kind: "list" });
		}
		for (const [key, recipient] of found) recipients.set(key, recipient);
		return found.size;
	});
	return { recipients: [...recipients.values()], counts };
}
