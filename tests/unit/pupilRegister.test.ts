import { describe, expect, test } from "bun:test";
import {
	EMPTY_FILTERS,
	REGISTER_COLUMNS,
	buildRegisterRows,
	cellLines,
	columnWidths,
	columnsFromParam,
	columnsParam,
	departmentOptions,
	describeFilters,
	filterRegister,
	filtersFromParams,
	filtersToParams,
	firstYearOptions,
	formatDate,
	splitPages,
	withoutAm,
	withoutEnrollment,
	type RegisterEnrollmentInput,
	type RegisterFilters,
	type RegisterPupilInput,
} from "@lib/pupils/register";

// Made-up pupils and teachers (never the school's data).
const INSTRUMENTS = { 2: "Λαούτο", 44: "Παραδοσιακό Τραγούδι", 33: "Πιάνο" };
const TEACHERS = { 7: "Ανδρέας Δοκιμαστικός", 8: "π. Γεώργιος Υποθετικός" };
const CURRENT = "2026-2027";

/** 00:00 UTC of a day (the backfill's birth dates are 1 January UTC). */
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

let nextId = 1;
const pupil = (extra: Partial<RegisterPupilInput> = {}): RegisterPupilInput => ({
	id: nextId++,
	am: null,
	orphan_code: "",
	first_name: "Ιωάννης",
	last_name: "Παραδειγματικός",
	fathers_name: "Νικόλαος",
	birth_date: day("2001-01-01"),
	road: "",
	number: 0,
	tk: 0,
	region: "",
	telephone: "-",
	cellphone: "",
	email: "",
	stopped_year: "",
	transfer_year: "",
	transfer_from: "",
	...extra,
});

const enrollment = (
	pupil_id: number,
	registration_year: string,
	class_year: string,
	extra: Partial<RegisterEnrollmentInput> = {},
): RegisterEnrollmentInput => ({
	pupil_id,
	registration_year,
	class_id: 0,
	class_year,
	instrument_id: 0,
	teacher_id: 7,
	evaluation: 0,
	date: day(`${registration_year.slice(0, 4)}-09-15`),
	...extra,
});

const build = (pupils: RegisterPupilInput[], enrollments: RegisterEnrollmentInput[]) =>
	buildRegisterRows({ pupils, enrollments, instruments: INSTRUMENTS, teachers: TEACHERS, currentYear: CURRENT });

const filters = (extra: Partial<RegisterFilters>): RegisterFilters => ({ ...EMPTY_FILTERS, ...extra });

