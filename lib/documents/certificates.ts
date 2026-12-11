import {
	departmentEnrollments,
	departmentGenitive,
	entryOf,
	guessGender,
	isDiplomaClass,
	issueDateParts,
	levelLabel,
	type BuildEnrollment,
	type BuildPupil,
} from "@lib/examSheets/build";
import { EVALUATION_LABEL, classYearsForClassId } from "@lib/classYears";
import { toPolytonic } from "@lib/examSheets/polytonic";
import { BLANK } from "@lib/examSheets/text";

/**
 * The two certificates of the «Βοηθήματα» the principal signs for one pupil, computed from the register (pupils,
 * pupil_enrollments) in the wording of his Word files. Client-safe, pure (tests/unit/certificates.test.ts).
 *
 * - «Βεβαίωση σπουδών» («ΒΕΒΑΙΩΣΙΣ»), one department of one pupil (Βυζαντινή, or one traditional instrument):
 *   `history` = how the pupil came in (enrolled, placed by the κατατακτήριες, transferred) + the years table + a closing
 *   line that fits (still attending, completed, promoted to the next class, stays in the same class, did not complete:
 *   `studyClosings`); `year` = enrolled for one school year, no table.
 * - «Βεβαίωση κατάταξης»: the pupil took part in a school year's κατατακτήριες (date, ministry decision) and was
 *   placed in a class.
 *
 * Nothing of a certificate is stored: the page edits a copy (`withEdits` / `editsOf`) and prints it. The text fields
 * may hold `**…**` for bold (`boldSegments`), as the principal's files set the class or the decision in bold.
 */

export type Gender = "M" | "F";
export type CertificatePupil = BuildPupil & { stopped_year: string };
/** `pass`: «Προήχθη» marked on that year (the register marks it on the older years only). */
export type CertificateEnrollment = BuildEnrollment & { pass?: number | boolean };
export type Built<T> = { certificate: T; warnings: string[] };

export const STUDY_TITLE = "ΒΕΒΑΙΩΣΙΣ";
export const PLACEMENT_TITLE = "ΒΕΒΑΙΩΣΗ ΚΑΤΑΤΑΞΗΣ";
export const CERTIFICATE_OPENING = "Διὰ τῆς παρούσης βεβαιοῦμεν ὅτι";
export const CERTIFICATE_USE = "Ἡ παροῦσα χορηγεῖται διὰ πᾶσαν νόμιμον χρῆσιν.";
/** The school as the placement certificates name it. */
export const SCHOOL_IN_TEXT = "“Σχολή Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος” Δήμου Μεταμορφώσεως Ἀττικῆς";
/** The school as the one-year study certificate names it. */
const SCHOOL_ENROLLED_IN = "«Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου»";

/** «ὁ» / «ἡ» before the pupil's name. */
export const article = (gender: Gender) => (gender === "F" ? "ἡ" : "ὁ");

/*
 * ---- Small text helpers ----
 */

/** Today in Greek time, as yyyy-mm-dd. */
export function todayIso(now: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Athens", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(now);
	const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
	return `${part("year")}-${part("month")}-${part("day")}`;
}

/** «16η μηνὸς Ὀκτωβρίου 2025» of an ISO date; '' when there is none. */
export function examDateText(iso: string): string {
	const date = issueDateParts(iso);
	return date ? `${date.day}η μηνὸς ${date.month} ${date.year}` : "";
}

/** The ministry that signed a school year's κατατακτήριες: «Πολιτισμοῦ καὶ Ἀθλητισμοῦ» from 2015 to mid-2019. */
export function ministryOf(schoolYear: string): string {
	const start = Number(schoolYear.slice(0, 4));
	return start >= 2015 && start <= 2018 ? "Πολιτισμοῦ καὶ Ἀθλητισμοῦ" : "Πολιτισμοῦ";
}

