import { EVALUATION_BADGE, EVALUATION_LABEL, classYearsForClassId } from "@lib/classYears";
import { matchesWords, tokenizeQuery } from "@lib/pupils/search";
import { schoolDateParts } from "@lib/pupils/years";

/**
 * «Μητρώο σπουδαστών»: the school's «Γενικό Μητρώο» (one line per Αριθμός Μητρώου, in ΑΜ order, as the principal's
 * Excel keeps it) computed from the Μαθητολόγιο (pupils, pupil_enrollments). Client-safe, pure
 * (tests/unit/pupilRegister.test.ts): the route `PupilRegister.list` builds the rows (`buildRegisterRows`), the
 * «Έγγραφα Σχολής» tab and the print page filter them (`filterRegister`, the same URL parameters in both) and the
 * print page splits them into landscape A4 pages (`splitPages`).
 *
 * The principal's columns: ΑΜ, Επώνυμο, Όνομα, Όνομα Πατρός, Έτος Γέννησης, Διεύθυνση, Ημ/νια Εγγραφής, Έτος Φοίτησης
 * (the class of the first enrollment), Διδάσκων Καθηγητής (the first teacher), e-mail, τηλέφωνο, Παρατηρήσεις
 * («ΔΙΕΚΟΨΕ», «ΠΤΥΧΙΟ», «ΔΙΠΛΩΜΑ», the school of a transfer). The register adds the department (the Excel predates
 * the traditional department) and «Φοίτηση», each department's years. A degree is not recorded anywhere: the notes say
 * only that the pupil's last year was a department's last class.
 */

export type RegisterPupilInput = {
	id: number;
	am: number | null;
	orphan_code: string;
	first_name: string;
	last_name: string;
	fathers_name: string;
	birth_date: number;
	road: string;
	number: number;
	tk: number;
	region: string;
	telephone: string;
	cellphone: string;
	email: string;
	stopped_year: string;
	transfer_year: string;
	transfer_from: string;
};

export type RegisterEnrollmentInput = {
	pupil_id: number;
	registration_year: string;
	class_id: number;
	class_year: string;
	instrument_id: number;
	teacher_id: number;
	evaluation: number | boolean;
	date: number;
};

/**
 * Where the pupil stands: attends this school year (or is registered for a later one), stopped («Διέκοψε»), ended
 * the studies in a department's last class, left without either mark, or never enrolled.
 */
export const REGISTER_STATUSES = ["active", "stopped", "finished", "left", "none"] as const;
export type RegisterStatus = (typeof REGISTER_STATUSES)[number];

export const STATUS_LABELS: Record<RegisterStatus, string> = {
	active: "Φοιτά",
	stopped: "Διέκοψε",
	finished: "Τελευταία τάξη",
	left: "Δεν φοιτά",
	none: "Χωρίς εγγραφή",
};

/** A title issued on the platform (`degrees` row with a number): the input of `titlesOf`. */
export type RegisterDegreeInput = { pupil_id: number; school_year: string; kind: string; instrument_id: number; number: number | null };

/** One department a pupil attended (Βυζαντινή, or an instrument / lesson of Παραδοσιακή or Ευρωπαϊκή). */
export type RegisterDepartment = {
	class_id: number;
	instrument_id: number;
	label: string;
	first_year: string;
	last_year: string;
	/** The class of the last year ('Υπό Κατάταξη' while awaiting placement). */
	last_class: string;
};

/** A department the pupil began with in the first school year: its class, how they came in, the teacher. */
export type RegisterEntry = { label: string; class_year: string; placed: boolean; teacher: string };

export type RegisterRow = {
	id: number;
	am: number | null;
	/** The review code of a pupil without ΑΜ ('000-Ο1'); '' otherwise. */
	code: string;
	last_name: string;
	first_name: string;
	fathers_name: string;
	birth_year: number | null;
	address: string;
	phone: string;
	email: string;
	/** Epoch ms of the first enrollment (the «Ημ/νια Εγγραφής»); 0 = none. */
	enrolled_at: number;
	first_year: string;
	last_year: string;
	entry: RegisterEntry[];
	departments: RegisterDepartment[];
	status: RegisterStatus;
	stopped_year: string;
	transfer_year: string;
	transfer_from: string;
	notes: string[];
	/** The titles issued to the pupil, «Πτυχίο Βυζαντινής 2026 (Αρ. 267)», oldest first. */
	titles: string[];
};

