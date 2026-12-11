import { afterAll, expect, test } from "bun:test";
import { currentSchoolYearStart, schoolYearOf } from "@lib/pupils/years";
import { Random as R } from "@lib/random.ts";
import { type APIResponse } from "@lib/routes/index.client.ts";
import { rawAPI } from "../rawAPI.ts";
import { withLocalDb } from "../localDb.ts";
import { departmentInstrument, getJson, useTestAPI } from "../testHelpers.ts";

// The public registration form (Pupils.post, lib/api/routes/pupils.ts): a second press or a retry answers the
// enrollment already written; the answer carries an identity token, so a further department goes to the same pupil
// (even with the placeholder ΑΜΚΑ); the ΑΜΚΑ is exactly 11 digits; the teacher and instrument must be the department's.

const YEAR = schoolYearOf(currentSchoolYearStart());
const fakeAmka = () => `99${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`; // day 99: no real person
const registration = (amka: string, fields: Record<string, unknown> = {}) => ({
	am: "000",
	amka,
	first_name: "Δοκιμαστικός",
	last_name: "Μαθητής",
	fathers_name: "Δοκιμαστικός",
	birth_date: Date.UTC(2012, 2, 4),
	road: "Δοκιμαστική",
	number: 1,
	tk: 10000,
	region: "Δοκιμή",
	telephone: "-",
	cellphone: "6900000006",
	email: `pupils.test.form.${R.hex(4)}@example.com`,
	registration_year: YEAR,
	class_year: "Υπό Κατάταξη",
	class_id: 0 as 0 | 1 | 2,
	teacher_id: -1,
	instrument_id: 0,
	date: Date.now(),
	pass: false,
	...fields,
});

const created: number[] = [];
afterAll(async () => {
	for (const id of new Set(created)) await useTestAPI("Pupils.delete", { RequestObject: { id, unsubscribe: true } });
});

const post = async (body: ReturnType<typeof registration>) => {
	const res = await useTestAPI("Pupils.post", { RequestObject: body as never }, false);
	expect(res.status).toBe(200);
	const data = (await getJson<APIResponse["Pupils.post"]>(res)).data as APIResponse["Pupils.post"];
	created.push(data.pupilId);
	return data;
};
const recordOf = async (pupilId: number) => (await getJson<APIResponse["Pupils.get"]>(await useTestAPI("Pupils.get", { UrlArgs: { id: pupilId } }))).data;

test("--registration-- a second press of «Εγγραφή» answers the same enrollment: no second row, the fee unchanged", async () => {
	const body = registration(fakeAmka(), { class_year: "Α' Έτος" });
	const first = await post(body);
	const priced = (await recordOf(first.pupilId)).enrollments;
	expect(priced).toHaveLength(1);

	// The same form again (a double click, or a retry after a timeout), then once more with another class year.
	const again = await post(body);
	expect(again).toMatchObject({ insertId: first.insertId, pupilId: first.pupilId, am: first.am });
	const changed = await post({ ...body, class_year: "Β' Έτος" });
	expect(changed.insertId).toBe(first.insertId);
	const after = (await recordOf(first.pupilId)).enrollments;
	expect(after).toHaveLength(1);
	expect(after[0]).toMatchObject({ id: first.insertId, class_year: "Α' Έτος", total_payment: priced[0].total_payment });

	// Through the identification as well.
	const found = await getJson<APIResponse["Pupils.identify"]>(
		await useTestAPI("Pupils.identify", { RequestObject: { by: "am", am: first.am!, proof: body.amka } }, false),
	);
	expect((await post({ ...body, identity: found.data.token } as never)).insertId).toBe(first.insertId);
	expect((await recordOf(first.pupilId)).enrollments).toHaveLength(1);
});

test("--registration-- the answer's token registers the same pupil in another department, even with the placeholder ΑΜΚΑ", async () => {
	const placeholder = "0".repeat(11);
	const first = await post(registration(placeholder));
	expect(first.am).not.toBeNull();
	expect(first.token?.length).toBeGreaterThan(20);

	const instrument = await departmentInstrument(1);
	const second = await post(registration(placeholder, { class_id: 1, instrument_id: instrument, identity: first.token }));
	expect(second.pupilId).toBe(first.pupilId);
	expect(second.am).toBe(first.am);
	expect(second.insertId).not.toBe(first.insertId);
	expect(second.token?.length).toBeGreaterThan(20);
	expect((await recordOf(first.pupilId)).enrollments.map((row) => row.class_id).sort()).toEqual([0, 1]);
});

