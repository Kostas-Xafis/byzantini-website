import { z } from "astro/zod";
import {
	z_BlobUpload,
	z_ExamDecisions,
	z_ExamKind,
	z_ExamSheetBatchSave,
	z_ExamSheetsIncluded,
	z_ExamSheetSave,
	z_ExamSheetsList,
	type z_ExamSheetBatch,
	type z_ExamSheetEntry,
	type z_ExamSheetSigner,
} from "@lib/api/schemas";
import {
	buildSheet,
	defaultExamMonth,
	departmentKey,
	FINAL_CLASS,
	sheetKey,
	type BuildEnrollment,
	type BuildPupil,
	type ExamKind,
	type SheetOverrides,
} from "@lib/examSheets/build";
import { Bucket } from "@lib/bucket";
import { extensionOfType } from "@lib/bucket/fileNames";
import { MAX_UPLOAD_BYTES } from "@lib/bucket/publicFiles";
import { getDb } from "@lib/db";
import { executeBatch, executeQuery, type BatchStatement } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult, HTTP } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Δελτία Υποψηφίων» (migration 0015, lib/examSheets): the candidate sheets of the Πτυχιακές / Διπλωματικές exams.
 *
 * - `list` computes every candidate's sheet from the register (pupils in this year's final class: Ε' Έτος /
 *   Β' Ανωτέρα, or the diploma's Β' year) and returns it with the secretariat's stored edits (`exam_sheets`), the
 *   department batches (protocol number, date), the teachers' signature state and the principal. Every admin.
 * - `save` stores one sheet's edits (only the fields that differ from the register; none = the row is deleted). A
 *   save without `included` keeps the stored one, so «Επαναφορά» never unticks the candidate.
 * - The teachers' signatures (Teachers.signature*) are uploaded on the «Καθηγητές» page; `list` only says who has one.
 * - `saveDirector`: the teacher who signs every sheet as «Ὁ Διευθυντής τῆς Σχολῆς».
 * - `font`: the principal's uncial font for the sheet's header (ANNA-MAPIA). Its licence is unknown and the repository is
 *   public, so it is not in `public/`: it lives in R2 at `exam-sheets/anna-byzant.ttf` (not a public prefix) and only
 *   signed-in admins load it; without it the header falls back to Anaktoria.
 * - `stamp` / `stampUpload` / `stampDelete`: the school's round stamp, printed between the two signatures. Like the
 *   signatures it lives in R2 under `signatures/` (NOT a public prefix): only `stamp` streams it, to a signed-in admin.
 */

const settingKey = {
	director: "director_teacher_id",
	stamp: "stamp",
	decision: (year: string) => `decision:${year}`,
	/** The day of the year's κατατακτήριες (also saved from «Βεβαίωση κατάταξης», read by the certificates and minutes). */
	placementDate: (year: string) => `placement_date:${year}`,
	/** The (first) day of the year's απολυτήριες: the default day of a new «Πρακτικό απολυτηρίων» (each keeps its own). */
	finalDate: (year: string) => `final_date:${year}`,
	batch: (year: string, kind: ExamKind, department: string) => `batch:${year}:${kind}:${department}`,
};

/** Βυζαντινή rows have instrument 0; a traditional final-class row counts when it is an instrument or the singing. */
const CANDIDATE_ROWS = `
	SELECT e.pupil_id, e.class_id, CASE WHEN e.class_id = 0 THEN 0 ELSE e.instrument_id END AS instrument_id
	FROM pupil_enrollments e LEFT JOIN instruments i ON i.id = e.instrument_id
	WHERE e.registration_year = ?
	  AND ((e.class_id = 0 AND e.class_year = ?) OR (e.class_id = 1 AND e.class_year = ? AND (i.isInstrument = 1 OR i.name LIKE '%Τραγούδι%')))`;

type Signer = z.infer<typeof z_ExamSheetSigner>;

async function loadSigners(): Promise<Signer[]> {
	const rows = await executeQuery<Omit<Signer, "former"> & { former: number }>(
		"SELECT id, fullname, gender, signature_name, signature, former FROM teachers ORDER BY fullname",
	);
	return rows.map((t) => ({ ...t, gender: t.gender === "F" ? "F" : "M", former: !!t.former }));
}

