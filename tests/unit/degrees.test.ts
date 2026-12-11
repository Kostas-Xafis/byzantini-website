import { describe, expect, test } from "bun:test";
import {
	buildDegree,
	buildDegreeCertificate,
	degreeGaps,
	degreeKey,
	degreeTitle,
	diffDegree,
	gradeCaps,
	maleGenitive,
	mergeDegree,
	nextNumber,
	planNumbers,
	sortDegreeMinutes,
	degreeOrder,
	regenderDegree,
	representativeGenitive,
	type DegreeInput,
} from "@lib/documents/degrees";
import { buildSheet, mergeSheet, type BuildEnrollment, type BuildPupil, type SheetOverrides } from "@lib/examSheets/build";
import { BLANK } from "@lib/examSheets/text";

// Made-up pupils and committees, shaped like the cases on the principal's titles of June 2026.
const DECISIONS = { "2015-2016": "111111/01.10.2015", "2021-2022": "222222/05.10.2021", "2024-2025": "333333/10.10.2024", "2025-2026": "444444/06.10.2025" };
const MINUTES = {
	decision: "555555/11-06-2026",
	exam_date: "2026-06-18",
	committee: [
		{ teacher_id: 1, name: "Προεδρίδης Χρίστος", name_acc: "", role: "" },
		{ teacher_id: 5, name: "Δασκάλου Βασίλειος", name_acc: "", role: "" },
		{ teacher_id: 6, name: "Μελετίου Σωτήριος", name_acc: "", role: "" },
		{ teacher_id: 7, name: "Ψαλτοπούλου Ελένη", name_acc: "", role: "" },
	],
	representative: { name: "Υπαλλήλου Αγγελική", gender: "F" as const },
};
const TEACHERS = [
	{ id: 1, fullname: "π. Χρίστος Προεδρίδης", gender: "M" as const },
	{ id: 5, fullname: "Βασίλειος Δασκάλου", gender: "M" as const },
	{ id: 8, fullname: "Μαρία Οργανοπαίκτρια", gender: "F" as const },
];

const enrollment = (registration_year: string, class_year: string, extra: Partial<BuildEnrollment> = {}): BuildEnrollment => ({
	registration_year,
	class_id: 0,
	class_year,
	instrument_id: 0,
	teacher_id: 5,
	evaluation: 0,
	...extra,
});

const PUPIL: BuildPupil = {
	first_name: "Παύλος",
	last_name: "Δοκιμαστικός",
	fathers_name: "Νικόλαος",
	birth_date: Date.UTC(1990, 4, 3, 12),
	am: 216,
	orphan_code: "",
	transfer_year: "",
	transfer_from: "",
};

type Case = Omit<Partial<DegreeInput>, "pupil" | "sheet"> & {
	enrollments: BuildEnrollment[];
	pupil?: Partial<BuildPupil>;
	sheetEdits?: SheetOverrides;
};

/** A title as the list route computes it: the δελτίο from the register (+ its edits), then the title. */
function degreeOf(c: Case) {
	const base = {
		kind: c.kind ?? "ptyxio",
		schoolYear: c.schoolYear ?? "2025-2026",
		classId: c.classId ?? 0,
		instrumentId: c.instrumentId ?? 0,
		instrumentName: c.instrumentName ?? "Βυζαντινή Μουσική",
		pupil: { ...PUPIL, ...c.pupil },
		enrollments: c.enrollments,
		decisions: c.decisions ?? DECISIONS,
	} as const;
	const sheet = mergeSheet(buildSheet(base).sheet, c.sheetEdits);
	return buildDegree({
		...base,
		sheet,
		minutes: c.minutes ?? MINUTES,
		grade: c.grade ?? "Άριστα 10",
		teachers: c.teachers ?? TEACHERS,
		birthPlace: c.birthPlace,
	});
}

const BYZ_YEARS = (from: string) =>
	[
		["2015-2016", "Α' Έτος"],
		["2016-2017", "Β' Έτος"],
		["2017-2018", "Γ' Έτος"],
		["2018-2019", "Δ' Έτος"],
		["2025-2026", "Ε' Έτος"],
	]
		.filter(([year]) => year! >= from)
		.map(([year, level]) => enrollment(year!, level!));

