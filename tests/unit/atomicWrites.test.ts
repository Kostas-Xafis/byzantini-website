/**
 * The multi-step writes are all-or-nothing (`executeBatch`, lib/utils.server.ts): the real route handlers run on an
 * in-memory SQLite database with every migration (`tests/fakeD1.ts`, whose `batch` is one transaction like D1's), and a
 * failure is injected halfway (`failOn`) to show nothing of the batch is left behind. Also: a sale can never oversell a
 * book, completing a payment twice changes nothing, files go only after their rows.
 *
 * The handlers are called directly (no middleware: no session needed). No dev server, no env file.
 */
import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { R2Bucket } from "@cloudflare/workers-types";
import { Bucket } from "@lib/bucket";
import { setTestDatabase } from "@lib/db";
import { executeBatch } from "@lib/utils.server";
import { getRoute, type APIEndpointNames } from "@lib/api/routes";
import { APIServer } from "@lib/api/routes/APIServer";
import { ServerCookies } from "@lib/api/routes/cookies";
import { currentSchoolYearStart, schoolYearOf } from "@lib/pupils/years";
import { FakeD1 } from "../fakeD1";

let db: FakeD1;
beforeEach(() => {
	db = new FakeD1();
	setTestDatabase(db.asD1());
});
afterAll(() => setTestDatabase(undefined));

/** Just enough of R2 for the routes: records the deleted keys, or fails every delete. */
class FakeR2 {
	deleted: string[] = [];
	failDelete = false;
	async delete(keys: string | string[]) {
		if (this.failDelete) throw new Error("R2 unavailable");
		this.deleted.push(...(Array.isArray(keys) ? keys : [keys]));
	}
}
let r2: FakeR2;
beforeEach(() => {
	r2 = new FakeR2();
	spyOn(Bucket, "getS3Bucket").mockImplementation(() => r2 as unknown as R2Bucket);
});
// The R2 fake and the console spies of `quiet` end with each test.
afterEach(() => mock.restore());

/** Runs a route's handler with a validated body, as `APIServer.handle` does after the middleware. */
async function call(endpoint: APIEndpointNames, body?: unknown, params: Record<string, unknown> = {}) {
	const route = getRoute(endpoint) as unknown as APIServer;
	const parsed = route.schema ? await (route.schema as any).parseAsync(body) : body;
	const request = new Request(`http://unit.test/api${route.path}`, { method: route.method });
	let response: Response;
	try {
		response = await route.handler({ params, body: parsed, request, cookies: new ServerCookies(request), env: undefined } as never);
	} catch (error) {
		response = APIServer.errorResponse(error);
	}
	return { status: response.status, json: (await response.json()) as { data?: any; message?: string; error?: string } };
}

const count = (table: string) => db.rows<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
/** The expected failures log (500s, failed file deletes): keep the test output clean. */
const quiet = () => {
	spyOn(console, "error").mockImplementation(() => {});
	spyOn(console, "warn").mockImplementation(() => {});
};

// ---------------------------------------------------------------------------------------------------------------------

test("executeBatch: a failing statement leaves nothing of the batch; the writes are logged with error = 1", async () => {
	quiet();
	await expect(executeBatch([["INSERT INTO wholesalers (name) VALUES (?)", ["Α"]], ["INSERT INTO no_such_table (x) VALUES (1)"]])).rejects.toThrow();
	expect(count("wholesalers")).toBe(0);
	expect(db.rows("SELECT query, error FROM query_logs")).toContainEqual({ query: "INSERT INTO wholesalers (name) VALUES (?)", error: 1 });
});

test("executeBatch: ??? and object arguments as in executeQuery; rows, changes and insertId per statement", async () => {
	const results = await executeBatch<{ id: number }>([
		["INSERT INTO wholesalers (name) VALUES (???)", ["Α"]],
		["INSERT INTO wholesalers (name) VALUES (???)", { name: "Β" }],
		["UPDATE wholesalers SET name = name || '!' WHERE id IN (???) RETURNING id", [1, 2, 99]],
		["SELECT id FROM wholesalers WHERE name = ?", ["Β!"]],
	]);
	expect(results.map((r) => r.insertId).slice(0, 2)).toEqual([1, 2]);
	expect(results[2]).toMatchObject({ changes: 2, rows: [{ id: 1 }, { id: 2 }] });
	expect(results[3].rows).toEqual([{ id: 2 }]);
	expect(db.rows("SELECT query FROM query_logs").length).toBe(3); // the SELECT is not logged
});

