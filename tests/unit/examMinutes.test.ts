/**
 * «Πρακτικά» of the exams (lib/documents/minutes.ts): the heading, the accusative of the committee's names, the
 * department's title, the assembled text, a new Πρακτικό's defaults and the page split. Made-up names only.
 */
import {
	accusativeName,
	capitals,
	committeeLines,
	committeeName,
	departmentTitle,
	entryName,
	examDateParts,
	legalRuns,
	memberAccusative,
	memberRole,
	minutesHeading,
	minutesTitle,
	newMinutes,
	openingRuns,
	pageRows,
	plainText,
	representativeRuns,
	rowsThatFit,
	sortEntries,
	toMonotonic,
	headingYear,
	instrumentColumn,
	placedClassLabel,
	placementCommitteeLines,
	placementGroupHeading,
	placementHeading,
	placementMemberRole,
	placementOpeningRuns,
	placementSchool,
	placementSectionLine,
	placementVerdict,
	sectionLetter,
	signedName,
	type MinutesCandidate,
} from "@lib/documents/minutes";
import { z_MinutesSave } from "@lib/api/schemas";
import { DEPARTMENT_GENITIVE } from "@lib/examSheets/text";
import { describe, expect, test } from "bun:test";

describe("names", () => {
	test("the accusative of the committee list", () => {
		expect(accusativeName("Παπαδάκης Σταμάτιος")).toBe("Παπαδάκη Σταμάτιο");
		expect(accusativeName("Λυμπερόπουλος Νικόλας")).toBe("Λυμπερόπουλο Νικόλα");
		expect(accusativeName("Μαυρίδης Ιωάννης")).toBe("Μαυρίδη Ιωάννη");
		expect(accusativeName("Μαργαρίτης Θωμάς")).toBe("Μαργαρίτη Θωμά");
		// Women's names and «-ων» stay as they are.
		expect(accusativeName("Κωνσταντινίδου Ελένη")).toBe("Κωνσταντινίδου Ελένη");
		expect(accusativeName("Ζαχαρίου Μαρία")).toBe("Ζαχαρίου Μαρία");
		expect(accusativeName("Φραγκιαδάκης Σπυρίδων")).toBe("Φραγκιαδάκη Σπυρίδων");
		// Capitals and a double surname.
		expect(accusativeName("ΠΕΤΡΙΔΗΣ ΑΓΓΕΛΟΣ")).toBe("ΠΕΤΡΙΔΗ ΑΓΓΕΛΟ");
		expect(accusativeName("Ρήγας-Δρόσος Κλεάνθης")).toBe("Ρήγα-Δρόσο Κλεάνθη");
	});

	test("a typed accusative wins over the guess", () => {
		expect(memberAccusative({ name: "Φραγκιαδάκης Σπυρίδων", name_acc: "" })).toBe("Φραγκιαδάκη Σπυρίδων");
		expect(memberAccusative({ name: "Φραγκιαδάκης Σπυρίδων", name_acc: "Φραγκιαδάκη Σπυρίδωνα" })).toBe("Φραγκιαδάκη Σπυρίδωνα");
	});

	test("a teacher's register name becomes «Επώνυμο Όνομα», without the title", () => {
		expect(committeeName("π. Ανδρέας Μιχαηλίδης")).toBe("Μιχαηλίδης Ανδρέας");
		expect(committeeName("π.  Ανδρέας  Μιχαηλίδης")).toBe("Μιχαηλίδης Ανδρέας");
		expect(committeeName("Ευτυχία Λαμπράκη")).toBe("Λαμπράκη Ευτυχία");
		expect(committeeName("Μάρκος Ηλίας Σταυρίδης")).toBe("Σταυρίδης Μάρκος Ηλίας");
		expect(committeeName("Σταυρίδης")).toBe("Σταυρίδης");
	});

	test("the candidates' name order", () => {
		const entry = { first_name: "Ορέστης", last_name: "Βλαχάκης" };
		expect(entryName(entry, "first_last")).toBe("Ορέστης Βλαχάκης");
		expect(entryName(entry, "last_first")).toBe("Βλαχάκης Ορέστης");
	});
});