async function loadSettings(): Promise<Map<string, string>> {
	const rows = await executeQuery<{ key: string; value: string }>("SELECT key, value FROM exam_sheet_settings");
	return new Map(rows.map((r) => [r.key, r.value]));
}

const directorOf = (settings: Map<string, string>) => {
	const id = Number(settings.get(settingKey.director));
	return Number.isInteger(id) && id > 0 ? id : null;
};

const PUT_SETTING_SQL = "INSERT INTO exam_sheet_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value";

async function putSetting(key: string, value: string) {
	await executeQuery(PUT_SETTING_SQL, [key, value]);
}

const HEADER_FONT_KEY = "exam-sheets/anna-byzant.ttf";
const STAMP_PREFIX = "signatures/";
const STAMP_TYPES = ["image/png", "image/jpeg", "image/webp"];

async function teacherOr404(id: number) {
	const [teacher] = await executeQuery<{ id: number; signature: string }>("SELECT id, signature FROM teachers WHERE id = ?", [id]);
	if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");
	return teacher;
}

export const examSheetsRoutes = {
	list: new APIServer(
		{ method: "GET", path: "/exam-sheets/list/[year:string]/[kind:string]", responseSchema: z_ExamSheetsList },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const kind = z_ExamKind.safeParse(params.kind);
				if (!kind.success || !/^\d{4}-\d{4}$/.test(params.year)) throw APIError.badRequest("Μη έγκυρο σχολικό έτος ή είδος εξετάσεων");
				const year = params.year;
				const finals = FINAL_CLASS[kind.data];
				const candidateArgs = [year, finals[0], finals[1]];

				const [candidates, pupils, enrollments, instruments, stored, settings, signers] = await Promise.all([
					executeQuery<{ pupil_id: number; class_id: 0 | 1; instrument_id: number }>(CANDIDATE_ROWS, candidateArgs),
					executeQuery<BuildPupil & { id: number }>(
						`SELECT id, first_name, last_name, fathers_name, birth_date, am, orphan_code, transfer_year, transfer_from
						 FROM pupils WHERE id IN (SELECT pupil_id FROM (${CANDIDATE_ROWS}))`,
						candidateArgs,
					),
					executeQuery<BuildEnrollment & { pupil_id: number }>(
						`SELECT pupil_id, registration_year, class_id, class_year, instrument_id, teacher_id, evaluation
						 FROM pupil_enrollments WHERE pupil_id IN (SELECT pupil_id FROM (${CANDIDATE_ROWS}))`,
						candidateArgs,
					),
					executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
					executeQuery<{ pupil_id: number; instrument_id: number; overrides: string }>(
						"SELECT pupil_id, instrument_id, overrides FROM exam_sheets WHERE school_year = ? AND kind = ?",
						[year, kind.data],
					),
					loadSettings(),
					loadSigners(),
				]);

				const pupilById = new Map(pupils.map((p) => [p.id, p]));
				const enrollmentsOf = new Map<number, BuildEnrollment[]>();
				for (const e of enrollments) enrollmentsOf.set(e.pupil_id, [...(enrollmentsOf.get(e.pupil_id) ?? []), e]);
				const instrumentName = new Map(instruments.map((i) => [i.id, i.name]));
				const overridesOf = new Map(stored.map((s) => [sheetKey(s.pupil_id, s.instrument_id), s.overrides]));
				const decisions: Record<string, string> = {};
				for (const [key, value] of settings) if (key.startsWith("decision:")) decisions[key.slice("decision:".length)] = value;

				const seen = new Set<string>();
				const sheets: z.infer<typeof z_ExamSheetEntry>[] = [];
				for (const c of candidates) {
					const key = sheetKey(c.pupil_id, c.instrument_id);
					const pupil = pupilById.get(c.pupil_id);
					if (seen.has(key) || !pupil) continue;
					seen.add(key);
					const name = c.class_id === 0 ? "Βυζαντινή Μουσική" : (instrumentName.get(c.instrument_id) ?? "Παραδοσιακή Μουσική");
					const { sheet, warnings } = buildSheet({
						kind: kind.data,
						schoolYear: year,
						classId: c.class_id,
						instrumentId: c.instrument_id,
						instrumentName: name,
						pupil,
						enrollments: enrollmentsOf.get(c.pupil_id) ?? [],
						decisions,
					});
					let overrides: SheetOverrides = {};
					try {
						overrides = JSON.parse(overridesOf.get(key) ?? "{}");
					} catch {
						console.warn(`[exam-sheets] unreadable overrides for ${key}`);
					}
					sheets.push({
						key,
						pupil_id: c.pupil_id,
						instrument_id: c.instrument_id,
						class_id: c.class_id,
						department: departmentKey(c.class_id, c.instrument_id),
						department_label: name,
						defaults: sheet,
						overrides,
						warnings,
					});
				}
				sheets.sort(
					(a, b) =>
						a.class_id - b.class_id ||
						a.department_label.localeCompare(b.department_label, "el") ||
						a.defaults.name.split(" ").slice(-1)[0]!.localeCompare(b.defaults.name.split(" ").slice(-1)[0]!, "el"),
				);

				const batches: Record<string, z.infer<typeof z_ExamSheetBatch>> = {};
				for (const department of new Set(sheets.map((s) => s.department))) {
					const raw = settings.get(settingKey.batch(year, kind.data, department));
					let saved: Partial<z.infer<typeof z_ExamSheetBatch>> = {};
					try {
						saved = raw ? JSON.parse(raw) : {};
					} catch {
						saved = {};
					}
					batches[department] = { protocol: saved.protocol ?? "", date: saved.date ?? "", exam_month: saved.exam_month || defaultExamMonth(year) };
				}

				return { sheets, batches, signers, director_id: directorOf(settings), stamp: settings.get(settingKey.stamp) ?? "" };
			}, "Σφάλμα κατά την ανάκτηση των δελτίων"),
	),
	save: new APIServer({ method: "PUT", path: "/exam-sheets/sheet", schema: z_ExamSheetSave }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const args = [body.school_year, body.kind, body.pupil_id, body.instrument_id];
			// The row also holds whether the candidate sits the exam (`included`): saving without it (e.g. «Επαναφορά») keeps it.
			const [stored] = await executeQuery<{ overrides: string }>(
				"SELECT overrides FROM exam_sheets WHERE school_year = ? AND kind = ? AND pupil_id = ? AND instrument_id = ?",
				args,
			);
			let wasIncluded = false;
			try {
				wasIncluded = (JSON.parse(stored?.overrides ?? "{}") as SheetOverrides).included === true;
			} catch {
				wasIncluded = false;
			}
			const { included = wasIncluded, ...edits } = body.overrides;
			const overrides: SheetOverrides = included ? { ...edits, included: true } : edits;
			if (Object.keys(overrides).length === 0)
				await executeQuery("DELETE FROM exam_sheets WHERE school_year = ? AND kind = ? AND pupil_id = ? AND instrument_id = ?", args);
			else
				await executeQuery(
					`INSERT INTO exam_sheets (school_year, kind, pupil_id, instrument_id, overrides, updated_at) VALUES (?, ?, ?, ?, ?, ?)
					 ON CONFLICT (school_year, kind, pupil_id, instrument_id) DO UPDATE SET overrides = excluded.overrides, updated_at = excluded.updated_at`,
					[...args, JSON.stringify(overrides), Date.now()],
				);
			return Object.keys(edits).length === 0 ? "Το δελτίο επανήλθε στα στοιχεία του Μαθητολογίου" : "Το δελτίο αποθηκεύτηκε";
		}, "Σφάλμα κατά την αποθήκευση του δελτίου"),
	),
	setIncluded: new APIServer({ method: "PUT", path: "/exam-sheets/included", schema: z_ExamSheetsIncluded }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const stored = await executeQuery<{ pupil_id: number; instrument_id: number; overrides: string }>(
				"SELECT pupil_id, instrument_id, overrides FROM exam_sheets WHERE school_year = ? AND kind = ?",
				[body.school_year, body.kind],
			);
			const storedOf = new Map(stored.map((s) => [sheetKey(s.pupil_id, s.instrument_id), s.overrides]));
			// Every sheet in one batch: a failure never leaves «Όλοι» half ticked.
			const statements: BatchStatement[] = [];
			for (const { pupil_id, instrument_id } of body.sheets) {
				let overrides: SheetOverrides = {};
				try {
					overrides = JSON.parse(storedOf.get(sheetKey(pupil_id, instrument_id)) ?? "{}");
				} catch {
					overrides = {};
				}
				// Not sitting the exam is the default (buildSheet): only a ticked candidate is stored.
				if (body.included) overrides.included = true;
				else delete overrides.included;
				const args = [body.school_year, body.kind, pupil_id, instrument_id];
				if (Object.keys(overrides).length === 0)
					statements.push(["DELETE FROM exam_sheets WHERE school_year = ? AND kind = ? AND pupil_id = ? AND instrument_id = ?", args]);
				else
					statements.push([
						`INSERT INTO exam_sheets (school_year, kind, pupil_id, instrument_id, overrides, updated_at) VALUES (?, ?, ?, ?, ?, ?)
						 ON CONFLICT (school_year, kind, pupil_id, instrument_id) DO UPDATE SET overrides = excluded.overrides, updated_at = excluded.updated_at`,
						[...args, JSON.stringify(overrides), Date.now()],
					]);
			}
			await executeBatch(statements, { log: false });
			const n = body.sheets.length;
			return body.included
				? n === 1
					? "Ο υποψήφιος επιλέχθηκε"
					: `Επιλέχθηκαν ${n} υποψήφιοι`
				: n === 1
					? "Ο υποψήφιος αφαιρέθηκε"
					: `Αφαιρέθηκαν ${n} υποψήφιοι`;
		}, "Σφάλμα κατά την επιλογή των υποψηφίων"),
	),
	saveBatch: new APIServer({ method: "PUT", path: "/exam-sheets/batch", schema: z_ExamSheetBatchSave }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const { protocol, date, exam_month } = body;
			await putSetting(settingKey.batch(body.school_year, body.kind, body.department), JSON.stringify({ protocol, date, exam_month }));
			return "Τα στοιχεία πρωτοκόλλου αποθηκεύτηκαν";
		}, "Σφάλμα κατά την αποθήκευση των στοιχείων πρωτοκόλλου"),
	),
	decisions: new APIServer({ method: "GET", path: "/exam-sheets/decisions", responseSchema: z_ExamDecisions }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const rows = await executeQuery<{ key: string; value: string }>(
				"SELECT key, value FROM exam_sheet_settings WHERE key LIKE 'decision:%' OR key LIKE 'placement_date:%' OR key LIKE 'final_date:%'",
			);
			// One row per school year that has a decision or an exam day (the κατατακτήριες' day is the certificates'
			// `placement_date:`; the απολυτήριες' `final_date:`).
			const years = new Map<string, { year: string; decision: string; exam_date: string; final_date: string }>();
			for (const { key, value } of rows) {
				const [prefix, year = ""] = key.split(/:(.*)/s);
				const row = years.get(year) ?? { year, decision: "", exam_date: "", final_date: "" };
				if (prefix === "decision") row.decision = value;
				else if (prefix === "final_date") row.final_date = value;
				else row.exam_date = value;
				years.set(year, row);
			}
			return [...years.values()].sort((a, b) => a.year.localeCompare(b.year));
		}, "Σφάλμα κατά την ανάκτηση των αποφάσεων"),
	),
	saveDecisions: new APIServer({ method: "PUT", path: "/exam-sheets/decisions", schema: z_ExamDecisions }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			// One batch (D1 has no rollback): a failure halfway must not leave the decisions partly erased.
			const db = getDb();
			// The exam days are replaced only for the rows that carry one ('' clears it); the decisions all together.
			const withDate = body.filter((row) => row.exam_date !== undefined);
			const withFinal = body.filter((row) => row.final_date !== undefined);
			await db.batch([
				db.prepare("DELETE FROM exam_sheet_settings WHERE key LIKE 'decision:%'"),
				...body
					.filter(({ decision }) => decision.trim())
					.map(({ year, decision }) => db.prepare(PUT_SETTING_SQL).bind(settingKey.decision(year), decision.trim())),
				...withDate.map(({ year }) => db.prepare("DELETE FROM exam_sheet_settings WHERE key = ?").bind(settingKey.placementDate(year))),
				...withDate
					.filter(({ exam_date }) => exam_date)
					.map(({ year, exam_date }) => db.prepare(PUT_SETTING_SQL).bind(settingKey.placementDate(year), exam_date!)),
				...withFinal.map(({ year }) => db.prepare("DELETE FROM exam_sheet_settings WHERE key = ?").bind(settingKey.finalDate(year))),
				...withFinal
					.filter(({ final_date }) => final_date)
					.map(({ year, final_date }) => db.prepare(PUT_SETTING_SQL).bind(settingKey.finalDate(year), final_date!)),
			]);
			return "Οι αποφάσεις αποθηκεύτηκαν";
		}, "Σφάλμα κατά την αποθήκευση των αποφάσεων"),
	),
	saveDirector: new APIServer(
		{ method: "PUT", path: "/exam-sheets/director", schema: z.object({ id: z.number().int().positive().nullable() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				if (body.id !== null) await teacherOr404(body.id);
				await putSetting(settingKey.director, body.id === null ? "" : String(body.id));
				return "Ο Διευθυντής ορίστηκε";
			}, "Σφάλμα κατά τον ορισμό του Διευθυντή"),
	),
	font: new APIServer({ method: "GET", path: "/exam-sheets/font" }, [authenticateMiddleware], async () => {
		const object = await Bucket.get(HEADER_FONT_KEY);
		if (!object) return APIServer.jsonError("Δεν υπάρχει η γραμματοσειρά", HTTP.NOT_FOUND);
		return new Response(await object.arrayBuffer(), {
			headers: { "Content-Type": "font/ttf", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
		});
	}),
	stamp: new APIServer({ method: "GET", path: "/exam-sheets/stamp" }, [authenticateMiddleware], async () => {
		const file = (await loadSettings()).get(settingKey.stamp);
		const object = file ? await Bucket.get(STAMP_PREFIX + file) : null;
		if (!object) return APIServer.jsonError("Δεν υπάρχει σφραγίδα", HTTP.NOT_FOUND);
		return new Response(await object.arrayBuffer(), {
			headers: {
				"Content-Type": object.httpMetadata?.contentType ?? "image/png",
				"Cache-Control": "private, max-age=3600",
				"X-Content-Type-Options": "nosniff",
			},
		});
	}),
	stampUpload: new APIServer({ method: "PUT", path: "/exam-sheets/stamp", rawBlob: true, schema: z_BlobUpload }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			if (body.size > MAX_UPLOAD_BYTES) throw new APIError(HTTP.PAYLOAD_TOO_LARGE, "Το αρχείο είναι πολύ μεγάλο (έως 10 MB)");
			if (!STAMP_TYPES.includes(body.type)) throw new APIError(HTTP.UNSUPPORTED_MEDIA_TYPE, "Η σφραγίδα πρέπει να είναι εικόνα PNG, JPEG ή WebP");
			const previous = (await loadSettings()).get(settingKey.stamp);
			// A fresh name each time: the old file is deleted only once the setting points at the new one.
			const filename = `stamp-${crypto.randomUUID().slice(0, 12)}.${extensionOfType(body.type)}`;
			await Bucket.put(await body.arrayBuffer(), STAMP_PREFIX + filename, body.type);
			await putSetting(settingKey.stamp, filename);
			if (previous) await Bucket.delete(STAMP_PREFIX + previous).catch((e) => console.warn("Old stamp delete failed:", e));
			return "Η σφραγίδα αποθηκεύτηκε";
		}, "Σφάλμα κατά την αποθήκευση της σφραγίδας"),
	),
	stampDelete: new APIServer({ method: "DELETE", path: "/exam-sheets/stamp" }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const previous = (await loadSettings()).get(settingKey.stamp);
			await executeQuery("DELETE FROM exam_sheet_settings WHERE key = ?", [settingKey.stamp]);
			if (previous) await Bucket.delete(STAMP_PREFIX + previous).catch((e) => console.warn("Stamp delete failed:", e));
			return "Η σφραγίδα διαγράφηκε";
		}, "Σφάλμα κατά τη διαγραφή της σφραγίδας"),
	),
};