// ---- Books, payments, payoffs, wholesalers ---------------------------------------------------------------------------

/** A wholesaler (with its debt row) and a book: `quantity` copies at `price`, wholesale 4. */
async function seedBook(quantity = 3, price = 10) {
	const wholesaler = (await call("Wholesalers.post", { name: "Χονδρέμπορος" })).json.data.insertId as number;
	const book = (await call("Books.post", { title: "Βιβλίο", wholesaler_id: wholesaler, wholesale_price: 4, price, quantity, sold: 0 })).json.data
		.insertId as number;
	return { wholesaler, book };
}
const bookRow = (id: number) => db.rows<{ quantity: number; sold: number }>("SELECT quantity, sold FROM books WHERE id = ?", id)[0];
const payoffOf = (wholesaler: number) => db.rows<{ amount: number }>("SELECT amount FROM school_payoffs WHERE wholesaler_id = ?", wholesaler)[0]?.amount;
const sale = (book_id: number, book_amount: number) => call("Payments.post", { book_id, student_name: "Μαθητής", book_amount });

test("Payments.post never sells more copies than are left", async () => {
	const { book } = await seedBook(3);
	expect((await sale(book, 2)).status).toBe(200);
	expect(bookRow(book).sold).toBe(2);

	const tooMany = await sale(book, 2);
	expect(tooMany).toEqual({ status: 409, json: { error: "Δεν υπάρχουν αρκετά βιβλία" } });
	expect(bookRow(book).sold).toBe(2);
	expect(count("payments")).toBe(1);

	expect((await sale(book, 1)).status).toBe(200);
	expect(await sale(book, 1)).toEqual({ status: 409, json: { error: "Το βιβλίο δεν είναι διαθέσιμο" } });
	expect((await sale(9999, 1)).status).toBe(404);
	expect(bookRow(book)).toEqual({ quantity: 3, sold: 3 });
	expect(count("payments")).toBe(2);
});

test("Payments.post: two sales at the same moment of the last copies, exactly one is written", async () => {
	const { book } = await seedBook(3);
	const answers = await Promise.all([sale(book, 2), sale(book, 2)]);
	expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
	expect(bookRow(book).sold).toBe(2);
	expect(count("payments")).toBe(1);
});

test("Payments.post: a failure halfway writes neither the sale nor the stock change", async () => {
	quiet();
	const { book } = await seedBook(3);
	db.failOn = /UPDATE books SET sold/;
	expect((await sale(book, 1)).status).toBe(500);
	db.failOn = null;
	expect(count("payments")).toBe(0);
	expect(bookRow(book).sold).toBe(0);
});

test("Payments.complete twice changes nothing the second time; the total is what is still owed", async () => {
	const { book } = await seedBook(5, 10);
	const id = (await sale(book, 2)).json.data.insertId as number;
	const other = (await sale(book, 1)).json.data.insertId as number;
	expect((await call("Payments.getTotal")).json.data).toEqual({ total: 30 });

	expect((await call("Payments.updatePayment", { id, amount: 5 })).status).toBe(200); // part of it paid
	expect((await call("Payments.getTotal")).json.data).toEqual({ total: 15 });

	expect((await call("Payments.complete", [id])).status).toBe(200);
	const [done] = db.rows<{ amount: number; payment_date: number }>("SELECT amount, payment_date FROM payments WHERE id = ?", id);
	expect(done.amount).toBe(20);
	expect(done.payment_date).toBeGreaterThan(0);
	expect((await call("Payments.getTotal")).json.data).toEqual({ total: 10 });

	db.run("UPDATE payments SET payment_date = 1 WHERE id = ?", id); // a recognisable date
	expect((await call("Payments.complete", [id])).status).toBe(200);
	expect(db.rows("SELECT amount, payment_date FROM payments WHERE id = ?", id)).toEqual([{ amount: 20, payment_date: 1 }]);
	expect((await call("Payments.getTotal")).json.data).toEqual({ total: 10 });
	expect((await call("Payments.complete", [12345])).status).toBe(404);

	// An unpaid payment is never deleted.
	expect((await call("Payments.delete", [id, other])).status).toBe(200);
	expect(db.rows("SELECT id FROM payments")).toEqual([{ id: other }]);
});