describe("Βυζαντινή, Πτυχίο", () => {
	test("enrolled in the first year: the school's old name, every year up to the Ε΄, the woman's words", () => {
		const { degree, warnings } = degreeOf({ pupil: { first_name: "Ελένη", fathers_name: "Γεώργιος" }, enrollments: BYZ_YEARS("2015-2016") });
		expect(degree.title).toBe("ΠΤΥΧΙΟΝ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ");
		expect(degree.gender).toBe("F");
		expect(degree.name).toBe("Ἑλένη Δοκιμαστικός");
		expect(degree.father).toBe("Γεωργίου");
		expect(degree.birth_when).toBe("τὸ ἔτος 1990");
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2015-2016 ἐνεγράφη εἰς Α΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς εἰς τὴν «Σχολὴν Βυζαντινῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου». Ἐν συνεχείᾳ, φοιτήσασα εἰς ἅπαντα τὰ ἔτη καὶ εἰς τὸ Ε΄ διὰ τὸ Σχολικὸν Ἔτος 2025-2026 καὶ περατώσασα τὰ μαθήματα",
		);
		expect(degree.narrative).toEndWith(
			"ὑπεβλήθη εἰς τὰς κεκανονισμένας ἀπολυτηρίους ἐξετάσεις τῆς θερινῆς περιόδου τοῦ Σχολικοῦ Ἔτους 2025-2026, ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. 555555/11-06-2026 ὁρισθείσης ἐπιτροπῆς καὶ τῆς ἐκπροσώπου τοῦ **ΥΠΠΟ** κας Ἀγγελικῆς Ὑπαλλήλου, κρίθηκε **ἀξία** νὰ τῆς ἀπονεμηθῇ",
		);
		expect(warnings).toEqual([]);
	});

	test("placed in the Ε΄ in the exam year: the school's new name, that year's decision, no «Ἐν συνεχείᾳ»", () => {
		const { degree } = degreeOf({ enrollments: [enrollment("2025-2026", "Ε' Έτος", { evaluation: 1 })] });
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2025-2026 ἐνεγράφη εἰς τὸ Ε΄ ἔτος κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν εἰς τὴν «Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», συμφώνως μὲ τὴν ὑπ’ ἀριθμ. 444444/06.10.2025 ἀπόφασιν τοῦ Ὑπουργείου Πολιτισμοῦ. Περατώσας τὰ μαθήματα, τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ὑπεβλήθη",
		);
		expect(degree.narrative).toEndWith("κρίθηκε **ἄξιος** νὰ τοῦ ἀπονεμηθῇ");
	});

	test("placed in an earlier year: that year's decision, then every year up to the Ε΄", () => {
		const { degree } = degreeOf({
			enrollments: [enrollment("2021-2022", "Β' Έτος", { evaluation: 1 }), enrollment("2022-2023", "Γ' Έτος"), enrollment("2025-2026", "Ε' Έτος")],
		});
		expect(degree.narrative).toContain("ἐνεγράφη εἰς τὸ Β΄ ἔτος κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν εἰς τὴν «Σχολὴν Βυζαντινῆς Μουσικῆς");
		expect(degree.narrative).toContain(
			"συμφώνως μὲ τὴν ὑπ’ ἀριθμ. 222222/05.10.2021 ἀπόφασιν τοῦ Ὑπουργείου Πολιτισμοῦ. Ἐν συνεχείᾳ, φοιτήσας εἰς ἅπαντα τὰ ἔτη καὶ εἰς τὸ Ε΄",
		);
	});

	test("a placement without the year's decision: a blank and a warning", () => {
		const { degree, warnings } = degreeOf({ decisions: {}, enrollments: [enrollment("2025-2026", "Ε' Έτος", { evaluation: 1 })] });
		expect(degree.narrative).toContain(`ὑπ’ ἀριθμ. ${BLANK} ἀπόφασιν`);
		expect(warnings).toContain("Λείπει η υπουργική απόφαση των κατατακτηρίων του 2025-2026");
	});

	test("transferred from another school", () => {
		const { degree, warnings } = degreeOf({
			pupil: { transfer_year: "2022-2023", transfer_from: "Ωδείο Δοκιμής" },
			enrollments: [enrollment("2022-2023", "Γ' Έτος"), enrollment("2023-2024", "Δ' Έτος"), enrollment("2025-2026", "Ε' Έτος")],
		});
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2022-2023 μετενεγράφη ἐκ «Ὠδεῖο Δοκιμῆς» εἰς τὸ Γ΄ ἔτος Βυζαντινῆς Μουσικῆς τῆς «Σχολῆς Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς",
		);
		expect(warnings).toContain("Ελέγξτε τη διατύπωση της μετεγγραφής");
	});

	test("the grades: the Πρακτικό's in capitals, the δελτίο's subjects as the titles name them", () => {
		const { degree } = degreeOf({
			enrollments: BYZ_YEARS("2015-2016"),
			grade: "Λίαν καλώς 8",
			sheetEdits: { grades: [{ subject: "Σολφέζ", grade: "Ἄριστα 10" }] },
		});
		expect(degree.grade).toBe("ΛΙΑΝ ΚΑΛΩΣ");
		expect(degree.parts).toEqual([
			{ subject: "Πρακτικό", grade: "ΛΙΑΝ ΚΑΛΩΣ" },
			{ subject: "Θεωρητικό", grade: "ΛΙΑΝ ΚΑΛΩΣ" },
		]);
		expect(degree.grades_intro).toBe("Στὰ γενικὰ ὑποχρεωτικὰ μαθήματα ἔλαβε τοὺς ἑξῆς βαθμούς:");
		// The δελτίο's first subject was replaced by «Σολφέζ»: typed subjects keep their own words.
		expect(degree.grades).toEqual([{ subject: "Σολφέζ", grade: "ΑΡΙΣΤΑ" }]);
		expect(degreeOf({ enrollments: BYZ_YEARS("2015-2016") }).degree.grades).toEqual([
			{ subject: "Θεωρία Εὐρωπ. Μουσικῆς", grade: "ΑΡΙΣΤΑ" },
			{ subject: "Σολφέζ", grade: "ΑΡΙΣΤΑ" },
		]);
	});

	test("the committee: the president, the δελτίο's teacher as the special teacher, the rest as members", () => {
		const { degree } = degreeOf({ enrollments: BYZ_YEARS("2015-2016") });
		expect(degree.president).toEqual({ name: "Προεδρίδης Χρῖστος", teacher_id: 1 });
		expect(degree.teacher).toEqual({ name: "Δασκάλου Βασίλειος", teacher_id: 5 });
		expect(degree.teacher_label).toBe("Ὁ Εἰδικὸς Καθηγητής");
		expect(degree.members.map((m) => m.name)).toEqual(["Μελετίου Σωτήριος", "Ψαλτοπούλου Ἑλένη"]);
	});

	test("a special teacher outside the committee signs with the register's name; a teacher who is a woman", () => {
		const { degree } = degreeOf({ enrollments: BYZ_YEARS("2015-2016"), sheetEdits: { teacher_id: 8 } });
		expect(degree.teacher).toEqual({ name: "Ὀργανοπαίκτρια Μαρία", teacher_id: 8 });
		expect(degree.teacher_label).toBe("Ἡ Εἰδικὴ Καθηγήτρια");
		expect(degree.members).toHaveLength(3);
	});

	test("edits of the δελτίο reach the title (name, father, birth date, gender)", () => {
		const { degree } = degreeOf({
			enrollments: BYZ_YEARS("2015-2016"),
			sheetEdits: { name: "Παῦλος Δοκιμαστικός", father: "Ἰωάννης", birth_date: "03-05-1991", gender: "M" },
		});
		expect(degree.name).toBe("Παῦλος Δοκιμαστικός");
		expect(degree.father).toBe("Ἰωάννου");
		expect(degree.birth_when).toBe("τὸ ἔτος 1991");
	});
});