/** `**bold**` marks of a text field, as segments to render. */
export function boldSegments(text: string): { text: string; bold: boolean }[] {
	return text
		.split(/\*\*/)
		.map((part, i) => ({ text: part, bold: i % 2 === 1 }))
		.filter((segment) => segment.text !== "");
}

/** "Λαϊκῆς Κιθάρας" → "τῆς Λαϊκῆς Κιθάρας", "Λαούτου" → "τοῦ Λαούτου" (the article of the department's first word). */
export function withGenitiveArticle(genitive: string): string {
	const first = (genitive.trim().split(/\s+/)[0] ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
	if (/ων$/.test(first)) return `τῶν ${genitive}`;
	if (/(ας|ης)$/.test(first)) return `τῆς ${genitive}`;
	return `τοῦ ${genitive}`;
}

const ACUTE = "́";
const isVowel = (letter: string) => "αεηιουω".includes(letter.normalize("NFD")[0]?.toLowerCase() ?? "");
/**
 * Names whose genitive the rules cannot give. The documents write the learned genitive («τοῦ Ἰωάννου», principal's
 * answer of December 2026, for every document): the -ης / -ας given names of the Church and of antiquity take -ου,
 * -ους or -έους, while the everyday ones and the surnames keep the ending without ς (Παντελῆ, Σωτήρη, Ἠλία,
 * Παρασκευᾶ, Ὑπαλληλίδη). -ιος names whose ι is
 * not a syllable of its own keep their accent (Στέλιος → Στέλιου, unlike Δημήτριος → Δημητρίου).
 */
const GENITIVE_EXCEPTIONS: Record<string, string> = {
	χαραλαμπος: "Χαραλάμπους",
	στελιος: "Στέλιου",
	στελλιος: "Στέλλιου",
	βαιος: "Βάιου",
	μανωλιος: "Μανώλιου",
	ιωαννης: "Ἰωάννου",
	παναγιωτης: "Παναγιώτου",
	ζαχαριας: "Ζαχαρίου",
	ανανιας: "Ἀνανίου",
	ιερεμιας: "Ἱερεμίου",
	ησαιας: "Ἠσαΐου",
	τοβιας: "Τοβίου",
	ανδρεας: "Ἀνδρέου",
	λεωνιδας: "Λεωνίδου",
	αριστειδης: "Ἀριστείδου",
	μιλτιαδης: "Μιλτιάδου",
	ευριπιδης: "Εὐριπίδου",
	αλκιβιαδης: "Ἀλκιβιάδου",
	σωκρατης: "Σωκράτους",
	αριστοτελης: "Ἀριστοτέλους",
	διογενης: "Διογένους",
	ερμογενης: "Ἑρμογένους",
	δημοσθενης: "Δημοσθένους",
	περικλης: "Περικλέους",
	ηρακλης: "Ἡρακλέους",
	θεμιστοκλης: "Θεμιστοκλέους",
	σοφοκλης: "Σοφοκλέους",
	αχιλλεας: "Ἀχιλλέως",
	οδυσσεας: "Ὀδυσσέως",
};

/** Capitals carry no accents or breathings («Ἰωάννου» → «ΙΩΑΝΝΟΥ»). */
const bareCapitals = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().normalize("NFC");

/** One word of a name in -ος → -ου, the accent on the last vowel of the stem (Νικόλαος → Νικολάου, Σταύρος → Σταύρου). */
function genitiveInOs(word: string): string {
	const plain = word.normalize("NFD").replace(new RegExp(ACUTE, "g"), "").normalize("NFC");
	const stem = [...plain.slice(0, -2)];
	if (/ός$/.test(word)) return `${stem.join("")}ού`;
	let end = stem.length - 1;
	while (end >= 0 && !isVowel(stem[end]!)) end--;
	if (end < 0) return `${stem.join("")}ου`;
	// The stem's last vowel takes the accent (a diphthong's second letter: Σταύρου, Ματθαίου).
	stem[end] = `${stem[end]}${ACUTE}`.normalize("NFC");
	return `${stem.join("")}ου`;
}

/**
 * A man's name in the learned genitive, in polytonic («τοῦ Νικολάου», «τοῦ Ἰωάννου», «τοῦ Ἠλία»),
 * the form every document of the school writes (the father on the certificates and titles, the ministry's
 * representative): a best effort for the common Greek names (-ος, -ης, -ας); anything else is left as it is. The
 * documents keep it editable.
 */
export function fatherGenitive(nominative: string): string {
	return nominative
		.trim()
		.split(/(\s+|-)/)
		.map((word) => {
			if (!word.trim() || word === "-") return word;
			const plain = word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
			const letters = word.replace(/[^\p{L}]/gu, "");
			if (letters.length > 1 && letters === letters.toUpperCase()) {
				// Capitals carry no accents: only the ending changes.
				if (GENITIVE_EXCEPTIONS[plain]) return bareCapitals(GENITIVE_EXCEPTIONS[plain]);
				if (/ΟΣ$/.test(word)) return `${word.slice(0, -2)}ΟΥ`;
				return /(ΗΣ|ΑΣ)$/.test(word) ? word.slice(0, -1) : word;
			}
			if (GENITIVE_EXCEPTIONS[plain]) return GENITIVE_EXCEPTIONS[plain];
			if (/ος$/.test(plain)) return toPolytonic(genitiveInOs(word));
			// -ης, -ας, -ής, -άς: the polytonic nominative without its ς (Παντελῆς → Παντελῆ, Παρασκευᾶς → Παρασκευᾶ).
			if (/(ης|ας)$/.test(plain)) return toPolytonic(word).slice(0, -1);
			return toPolytonic(word);
		})
		.join("");
}

/** The pupil's name and the father's genitive as the certificates print them, and what to check in them. */
function personOf(pupil: Pick<BuildPupil, "first_name" | "last_name" | "fathers_name">, warnings: string[]) {
	const name = toPolytonic(`${pupil.first_name} ${pupil.last_name}`.replace(/\s+/g, " ").trim());
	const father = pupil.fathers_name.trim() ? fatherGenitive(pupil.fathers_name) : "";
	if (!father) warnings.push("Λείπει το όνομα πατρός");
	else if (!/(ος|ης|ας)$/.test(pupil.fathers_name.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()))
		warnings.push("Ελέγξτε τη γενική του ονόματος πατρός");
	const caps = (text: string) => {
		const letters = text.replace(/[^\p{L}]/gu, "");
		return letters.length > 1 && letters === letters.toUpperCase();
	};
	if (caps(`${pupil.first_name}${pupil.last_name}`) || caps(pupil.fathers_name))
		warnings.push("Το όνομα είναι γραμμένο με κεφαλαία: γράψτε το σε πεζά με τόνους");
	return { name, father, gender: guessGender(pupil.first_name) };
}

/*
 * ---- Departments and classes ----
 */

/** A department a pupil enrolled in: Βυζαντινή (class 0, instrument 0) or one traditional instrument / the singing. */
export type CertificateDepartment = { class_id: 0 | 1; instrument_id: number; label: string };

export const departmentId = (classId: number, instrumentId: number) => `${classId}:${classId === 0 ? 0 : instrumentId}`;

/** The pupil's departments (Βυζαντινή first, then the instruments by name). Ευρωπαϊκή has no certificates. */
export function pupilDepartments(enrollments: CertificateEnrollment[], instrumentNames: Record<number, string>): CertificateDepartment[] {
	const found = new Map<string, CertificateDepartment>();
	for (const e of enrollments) {
		if (e.class_id !== 0 && e.class_id !== 1) continue;
		const instrumentId = e.class_id === 0 ? 0 : e.instrument_id;
		const label = e.class_id === 0 ? "Βυζαντινή Μουσική" : (instrumentNames[e.instrument_id] ?? "Παραδοσιακή Μουσική");
		found.set(departmentId(e.class_id, instrumentId), { class_id: e.class_id, instrument_id: instrumentId, label });
	}
	return [...found.values()].sort((a, b) => a.class_id - b.class_id || a.label.localeCompare(b.label, "el"));
}

/** «τῆς Βυζαντινῆς Μουσικῆς» / «τοῦ Λαούτου». */
export const departmentPhrase = (classId: number, instrumentId: number, instrumentName: string) =>
	classId === 0 ? "τῆς Βυζαντινῆς Μουσικῆς" : withGenitiveArticle(departmentGenitive(instrumentId, instrumentName));

const letterOf = (classYear: string) => `${classYear.slice(0, 1)}΄`;

/** The class in the text: «Β΄ ἔτος» (Βυζαντινή, «Β΄ ἔτος Διπλώματος») or «Β΄ Μέση τάξη» (the traditional departments). */
function classWords(classId: number, classYear: string): string {
	if (classId === 0) return `${letterOf(classYear)} ἔτος${isDiplomaClass(classYear) ? " Διπλώματος" : ""}`;
	// «Β΄ τάξη Διπλώματος», never «Β΄ Διπλώματος τάξη».
	return isDiplomaClass(classYear) ? `${letterOf(classYear)} τάξη Διπλώματος` : `${levelLabel(1, classYear)} τάξη`;
}

/** «στὸ Β΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς» / «στὴν Β΄ Μέση τάξη τοῦ Λαούτου». */
const inClass = (classId: number, classYear: string, department: string) => `${classId === 0 ? "στὸ" : "στὴν"} ${classWords(classId, classYear)} ${department}`;

/** «τὸ Δ΄ ἔτος» / «τὴν Β΄ Μέση τάξη» (what the pupil completed or not). */
const theClass = (classId: number, classYear: string) => `${classId === 0 ? "τὸ" : "τὴν"} ${classWords(classId, classYear)}`;

/** The last class of a department's studies (the Πτυχίο, or the Δίπλωμα once the pupil is in its years). */
const finalClassOf = (classId: number, classYear: string) =>
	isDiplomaClass(classYear) ? (classId === 0 ? "Β' Έτος Διπλώματος" : "Β' Διπλώματος") : classId === 0 ? "Ε' Έτος" : "Β' Ανωτέρα";

/*
 * ---- «Βεβαίωση σπουδών» ----
 */

export const STUDY_VARIANTS = ["history", "year"] as const;
export type StudyVariant = (typeof STUDY_VARIANTS)[number];

export type StudyCertificate = {
	/** Issue date, yyyy-mm-dd («Ἐν Μεταμορφώσει τῇ …»). */
	date: string;
	title: string;
	gender: Gender;
	name: string;
	/** In the genitive («Νικολάου»); '' = no «τοῦ …». */
	father: string;
	/** The sentence after the name («κατετάγη στὸ Β΄ ἔτος …»). */
	text: string;
	/** The line above the table; '' with no table. */
	table_intro: string;
	rows: { year: string; level: string }[];
	am: string;
	/** The line after the table («Ὡστόσο δὲν περάτωσε τὸ Δ΄ ἔτος.»); '' = none. */
	closing: string;
};

export type StudyInput = {
	variant: StudyVariant;
	/** The school year certified (`year` variant). */
	year?: string;
	classId: 0 | 1;
	instrumentId: number;
	instrumentName: string;
	pupil: CertificatePupil;
	enrollments: CertificateEnrollment[];
	/** Ministry decision of each school year's κατατακτήριες, by school year. */
	decisions: Record<string, string>;
	/** yyyy-mm-dd: the default issue date. */
	today: string;
	/** The running school year ("2026-2027"). */
	currentYear: string;
};

/** The school years a `year` certificate can be for (the department's years with a class), latest first. */
export function studyYears(input: Pick<StudyInput, "classId" | "instrumentId" | "enrollments">): string[] {
	return [...new Set(departmentEnrollments(input.classId, input.instrumentId, input.enrollments).map((e) => e.registration_year))].reverse();
}

function openingOf(input: StudyInput, first: BuildEnrollment, department: string, warnings: string[]): { text: string; intro: string } {
	const { classId, pupil } = input;
	const where = inClass(classId, first.class_year, department);
	const year = first.registration_year;
	const entry = entryOf(pupil, classId, first);
	const then = "Ἐν συνεχείᾳ φοίτησε στὴ Σχολὴ μας ὡς κάτωθι:";

	if (entry === "transfer") {
		const from = pupil.transfer_from.trim();
		warnings.push(from ? "Ελέγξτε τη διατύπωση της μετεγγραφής" : "Λείπει η σχολή από την οποία μετεγγράφηκε");
		return { text: `μετεγγράφη ἐκ ${from ? `«${from}»` : BLANK} ${where} τὸ σχολικὸ ἔτος ${year}.`, intro: then };
	}
	if (isDiplomaClass(first.class_year) && !first.evaluation) {
		const degree = classId === 0 ? "Πτυχίου Βυζαντινῆς Μουσικῆς" : "Πτυχίου";
		return { text: `ἐνεγράφη ${where} τὸ σχολικὸ ἔτος ${year} ὡς κάτοχος ${degree}.`, intro: "Φοίτησε στὴ Σχολὴ μας ὡς κάτωθι:" };
	}
	if (entry === "placement") {
		const decision = input.decisions[year] ?? "";
		if (!decision) warnings.push(`Λείπει η υπουργική απόφαση των κατατακτηρίων του ${year}`);
		return {
			text: `κατετάγη ${where} κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν στὴν Σχολὴ μας, σύμφωνα μὲ τὴν ὑπ’ ἀριθμ. ${decision || BLANK} ἀπόφαση τοῦ Ὑπουργείου ${ministryOf(year)}.`,
			intro: then,
		};
	}
	return { text: `ἐνεγράφη ${where} τὸ σχολικὸ ἔτος ${year}.`, intro: "Φοίτησε στὴ Σχολὴ μας ὡς κάτωθι:" };
}

/** The class after `classYear` in its department's order ('' after the last one, or for an unknown class). */
export function nextClass(classId: number, classYear: string): string {
	const order = classYearsForClassId(classId).filter((c) => c !== EVALUATION_LABEL);
	const at = order.indexOf(classYear);
	return at >= 0 ? (order[at + 1] ?? "") : "";
}

/** «στὸ Ε΄ ἔτος» / «στὴν Β΄ Μέση τάξη» (where a promoted pupil goes). */
const toClass = (classId: number, classYear: string) => `${classId === 0 ? "στὸ" : "στὴν"} ${classWords(classId, classYear)}`;

/**
 * How the certificate ends, for a pupil whose last year here is over: the endings that fit the last class. The
 * register does not say whether a pupil who left passed the last year («Προήχθη» is marked only on the older years),
 * so the secretariat picks (the principal: «Κάποιος περνάει και πάει το επόμενο έτος το οποίο και αναφέρουμε, άλλος
 * παραμένει στο ίδιο έτος»).
 */
export type ClosingId = "attending" | "registered" | "completed" | "promoted" | "stays" | "not_completed";
export type ClosingChoice = { id: ClosingId; label: string; text: string };

export const CLOSING_LABELS: Record<ClosingId, string> = {
	attending: "Φοιτά κανονικά",
	registered: "Έχει εγγραφεί για επόμενο έτος",
	completed: "Περάτωσε την τάξη",
	promoted: "Προήχθη στην επόμενη τάξη",
	stays: "Παραμένει στην ίδια τάξη",
	not_completed: "Δεν περάτωσε την τάξη",
};

/**
 * The endings that fit the department's last enrollment, and the one the register supports ('' = it cannot tell: the
 * secretariat must pick):
 * - the last year is the running one, or a later one is registered: «Φοιτᾷ κανονικὰ …» / «Ἔχει ἐγγραφεῖ …» (unless
 *   the pupil is marked «Διέκοψε» in it);
 * - after the department's last class: «Περάτωσε …» (or «Ὡστόσο δὲν περάτωσε …» for a pupil marked «Διέκοψε»
 *   who did not pass it);
 * - otherwise «Προήχθη στὸ <next class>» when the year is marked «Προήχθη», «Ὡστόσο δὲν περάτωσε …» when the pupil
 *   is marked «Διέκοψε», and no default when nothing is marked (also offered: «Παραμένει στὸ <same class>»).
 */
export function studyClosings(
	input: Pick<StudyInput, "classId" | "pupil" | "currentYear">,
	last: CertificateEnrollment,
): { choices: ClosingChoice[]; chosen: ClosingId | "" } {
	const { classId, pupil, currentYear } = input;
	const stopped = !!pupil.stopped_year && pupil.stopped_year >= last.registration_year;
	const passed = !!last.pass;
	const choice = (id: ClosingId, text: string): ClosingChoice => ({ id, label: CLOSING_LABELS[id], text });
	const completed = choice("completed", `Περάτωσε ${theClass(classId, last.class_year)}.`);
	const notCompleted = choice("not_completed", `Ὡστόσο δὲν περάτωσε ${theClass(classId, last.class_year)}.`);

	if (!stopped && last.registration_year === currentYear)
		return { choices: [choice("attending", `Φοιτᾷ κανονικὰ κατὰ τὸ τρέχον σχολικὸ ἔτος ${currentYear}.`)], chosen: "attending" };
	if (!stopped && last.registration_year > currentYear)
		return { choices: [choice("registered", `Ἔχει ἐγγραφεῖ γιὰ τὸ σχολικὸ ἔτος ${last.registration_year}.`)], chosen: "registered" };
	if (last.class_year === finalClassOf(classId, last.class_year))
		return { choices: [completed, notCompleted], chosen: !stopped || passed ? "completed" : "not_completed" };

	const next = nextClass(classId, last.class_year);
	const choices = [
		...(next ? [choice("promoted", `Προήχθη ${toClass(classId, next)}.`)] : []),
		choice("stays", `Παραμένει ${toClass(classId, last.class_year)}.`),
		notCompleted,
	];
	const chosen: ClosingId | "" = passed && next ? "promoted" : stopped ? "not_completed" : "";
	return { choices, chosen };
}

/** `studyClosings` of the department's last enrollment (the editor's «Τελευταία πρόταση»); null without one. */
export function studyClosingsOf(input: Pick<StudyInput, "classId" | "instrumentId" | "enrollments" | "pupil" | "currentYear">) {
	const rows = departmentEnrollments(input.classId, input.instrumentId, input.enrollments);
	const last = rows[rows.length - 1];
	return last ? studyClosings(input, last) : null;
}

/** The line after the table: the ending `studyClosings` chooses ('' while the secretariat has to pick one). */
function closingOf(input: StudyInput, last: CertificateEnrollment, warnings: string[]): string {
	const { choices, chosen } = studyClosings(input, last);
	if (chosen === "completed") warnings.push("Ελέγξτε ότι ολοκλήρωσε την τελευταία τάξη (τελευταία πρόταση)");
	if (chosen === "not_completed" && !input.pupil.stopped_year)
		warnings.push(`Δεν υπάρχει εγγραφή μετά το ${last.registration_year}: ελέγξτε την τελευταία πρόταση`);
	if (!chosen)
		warnings.push(
			`Μετά το ${last.registration_year} δεν υπάρχει εγγραφή και δεν είναι σημειωμένο αν προήχθη: διαλέξτε την «Τελευταία πρόταση» (προήχθη ή παραμένει στην ίδια τάξη)`,
		);
	return choices.find((c) => c.id === chosen)?.text ?? "";
}

/** The «Βεβαίωση σπουδών» as the register has it, plus what to check before printing. */
export function buildStudyCertificate(input: StudyInput): Built<StudyCertificate> {
	const warnings: string[] = [];
	const { classId, pupil } = input;
	const person = personOf(pupil, warnings);
	const department = departmentPhrase(classId, input.instrumentId, input.instrumentName);
	const rows = departmentEnrollments(classId, input.instrumentId, input.enrollments);
	const am = pupil.am != null ? String(pupil.am) : "";
	if (!am) warnings.push("Ο μαθητής δεν έχει Αριθμό Μητρώου");

	const certificate: StudyCertificate = {
		date: input.today,
		title: STUDY_TITLE,
		...person,
		text: "",
		table_intro: "",
		rows: [],
		am,
		closing: "",
	};

	if (input.variant === "year") {
		const year = input.year ?? rows[rows.length - 1]?.registration_year ?? "";
		const row = [...rows].reverse().find((r) => r.registration_year === year);
		if (!row) warnings.push(`Δεν υπάρχει εγγραφή με τάξη το ${year || "σχολικό έτος"}: συμπληρώστε το κείμενο`);
		const diploma = !!row && isDiplomaClass(row.class_year);
		let level: string = BLANK;
		if (row && classId === 0) level = `${letterOf(row.class_year)} Τάξη${diploma ? " Διπλώματος" : ""}`;
		else if (row) level = `${diploma ? `${letterOf(row.class_year)} Τάξη Διπλώματος` : `${levelLabel(1, row.class_year)} Τάξη`} ${department}`;
		const holder = diploma ? `, ὡς κάτοχος ${classId === 0 ? "Πτυχίου Βυζαντινῆς Μουσικῆς" : "Πτυχίου"}` : "";
		certificate.text = `ἐνεγράφη διὰ τὸ Σχολικὸν Ἔτος ${year || BLANK} εἰς ${level} εἰς τὴν ${SCHOOL_ENROLLED_IN}${holder}.`;
		return { certificate, warnings };
	}

	const first = rows[0];
	const last = rows[rows.length - 1];
	if (!first || !last) {
		warnings.push("Δεν βρέθηκαν εγγραφές με τάξη σε αυτό το τμήμα: συμπληρώστε το κείμενο");
		return { certificate, warnings };
	}
	const opening = openingOf(input, first, department, warnings);
	certificate.text = opening.text;
	certificate.table_intro = opening.intro;
	certificate.rows = rows.map((r) => ({ year: r.registration_year, level: levelLabel(classId, r.class_year) }));
	certificate.closing = closingOf(input, last, warnings);
	return { certificate, warnings };
}

/*
 * ---- «Βεβαίωση κατάταξης» ----
 */

export type PlacementCertificate = {
	/** Issue date, yyyy-mm-dd. */
	date: string;
	title: string;
	gender: Gender;
	name: string;
	father: string;
	/** The day of the κατατακτήριες, yyyy-mm-dd ('' = a blank to fill in). */
	exam_date: string;
	decision: string;
	/** «Πολιτισμοῦ» (the ministry of that year). */
	ministry: string;
	/** Where the pupil was placed: «στὸ **Δ΄ Ἔτος** τῆς Βυζαντινῆς Μουσικῆς». */
	placed: string;
};

export type PlacementInput = {
	schoolYear: string;
	classId: 0 | 1;
	instrumentId: number;
	instrumentName: string;
	/** The class placed into ('' while the enrollment awaits placement). */
	classYear: string;
	pupil: Pick<BuildPupil, "first_name" | "last_name" | "fathers_name">;
	/** yyyy-mm-dd or ''. */
	examDate: string;
	decision: string;
	today: string;
};

/** «στὸ **Δ΄ Ἔτος** τῆς Βυζαντινῆς Μουσικῆς» / «στὴν **Β΄ Μέση** τάξη τοῦ Λαούτου». */
export function placedPhrase(classId: number, classYear: string, department: string): string {
	if (!classYear) return `${classId === 0 ? "στὸ" : "στὴν"} ${BLANK} ${department}`;
	if (classId === 0) return `στὸ **${letterOf(classYear)} Ἔτος${isDiplomaClass(classYear) ? " Διπλώματος" : ""}** ${department}`;
	if (isDiplomaClass(classYear)) return `στὴν **${letterOf(classYear)} τάξη Διπλώματος** ${department}`;
	return `στὴν **${levelLabel(1, classYear)}** τάξη ${department}`;
}

/** The «Βεβαίωση κατάταξης» of one placed enrollment, plus what to check before printing. */
export function buildPlacementCertificate(input: PlacementInput): Built<PlacementCertificate> {
	const warnings: string[] = [];
	const person = personOf(input.pupil, warnings);
	if (!input.examDate) warnings.push("Ορίστε την ημερομηνία των κατατακτηρίων εξετάσεων");
	if (!input.decision.trim()) warnings.push(`Λείπει η υπουργική απόφαση των κατατακτηρίων του ${input.schoolYear}`);
	if (!input.classYear) warnings.push("Δεν έχει οριστεί η τάξη κατάταξης στο Μαθητολόγιο");
	return {
		certificate: {
			date: input.examDate || input.today,
			title: PLACEMENT_TITLE,
			...person,
			exam_date: input.examDate,
			decision: input.decision.trim(),
			ministry: ministryOf(input.schoolYear),
			placed: placedPhrase(input.classId, input.classYear, departmentPhrase(input.classId, input.instrumentId, input.instrumentName)),
		},
		warnings,
	};
}

/** A placement in the register: an enrollment marked «Κατάταξη» (`flagged`), or a department's first enrollment above
 * its starting class without that mark (the years before the mark existed). Diploma years are not placements. */
export type FoundPlacement = { registration_year: string; class_id: 0 | 1; instrument_id: number; class_year: string; flagged: boolean };

/** The pupil's placements (every department), oldest first. */
export function pupilPlacements(pupil: Pick<BuildPupil, "transfer_year">, enrollments: CertificateEnrollment[]): FoundPlacement[] {
	const found: FoundPlacement[] = [];
	for (const department of pupilDepartments(enrollments, {})) {
		const rows = departmentEnrollments(department.class_id, department.instrument_id, enrollments);
		rows.forEach((row, i) => {
			const inferred = i === 0 && !isDiplomaClass(row.class_year) && entryOf(pupil, department.class_id, row) === "placement";
			if (!row.evaluation && !inferred) return;
			found.push({
				registration_year: row.registration_year,
				class_id: department.class_id,
				instrument_id: department.instrument_id,
				class_year: row.class_year,
				flagged: !!row.evaluation,
			});
		});
	}
	return found.sort((a, b) => a.registration_year.localeCompare(b.registration_year) || a.class_id - b.class_id);
}

/*
 * ---- Edits ----
 */

/** The certificate as printed: the register's version with the page's edits on top. */
export const withEdits = <T extends object>(defaults: T, edits: Partial<T> | null | undefined): T => ({ ...defaults, ...(edits ?? {}) });

/** The fields of `edited` that differ from `defaults`. */
export function editsOf<T extends object>(defaults: T, edited: T): Partial<T> {
	const edits: Partial<T> = {};
	for (const key of Object.keys(edited) as (keyof T)[]) {
		if (JSON.stringify(edited[key]) !== JSON.stringify(defaults[key])) edits[key] = edited[key];
	}
	return edits;
}
