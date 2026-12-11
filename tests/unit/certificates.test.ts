import { describe, expect, test } from "bun:test";
import {
	boldSegments,
	buildPlacementCertificate,
	buildStudyCertificate,
	editsOf,
	examDateText,
	fatherGenitive,
	ministryOf,
	pupilDepartments,
	pupilPlacements,
	studyClosingsOf,
	studyYears,
	todayIso,
	withEdits,
	withGenitiveArticle,
	type CertificateEnrollment,
	type CertificatePupil,
	type StudyInput,
} from "@lib/documents/certificates";

// Made-up pupils shaped like the cases on the principal's certificates.
const DECISIONS = { "2017-2018": "ΥΠΠΟΑ/1234/6-10-2017", "2025-2026": "430968/06.10.2025" };

const enrollment = (registration_year: string, class_year: string, extra: Partial<CertificateEnrollment> = {}): CertificateEnrollment => ({
	registration_year,
	class_id: 0,
	class_year,
	instrument_id: 0,
	teacher_id: 7,
	evaluation: 0,
	...extra,
});

const study = (over: Omit<Partial<StudyInput>, "pupil"> & { enrollments: CertificateEnrollment[]; pupil?: Partial<CertificatePupil> }): StudyInput => ({
	variant: "history",
	classId: 0,
	instrumentId: 0,
	instrumentName: "Βυζαντινή Μουσική",
	decisions: DECISIONS,
	today: "2026-12-01",
	currentYear: "2026-2027",
	...over,
	pupil: {
		first_name: "Παύλος",
		last_name: "Δοκιμαστικός",
		fathers_name: "Νικόλαος",
		birth_date: 0,
		am: 216,
		orphan_code: "",
		transfer_year: "",
		transfer_from: "",
		stopped_year: "",
		...over.pupil,
	},
});