describe("Βυζαντινή, Δίπλωμα", () => {
	test("the two diploma years as a holder of the Πτυχίο, the διπλωματικές", () => {
		const { degree } = degreeOf({
			kind: "diploma",
			enrollments: [...BYZ_YEARS("2015-2016").slice(0, 4), enrollment("2024-2025", "Α' Έτος Διπλώματος"), enrollment("2025-2026", "Β' Έτος Διπλώματος")],
		});
		expect(degree.title).toBe("ΔΙΠΛΩΜΑ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ");
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2024-2025 ἐνεγράφη εἰς τὸ Α΄ ἔτος Διπλώματος εἰς τὴν «Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς καὶ ἐν συνεχείᾳ φοίτησε εἰς τὸ Β΄ ἔτος Διπλώματος διὰ τὸ Σχολικὸν Ἔτος 2025-2026. Περατώσας τὰ μαθήματα",
		);
		expect(degree.narrative).toContain("ὑπεβλήθη εἰς τὰς κεκανονισμένας διπλωματικὰς ἐξετάσεις");
	});

	test("only the second diploma year", () => {
		const { degree } = degreeOf({ kind: "diploma", enrollments: [enrollment("2025-2026", "Β' Έτος Διπλώματος")] });
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2025-2026 ἐνεγράφη εἰς τὸ Β΄ ἔτος Διπλώματος εἰς τὴν «Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς. Περατώσας",
		);
	});

	test("no diploma year in the register: a text to fill in", () => {
		const { degree, warnings } = degreeOf({ kind: "diploma", enrollments: BYZ_YEARS("2015-2016") });
		expect(degree.narrative).toContain(BLANK);
		expect(warnings).toContain("Δεν βρέθηκαν εγγραφές Διπλώματος του τμήματος: συμπληρώστε το κείμενο");
	});
});

