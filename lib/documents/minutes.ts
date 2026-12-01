import { DEPARTMENT_GENITIVE } from "@lib/examSheets/text";
import {
	AS_MEMBER,
	BYZANTINE_TITLE,
	DEGREE_TITLES,
	LIST_LETTERS,
	MINUTES_HEADING,
	MINUTES_LEGAL,
	MINUTES_LEGAL_AFTER,
	MINUTES_OPENING,
	MONTHS_GENITIVE_MONOTONIC,
	PRESIDENT_ROLE,
	REPRESENTATIVE_LINE,
	TEACHER_ACCUSATIVE,
	TRADITIONAL_PREFIX,
} from "./minutesText";

/**
 * «Πρακτικά» of the exams («Βοηθήματα»): what one set of minutes says, assembled from what the secretariat typed and the
 * fixed text of the principal's files (minutesText.ts). Client-safe, pure (unit-tested in tests/unit/examMinutes.test.ts).
 *
 * - `final`: «Πρακτικό απολυτηρίων εξετάσεων», one per exam day and department (Βυζαντινή, or one traditional
 *   instrument): the committee, the ministry's representative and the candidates, picked from the ones ticked in
 *   «Δελτία Υποψηφίων» (Πτυχιακές and Διπλωματικές alike: ΤΙΤΛΟΣ ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ).
 * - `placement`: «Πρακτικό κατατακτηρίων εξετάσεων». Same model (candidates: the pupils placed by that year's
 *   κατατακτήριες); its text waits for the principal's sample, so nothing here prints it yet.
 *
 * Names are stored as typed (the signed minutes must not change with the register). The committee is listed in the
 * accusative at the top («Αλεβιζάκη Σωτήριο») and in the nominative at the signatures («Αλεβιζάκης Σωτήριος»):
 * `accusativeName` guesses the first, the secretariat may correct it (`name_acc`).
 */

export const MINUTES_KINDS = ["final", "placement"] as const;
export type MinutesKind = (typeof MINUTES_KINDS)[number];

export const NAME_ORDERS = ["first_last", "last_first"] as const;
export type NameOrder = (typeof NAME_ORDERS)[number];
export const NAME_ORDER_LABELS: Record<NameOrder, string> = { first_last: "Όνομα Επώνυμο", last_first: "Επώνυμο Όνομα" };

export type Gender = "M" | "F";
export type EntryExam = "ptyxio" | "diploma" | "";

/** A member of the committee; the first one presides. `name` is «Επώνυμο Όνομα» in the nominative; `name_acc` '' = guessed. */
export type CommitteeMember = { teacher_id: number | null; name: string; name_acc: string; role: string };
export type Representative = { name: string; gender: Gender };
/** One candidate's row. `exam` says which title (ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ) and so the heading; '' for the κατατακτήριες. */
export type MinutesEntry = {
	pupil_id: number | null;
	exam: EntryExam;
	first_name: string;
	last_name: string;
	father: string;
	title: string;
	grade: string;
};

/** One Πρακτικό as stored (without its id). */
export type MinutesDoc = {
	kind: MinutesKind;
	school_year: string;
	/** 'byz' | 'par-<instrument id>' (lib/examSheets/build.ts `departmentKey`). */
	department: string;
	/** The department in the genitive as the text names it («Βυζαντινής Μουσικής», «Παραδοσιακού Κλαρίνου»). */
	department_title: string;
	/** yyyy-mm-dd, or '' */
	exam_date: string;
	/** «18:00» */
	exam_time: string;
	/** «123456/11.06.2026» */
	decision: string;
	name_order: NameOrder;
	committee: CommitteeMember[];
	representative: Representative;
	entries: MinutesEntry[];
};

/** A pupil who can be listed: a ticked «Δελτίο Υποψηφίου» (final) or a placed enrollment (placement). */
export type MinutesCandidate = {
	pupil_id: number;
	department: string;
	exam: EntryExam;
	first_name: string;
	last_name: string;
	father: string;
	/** ΤΙΤΛΟΣ: ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ, or the class a placed pupil went into. */
	title: string;
};

/** A value nobody gave yet: printed as a blank to fill in by hand. */
export const BLANK = "……………";

/** The music type of a department (0 Βυζαντινή, 1 Παραδοσιακή): the footer and the law it follows. */
export const classIdOfDepartment = (department: string): 0 | 1 => (department === "byz" ? 0 : 1);

/** The instrument of a traditional department ('par-14' → 14), 0 for Βυζαντινή. */
export const instrumentOfDepartment = (department: string) => (department.startsWith("par-") ? Number(department.slice(4)) || 0 : 0);

