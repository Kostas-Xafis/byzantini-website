import { describe, expect, test } from "bun:test";
import { buildSheet, diffSheet, guessGender, issueDateParts, levelLabel, mergeSheet, type BuildEnrollment, type BuildInput } from "@lib/examSheets/build";

// Made-up pupils shaped like the cases on the principal's 2026 sheets.
const DECISIONS = { "2021-2022": "438477/05.10.2021", "2023-2024": "452892/3.10.2023", "2025-2026": "430968/06.10.2025" };

const enrollment = (registration_year: string, class_year: string, extra: Partial<BuildEnrollment> = {}): BuildEnrollment => ({
	registration_year,
	class_id: 0,
	class_year,
	instrument_id: 0,
	teacher_id: 7,
	evaluation: 0,
	...extra,
});

const input = (over: Partial<BuildInput> & { enrollments: BuildEnrollment[] }): BuildInput => ({
	kind: "ptyxio",
	schoolYear: "2025-2026",
	classId: 0,
	instrumentId: 0,
	instrumentName: "Βυζαντινή Μουσική",
	decisions: DECISIONS,
	...over,
	pupil: {
		first_name: "Ευαγγελία",
		last_name: "Δοκιμαστική",
		fathers_name: "Ιωάννης",
		birth_date: Date.UTC(1990, 4, 12, 10),
		am: 123,
		orphan_code: "",
		transfer_year: "",
		transfer_from: "",
		...over.pupil,
	},
});

describe("buildSheet — Βυζαντινή, Πτυχιακές", () => {
	test("a pupil who started in Α' and repeated years: every year in the table, «Ἐνεγράφη …»", () => {
		const { sheet, warnings } = buildSheet(
			input({
				enrollments: [
					enrollment("2021-2022", "Α' Έτος"),
					enrollment("2022-2023", "Β' Έτος"),
					enrollment("2023-2024", "Β' Έτος"),
					enrollment("2024-2025", "Γ' Έτος"),
					enrollment("2024-2025", "Δ' Έτος"),
					enrollment("2025-2026", "Ε' Έτος", { teacher_id: 9 }),
					enrollment("2026-2027", "Α' Έτος Διπλώματος"),
				],
			}),
		);
		expect(sheet.name).toBe("Εὐαγγελία Δοκιμαστική");
		expect(sheet.father).toBe("Ἰωάννης");
		expect(sheet.birth_date).toBe("12-05-1990");
		expect(sheet.gender).toBe("F");
		expect(sheet.am).toBe("123");
		expect(sheet.included).toBe(false);
		expect(sheet.department).toBe("");
		expect(sheet.teacher_id).toBe(9);
		expect(sheet.rows).toEqual([
			{ year: "2021-2022", level: "Α΄" },
			{ year: "2022-2023", level: "Β΄" },
			{ year: "2023-2024", level: "Β΄" },
			{ year: "2024-2025", level: "Γ΄" },
			{ year: "2024-2025", level: "Δ΄" },
			{ year: "2025-2026", level: "Ε΄" },
		]);
		expect(sheet.narrative).toBe(
			"Ἐνεγράφη στὸ Α΄ ἔτος Βυζαντινῆς Μουσικῆς τὸ ἀκαδημαϊκὸ ἔτος 2021-2022. Περατώσασα ἅπαντα τὰ ἔτη τῆς Βυζαντινῆς Μουσικῆς, φοίτησε στὸ Ε΄ ἔτος στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2025-2026.",
		);
		expect(sheet.grades.map((g) => g.subject)).toEqual(["Θεωρία Εὐρωπαϊκῆς Μουσικῆς", "Σολφέζ"]);
		expect(sheet.grades.every((g) => g.grade === "Ἄριστα 10")).toBe(true);
		expect(warnings).toEqual([]);
	});

	test("placed by κατατακτήριες in Γ': the decision of that year", () => {
		const { sheet } = buildSheet(
			input({
				pupil: { first_name: "Ευθύμιος" } as BuildInput["pupil"],
				enrollments: [enrollment("2021-2022", "Γ' Έτος", { evaluation: 1 }), enrollment("2022-2023", "Δ' Έτος"), enrollment("2025-2026", "Ε' Έτος")],
			}),
		);
		expect(sheet.narrative).toBe(
			"Κατετάγη στὸ Γ΄ ἔτος κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν στὴν Σχολὴ μας, σύμφωνα μὲ τὴν ὑπ’ ἀριθμ. 438477/05.10.2021 ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ. Ἐν συνεχείᾳ περατώσας ἅπαντα τὰ ἔτη τῆς Βυζαντινῆς Μουσικῆς, φοίτησε στὸ Ε΄ ἔτος στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2025-2026.",
		);
	});

	test("placed straight into Ε'", () => {
		const { sheet } = buildSheet(input({ pupil: { first_name: "Δημήτριος" } as BuildInput["pupil"], enrollments: [enrollment("2025-2026", "Ε' Έτος")] }));
		expect(sheet.narrative).toEndWith(
			"ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ. Ἐν συνεχείᾳ φοίτησε στὸ Ε΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2025-2026.",
		);
		expect(sheet.narrative).toContain("430968/06.10.2025");
	});

	test("a missing decision is a blank and a warning", () => {
		const { sheet, warnings } = buildSheet(
			input({ enrollments: [enrollment("2022-2023", "Β' Έτος", { evaluation: 1 }), enrollment("2025-2026", "Ε' Έτος")] }),
		);
		expect(sheet.narrative).toContain("ὑπ’ ἀριθμ. …………… ἀπόφαση");
		expect(warnings.some((w) => w.includes("2022-2023"))).toBe(true);
	});

	test("a transfer: «Μετεγγράφη ἐκ …» and a reminder to check the wording", () => {
		const { sheet, warnings } = buildSheet(
			input({
				pupil: { transfer_year: "2025-2026", transfer_from: "Ωδείο Δοκιμής" } as BuildInput["pupil"],
				enrollments: [enrollment("2025-2026", "Ε' Έτος")],
			}),
		);
		expect(sheet.narrative).toStartWith("Μετεγγράφη ἐκ «Ωδείο Δοκιμής». Ἐν συνεχείᾳ φοίτησε στὸ Ε΄ ἔτος");
		expect(warnings).toContain("Ελέγξτε τη διατύπωση της μετεγγραφής");
	});

	test("a transfer belongs to the department that began that year: a second department started later is not one", () => {
		const pupil = { first_name: "Νικόλαος", transfer_year: "2021-2022", transfer_from: "Ωδείο Δοκιμής" } as BuildInput["pupil"];
		const enrollments = [
			enrollment("2021-2022", "Γ' Έτος"),
			enrollment("2022-2023", "Δ' Έτος"),
			enrollment("2025-2026", "Ε' Έτος"),
			enrollment("2023-2024", "Α' Προκαταρκτική", { class_id: 1, instrument_id: 14 }),
			enrollment("2024-2025", "Α' Ανωτέρα", { class_id: 1, instrument_id: 14 }),
			enrollment("2025-2026", "Β' Ανωτέρα", { class_id: 1, instrument_id: 14 }),
		];
		const byzantine = buildSheet(input({ pupil, enrollments })).sheet;
		expect(byzantine.narrative).toStartWith("Μετεγγράφη ἐκ «Ωδείο Δοκιμής».");

		const clarinet = buildSheet(input({ classId: 1, instrumentId: 14, instrumentName: "Κλαρίνο", pupil, enrollments }));
		expect(clarinet.sheet.narrative).toStartWith("Ἐνεγράφη");
		expect(clarinet.sheet.narrative).not.toContain("Μετεγγράφη");
		expect(clarinet.warnings).not.toContain("Ελέγξτε τη διατύπωση της μετεγγραφής");
	});
});