describe("helpers", () => {
	test("the father's name in the genitive, polytonic", () => {
		expect(fatherGenitive("Νικόλαος")).toBe("Νικολάου");
		expect(fatherGenitive("Λάζαρος")).toBe("Λαζάρου");
		expect(fatherGenitive("Κωνσταντίνος")).toBe("Κωνσταντίνου");
		expect(fatherGenitive("Δημήτριος")).toBe("Δημητρίου");
		expect(fatherGenitive("Σταύρος")).toBe("Σταύρου");
		// The learned genitive in every document (principal's answer): τοῦ Ἰωάννου, not τοῦ Ἰωάννη.
		expect(fatherGenitive("Ιωάννης")).toBe("Ἰωάννου");
		expect(fatherGenitive("Παναγιώτης")).toBe("Παναγιώτου");
		expect(fatherGenitive("Ζαχαρίας")).toBe("Ζαχαρίου");
		expect(fatherGenitive("Ανδρέας")).toBe("Ἀνδρέου");
		expect(fatherGenitive("Αριστείδης")).toBe("Ἀριστείδου");
		expect(fatherGenitive("Μιλτιάδης")).toBe("Μιλτιάδου");
		expect(fatherGenitive("Σωκράτης")).toBe("Σωκράτους");
		expect(fatherGenitive("Περικλής")).toBe("Περικλέους");
		expect(fatherGenitive("Γεώργιος")).toBe("Γεωργίου");
		expect(fatherGenitive("Αθανάσιος")).toBe("Ἀθανασίου");
		// The everyday -ης / -ας names keep their ending without ς.
		expect(fatherGenitive("Ηλίας")).toBe("Ἠλία");
		expect(fatherGenitive("Παντελής")).toBe("Παντελῆ");
		expect(fatherGenitive("Σωτήρης")).toBe("Σωτήρη");
		expect(fatherGenitive("Γιάννης")).toBe("Γιάννη");
		expect(fatherGenitive("Θωμάς")).toBe("Θωμᾶ");
		expect(fatherGenitive("ΙΩΑΝΝΗΣ")).toBe("ΙΩΑΝΝΟΥ");
		expect(fatherGenitive("ΑΡΙΣΤΕΙΔΗΣ")).toBe("ΑΡΙΣΤΕΙΔΟΥ");
		// A surname in -ίδης keeps the everyday genitive.
		expect(fatherGenitive("Υπαλληλίδης")).toBe("Ὑπαλληλίδη");
		expect(fatherGenitive("ΣΩΤΗΡΗΣ")).toBe("ΣΩΤΗΡΗ");
		expect(fatherGenitive("Παρασκευάς")).toBe("Παρασκευᾶ");
		expect(fatherGenitive("Χαράλαμπος")).toBe("Χαραλάμπους");
		// -ιος: a syllable of its own (Δημητρίου) or not (Στέλιου, an exception); ει is a diphthong.
		expect(fatherGenitive("Στέλιος")).toBe("Στέλιου");
		expect(fatherGenitive("Βασίλειος")).toBe("Βασιλείου");
		expect(fatherGenitive("Ευστάθιος")).toBe("Εὐσταθίου");
		expect(fatherGenitive("Ευάγγελος")).toBe("Εὐαγγέλου");
		expect(fatherGenitive("Ανάργυρος")).toBe("Ἀναργύρου");
		expect(fatherGenitive("Γεώργιος-Νικόλαος")).toBe("Γεωργίου-Νικολάου");
		expect(fatherGenitive("Δανιήλ")).toBe("Δανιήλ");
		expect(fatherGenitive("ΝΙΚΟΛΑΟΣ")).toBe("ΝΙΚΟΛΑΟΥ");
	});

	test("the department's article, the dates, the ministry and the bold marks", () => {
		expect(withGenitiveArticle("Λαϊκῆς Κιθάρας")).toBe("τῆς Λαϊκῆς Κιθάρας");
		expect(withGenitiveArticle("Μπουζουκιοῦ")).toBe("τοῦ Μπουζουκιοῦ");
		expect(withGenitiveArticle("Παραδοσιακῶν Μεμβρανοφώνων Κρουστῶν")).toBe("τῶν Παραδοσιακῶν Μεμβρανοφώνων Κρουστῶν");
		expect(examDateText("2025-10-16")).toBe("16η μηνὸς Ὀκτωβρίου 2025");
		expect(examDateText("")).toBe("");
		expect(ministryOf("2017-2018")).toBe("Πολιτισμοῦ καὶ Ἀθλητισμοῦ");
		expect(ministryOf("2025-2026")).toBe("Πολιτισμοῦ");
		expect(todayIso(new Date(Date.UTC(2026, 11, 31, 23, 30)))).toBe("2027-01-01");
		expect(boldSegments("στὸ **Δ΄ Ἔτος** τῆς")).toEqual([
			{ text: "στὸ ", bold: false },
			{ text: "Δ΄ Ἔτος", bold: true },
			{ text: " τῆς", bold: false },
		]);
	});

	test("edits are the fields that differ, and go back on top of the register's version", () => {
		const defaults = { name: "Α", rows: [{ year: "1", level: "Α΄" }] };
		const edited = { name: "Β", rows: [{ year: "1", level: "Α΄" }] };
		expect(editsOf(defaults, edited)).toEqual({ name: "Β" });
		expect(withEdits(defaults, { name: "Β" })).toEqual(edited);
	});

	test("the pupil's departments: Βυζαντινή first, Ευρωπαϊκή left out", () => {
		const departments = pupilDepartments(
			[
				enrollment("2024-2025", "Α' Έτος"),
				enrollment("2024-2025", "Α' Μέση", { class_id: 1, instrument_id: 2 }),
				enrollment("2024-2025", "Α' Μέση", { class_id: 2, instrument_id: 40 }),
			],
			{ 2: "Λαούτο" },
		);
		expect(departments).toEqual([
			{ class_id: 0, instrument_id: 0, label: "Βυζαντινή Μουσική" },
			{ class_id: 1, instrument_id: 2, label: "Λαούτο" },
		]);
	});
});

