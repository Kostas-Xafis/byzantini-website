/**
 * «Πτυχία και Διπλώματα» (Degrees.*): the titles are the candidates of a year's «Πρακτικά απολυτηρίων», computed from
 * that Πρακτικό, the pupil's δελτίο and the register; a title stores only its edits and its number. The fixtures (two
 * test pupils and a Πρακτικό of a far school year, so nothing real is listed with them) are written straight into the
 * local dev DB and removed at the end. Made-up names.
 */
import { z_DegreesList } from "@lib/api/schemas";
import { type APIResponse } from "@lib/routes/index.client";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { uniqueTestAm, withLocalDb } from "../localDb";
import { rawAPI } from "../rawAPI";
import { expectBody, getJson, useTestAPI } from "../testHelpers";

const YEAR = "2040-2041";
const PREVIOUS = "2039-2040";
type List = APIResponse["Degrees.list"];

const ids: number[] = [];
let minutesId = 0;
/** Numbers far above any real title, a different block on every run. */
const START = 900_000 + Math.floor(Math.random() * 90_000);
const reachable = withLocalDb(() => true) === true;

beforeAll(() => {
	if (!reachable) return;
	withLocalDb((db) => {
		const pupil = db.prepare(
			"INSERT INTO pupils (am, first_name, last_name, fathers_name, birth_date, email) VALUES (?, ?, 'Δοκιμαστικός Μαθητής', ?, ?, ?) RETURNING id",
		);
		const enroll = db.prepare(
			"INSERT INTO pupil_enrollments (pupil_id, registration_year, class_id, class_year, teacher_id, instrument_id, evaluation, source) VALUES (?, ?, ?, ?, -1, ?, ?, 'admin')",
		);
		const a = (pupil.get(uniqueTestAm(), "Ορέστης", "Νικόλαος", Date.UTC(1990, 0, 1), "degrees.test.a@example.com") as { id: number }).id;
		const b = (pupil.get(uniqueTestAm(), "Αλκμήνη", "Γεώργιος", Date.UTC(1992, 5, 1), "degrees.test.b@example.com") as { id: number }).id;
		ids.push(a, b);
		enroll.run(a, YEAR, 0, "Ε' Έτος", 0, 1);
		enroll.run(b, PREVIOUS, 1, "Α' Ανωτέρα", 44, 1);
		enroll.run(b, YEAR, 1, "Β' Ανωτέρα", 44, 0);
		const committee = JSON.stringify([
			{ teacher_id: null, name: "Δοκιμαστικός Πρόεδρος", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" },
			{ teacher_id: null, name: "Δοκιμαστική Ελένη", name_acc: "", role: "ως μέλος" },
		]);
		const entries = (pupilId: number, first: string, father: string) =>
			JSON.stringify([
				{ pupil_id: pupilId, exam: "ptyxio", first_name: first, last_name: "Δοκιμαστικός Μαθητής", father, title: "ΠΤΥΧΙΟ", grade: "Άριστα" },
				{ pupil_id: null, exam: "ptyxio", first_name: "Χωρίς", last_name: "Σύνδεση", father: "", title: "ΠΤΥΧΙΟ", grade: "" },
			]);
		const minutes = db.prepare(
			`INSERT INTO exam_minutes (kind, school_year, department, department_title, exam_date, decision, committee, representative, entries)
			 VALUES ('final', ?, ?, '', ?, '100/01.06.2041', ?, '{"name":"Δοκιμαστική Μαρία","gender":"F"}', ?) RETURNING id`,
		);
		minutesId = (minutes.get(YEAR, "byz", "2041-06-18", committee, entries(a, "Ορέστης", "Νικόλαος")) as { id: number }).id;
		minutes.run(YEAR, "par-44", "2041-06-25", committee, entries(b, "Αλκμήνη", "Γεώργιος"));
	});
});

afterAll(() => {
	withLocalDb((db) => {
		db.run("DELETE FROM exam_minutes WHERE school_year = ?", [YEAR]);
		for (const id of ids) {
			db.run("DELETE FROM degrees WHERE pupil_id = ?", [id]);
			db.run("DELETE FROM pupil_enrollments WHERE pupil_id = ?", [id]);
			db.run("DELETE FROM pupils WHERE id = ?", [id]);
		}
	});
});

const list = async (): Promise<List> => {
	const body = await getJson(await useTestAPI("Degrees.list", { UrlArgs: { year: YEAR } }));
	expectBody(body, z_DegreesList);
	return body.data;
};
const title = (pupilId: number, instrumentId: number) => ({ kind: "ptyxio" as const, pupil_id: pupilId, instrument_id: instrumentId });
const number = (start: number | null, titles: ReturnType<typeof title>[]) =>
	useTestAPI("Degrees.number", { RequestObject: { school_year: YEAR, start, titles } });

test("--degrees-- anonymous callers get nothing", async () => {
	expect((await rawAPI("GET", `/degrees/list/${YEAR}`)).status).toBe(401);
	expect((await rawAPI("PUT", "/degrees/degree", {})).status).toBe(401);
	expect((await rawAPI("PUT", "/degrees/numbers", {})).status).toBe(401);
});

test("--degrees-- a bad school year is a 400", async () => {
	expect((await useTestAPI("Degrees.list", { UrlArgs: { year: "2040-2042" } })).status).toBe(400);
});

test.skipIf(!reachable)("--degrees-- one title per linked candidate of the year's Πρακτικά, computed from them", async () => {
	const data = await list();
	expect(data.degrees.map((d) => d.key)).toEqual([`ptyxio:${ids[0]}:0`, `ptyxio:${ids[1]}:44`]);
	expect(data.unlinked).toBe(2);
	const [byz, singing] = data.degrees;
	expect(byz!.minutes_id).toBe(minutesId);
	expect(byz!.defaults.title).toBe("ΠΤΥΧΙΟΝ ΒΥΖΑΝΤΙΝΗΣ ΜΟΥΣΙΚΗΣ");
	expect(byz!.defaults.grade).toBe("ΑΡΙΣΤΑ");
	expect(byz!.defaults.narrative).toContain("ἐνώπιον τῆς διὰ τῆς ὑπ’ ἀριθμ. 100/01.06.2041 ὁρισθείσης ἐπιτροπῆς");
	expect(byz!.defaults.narrative).toContain("τῆς ἐκπροσώπου τοῦ **ΥΠΠΟ** κας Μαρίας Δοκιμαστικῆ");
	expect(byz!.defaults.president.name).toBe("Δοκιμαστικός Πρόεδρος");
	expect(singing!.defaults.title).toBe("ΠΤΥΧΙΟΝ\nΕΛΛΗΝΙΚΟΥ ΠΑΡΑΔΟΣΙΑΚΟΥ ΤΡΑΓΟΥΔΙΟΥ");
	expect(singing!.defaults.grades).toHaveLength(13);
	expect(singing!.defaults.gender).toBe("F");
	expect(data.degrees.every((d) => d.number === null && Object.keys(d.overrides).length === 0)).toBe(true);
});

test.skipIf(!reachable)("--degrees-- numbering in order, conflicts, edits and the birth place", async () => {
	const [a, b] = [title(ids[0]!, 0), title(ids[1]!, 44)];
	expect((await number(START, [a, b])).status).toBe(200);
	let data = await list();
	expect(data.degrees.map((d) => d.number)).toEqual([START, START + 1]);
	expect(data.next_number).toBeGreaterThanOrEqual(START + 2);

	// Numbers follow the list's order (Βυζαντινή first), not the order the titles are sent in. Both are chosen, so the
	// first may take the number the second holds.
	expect((await number(START + 1, [b, a])).status).toBe(200);
	const numbers = async () => (await list()).degrees.map((d) => d.number);
	expect(await numbers()).toEqual([START + 1, START + 2]);

	// One alone may not take a number the other holds, and a refusal changes nothing.
	expect((await number(START + 1, [b])).status).toBe(409);
	const taken = await useTestAPI("Degrees.save", { RequestObject: { school_year: YEAR, ...a, number: START + 2, overrides: {} } });
	expect(taken.status).toBe(409);
	expect(await numbers()).toEqual([START + 1, START + 2]);

	const saved = await useTestAPI("Degrees.save", {
		RequestObject: { school_year: YEAR, ...a, number: START + 1, overrides: { birth_place: "Ἀθήνας", grade: "ΛΙΑΝ ΚΑΛΩΣ" } },
	});
	expect(saved.status).toBe(200);
	data = await list();
	const first = data.degrees.find((d) => d.pupil_id === ids[0])!;
	expect(first.number).toBe(START + 1);
	expect(first.overrides).toEqual({ birth_place: "Ἀθήνας", grade: "ΛΙΑΝ ΚΑΛΩΣ" });
	expect(first.defaults.grade).toBe("ΑΡΙΣΤΑ");

	// Taking the numbers away leaves the edits; a title with neither has no row.
	expect((await number(null, [a, b])).status).toBe(200);
	data = await list();
	expect(data.degrees.map((d) => d.number)).toEqual([null, null]);
	expect(data.degrees.find((d) => d.pupil_id === ids[0])!.overrides.birth_place).toBe("Ἀθήνας");
	const rows = withLocalDb((db) => db.query("SELECT COUNT(*) AS n FROM degrees WHERE pupil_id = ?").get(ids[1]!) as { n: number } | null);
	expect(rows?.n).toBe(0);
});