/* ---- Monotonic text ---- */

const GREEK_VOWELS = "αεηιουωΑΕΗΙΟΥΩ";

/** Polytonic → monotonic: breathings and iota subscripts go, grave and circumflex become the acute, a monosyllable loses it («καὶ» → «και»). */
export function toMonotonic(text: string): string {
	const decomposed = text.normalize("NFD").replace(/[̓̔ͅ]/g, "").replace(/[̀͂]/g, "́").replace(/́+/g, "́");
	return decomposed.replace(/[\p{L}́̈]+/gu, (word) => (isMonosyllable(word) && word.normalize("NFC") !== "ή" ? word.replace(/́/g, "") : word)).normalize("NFC");
}

/** One vowel group, accented (if at all) on its last vowel: «καί», «τόν»; not «Νέι» (two syllables). */
function isMonosyllable(decomposedWord: string): boolean {
	const groups = decomposedWord.match(new RegExp(`[${GREEK_VOWELS}][\\u0301\\u0308]?(?:[${GREEK_VOWELS}][\\u0301\\u0308]?)*`, "g")) ?? [];
	if (groups.length !== 1) return false;
	const group = groups[0]!;
	const accent = group.indexOf("́");
	return accent === -1 || accent === group.length - 1;
}

/** Capitals without accents (the dialytika stays): «Παραδοσιακού Κλαρίνου» → «ΠΑΡΑΔΟΣΙΑΚΟΥ ΚΛΑΡΙΝΟΥ», «Μαΐου» → «ΜΑΪΟΥ». */
export const capitals = (text: string) => text.normalize("NFD").replace(/[̀́̓̔͂ͅ]/g, "").toUpperCase().normalize("NFC");

/* ---- Names ---- */

/**
 * A name in the accusative, best effort, word by word: «-ος» → «-ο», «-ης» → «-η», «-ας» → «-α» (with or without
 * an accent). Everything else stays: women's names («Παπαστεργιοπούλου Αλεξάνδρα»), «-ων» (the principal's files keep
 * «Σπυρίδων»), initials and titles.
 */
export function accusativeName(name: string): string {
	return name.replace(/\p{L}+/gu, (word) => (word.length > 2 && /[οηαόήάΟΗΑΌΉΆ][ςσΣ]$/u.test(word) ? word.slice(0, -1) : word));
}

/** The name the committee list prints: what the secretariat typed, else the guess. */
export const memberAccusative = (member: Pick<CommitteeMember, "name" | "name_acc">) => member.name_acc.trim() || accusativeName(member.name.trim());

/** A teacher's register name («π. Χρίστος Κυριακόπουλος») as the minutes write it: «Κυριακόπουλος Χρίστος» (no title). */
export function committeeName(fullname: string): string {
	const words = fullname.trim().split(/\s+/).filter(Boolean);
	while (words.length > 1 && words[0]!.endsWith(".")) words.shift();
	if (words.length < 2) return words.join(" ");
	const surname = words.pop()!;
	return [surname, ...words].join(" ");
}

/** A candidate's name in the table, in the department's order. */
export const entryName = (entry: Pick<MinutesEntry, "first_name" | "last_name">, order: NameOrder) =>
	(order === "last_first" ? `${entry.last_name} ${entry.first_name}` : `${entry.first_name} ${entry.last_name}`).replace(/\s+/g, " ").trim();

/** The principal's files: Βυζαντινή lists «Όνομα Επώνυμο», a traditional instrument «Επώνυμο Όνομα». */
export const defaultNameOrder = (department: string): NameOrder => (department === "byz" ? "first_last" : "last_first");

/* ---- Department, roles ---- */

/** The department as the text names it: «Βυζαντινής Μουσικής», «Παραδοσιακού Κλαρίνου» (from the sheets' genitives). */
export function departmentTitle(department: string, instrumentName = ""): string {
	if (department === "byz") return BYZANTINE_TITLE;
	const genitive = DEPARTMENT_GENITIVE[instrumentOfDepartment(department)];
	const name = genitive ? toMonotonic(genitive) : instrumentName.trim();
	if (!name) return TRADITIONAL_PREFIX;
	return /παραδοσιακ/i.test(name) ? name : `${TRADITIONAL_PREFIX} ${name}`;
}

/** A teacher member's role line: «Καθηγητή Βυζαντινής Μουσικής, ως μέλος». */
export const memberRole = (title: string, gender: Gender) => `${TEACHER_ACCUSATIVE[gender]} ${title}, ${AS_MEMBER}`;
export { AS_MEMBER, PRESIDENT_ROLE };

/* ---- Dates ---- */