test("--registration-- two presses at the same moment write one enrollment, and the counter follows the rows", async () => {
	const total = async () => (await getJson<APIResponse["Pupils.getTotal"]>(await useTestAPI("Pupils.getTotal"))).data.total;
	const body = registration(fakeAmka());
	const first = await post(body);
	const counted = await total();
	// The same pupil (same ΑΜΚΑ, surname and birth date) in another department, sent twice at once.
	const other = { ...body, class_id: 1 as const, instrument_id: await departmentInstrument(1) };
	const [a, b] = await Promise.all([post(other), post(other)]);
	expect(a.pupilId).toBe(first.pupilId);
	expect(b.insertId).toBe(a.insertId);
	expect((await recordOf(first.pupilId)).enrollments).toHaveLength(2);
	expect(await total()).toBe(counted + 1);
});

test("--registration-- a newsletter sign-up still waiting for its link is subscribed by the registration", async () => {
	const body = registration(fakeAmka());
	const rowOf = () =>
		withLocalDb(
			(db) =>
				db.query("SELECT confirmed, confirm_token FROM email_subscriptions WHERE email = ?").get(body.email) as {
					confirmed: number;
					confirm_token: string | null;
				} | null,
		);
	expect((await useTestAPI("EmailSubscriptions.emailSubscribe", { RequestObject: { email: body.email } }, false)).status).toBe(200);
	const pending = rowOf();
	if (pending === null) return; // no local database file (another dev setup): the API checks above still ran
	expect(pending.confirmed).toBe(0);

	await post(body);
	expect(rowOf()).toEqual({ confirmed: 1, confirm_token: null });
});

test("--registration-- the birth place is stored when given, and a later form without it keeps it", async () => {
	const body = registration(fakeAmka(), { birth_place: " Λάρισα " });
	const first = await post(body);
	expect((await recordOf(first.pupilId)).pupil.birth_place).toBe("Λάρισα");

	// The identified pupil's pre-fill carries it; a form that does not ask it (a lower class) leaves it (the contact
	// details are refreshed even when the enrollment is already there).
	const found = await getJson<APIResponse["Pupils.identify"]>(
		await useTestAPI("Pupils.identify", { RequestObject: { by: "am", am: first.am!, proof: body.amka } }, false),
	);
	expect(found.data.pupil.birth_place).toBe("Λάρισα");
	const { birth_place: _, ...without } = body;
	await post({ ...without, identity: found.data.token } as never);
	expect((await recordOf(first.pupilId)).pupil.birth_place).toBe("Λάρισα");
});

test("--registration-- the ΑΜΚΑ is exactly 11 digits", async () => {
	for (const amka of ["12345678 90", "1234567890", "1234567890a"]) {
		const res = await rawAPI("POST", "/pupils", registration(amka));
		expect(res.status).toBe(400);
		const json = await res.json();
		expect(json.details?.properties?.amka?.errors?.[0]).toBe("Ο ΑΜΚΑ αποτελείται μόνο από 11 ψηφία");
	}
});

test("--registration-- the teacher and the instrument must be the chosen department's", async () => {
	const classes = (await getJson<APIResponse["Teachers.getClasses"]>(await useTestAPI("Teachers.getClasses", undefined, false))).data as {
		teacher_id: number;
		class_id: number;
	}[];
	const byzantine = new Set(classes.filter((row) => row.class_id === 0).map((row) => row.teacher_id));
	const outsider = classes.find((row) => row.class_id !== 0 && !byzantine.has(row.teacher_id))?.teacher_id;

	const refused = async (fields: Record<string, unknown>, field: "teacher_id" | "instrument_id") => {
		const res = await rawAPI("POST", "/pupils", registration(fakeAmka(), fields));
		expect(res.status).toBe(400);
		const json = await res.json();
		expect(json.details?.properties?.[field]?.errors?.length).toBe(1);
	};
	if (outsider !== undefined) await refused({ class_year: "Α' Έτος", teacher_id: outsider }, "teacher_id");
	await refused({ class_year: "Α' Έτος", teacher_id: 999999 }, "teacher_id");
	// Βυζαντινή has no instrument; Παραδοσιακή needs one of its own type, never an Ευρωπαϊκή one.
	await refused({ instrument_id: await departmentInstrument(1) }, "instrument_id");
	await refused({ class_id: 1, instrument_id: 0 }, "instrument_id");
	await refused({ class_id: 1, instrument_id: await departmentInstrument(2) }, "instrument_id");

	// A teacher of the department is accepted.
	const teacher = [...byzantine][0];
	if (teacher !== undefined) {
		const ok = await post(registration(fakeAmka(), { class_year: "Α' Έτος", teacher_id: teacher }));
		expect((await recordOf(ok.pupilId)).enrollments[0].teacher_id).toBe(teacher);
	}
});
