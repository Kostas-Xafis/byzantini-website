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
	UPGRADE_DEPARTMENTS,
	buildUpgradeLetter,
	departmentTracks,
	departmentYears,
	greekNumeral,
	letterPeriods,
	rankOrderError,
	upgradeLetter,
	upgradeStatus,
	yearsPhrase,
	type LetterTeacher,
	type RankRow,
	type UpgradeTeacher,
	type YearRow,
} from "@lib/teachers/upgrade";
import { FakeD1 } from "../fakeD1";

const CURRENT = "2026-2027";
const years = (classId: number, ...starts: number[]): YearRow[] => starts.map((s) => ({ class_id: classId, year: `${s}-${s + 1}`, pupils: 3 }));
const rank = (over: Partial<RankRow> & Pick<RankRow, "title" | "from_year">): RankRow => ({ class_id: 0, track: 0, track_label: "", decision: "", ...over });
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
		// Each approval (track) on its own: Δάσκαλος twice, in two tracks, is fine; a wrong order names the track.
		expect(
			rankOrderError([
				{ track: 0, title: 1, from_year: "2019-2020" },
				{ track: 1, title: 1, from_year: "2020-2021" },
			]),
		).toBeNull();
		expect(
			rankOrderError([
				{ track: 0, title: 1, from_year: "2019-2020" },
				{ track: 1, title: 2, from_year: "2022-2023" },
				{ track: 1, title: 1, from_year: "2020-2021" },
			]),
		).toStartWith("Πτυχίο 2: ");
	});

	test("the approvals of a department, by track, with the label given", () => {
		const tracks = departmentTracks(
			[
				rank({ track: 1, track_label: "Δεύτερο", title: 1, from_year: "2020-2021" }),
				rank({ title: 1, from_year: "2019-2020" }),
				rank({ class_id: 1, title: 1, from_year: "2019-2020" }),
			],
			0,
		);
		expect(tracks.map((t) => [t.track, t.label, t.ranks.length])).toEqual([
			[0, "", 1],
			[1, "Δεύτερο", 1],
		]);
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
				rank({ title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" }),
				rank({ title: 1, from_year: "2021-2022" }),
				rank({ title: 0, from_year: "2025-2026", decision: "333333/01.09.2025" }),
				rank({ class_id: 1, title: 1, from_year: "2010-2011", decision: "other music" }),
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
		const letter = buildUpgradeLetter({ classId: 0, date: "", teachers: [one(2, "Ἑλένη Δοκιμή", "Δοκιμή", "F", D(["2021-2022"], ""))] });
		expect(letter.paragraphs[0]).toContain("ἡ **Ἑλένη Δοκιμή** ἔχει διδάξει ὡς Δασκάλα Βυζαντινῆς Μουσικῆς στὴ Σχολή μας τὸ σχολικὸ ἔτος 2021-2022");
		expect(letter.paragraphs[0]).toContain(`πρωτ. ${BLANK} ἀποφάσεώς σας.`);
		expect(letter.closing).toContain("ἀναβάθμισή της σὲ **Καθηγήτρια** Βυζαντινῆς Μουσικῆς");
	});

	test("only Βυζαντινή: the teachers of Παραδοσιακή are Καθηγητές Παραδοσιακής Μουσικής (the principal's answer)", () => {
		expect(UPGRADE_DEPARTMENTS.map((d) => d.class_id)).toEqual([0]);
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

	test("a teacher with two approvals is named once per approval, with its own years (the January 2026 letter)", () => {
		const A = "111111/05.03.2020";
		const B = "222222/29.12.2021";
		const C = "333333/01.12.2020";
		const { letter, warnings } = upgradeLetter({
			classId: 0,
			currentYear: "2025-2026",
			date: "2026-01-15",
			teachers: [
				teacher({
					id: 1,
					fullname: "Αλέξιος Άλφας",
					years: years(0, 2019, 2020, 2021, 2022, 2023, 2024),
					ranks: [rank({ title: 2, from_year: "2019-2020", decision: A }), rank({ title: 1, from_year: "2021-2022", decision: B })],
				}),
				teacher({
					id: 2,
					fullname: "Βασίλειος Βήτας",
					years: years(0, 2019, 2020, 2021, 2022, 2023, 2024),
					ranks: [rank({ title: 1, from_year: "2019-2020", decision: A })],
				}),
				teacher({
					id: 3,
					fullname: "Γεώργιος Γάμμας",
					years: years(0, 2019, 2020, 2021, 2022, 2023, 2024),
					ranks: [
						rank({ track: 0, title: 1, from_year: "2019-2020", decision: A }),
						rank({ track: 1, track_label: "Δεύτερο πτυχίο", title: 1, from_year: "2020-2021", decision: C }),
					],
				}),
				teacher({
					id: 4,
					fullname: "Δημήτριος Δέλτας",
					years: years(0, 2020, 2021, 2022, 2023, 2024),
					ranks: [rank({ title: 1, from_year: "2020-2021", decision: C })],
				}),
			],
		});
		expect(letter.intro).toBe("Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι:");
		expect(letter.paragraphs).toHaveLength(3);
		expect(letter.paragraphs[0]).toMatch(
			/^\*\*α\. ὁ [^*]+\*\* ἔχει διδάξει ὡς Ἐπιμελητὴς Βυζαντινῆς Μουσικῆς στὴ Σχολή μας τὰ σχολικὰ ἔτη 2019-2020 καὶ 2020-2021/,
		);
		expect(letter.paragraphs[1]).toMatch(/^\*\*β\. ὁ \S+ \S+ καὶ γ\. ὁ \S+ Γάμμας\*\* ἔχουν διδάξει ὡς Δάσκαλοι Βυζαντινῆς Μουσικῆς/);
		expect(letter.paragraphs[1]).toContain(`2019-2020, 2020-2021, 2021-2022, 2022-2023, 2023-2024 καὶ 2024-2025 βάσει τῆς ὑπ’ ἀριθμ. πρωτ. ${A}`);
		expect(letter.paragraphs[2]).toMatch(/^\*\*δ\. ὁ \S+ Γάμμας καὶ ε\. ὁ \S+ Δέλτας\*\* ἔχουν διδάξει ὡς Δάσκαλοι/);
		expect(letter.paragraphs[2]).toContain(`2020-2021, 2021-2022, 2022-2023, 2023-2024 καὶ 2024-2025 βάσει τῆς ὑπ’ ἀριθμ. πρωτ. ${C}`);
		expect(letter.closing).toContain("ἀναβάθμισή τους σὲ **Καθηγητὲς** Βυζαντινῆς Μουσικῆς");
		// Notes of a teacher with two approvals say which: the second's first year is unranked for it.
		expect(warnings.join(" | ")).toContain("Γεώργιος Γάμμας: Δεύτερο πτυχίο: τα έτη 2019-2020");
	});

	test("one teacher with two approvals: two labelled mentions, the singular in the closing", () => {
		const letter = buildUpgradeLetter({
			classId: 0,
			date: "",
			teachers: [
				{ ...one(9, "Πέτρος Δοκιμαστικός", "Δοκιμαστικός", "M", D(["2019-2020", "2020-2021"], "1/01.01.2020")), track: 0 },
				{ ...one(9, "Πέτρος Δοκιμαστικός", "Δοκιμαστικός", "M", D(["2020-2021"], "2/01.12.2020")), track: 1 },
			],
		});
		expect(letter.intro).toBe("Διὰ τοῦ παρόντος σᾶς γνωρίζουμε ὅτι:");
		expect(letter.paragraphs.map((p) => p.slice(0, 6))).toEqual(["**α. ὁ", "**β. ὁ"]);
		expect(letter.paragraphs[1]).toContain(" ἔχει διδάξει ");
		expect(letter.closing).toContain("ἀναβάθμισή του σὲ **Καθηγητὴ**");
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
		db.sqlite.exec(
			"INSERT INTO teacher_ranks (teacher_id, class_id, track, track_label, title, from_year, decision) VALUES (1, 0, 0, '', 1, '2021-2022', '222222/01.12.2020'), (1, 0, 1, 'Δεύτερο', 1, '2022-2023', '')",
		);
		const { status, json } = await call("TeacherRanks.list");
		expect(status).toBe(200);
		expect(json.data.teachers.map((t: UpgradeTeacher) => t.id).sort()).toEqual([1, 2]);
		const first = json.data.teachers.find((t: UpgradeTeacher) => t.id === 1);
		expect(first.years).toContainEqual({ class_id: 0, year: "2021-2022", pupils: 2 });
		expect(first.ranks).toEqual([
			{ class_id: 0, track: 0, track_label: "", title: 1, from_year: "2021-2022", decision: "222222/01.12.2020" },
			{ class_id: 0, track: 1, track_label: "Δεύτερο", title: 1, from_year: "2022-2023", decision: "" },
		]);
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
				{ track: 0, track_label: "", title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" },
				{ track: 0, track_label: "", title: 1, from_year: "2021-2022", decision: " 222222/01.12.2020 " },
			],
		});
		expect(ok.status).toBe(200);
		expect(db.rows("SELECT class_id, title, from_year, decision FROM teacher_ranks WHERE teacher_id = 1 ORDER BY class_id, from_year")).toEqual([
			{ class_id: 0, title: 2, from_year: "2019-2020", decision: "111111/01.10.2019" },
			{ class_id: 0, title: 1, from_year: "2021-2022", decision: "222222/01.12.2020" },
			{ class_id: 1, title: 1, from_year: "2016-2017", decision: "" },
		]);

		// Two approvals: the same rank twice is fine; the tracks are numbered from 0 and share one label.
		const twice = await call("TeacherRanks.save", {
			teacher_id: 1,
			class_id: 0,
			title: 1,
			ranks: [
				{ track: 1, track_label: "Πρώτο", title: 1, from_year: "2019-2020", decision: "1/01.01.2020" },
				{ track: 2, track_label: "", title: 1, from_year: "2020-2021", decision: "2/01.12.2020" },
				{ track: 2, track_label: "Άλλο", title: 2, from_year: "2018-2019", decision: "" },
			],
		});
		expect(twice.status).toBe(200);
		expect(
			db.rows("SELECT track, track_label, title, from_year FROM teacher_ranks WHERE teacher_id = 1 AND class_id = 0 ORDER BY track, from_year"),
		).toEqual([
			{ track: 0, track_label: "Πρώτο", title: 1, from_year: "2019-2020" },
			{ track: 1, track_label: "Άλλο", title: 2, from_year: "2018-2019" },
			{ track: 1, track_label: "Άλλο", title: 1, from_year: "2020-2021" },
		]);

		const wrong = await call("TeacherRanks.save", {
			teacher_id: 1,
			class_id: 0,
			title: 1,
			ranks: [
				{ track: 0, track_label: "", title: 2, from_year: "2022-2023", decision: "" },
				{ track: 0, track_label: "", title: 1, from_year: "2021-2022", decision: "" },
			],
		});
		expect(wrong.status).toBe(400);
		expect(db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM teacher_ranks WHERE teacher_id = 1 AND class_id = 0")[0]!.n).toBe(3);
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

		// A teacher with two approvals becomes Καθηγητής in both.
		db.sqlite.exec("INSERT INTO teacher_ranks (teacher_id, class_id, track, title, from_year) VALUES (2, 0, 0, 1, '2019-2020'), (2, 0, 1, 1, '2020-2021')");
		await call("TeacherRanks.promote", { ids: [2], class_id: 0, school_year: "2026-2027", decision: "666666/03.11.2026" });
		expect(db.rows("SELECT track, decision FROM teacher_ranks WHERE teacher_id = 2 AND title = 0 ORDER BY track")).toEqual([
			{ track: 0, decision: "666666/03.11.2026" },
			{ track: 1, decision: "666666/03.11.2026" },
		]);

		const former = await call("TeacherRanks.promote", { ids: [1, 3], class_id: 0, school_year: "2026-2027", decision: "" });
		expect(former.status).toBe(404);
		expect(db.rows("SELECT title FROM teachers WHERE id = 3")).toEqual([{ title: 1 }]);
		expect((await call("TeacherRanks.promote", { ids: [1], class_id: 0, school_year: "2026-2028", decision: "" })).status).toBe(400);
	});
});