describe("Βεβαίωση σπουδών", () => {
	test("placed, then year by year, stopped before completing: as on the principal's certificate", () => {
		const { certificate, warnings } = buildStudyCertificate(
			study({
				enrollments: [
					enrollment("2017-2018", "Β' Έτος", { evaluation: 1 }),
					enrollment("2018-2019", "Γ' Έτος"),
					enrollment("2019-2020", "Δ' Έτος"),
					enrollment("2020-2021", "Δ' Έτος"),
					enrollment("2021-2022", "Δ' Έτος"),
				],
			}),
		);
		expect(certificate.title).toBe("ΒΕΒΑΙΩΣΙΣ");
		expect(certificate.date).toBe("2026-12-01");
		expect(certificate.name).toBe("Παῦλος Δοκιμαστικός");
		expect(certificate.father).toBe("Νικολάου");
		expect(certificate.gender).toBe("M");
		expect(certificate.text).toBe(
			"κατετάγη στὸ Β΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς κατόπιν τῶν κατατακτηρίων ἐξετάσεων ποὺ διενεργήθησαν στὴν Σχολὴ μας, σύμφωνα μὲ τὴν ὑπ’ ἀριθμ. ΥΠΠΟΑ/1234/6-10-2017 ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ καὶ Ἀθλητισμοῦ.",
		);
		expect(certificate.table_intro).toBe("Ἐν συνεχείᾳ φοίτησε στὴ Σχολὴ μας ὡς κάτωθι:");
		expect(certificate.rows.map((r) => `${r.year} ${r.level}`)).toEqual(["2017-2018 Β΄", "2018-2019 Γ΄", "2019-2020 Δ΄", "2020-2021 Δ΄", "2021-2022 Δ΄"]);
		expect(certificate.am).toBe("216");
		// Nothing says whether the last year was passed: no ending is assumed, the secretariat picks one.
		expect(certificate.closing).toBe("");
		expect(warnings.some((w) => w.includes("2021-2022") && w.includes("Τελευταία πρόταση"))).toBe(true);
	});

	test("the last line: «Προήχθη» names the next class, a pupil who stays keeps the same one, «Διέκοψε» did not complete", () => {
		const rows = [enrollment("2023-2024", "Γ' Έτος"), enrollment("2024-2025", "Δ' Έτος")];
		const closings = studyClosingsOf({
			classId: 0,
			instrumentId: 0,
			enrollments: rows,
			pupil: study({ enrollments: rows }).pupil,
			currentYear: "2026-2027",
		});
		expect(closings?.chosen).toBe("");
		expect(closings?.choices.map((c) => c.text)).toEqual(["Προήχθη στὸ Ε΄ ἔτος.", "Παραμένει στὸ Δ΄ ἔτος.", "Ὡστόσο δὲν περάτωσε τὸ Δ΄ ἔτος."]);

		const passed = [rows[0]!, enrollment("2024-2025", "Δ' Έτος", { pass: 1 })];
		expect(buildStudyCertificate(study({ enrollments: passed })).certificate.closing).toBe("Προήχθη στὸ Ε΄ ἔτος.");

		const stopped = buildStudyCertificate(study({ pupil: { stopped_year: "2024-2025" }, enrollments: rows }));
		expect(stopped.certificate.closing).toBe("Ὡστόσο δὲν περάτωσε τὸ Δ΄ ἔτος.");
	});

	test("a placement without the «Κατάταξη» mark is still one (first class above the start); a missing decision is a blank", () => {
		const { certificate, warnings } = buildStudyCertificate(
			study({ enrollments: [enrollment("2023-2024", "Γ' Έτος"), enrollment("2024-2025", "Δ' Έτος")] }),
		);
		expect(certificate.text).toContain("κατετάγη στὸ Γ΄ ἔτος");
		expect(certificate.text).toContain("ὑπ’ ἀριθμ. …………… ἀπόφαση τοῦ Ὑπουργείου Πολιτισμοῦ.");
		expect(warnings).toContain("Λείπει η υπουργική απόφαση των κατατακτηρίων του 2023-2024");
	});

	test("enrolled in the first class and still attending", () => {
		const { certificate } = buildStudyCertificate(
			study({ pupil: { stopped_year: "" }, enrollments: [enrollment("2025-2026", "Α' Έτος"), enrollment("2026-2027", "Β' Έτος")] }),
		);
		expect(certificate.text).toBe("ἐνεγράφη στὸ Α΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς τὸ σχολικὸ ἔτος 2025-2026.");
		expect(certificate.table_intro).toBe("Φοίτησε στὴ Σχολὴ μας ὡς κάτωθι:");
		expect(certificate.closing).toBe("Φοιτᾷ κανονικὰ κατὰ τὸ τρέχον σχολικὸ ἔτος 2026-2027.");
	});

	test("the last class completed; a pupil marked «Διέκοψε» did not complete even the running year", () => {
		const rows = [
			enrollment("2021-2022", "Α' Έτος"),
			enrollment("2022-2023", "Β' Έτος"),
			enrollment("2023-2024", "Γ' Έτος"),
			enrollment("2024-2025", "Δ' Έτος"),
			enrollment("2025-2026", "Ε' Έτος"),
		];
		expect(buildStudyCertificate(study({ enrollments: rows })).certificate.closing).toBe("Περάτωσε τὸ Ε΄ ἔτος.");
		const stopped = buildStudyCertificate(
			study({ pupil: { stopped_year: "2026-2027" }, enrollments: [...rows.slice(0, 4), enrollment("2026-2027", "Ε' Έτος")] }),
		);
		expect(stopped.certificate.closing).toBe("Ὡστόσο δὲν περάτωσε τὸ Ε΄ ἔτος.");
	});

	test("a traditional department: the instrument's genitive, «τάξη», a woman's article", () => {
		const { certificate } = buildStudyCertificate(
			study({
				classId: 1,
				instrumentId: 28,
				instrumentName: "Λαϊκή Κιθάρα",
				pupil: { first_name: "Ελένη", stopped_year: "" },
				enrollments: [
					enrollment("2024-2025", "Α' Προκαταρκτική", { class_id: 1, instrument_id: 28 }),
					enrollment("2025-2026", "Α' Κατωτέρα", { class_id: 1, instrument_id: 28 }),
					enrollment("2025-2026", "Β' Έτος"),
				],
			}),
		);
		expect(certificate.gender).toBe("F");
		expect(certificate.text).toBe("ἐνεγράφη στὴν Α΄ Προκαταρκτική τάξη τῆς Λαϊκῆς Κιθάρας τὸ σχολικὸ ἔτος 2024-2025.");
		expect(certificate.rows.map((r) => r.level)).toEqual(["Α΄ Προκαταρκτική", "Α΄ Κατωτέρα"]);
		expect(certificate.closing).toBe("");
		const closings = studyClosingsOf({
			classId: 1,
			instrumentId: 28,
			enrollments: [enrollment("2025-2026", "Α' Κατωτέρα", { class_id: 1, instrument_id: 28, pass: 1 })],
			pupil: study({ enrollments: [] }).pupil,
			currentYear: "2026-2027",
		});
		expect(closings?.chosen).toBe("promoted");
		expect(closings?.choices.map((c) => c.text)).toEqual([
			"Προήχθη στὴν Β΄ Κατωτέρα τάξη.",
			"Παραμένει στὴν Α΄ Κατωτέρα τάξη.",
			"Ὡστόσο δὲν περάτωσε τὴν Α΄ Κατωτέρα τάξη.",
		]);
	});

	test("a traditional diploma: «Α΄ τάξη Διπλώματος», never «Α΄ Διπλώματος τάξη»", () => {
		const diploma = (extra: Partial<CertificateEnrollment>) => ({ class_id: 1, instrument_id: 2, ...extra });
		const { certificate } = buildStudyCertificate(
			study({
				classId: 1,
				instrumentId: 2,
				instrumentName: "Λαούτο",
				enrollments: [enrollment("2024-2025", "Α' Διπλώματος", diploma({})), enrollment("2025-2026", "Β' Διπλώματος", diploma({}))],
			}),
		);
		expect(certificate.text).toBe("ἐνεγράφη στὴν Α΄ τάξη Διπλώματος τοῦ Λαούτου τὸ σχολικὸ ἔτος 2024-2025 ὡς κάτοχος Πτυχίου.");
		expect(certificate.closing).toBe("Περάτωσε τὴν Β΄ τάξη Διπλώματος.");
	});

	test("a transfer from another school names it", () => {
		const { certificate, warnings } = buildStudyCertificate(
			study({
				pupil: { transfer_year: "2024-2025", transfer_from: "Ωδείο Δοκιμή", stopped_year: "" },
				enrollments: [enrollment("2024-2025", "Γ' Έτος"), enrollment("2025-2026", "Δ' Έτος")],
			}),
		);
		expect(certificate.text).toBe("μετεγγράφη ἐκ «Ωδείο Δοκιμή» στὸ Γ΄ ἔτος τῆς Βυζαντινῆς Μουσικῆς τὸ σχολικὸ ἔτος 2024-2025.");
		expect(warnings).toContain("Ελέγξτε τη διατύπωση της μετεγγραφής");
	});

	test("one school year (the enrollment certificate): a diploma year «ὡς κάτοχος Πτυχίου», no table", () => {
		const input = study({
			variant: "year",
			year: "2022-2023",
			enrollments: [enrollment("2019-2020", "Ε' Έτος"), enrollment("2020-2021", "Α' Έτος Διπλώματος"), enrollment("2022-2023", "Α' Έτος Διπλώματος")],
		});
		expect(studyYears(input)).toEqual(["2022-2023", "2020-2021", "2019-2020"]);
		const { certificate } = buildStudyCertificate(input);
		expect(certificate.text).toBe(
			"ἐνεγράφη διὰ τὸ Σχολικὸν Ἔτος 2022-2023 εἰς Α΄ Τάξη Διπλώματος εἰς τὴν «Σχολὴν Βυζαντινῆς καὶ Παραδοσιακῆς Μουσικῆς τοῦ Ἱεροῦ Ναοῦ Μεταμορφώσεως τοῦ Σωτῆρος ὁμωνύμου Δήμου», ὡς κάτοχος Πτυχίου Βυζαντινῆς Μουσικῆς.",
		);
		expect(certificate.rows).toEqual([]);
		expect(certificate.table_intro).toBe("");
		expect(certificate.closing).toBe("");
	});

	test("no enrollment with a class: an empty text and a warning", () => {
		const { certificate, warnings } = buildStudyCertificate(study({ enrollments: [enrollment("2026-2027", "", { evaluation: 1 })] }));
		expect(certificate.text).toBe("");
		expect(certificate.rows).toEqual([]);
		expect(warnings.some((w) => w.startsWith("Δεν βρέθηκαν εγγραφές"))).toBe(true);
	});
});