describe("buildSheet — Παραδοσιακή", () => {
	const par = (rows: [string, string][], extra: Partial<BuildEnrollment> = {}) =>
		rows.map(([year, cls]) => enrollment(year, cls, { class_id: 1, instrument_id: 14, ...extra }));

	test("one sheet per instrument: other instruments' rows are not in its table", () => {
		const { sheet } = buildSheet(
			input({
				classId: 1,
				instrumentId: 14,
				instrumentName: "Κλαρίνο",
				pupil: { first_name: "Παναγιώτης" } as BuildInput["pupil"],
				enrollments: [
					...par([
						["2024-2025", "Α' Ανωτέρα"],
						["2025-2026", "Β' Ανωτέρα"],
					]),
					enrollment("2025-2026", "Β' Ανωτέρα", { class_id: 1, instrument_id: 44, teacher_id: 3 }),
				],
			}),
		);
		expect(sheet.department).toBe("Κλαρίνου");
		expect(sheet.rows).toEqual([
			{ year: "2024-2025", level: "Α΄ Ἀνωτέρα" },
			{ year: "2025-2026", level: "Β΄ Ἀνωτέρα" },
		]);
		expect(sheet.teacher_id).toBe(7);
		expect(sheet.grades).toHaveLength(13);
		expect(sheet.narrative).toStartWith("Κατετάγη στὴν Α΄ Ἀνωτέρα τάξη τοῦ Κλαρίνου κατόπιν");
		expect(sheet.narrative).toEndWith(
			"Ἐν συνεχείᾳ περατώσας ἅπαντα τὰ μαθήματα, φοίτησε καὶ στὴν Β΄ Ἀνωτέρα τάξη τοῦ Κλαρίνου στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2025-2026.",
		);
	});

	test("placed below Ἀνωτέρα: «ἅπαντα τὰ ἔτη καὶ τὰ μαθήματα»", () => {
		const { sheet } = buildSheet(
			input({
				classId: 1,
				instrumentId: 44,
				instrumentName: "Παραδοσιακό Τραγούδι",
				pupil: { first_name: "Νικόλαος" } as BuildInput["pupil"],
				enrollments: par(
					[
						["2023-2024", "Γ' Μέση"],
						["2024-2025", "Α' Ανωτέρα"],
						["2025-2026", "Β' Ανωτέρα"],
					],
					{ instrument_id: 44 },
				),
			}),
		);
		expect(sheet.department).toBe("Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ");
		expect(sheet.narrative).toContain("Κατετάγη στὴν Γ΄ Μέση τάξη τοῦ Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ");
		expect(sheet.narrative).toContain("452892/3.10.2023");
		expect(sheet.narrative).toContain("περατώσας ἅπαντα τὰ ἔτη καὶ τὰ μαθήματα, φοίτησε καὶ στὴν Β΄ Ἀνωτέρα");
	});
});