describe("buildRegisterRows", () => {
	const finished = pupil({ am: 3, first_name: "Μαρία", last_name: "Υποθετική", road: "Οδός Δοκιμής", number: 12, tk: 14452, region: "Πόλη" });
	const active = pupil({ am: 1, cellphone: "6900000001", telephone: "2100000001", email: "test@example.com" });
	const stopped = pupil({ am: 2, last_name: "Δοκιμαστικός", stopped_year: "2019-2020" });
	const transfer = pupil({ am: 5, last_name: "Μετακομισμένος", transfer_year: "2024-2025", transfer_from: "Ωδείο Δοκιμής" });
	const orphan = pupil({ am: null, orphan_code: "000-Ο1", last_name: "Χωρίςαμ" });
	const never = pupil({ am: 4, last_name: "Ανεγγραφος", birth_date: 0 });
	const rows = build(
		[finished, active, stopped, transfer, orphan, never],
		[
			enrollment(finished.id, "2020-2021", "Α' Έτος", { date: day("2020-10-02") }),
			enrollment(finished.id, "2024-2025", "Ε' Έτος", { teacher_id: 8 }),
			enrollment(finished.id, "2021-2022", "Β' Έτος"),
			enrollment(active.id, "2025-2026", "Γ' Έτος", { evaluation: 1, date: day("2025-10-20") }),
			enrollment(active.id, "2025-2026", "Α' Προκαταρκτική", { class_id: 1, instrument_id: 2, date: day("2025-09-10") }),
			enrollment(active.id, "2026-2027", "Δ' Έτος"),
			enrollment(stopped.id, "2018-2019", "Α' Έτος"),
			enrollment(stopped.id, "2019-2020", "Β' Έτος"),
			enrollment(transfer.id, "2024-2025", "Α' Μέση", { class_id: 1, instrument_id: 44 }),
			enrollment(transfer.id, "2025-2026", "Β' Μέση", { class_id: 1, instrument_id: 44 }),
			enrollment(orphan.id, "2023-2024", "Α' Έτος"),
		],
	);
	const byAm = (am: number) => rows.find((r) => r.am === am)!;

	test("rows in ΑΜ order, the pupils without ΑΜ last", () => {
		expect(rows.map((r) => r.am ?? r.code)).toEqual([1, 2, 3, 4, 5, "000-Ο1"]);
		expect(withoutAm(rows).map((r) => r.code)).toEqual(["000-Ο1"]);
	});

	test("pupils with an ΑΜ but no enrollment are listed apart and never in a filtered list", () => {
		expect(withoutEnrollment(rows).map((r) => r.am)).toEqual([4]);
		expect(filterRegister(rows, EMPTY_FILTERS).map((r) => r.am)).toEqual([1, 2, 3, 5]);
		expect(filterRegister(rows, filters({ status: "stopped" })).map((r) => r.am)).toEqual([2]);
	});

	test("titles: only numbered ones, oldest first, with the department and the exam year", () => {
		const p = pupil({ am: 20 });
		const [row] = buildRegisterRows({
			pupils: [p],
			enrollments: [enrollment(p.id, "2025-2026", "Ε' Έτος")],
			instruments: INSTRUMENTS,
			teachers: TEACHERS,
			currentYear: CURRENT,
			degrees: [
				{ pupil_id: p.id, school_year: "2025-2026", kind: "diploma", instrument_id: 2, number: 268 },
				{ pupil_id: p.id, school_year: "2025-2026", kind: "ptyxio", instrument_id: 0, number: 267 },
				{ pupil_id: p.id, school_year: "2025-2026", kind: "ptyxio", instrument_id: 33, number: null },
				{ pupil_id: p.id + 99, school_year: "2025-2026", kind: "ptyxio", instrument_id: 0, number: 300 },
			],
		});
		expect(cellLines(row!, "titles")).toEqual(["Δίπλωμα Λαούτο 2026 (Αρ. 268)", "Πτυχίο Βυζαντινής 2026 (Αρ. 267)"]);
		expect(build([p], [])[0]!.titles).toEqual([]);
	});

	test("first enrollment: date, departments of the first year, teacher, placement", () => {
		const row = byAm(1);
		expect(row.first_year).toBe("2025-2026");
		expect(row.last_year).toBe("2026-2027");
		expect(row.enrolled_at).toBe(day("2025-09-10"));
		expect(row.entry).toEqual([
			{ label: "Βυζαντινή Μουσική", class_year: "Γ' Έτος", placed: true, teacher: "Ανδρέας Δοκιμαστικός" },
			{ label: "Λαούτο", class_year: "Α' Προκαταρκτική", placed: false, teacher: "Ανδρέας Δοκιμαστικός" },
		]);
		expect(cellLines(row, "entry")).toEqual(["Βυζαντινή Μουσική: Γ' Έτος (Κατάταξη)", "Λαούτο: Α' Προκαταρκτική"]);
		expect(cellLines(row, "teacher")).toEqual(["Ανδρέας Δοκιμαστικός"]);
		expect(cellLines(row, "enrolled")).toEqual(["10/09/2025"]);
	});

	test("departments with their years and last class, in the order they began", () => {
		expect(cellLines(byAm(1), "studies")).toEqual(["Βυζαντινή Μουσική: 2025-2026 έως 2026-2027, Δ' Έτος", "Λαούτο: 2025-2026, Α' Προκαταρκτική"]);
		// Enrollments out of order are sorted by year.
		expect(cellLines(byAm(3), "studies")).toEqual(["Βυζαντινή Μουσική: 2020-2021 έως 2024-2025, Ε' Έτος"]);
	});

	test("status and notes", () => {
		expect(byAm(1).status).toBe("active");
		expect(byAm(2).status).toBe("stopped");
		expect(byAm(2).notes).toEqual(["Διέκοψε μετά το 2019-2020"]);
		expect(byAm(3).status).toBe("finished");
		expect(byAm(3).notes).toEqual(["Τελευταία τάξη: Ε' Έτος 2024-2025"]);
		expect(byAm(4).status).toBe("none");
		expect(byAm(5).status).toBe("left");
		expect(byAm(5).notes).toEqual(["Μετεγγραφή 2024-2025 από Ωδείο Δοκιμής"]);
	});

	test("a pupil who came back after «Διέκοψε» attends", () => {
		const back = pupil({ am: 9, stopped_year: "2020-2021" });
		const [row] = build([back], [enrollment(back.id, "2020-2021", "Α' Έτος"), enrollment(back.id, CURRENT, "Β' Έτος")]);
		expect(row!.status).toBe("active");
		expect(row!.notes).toEqual([]);
	});

	test("contact details and birth year", () => {
		expect(byAm(3).address).toBe("Οδός Δοκιμής 12, 14452 Πόλη");
		expect(byAm(1).phone).toBe("6900000001, 2100000001");
		expect(byAm(2).phone).toBe("");
		expect(byAm(1).birth_year).toBe(2001);
		expect(byAm(4).birth_year).toBeNull();
		expect(cellLines(byAm(4), "born")).toEqual([""]);
	});
});