/** «2025-2026» → «2026»: the year the minutes' heading names (the exams are in June). */
export const headingYear = (schoolYear: string) => schoolYear.slice(5) || schoolYear;

/** Day, month (genitive) and year of an ISO date (yyyy-mm-dd), or null. */
export function examDateParts(iso: string): { day: number; month: string; year: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) return null;
	const month = MONTHS_GENITIVE_MONOTONIC[Number(match[2]) - 1];
	const day = Number(match[3]);
	return month && day >= 1 && day <= 31 ? { day, month, year: Number(match[1]) } : null;
}

/* ---- The text, as runs (bold / italic / superscript / blank) ---- */

export type Run = { text: string; bold?: boolean; italic?: boolean; sup?: boolean; blank?: boolean };

const valueRun = (value: string, bold = true): Run => (value.trim() ? { text: value.trim(), bold } : { text: BLANK, blank: true });

/** The text of runs, for tests and summaries. */
export const plainText = (runs: Run[]) => runs.map((r) => r.text).join("");

/** «ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ – ΔΙΠΛΩΜΑΤΙΚΩΝ», or one of the two when the day has only that kind (both when nobody is listed yet). */
export function minutesTitle(entries: Pick<MinutesEntry, "exam">[]): string {
	const ptyxio = entries.some((e) => e.exam === "ptyxio");
	const diploma = entries.some((e) => e.exam === "diploma");
	const kinds = ptyxio === diploma ? [MINUTES_HEADING.ptyxio, MINUTES_HEADING.diploma] : [ptyxio ? MINUTES_HEADING.ptyxio : MINUTES_HEADING.diploma];
	return `${MINUTES_HEADING.minutes} ${kinds.join(MINUTES_HEADING.both)}`;
}

/** The framed heading: title, «ΑΠΟΛΥΤΗΡΙΩΝ ΕΞΕΤΑΣΕΩΝ», the department, then the school year and the month. */
export function minutesHeading(doc: Pick<MinutesDoc, "entries" | "department_title" | "school_year" | "exam_date">) {
	const date = examDateParts(doc.exam_date);
	return {
		lines: [minutesTitle(doc.entries), MINUTES_HEADING.exams, capitals(doc.department_title.trim())],
		schoolYear: `${MINUTES_HEADING.schoolYear} ${headingYear(doc.school_year)}`,
		month: `${MINUTES_HEADING.month} ${date ? capitals(date.month) : BLANK}`,
	};
}

/** «Στην Μεταμόρφωση σήμερα 18η Ιουνίου 2026 και ώρα 18:00 στην αίθουσα … από τους:» */
export function openingRuns(doc: Pick<MinutesDoc, "department" | "department_title" | "exam_date" | "exam_time" | "decision">): Run[] {
	const date = examDateParts(doc.exam_date);
	const dateRuns: Run[] = date
		? [
				{ text: String(date.day), bold: true },
				{ text: "η", bold: true, sup: true },
				{ text: ` ${date.month} ${date.year}`, bold: true },
			]
		: [valueRun("")];
	const committeeOf: Run[] = doc.department === "byz" ? [{ text: MINUTES_OPENING.forTheSchool }] : [valueRun(doc.department_title)];
	return [
		{ text: `${MINUTES_OPENING.today} ` },
		...dateRuns,
		{ text: ` ${MINUTES_OPENING.time} ` },
		valueRun(doc.exam_time),
		{ text: ` ${MINUTES_OPENING.venue} ` },
		...committeeOf,
		{ text: ` ${MINUTES_OPENING.appointed} ` },
		valueRun(doc.decision),
		{ text: ` ${MINUTES_OPENING.decisionOf}` },
	];
}

/** «α) Κυριακόπουλο Χρίστο: Διευθυντή της Σχολής, ως Πρόεδρο», one line per member (name in bold). */
export function committeeLines(committee: CommitteeMember[]): Run[][] {
	return committee.map((member, i) => {
		const name = memberAccusative(member);
		return [
			{ text: `${LIST_LETTERS[i] ?? String(i + 1)}) `, bold: true },
			name ? { text: `${name}:`, bold: true } : { text: BLANK, blank: true },
			{ text: ` ${member.role.trim()}` },
		];
	});
}

/** «Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη η <Επώνυμο Όνομα>, Υπάλληλος του Υπουργείου.» */
export const representativeRuns = (representative: Representative): Run[] => [
	{ text: `${REPRESENTATIVE_LINE.before[representative.gender]} ` },
	valueRun(representative.name),
	{ text: REPRESENTATIVE_LINE.after },
];

