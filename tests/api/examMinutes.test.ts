/**
 * «Πρακτικά» of the exams (ExamMinutes.*): a Πρακτικό is stored whole (names as typed), listed by year and kind with
 * the candidates it can take, replaced, and deleted. Every Πρακτικό a test creates is deleted at its end. Made-up names.
 */
import { z_Minutes, z_MinutesList } from "@lib/api/schemas";
import type { MinutesDoc } from "@lib/documents/minutes";
import { type APIResponse } from "@lib/routes/index.client";
import { expect, test } from "bun:test";
import { rawAPI } from "../rawAPI";
import { expectBody, getJson, sessionCookieOf, testEnv, useTestAPI } from "../testHelpers";

const YEAR = "2025-2026";
type List = APIResponse["ExamMinutes.list"];

const list = async (kind: "final" | "placement" = "final"): Promise<List> => {
	const body = await getJson(await useTestAPI("ExamMinutes.list", { UrlArgs: { year: YEAR, kind } }));
	expectBody(body, z_MinutesList);
	return body.data;
};

const doc = (patch: Partial<MinutesDoc> = {}): MinutesDoc => ({
	kind: "final",
	school_year: YEAR,
	department: "par-14",
	department_title: "Παραδοσιακού Κλαρίνου",
	exam_date: "2026-06-25",
	exam_time: "18:00",
	decision: "100/01.06.2026",
	name_order: "last_first",
	committee: [
		{ teacher_id: null, name: "Δοκιμαστικός Πρόεδρος", name_acc: "", role: "Διευθυντή της Σχολής, ως Πρόεδρο" },
		{ teacher_id: null, name: "Δοκιμαστική Ελένη", name_acc: "", role: "Διδάσκουσα Νέι, ως μέλος" },
	],
	representative: { name: "Δοκιμαστική Μαρία", gender: "F" },
	entries: [
		{ pupil_id: null, exam: "ptyxio", first_name: "Ορέστης", last_name: "Δοκιμαστικός", father: "Πέτρος", title: "ΠΤΥΧΙΟ", grade: "" },
		{ pupil_id: null, exam: "diploma", first_name: "Αλκμήνη", last_name: "Δοκιμαστική", father: "Νίκος", title: "ΔΙΠΛΩΜΑ", grade: "Άριστα" },
	],
	section: "",
	instrument: "",
	...patch,
});

const save = (id: number | null, minutes: MinutesDoc) => useTestAPI("ExamMinutes.save", { RequestObject: { id, ...minutes } });
/** A session of the test admin, for raw requests the typed helper would refuse before sending. */
const adminCookie = async () => sessionCookieOf(await rawAPI("POST", "/auth/login", { email: testEnv.TEST_EMAIL, password: testEnv.TEST_PASSWORD }))!;
const remove = (id: number) => useTestAPI("ExamMinutes.delete", { UrlArgs: { id } });

test("--exam-minutes-- anonymous callers get nothing", async () => {
	expect((await rawAPI("GET", `/exam-minutes/list/${YEAR}/final`)).status).toBe(401);
	expect((await rawAPI("GET", "/exam-minutes/1")).status).toBe(401);
	expect((await rawAPI("PUT", "/exam-minutes", { id: null, ...doc() })).status).toBe(401);
	expect((await rawAPI("DELETE", "/exam-minutes/1")).status).toBe(401);
});

test("--exam-minutes-- a bad year or kind is a 400", async () => {
	expect((await useTestAPI("ExamMinutes.list", { UrlArgs: { year: "2025", kind: "final" } })).status).toBe(400);
	expect((await useTestAPI("ExamMinutes.list", { UrlArgs: { year: YEAR, kind: "other" } })).status).toBe(400);
	expect((await useTestAPI("ExamMinutes.list", { UrlArgs: { year: "2025-2027", kind: "final" } })).status).toBe(400);
});

test("--exam-minutes-- the candidates are the ticked sheets (final) or the placed pupils (placement)", async () => {
	const final = await list();
	for (const c of final.candidates) {
		expect(c.department).toMatch(/^(byz|par-\d+)$/);
		expect(["ptyxio", "diploma"]).toContain(c.exam);
		expect(c.title).toBe(c.exam === "ptyxio" ? "ΠΤΥΧΙΟ" : "ΔΙΠΛΩΜΑ");
		expect(final.departments.some((d) => d.key === c.department)).toBe(true);
	}
	for (const c of final.candidates) expect(c.flagged).toBe(true);
	expect([final.exam_date, final.decision]).toEqual(["", ""]);
	const placement = await list("placement");
	for (const c of placement.candidates) {
		expect(c.department).toMatch(/^(byz|par-\d+)$/);
		expect(c.exam).toBe("");
		expect(c.title).not.toBe("");
		expect(typeof c.flagged).toBe("boolean");
		// Βυζαντινή writes the class as «Ε έτος», Παραδοσιακή with the keraia («Α΄ Ανωτέρα»).
		expect(c.title).not.toContain("'");
	}
	expect(new Set(placement.candidates.map((c) => `${c.pupil_id}:${c.department}`)).size).toBe(placement.candidates.length);
	expect(final.teachers.length).toBeGreaterThan(0);
});

