/**
 * «Βοηθήματα» certificates (Certificates.*): the register's data for a pupil and for a year's placements, and the day
 * of the κατατακτήριες (the one thing stored). Every change made here is undone at the end of its test.
 */
import { z_CertificatePlacements, z_CertificatePupilData } from "@lib/api/schemas";
import { type APIResponse } from "@lib/routes/index.client";
import { expect, test } from "bun:test";
import { rawAPI } from "../rawAPI";
import { expectBody, getJson, sessionCookieOf, testEnv, useTestAPI } from "../testHelpers";

const YEAR = "2025-2026";
type Placements = APIResponse["Certificates.placements"];

const placements = async (year = YEAR): Promise<Placements> => {
	const body = await getJson<Placements>(await useTestAPI("Certificates.placements", { UrlArgs: { year } }));
	expectBody(body, z_CertificatePlacements);
	return body.data;
};

const adminCookie = async () => sessionCookieOf(await rawAPI("POST", "/auth/login", { email: testEnv.TEST_EMAIL, password: testEnv.TEST_PASSWORD }))!;

test("--certificates-- anonymous callers get nothing", async () => {
	expect((await rawAPI("GET", "/certificates/pupil/1")).status).toBe(401);
	expect((await rawAPI("GET", `/certificates/placements/${YEAR}`)).status).toBe(401);
	expect((await rawAPI("PUT", "/certificates/placement-date", { school_year: YEAR, date: "2025-10-16" })).status).toBe(401);
});

test("--certificates-- a pupil's register: every enrollment, the instruments' names and the principal's settings", async () => {
	const search = await getJson(await useTestAPI("Pupils.search", { RequestObject: { query: "", pageSize: 1 } }));
	const id = search.data.rows[0]?.id as number | undefined;
	if (!id) return console.warn("no pupils in the local database: skipped");
	const body = await getJson<APIResponse["Certificates.pupil"]>(await useTestAPI("Certificates.pupil", { UrlArgs: { id } }));
	expectBody(body, z_CertificatePupilData);
	expect(body.data.pupil.id).toBe(id);
	for (const e of body.data.enrollments) if (e.class_id === 1) expect(body.data.instruments[String(e.instrument_id)]).toBeString();

	expect((await useTestAPI("Certificates.pupil", { UrlArgs: { id: 99999999 } })).status).toBe(404);
});

test("--certificates-- a year's placements are that year's enrollments, marked or a first enrollment above the start", async () => {
	const data = await placements();
	expect(data.year).toBe(YEAR);
	for (const row of data.rows) {
		expect([0, 1]).toContain(row.class_id);
		expect(row.class_year).not.toBe("");
		if (row.class_id === 0) expect(row.instrument_id).toBe(0);
	}
	// The marked ones come first.
	const firstInferred = data.rows.findIndex((r) => !r.flagged);
	if (firstInferred >= 0) expect(data.rows.slice(firstInferred).every((r) => !r.flagged)).toBe(true);

	expect((await useTestAPI("Certificates.placements", { UrlArgs: { year: "2025" } })).status).toBe(400);
	expect((await useTestAPI("Certificates.placements", { UrlArgs: { year: "2025-2027" } })).status).toBe(400);
});

test("--certificates-- the day of the κατατακτήριες is stored per year and cleared with an empty date", async () => {
	const testYear = "2099-2100";
	const save = (date: string) => useTestAPI("Certificates.savePlacementDate", { RequestObject: { school_year: testYear, date } });
	try {
		expect((await placements(testYear)).exam_date).toBe("");
		expectBody(await getJson(await save("2099-10-16")), "Η ημερομηνία των κατατακτηρίων αποθηκεύτηκε");
		expect((await placements(testYear)).exam_date).toBe("2099-10-16");

		const invalid = await rawAPI("PUT", "/certificates/placement-date", { school_year: testYear, date: "16/10/2099" }, await adminCookie());
		expect(invalid.status).toBe(400);
		expect((await placements(testYear)).exam_date).toBe("2099-10-16");

		expectBody(await getJson(await save("")), "Η ημερομηνία των κατατακτηρίων διαγράφηκε");
		expect((await placements(testYear)).exam_date).toBe("");
	} finally {
		await save("");
	}
});