describe("Παραδοσιακή", () => {
	const singing = { classId: 1 as const, instrumentId: 44, instrumentName: "Παραδοσιακό Τραγούδι" };
	const sung = (year: string, level: string, extra: Partial<BuildEnrollment> = {}) => enrollment(year, level, { class_id: 1, instrument_id: 44, ...extra });

	test("placed in the Α΄ Ἀνωτέρα, then the Β΄: the department, «Περατώσασα δὲ», the ministry in full", () => {
		const { degree } = degreeOf({
			...singing,
			pupil: { first_name: "Μαρία", fathers_name: "Δήμος" },
			enrollments: [sung("2024-2025", "Α' Ανωτέρα", { evaluation: 1 }), sung("2025-2026", "Β' Ανωτέρα")],
		});
		expect(degree.title).toBe("ΠΤΥΧΙΟΝ\nΕΛΛΗΝΙΚΟΥ ΠΑΡΑΔΟΣΙΑΚΟΥ ΤΡΑΓΟΥΔΙΟΥ");
		expect(degree.father).toBe("Δήμου");
		expect(degree.narrative).toBe(
			"Τὸ Σχολικὸν Ἔτος 2024-2025 ἐνεγράφη εἰς τὴν Α΄ Ἀνωτέρα τάξη τοῦ Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν εἰς τὴν «Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», συμφώνως πρὸς τὴν ὑπ’ ἀριθμ. 333333/10.10.2024 ἀπόφασιν τοῦ Ὑπουργείου Πολιτισμοῦ. Ἐν συνεχείᾳ ἐφοίτησε καὶ στὴν Β΄ Ἀνωτέρα τάξη τοῦ Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ γιὰ τὸ σχολικὸν ἔτος 2025-2026. Περατώσασα δὲ τὰ μαθήματα, τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ὑπεβλήθη εἰς τὰς κεκανονισμένας ἀπολυτηρίους ἐξετάσεις τῆς θερινῆς περιόδου τοῦ Σχολικοῦ Ἔτους 2025-2026, ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. 555555/11-06-2026 ὁρισθείσης ἐπιτροπῆς καὶ τῆς ἐκπροσώπου τοῦ **Ὑπουργείου Πολιτισμοῦ** κας Ἀγγελικῆς Ὑπαλλήλου, κρίθηκε **ἀξία** νὰ τῆς ἀπονεμηθῇ",
		);
	});

	test("from a lower class: every year up to the Β΄ Ἀνωτέρα", () => {
		const { degree } = degreeOf({
			...singing,
			enrollments: [
				sung("2022-2023", "Β' Μέση", { evaluation: 1 }),
				sung("2023-2024", "Γ' Μέση"),
				sung("2024-2025", "Α' Ανωτέρα"),
				sung("2025-2026", "Β' Ανωτέρα"),
			],
		});
		expect(degree.narrative).toContain("ἐνεγράφη εἰς τὴν Β΄ Μέση τάξη τοῦ Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ κατόπιν");
		expect(degree.narrative).toContain("Ἐν συνεχείᾳ ἐφοίτησε εἰς ἅπαντα τὰ ἔτη καὶ στὴν Β΄ Ἀνωτέρα τάξη");
	});

	test("13 subjects in polytonic, no exam parts", () => {
		const { degree } = degreeOf({ ...singing, enrollments: [sung("2024-2025", "Α' Ανωτέρα", { evaluation: 1 }), sung("2025-2026", "Β' Ανωτέρα")] });
		expect(degree.parts).toEqual([]);
		expect(degree.grades_intro).toBe("");
		expect(degree.grades).toHaveLength(13);
		expect(degree.grades[0]).toEqual({ subject: "Θεωρία εὐρωπαϊκῆς μουσικῆς", grade: "Ἄριστα" });
		expect(degree.grades[12]).toEqual({ subject: "Πρακτικὸ διδασκαλεῖο", grade: "Ἄριστα" });
	});

	test("Δίπλωμα: the two diploma years of the instrument, as a holder of its Πτυχίο", () => {
		const { degree } = degreeOf({
			kind: "diploma",
			classId: 1,
			instrumentId: 14,
			instrumentName: "Κλαρίνο",
			enrollments: [
				enrollment("2024-2025", "Α' Διπλώματος", { class_id: 1, instrument_id: 14 }),
				enrollment("2025-2026", "Β' Διπλώματος", { class_id: 1, instrument_id: 14 }),
			],
		});
		expect(degree.title).toBe("ΔΙΠΛΩΜΑ ΠΑΡΑΔΟΣΙΑΚΟΥ ΚΛΑΡΙΝΟΥ");
		expect(degree.narrative).toStartWith(
			"Τὸ Σχολικὸν Ἔτος 2024-2025 ἐνεγράφη στὴν Α΄ τάξη Διπλώματος τοῦ Κλαρίνου, τῆς «Σχολῆς Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», ὡς κάτοχος Πτυχίου Κλαρίνου. Ἐν συνεχείᾳ φοίτησε καὶ στὴν Β΄ τάξη Διπλώματος τοῦ Κλαρίνου γιὰ τὸ σχολικὸν ἔτος 2025-2026. Περατώσας δὲ",
		);
		expect(degree.narrative).toContain("κεκανονισμένας διπλωματικὰς ἐξετάσεις");
	});

	test("the titles' names of the instruments", () => {
		expect(degreeTitle("ptyxio", 1, 28, "Λαϊκή κιθάρα")).toBe("ΠΤΥΧΙΟΝ ΛΑΪΚΗΣ ΚΙΘΑΡΑΣ");
		expect(degreeTitle("ptyxio", 1, 12, "Βιολί")).toBe("ΠΤΥΧΙΟΝ ΠΑΡΑΔΟΣΙΑΚΟΥ ΒΙΟΛΙΟΥ");
		expect(degreeTitle("ptyxio", 1, 13, "Νέι")).toBe("ΠΤΥΧΙΟΝ ΝΕΪ");
		expect(degreeTitle("ptyxio", 1, 15, "Φλογέρα - Σουραύλι")).toBe("ΠΤΥΧΙΟΝ ΦΛΟΓΕΡΑΣ-ΣΟΥΡΑΥΛΙΟΥ");
		expect(degreeTitle("ptyxio", 1, 5, "Πανδουρίδα - Ταμπουράς")).toBe("ΠΤΥΧΙΟΝ ΤΑΜΠΟΥΡΑ");
		expect(degreeTitle("diploma", 0, 0, "")).toBe("ΔΙΠΛΩΜΑ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ");
	});
});

