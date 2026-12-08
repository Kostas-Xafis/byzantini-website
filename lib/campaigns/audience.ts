/**
 * Who a «Μαζικά email» campaign goes to (client-safe: types, limits and the Greek description; the SQL is in
 * audience.server.ts).
 *
 * An audience is a list of groups and everyone in ANY of them gets the email once. Inside a students group the choices
 * narrow each other down on the same enrollment: «2026-2027» + «Βυζαντινή, Γ' Έτος» + «καθηγητής Χ» is the pupils who
 * had that teacher in that class that year. An empty choice means «all».
 */
import { EVALUATION_LABEL } from "@lib/classYears";

export type DepartmentChoice = {
	/** 0 Βυζαντινή, 1 Παραδοσιακή, 2 Ευρωπαϊκή. */
	class_id: number;
	/** Class years of that department, «Υπό Κατάταξη» included; empty = every class. */
	class_years: string[];
};

export type StudentsGroup = {
	type: "students";
	/** "2026-2027", …; empty = every school year. */
	years: string[];
	departments: DepartmentChoice[];
	/** Pupils of these teachers. */
	teacher_ids: number[];
	instrument_ids: number[];
	/** Leave out whoever has enrolled in this school year («όσοι δεν έχουν ανανεώσει»); "" = nobody is left out. */
	not_enrolled_in: string;
};
export type TeachersGroup = {
	type: "teachers";
	/** Departments they teach; empty = all the current teachers. */
	class_ids: number[];
	/** Only these teachers; empty = all. */
	teacher_ids: number[];
};
export type NewsletterGroup = {
	type: "newsletter";
	/** Leave out whoever has enrolled in this school year or later; "" = the whole list. */
	not_enrolled_since: string;
};
export type AudienceGroup = StudentsGroup | TeachersGroup | NewsletterGroup;

export const MAX_GROUPS = 10;

export const DEPARTMENT_LABELS = ["Βυζαντινή Μουσική", "Παραδοσιακή Μουσική", "Ευρωπαϊκή Μουσική"] as const;

export const emptyGroup = {
	students: (year: string): StudentsGroup => ({ type: "students", years: [year], departments: [], teacher_ids: [], instrument_ids: [], not_enrolled_in: "" }),
	teachers: (): TeachersGroup => ({ type: "teachers", class_ids: [], teacher_ids: [] }),
	newsletter: (): NewsletterGroup => ({ type: "newsletter", not_enrolled_since: "" }),
};

export type AudienceNames = { teachers: Map<number, string>; instruments: Map<number, string> };

const named = (ids: number[], names: Map<number, string>) => ids.map((id) => names.get(id) ?? `#${id}`).join(", ");

/** One group in words, as the list and the confirmation show it. */
export function describeGroup(group: AudienceGroup, names: AudienceNames): string {
	if (group.type === "teachers") {
		const parts = ["Καθηγητές"];
		if (group.class_ids.length) parts.push(group.class_ids.map((id) => DEPARTMENT_LABELS[id]).join(", "));
		if (group.teacher_ids.length) parts.push(named(group.teacher_ids, names.teachers));
		return parts.length === 1 ? "Όλοι οι καθηγητές" : parts.join(" · ");
	}
	if (group.type === "newsletter")
		return group.not_enrolled_since ? `Λίστα ενημερώσεων, χωρίς εγγραφή από το ${group.not_enrolled_since} και μετά` : "Όλη η λίστα ενημερώσεων";
	const parts = [group.years.length ? `Μαθητές ${[...group.years].sort().join(", ")}` : "Μαθητές όλων των ετών"];
	if (group.departments.length)
		parts.push(group.departments.map((d) => DEPARTMENT_LABELS[d.class_id] + (d.class_years.length ? ` (${d.class_years.join(", ")})` : "")).join(", "));
	if (group.instrument_ids.length) parts.push(named(group.instrument_ids, names.instruments));
	if (group.teacher_ids.length) parts.push(`του/της ${named(group.teacher_ids, names.teachers)}`);
	if (group.not_enrolled_in) parts.push(`χωρίς εγγραφή στο ${group.not_enrolled_in}`);
	return parts.join(" · ");
}

export { EVALUATION_LABEL };