describe("Βεβαίωση κατάταξης", () => {
	const placement = (over: Partial<Parameters<typeof buildPlacementCertificate>[0]> = {}) =>
		buildPlacementCertificate({
			schoolYear: "2025-2026",
			classId: 0,
			instrumentId: 0,
			instrumentName: "Βυζαντινή Μουσική",
			classYear: "Δ' Έτος",
			pupil: { first_name: "Ιωάννης", last_name: "Δοκιμαστικός", fathers_name: "Λάζαρος" },
			examDate: "2025-10-16",
			decision: "430968/06.10.2025",
			today: "2026-12-01",
			...over,
		});

	test("Βυζαντινή: the class in bold, dated the day of the exams", () => {
		const { certificate, warnings } = placement();
		expect(certificate).toEqual({
			date: "2025-10-16",
			title: "ΒΕΒΑΙΩΣΗ ΚΑΤΑΤΑΞΗΣ",
			gender: "M",
			name: "Ἰωάννης Δοκιμαστικός",
			father: "Λαζάρου",
			exam_date: "2025-10-16",
			decision: "430968/06.10.2025",
			ministry: "Πολιτισμοῦ",
			placed: "στὸ **Δ΄ Ἔτος** τῆς Βυζαντινῆς Μουσικῆς",
		});
		expect(warnings).toEqual([]);
	});

	test("a traditional department; no exam date or decision yet: today's date and warnings", () => {
		const { certificate, warnings } = placement({
			classId: 1,
			instrumentId: 44,
			instrumentName: "Ελληνικό Παραδοσιακό Τραγούδι",
			classYear: "Β' Μέση",
			pupil: { first_name: "Μαρία", last_name: "Δοκιμαστική", fathers_name: "Κωνσταντίνος" },
			examDate: "",
			decision: "",
		});
		expect(certificate.gender).toBe("F");
		expect(certificate.father).toBe("Κωνσταντίνου");
		expect(certificate.date).toBe("2026-12-01");
		expect(certificate.placed).toBe("στὴν **Β΄ Μέση** τάξη τοῦ Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ");
		expect(warnings).toContain("Ορίστε την ημερομηνία των κατατακτηρίων εξετάσεων");
		expect(warnings).toContain("Λείπει η υπουργική απόφαση των κατατακτηρίων του 2025-2026");
	});

	test("a traditional diploma class: «στὴν **Α΄ τάξη Διπλώματος**»", () => {
		const { certificate } = placement({ classId: 1, instrumentId: 2, instrumentName: "Λαούτο", classYear: "Α' Διπλώματος" });
		expect(certificate.placed).toBe("στὴν **Α΄ τάξη Διπλώματος** τοῦ Λαούτου");
	});

	test("the placements in a pupil's history: marked, or a first class above the start (never a diploma year)", () => {
		const found = pupilPlacements({ transfer_year: "" }, [
			enrollment("2023-2024", "Γ' Έτος"),
			enrollment("2024-2025", "Δ' Έτος"),
			enrollment("2025-2026", "Β' Μέση", { class_id: 1, instrument_id: 2, evaluation: 1 }),
			enrollment("2025-2026", "Α' Διπλώματος", { class_id: 1, instrument_id: 3 }),
			enrollment("2026-2027", "", { class_id: 1, instrument_id: 4, evaluation: 1 }),
		]);
		expect(found).toEqual([
			{ registration_year: "2023-2024", class_id: 0, instrument_id: 0, class_year: "Γ' Έτος", flagged: false },
			{ registration_year: "2025-2026", class_id: 1, instrument_id: 2, class_year: "Β' Μέση", flagged: true },
		]);
		// A transfer is not a placement.
		expect(pupilPlacements({ transfer_year: "2023-2024" }, [enrollment("2023-2024", "Γ' Έτος")])).toEqual([]);
	});
});