test("Books.post writes the book and the wholesaler's debt together", async () => {
	quiet();
	const { wholesaler } = await seedBook(3); // 3 × 4
	expect(payoffOf(wholesaler)).toBe(12);
	db.failOn = /UPDATE school_payoffs/;
	const failed = await call("Books.post", { title: "Άλλο", wholesaler_id: wholesaler, wholesale_price: 5, price: 9, quantity: 2, sold: 0 });
	db.failOn = null;
	expect(failed.status).toBe(500);
	expect(count("books")).toBe(1);
	expect(payoffOf(wholesaler)).toBe(12);
	expect((await call("Payoffs.getTotal")).json.data).toEqual({ total: 12 });
});

test("Books.updateQuantity adds only the new copies to the debt, never lowers the stock", async () => {
	const { wholesaler, book } = await seedBook(3);
	expect((await call("Books.updateQuantity", { id: book, quantity: 5 })).status).toBe(200);
	expect(bookRow(book).quantity).toBe(5);
	expect(payoffOf(wholesaler)).toBe(12 + 2 * 4);
	// The same request again (a retry) adds nothing.
	expect((await call("Books.updateQuantity", { id: book, quantity: 5 })).status).toBe(200);
	expect(payoffOf(wholesaler)).toBe(20);
	expect((await call("Books.updateQuantity", { id: book, quantity: 4 })).status).toBe(409);
	expect(bookRow(book).quantity).toBe(5);
	expect(payoffOf(wholesaler)).toBe(20);
});

test("Books.delete removes the book with its payments in one batch", async () => {
	quiet();
	const { book } = await seedBook(3);
	await sale(book, 1);
	db.failOn = /DELETE FROM books/;
	expect((await call("Books.delete", [book])).status).toBe(500);
	db.failOn = null;
	expect(count("payments")).toBe(1);
	expect((await call("Books.delete", [book])).status).toBe(200);
	expect(count("payments") + count("books")).toBe(0);
});

test("Payoffs: a debt never rises through updateAmount; settling twice is harmless", async () => {
	const { wholesaler } = await seedBook(3);
	const [{ id }] = db.rows<{ id: number }>("SELECT id FROM school_payoffs WHERE wholesaler_id = ?", wholesaler);
	expect((await call("Payoffs.updateAmount", { id, amount: 13 })).status).toBe(409);
	expect((await call("Payoffs.updateAmount", { id, amount: 7 })).status).toBe(200);
	expect(payoffOf(wholesaler)).toBe(7);
	expect((await call("Payoffs.complete", [id])).status).toBe(200);
	expect((await call("Payoffs.complete", [id])).status).toBe(200);
	expect((await call("Payoffs.getTotal")).json.data).toEqual({ total: 0 });
});

test("Wholesalers: created with their debt row, deleted with their books and payments, all or nothing", async () => {
	quiet();
	db.failOn = /INSERT INTO school_payoffs/;
	expect((await call("Wholesalers.post", { name: "Χ" })).status).toBe(500);
	db.failOn = null;
	expect(count("wholesalers")).toBe(0);

	const { wholesaler, book } = await seedBook(3);
	expect(db.rows("SELECT wholesaler_id, amount FROM school_payoffs")).toEqual([{ wholesaler_id: wholesaler, amount: 12 }]);
	await sale(book, 1);
	db.failOn = /DELETE FROM wholesalers/;
	expect((await call("Wholesalers.delete", [wholesaler])).status).toBe(500);
	db.failOn = null;
	expect([count("school_payoffs"), count("books"), count("payments")]).toEqual([1, 1, 1]);
	expect((await call("Wholesalers.delete", [wholesaler])).status).toBe(200);
	expect([count("wholesalers"), count("school_payoffs"), count("books"), count("payments")]).toEqual([0, 0, 0, 0]);
});

