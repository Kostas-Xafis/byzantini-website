/**
 * «Δελτία Υποψηφίων» (ExamSheets.*): the sheets are computed from the register, edits are stored as overrides and
 * dropped by an empty save, the department batch is kept, and the teachers' signatures are private files that only a
 * signed-in admin can load. Every change made here is undone at the end of its test.
 */
import { z_ExamSheetsList } from "@lib/api/schemas";
import { type APIResponse } from "@lib/routes/index.client";
import { expect, test } from "bun:test";
import { rawAPI } from "../rawAPI";
import { expectBody, getJson, sessionCookieOf, testEnv, useTestAPI } from "../testHelpers";

const YEAR = "2025-2026";
type List = APIResponse["ExamSheets.list"];

const list = async (kind: "ptyxio" | "diploma" = "ptyxio"): Promise<List> => {
	const body = await getJson<List>(await useTestAPI("ExamSheets.list", { UrlArgs: { year: YEAR, kind } }));
	expectBody(body, z_ExamSheetsList);
	return body.data;
};

/** A session of the test admin, for raw requests the typed helper would refuse before sending. */
const adminCookie = async () => sessionCookieOf(await rawAPI("POST", "/auth/login", { email: testEnv.TEST_EMAIL, password: testEnv.TEST_PASSWORD }))!;

