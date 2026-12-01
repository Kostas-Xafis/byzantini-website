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
	type MinutesCandidate,
} from "@lib/documents/minutes";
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