describe("names", () => {
	test("the father's genitive from the δελτίο's polytonic", () => {
		expect(maleGenitive("Δῆμος")).toBe("Δήμου");
		expect(maleGenitive("Χρῆστος")).toBe("Χρήστου");
		expect(maleGenitive("Ἠλίας")).toBe("Ἠλία");
		expect(maleGenitive("Παντελῆς")).toBe("Παντελῆ");
		expect(maleGenitive("Ἰωάννης")).toBe("Ἰωάννου");
		expect(maleGenitive("Νικόλαος")).toBe("Νικολάου");
		expect(maleGenitive("Παναγιώτης")).toBe("Παναγιώτου");
		expect(maleGenitive("Ζαχαρίας")).toBe("Ζαχαρίου");
		expect(maleGenitive("Εὐάγγελος")).toBe("Εὐαγγέλου");
		expect(maleGenitive("Χαράλαμπος")).toBe("Χαραλάμπους");
		expect(maleGenitive("Γεώργιος-Νικόλαος")).toBe("Γεωργίου-Νικολάου");
	});

	test("the representative in the genitive, given name first", () => {
		expect(representativeGenitive({ name: "Υπαλλήλου Αγγελική", gender: "F" })).toBe("Ἀγγελικῆς Ὑπαλλήλου");
		expect(representativeGenitive({ name: "Δοκιμαλή Μαρία", gender: "F" })).toBe("Μαρίας Δοκιμαλῆ");
		expect(representativeGenitive({ name: "Παπαδόπουλος Ιωάννης", gender: "M" })).toBe("Ἰωάννου Παπαδοπούλου");
		expect(representativeGenitive({ name: "", gender: "M" })).toBe("");
	});

	test("a representative who is a man", () => {
		const { degree } = degreeOf({
			enrollments: BYZ_YEARS("2015-2016"),
			minutes: { ...MINUTES, representative: { name: "Υπαλληλίδης Γεώργιος", gender: "M" } },
		});
		expect(degree.narrative).toContain("καὶ τοῦ ἐκπροσώπου τοῦ **ΥΠΠΟ** κ. Γεωργίου Ὑπαλληλίδη, κρίθηκε");
	});

	test("the gendered words switch both ways", () => {
		const male = "Ἐν συνεχείᾳ, φοιτήσας εἰς ἅπαντα τὰ ἔτη καὶ περατώσας τὰ μαθήματα. Περατώσας δὲ, κρίθηκε **ἄξιος** νὰ τοῦ ἀπονεμηθῇ";
		const female = "Ἐν συνεχείᾳ, φοιτήσασα εἰς ἅπαντα τὰ ἔτη καὶ περατώσασα τὰ μαθήματα. Περατώσασα δὲ, κρίθηκε **ἀξία** νὰ τῆς ἀπονεμηθῇ";
		expect(regenderDegree(male, "F")).toBe(female);
		expect(regenderDegree(female, "M")).toBe(male);
		expect(regenderDegree(female, "F")).toBe(female);
	});

	test("grades without their number", () => {
		expect(gradeCaps("Άριστα 10")).toBe("ΑΡΙΣΤΑ");
		expect(gradeCaps("Λίαν καλώς 8,5")).toBe("ΛΙΑΝ ΚΑΛΩΣ");
		expect(gradeCaps("")).toBe("");
	});
});