describe("buildSheet — Διπλωματικές", () => {
	test("only the diploma years, «ὡς κάτοχος Πτυχίου»", () => {
		const { sheet } = buildSheet(
			input({
				kind: "diploma",
				pupil: { first_name: "Ιωάννης" } as BuildInput["pupil"],
				enrollments: [enrollment("2023-2024", "Ε' Έτος"), enrollment("2024-2025", "Α' Έτος Διπλώματος"), enrollment("2025-2026", "Β' Έτος Διπλώματος")],
			}),
		);
		expect(sheet.rows).toEqual([
			{ year: "2024-2025", level: "Α΄ ΔΙΠΛΩΜΑΤΟΣ" },
			{ year: "2025-2026", level: "Β΄ ΔΙΠΛΩΜΑΤΟΣ" },
		]);
		expect(sheet.narrative).toBe(
			"Ἐνεγράφη στὸ Α΄ ἔτος Διπλώματος γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2024-2025 ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς καὶ ἐν συνεχείᾳ φοίτησε καὶ στὸ Β΄ ἔτος Διπλώματος στὴν Σχολή μας γιὰ τὸ ἀκαδημαϊκὸ ἔτος 2025-2026.",
		);
	});
});

describe("helpers", () => {
	test("guessGender", () => {
		for (const name of ["Ευαγγελία", "Ζωή", "Πραξιθέα", "Αικατερίνη", "Ναταλία Χαρίκλεια"]) expect(guessGender(name)).toBe("F");
		for (const name of ["Νικόλαος", "Εμμανουήλ", "Ερμής", "Σπυρίδων", "Θωμάς", "Νικήτα"]) expect(guessGender(name)).toBe("M");
	});

	test("levelLabel", () => {
		expect(levelLabel(0, "Ε' Έτος")).toBe("Ε΄");
		expect(levelLabel(0, "Β' Έτος Διπλώματος")).toBe("Β΄ ΔΙΠΛΩΜΑΤΟΣ");
		expect(levelLabel(1, "Α' Προκαταρκτική")).toBe("Α΄ Προκαταρκτική");
	});

	test("issueDateParts", () => {
		expect(issueDateParts("2026-03-31")).toEqual({ day: 31, month: "Μαρτίου", year: 2026 });
		expect(issueDateParts("")).toBeNull();
	});

	test("diffSheet keeps only the edited fields; mergeSheet puts them back", () => {
		const { sheet } = buildSheet(input({ enrollments: [enrollment("2025-2026", "Ε' Έτος")] }));
		const edited = { ...sheet, name: "Ἄλλο Ὄνομα", grades: [{ subject: "Σολφέζ", grade: "Λίαν καλῶς 8" }] };
		const overrides = diffSheet(sheet, edited);
		expect(Object.keys(overrides).sort()).toEqual(["grades", "name"]);
		expect(mergeSheet(sheet, overrides)).toEqual(edited);
	});
});

describe("warnings", () => {
	test("a name stored in capitals asks to be retyped", () => {
		const { warnings } = buildSheet(
			input({ pupil: { first_name: "ΑΝΤΩΝΙΟΣ", last_name: "ΔΟΚΙΜΑΣΤΙΚΟΣ" } as BuildInput["pupil"], enrollments: [enrollment("2025-2026", "Ε' Έτος")] }),
		);
		expect(warnings).toContain("Το όνομα είναι γραμμένο με κεφαλαία: γράψτε το σε πεζά με τόνους");
	});
});