/** «Η ανωτέρω Επιτροπή … σύμφωνα με τις διατάξεις …» (the law of the department's music type). */
export function legalRuns(department: string): Run[] {
	const legal = MINUTES_LEGAL[classIdOfDepartment(department)];
	return [{ text: `${legal.before} ` }, { text: legal.law, italic: legal.italic }, { text: ` ${MINUTES_LEGAL_AFTER}` }];
}

/* ---- Candidates ---- */

const EXAM_ORDER: Record<EntryExam, number> = { ptyxio: 0, diploma: 1, "": 2 };

/** Πτυχία first, then Διπλώματα, each by surname (the principal's order). */
export const sortEntries = <T extends Pick<MinutesEntry, "exam" | "first_name" | "last_name">>(entries: T[]): T[] =>
	[...entries].sort(
		(a, b) =>
			EXAM_ORDER[a.exam] - EXAM_ORDER[b.exam] ||
			a.last_name.localeCompare(b.last_name, "el", { sensitivity: "base" }) ||
			a.first_name.localeCompare(b.first_name, "el", { sensitivity: "base" }),
	);

/** A candidate's row as first listed: the register's names, the title of the exam, no grade yet. */
export const candidateEntry = (c: MinutesCandidate): MinutesEntry => ({
	pupil_id: c.pupil_id,
	exam: c.exam,
	first_name: c.first_name.trim(),
	last_name: c.last_name.trim(),
	father: c.father.trim(),
	title: c.title,
	grade: "",
});

/** ΤΙΤΛΟΣ of a final exam's candidate. */
export const degreeTitle = (exam: "ptyxio" | "diploma") => DEGREE_TITLES[exam];

/** Same candidate in the same exam (a pupil may sit Πτυχιακές and Διπλωματικές only in different years, but the key stays exact). */
export const entryKey = (e: Pick<MinutesEntry, "pupil_id" | "exam">) => `${e.pupil_id ?? "-"}:${e.exam}`;

/**
 * A new Πρακτικό of a department: the principal presides, the decision, the time and the representative come from the
 * year's last Πρακτικό (the same day's other department, usually), and every candidate of the department who is not in
 * another Πρακτικό of the year is listed (Βυζαντινή has two exam days: the secretariat removes the other day's ones).
 */
export function newMinutes(input: {
	kind: MinutesKind;
	schoolYear: string;
	department: string;
	instrumentName?: string;
	director?: { id: number; fullname: string } | null;
	previous?: Pick<MinutesDoc, "decision" | "exam_time" | "representative"> | null;
	candidates: MinutesCandidate[];
	/** Rows already in the year's other Πρακτικά (`entryKey`). */
	taken?: Set<string>;
}): MinutesDoc {
	const president: CommitteeMember = {
		teacher_id: input.director?.id ?? null,
		name: input.director ? committeeName(input.director.fullname) : "",
		name_acc: "",
		role: PRESIDENT_ROLE,
	};
	const entries = sortEntries(
		input.candidates
			.filter((c) => c.department === input.department)
			.map(candidateEntry)
			.filter((e) => !input.taken?.has(entryKey(e))),
	);
	return {
		kind: input.kind,
		school_year: input.schoolYear,
		department: input.department,
		department_title: departmentTitle(input.department, input.instrumentName),
		exam_date: "",
		exam_time: input.previous?.exam_time ?? "",
		decision: input.previous?.decision ?? "",
		name_order: defaultNameOrder(input.department),
		committee: [president],
		representative: input.previous?.representative ? { ...input.previous.representative } : { name: "", gender: "F" },
		entries,
	};
}

/* ---- Pages ---- */

/**
 * How many of a page's rows stay on it. `rowBottoms` are the bottoms of the page's table rows and `tailBottom` the
 * bottom of what follows them on the last page (the signatures; null on another page), measured from the top of the
 * page; `limit` is where the footer begins. Null when everything fits. When only the signatures overflow, the last
 * `keepWithTail` rows go with them, so a page never holds the signatures alone (unless there are no rows at all).
 */
export function rowsThatFit(rowBottoms: number[], tailBottom: number | null, limit: number, keepWithTail = 2): number | null {
	const fitting = rowBottoms.findIndex((bottom) => bottom > limit);
	if (fitting === -1) {
		if (tailBottom === null || tailBottom <= limit) return null;
		return Math.max(0, rowBottoms.length - keepWithTail);
	}
	return fitting;
}

/** The rows of each page, from the index each page starts at (the first page starts at 0). */
export const pageRows = <T>(rows: T[], starts: number[]): T[][] => starts.map((start, i) => rows.slice(start, starts[i + 1] ?? rows.length));