describe("edits and gaps", () => {
	const { degree } = degreeOf({ enrollments: BYZ_YEARS("2015-2016") });

	test("only what differs is stored, and the birth place always", () => {
		const edited = { ...degree, birth_place: "Ἀθήνας", grade: "ΛΙΑΝ ΚΑΛΩΣ" };
		expect(diffDegree(degree, edited)).toEqual({ birth_place: "Ἀθήνας", grade: "ΛΙΑΝ ΚΑΛΩΣ" });
		// Equal to the value an earlier title gave: still stored.
		expect(diffDegree({ ...degree, birth_place: "Ἀθήνας" }, { ...degree, birth_place: "Ἀθήνας" })).toEqual({ birth_place: "Ἀθήνας" });
		expect(mergeDegree(degree, { grade: "ΚΑΛΩΣ" }).grade).toBe("ΚΑΛΩΣ");
	});

	test("Βυζαντινή: «Πρακτικό» and «Θεωρητικό» take their grades separately", () => {
		expect(degree.parts.map((p) => p.grade)).toEqual(["ΑΡΙΣΤΑ", "ΑΡΙΣΤΑ"]);
		const edited = { ...degree, parts: [degree.parts[0]!, { ...degree.parts[1]!, grade: "ΛΙΑΝ ΚΑΛΩΣ" }] };
		const overrides = diffDegree(degree, edited);
		// Only the part that was changed is stored: the other one follows the Πρακτικό's ΒΑΘΜΟΣ.
		expect(overrides).toEqual({ parts: [null, { subject: "Θεωρητικό", grade: "ΛΙΑΝ ΚΑΛΩΣ" }] });
		expect(mergeDegree(degree, overrides).parts.map((p) => p.grade)).toEqual(["ΑΡΙΣΤΑ", "ΛΙΑΝ ΚΑΛΩΣ"]);
		const regraded = degreeOf({ enrollments: BYZ_YEARS("2015-2016"), grade: "ΚΑΛΩΣ" }).degree;
		expect(mergeDegree(regraded, overrides).parts.map((p) => p.grade)).toEqual(["ΚΑΛΩΣ", "ΛΙΑΝ ΚΑΛΩΣ"]);
		// Back to the computed grades: nothing stored. A title saved before keeps its whole list.
		expect(diffDegree(degree, mergeDegree(degree, overrides)).parts).toBeDefined();
		expect(diffDegree(degree, { ...degree })).toEqual({});
		const old = [
			{ subject: "Πρακτικό", grade: "ΚΑΛΩΣ" },
			{ subject: "Θεωρητικό", grade: "ΑΡΙΣΤΑ" },
		];
		expect(mergeDegree(degree, { parts: old }).parts).toEqual(old);
	});

	test("a later title takes the birth place of an earlier one", () => {
		expect(degreeOf({ enrollments: BYZ_YEARS("2015-2016"), birthPlace: "Ἀθήνας" }).degree.birth_place).toBe("Ἀθήνας");
	});

	test("what is still missing goes once it is filled in", () => {
		expect(degreeGaps(degree, null)).toEqual(["Δεν έχει αριθμό τίτλου", "Λείπει ο τόπος γέννησης: συμπληρώστε τον στο Μαθητολόγιο ή εδώ"]);
		expect(degreeGaps({ ...degree, birth_place: "Ἀθήνας" }, 191)).toEqual([]);
		const noGrade = degreeOf({ enrollments: BYZ_YEARS("2015-2016"), grade: "" }).degree;
		expect(degreeGaps({ ...noGrade, birth_place: "Ἀθήνας" }, 191)).toEqual([
			"Λείπει ο βαθμός: συμπληρώστε τον στο «Πρακτικό απολυτηρίων» (στήλη ΒΑΘΜΟΣ) ή εδώ",
		]);
	});
});

