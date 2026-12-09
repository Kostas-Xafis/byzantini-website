/**
 * «Αναδιαβάθμιση διδασκόντων» (lib/teachers/upgrade.ts, routes TeacherRanks.*): the register's years, the five-year
 * hint, the rank periods, the letter to the ministry (grouping, singular / plural, gender) and the routes on an
 * in-memory SQLite with every migration (tests/fakeD1.ts). Invented teachers and decisions only.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { setTestDatabase } from "@lib/db";
import { getRoute, type APIEndpointNames } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import { BLANK } from "@lib/examSheets/text";
import {
	buildUpgradeLetter,
	departmentYears,
	greekNumeral,
	letterPeriods,
	rankOrderError,
	upgradeLetter,
	upgradeStatus,
	yearsPhrase,
	type LetterTeacher,
	type UpgradeTeacher,
	type YearRow,
} from "@lib/teachers/upgrade";
import { FakeD1 } from "../fakeD1";

const CURRENT = "2026-2027";
const years = (classId: number, ...starts: number[]): YearRow[] => starts.map((s) => ({ class_id: classId, year: `${s}-${s + 1}`, pupils: 3 }));
const teacher = (over: Partial<UpgradeTeacher>): UpgradeTeacher => ({
	id: 1,
	fullname: "Πέτρος Δοκιμαστικός",
	gender: "M",
	title: 1,
	classes: [0],
	years: [],
	ranks: [],
	...over,
});

describe("register years", () => {
	test("completed years are the ones before the running school year; gaps are the years without pupils between", () => {
		const rows = [...years(0, 2020, 2021, 2022, 2026), ...years(1, 2019), { class_id: 0, year: "2023-2024", pupils: 0 }];
		const d = departmentYears(rows, 0, CURRENT);
		expect(d.years.map((y) => y.year)).toEqual(["2020-2021", "2021-2022", "2022-2023", "2026-2027"]);
		expect(d.completed).toEqual(["2020-2021", "2021-2022", "2022-2023"]);
		expect(d.running).toEqual(["2026-2027"]);
		expect(d.gaps).toEqual(["2023-2024", "2024-2025", "2025-2026"]);
	});

	test("five completed years: eligible; four and pupils this year: soon; otherwise not yet", () => {
		expect(upgradeStatus(departmentYears(years(0, 2021, 2022, 2023, 2024, 2025), 0, CURRENT), CURRENT)).toBe("eligible");
		expect(upgradeStatus(departmentYears(years(0, 2022, 2023, 2024, 2025, 2026), 0, CURRENT), CURRENT)).toBe("soon");
		expect(upgradeStatus(departmentYears(years(0, 2022, 2023, 2024, 2025), 0, CURRENT), CURRENT)).toBe("not_yet");
		expect(upgradeStatus(departmentYears(years(1, 2020, 2021, 2022, 2023, 2024), 0, CURRENT), CURRENT)).toBe("not_yet");
	});
});

describe("ranks", () => {
	test("a rank once, and a higher rank never before a lower one", () => {
		expect(
			rankOrderError([
				{ title: 2, from_year: "2019-2020" },
				{ title: 1, from_year: "2021-2022" },
			]),
		).toBeNull();
		expect(
			rankOrderError([
				{ title: 1, from_year: "2021-2022" },
				{ title: 1, from_year: "2022-2023" },
			]),
		).toContain("μία φορά");
		expect(
			rankOrderError([
				{ title: 2, from_year: "2022-2023" },
				{ title: 1, from_year: "2020-2021" },
			]),
		).toContain("«Δάσκαλος»");
	});

	test("without stored ranks the rank today covers every completed year, with no decision", () => {
		const result = letterPeriods({ title: 1, ranks: [], classId: 0, completed: ["2020-2021", "2021-2022"] });
		expect(result.periods).toEqual([{ title: 1, years: ["2020-2021", "2021-2022"], decision: "" }]);
		expect(result.notes[0]).toContain("δεν έχουν καταχωριστεί");
	});

	test("the years go to the rank in force; before the first rank and as Καθηγητής they stay out", () => {
		const result = letterPeriods({
			title: 1,
			classId: 0,
			ranks: [
				{ class_id: 0, title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" },
				{ class_id: 0, title: 1, from_year: "2021-2022", decision: "" },
				{ class_id: 0, title: 0, from_year: "2025-2026", decision: "333333/01.09.2025" },
				{ class_id: 1, title: 1, from_year: "2010-2011", decision: "other music" },
			],
			completed: ["2018-2019", "2019-2020", "2020-2021", "2021-2022", "2022-2023", "2025-2026"],
		});
		expect(result.periods).toEqual([
			{ title: 2, years: ["2019-2020", "2020-2021"], decision: "111111/01.10.2019" },
			{ title: 1, years: ["2021-2022", "2022-2023"], decision: "" },
		]);
		expect(result.unranked).toEqual(["2018-2019"]);
		expect(result.notes.join(" | ")).toContain("λείπει η απόφαση της βαθμίδας «Δάσκαλος»");
	});
});

describe("the letter", () => {
	const one = (id: number, name: string, surname: string, gender: "M" | "F", periods: LetterTeacher["periods"]): LetterTeacher => ({
		id,
		name,
		surname,
		gender,
		periods,
	});
	const D = (years: string[], decision = "222222/01.12.2020") => [{ title: 1 as const, years, decision }];

	test("greek labels and years", () => {
		expect([1, 2, 6, 7, 10, 11, 16, 20].map(greekNumeral)).toEqual(["α", "β", "στ", "ζ", "ι", "ια", "ιστ", "κ"]);
		expect(yearsPhrase(["2024-2025"])).toBe("τὸ σχολικὸ ἔτος 2024-2025");
		expect(yearsPhrase(["2023-2024", "2024-2025", "2025-2026"])).toBe("τὰ σχολικὰ ἔτη 2023-2024, 2024-2025 καὶ 2025-2026");
	});

	test("one teacher: the opening and the paragraph are one, singular, «του»", () => {
		const letter = buildUpgradeLetter({
			classId: 0,
			date: "2026-09-18",
			protocol: "5",
			teachers: [one(1, "Πέτρος Δοκιμαστικός", "Δοκιμαστικός", "M", D(["2020-2021", "2021-2022"]))],
		});
		expect(letter.intro).toBe("");
		expect(letter.paragraphs).toEqual([
			"Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι ὁ **Πέτρος Δοκιμαστικός** ἔχει διδάξει ὡς Δάσκαλος Βυζαντινῆς Μουσικῆς στὴ Σχολή μας τὰ σχολικὰ ἔτη 2020-2021 καὶ 2021-2022 βάσει τῆς ὑπ’ ἀριθμ. πρωτ. 222222/01.12.2020 ἀποφάσεώς σας.",
		]);
		expect(letter.closing).toBe(
			"Πρὸς τοῦτο παρακαλοῦμε γιὰ τὴν ἀναβάθμισή του σὲ **Καθηγητὴ** Βυζαντινῆς Μουσικῆς, ἐπὶ τῇ συμπληρώσει **πενταετοῦς** διδακτικῆς προϋπηρεσίας.",
		);
		expect(letter.protocol).toBe("5");
		expect(letter.recipient.split("\n")[0]).toBe("Πρὸς");
	});

	test("one woman: Δασκάλα, «της», Καθηγήτρια; a missing decision is a blank", () => {
		const letter = buildUpgradeLetter({ classId: 1, date: "", teachers: [one(2, "Ἑλένη Δοκιμή", "Δοκιμή", "F", D(["2021-2022"], ""))] });
		expect(letter.paragraphs[0]).toContain("ἡ **Ἑλένη Δοκιμή** ἔχει διδάξει ὡς Δασκάλα Παραδοσιακῆς Μουσικῆς στὴ Σχολή μας τὸ σχολικὸ ἔτος 2021-2022");
		expect(letter.paragraphs[0]).toContain(`πρωτ. ${BLANK} ἀποφάσεώς σας.`);
		expect(letter.closing).toContain("ἀναβάθμισή της σὲ **Καθηγήτρια** Παραδοσιακῆς Μουσικῆς");
	});

	test("several teachers: identical histories share a paragraph, labels run on, plural forms, «τους»", () => {
		const twoRanks = [
			{ title: 2 as const, years: ["2019-2020", "2020-2021"], decision: "111111/05.03.2020" },
			{ title: 1 as const, years: ["2021-2022", "2022-2023", "2023-2024"], decision: "222222/29.12.2021" },
		];
		const letter = buildUpgradeLetter({
			classId: 0,
			date: "2026-01-15",
			teachers: [
				one(3, "Γεώργιος Ζήτας", "Ζήτας", "M", D(["2020-2021", "2021-2022", "2022-2023", "2023-2024", "2024-2025"])),
				one(4, "Ἀνδρέας Ἄλφας", "Ἄλφας", "M", D(["2020-2021", "2021-2022", "2022-2023", "2023-2024", "2024-2025"])),
				one(5, "Νικόλαος Βήτας", "Βήτας", "M", twoRanks),
				one(6, "Χωρίς Ἔτη", "Ἔτη", "M", []),
			],
		});
		expect(letter.intro).toBe("Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι:");
		expect(letter.paragraphs).toHaveLength(2);
		expect(letter.paragraphs[0]).toBe(
			"**α. ὁ Νικόλαος Βήτας** ἔχει διδάξει ὡς Ἐπιμελητὴς Βυζαντινῆς Μουσικῆς στὴ Σχολή μας τὰ σχολικὰ ἔτη 2019-2020 καὶ 2020-2021 βάσει τῆς ὑπ’ ἀριθμ. πρωτ. 111111/05.03.2020 ἀποφάσεώς σας καὶ ὡς Δάσκαλος Βυζαντινῆς Μουσικῆς τὰ σχολικὰ ἔτη 2021-2022, 2022-2023 καὶ 2023-2024 βάσει τῆς ὑπ’ ἀριθμ. πρωτ. 222222/29.12.2021 ἀποφάσεώς σας.",
		);
		expect(letter.paragraphs[1]).toStartWith("**β. ὁ Ἀνδρέας Ἄλφας καὶ γ. ὁ Γεώργιος Ζήτας** ἔχουν διδάξει ὡς Δάσκαλοι Βυζαντινῆς Μουσικῆς στὴ Σχολή μας");
		expect(letter.closing).toContain("ἀναβάθμισή τους σὲ **Καθηγητὲς** Βυζαντινῆς Μουσικῆς");
	});

	test("women only: feminine plural", () => {
		const letter = buildUpgradeLetter({
			classId: 0,
			date: "",
			teachers: [one(7, "Ἄννα Πρώτη", "Πρώτη", "F", D(["2021-2022"])), one(8, "Μαρίνα Δεύτερη", "Δεύτερη", "F", D(["2021-2022"]))],
		});
		expect(letter.paragraphs[0]).toContain("ἔχουν διδάξει ὡς Δασκάλες Βυζαντινῆς Μουσικῆς");
		expect(letter.closing).toContain("σὲ **Καθηγήτριες** Βυζαντινῆς Μουσικῆς");
	});

	test("from the register: polytonic names and what to check", () => {
		const { letter, warnings } = upgradeLetter({
			classId: 0,
			currentYear: CURRENT,
			date: "2026-12-09",
			teachers: [teacher({ fullname: "Χρήστος Δοκιμαστικός", years: years(0, 2023, 2024, 2025, 2026) })],
		});
		expect(letter.paragraphs[0]).toContain("ὁ **Χρῆστος Δοκιμαστικός** ἔχει διδάξει ὡς Δάσκαλος");
		expect(letter.paragraphs[0]).toContain("2023-2024, 2024-2025 καὶ 2025-2026 βάσει");
		expect(warnings.join(" | ")).toContain("Χρήστος Δοκιμαστικός: δεν έχουν καταχωριστεί βαθμίδες");
		expect(warnings.join(" | ")).toContain("έχει 3 ολοκληρωμένα έτη");
	});
});

// ---- Routes (in-memory SQLite, no session: the handlers are called after the middleware) ----

let db: FakeD1;
beforeEach(() => {
	db = new FakeD1();
	setTestDatabase(db.asD1());
});
afterAll(() => setTestDatabase(undefined));

async function call(endpoint: APIEndpointNames, body?: unknown) {
	const route = getRoute(endpoint) as unknown as APIServer;
	const request = new Request(`http://unit.test/api${route.path}`, { method: route.method });
	let response: Response;
	try {
		const parsed = route.schema ? await (route.schema as any).parseAsync(body) : body;
		response = await route.handler({ params: {}, body: parsed, request, cookies: new ServerCookies(request), env: undefined } as never);
	} catch (error) {
		response = APIServer.errorResponse(error);
	}
	return { status: response.status, json: (await response.json()) as { data?: any; message?: string; error?: string } };
}

function seed() {
	db.sqlite.exec(`
		INSERT INTO teachers (id, fullname, gender, title, former) VALUES (1, 'Πέτρος Δοκιμαστικός', 'M', 1, 0), (2, 'Ἄννα Δοκιμή', 'F', 2, 0), (3, 'Πρώην Δοκιμαστικός', 'M', 1, 1);
		INSERT INTO teacher_classes (teacher_id, class_id) VALUES (1, 0), (2, 1);
		INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, teacher_id) VALUES
			(10, '2021-2022', 0, 1), (11, '2021-2022', 0, 1), (10, '2022-2023', 0, 1), (12, '2022-2023', 1, 2), (13, '2020-2021', 0, 3);
	`);
}

describe("TeacherRanks routes", () => {
	test("list: current teachers only, pupils per year and music type, ranks", async () => {
		seed();
		db.sqlite.exec("INSERT INTO teacher_ranks (teacher_id, class_id, title, from_year, decision) VALUES (1, 0, 1, '2021-2022', '222222/01.12.2020')");
		const { status, json } = await call("TeacherRanks.list");
		expect(status).toBe(200);
		expect(json.data.teachers.map((t: UpgradeTeacher) => t.id).sort()).toEqual([1, 2]);
		const first = json.data.teachers.find((t: UpgradeTeacher) => t.id === 1);
		expect(first.years).toContainEqual({ class_id: 0, year: "2021-2022", pupils: 2 });
		expect(first.ranks).toEqual([{ class_id: 0, title: 1, from_year: "2021-2022", decision: "222222/01.12.2020" }]);
		expect(json.data.director).toBeNull();
	});

	test("save: the rank today and the ranks of one music type replace the stored ones; a wrong order is refused", async () => {
		seed();
		db.sqlite.exec("INSERT INTO teacher_ranks (teacher_id, class_id, title, from_year) VALUES (1, 0, 1, '2015-2016'), (1, 1, 1, '2016-2017')");
		const ok = await call("TeacherRanks.save", {
			teacher_id: 1,
			class_id: 0,
			title: 1,
			ranks: [
				{ title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" },
				{ title: 1, from_year: "2021-2022", decision: " 222222/01.12.2020 " },
			],
		});
		expect(ok.status).toBe(200);
		expect(db.rows("SELECT class_id, title, from_year, decision FROM teacher_ranks WHERE teacher_id = 1 ORDER BY class_id, from_year")).toEqual([
			{ class_id: 0, title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" },
			{ class_id: 0, title: 1, from_year: "2021-2022", decision: "222222/01.12.2020" },
			{ class_id: 1, title: 1, from_year: "2016-2017", decision: "" },
		]);

		const wrong = await call("TeacherRanks.save", {
			teacher_id: 1,
			class_id: 0,
			title: 1,
			ranks: [
				{ title: 2, from_year: "2022-2023", decision: "" },
				{ title: 1, from_year: "2021-2022", decision: "" },
			],
		});
		expect(wrong.status).toBe(400);
		expect(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM teacher_ranks WHERE teacher_id = 1 AND class_id = 0")[0]!.n).toBe(2);
		expect((await call("TeacherRanks.save", { teacher_id: 99, class_id: 0, title: 1, ranks: [] })).status).toBe(404);
	});

	test("promote: Καθηγητής from the school year with the decision, all or nothing; a former teacher is refused", async () => {
		seed();
		const ok = await call("TeacherRanks.promote", { ids: [1, 2], class_id: 0, school_year: "2026-2027", decision: "444444/01.11.2026" });
		expect(ok.status).toBe(200);
		expect(db.rows("SELECT id, title FROM teachers WHERE id IN (1, 2) ORDER BY id")).toEqual([
			{ id: 1, title: 0 },
			{ id: 2, title: 0 },
		]);
		expect(db.rows("SELECT teacher_id, title, from_year, decision FROM teacher_ranks ORDER BY teacher_id")).toEqual([
			{ teacher_id: 1, title: 0, from_year: "2026-2027", decision: "444444/01.11.2026" },
			{ teacher_id: 2, title: 0, from_year: "2026-2027", decision: "444444/01.11.2026" },
		]);
		// Again with another decision: the rank is updated, not doubled.
		await call("TeacherRanks.promote", { ids: [1], class_id: 0, school_year: "2026-2027", decision: "555555/02.11.2026" });
		expect(db.rows("SELECT decision FROM teacher_ranks WHERE teacher_id = 1")).toEqual([{ decision: "555555/02.11.2026" }]);

		const former = await call("TeacherRanks.promote", { ids: [1, 3], class_id: 0, school_year: "2026-2027", decision: "" });
		expect(former.status).toBe(404);
		expect(db.rows("SELECT title FROM teachers WHERE id = 3")).toEqual([{ title: 1 }]);
		expect((await call("TeacherRanks.promote", { ids: [1], class_id: 0, school_year: "2026-2028", decision: "" })).status).toBe(400);
	});
});
