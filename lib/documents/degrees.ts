import {
	departmentGenitive,
	entryOf,
	FINAL_CLASS,
	isDiplomaClass,
	levelLabel,
	sheetEnrollments,
	type BuildEnrollment,
	type BuildPupil,
	type ExamKind,
	type Sheet,
} from "@lib/examSheets/build";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { BLANK, GRADES } from "@lib/examSheets/text";
import { departmentPhrase, editsOf, fatherGenitive, ministryOf, SCHOOL_IN_TEXT, withEdits, withGenitiveArticle, type Built } from "./certificates";
import {
	BORN_YEAR,
	BYZANTINE_GRADES_INTRO,
	BYZANTINE_PARTS,
	COMMITTEE,
	DEGREE_CERTIFICATE_TITLE,
	EXAMS_WORD,
	GENDERED,
	RENAMED_FROM,
	REPRESENTATIVE_MINISTRY,
	SCHOOL_NAMES,
	TITLE_CAPITALS,
	TITLE_GRADE_SUBJECTS,
	TITLE_ONE_LINE,
	TITLE_SUBJECTS,
	TITLE_WORD,
	TITLE_WORD_TEXT,
} from "./degreesText";
import { capitals, committeeName, toMonotonic, type CommitteeMember, type Representative } from "./minutes";

/**
 * «Πτυχία και Διπλώματα»: the titles the school grants after the June exams, and the «Βεβαίωση πτυχίου» the
 * secretariat gives while a title waits for the ministry's stamp. Client-safe, pure (tests/unit/degrees.test.ts).
 *
 * A title is linked to the two documents before it:
 * - the «Πρακτικό απολυτηρίων» (exam_minutes, kind 'final') decides who gets a title and which (ΤΙΤΛΟΣ ΠΤΥΧΙΟ /
 *   ΔΙΠΛΩΜΑ), the grade (ΒΑΘΜΟΣ), the committee that signs, the ministry's representative, the decision and the day;
 * - the pupil's «Δελτίο Υποψηφίου» (the computed sheet with the secretariat's edits, `mergeSheet`) gives the person
 *   (name, father, birth date, gender), the subject grades and the special teacher («Ὁ Εἰδικὸς Καθηγητής»);
 * - the register (the department's enrollments) gives the narrative: enrolled in the first class, placed by the
 *   κατατακτήριες (with that year's ministry decision) or transferred, then the years up to the exam.
 *
 * `buildDegree` computes the title from those every time; what the secretariat changes on a title is stored as
 * overrides (`degrees.overrides`, only the fields that differ), so a later change in the δελτίο or the πρακτικό still
 * reaches every field nobody touched. The «Ἀρ. τίτλου» is one running number across all the school's titles, stored
 * on its own (`degrees.number`). The birth place is not in the register: it is typed on the title, and a pupil's later
 * title takes it from the earlier one.
 */

export type Gender = "M" | "F";

/** Who signs a title: the name as printed («Δοκιμάκης Σωτήριος») and the teacher, for a printed signature. */
export type CommitteeSigner = { name: string; teacher_id: number | null };
export type DegreeGrade = { subject: string; grade: string };

export type Degree = {
	/** «ΠΤΥΧΙΟΝ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ»; a line break where the title breaks. */
	title: string;
	gender: Gender;
	name: string;
	/** In the genitive («Νικολάου»); '' = no «τοῦ …». */
	father: string;
	/** As printed after «ἐγεννήθη εἰς» («Ἀθήνας», «Ἀμαρούσιον Ἀττικῆς»). Not in the register. */
	birth_place: string;
	/** «τὸ ἔτος 2004» (or a whole date: «τὴν 13-05-1983»). */
	birth_when: string;
	/** The paragraph under the name; `**…**` prints bold. */
	narrative: string;
	/** «ΑΡΙΣΤΑ» (ΜΕ ΤΟΝ ΒΑΘΜΟ …). */
	grade: string;
	/** Βυζαντινή: «Πρακτικό» / «Θεωρητικό»; none for Παραδοσιακή. */
	parts: DegreeGrade[];
	/** Βυζαντινή: «Στὰ γενικὰ ὑποχρεωτικὰ μαθήματα …»; '' for Παραδοσιακή. */
	grades_intro: string;
	grades: DegreeGrade[];
	president: CommitteeSigner;
	teacher: CommitteeSigner;
	teacher_label: string;
	members: CommitteeSigner[];
};