/** The last class of each department's studies: the Πτυχίο years and the Δίπλωμα years. */
const FINAL_CLASSES = new Set(["Ε' Έτος", "Β' Ανωτέρα", "Β' Έτος Διπλώματος", "Β' Διπλώματος"]);

const MUSIC_TYPES = ["Βυζαντινή Μουσική", "Παραδοσιακή Μουσική", "Ευρωπαϊκή Μουσική"];

/** The department of an enrollment: Βυζαντινή, else its instrument or lesson (the music type when there is none). */
export const departmentLabel = (classId: number, instrumentId: number, instruments: Record<number, string>) =>
	classId === 0 ? MUSIC_TYPES[0]! : (instruments[instrumentId] ?? MUSIC_TYPES[classId] ?? "");

/** The key of a department in filters and URLs: '0' Βυζαντινή, '1:2' an instrument of Παραδοσιακή. */
export const departmentKey = (classId: number, instrumentId: number) => (classId === 0 ? "0" : `${classId}:${instrumentId}`);

/** dd/mm/yyyy in Greek time; '' for 0. */
export function formatDate(ms: number): string {
	if (!ms) return "";
	const { year, month, day } = schoolDateParts(new Date(ms));
	return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

/** The year of a birth date (the backfill knows only the year: 1 January); null when unknown. */
const birthYear = (ms: number) => (ms ? schoolDateParts(new Date(ms)).year : null);

/** «Οδός 12, 14452 Μεταμόρφωση», leaving out what is missing. */
function addressOf(p: Pick<RegisterPupilInput, "road" | "number" | "tk" | "region">): string {
	const street = [p.road.trim(), p.number ? String(p.number) : ""].filter(Boolean).join(" ");
	const place = [p.tk ? String(p.tk) : "", p.region.trim()].filter(Boolean).join(" ");
	return [street, place].filter(Boolean).join(", ");
}

/** The mobile, then the landline ('-' and repeats left out). */
function phoneOf(p: Pick<RegisterPupilInput, "telephone" | "cellphone">): string {
	const phones = [p.cellphone, p.telephone].map((v) => v.trim()).filter((v) => v && !/^[-0\s]*$/.test(v));
	return [...new Set(phones)].join(", ");
}

/** The order of a class within its music type (unknown classes last). */
const classOrder = (classId: number, classYear: string) => {
	const index = classYearsForClassId(classId).indexOf(classYear);
	return index < 0 ? 99 : index;
};

const byYearAndClass = (a: RegisterEnrollmentInput, b: RegisterEnrollmentInput) =>
	a.registration_year.localeCompare(b.registration_year) ||
	a.class_id - b.class_id ||
	classOrder(a.class_id, a.class_year) - classOrder(b.class_id, b.class_year);

const classOf = (e: RegisterEnrollmentInput) => e.class_year || (e.evaluation ? EVALUATION_LABEL : "");

type BuildInput = {
	pupils: RegisterPupilInput[];
	enrollments: RegisterEnrollmentInput[];
	/** Instrument names by id. */
	instruments: Record<number, string>;
	/** Teacher names by id. */
	teachers: Record<number, string>;
	/** The titles of the `degrees` table; only the numbered ones (issued) are shown. */
	degrees?: RegisterDegreeInput[];
	/** The running school year ('2026-2027'): an enrollment in it or later means the pupil attends. */
	currentYear: string;
};

/**
 * «Πτυχίο Βυζαντινής 2026 (Αρ. 267)», «Δίπλωμα Λαούτο 2026 (Αρ. 268)»: the kind, the department (Βυζαντινή, else the
 * instrument or lesson), the year of the exams (the school year's second year) and the title's number.
 */
export function titleText(d: RegisterDegreeInput, instruments: Record<number, string>): string {
	const kind = d.kind === "diploma" ? "Δίπλωμα" : "Πτυχίο";
	const department = d.instrument_id === 0 ? "Βυζαντινής" : (instruments[d.instrument_id] ?? "");
	const year = d.school_year.split("-")[1] ?? d.school_year;
	return `${[kind, department, year].filter(Boolean).join(" ")} (Αρ. ${d.number})`;
}

/** One row of the register per pupil: those with an ΑΜ in ΑΜ order, then the ones without (by review code, name). */
export function buildRegisterRows(input: BuildInput): RegisterRow[] {
	const enrollmentsOf = new Map<number, RegisterEnrollmentInput[]>();
	for (const e of input.enrollments) {
		const list = enrollmentsOf.get(e.pupil_id);
		if (list) list.push(e);
		else enrollmentsOf.set(e.pupil_id, [e]);
	}

	const titlesOf = new Map<number, RegisterDegreeInput[]>();
	for (const d of input.degrees ?? []) {
		if (d.number === null || d.number <= 0) continue;
		const list = titlesOf.get(d.pupil_id);
		if (list) list.push(d);
		else titlesOf.set(d.pupil_id, [d]);
	}

	const rows = input.pupils.map((pupil): RegisterRow => {
		const enrollments = [...(enrollmentsOf.get(pupil.id) ?? [])].sort(byYearAndClass);
		const first = enrollments[0];
		const last = enrollments[enrollments.length - 1];
		const firstYear = first?.registration_year ?? "";
		const lastYear = last?.registration_year ?? "";

		const departments = new Map<string, RegisterDepartment>();
		for (const e of enrollments) {
			const key = departmentKey(e.class_id, e.instrument_id);
			const found = departments.get(key);
			if (found) {
				found.last_year = e.registration_year;
				found.last_class = classOf(e) || found.last_class;
			} else
				departments.set(key, {
					class_id: e.class_id,
					instrument_id: e.class_id === 0 ? 0 : e.instrument_id,
					label: departmentLabel(e.class_id, e.instrument_id, input.instruments),
					first_year: e.registration_year,
					last_year: e.registration_year,
					last_class: classOf(e),
				});
		}

		const firstEnrollments = enrollments.filter((e) => e.registration_year === firstYear);
		const entry = firstEnrollments.map((e) => ({
			label: departmentLabel(e.class_id, e.instrument_id, input.instruments),
			class_year: classOf(e),
			placed: !!e.evaluation,
			teacher: input.teachers[e.teacher_id] ?? "",
		}));
		const dates = firstEnrollments.map((e) => e.date).filter((d) => d > 0);

		const lastClasses = enrollments.filter((e) => e.registration_year === lastYear);
		const finalClass = lastClasses.find((e) => FINAL_CLASSES.has(e.class_year));
		let status: RegisterStatus;
		if (!first) status = "none";
		else if (lastYear >= input.currentYear) status = "active";
		else if (pupil.stopped_year) status = "stopped";
		else if (finalClass) status = "finished";
		else status = "left";

		const notes: string[] = [];
		if (pupil.transfer_year) notes.push(`Μετεγγραφή ${pupil.transfer_year}${pupil.transfer_from.trim() ? ` από ${pupil.transfer_from.trim()}` : ""}`);
		if (status === "stopped") notes.push(`Διέκοψε μετά το ${pupil.stopped_year}`);
		if (status === "finished" && finalClass) notes.push(`Τελευταία τάξη: ${finalClass.class_year} ${lastYear}`);
		if (status === "none") notes.push("Χωρίς εγγραφή");

		return {
			id: pupil.id,
			am: pupil.am,
			code: pupil.am === null ? pupil.orphan_code : "",
			last_name: pupil.last_name.trim(),
			first_name: pupil.first_name.trim(),
			fathers_name: pupil.fathers_name.trim(),
			birth_year: birthYear(pupil.birth_date),
			address: addressOf(pupil),
			phone: phoneOf(pupil),
			email: pupil.email.trim(),
			enrolled_at: dates.length ? Math.min(...dates) : 0,
			first_year: firstYear,
			last_year: lastYear,
			entry,
			departments: [...departments.values()].sort(
				(a, b) => a.first_year.localeCompare(b.first_year) || a.class_id - b.class_id || a.label.localeCompare(b.label, "el"),
			),
			status,
			stopped_year: pupil.stopped_year,
			transfer_year: pupil.transfer_year,
			transfer_from: pupil.transfer_from.trim(),
			notes,
			titles: (titlesOf.get(pupil.id) ?? [])
				.sort((a, b) => a.school_year.localeCompare(b.school_year) || a.kind.localeCompare(b.kind) || a.number! - b.number!)
				.map((d) => titleText(d, input.instruments)),
		};
	});

	return rows.sort(
		(a, b) =>
			(a.am === null ? 1 : 0) - (b.am === null ? 1 : 0) ||
			(a.am ?? 0) - (b.am ?? 0) ||
			a.code.localeCompare(b.code, "el") ||
			a.last_name.localeCompare(b.last_name, "el") ||
			a.first_name.localeCompare(b.first_name, "el"),
	);
}

/*
 * ---- Display ----
 */

/** «Γ' Έτος», «Γ' Έτος (Κατάταξη)», with the department in front when asked («Λαούτο: Α' Προκαταρκτική»). */
export const entryText = (entry: RegisterEntry, withDepartment = true) => {
	const placed = entry.placed && entry.class_year !== EVALUATION_LABEL ? ` (${EVALUATION_BADGE})` : "";
	return `${withDepartment ? `${entry.label}: ` : ""}${entry.class_year || "-"}${placed}`;
};

/** «Βυζαντινή Μουσική: 2019-2020 έως 2024-2025, Ε' Έτος». */
export const departmentText = (d: RegisterDepartment) =>
	`${d.label}: ${d.first_year === d.last_year ? d.first_year : `${d.first_year} έως ${d.last_year}`}${d.last_class ? `, ${d.last_class}` : ""}`;

/*
 * ---- Columns ----
 */

/**
 * The register's columns, in the principal's order; `fixed` ones are always shown, the others are picked. The defaults
 * are the principal's columns without the contact details (address, phone, e-mail); «Φοίτηση» (each department's
 * years) is not in his register and doubles the height of a row, so it is offered, not shown. `width`: millimetres on
 * the landscape page with the default columns, from what the register's names and classes need; `min`: the narrowest
 * it may get when more columns are picked; `keep`: a number or a date, whose width never changes (`columnWidths`).
 */
export const REGISTER_COLUMNS = [
	{ id: "am", label: "Α.Μ.", fixed: true, default: true, width: 10, min: 10, keep: true },
	{ id: "last_name", label: "Επώνυμο", fixed: true, default: true, width: 31, min: 22, keep: false },
	{ id: "first_name", label: "Όνομα", fixed: true, default: true, width: 25, min: 16, keep: false },
	{ id: "father", label: "Όνομα Πατρός", fixed: false, default: true, width: 24, min: 16, keep: false },
	{ id: "born", label: "Έτος Γέννησης", fixed: false, default: true, width: 18, min: 18, keep: true },
	{ id: "address", label: "Διεύθυνση", fixed: false, default: false, width: 65, min: 28, keep: false },
	{ id: "enrolled", label: "Ημ/νία Εγγραφής", fixed: false, default: true, width: 19, min: 19, keep: true },
	{ id: "entry", label: "Τμήμα και τάξη εγγραφής", fixed: false, default: true, width: 45, min: 26, keep: false },
	{ id: "teacher", label: "Διδάσκων Καθηγητής", fixed: false, default: true, width: 49, min: 26, keep: false },
	{ id: "studies", label: "Φοίτηση", fixed: false, default: false, width: 85, min: 36, keep: false },
	{ id: "phone", label: "Τηλέφωνο", fixed: false, default: false, width: 37, min: 22, keep: false },
	{ id: "email", label: "e-mail", fixed: false, default: false, width: 48, min: 28, keep: false },
	{ id: "titles", label: "ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ", fixed: false, default: true, width: 40, min: 26, keep: false },
	{ id: "notes", label: "Παρατηρήσεις", fixed: false, default: true, width: 56, min: 26, keep: false },
] as const;

export type RegisterColumn = (typeof REGISTER_COLUMNS)[number];
export type RegisterColumnId = RegisterColumn["id"];

/** The columns shown for a `cols` parameter (the optional columns picked, comma-separated); the defaults without one. */
export function columnsFromParam(value: string | null | undefined): RegisterColumn[] {
	if (value === null || value === undefined) return REGISTER_COLUMNS.filter((c) => c.default);
	const picked = new Set(value.split(","));
	return REGISTER_COLUMNS.filter((c) => c.fixed || picked.has(c.id));
}

/** The `cols` parameter of a set of columns; null when they are the defaults (left out of the URL). */
export function columnsParam(columns: readonly RegisterColumn[]): string | null {
	const ids = new Set(columns.map((c) => c.id));
	const isDefault = REGISTER_COLUMNS.every((c) => c.fixed || c.default === ids.has(c.id));
	return isDefault
		? null
		: REGISTER_COLUMNS.filter((c) => !c.fixed && ids.has(c.id))
				.map((c) => c.id)
				.join(",");
}

/** The printed table's width: landscape A4 (297 mm) less the page's margins. */
export const PRINT_WIDTH_MM = 277;

/**
 * Each column's printed width (mm): the numbers and dates keep theirs, the text columns share the rest by their weights,
 * none below its minimum (a column that would be gets it, and the others share what is left). When not even the
 * minimums fit (nearly every column picked), the text columns shrink together below them.
 */
export function columnWidths(columns: readonly RegisterColumn[], total = PRINT_WIDTH_MM): number[] {
	const room = Math.max(0, total - columns.reduce((sum, c) => sum + (c.keep ? c.width : 0), 0));
	const widths = new Map<RegisterColumnId, number>();
	let free = columns.filter((c) => !c.keep);
	let left = room;
	while (free.length > 0) {
		const scale = left / (free.reduce((sum, c) => sum + c.width, 0) || 1);
		const short = free.filter((c) => c.width * scale < c.min);
		if (short.length === 0) {
			for (const c of free) widths.set(c.id, c.width * scale);
			break;
		}
		for (const c of short) {
			widths.set(c.id, c.min);
			left -= c.min;
		}
		free = free.filter((c) => !short.includes(c));
	}
	const used = [...widths.values()].reduce((sum, w) => sum + w, 0);
	const squeeze = used > room && used > 0 ? room / used : 1;
	return columns.map((c) => Math.round((c.keep ? c.width : (widths.get(c.id) ?? 0) * squeeze) * 10) / 10);
}

/** What a column prints for a row (several lines for the departments). */
export function cellLines(row: RegisterRow, column: RegisterColumnId): string[] {
	switch (column) {
		case "am":
			return [row.am === null ? row.code : String(row.am)];
		case "last_name":
			return [row.last_name];
		case "first_name":
			return [row.first_name];
		case "father":
			return [row.fathers_name];
		case "born":
			return [row.birth_year ? String(row.birth_year) : ""];
		case "address":
			return [row.address];
		case "enrolled":
			return [formatDate(row.enrolled_at)];
		case "entry":
			return row.entry.map((e) => entryText(e, true));
		case "teacher":
			return [...new Set(row.entry.map((e) => e.teacher).filter(Boolean))];
		case "studies":
			return row.departments.map(departmentText);
		case "phone":
			return [row.phone];
		case "email":
			return [row.email];
		case "titles":
			return row.titles;
		case "notes":
			return row.notes;
	}
}

/*
 * ---- Filters ----
 */

export type RegisterStatusFilter = "" | RegisterStatus | "transfer";

export type RegisterFilters = {
	/** ΑΜ (digits: that ΑΜ), or words of the surname, the name or the father's name. */
	q: string;
	am_from: number | null;
	am_to: number | null;
	/** School years ('2019-2020') of the first enrollment, both ends included; '' = no limit. */
	year_from: string;
	year_to: string;
	/** '' every department, '0' Βυζαντινή, '1' / '2' a music type, '1:2' one instrument. */
	department: string;
	status: RegisterStatusFilter;
};

export const EMPTY_FILTERS: RegisterFilters = { q: "", am_from: null, am_to: null, year_from: "", year_to: "", department: "", status: "" };

export const STATUS_FILTERS: { value: RegisterStatusFilter; label: string }[] = [
	{ value: "", label: "Όλοι" },
	{ value: "active", label: "Φοιτούν" },
	{ value: "stopped", label: "Διέκοψαν" },
	{ value: "transfer", label: "Μετεγγραφές" },
	{ value: "finished", label: "Τελευταία τάξη" },
	{ value: "left", label: "Δεν φοιτούν" },
]; // «Χωρίς εγγραφή» is no filter: those pupils are listed apart, never printed (`withoutEnrollment`).

const SCHOOL_YEAR = /^(\d{4})-(\d{4})$/;
const isSchoolYear = (value: string) => {
	const match = SCHOOL_YEAR.exec(value);
	return !!match && Number(match[2]) === Number(match[1]) + 1;
};
const amOf = (value: string | null | undefined) => {
	const n = Number(value);
	return value && Number.isInteger(n) && n > 0 ? n : null;
};

/** The filters of a URL's query (the tab's and the print page's), ignoring anything invalid. */
export function filtersFromParams(get: (name: string) => string | null | undefined): RegisterFilters {
	const year = (name: string) => {
		const value = get(name) ?? "";
		return isSchoolYear(value) ? value : "";
	};
	const department = get("dept") ?? "";
	const status = (get("status") ?? "") as RegisterStatusFilter;
	return {
		q: (get("q") ?? "").slice(0, 120),
		am_from: amOf(get("am_from")),
		am_to: amOf(get("am_to")),
		year_from: year("year_from"),
		year_to: year("year_to"),
		department: /^(0|[12](:\d+)?)$/.test(department) ? department : "",
		status: STATUS_FILTERS.some((s) => s.value === status) ? status : "",
	};
}

/** The URL parameters of a set of filters (empty ones left out). */
export function filtersToParams(filters: RegisterFilters): Record<string, string> {
	const params: Record<string, string> = {};
	if (filters.q.trim()) params.q = filters.q.trim();
	if (filters.am_from !== null) params.am_from = String(filters.am_from);
	if (filters.am_to !== null) params.am_to = String(filters.am_to);
	if (filters.year_from) params.year_from = filters.year_from;
	if (filters.year_to) params.year_to = filters.year_to;
	if (filters.department) params.dept = filters.department;
	if (filters.status) params.status = filters.status;
	return params;
}

/** Whether a department of the row is the one asked for ('1' any instrument of Παραδοσιακή, '1:2' that instrument). */
const departmentMatches = (d: RegisterDepartment, department: string) => {
	const [classId, instrumentId] = department.split(":");
	return d.class_id === Number(classId) && (instrumentId === undefined || d.instrument_id === Number(instrumentId));
};

/**
 * The register's rows that match: only pupils with an ΑΜ and an enrollment (the others are listed apart, `withoutAm` and
 * `withoutEnrollment`), in ΑΜ order.
 * With a department, the year range is the pupil's first year in that department (the new pupils of Παραδοσιακή in
 * 2024-2025 include a Βυζαντινή pupil who began an instrument that year); without one, the pupil's first year.
 */
export function filterRegister(rows: readonly RegisterRow[], filters: RegisterFilters): RegisterRow[] {
	const query = filters.q.trim();
	const amQuery = /^\d+$/.test(query) ? Number(query) : null;
	const tokens = amQuery === null ? tokenizeQuery(query) : [];
	return rows.filter((row) => {
		if (row.am === null || row.status === "none") return false;
		if (filters.am_from !== null && row.am < filters.am_from) return false;
		if (filters.am_to !== null && row.am > filters.am_to) return false;
		if (amQuery !== null && row.am !== amQuery) return false;
		if (tokens.length && !matchesWords(`${row.last_name} ${row.first_name} ${row.fathers_name}`, tokens)) return false;
		if (query && amQuery === null && tokens.length === 0) return false;

		const departments = filters.department ? row.departments.filter((d) => departmentMatches(d, filters.department)) : null;
		if (departments && departments.length === 0) return false;
		if (filters.year_from || filters.year_to) {
			const firstYear = departments ? departments.map((d) => d.first_year).sort()[0]! : row.first_year;
			if (!firstYear) return false;
			if (filters.year_from && firstYear < filters.year_from) return false;
			if (filters.year_to && firstYear > filters.year_to) return false;
		}

		if (filters.status === "transfer") return !!row.transfer_year;
		if (filters.status) return row.status === filters.status;
		return true;
	});
}

/** The pupils without an ΑΜ (review codes): never mixed into the register. */
export const withoutAm = (rows: readonly RegisterRow[]) => rows.filter((row) => row.am === null);

/** The pupils with an ΑΜ but no enrollment at all (principal's decision): listed apart, never printed. */
export const withoutEnrollment = (rows: readonly RegisterRow[]) => rows.filter((row) => row.am !== null && row.status === "none");

export type DepartmentOption = {
	value: string;
	label: string;
	/** An instrument or lesson under its music type. */
	nested: boolean;
	/** The name in a title: «Παραδοσιακή Μουσική: Λαούτο». */
	title: string;
};

/** The departments the register's pupils attended, for the filter: each music type, then its instruments by name. */
export function departmentOptions(rows: readonly RegisterRow[]): DepartmentOption[] {
	const found = new Map<string, RegisterDepartment>();
	for (const row of rows) for (const d of row.departments) found.set(departmentKey(d.class_id, d.instrument_id), d);
	const options: DepartmentOption[] = [];
	for (const classId of [0, 1, 2]) {
		const ofType = [...found.entries()].filter(([, d]) => d.class_id === classId);
		if (ofType.length === 0) continue;
		const type = MUSIC_TYPES[classId]!;
		options.push({ value: String(classId), label: type, nested: false, title: type });
		if (classId === 0) continue;
		ofType
			.sort(([, a], [, b]) => a.label.localeCompare(b.label, "el"))
			.forEach(([value, d]) => options.push({ value, label: d.label, nested: true, title: d.label === type ? type : `${type}: ${d.label}` }));
	}
	return options;
}

/** The school years of the register's first enrollments, latest first (the year filter's choices). */
export const firstYearOptions = (rows: readonly RegisterRow[]) =>
	[...new Set(rows.flatMap((row) => row.departments.map((d) => d.first_year)))].filter(Boolean).sort().reverse();

/** The filters in words, for the printed title («Α.Μ. 1 έως 500 · Βυζαντινή Μουσική · Φοιτούν»). */
export function describeFilters(filters: RegisterFilters, departmentName: (value: string) => string): string[] {
	const parts: string[] = [];
	if (filters.am_from !== null || filters.am_to !== null) {
		if (filters.am_from !== null && filters.am_to !== null) parts.push(`Α.Μ. ${filters.am_from} έως ${filters.am_to}`);
		else if (filters.am_from !== null) parts.push(`Α.Μ. από ${filters.am_from}`);
		else parts.push(`Α.Μ. έως ${filters.am_to}`);
	}
	if (filters.department) parts.push(departmentName(filters.department));
	if (filters.year_from || filters.year_to) {
		const first = filters.department ? "Πρώτη εγγραφή στο τμήμα" : "Πρώτη εγγραφή";
		if (filters.year_from && filters.year_from === filters.year_to) parts.push(`${first} ${filters.year_from}`);
		else if (filters.year_from && filters.year_to) parts.push(`${first} ${filters.year_from} έως ${filters.year_to}`);
		else if (filters.year_from) parts.push(`${first} από ${filters.year_from}`);
		else parts.push(`${first} έως ${filters.year_to}`);
	}
	if (filters.status) parts.push(STATUS_FILTERS.find((s) => s.value === filters.status)?.label ?? "");
	if (filters.q.trim()) parts.push(`Αναζήτηση «${filters.q.trim()}»`);
	return parts.filter(Boolean);
}

/*
 * ---- Pages ----
 */

/**
 * Where each printed page begins (row indexes), from the rows' measured heights: as many rows as fit in the first
 * page's room (the letterhead and the title take part of it), then in the later pages' room. A row taller than a page
 * still gets one of its own. No rows: one page.
 */
export function splitPages(heights: readonly number[], firstRoom: number, otherRoom: number): number[] {
	const starts = [0];
	let used = 0;
	let room = firstRoom;
	heights.forEach((height, i) => {
		const pageStart = starts[starts.length - 1]!;
		if (used + height > room && i > pageStart) {
			starts.push(i);
			used = 0;
			room = otherRoom;
		}
		used += height;
	});
	return starts;
}