// ---- Teachers, locations --------------------------------------------------------------------------------------------

const teacher = (fields: Record<string, unknown> = {}) => ({
	fullname: "Δοκιμαστικός Καθηγητής",
	amka: "",
	email: "",
	telephone: "",
	linktree: "",
	gender: "M",
	title: 0,
	visible: true,
	online: false,
	teacherClasses: [0, 1],
	priorities: [1, 2],
	registrations_number: ["10", ""],
	teacherLocations: [3],
	teacherInstruments: [5, 6],
	...fields,
});
const joinsOf = (id: number) => ({
	classes: db.rows("SELECT class_id, priority, registration_number FROM teacher_classes WHERE teacher_id = ? ORDER BY class_id", id),
	locations: db.rows("SELECT location_id FROM teacher_locations WHERE teacher_id = ?", id).length,
	instruments: db.rows("SELECT instrument_id FROM teacher_instruments WHERE teacher_id = ?", id).length,
});

test("Teachers.post and update write the teacher with all their classes, study centres and instruments, or nothing", async () => {
	quiet();
	// A class twice breaks the (teacher_id, class_id) key on the second insert: nothing of the teacher is kept.
	expect((await call("Teachers.post", teacher({ teacherClasses: [0, 0] }))).status).toBe(500);
	expect(count("teachers") + count("teacher_classes") + count("teacher_locations")).toBe(0);

	const id = (await call("Teachers.post", teacher())).json.data.insertId as number;
	expect(joinsOf(id)).toEqual({
		classes: [
			{ class_id: 0, priority: 1, registration_number: "10" },
			{ class_id: 1, priority: 2, registration_number: null },
		],
		locations: 1,
		instruments: 2,
	});

	// An update that fails halfway keeps the old name and every old link.
	expect((await call("Teachers.update", teacher({ id, fullname: "Νέο Όνομα", teacherClasses: [2, 2] }))).status).toBe(500);
	expect(db.rows("SELECT fullname FROM teachers WHERE id = ?", id)).toEqual([{ fullname: "Δοκιμαστικός Καθηγητής" }]);
	expect(joinsOf(id).classes).toHaveLength(2);

	expect((await call("Teachers.update", teacher({ id, fullname: "Νέο Όνομα", teacherClasses: [2], priorities: [3], teacherInstruments: [] }))).status).toBe(
		200,
	);
	expect(joinsOf(id)).toEqual({ classes: [{ class_id: 2, priority: 3, registration_number: "10" }], locations: 1, instruments: 0 });
	expect((await call("Teachers.update", teacher({ id: 9999 }))).status).toBe(404);
	expect(count("teacher_classes")).toBe(1);

	expect((await call("Teachers.markFormer", [id])).status).toBe(200);
	expect(db.rows("SELECT former, visible FROM teachers WHERE id = ?", id)).toEqual([{ former: 1, visible: 0 }]);
	expect(joinsOf(id)).toEqual({ classes: [], locations: 0, instruments: 0 });
});

test("Teachers.delete: the rows go in one batch, the files after (a failing file delete only orphans the file)", async () => {
	quiet();
	const id = (await call("Teachers.post", teacher())).json.data.insertId as number;
	db.run("UPDATE teachers SET cv = 'cv.pdf', picture = 'p.jpg', signature = 's.png' WHERE id = ?", id);

	db.failOn = /DELETE FROM teachers/;
	expect((await call("Teachers.delete", [id])).status).toBe(500);
	db.failOn = null;
	expect(count("teachers")).toBe(1);
	expect(joinsOf(id).classes).toHaveLength(2);
	expect(r2.deleted).toEqual([]);

	r2.failDelete = true;
	expect((await call("Teachers.delete", [id])).status).toBe(200);
	expect(count("teachers") + count("teacher_classes") + count("teacher_locations") + count("teacher_instruments")).toBe(0);
});