describe("text", () => {
	test("monotonic and capitals", () => {
		expect(toMonotonic("Κλαρίνου")).toBe("Κλαρίνου");
		expect(toMonotonic("Οὐτιοῦ")).toBe("Ουτιού");
		expect(toMonotonic("Λύρας Θράκης καὶ Μακεδονίας")).toBe("Λύρας Θράκης και Μακεδονίας");
		expect(toMonotonic("Νέι")).toBe("Νέι");
		expect(toMonotonic("Ἑλληνικοῦ Παραδοσιακοῦ Τραγουδιοῦ")).toBe("Ελληνικού Παραδοσιακού Τραγουδιού");
		expect(capitals("Παραδοσιακού Κλαρίνου")).toBe("ΠΑΡΑΔΟΣΙΑΚΟΥ ΚΛΑΡΙΝΟΥ");
		expect(capitals("Μαΐου")).toBe("ΜΑΪΟΥ");
	});

	test("the department as the text names it", () => {
		expect(departmentTitle("byz")).toBe("Βυζαντινής Μουσικής");
		expect(departmentTitle("par-14", "Κλαρίνο")).toBe("Παραδοσιακού Κλαρίνου");
		expect(departmentTitle("par-44", "Τραγούδι")).toBe("Ελληνικού Παραδοσιακού Τραγουδιού");
		expect(departmentTitle("par-999", "Γκάιντα")).toBe("Παραδοσιακού Γκάιντα");
		expect(memberRole("Βυζαντινής Μουσικής", "M")).toBe("Καθηγητή Βυζαντινής Μουσικής, ως μέλος");
		expect(memberRole("Παραδοσιακού Κλαρίνου", "F")).toBe("Καθηγήτρια Παραδοσιακού Κλαρίνου, ως μέλος");
	});

	test("the heading follows the titles listed", () => {
		expect(minutesTitle([{ exam: "ptyxio" }, { exam: "diploma" }])).toBe("ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ – ΔΙΠΛΩΜΑΤΙΚΩΝ");
		expect(minutesTitle([{ exam: "ptyxio" }])).toBe("ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ");
		expect(minutesTitle([{ exam: "diploma" }])).toBe("ΠΡΑΚΤΙΚΟ ΔΙΠΛΩΜΑΤΙΚΩΝ");
		expect(minutesTitle([])).toBe("ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ – ΔΙΠΛΩΜΑΤΙΚΩΝ");
		const heading = minutesHeading({
			entries: [{ exam: "ptyxio" }] as never,
			department_title: "Παραδοσιακού Κλαρίνου",
			school_year: "2025-2026",
			exam_date: "2026-06-25",
		});
		expect(heading.lines).toEqual(["ΠΡΑΚΤΙΚΟ ΠΤΥΧΙΑΚΩΝ", "ΑΠΟΛΥΤΗΡΙΩΝ ΕΞΕΤΑΣΕΩΝ", "ΠΑΡΑΔΟΣΙΑΚΟΥ ΚΛΑΡΙΝΟΥ"]);
		expect(heading.schoolYear).toBe("ΣΧΟΛΙΚΟΥ ΕΤΟΥΣ: 2026");
		expect(heading.month).toBe("ΜΗΝΟΣ: ΙΟΥΝΙΟΥ");
	});

	test("the opening paragraph: Βυζαντινή names the school, a traditional instrument its department", () => {
		expect(examDateParts("2026-06-18")).toEqual({ day: 18, month: "Ιουνίου", year: 2026 });
		expect(examDateParts("18/06/2026")).toBeNull();
		const byz = openingRuns({
			department: "byz",
			department_title: "Βυζαντινής Μουσικής",
			exam_date: "2026-06-18",
			exam_time: "18:00",
			decision: "100/01.06.2026",
		});
		expect(plainText(byz)).toBe(
			"Στην Μεταμόρφωση σήμερα 18η Ιουνίου 2026 και ώρα 18:00 στην αίθουσα της Σχολής Βυζαντινής Μουσικής του Ιερού Καθεδρικού Ναού Μεταμορφώσεως του Σωτήρος Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Απολυτηρίων Εξετάσεων για την ως άνω Σχολή που ορίστηκε με την υπ’ αριθμ. πρωτ. 100/01.06.2026 απόφαση του Υπουργείου Πολιτισμού από τους:",
		);
		expect(byz.find((r) => r.text === "η")?.sup).toBe(true);
		const par = openingRuns({ department: "par-14", department_title: "Παραδοσιακού Κλαρίνου", exam_date: "", exam_time: "", decision: "" });
		const text = plainText(par);
		expect(text).toContain("Εξετάσεων Παραδοσιακού Κλαρίνου που ορίστηκε");
		expect(par.filter((r) => r.blank)).toHaveLength(3);
	});

	test("committee, representative and law", () => {
		const lines = committeeLines([
			{ teacher_id: 1, name: "Παπαδάκης Σταμάτιος", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" },
			{ teacher_id: null, name: "Κωνσταντινίδου Ελένη", name_acc: "", role: "Διδάσκουσα Νέι, ως μέλος" },
		]).map(plainText);
		expect(lines).toEqual(["α) Παπαδάκη Σταμάτιο: Διευθυντή της Σχολής, ως Πρόεδρο", "β) Κωνσταντινίδου Ελένη: Διδάσκουσα Νέι, ως μέλος"]);
		expect(plainText(representativeRuns({ name: "Ζαχαρίου Μαρία", gender: "F" }))).toBe(
			"Ως εκπρόσωπος του ΥΠ.ΠΟ. παρέστη η Ζαχαρίου Μαρία, Υπάλληλος του Υπουργείου.",
		);
		expect(plainText(representativeRuns({ name: "Μαυρίδης Ιωάννης", gender: "M" }))).toContain("παρέστη ο Μαυρίδης Ιωάννης,");
		expect(plainText(legalRuns("byz"))).toContain(
			"Β.Δ. της 11.11.1957 (ΦΕΚ 229/τΑ/11.11.1957) «Περί κυρώσεως του εσωτερικού κανονισμού του Ωδείου Θεσσαλονίκης» έκρινε",
		);
		expect(legalRuns("byz")[1]?.italic).toBe(true);
		expect(plainText(legalRuns("par-14"))).toContain(
			"άρθρου 10 της υπ' αριθμ. 7275/10-1-2022 (ΦΕΚ 77/Β/17-1-2022) Υπουργικής Απόφασης «Προϋποθέσεις λειτουργίας Σχολών Παραδοσιακής Μουσικής» έκρινε",
		);
	});
});

describe("a new Πρακτικό", () => {
	const candidate = (pupil_id: number, department: string, exam: "ptyxio" | "diploma", last_name: string): MinutesCandidate => ({
		pupil_id,
		department,
		exam,
		first_name: "Όνομα",
		last_name,
		father: "Πατέρας",
		title: exam === "ptyxio" ? "ΠΤΥΧΙΟ" : "ΔΙΠΛΩΜΑ",
		flagged: true,
	});
	const candidates = [
		candidate(1, "byz", "diploma", "Αλφάκης"),
		candidate(2, "byz", "ptyxio", "Ζητάκης"),
		candidate(3, "byz", "ptyxio", "Βητάκης"),
		candidate(4, "par-14", "ptyxio", "Γαμμάκης"),
	];

	test("the principal presides, the department's free candidates are listed (πτυχία first, by surname)", () => {
		const doc = newMinutes({
			kind: "final",
			schoolYear: "2025-2026",
			department: "byz",
			director: { id: 7, fullname: "π. Ανδρέας Μιχαηλίδης" },
			candidates,
			taken: new Set(["3:ptyxio"]),
		});
		expect(doc.committee).toEqual([{ teacher_id: 7, name: "Μιχαηλίδης Ανδρέας", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" }]);
		expect(doc.entries.map((e) => e.pupil_id)).toEqual([2, 1]);
		expect(doc.entries[0]).toMatchObject({ title: "ΠΤΥΧΙΟ", grade: "" });
		expect(doc.name_order).toBe("first_last");
		expect(doc.department_title).toBe("Βυζαντινής Μουσικής");
		expect(doc.representative).toEqual({ name: "", gender: "F" });
	});

	test("a traditional department; the previous Πρακτικό gives the decision, time and representative", () => {
		const doc = newMinutes({
			kind: "final",
			schoolYear: "2025-2026",
			department: "par-14",
			instrumentName: "Κλαρίνο",
			previous: { decision: "100/01.06.2026", exam_time: "18:00", representative: { name: "Ζαχαρίου Μαρία", gender: "F" } },
			candidates,
		});
		expect(doc.committee[0]).toMatchObject({ teacher_id: null, name: "" });
		expect(doc.entries.map((e) => e.pupil_id)).toEqual([4]);
		expect(doc.name_order).toBe("last_first");
		expect(doc.department_title).toBe("Παραδοσιακού Κλαρίνου");
		expect([doc.decision, doc.exam_time, doc.representative.name]).toEqual(["100/01.06.2026", "18:00", "Ζαχαρίου Μαρία"]);
	});

	test("sortEntries keeps Πτυχία before Διπλώματα", () => {
		const sorted = sortEntries(candidates.map((c) => ({ ...c })));
		expect(sorted.map((c) => c.exam)).toEqual(["ptyxio", "ptyxio", "ptyxio", "diploma"]);
		expect(sorted.map((c) => c.last_name).slice(0, 3)).toEqual(["Βητάκης", "Γαμμάκης", "Ζητάκης"]);
	});
});

describe("pages", () => {
	test("rowsThatFit: everything fits, a row crosses the footer, or only the signatures do", () => {
		expect(rowsThatFit([100, 130, 160], 400, 500)).toBeNull();
		expect(rowsThatFit([100, 130, 160], null, 500)).toBeNull();
		// Row 3 crosses the limit: two rows stay.
		expect(rowsThatFit([400, 450, 510, 560], null, 500)).toBe(2);
		// The rows fit, the signatures do not: the last two rows go with them.
		expect(rowsThatFit([100, 130, 160, 190], 620, 500)).toBe(2);
		expect(rowsThatFit([100], 620, 500)).toBe(0);
		// No room even for the first row.
		expect(rowsThatFit([520], null, 500)).toBe(0);
	});

	test("pageRows slices the rows by the start of every page", () => {
		const rows = [1, 2, 3, 4, 5, 6];
		expect(pageRows(rows, [0])).toEqual([[1, 2, 3, 4, 5, 6]]);
		expect(pageRows(rows, [0, 3])).toEqual([
			[1, 2, 3],
			[4, 5, 6],
		]);
		expect(pageRows(rows, [0, 6])).toEqual([[1, 2, 3, 4, 5, 6], []]);
	});
});

describe("«Πρακτικό κατατακτηρίων εξετάσεων»", () => {
	const VIOLI = "Σχολή Παραδοσιακής Μουσικής – Τμήμα Οργάνων πανελληνίου και ευρύτερου ανατολικού ρεπερτορίου (Χορδόφωνα: Βιολί)";

	test("the school examined for, per department", () => {
		expect(placementSchool("byz")).toBe("Σχολή Βυζαντινής Μουσικής");
		expect(placementSchool("par-44", "Παραδοσιακό Τραγούδι")).toBe("Σχολή Παραδοσιακής Μουσικής – Τμήμα Τραγουδιού");
		expect(placementSchool("par-12", "Βιολί")).toBe(VIOLI);
		expect(placementSchool("par-5", "Πανδουρίδα - Ταμπουράς")).toContain("(Χορδόφωνα: Ταμπουράς)");
		expect(placementSchool("par-14", "Κλαρίνο")).toContain("(Αερόφωνα: Κλαρίνο)");
		expect(placementSchool("par-20", "Παραδοσιακά μεμβρανόφωνα κρουστά")).toContain("(Μεμβρανόφωνα: Κρουστά)");
		expect(instrumentColumn("byz")).toBe("");
		expect(instrumentColumn("par-44", "Παραδοσιακό Τραγούδι")).toBe("");
		expect(instrumentColumn("par-1", "Ούτι")).toBe("Ούτι");
	});

	test("the heading: the group in capitals, the year of the exam day", () => {
		expect(placementGroupHeading("Σχολή Βυζαντινής Μουσικής")).toBe("ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ");
		expect(placementGroupHeading("Σχολή Παραδοσιακής Μουσικής – Τμήμα Τραγουδιού")).toBe("ΠΑΡΑΔΟΣΙΑΚΗΣ ΜΟΥΣΙΚΗΣ – ΤΜΗΜΑ ΤΡΑΓΟΥΔΙΟΥ");
		expect(placementGroupHeading(VIOLI)).toBe("ΠΑΡΑΔΟΣΙΑΚΗΣ ΜΟΥΣΙΚΗΣ – ΤΜΗΜΑ ΟΡΓΑΝΩΝ ΠΑΝΕΛΛΗΝΙΟΥ ΚΑΙ ΕΥΡΥΤΕΡΟΥ ΑΝΑΤΟΛΙΚΟΥ ΡΕΠΕΡΤΟΡΙΟΥ");
		const heading = placementHeading({ department_title: VIOLI, school_year: "2026-2027", exam_date: "2026-10-16" });
		expect(heading.lines[0]).toBe("ΠΡΑΚΤΙΚΟ ΚΑΤΑΤΑΚΤΗΡΙΩΝ ΕΞΕΤΑΣΕΩΝ");
		expect([heading.schoolYear, heading.month]).toEqual(["ΣΧΟΛΙΚΟΥ ΕΤΟΥΣ: 2026", "ΜΗΝΟΣ: ΟΚΤΩΒΡΙΟΥ"]);
		// Without a date: October of the school year's first year; the June exams, its second.
		expect(headingYear("2026-2027", "", "placement")).toBe("2026");
		expect(headingYear("2025-2026")).toBe("2026");
		expect(headingYear("2025-2026", "2026-06-18")).toBe("2026");
	});

	test("the opening paragraph, the committee block and the verdict", () => {
		const opening = plainText(
			placementOpeningRuns({ department_title: "Σχολή Βυζαντινής Μουσικής", exam_date: "2026-10-15", exam_time: "16:00", decision: "100/07.10.2026" }),
		);
		expect(opening).toBe(
			"Στην Μεταμόρφωση σήμερα 15η Οκτωβρίου 2026 και ώρα 16:00 στην αίθουσα της “Σχολής Βυζαντινής και Παραδοσιακής Μουσικής του Ιερού Ναού Μεταμορφώσεως του Σωτήρος” Δήμου Μεταμορφώσεως Αττικής που βρίσκεται επί των οδών Χλόης 28 και Οδυσσέως, συγκεντρώθηκε η Επιτροπή των Κατατακτηρίων Εξετάσεων για την Σχολή Βυζαντινής Μουσικής που ορίστηκε με την υπ’ αριθμ. πρωτ. 100/07.10.2026 απόφαση του Υπουργείου Πολιτισμού από τους:",
		);
		expect(placementSectionLine({ section: "Α", department_title: "Σχολή Βυζαντινής Μουσικής" })).toBe("Α. Σχολή Βυζαντινής Μουσικής");
		expect(placementSectionLine({ section: "Γ", department_title: VIOLI })).toBe(`Γ. ${VIOLI}.`);
		expect(placementSectionLine({ section: "", department_title: "Σχολή Βυζαντινής Μουσικής" })).toBe("Σχολή Βυζαντινής Μουσικής");
		const lines = placementCommitteeLines([
			{ teacher_id: 1, name: "π. Ανδρέας Μιχαηλίδης", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" },
			{ teacher_id: null, name: "Ευτυχία Λαμπράκη", name_acc: "", role: "Καθηγήτρια Παραδοσιακού Βιολιού," },
			{ teacher_id: null, name: "Ορέστης Βλαχάκης", name_acc: "", role: "Καθηγητή Σύνθεσης" },
		]).map(plainText);
		expect(lines).toEqual([
			"α) π. Ανδρέα Μιχαηλίδη, Διευθυντή της Σχολής, ως Πρόεδρο,",
			"β) Ευτυχία Λαμπράκη, Καθηγήτρια Παραδοσιακού Βιολιού,",
			"γ) Ορέστη Βλαχάκη, Καθηγητή Σύνθεσης.",
		]);
		expect(placementVerdict("byz")).toContain("στο Πρακτικό και Θεωρητικό μέρος της Βυζαντινής Μουσικής έκρινε");
		expect(placementVerdict("par-12")).toBe("Η ανωτέρω επιτροπή, αφού εξέτασε τους υποψηφίους σπουδαστές έκρινε την κατάταξή τους ως ακολούθως:");
	});

	test("names, roles, classes and the committee letter", () => {
		expect(signedName("π.  Ανδρέας   Μιχαηλίδης")).toBe("π. Ανδρέας Μιχαηλίδης");
		expect(placementMemberRole("byz", "M")).toBe("Καθηγητή Βυζαντινής Μουσικής");
		expect(placementMemberRole("par-12", "F", "Βιολί")).toBe("Καθηγήτρια Παραδοσιακού Βιολιού");
		// As the October 2026 files write the roles.
		expect(placementMemberRole("par-44", "M", "Παραδοσιακό Τραγούδι")).toBe("Καθηγητή Παραδοσιακού Τραγουδιού");
		expect(placementMemberRole("par-1", "M", "Ούτι")).toBe("Καθηγητή Ουτίου");
		expect(placementMemberRole("par-5", "M", "Πανδουρίδα - Ταμπουράς")).toBe("Καθηγητή Ταμπουρά");
		expect(placementMemberRole("par-6", "M", "Μαντολίνο")).toBe("Καθηγητή Μαντολίνου");
		expect(placedClassLabel(0, "Ε' Έτος")).toBe("Ε έτος");
		expect(placedClassLabel(0, "Α' Έτος Διπλώματος")).toBe("Α έτος Διπλώματος");
		expect(placedClassLabel(1, "Α' Ανωτέρα")).toBe("Α΄ Ανωτέρα");
		const others = [
			{ section: "Α", department_title: "Σχολή Βυζαντινής Μουσικής", exam_date: "2026-10-15" },
			{ section: "Β", department_title: "Σχολή Παραδοσιακής Μουσικής – Τμήμα Τραγουδιού", exam_date: "2026-10-15" },
			{ section: "Γ", department_title: VIOLI, exam_date: "2026-10-16" },
		];
		expect(sectionLetter([], "Σχολή Βυζαντινής Μουσικής", "2026-10-15")).toBe("Α");
		// Ούτι on Βιολί's day joins its «Γ»; Ταμπουράς, same group on another day, takes the next free letter.
		expect(sectionLetter(others, VIOLI.replace("Βιολί", "Ούτι"), "2026-10-16")).toBe("Γ");
		expect(sectionLetter(others, VIOLI.replace("Βιολί", "Ταμπουράς"), "2026-10-15")).toBe("Δ");
		expect(sectionLetter(others, VIOLI.replace("Βιολί", "Ταμπουράς"), "")).toBe("Δ");
	});

	test("a new Πρακτικό: the marked placements of the department, the year's day and decision", () => {
		const placed = (pupil_id: number, last_name: string, flagged: boolean, department = "par-12"): MinutesCandidate => ({
			pupil_id,
			department,
			exam: "",
			first_name: "Όνομα",
			last_name,
			father: "Πατέρας",
			title: "Α΄ Ανωτέρα",
			flagged,
		});
		const doc = newMinutes({
			kind: "placement",
			schoolYear: "2026-2027",
			department: "par-12",
			instrumentName: "Βιολί",
			director: { id: 7, fullname: "π. Ανδρέας Μιχαηλίδης" },
			examDate: "2026-10-16",
			decision: "100/07.10.2026",
			previous: { decision: "999/01.06.2026", exam_time: "18:00", representative: { name: "Μαρία Ζαχαρίου", gender: "F" } },
			others: [{ section: "Α", department_title: "Σχολή Βυζαντινής Μουσικής", exam_date: "2026-10-15" }],
			candidates: [placed(1, "Ζητάκης", true), placed(2, "Αλφάκης", true), placed(3, "Βητάκης", false), placed(4, "Γαμμάκης", true, "byz")],
		});
		expect(doc.committee[0]).toEqual({ teacher_id: 7, name: "π. Ανδρέας Μιχαηλίδης", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" });
		expect(doc.entries.map((e) => e.pupil_id)).toEqual([2, 1]);
		expect(doc.entries[0]).toMatchObject({ title: "Α΄ Ανωτέρα", exam: "", grade: "" });
		expect([doc.exam_date, doc.decision, doc.exam_time]).toEqual(["2026-10-16", "100/07.10.2026", "18:00"]);
		expect([doc.department_title, doc.section, doc.instrument]).toEqual([VIOLI, "Β", "Βιολί"]);
	});
});

describe("every department's default Πρακτικό can be saved", () => {
	/** The register's traditional instruments (instruments.id → name), plus a long made-up one. */
	const INSTRUMENTS: Record<number, string> = {
		1: "Ούτι",
		2: "Λαούτο",
		3: "Πολίτικο Λαούτο",
		4: "Πανδουρίδα - Ταμπούρ",
		5: "Πανδουρίδα - Ταμπουράς",
		6: "Μαντολίνο",
		7: "Σαντούρι",
		8: "Τσίμπαλο",
		9: "Κανονάκι",
		10: "Πολίτικη Λύρα",
		11: "Βιολοντσέλο",
		12: "Βιολί",
		13: "Νέι",
		14: "Κλαρίνο",
		15: "Φλογέρα - Σουραύλι",
		16: "Σύριγγα Πανός (μουσκάλι)",
		17: "Τρομπέτα",
		18: "Σαξόφωνο",
		19: "Τρομπόνι",
		20: "Παραδοσιακά μεμβρανόφωνα κρουστά",
		21: "Κρητική λύρα",
		22: "Ποντιακή λύρα",
		23: "Λύρα Ανατολικού Αιγαίου",
		24: "Λύρα Θράκης και Μακεδονίας",
		26: "Ζουρνάς",
		27: "Μπουζούκι",
		28: "Λαϊκή κιθάρα",
		44: "Παραδοσιακό Τραγούδι",
		49: "Ακκορντεόν",
		50: "Άσκαυλος",
		999: "Ένα πολύ μεγάλο όνομα οργάνου που δεν υπάρχει στο Μητρώο",
	};
	const departments = ["byz", ...new Set([...Object.keys(INSTRUMENTS), ...Object.keys(DEPARTMENT_GENITIVE)].map((id) => `par-${id}`))];

	for (const kind of ["final", "placement"] as const)
		test(kind, () => {
			for (const department of departments) {
				const name = INSTRUMENTS[Number(department.slice(4))] ?? "";
				const doc = newMinutes({ kind, schoolYear: "2026-2027", department, instrumentName: name, candidates: [] });
				const parsed = z_MinutesSave.safeParse({ id: null, ...doc });
				expect(parsed.success ? "" : `${department}: ${JSON.stringify(parsed.error.issues)}`).toBe("");
			}
		});
});