describe("«Ἀρ. τίτλου»", () => {
	test("Βυζαντινή first, then the instruments, then the singing; a department by exam day", () => {
		const names: Record<number, string> = { 14: "Κλαρίνο", 1: "Ούτι", 44: "Παραδοσιακό Τραγούδι" };
		const minutes = [
			{ id: 1, department: "par-44", exam_date: "2026-06-10", exam_time: "", entries: [{ pupil_id: 1, exam: "ptyxio" }] },
			{ id: 2, department: "par-14", exam_date: "2026-06-12", exam_time: "", entries: [{ pupil_id: 2, exam: "ptyxio" }] },
			{ id: 3, department: "byz", exam_date: "2026-06-20", exam_time: "9:00", entries: [{ pupil_id: 3, exam: "diploma" }] },
			{
				id: 4,
				department: "byz",
				exam_date: "2026-06-20",
				exam_time: "18:00",
				entries: [
					{ pupil_id: 5, exam: "ptyxio" },
					{ pupil_id: null, exam: "ptyxio" },
					{ pupil_id: 4, exam: "ptyxio" },
				],
			},
			{ id: 5, department: "par-1", exam_date: "2026-06-11", exam_time: "", entries: [{ pupil_id: 6, exam: "ptyxio" }] },
			{
				id: 6,
				department: "byz",
				exam_date: "",
				exam_time: "",
				entries: [
					{ pupil_id: 7, exam: "ptyxio" },
					{ pupil_id: 3, exam: "diploma" },
				],
			},
		];
		const nameOf = (id: number) => names[id] ?? "";
		expect(sortDegreeMinutes(minutes, nameOf).map((m) => m.id)).toEqual([3, 4, 6, 2, 5, 1]);
		expect([...degreeOrder(minutes, nameOf).keys()]).toEqual([
			"diploma:3:0",
			"ptyxio:5:0",
			"ptyxio:4:0",
			"ptyxio:7:0",
			"ptyxio:2:14",
			"ptyxio:6:1",
			"ptyxio:1:44",
		]);
	});

	test("the next free number", () => {
		expect(nextNumber([])).toBeNull();
		expect(nextNumber([null, undefined])).toBeNull();
		expect(nextNumber([191, 266, null, 200])).toBe(267);
	});

	test("numbering from a start, in the given order", () => {
		const keys = [degreeKey("ptyxio", 1, 0), degreeKey("ptyxio", 2, 0), degreeKey("diploma", 3, 0)];
		const { numbers, conflicts } = planNumbers(267, keys, new Map());
		expect([...numbers.values()]).toEqual([267, 268, 269]);
		expect(conflicts).toEqual([]);
	});

	test("a number another title holds is a conflict; one of the chosen titles may give its own away", () => {
		const keys = ["a", "b", "c"];
		expect(planNumbers(10, keys, new Map([[11, "z"]])).conflicts).toEqual([11]);
		expect(
			planNumbers(
				10,
				keys,
				new Map([
					[11, "c"],
					[12, "a"],
				]),
			).conflicts,
		).toEqual([]);
	});
});