export type DegreeOverrides = Partial<Degree>;

/** What a title takes from its «Πρακτικό απολυτηρίων». */
export type DegreeMinutes = { decision: string; exam_date: string; committee: CommitteeMember[]; representative: Representative };

export type DegreeInput = {
	kind: ExamKind;
	/** The school year of the exams. */
	schoolYear: string;
	classId: 0 | 1;
	instrumentId: number;
	instrumentName: string;
	pupil: BuildPupil;
	enrollments: BuildEnrollment[];
	/** Ministry decision of each school year's κατατακτήριες, by school year. */
	decisions: Record<string, string>;
	/** The pupil's «Δελτίο Υποψηφίου» as printed (computed + the secretariat's edits). */
	sheet: Sheet;
	minutes: DegreeMinutes;
	/** The candidate's ΒΑΘΜΟΣ in the Πρακτικό ('' while not given). */
	grade: string;
	teachers: { id: number; fullname: string; gender: Gender }[];
	/** The birth place for «ἐγεννήθη εἰς»: typed on the pupil's other titles, else the Μαθητολόγιο's (accusative). */
	birthPlace?: string;
};

/** A title's key in lists, URLs and the `degrees` table. */
export const degreeKey = (kind: ExamKind, pupilId: number, instrumentId: number) => `${kind}:${pupilId}:${instrumentId}`;

export const DEGREE_KIND_LABELS: Record<ExamKind, string> = { ptyxio: "Πτυχίο", diploma: "Δίπλωμα" };

/*
 * ---- Small text helpers ----
 */

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** «Ἄριστα 10» → «Ἄριστα»: the grade's words without the number. */
export const gradeWord = (grade: string) =>
	grade
		.replace(/\d+([.,]\d+)?/g, "")
		.replace(/\s+/g, " ")
		.trim();

/** «Ἄριστα 10» → «ΑΡΙΣΤΑ» (the overall grade, Βυζαντινή's subjects). */
export const gradeCaps = (grade: string) => capitals(gradeWord(grade));

/** The grade words of the traditional titles' subjects, as they write them («ΑΡΙΣΤΑ» → «Ἄριστα»). */
const GRADE_WORDS: Record<string, string> = { ΑΡΙΣΤΑ: "Ἄριστα", "ΛΙΑΝ ΚΑΛΩΣ": "Λίαν καλῶς", ΚΑΛΩΣ: "Καλῶς", "ΣΧΕΔΟΝ ΚΑΛΩΣ": "Σχεδὸν καλῶς" };

/** A subject's grade as the title prints it: Βυζαντινή in capitals («ΑΡΙΣΤΑ»), Παραδοσιακή in small letters («Ἄριστα»). */
export const subjectGrade = (classId: number, grade: string) =>
	classId === 0 ? gradeCaps(grade) : (GRADE_WORDS[gradeCaps(grade)] ?? toPolytonic(gradeWord(grade)));

/** What the title is of: «Βυζαντινῆς Μουσικῆς», «Λαϊκῆς Κιθάρας», «Παραδοσιακοῦ Κλαρίνου». */
export const titleSubject = (classId: number, instrumentId: number, instrumentName: string) =>
	TITLE_SUBJECTS[classId === 0 ? 0 : instrumentId] ?? departmentGenitive(instrumentId, instrumentName);

/** «ΠΤΥΧΙΟΝ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ»; a long one breaks after its first word («ΠΤΥΧΙΟΝ⏎ΕΛΛΗΝΙΚΟΥ ΠΑΡΑΔΟΣΙΑΚΟΥ ΤΡΑΓΟΥΔΙΟΥ»). */
export function degreeTitle(kind: ExamKind, classId: number, instrumentId: number, instrumentName: string): string {
	const subject = (classId !== 0 && TITLE_CAPITALS[instrumentId]) || capitals(titleSubject(classId, instrumentId, instrumentName));
	const title = `${TITLE_WORD[kind]} ${subject}`;
	return title.length > TITLE_ONE_LINE ? `${TITLE_WORD[kind]}\n${subject}` : title;
}