test("Teachers.fileDelete clears the row before the file goes", async () => {
	const id = (await call("Teachers.post", teacher())).json.data.insertId as number;
	db.run("UPDATE teachers SET cv = 'cv.pdf' WHERE id = ?", id);
	r2.failDelete = true;
	quiet();
	expect((await call("Teachers.fileDelete", { id, type: "cv" })).status).toBe(200);
	expect(db.rows("SELECT cv FROM teachers WHERE id = ?", id)).toEqual([{ cv: null }]);
});

test("Locations.delete removes the teachers' links to the location too", async () => {
	db.run(
		"INSERT INTO locations (id, name, address, areacode, municipality, telephones, map, image) VALUES (3, 'Κέντρο', 'Οδός', 1, 'Δήμος', '-', '', 'k.jpg')",
	);
	const id = (await call("Teachers.post", teacher())).json.data.insertId as number;
	expect((await call("Locations.delete", [3])).status).toBe(200);
	expect(joinsOf(id).locations).toBe(0);
	expect(r2.deleted).toEqual(["spoudastiria/k.jpg"]);
});

// ---- Announcements --------------------------------------------------------------------------------------------------

function seedAnnouncement() {
	const { lastInsertRowid } = db.run("INSERT INTO announcements (title, content, date) VALUES ('Τίτλος', 'Κείμενο', 1)");
	const id = Number(lastInsertRowid);
	db.run("INSERT INTO announcement_images (announcement_id, name, is_main) VALUES (?, 'a.jpg', 1), (?, 'b.jpg', 0)", id, id);
	return id;
}

test("Announcements.delete: rows first in one batch, then exactly their files", async () => {
	quiet();
	const id = seedAnnouncement();
	db.failOn = /DELETE FROM announcements/;
	expect((await call("Announcements.delete", [id])).status).toBe(500);
	db.failOn = null;
	expect([count("announcements"), count("announcement_images")]).toEqual([1, 2]);
	expect(r2.deleted).toEqual([]);

	expect((await call("Announcements.delete", [id])).status).toBe(200);
	expect([count("announcements"), count("announcement_images")]).toEqual([0, 0]);
	const folder = `anakoinoseis/images/${id}/`;
	expect(r2.deleted.sort()).toEqual([`${folder}a.jpg`, `${folder}b.jpg`, `${folder}thumb_a.jpg`, `${folder}thumb_b.jpg`]);
	expect((await call("Announcements.delete", [id])).status).toBe(404);
});

test("Announcements.imagesDelete: a retry finds nothing; a failing file delete does not fail the request", async () => {
	quiet();
	const id = seedAnnouncement();
	const [image] = db.rows<{ id: number }>("SELECT id FROM announcement_images WHERE name = 'b.jpg'");
	r2.failDelete = true;
	expect((await call("Announcements.imagesDelete", [image.id], { announcement_id: id })).status).toBe(200);
	expect(count("announcement_images")).toBe(1);
	expect((await call("Announcements.imagesDelete", [image.id], { announcement_id: id })).status).toBe(404);
});

// ---- Pupils ---------------------------------------------------------------------------------------------------------

const YEAR = schoolYearOf(currentSchoolYearStart());
const registration = (fields: Record<string, unknown> = {}) => ({
	am: "000",
	amka: "99012345678",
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
	email: "pupils.test.unit@example.com",
	registration_year: YEAR,
	class_year: "Α' Έτος",
	class_id: 0,
	teacher_id: -1,
	instrument_id: 0,
	date: Date.now(),
	pass: false,
	...fields,
});
const counter = () => db.rows<{ amount: number }>("SELECT amount FROM total_enrollments")[0].amount;