describe("filterRegister", () => {
	const a = pupil({ am: 10, first_name: "Ελένη", last_name: "Πρώτη", fathers_name: "Σπυρίδων" });
	const b = pupil({ am: 11, first_name: "Κώστας", last_name: "Δεύτερος", stopped_year: "2020-2021" });
	const c = pupil({ am: 12, first_name: "Άννα", last_name: "Τρίτη", transfer_year: "2025-2026" });
	const d = pupil({ am: null, orphan_code: "000-Ο2" });
	const rows = build(
		[a, b, c, d],
		[
			enrollment(a.id, "2019-2020", "Α' Έτος"),
			enrollment(a.id, "2024-2025", "Α' Προκαταρκτική", { class_id: 1, instrument_id: 2 }),
			enrollment(a.id, CURRENT, "Β' Προκαταρκτική", { class_id: 1, instrument_id: 2 }),
			enrollment(b.id, "2020-2021", "Α' Έτος"),
			enrollment(c.id, "2025-2026", "Α' Μέση", { class_id: 1, instrument_id: 44 }),
			enrollment(d.id, "2025-2026", "Α' Έτος"),
		],
	);
	const ams = (f: Partial<RegisterFilters>) => filterRegister(rows, filters(f)).map((r) => r.am);

	test("never lists pupils without ΑΜ", () => expect(ams({})).toEqual([10, 11, 12]));
	test("ΑΜ range", () => {
		expect(ams({ am_from: 11 })).toEqual([11, 12]);
		expect(ams({ am_from: 10, am_to: 11 })).toEqual([10, 11]);
	});
	test("search: an ΑΜ, or words of the names (any order, accents ignored)", () => {
		expect(ams({ q: "12" })).toEqual([12]);
		expect(ams({ q: "ελενη πρω" })).toEqual([10]);
		expect(ams({ q: "Σπυρίδων" })).toEqual([10]);
		expect(ams({ q: "-" })).toEqual([]);
	});
	test("department: the music type or one instrument, ever attended", () => {
		expect(ams({ department: "0" })).toEqual([10, 11]);
		expect(ams({ department: "1" })).toEqual([10, 12]);
		expect(ams({ department: "1:44" })).toEqual([12]);
	});
	test("year of first enrollment: the pupil's, or the department's when one is picked", () => {
		expect(ams({ year_from: "2020-2021" })).toEqual([11, 12]);
		expect(ams({ year_from: "2024-2025", year_to: "2024-2025" })).toEqual([]);
		expect(ams({ department: "1", year_from: "2024-2025", year_to: "2024-2025" })).toEqual([10]);
	});
	test("status", () => {
		expect(ams({ status: "active" })).toEqual([10]);
		expect(ams({ status: "stopped" })).toEqual([11]);
		expect(ams({ status: "transfer" })).toEqual([12]);
		expect(ams({ status: "left" })).toEqual([12]);
	});

	test("department and year choices come from the rows", () => {
		expect(departmentOptions(rows)).toEqual([
			{ value: "0", label: "Βυζαντινή Μουσική", nested: false, title: "Βυζαντινή Μουσική" },
			{ value: "1", label: "Παραδοσιακή Μουσική", nested: false, title: "Παραδοσιακή Μουσική" },
			{ value: "1:2", label: "Λαούτο", nested: true, title: "Παραδοσιακή Μουσική: Λαούτο" },
			{ value: "1:44", label: "Παραδοσιακό Τραγούδι", nested: true, title: "Παραδοσιακή Μουσική: Παραδοσιακό Τραγούδι" },
		]);
		expect(firstYearOptions(rows)).toEqual(["2025-2026", "2024-2025", "2020-2021", "2019-2020"]);
	});
});