/** Genitives the titles write in the old form, unlike the certificates' rule («τοῦ Ἰωάννου», as on the principal's titles). */
const GENITIVE_EXCEPTIONS: Record<string, string> = { ιωαννης: "Ἰωάννου" };

/**
 * A man's name in the genitive, polytonic («Νικολάου», «Παντελῆ», «Ἰωάννου»). The δελτίο keeps names in polytonic, so
 * the name goes back to monotonic first (the certificates' rule reads monotonic accents).
 */
export function maleGenitive(name: string): string {
	return name
		.trim()
		.split(/(\s+)/)
		.map((word) => (word.trim() ? (GENITIVE_EXCEPTIONS[plain(word)] ?? fatherGenitive(toMonotonic(word))) : word))
		.join("");
}

/** A female name's word in the genitive: the given name takes «-ς» (Ἀγγελικῆς, Μαρίας), the surname stays (Δοκιμαλῆ). */
function femaleGenitive(word: string, given: boolean): string {
	const lower = plain(word);
	if (given && /[αη]$/.test(lower)) return toPolytonic(`${word}ς`);
	// A surname from a man's in -ῆς / -ᾶς keeps its circumflex («Δοκιμαλή» → «Δοκιμαλῆ»).
	const poly = toPolytonic(word);
	return /[ήά]$/.test(word.normalize("NFC")) ? poly.normalize("NFD").replace(/́$/, "͂").normalize("NFC") : poly;
}

/**
 * The ministry's representative in the genitive, given name first («Δοκιμαλή Αγγελική» → «Ἀγγελικῆς Δοκιμαλῆ»): the minutes
 * write «Επώνυμο Όνομα». A best effort for common names; the narrative stays editable.
 */
export function representativeGenitive(representative: Representative): string {
	const words = representative.name.trim().split(/\s+/).filter(Boolean);
	if (words.length === 0) return "";
	const ordered = words.length > 1 ? [words[words.length - 1]!, ...words.slice(0, -1)] : words;
	return ordered.map((word, i) => (representative.gender === "F" ? femaleGenitive(word, i === 0) : maleGenitive(word))).join(" ");
}

/** «τῆς ἐκπροσώπου τοῦ **ΥΠΠΟ** κας Ἀγγελικῆς Δοκιμαλῆ» (Παραδοσιακή names the ministry in full). */
export function representativePhrase(representative: Representative, classId: 0 | 1): string {
	const gender = representative.gender;
	const name = representativeGenitive(representative) || BLANK;
	return `${GENDERED.representative[gender]} τοῦ **${REPRESENTATIVE_MINISTRY[classId]}** ${GENDERED.mister[gender]} ${name}`;
}

/** The words of a text that follow the pupil's gender, switched to `gender` (φοιτήσας / φοιτήσασα, ἄξιος / ἀξία, τοῦ / τῆς ἀπονεμηθῇ). */
export function regenderDegree(text: string, gender: Gender): string {
	if (gender === "F")
		return text
			.replace(/([Φφ]οιτήσ|[Ππ]ερατώσ)ας(?!α)/g, "$1ασα")
			.replace(/ἄξιος/g, "ἀξία")
			.replace(/νὰ τοῦ ἀπονεμηθῇ/g, "νὰ τῆς ἀπονεμηθῇ");
	return text
		.replace(/([Φφ]οιτήσ|[Ππ]ερατώσ)ασα/g, "$1ας")
		.replace(/ἀξία/g, "ἄξιος")
		.replace(/νὰ τῆς ἀπονεμηθῇ/g, "νὰ τοῦ ἀπονεμηθῇ");
}

/*
 * ---- The narrative ----
 */

/** «Γ΄» of «Γ' Έτος» (Βυζαντινή) / «Α΄ Ἀνωτέρα τάξη» (Παραδοσιακή); the diploma classes as «Α΄ τάξη Διπλώματος». */
const letterOf = (classYear: string) => `${classYear.slice(0, 1)}΄`;
const traditionalClass = (classYear: string) => (isDiplomaClass(classYear) ? `${letterOf(classYear)} τάξη Διπλώματος` : `${levelLabel(1, classYear)} τάξη`);