test("--exam-minutes-- create, read, replace and delete a Πρακτικό", async () => {
	const created = await getJson(await save(null, doc()));
	const id: number = created.data.id;
	expect(id).toBeGreaterThan(0);
	try {
		const got = await getJson(await useTestAPI("ExamMinutes.get", { UrlArgs: { id } }));
		expectBody(got, z_Minutes);
		expect(got.data).toMatchObject({ id, ...doc() });

		const listed = (await list()).minutes.find((m) => m.id === id);
		expect(listed?.entries).toHaveLength(2);
		expect((await list()).departments.some((d) => d.key === "par-14")).toBe(true);
		// Another kind does not list it.
		expect((await list("placement")).minutes.some((m) => m.id === id)).toBe(false);

		const changed = doc({ exam_time: "10:30", entries: doc().entries.slice(1), name_order: "first_last" });
		expect((await getJson(await save(id, changed))).data.id).toBe(id);
		const after = await getJson(await useTestAPI("ExamMinutes.get", { UrlArgs: { id } }));
		expect(after.data).toMatchObject({ exam_time: "10:30", name_order: "first_last", entries: changed.entries });
		expect(after.data.updated_at).toBeGreaterThanOrEqual(after.data.created_at);
	} finally {
		expectBody(await getJson(await remove(id)), "Το πρακτικό διαγράφηκε");
	}
	expect((await useTestAPI("ExamMinutes.get", { UrlArgs: { id } })).status).toBe(404);
	expect((await remove(id)).status).toBe(404);
	expect((await save(id, doc())).status).toBe(404);
});

test("--exam-minutes-- a placement Πρακτικό keeps its committee letter and ΟΡΓΑΝΟ column, and lists only as placement", async () => {
	const placement = doc({
		kind: "placement",
		department: "par-12",
		department_title: "Σχολή Παραδοσιακής Μουσικής – Τμήμα Οργάνων πανελληνίου και ευρύτερου ανατολικού ρεπερτορίου (Χορδόφωνα: Βιολί)",
		exam_date: "2025-10-16",
		name_order: "last_first",
		section: "Γ",
		instrument: "Βιολί",
		entries: [{ pupil_id: null, exam: "", first_name: "Ορέστης", last_name: "Δοκιμαστικός", father: "Πέτρος", title: "Α΄ Ανωτέρα", grade: "" }],
	});
	const id: number = (await getJson(await save(null, placement))).data.id;
	try {
		const got = await getJson(await useTestAPI("ExamMinutes.get", { UrlArgs: { id } }));
		expectBody(got, z_Minutes);
		expect(got.data).toMatchObject({ kind: "placement", section: "Γ", instrument: "Βιολί", entries: placement.entries });
		expect((await list("placement")).minutes.some((m) => m.id === id)).toBe(true);
		expect((await list()).minutes.some((m) => m.id === id)).toBe(false);
	} finally {
		expectBody(await getJson(await remove(id)), "Το πρακτικό διαγράφηκε");
	}
});

test("--exam-minutes-- invalid input is a 400 and stores nothing", async () => {
	const before = (await list()).minutes.length;
	const cookie = await adminCookie();
	/** The status of a save that must be refused; one that went through anyway is deleted before the test fails. */
	const put = async (minutes: MinutesDoc) => {
		const res = await rawAPI("PUT", "/exam-minutes", { id: null, ...minutes }, cookie);
		if (res.ok) await remove((await res.json()).data.id);
		return res.status;
	};
	expect(await put(doc({ exam_time: "25:00" }))).toBe(400);
	expect(await put(doc({ exam_date: "25/06/2026" }))).toBe(400);
	expect(await put(doc({ department: "eur-1" }))).toBe(400);
	expect(await put(doc({ committee: [] }))).toBe(400);
	expect(await put(doc({ school_year: "2025-2027" }))).toBe(400);
	expect(await put(doc({ kind: "placement", section: "ΑΒΓΔΕ" }))).toBe(400);
	expect((await list()).minutes.length).toBe(before);
});