describe("URL parameters", () => {
	test("round trip, invalid values dropped", () => {
		const f = filters({ q: "Πρώτη", am_from: 5, am_to: 90, year_from: "2019-2020", department: "1:2", status: "stopped" });
		const params = filtersToParams(f);
		expect(params).toEqual({ q: "Πρώτη", am_from: "5", am_to: "90", year_from: "2019-2020", dept: "1:2", status: "stopped" });
		expect(filtersFromParams((name) => params[name])).toEqual(f);
		const bad: Record<string, string> = { am_from: "-3", am_to: "x", year_from: "2019-2021", dept: "5", status: "whatever" };
		expect(filtersFromParams((name) => bad[name])).toEqual(EMPTY_FILTERS);
		expect(filtersToParams(EMPTY_FILTERS)).toEqual({});
	});

	test("columns: the defaults without a parameter, the fixed ones always", () => {
		const defaults = columnsFromParam(null);
		expect(defaults.map((c) => c.id)).toEqual(["am", "last_name", "first_name", "father", "born", "enrolled", "entry", "teacher", "titles", "notes"]);
		expect(columnsParam(defaults)).toBeNull();
		const picked = columnsFromParam("email,phone,bogus");
		expect(picked.map((c) => c.id)).toEqual(["am", "last_name", "first_name", "phone", "email"]);
		expect(columnsParam(picked)).toBe("phone,email");
		expect(columnsParam(REGISTER_COLUMNS)).toBe("father,born,address,enrolled,entry,teacher,studies,phone,email,titles,notes");
	});

	test("printed widths: the numbers and dates keep theirs, the text columns share the rest", () => {
		const defaults = columnsFromParam(null);
		const widths = columnWidths(defaults);
		expect(widths.reduce((s, w) => s + w, 0)).toBeCloseTo(277, 0);
		const every = columnWidths(REGISTER_COLUMNS);
		expect(every.reduce((s, w) => s + w, 0)).toBeCloseTo(277, 0);
		// The ΑΜ and the dates are as wide with every column as with the defaults; a name column is narrower.
		const at = (list: readonly { id: string }[], values: number[], id: string) => values[list.findIndex((c) => c.id === id)];
		expect(at(REGISTER_COLUMNS, every, "am")).toBe(at(defaults, widths, "am")!);
		expect(at(REGISTER_COLUMNS, every, "enrolled")).toBe(at(defaults, widths, "enrolled")!);
		expect(at(REGISTER_COLUMNS, every, "last_name")!).toBeLessThan(at(defaults, widths, "last_name")!);
		// A few columns more: the names keep their minimum, the wide columns give way.
		const some = columnsFromParam("father,born,enrolled,entry,teacher,studies,phone,email,notes");
		const someWidths = columnWidths(some);
		expect(someWidths.reduce((s, w) => s + w, 0)).toBeCloseTo(277, 0);
		some.forEach((c, i) => expect(someWidths[i]!).toBeGreaterThanOrEqual(c.min));
	});

	test("the filters in words", () => {
		const name = (value: string) => (value === "0" ? "Βυζαντινή Μουσική" : value);
		expect(describeFilters(filters({ am_from: 1, am_to: 500, department: "0", status: "active" }), name)).toEqual([
			"Α.Μ. 1 έως 500",
			"Βυζαντινή Μουσική",
			"Φοιτούν",
		]);
		expect(describeFilters(filters({ year_from: "2024-2025", year_to: "2024-2025" }), name)).toEqual(["Πρώτη εγγραφή 2024-2025"]);
		expect(describeFilters(filters({ department: "0", year_from: "2020-2021" }), name)).toEqual([
			"Βυζαντινή Μουσική",
			"Πρώτη εγγραφή στο τμήμα από 2020-2021",
		]);
		expect(describeFilters(EMPTY_FILTERS, name)).toEqual([]);
	});
});

describe("splitPages", () => {
	test("fills the first page's room, then the others'", () => {
		expect(splitPages([10, 10, 10, 10, 10, 10, 10], 25, 30)).toEqual([0, 2, 5]);
	});
	test("a row taller than a page gets a page of its own", () => {
		expect(splitPages([10, 50, 10], 30, 30)).toEqual([0, 1, 2]);
	});
	test("no rows: one page", () => expect(splitPages([], 100, 100)).toEqual([0]));
	test("1500 rows split quickly", () => {
		const heights = Array.from({ length: 1500 }, (_, i) => (i % 7 === 0 ? 30 : 18));
		const starts = splitPages(heights, 400, 560);
		expect(starts.length).toBeGreaterThan(40);
		expect(starts.every((s, i) => i === 0 || s > starts[i - 1]!)).toBe(true);
	});
});

test("formatDate is in Greek time", () => {
	expect(formatDate(0)).toBe("");
	// 23:30 UTC on 31 August is already 1 September in Greece.
	expect(formatDate(Date.parse("2025-08-31T23:30:00Z"))).toBe("01/09/2025");
});