function narrativeOf(input: DegreeInput, gender: Gender, warnings: string[]): string {
	const { kind, classId, schoolYear: year, pupil } = input;
	const g = <K extends keyof typeof GENDERED>(key: K) => GENDERED[key][gender];
	const rows = sheetEnrollments(input);
	const first = rows[0];
	const final = FINAL_CLASS[kind][classId];

	const exams =
		`ὑπεβλήθη εἰς τὰς κεκανονισμένας ${EXAMS_WORD[kind]} ἐξετάσεις τῆς θερινῆς περιόδου τοῦ Σχολικοῦ Ἔτους ${year}, ` +
		`ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. ${input.minutes.decision.trim() || BLANK} ὁρισθείσης ἐπιτροπῆς καὶ ${representativePhrase(input.minutes.representative, classId)}, ` +
		`κρίθηκε **${g("worthy")}** νὰ ${g("toWhom")} ἀπονεμηθῇ`;
	// Παραδοσιακή: «Περατώσας δὲ τὰ μαθήματα …», Βυζαντινή without «δὲ».
	const finished = `${g("Finished")}${classId === 1 ? " δὲ" : ""} τὰ μαθήματα, τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ${exams}`;

	if (!first) {
		warnings.push(`Δεν βρέθηκαν εγγραφές ${kind === "diploma" ? "Διπλώματος " : ""}του τμήματος: συμπληρώστε το κείμενο`);
		return `Τὸ Σχολικὸν Ἔτος ${BLANK} ἐνεγράφη ${BLANK}. ${finished}`;
	}

	const y0 = first.registration_year;
	const school = y0 >= RENAMED_FROM ? SCHOOL_NAMES.new : SCHOOL_NAMES.old;
	const onlyFinal = first.class_year === final && y0 === year;
	const decision = () => {
		const value = input.decisions[y0]?.trim();
		if (!value) warnings.push(`Λείπει η υπουργική απόφαση των κατατακτηρίων του ${y0}`);
		return value || BLANK;
	};
	const from = () => {
		const value = pupil.transfer_from.trim();
		warnings.push(value ? "Ελέγξτε τη διατύπωση της μετεγγραφής" : "Λείπει η σχολή από την οποία μετεγγράφηκε");
		return value ? `«${toPolytonic(value)}»` : BLANK;
	};
	const transferred = !!pupil.transfer_year && pupil.transfer_year === y0;
	const placed = (agree: string) =>
		`κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν εἰς τὴν «${school.acc}», συμφώνως ${agree} τὴν ὑπ’ ἀριθμ. ${decision()} ἀπόφασιν τοῦ Ὑπουργείου ${ministryOf(y0)}.`;

	if (classId === 0) {
		const level = letterOf(first.class_year);
		if (kind === "diploma") {
			let opening: string;
			if (transferred) opening = `Τὸ Σχολικὸν Ἔτος ${y0} μετενεγράφη ἐκ ${from()} εἰς τὸ ${level} ἔτος Διπλώματος τῆς «${school.gen}».`;
			else if (first.evaluation) opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς τὸ ${level} ἔτος Διπλώματος ${placed("μὲ")}`;
			else {
				const holder = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς τὸ ${level} ἔτος Διπλώματος εἰς τὴν «${school.acc}», ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς`;
				return onlyFinal
					? `${holder}. ${finished}`
					: `${holder} καὶ ἐν συνεχείᾳ φοίτησε εἰς τὸ Β΄ ἔτος Διπλώματος διὰ τὸ Σχολικὸν Ἔτος ${year}. ${finished}`;
			}
			return onlyFinal ? `${opening} ${finished}` : `${opening} Ἐν συνεχείᾳ φοίτησε εἰς τὸ Β΄ ἔτος Διπλώματος διὰ τὸ Σχολικὸν Ἔτος ${year}. ${finished}`;
		}

		const entry = transferred ? "transfer" : entryOf(pupil, 0, first);
		let opening: string;
		if (entry === "transfer") opening = `Τὸ Σχολικὸν Ἔτος ${y0} μετενεγράφη ἐκ ${from()} εἰς τὸ ${level} ἔτος Βυζαντινῆς Μουσικῆς τῆς «${school.gen}».`;
		else if (entry === "placement") opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς τὸ ${level} ἔτος ${placed("μὲ")}`;
		else opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς ${level} ἔτος τῆς Βυζαντινῆς Μουσικῆς εἰς τὴν «${school.acc}».`;
		if (onlyFinal) return `${opening} ${finished}`;
		const years = first.class_year === final ? "εἰς τὸ Ε΄" : "εἰς ἅπαντα τὰ ἔτη καὶ εἰς τὸ Ε΄";
		return `${opening} Ἐν συνεχείᾳ, ${g("attended")} ${years} διὰ τὸ Σχολικὸν Ἔτος ${year} καὶ ${g("finished")} τὰ μαθήματα, τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ${exams}`;
	}

	const genitive = departmentGenitive(input.instrumentId, input.instrumentName);
	const of = withGenitiveArticle(genitive);
	const level = traditionalClass(first.class_year);

	if (kind === "diploma") {
		let opening: string;
		if (transferred) opening = `Τὸ Σχολικὸν Ἔτος ${y0} μετενεγράφη ἐκ ${from()} στὴν ${level} ${of} τῆς «${school.gen}».`;
		else if (first.evaluation) opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη στὴν ${level} ${of} ${placed("πρὸς")}`;
		else opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη στὴν ${level} ${of}, τῆς «${school.gen}», ὡς κάτοχος Πτυχίου ${genitive}.`;
		return onlyFinal
			? `${opening} ${finished}`
			: `${opening} Ἐν συνεχείᾳ φοίτησε καὶ στὴν Β΄ τάξη Διπλώματος ${of} γιὰ τὸ σχολικὸν ἔτος ${year}. ${finished}`;
	}

	const entry = transferred ? "transfer" : entryOf(pupil, 1, first);
	let opening: string;
	if (entry === "transfer") opening = `Τὸ Σχολικὸν Ἔτος ${y0} μετενεγράφη ἐκ ${from()} εἰς τὴν ${level} ${of} τῆς «${school.gen}».`;
	else if (entry === "placement") opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς τὴν ${level} ${of} ${placed("πρὸς")}`;
	else opening = `Τὸ Σχολικὸν Ἔτος ${y0} ἐνεγράφη εἰς τὴν ${level} ${of} εἰς τὴν «${school.acc}».`;
	if (onlyFinal) return `${opening} ${finished}`;
	// The year before the last: «ἐφοίτησε καὶ στὴν Β΄ Ἀνωτέρα»; from a lower class: «εἰς ἅπαντα τὰ ἔτη καὶ στὴν Β΄ Ἀνωτέρα».
	const lastYears = first.class_year === "Α' Ανωτέρα" || first.class_year === final ? "καὶ" : "εἰς ἅπαντα τὰ ἔτη καὶ";
	return `${opening} Ἐν συνεχείᾳ ἐφοίτησε ${lastYears} στὴν ${traditionalClass(final)} ${of} γιὰ τὸ σχολικὸν ἔτος ${year}. ${finished}`;
}

/*
 * ---- Grades and committee ----
 */

function gradesOf(classId: 0 | 1, sheet: Sheet, overall: string): Pick<Degree, "parts" | "grades_intro" | "grades"> {
	const named = TITLE_GRADE_SUBJECTS[classId];
	const sheetDefaults = GRADES[classId].subjects;
	const grades = sheet.grades.map((g, i) => ({
		// A subject the δελτίο kept as it was takes the title's wording; one typed there is converted.
		subject: g.subject === sheetDefaults[i] && named[i] ? named[i]! : toPolytonic(g.subject.trim()),
		grade: subjectGrade(classId, g.grade),
	}));
	if (classId === 1) return { parts: [], grades_intro: "", grades };
	return { parts: BYZANTINE_PARTS.map((subject) => ({ subject, grade: overall })), grades_intro: BYZANTINE_GRADES_INTRO, grades };
}

/** Names as the titles print them: polytonic, «Επώνυμο Όνομα» as the Πρακτικό writes them. */
const signedName = (name: string) => toPolytonic(name.replace(/\s+/g, " ").trim());

function committeeOf(input: DegreeInput, warnings: string[]): Pick<Degree, "president" | "teacher" | "teacher_label" | "members"> {
	const { committee } = input.minutes;
	const head = committee[0];
	const teacherId = input.sheet.teacher_id;
	const listed = teacherId ? committee.find((m) => m.teacher_id === teacherId) : undefined;
	const registered = teacherId ? input.teachers.find((t) => t.id === teacherId) : undefined;
	const teacherName = listed ? signedName(listed.name) : registered ? signedName(committeeName(registered.fullname)) : "";
	if (!head?.name.trim()) warnings.push("Λείπει ο Πρόεδρος της επιτροπής στο πρακτικό");
	if (!teacherName) warnings.push("Δεν βρέθηκε ο Ειδικός Καθηγητής (ο καθηγητής που υπογράφει το δελτίο)");
	// The members: everyone after the president, except the special teacher (who signs as such).
	const members = committee
		.slice(1)
		.filter((m) => !(teacherId && m.teacher_id === teacherId))
		.map((m) => ({ name: signedName(m.name), teacher_id: m.teacher_id }));
	if (members.length === 0) warnings.push("Η επιτροπή του πρακτικού δεν έχει μέλη");
	return {
		president: { name: head ? signedName(head.name) : "", teacher_id: head?.teacher_id ?? null },
		teacher: { name: teacherName, teacher_id: teacherId },
		teacher_label: COMMITTEE.teacher[registered?.gender ?? "M"],
		members,
	};
}

/*
 * ---- The title ----
 */

/** The title as the δελτίο, the πρακτικό and the register have it, plus what to check before printing. */
export function buildDegree(input: DegreeInput): { degree: Degree; warnings: string[] } {
	const warnings: string[] = [];
	const { sheet, classId, kind } = input;
	const gender = sheet.gender;

	const father = sheet.father.trim() ? maleGenitive(sheet.father) : "";
	if (!father) warnings.push("Λείπει το όνομα πατρός (στο δελτίο)");
	else if (!/(ος|ης|ας)$/.test(plain(sheet.father))) warnings.push("Ελέγξτε τη γενική του ονόματος πατρός");
	const caps = (text: string) => {
		const letters = text.replace(/[^\p{L}]/gu, "");
		return letters.length > 1 && letters === letters.toUpperCase();
	};
	if (caps(sheet.name) || caps(sheet.father)) warnings.push("Το όνομα είναι γραμμένο με κεφαλαία: γράψτε το σε πεζά με τόνους (στο δελτίο)");
	const birthYear = /(\d{4})\s*$/.exec(sheet.birth_date)?.[1] ?? "";
	if (!birthYear) warnings.push("Λείπει η ημερομηνία γέννησης (στο δελτίο)");

	const grade = gradeCaps(input.grade);
	const degree: Degree = {
		title: degreeTitle(kind, classId, input.instrumentId, input.instrumentName),
		gender,
		name: sheet.name.trim(),
		father,
		birth_place: input.birthPlace?.trim() ?? "",
		birth_when: `${BORN_YEAR} ${birthYear || BLANK}`,
		narrative: narrativeOf(input, gender, warnings),
		grade,
		...gradesOf(classId, sheet, grade),
		...committeeOf(input, warnings),
	};
	return { degree, warnings };
}

/** The title as printed: the computed one with the secretariat's edits on top. */
export const mergeDegree = (defaults: Degree, overrides: DegreeOverrides | null | undefined): Degree => withEdits(defaults, overrides);

/**
 * What gets stored of an edited title: the fields that differ from the computed one, and the birth place whenever it
 * is given (the pupil's other titles take it from there, so it must not vanish when it happens to equal their value).
 */
export function diffDegree(defaults: Degree, edited: Degree): DegreeOverrides {
	const overrides = editsOf(defaults, edited);
	if (edited.birth_place.trim()) overrides.birth_place = edited.birth_place;
	return overrides;
}

/** What is still missing on a title as it will print (checked on the edited title, so it goes once filled in). */
export function degreeGaps(degree: Degree, number: number | null): string[] {
	const gaps: string[] = [];
	if (number === null) gaps.push("Δεν έχει αριθμό τίτλου");
	if (!degree.birth_place.trim()) gaps.push("Λείπει ο τόπος γέννησης: συμπληρώστε τον στο Μαθητολόγιο ή εδώ");
	if (!degree.grade.trim()) gaps.push("Λείπει ο βαθμός: συμπληρώστε τον στο «Πρακτικό απολυτηρίων» (στήλη ΒΑΘΜΟΣ) ή εδώ");
	if (degree.narrative.includes(BLANK) || degree.birth_when.includes(BLANK)) gaps.push("Το κείμενο έχει κενά (……………) για συμπλήρωση");
	return gaps;
}

/*
 * ---- «Ἀρ. τίτλου» ----
 */

/** The next free number: one above the highest given, or null when none was given yet. */
export function nextNumber(numbers: (number | null | undefined)[]): number | null {
	const given = numbers.filter((n): n is number => typeof n === "number" && n > 0);
	return given.length > 0 ? Math.max(...given) + 1 : null;
}

/**
 * Numbers for the titles `keys` (in that order) from `start`, and the ones another title already holds (`taken`: number →
 * the key holding it). A title of `keys` may give its own number to another of `keys` (renumbering a list).
 */
export function planNumbers(start: number, keys: string[], taken: Map<number, string>): { numbers: Map<string, number>; conflicts: number[] } {
	const selected = new Set(keys);
	const numbers = new Map(keys.map((key, i) => [key, start + i]));
	const conflicts = [...numbers.values()].filter((n) => {
		const holder = taken.get(n);
		return holder !== undefined && !selected.has(holder);
	});
	return { numbers, conflicts };
}

/*
 * ---- «Βεβαίωση πτυχίου» ----
 */

export type DegreeCertificate = {
	/** Issue date, yyyy-mm-dd. */
	date: string;
	title: string;
	gender: Gender;
	name: string;
	/** In the genitive; '' = no «τοῦ …». */
	father: string;
	/** Everything after the name, `**…**` bold. */
	text: string;
};

export type DegreeCertificateInput = {
	/** The title as printed (merged). */
	degree: Degree;
	kind: ExamKind;
	classId: 0 | 1;
	instrumentId: number;
	instrumentName: string;
	schoolYear: string;
	/** The day of the exams (the Πρακτικό's), yyyy-mm-dd or ''. */
	examDate: string;
	/** The decision that appointed the committee (the Πρακτικό's). */
	decision: string;
	today: string;
};

/** «25/06/2026» of an ISO date; '' when there is none. */
const slashDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("/") : "");

/**
 * «Διὰ τῆς παρούσης βεβαιοῦμεν ὅτι ἡ … σπούδασε … καὶ ἔλαβε Πτυχίο Σαντουρίου μὲ τὸ Βαθμό ΑΡΙΣΤΑ.» (the principal's
 * certificate of July 2026): what the families ask for while the title waits for the ministry's stamp.
 */
export function buildDegreeCertificate(input: DegreeCertificateInput): Built<DegreeCertificate> {
	const warnings: string[] = [];
	const { degree, kind } = input;
	const day = slashDate(input.examDate);
	if (!day) warnings.push("Λείπει η ημερομηνία των εξετάσεων (στο πρακτικό)");
	if (!input.decision.trim()) warnings.push("Λείπει η απόφαση που όρισε την επιτροπή (στο πρακτικό)");
	if (!degree.grade.trim()) warnings.push("Λείπει ο βαθμός (στο πρακτικό ή στον τίτλο)");
	const finished = GENDERED.Finished[degree.gender];
	const titled = `${TITLE_WORD_TEXT[kind]} ${titleSubject(input.classId, input.instrumentId, input.instrumentName)}`;
	const text =
		`σπούδασε στὴ ${SCHOOL_IN_TEXT}, στὴν τάξη ${departmentPhrase(input.classId, input.instrumentId, input.instrumentName)}. ` +
		`${finished} τὰ μαθήματα τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ὑπεβλήθη εἰς τὰς κεκανονισμένας ${EXAMS_WORD[kind]} ἐξετάσεις τῆς θερινῆς περιόδου ` +
		`τοῦ Σχολικοῦ Ἔτους ${input.schoolYear}, τὴν **${day || BLANK}** ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. **${input.decision.trim() || BLANK}** ` +
		`ὁρισθείσης ἐπιτροπῆς δι’ ἀποφάσεως τοῦ **Ὑπουργείου Πολιτισμοῦ,** καὶ ἔλαβε **${titled}** μὲ τὸ Βαθμό **${degree.grade.trim() || BLANK}**.`;
	return {
		certificate: { date: input.today, title: DEGREE_CERTIFICATE_TITLE, gender: degree.gender, name: degree.name, father: degree.father, text },
		warnings,
	};
}