describe("«Βεβαίωση πτυχίου»", () => {
	test("from the title and its Πρακτικό", () => {
		const { degree } = degreeOf({
			kind: "ptyxio",
			classId: 1,
			instrumentId: 7,
			instrumentName: "Σαντούρι",
			pupil: { first_name: "Αικατερίνη", fathers_name: "Ιωάννης" },
			enrollments: [
				enrollment("2024-2025", "Α' Ανωτέρα", { class_id: 1, instrument_id: 7, evaluation: 1 }),
				enrollment("2025-2026", "Β' Ανωτέρα", { class_id: 1, instrument_id: 7 }),
			],
		});
		const { certificate, warnings } = buildDegreeCertificate({
			degree,
			kind: "ptyxio",
			classId: 1,
			instrumentId: 7,
			instrumentName: "Σαντούρι",
			schoolYear: "2025-2026",
			examDate: "2026-06-25",
			decision: "555555/11.06.2026",
			today: "2026-07-01",
		});
		expect(warnings).toEqual([]);
		expect(certificate).toMatchObject({ date: "2026-07-01", title: "ΒΕΒΑΙΩΣΙΣ", gender: "F", name: "Αἰκατερίνη Δοκιμαστικός", father: "Ἰωάννου" });
		expect(certificate.text).toBe(
			"σπούδασε στὴ “Σχολή Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος” Δήμου Μεταμορφώσεως Ἀττικῆς, στὴν τάξη τοῦ Σαντουριοῦ. Περατώσασα τὰ μαθήματα τὰ ὑπὸ τοῦ Κανονισμοῦ ὁριζόμενα, ὑπεβλήθη εἰς τὰς κεκανονισμένας ἀπολυτηρίους ἐξετάσεις τῆς θερινῆς περιόδου τοῦ Σχολικοῦ Ἔτους 2025-2026, τὴν **25/06/2026** ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. **555555/11.06.2026** ὁρισθείσης ἐπιτροπῆς δι’ ἀποφάσεως τοῦ **Ὑπουργείου Πολιτισμοῦ,** καὶ ἔλαβε **Πτυχίο Σαντουριοῦ** μὲ τὸ Βαθμό **ΑΡΙΣΤΑ**.",
		);
	});

	test("without the exam day or the decision: blanks and warnings", () => {
		const { degree } = degreeOf({ enrollments: BYZ_YEARS("2015-2016"), grade: "" });
		const { certificate, warnings } = buildDegreeCertificate({
			degree,
			kind: "diploma",
			classId: 0,
			instrumentId: 0,
			instrumentName: "",
			schoolYear: "2025-2026",
			examDate: "",
			decision: "",
			today: "2026-07-01",
		});
		expect(certificate.text).toContain("διπλωματικὰς ἐξετάσεις");
		expect(certificate.text).toContain("ἔλαβε **Δίπλωμα Βυζαντινῆς Μουσικῆς**");
		expect(warnings).toHaveLength(3);
	});
});