test("Pupils.post: a new pupil and the enrollment are written together, or neither (the ΑΜ is not used up)", async () => {
	quiet();
	db.failOn = /INSERT INTO pupil_enrollments/;
	expect((await call("Pupils.post", registration())).status).toBe(500);
	db.failOn = null;
	expect([count("pupils"), count("pupil_enrollments"), counter()]).toEqual([0, 0, 0]);

	const first = await call("Pupils.post", registration());
	expect(first.status).toBe(200);
	expect(first.json.data).toMatchObject({ am: 1 });
	expect([count("pupils"), count("pupil_enrollments"), counter()]).toEqual([1, 1, 1]);
	expect(db.rows("SELECT pupil_id, source, pass FROM pupil_enrollments")).toEqual([{ pupil_id: first.json.data.pupilId, source: "form", pass: 0 }]);

	// The same form again: the same enrollment, nothing new.
	const again = await call("Pupils.post", registration());
	expect(again.json.data).toMatchObject({ insertId: first.json.data.insertId, pupilId: first.json.data.pupilId, am: 1 });
	expect([count("pupils"), count("pupil_enrollments"), counter()]).toEqual([1, 1, 1]);

	// Another department: a second enrollment of the same pupil.
	db.run("INSERT INTO instruments (id, name, type) VALUES (7, 'Λαούτο', 'par')");
	const second = await call("Pupils.post", registration({ class_id: 1, class_year: "Α' Κατωτέρα", instrument_id: 7 }));
	expect(second.status).toBe(200);
	expect(second.json.data.pupilId).toBe(first.json.data.pupilId);
	expect([count("pupils"), count("pupil_enrollments"), counter()]).toEqual([1, 2, 2]);
});

test("Pupils.post: an old record without ΑΜ keeps its details and stays unnumbered when the enrollment fails", async () => {
	quiet();
	db.run(
		"INSERT INTO pupils (am, orphan_code, first_name, last_name, fathers_name, amka, cellphone, needs_review) VALUES (NULL, '000-Ο1', 'Δοκιμαστικός', 'Μαθητής', 'Παλιός', '99012345678', '6900000001', 1)",
	);
	db.failOn = /INSERT INTO pupil_enrollments/;
	expect((await call("Pupils.post", registration())).status).toBe(500);
	db.failOn = null;
	expect(db.rows("SELECT am, orphan_code, fathers_name FROM pupils")).toEqual([{ am: null, orphan_code: "000-Ο1", fathers_name: "Παλιός" }]);
	expect(count("pupil_enrollments")).toBe(0);

	const done = await call("Pupils.post", registration());
	expect(done.json.data).toMatchObject({ am: 1 });
	expect(db.rows("SELECT am, orphan_code, fathers_name FROM pupils")).toEqual([{ am: 1, orphan_code: "", fathers_name: "Δοκιμαστικός" }]);
	expect([count("pupil_enrollments"), counter()]).toEqual([1, 1]);
});

test("Pupils.enroll and deleteEnrollments keep the counter equal to the rows; a failed enroll writes nothing", async () => {
	quiet();
	const { pupilId } = (await call("Pupils.post", registration())).json.data;
	const enrollment = {
		pupil_id: pupilId,
		registration_year: YEAR,
		class_id: 1,
		class_year: "Α' Έτος",
		teacher_id: -1,
		instrument_id: 7,
		date: Date.now(),
		pass: false,
	};
	db.failOn = /UPDATE total_enrollments/;
	expect((await call("Pupils.enroll", enrollment)).status).toBe(500);
	db.failOn = null;
	expect([count("pupil_enrollments"), counter()]).toEqual([1, 1]);

	const added = await call("Pupils.enroll", enrollment);
	expect(added.status).toBe(200);
	expect([count("pupil_enrollments"), counter()]).toEqual([2, 2]);
	expect((await call("Pupils.deleteEnrollments", [added.json.data.insertId])).status).toBe(200);
	expect([count("pupil_enrollments"), counter()]).toEqual([1, 1]);
});

test("Pupils.create writes «Διέκοψε» / «Μετεγγραφή» in the pupil's own row", async () => {
	const created = await call("Pupils.create", { first_name: "Νέος", last_name: "Μαθητής", stopped_year: "2024-2025", transfer_from: "Ωδείο" });
	expect(created.status).toBe(200);
	expect(db.rows("SELECT am, stopped_year, transfer_year, transfer_from FROM pupils")).toEqual([
		{ am: 1, stopped_year: "2024-2025", transfer_year: "", transfer_from: "Ωδείο" },
	]);
});