/** A 1×1 PNG. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

test("--exam-sheets-- anonymous callers get nothing", async () => {
	expect((await rawAPI("GET", `/exam-sheets/list/${YEAR}/ptyxio`)).status).toBe(401);
	expect((await rawAPI("GET", "/teachers/signature/1")).status).toBe(401);
	expect((await rawAPI("GET", "/exam-sheets/stamp")).status).toBe(401);
	expect((await rawAPI("DELETE", "/exam-sheets/stamp")).status).toBe(401);
	expect((await rawAPI("GET", "/exam-sheets/font")).status).toBe(401);
	expect((await rawAPI("PUT", "/exam-sheets/sheet", {})).status).toBe(401);
});

test("--exam-sheets-- a bad year or kind is a 400", async () => {
	const res = await useTestAPI("ExamSheets.list", { UrlArgs: { year: "2025", kind: "ptyxio" } });
	expect(res.status).toBe(400);
	expect((await useTestAPI("ExamSheets.list", { UrlArgs: { year: YEAR, kind: "other" } })).status).toBe(400);
});

test("--exam-sheets-- every sheet is a candidate of the final class, with the register's data", async () => {
	const data = await list();
	for (const sheet of data.sheets) {
		expect(sheet.key).toBe(`${sheet.pupil_id}:${sheet.instrument_id}`);
		expect(sheet.department).toBe(sheet.class_id === 0 ? "byz" : `par-${sheet.instrument_id}`);
		expect(sheet.defaults.rows.at(-1)?.year).toBe(YEAR);
		expect(sheet.defaults.narrative).toContain(YEAR);
		expect(data.batches[sheet.department]).toBeDefined();
	}
	const diploma = await list("diploma");
	for (const sheet of diploma.sheets) expect(sheet.defaults.rows.every((r) => /ΔΙΠΛΩΜΑΤΟΣ|Διπλώματος/.test(r.level))).toBe(true);
});

test("--exam-sheets-- an edit is stored as an override and an empty save drops it", async () => {
	const before = await list();
	const sheet = before.sheets[0];
	if (!sheet) return console.warn("no candidates in the local database: skipped");
	const previous = sheet.overrides;
	const save = (overrides: object) =>
		useTestAPI("ExamSheets.save", {
			RequestObject: { school_year: YEAR, kind: "ptyxio", pupil_id: sheet.pupil_id, instrument_id: sheet.instrument_id, overrides },
		});

	expectBody(await getJson(await save({ name: "Δοκιμαστικὸ Ὄνομα", included: true })), "Το δελτίο αποθηκεύτηκε");
	const edited = (await list()).sheets.find((s) => s.key === sheet.key)!;
	expect(edited.overrides).toEqual({ name: "Δοκιμαστικὸ Ὄνομα", included: true });
	expect(edited.defaults).toEqual(sheet.defaults);

	// «Επαναφορά» (no `included`) drops the edits but keeps the candidate ticked.
	expectBody(await getJson(await save({})), "Το δελτίο επανήλθε στα στοιχεία του Μαθητολογίου");
	expect((await list()).sheets.find((s) => s.key === sheet.key)!.overrides).toEqual({ included: true });

	// An explicit `included: false` unticks it; nothing left, the row goes.
	expectBody(await getJson(await save({ included: false })), "Το δελτίο επανήλθε στα στοιχεία του Μαθητολογίου");
	expect((await list()).sheets.find((s) => s.key === sheet.key)!.overrides).toEqual({});

	await save({ included: false, ...previous });
});

test("--exam-sheets-- an edit saved without `included` keeps the stored tick", async () => {
	const sheet = (await list()).sheets[0];
	if (!sheet) return console.warn("no candidates in the local database: skipped");
	const previous = sheet.overrides;
	const save = (overrides: object) =>
		useTestAPI("ExamSheets.save", {
			RequestObject: { school_year: YEAR, kind: "ptyxio", pupil_id: sheet.pupil_id, instrument_id: sheet.instrument_id, overrides },
		});
	await save({ included: true });
	expectBody(await getJson(await save({ father: "Δοκιμαστικός" })), "Το δελτίο αποθηκεύτηκε");
	expect((await list()).sheets.find((s) => s.key === sheet.key)!.overrides).toEqual({ father: "Δοκιμαστικός", included: true });
	await save({ included: false, ...previous });
});

test("--exam-sheets-- the decisions are replaced in one go; a bad year is a 400 and erases nothing", async () => {
	const get = async () => (await getJson<APIResponse["ExamSheets.decisions"]>(await useTestAPI("ExamSheets.decisions"))).data;
	const previous = await get();
	const put = (decisions: { year: string; decision: string }[]) => useTestAPI("ExamSheets.saveDecisions", { RequestObject: decisions });
	try {
		const invalid = await rawAPI("PUT", "/exam-sheets/decisions", [{ year: "2025-26", decision: "1/01.01.2025" }], await adminCookie());
		expect(invalid.status).toBe(400);
		expect(await get()).toEqual(previous);

		const next = [...previous.filter((d) => d.year !== "2099-2100"), { year: "2099-2100", decision: " 999/01.10.2099 " }];
		expect((await put(next)).status).toBe(200);
		const saved = await get();
		expect(saved.find((d) => d.year === "2099-2100")?.decision).toBe("999/01.10.2099");
		expect(saved.filter((d) => d.year !== "2099-2100")).toEqual(previous.filter((d) => d.year !== "2099-2100"));

		// An empty decision removes that year only.
		expect((await put([...previous, { year: "2099-2100", decision: "" }])).status).toBe(200);
		expect(await get()).toEqual(previous);
	} finally {
		await put(previous);
	}
});

test("--exam-sheets-- nobody is ticked by default; a department is ticked and unticked in one go, keeping other edits", async () => {
	const before = await list();
	const department = before.sheets[0]?.department;
	if (!department) return console.warn("no candidates in the local database: skipped");
	const group = before.sheets.filter((s) => s.department === department);
	expect(group.every((s) => s.defaults.included === false)).toBe(true);
	if (group.some((s) => Object.keys(s.overrides).length > 0)) return console.warn("the department has stored edits: skipped");
	const sheets = group.map((s) => ({ pupil_id: s.pupil_id, instrument_id: s.instrument_id }));
	const first = group[0]!;
	const setIncluded = (included: boolean, which = sheets) =>
		useTestAPI("ExamSheets.setIncluded", { RequestObject: { school_year: YEAR, kind: "ptyxio", sheets: which, included } });
	const saveFirst = (overrides: object) =>
		useTestAPI("ExamSheets.save", {
			RequestObject: { school_year: YEAR, kind: "ptyxio", pupil_id: first.pupil_id, instrument_id: first.instrument_id, overrides },
		});

	await saveFirst({ father: "Δοκιμαστικός" });
	expect((await setIncluded(true)).status).toBe(200);
	let after = (await list()).sheets.filter((s) => s.department === department);
	expect(after.every((s) => s.overrides.included === true)).toBe(true);
	expect(after.find((s) => s.key === first.key)!.overrides).toEqual({ father: "Δοκιμαστικός", included: true });

	expect((await setIncluded(false)).status).toBe(200);
	after = (await list()).sheets.filter((s) => s.department === department);
	expect(after.find((s) => s.key === first.key)!.overrides).toEqual({ father: "Δοκιμαστικός" });
	expect(after.filter((s) => s.key !== first.key).every((s) => Object.keys(s.overrides).length === 0)).toBe(true);
	await saveFirst({});
});

test("--exam-sheets-- the department batch is kept", async () => {
	const before = await list();
	const department = Object.keys(before.batches)[0];
	if (!department) return console.warn("no candidates in the local database: skipped");
	const previous = before.batches[department]!;
	const saveBatch = (batch: typeof previous) =>
		useTestAPI("ExamSheets.saveBatch", { RequestObject: { school_year: YEAR, kind: "ptyxio", department, ...batch } });

	expect((await saveBatch({ protocol: "99", date: "2026-03-31", exam_month: "ΙΟΥΝΙΟΥ 2026" })).status).toBe(200);
	expect((await list()).batches[department]).toEqual({ protocol: "99", date: "2026-03-31", exam_month: "ΙΟΥΝΙΟΥ 2026" });
	await saveBatch(previous);
	const invalid = await rawAPI("PUT", "/exam-sheets/batch", { school_year: YEAR, kind: "ptyxio", department: "x", ...previous }, await adminCookie());
	expect(invalid.status).toBe(400);
});

test("--exam-sheets-- a teacher's signature (Teachers.signature*) is uploaded, served only to admins and deleted", async () => {
	const { signers } = await list();
	const teacher = signers.find((s) => !s.signature);
	if (!teacher) return console.warn("every teacher has a signature: skipped");

	const wrongType = await useTestAPI("Teachers.signatureUpload", { RequestObject: new Blob(["x"], { type: "text/plain" }), UrlArgs: { id: teacher.id } });
	expect(wrongType.status).toBe(415);

	const upload = await useTestAPI("Teachers.signatureUpload", { RequestObject: new Blob([PNG], { type: "image/png" }), UrlArgs: { id: teacher.id } });
	expect(upload.status).toBe(200);
	const stored = (await list()).signers.find((s) => s.id === teacher.id)!;
	// The teacher record carries the key (the «Επεξεργασία» form previews it).
	const row = (await getJson<APIResponse["Teachers.getById"]>(await useTestAPI("Teachers.getById", { RequestObject: [teacher.id] }))).data;
	expect(row.signature).toBe(stored.signature);
	expect(stored.signature).toMatch(new RegExp(`^${teacher.id}-[0-9a-f-]+\\.png$`));

	const image = await useTestAPI("Teachers.signature", { UrlArgs: { id: teacher.id } });
	expect(image.status).toBe(200);
	expect(image.headers.get("content-type")).toBe("image/png");
	expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
	expect((await rawAPI("GET", `/teachers/signature/${teacher.id}`)).status).toBe(401);
	// Not a public file either.
	const publicFile = await fetch(new URL(`/signatures/${stored.signature}`, process.env.VITE_URL ?? "http://localhost:4321"));
	expect(publicFile.status).toBe(404);

	expect((await useTestAPI("Teachers.signatureDelete", { UrlArgs: { id: teacher.id } })).status).toBe(200);
	expect((await useTestAPI("Teachers.signature", { UrlArgs: { id: teacher.id } })).status).toBe(404);
});

test("--exam-sheets-- the school stamp is uploaded, served only to admins, and the previous one is restored", async () => {
	const before = (await list()).stamp;
	const previous = before ? await useTestAPI("ExamSheets.stamp") : null;
	const previousBlob = previous ? new Blob([await previous.arrayBuffer()], { type: previous.headers.get("content-type") ?? "image/png" }) : null;
	try {
		expect((await useTestAPI("ExamSheets.stampUpload", { RequestObject: new Blob(["x"], { type: "text/plain" }) })).status).toBe(415);
		expect((await useTestAPI("ExamSheets.stampUpload", { RequestObject: new Blob([PNG], { type: "image/png" }) })).status).toBe(200);
		const stamp = (await list()).stamp;
		expect(stamp).toMatch(/^stamp-[0-9a-f-]+\.png$/);
		const image = await useTestAPI("ExamSheets.stamp");
		expect(image.status).toBe(200);
		expect(new Uint8Array(await image.arrayBuffer())).toEqual(PNG);
		expect((await rawAPI("GET", "/exam-sheets/stamp")).status).toBe(401);
		expect((await fetch(new URL(`/signatures/${stamp}`, process.env.VITE_URL ?? "http://localhost:4321"))).status).toBe(404);

		expect((await useTestAPI("ExamSheets.stampDelete")).status).toBe(200);
		expect((await list()).stamp).toBe("");
		expect((await useTestAPI("ExamSheets.stamp")).status).toBe(404);
	} finally {
		if (previousBlob) await useTestAPI("ExamSheets.stampUpload", { RequestObject: previousBlob });
	}
});

test("--exam-sheets-- the header font is served to admins only (404 when it was never stored)", async () => {
	const font = await useTestAPI("ExamSheets.font");
	expect([200, 404]).toContain(font.status);
	if (font.status === 200) expect(font.headers.get("content-type")).toBe("font/ttf");
	expect((await fetch(new URL("/exam-sheets/anna-byzant.ttf", process.env.VITE_URL ?? "http://localhost:4321"))).status).toBe(404);
});
