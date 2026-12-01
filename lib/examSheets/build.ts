import { classYearsForClassId } from "@lib/classYears";
import { toPolytonic } from "./polytonic";
import { BLANK, DEFAULT_GRADE, DEFAULT_INSTITUTION, DEPARTMENT_GENITIVE, GRADES, MONTHS_GENITIVE } from "./text";

/**
 * «Δελτίον Υποψηφίου» (Πτυχιακές / Διπλωματικές εξετάσεις): what one sheet says, computed from the register.
 * Client-safe, pure (unit-tested in tests/unit/examSheets.test.ts).
 *
 * A sheet belongs to one pupil in one department: Βυζαντινή (instrument 0), or one traditional instrument (a pupil
 * with two instruments in the final class sits two exams and gets two sheets). The secretariat's edits are stored as
 * overrides on top of `buildSheet`'s result (`mergeSheet`), so the fields nobody touched follow the register.
 */

export const EXAM_KINDS = ["ptyxio", "diploma"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const EXAM_KIND_LABELS: Record<ExamKind, { label: string; title: string }> = {
	ptyxio: { label: "Πτυχιακές", title: "ΠΤΥΧΙΑΚΕΣ ΕΞΕΤΑΣΕΙΣ" },
	diploma: { label: "Διπλωματικές", title: "ΔΙΠΛΩΜΑΤΙΚΕΣ ΕΞΕΤΑΣΕΙΣ" },
};

/** The class a candidate attends in the exam year, per kind and music type (class_id 0 Βυζαντινή, 1 Παραδοσιακή). */
export const FINAL_CLASS: Record<ExamKind, Record<0 | 1, string>> = {
	ptyxio: { 0: "Ε' Έτος", 1: "Β' Ανωτέρα" },
	diploma: { 0: "Β' Έτος Διπλώματος", 1: "Β' Διπλώματος" },
};

export const isDiplomaClass = (classYear: string) => classYear.includes("Διπλώματος");

export type SheetRow = { year: string; level: string };
export type SheetGrade = { subject: string; grade: string };

export type Sheet = {
	/** Sits the exam: only these are printed. Nobody by default: the secretariat ticks the candidates. */
	included: boolean;
	name: string;
	father: string;
	/** dd-mm-yyyy */
	birth_date: string;
	gender: "M" | "F";
	/** «Τμῆμα …» in the genitive ('' for Βυζαντινή: its sheets have no department line). */
	department: string;
	institution: string;
	rows: SheetRow[];
	am: string;
	narrative: string;
	grades_title: string;
	grades: SheetGrade[];
	/** The teacher who signs (the one of the exam year); null = nobody (a blank signature line). */
	teacher_id: number | null;
};

export type SheetOverrides = Partial<Sheet>;

/** Per department batch: the protocol number and date the principal gives all its sheets, and the exam month. */
export type SheetBatch = { protocol: string; date: string; exam_month: string };

export type BuildPupil = {
	first_name: string;
	last_name: string;
	fathers_name: string;
	birth_date: number;
	am: number | null;
	orphan_code: string;
	transfer_year: string;
	transfer_from: string;
};

export type BuildEnrollment = {
	registration_year: string;
	class_id: number;
	class_year: string;
	instrument_id: number;
	teacher_id: number;
	evaluation: number | boolean;
};

export type BuildInput = {
	kind: ExamKind;
	schoolYear: string;
	classId: 0 | 1;
	instrumentId: number;
	instrumentName: string;
	pupil: BuildPupil;
	enrollments: BuildEnrollment[];
	/** Ministry decision of each school year's κατατακτήριες («430968/06.10.2025»), by school year. */
	decisions: Record<string, string>;
};

export type BuiltSheet = { sheet: Sheet; warnings: string[] };

/** The sheet's key in lists, URLs and the `exam_sheets` table. */
export const sheetKey = (pupilId: number, instrumentId: number) => `${pupilId}:${instrumentId}`;

/** Department of a sheet, for its batch (protocol number, date): «byz» or «par-<instrument>». */
export const departmentKey = (classId: number, instrumentId: number) => (classId === 0 ? "byz" : `par-${instrumentId}`);

/** "Α' Ανωτέρα" → "Α΄ Ἀνωτέρα"; Βυζαντινή years are just the letter ("Γ' Έτος" → "Γ΄", diplomas in capitals). */
export function levelLabel(classId: number, classYear: string): string {
	const letter = classYear.slice(0, 1);
	if (classId === 0) return isDiplomaClass(classYear) ? `${letter}΄ ΔΙΠΛΩΜΑΤΟΣ` : `${letter}΄`;
	return toPolytonic(classYear.replace("'", "΄"));
}

/** Short form for the narrative: "Γ' Έτος" → "Γ΄" (Βυζαντινή), "Γ' Μέση" → "Γ΄ Μέση". */
const narrativeLevel = (classId: number, classYear: string) => (classId === 0 ? `${classYear.slice(0, 1)}΄` : levelLabel(classId, classYear));

const FEMALE_ENDINGS = /(α|η|ω|ού|ώ|ή|ά|ί|ιν)$/;
const MALE_EXCEPTIONS = /^(νικήτα|λουκά|θωμά|ζαχαρία|ηλία)$/;

/** Gender guessed from the first name (the register has none); the sheet lets the secretariat change it. */
export function guessGender(firstName: string): "M" | "F" {
	const first = (firstName.trim().split(/[\s-]+/)[0] ?? "").toLowerCase().normalize("NFC");
	if (!first || MALE_EXCEPTIONS.test(first)) return "M";
	return FEMALE_ENDINGS.test(first) && !/(ας|ης|ος|ων|ους|ής|άς)$/.test(first) ? "F" : "M";
}

/** Birth date as the sheets print it (dd-mm-yyyy, in Greek time); '' when unknown. */
export function birthDateText(ms: number): string {
	if (!ms) return "";
	const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(
		new Date(ms),
	);
	const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return `${part("day")}-${part("month")}-${part("year")}`;
}

/** «τῇ 31ῃ Μαρτίου 2026» parts of an ISO date (yyyy-mm-dd), or null. */
export function issueDateParts(iso: string): { day: number; month: string; year: number } | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) return null;
	const month = MONTHS_GENITIVE[Number(match[2]) - 1];
	return month ? { day: Number(match[3]), month, year: Number(match[1]) } : null;
}

export const defaultExamMonth = (schoolYear: string) => `ΙΟΥΝΙΟΥ ${schoolYear.slice(5) || schoolYear}`;

/** The department's name in the genitive, for «Τμῆμα …» and the narrative. */
export const departmentGenitive = (instrumentId: number, instrumentName: string) => DEPARTMENT_GENITIVE[instrumentId] ?? toPolytonic(instrumentName);

/**
 * Every placed year of one department (Βυζαντινή: class 0; a traditional department: its instrument), in order, one
 * row per school year and class (repeated classes too; an enrollment still awaiting placement has no class and is left
 * out). Shared with the «Βοηθήματα» (lib/documents/certificates.ts).
 */
export function departmentEnrollments(classId: number, instrumentId: number, enrollments: BuildEnrollment[]): BuildEnrollment[] {
	const order = classYearsForClassId(classId);
	const seen = new Set<string>();
	return enrollments
		.filter((e) => e.class_id === classId && (classId === 0 || e.instrument_id === instrumentId) && e.class_year !== "")
		.sort((a, b) => a.registration_year.localeCompare(b.registration_year) || order.indexOf(a.class_year) - order.indexOf(b.class_year))
		.filter((e) => {
			const key = `${e.registration_year}|${e.class_year}`;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
}

/** The rows of the year table: every year of this department up to the exam year, in order (repeated classes too). */
export function sheetEnrollments(input: Pick<BuildInput, "kind" | "schoolYear" | "classId" | "instrumentId" | "enrollments">): BuildEnrollment[] {
	return departmentEnrollments(input.classId, input.instrumentId, input.enrollments).filter(
		(e) => e.registration_year <= input.schoolYear && isDiplomaClass(e.class_year) === (input.kind === "diploma"),
	);
}

/** The class a department begins with (Βυζαντινή, Παραδοσιακή): a first class above it means a placement. */
export const STARTING_CLASS: Record<0 | 1, string> = { 0: "Α' Έτος", 1: "Α' Προκαταρκτική" };

/** How a pupil came into a department: from its first class, placed by the κατατακτήριες, or transferred from another school. */
export type Entry = "start" | "placement" | "transfer";

/** How the department's first enrollment (`first`) came about. */
export function entryOf(pupil: Pick<BuildPupil, "transfer_year">, classId: 0 | 1, first: BuildEnrollment): Entry {
	const { transfer_year } = pupil;
	// The transfer is the pupil's, not the department's: only the department that began in that year came by it.
	if (transfer_year && transfer_year === first.registration_year) return "transfer";
	const order = classYearsForClassId(classId);
	if (first.evaluation || order.indexOf(first.class_year) > order.indexOf(STARTING_CLASS[classId])) return "placement";
	return "start";
}

function narrativeOf(input: BuildInput, rows: BuildEnrollment[], gender: "M" | "F", department: string, warnings: string[]): string {
	const { classId, kind, schoolYear } = input;
	const first = rows[0];
	const final = FINAL_CLASS[kind][classId];
	const finalLevel = narrativeLevel(classId, final);
	const finished = gender === "F" ? "περατώσασα" : "περατώσας";
	const Finished = gender === "F" ? "Περατώσασα" : "Περατώσας";
	const ofDepartment = `τοῦ ${department}`;
	const thisYear = `στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος ${schoolYear}.`;

	if (!first) {
		warnings.push("Δεν βρέθηκαν εγγραφές του τμήματος: συμπληρώστε το κείμενο");
		return "";
	}

	if (kind === "diploma") {
		const firstLevel = narrativeLevel(classId, first.class_year);
		const alsoFinal = first.class_year !== final;
		if (classId === 0) {
			return alsoFinal
				? `Ἐνεγράφη στὸ ${firstLevel} ἔτος Διπλώματος γιὰ τὸ ἀκαδημαϊκὸ ἔτος ${first.registration_year} ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς καὶ ἐν συνεχείᾳ φοίτησε καὶ στὸ ${finalLevel} ἔτος Διπλώματος ${thisYear}`
				: `Ἐνεγράφη στὸ ${finalLevel} ἔτος Διπλώματος ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς καὶ φοίτησε ${thisYear}`;
		}
		return alsoFinal
			? `Ἐνεγράφη στὴν ${firstLevel} τάξη ${ofDepartment} γιὰ τὸ ἀκαδημαϊκὸ ἔτος ${first.registration_year} ὡς κάτοχος Πτυχίου καὶ ἐν συνεχείᾳ φοίτησε καὶ στὴν ${finalLevel} τάξη ${ofDepartment} ${thisYear}`
			: `Ἐνεγράφη στὴν ${finalLevel} τάξη ${ofDepartment} ὡς κάτοχος Πτυχίου καὶ φοίτησε ${thisYear}`;
	}

	const entry = entryOf(input.pupil, input.classId, first);
	const firstLevel = narrativeLevel(classId, first.class_year);
	const onlyFinal = first.class_year === final;

	let opening: string;
	if (entry === "transfer") {
		const from = input.pupil.transfer_from.trim();
		if (!from) warnings.push("Λείπει η σχολή από την οποία μετεγγράφηκε");
		else warnings.push("Ελέγξτε τη διατύπωση της μετεγγραφής");
		opening = `Μετεγγράφη ἐκ ${from ? `«${from}»` : BLANK}.`;
	} else if (entry === "placement") {
		const decision = input.decisions[first.registration_year];
		if (!decision) warnings.push(`Λείπει η υπουργική απόφαση των κατατακτηρίων του ${first.registration_year}`);
		const where = classId === 0 ? `στὸ ${firstLevel} ἔτος` : `στὴν ${firstLevel} τάξη ${ofDepartment}`;
		opening = `Κατετάγη ${where} κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν στὴν Σχολὴ μας, σύμφωνα μὲ τὴν ὑπ’ ἀριθμ. ${decision || BLANK} ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ.`;
	} else {
		opening =
			classId === 0
				? `Ἐνεγράφη στὸ ${firstLevel} ἔτος Βυζαντινῆς Μουσικῆς τὸ ἀκαδημαϊκὸ ἔτος ${first.registration_year}.`
				: `Ἐνεγράφη στὴν ${firstLevel} τάξη ${ofDepartment} τὸ ἀκαδημαϊκὸ ἔτος ${first.registration_year}.`;
	}

	if (classId === 0) {
		if (entry === "start") return `${opening} ${Finished} ἅπαντα τὰ ἔτη τῆς Βυζαντινῆς Μουσικῆς, φοίτησε στὸ ${finalLevel} ἔτος ${thisYear}`;
		if (onlyFinal) return `${opening} Ἐν συνεχείᾳ φοίτησε στὸ ${finalLevel} ἔτος τῆς Βυζαντινῆς Μουσικῆς ${thisYear}`;
		return `${opening} Ἐν συνεχείᾳ ${finished} ἅπαντα τὰ ἔτη τῆς Βυζαντινῆς Μουσικῆς, φοίτησε στὸ ${finalLevel} ἔτος ${thisYear}`;
	}
	const order = classYearsForClassId(1);
	const belowUpper = order.indexOf(first.class_year) < order.indexOf("Α' Ανωτέρα");
	if (entry === "start") return `${opening} ${Finished} ἅπαντα τὰ ἔτη καὶ τὰ μαθήματα, φοίτησε καὶ στὴν ${finalLevel} τάξη ${ofDepartment} ${thisYear}`;
	if (onlyFinal) return `${opening} Ἐν συνεχείᾳ φοίτησε στὴν ${finalLevel} τάξη ${ofDepartment} ${thisYear}`;
	const what = belowUpper ? "ἅπαντα τὰ ἔτη καὶ τὰ μαθήματα" : "ἅπαντα τὰ μαθήματα";
	return `${opening} Ἐν συνεχείᾳ ${finished} ${what}, φοίτησε καὶ στὴν ${finalLevel} τάξη ${ofDepartment} ${thisYear}`;
}

const isAllCaps = (text: string) => {
	const letters = text.replace(/[^\p{L}]/gu, "");
	return letters.length > 1 && letters === letters.toUpperCase();
};

/** The sheet as the register has it, plus what the secretariat should check before printing. */
export function buildSheet(input: BuildInput): BuiltSheet {
	const warnings: string[] = [];
	const { pupil, classId } = input;
	const rows = sheetEnrollments(input);
	const gender = guessGender(pupil.first_name);
	const department = classId === 0 ? "" : departmentGenitive(input.instrumentId, input.instrumentName);

	const examRow = [...rows].reverse().find((r) => r.registration_year === input.schoolYear) ?? rows[rows.length - 1];
	const teacherId = examRow && examRow.teacher_id > 0 ? examRow.teacher_id : null;
	if (!teacherId) warnings.push("Δεν βρέθηκε ο καθηγητής του έτους των εξετάσεων");

	const am = pupil.am != null ? String(pupil.am) : "";
	if (!am) warnings.push("Ο μαθητής δεν έχει Αριθμό Μητρώου");
	const birth = birthDateText(pupil.birth_date);
	if (!birth) warnings.push("Λείπει η ημερομηνία γέννησης");
	else if (birth.startsWith("01-01-")) warnings.push("Η ημερομηνία γέννησης είναι μόνο το έτος (1 Ιανουαρίου): ελέγξτε τη");
	if (!pupil.fathers_name.trim()) warnings.push("Λείπει το όνομα πατρός");
	// Capitals carry no accents: the polytonic name has to be typed in.
	if (isAllCaps(`${pupil.first_name}${pupil.last_name}`) || isAllCaps(pupil.fathers_name))
		warnings.push("Το όνομα είναι γραμμένο με κεφαλαία: γράψτε το σε πεζά με τόνους");

	const sheet: Sheet = {
		included: false,
		name: toPolytonic(`${pupil.first_name} ${pupil.last_name}`.replace(/\s+/g, " ").trim()),
		father: toPolytonic(pupil.fathers_name.trim()),
		birth_date: birth,
		gender,
		department,
		institution: DEFAULT_INSTITUTION,
		rows: rows.map((r) => ({ year: r.registration_year, level: levelLabel(classId, r.class_year) })),
		am,
		narrative: narrativeOf(input, rows, gender, department, warnings),
		grades_title: GRADES[classId].title,
		grades: GRADES[classId].subjects.map((subject) => ({ subject, grade: DEFAULT_GRADE })),
		teacher_id: teacherId,
	};
	return { sheet, warnings };
}

/** The sheet as printed: the register's version with the secretariat's edits on top. */
export const mergeSheet = (defaults: Sheet, overrides: SheetOverrides | null | undefined): Sheet => ({ ...defaults, ...(overrides ?? {}) });

/** The fields of `edited` that differ from `defaults` (what gets stored). */
export function diffSheet(defaults: Sheet, edited: Sheet): SheetOverrides {
	const overrides: SheetOverrides = {};
	for (const key of Object.keys(edited) as (keyof Sheet)[]) {
		if (JSON.stringify(edited[key]) !== JSON.stringify(defaults[key])) (overrides as Record<string, unknown>)[key] = edited[key];
	}
	return overrides;
}
