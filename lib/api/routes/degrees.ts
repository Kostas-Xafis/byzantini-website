import { birthPlaceAccusative } from "@lib/documents/birthPlace";
import { z } from "astro/zod";
import { z_CertificateSigner, z_DegreeSave, z_DegreesList, z_DegreesNumber, z_ExamSheetSigner, z_MinutesSave, type z_DegreeEntry } from "@lib/api/schemas";
import { buildDegree, degreeKey, degreeOrder, nextNumber, planNumbers, sortDegreeMinutes, type DegreeOverrides } from "@lib/documents/degrees";
import { instrumentOfDepartment } from "@lib/documents/minutes";
import { buildSheet, mergeSheet, sheetKey, type BuildEnrollment, type BuildPupil, type ExamKind, type SheetOverrides } from "@lib/examSheets/build";
import { executeBatch, executeQuery, type BatchStatement } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Πτυχία και Διπλώματα» (migration 0023, lib/documents/degrees.ts, «Έγγραφα Σχολής» → «Τίτλοι σπουδών»). Every admin.
 *
 * - `list`: the year's titles, one per candidate of the year's «Πρακτικά απολυτηρίων» who is linked to a pupil, Βυζαντινή
 *   first, then the instruments and the singing (`sortDegreeMinutes`: the order they are numbered in). Each is computed
 *   from that Πρακτικό (title, grade, committee, decision, representative), the pupil's
 *   «Δελτίο Υποψηφίου» (computed from the register + the secretariat's edits in `exam_sheets`) and the register; the
 *   title's own edits (`degrees.overrides`) and number come with it. Also the next free «Ἀρ. τίτλου», the teachers'
 *   signatures, the principal and the stamp (for the printed signatures and the «Βεβαίωση πτυχίου»).
 * - `save`: one title's edits and number (409 when another title has the number). Nothing left = the row goes.
 * - `number`: numbers the chosen titles from a start in the list's order (`degreeOrder`: Βυζαντινή first, then the
 *   instruments and the singing, whatever order they were sent in) (409 when one of the numbers belongs to a title not
 *   chosen), or takes their numbers away (`start: null`).
 */

type Entry = z.infer<typeof z_DegreeEntry>;
type Signer = z.infer<typeof z_ExamSheetSigner>;
type Director = z.infer<typeof z_CertificateSigner>;

/** The pupils of the year's Πρακτικά απολυτηρίων (a sub-query: no limit on bound values). */
const MINUTES_PUPILS = `
	SELECT DISTINCT json_extract(e.value, '$.pupil_id') FROM exam_minutes m, json_each(m.entries) e
	WHERE m.kind = 'final' AND m.school_year = ? AND json_extract(e.value, '$.pupil_id') IS NOT NULL`;

const z_StoredMinutes = z_MinutesSave.pick({ committee: true, representative: true, entries: true });

const parseJson = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

const yearOr400 = (year: string) => {
	if (!/^\d{4}-\d{4}$/.test(year) || Number(year.slice(5)) !== Number(year.slice(0, 4)) + 1) throw APIError.badRequest("Μη έγκυρο σχολικό έτος");
	return year;
};

const KEY_SQL = "school_year = ? AND kind = ? AND pupil_id = ? AND instrument_id = ?";

/** A unique-index failure (two titles with one number) that slipped past the checks: a 409, not a server error. */
const numberTaken = (error: unknown) => error instanceof Error && /UNIQUE/i.test(error.message) && /number/i.test(error.message);

export const degreesRoutes = {
	list: new APIServer({ method: "GET", path: "/degrees/list/[year:string]", responseSchema: z_DegreesList }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const year = yearOr400(params.year);
			const [minutesUnsorted, pupils, enrollments, sheets, stored, [highest], instruments, settings, teachers] = await Promise.all([
				executeQuery<{
					id: number;
					department: string;
					exam_date: string;
					exam_time: string;
					decision: string;
					committee: string;
					representative: string;
					entries: string;
				}>(
					`SELECT id, department, exam_date, exam_time, decision, committee, representative, entries FROM exam_minutes
					 WHERE kind = 'final' AND school_year = ?`,
					[year],
				),
				executeQuery<BuildPupil & { id: number; birth_place: string }>(
					`SELECT id, first_name, last_name, fathers_name, birth_date, am, orphan_code, transfer_year, transfer_from, birth_place
					 FROM pupils WHERE id IN (${MINUTES_PUPILS})`,
					[year],
				),
				executeQuery<BuildEnrollment & { pupil_id: number }>(
					`SELECT pupil_id, registration_year, class_id, class_year, instrument_id, teacher_id, evaluation
					 FROM pupil_enrollments WHERE pupil_id IN (${MINUTES_PUPILS})`,
					[year],
				),
				executeQuery<{ kind: string; pupil_id: number; instrument_id: number; overrides: string }>(
					"SELECT kind, pupil_id, instrument_id, overrides FROM exam_sheets WHERE school_year = ?",
					[year],
				),
				// Every title of these pupils, any year: a later title takes the birth place typed on an earlier one.
				executeQuery<{ school_year: string; kind: string; pupil_id: number; instrument_id: number; number: number | null; overrides: string }>(
					`SELECT school_year, kind, pupil_id, instrument_id, number, overrides FROM degrees
					 WHERE pupil_id IN (${MINUTES_PUPILS}) ORDER BY updated_at DESC`,
					[year],
				),
				executeQuery<{ n: number | null }>("SELECT MAX(number) AS n FROM degrees"),
				executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
				executeQuery<{ key: string; value: string }>(
					"SELECT key, value FROM exam_sheet_settings WHERE key IN ('director_teacher_id', 'stamp') OR key LIKE 'decision:%'",
				),
				executeQuery<Omit<Signer, "former" | "gender"> & { former: number; gender: string }>(
					"SELECT id, fullname, gender, signature_name, signature, former FROM teachers ORDER BY fullname",
				),
			]);

			const signers: Signer[] = teachers.map((t) => ({ ...t, gender: t.gender === "F" ? "F" : "M", former: !!t.former }));
			const pupilById = new Map(pupils.map((p) => [p.id, p]));
			const enrollmentsOf = new Map<number, BuildEnrollment[]>();
			for (const e of enrollments) enrollmentsOf.set(e.pupil_id, [...(enrollmentsOf.get(e.pupil_id) ?? []), e]);
			const instrumentName = new Map(instruments.map((i) => [i.id, i.name]));
			// Βυζαντινή first, then the instruments, then the singing: the order the titles are numbered in.
			const minutesRows = sortDegreeMinutes(minutesUnsorted, (id) => instrumentName.get(id) ?? "");
			const sheetOverrides = new Map(sheets.map((s) => [`${s.kind}:${sheetKey(s.pupil_id, s.instrument_id)}`, s.overrides]));
			const decisions: Record<string, string> = {};
			for (const { key, value } of settings) if (key.startsWith("decision:")) decisions[key.slice("decision:".length)] = value;
			const setting = (key: string) => settings.find((s) => s.key === key)?.value ?? "";

			const titleOf = new Map<string, { number: number | null; overrides: DegreeOverrides }>();
			const birthPlaces: { pupil_id: number; key: string; place: string }[] = [];
			for (const row of stored) {
				const overrides = (parseJson(row.overrides) ?? {}) as DegreeOverrides;
				const key = degreeKey(row.kind as ExamKind, row.pupil_id, row.instrument_id);
				if (row.school_year === year) titleOf.set(key, { number: row.number, overrides });
				if (overrides.birth_place?.trim())
					birthPlaces.push({ pupil_id: row.pupil_id, key: `${row.school_year}:${key}`, place: overrides.birth_place.trim() });
			}

			let unlinked = 0;
			const seen = new Set<string>();
			const degrees: Entry[] = [];
			const groups: z.infer<typeof z_DegreesList>["minutes"] = [];
			for (const row of minutesRows) {
				const parsed = z_StoredMinutes.safeParse({
					committee: parseJson(row.committee),
					representative: parseJson(row.representative),
					entries: parseJson(row.entries),
				});
				if (!parsed.success) {
					console.error(`[degrees] unreadable exam_minutes #${row.id}`);
					continue;
				}
				const minutes = parsed.data;
				const classId: 0 | 1 = row.department === "byz" ? 0 : 1;
				const instrumentId = instrumentOfDepartment(row.department);
				const label = classId === 0 ? "Βυζαντινή Μουσική" : (instrumentName.get(instrumentId) ?? "Παραδοσιακή Μουσική");
				let titles = 0;
				for (const entry of minutes.entries) {
					const pupil = entry.pupil_id ? pupilById.get(entry.pupil_id) : undefined;
					if (!pupil || (entry.exam !== "ptyxio" && entry.exam !== "diploma")) {
						unlinked++;
						continue;
					}
					const kind = entry.exam;
					const key = degreeKey(kind, pupil.id, instrumentId);
					// The same candidate in two Πρακτικά of the year: one title, from the first.
					if (seen.has(key)) continue;
					seen.add(key);
					titles++;

					const input = {
						kind,
						schoolYear: year,
						classId,
						instrumentId,
						instrumentName: label,
						pupil,
						enrollments: enrollmentsOf.get(pupil.id) ?? [],
						decisions,
					};
					const sheet = mergeSheet(
						buildSheet(input).sheet,
						(parseJson(sheetOverrides.get(`${kind}:${sheetKey(pupil.id, instrumentId)}`) ?? "{}") ?? {}) as SheetOverrides,
					);
					const thisKey = `${year}:${key}`;
					const { degree, warnings } = buildDegree({
						...input,
						sheet,
						minutes: { decision: row.decision, exam_date: row.exam_date, committee: minutes.committee, representative: minutes.representative },
						grade: entry.grade,
						teachers: signers,
						// Typed on another title of the pupil (checked for print), else the Μαθητολόγιο's, in the accusative.
						birthPlace: birthPlaces.find((b) => b.pupil_id === pupil.id && b.key !== thisKey)?.place ?? birthPlaceAccusative(pupil.birth_place),
					});
					const own = titleOf.get(key);
					degrees.push({
						key,
						kind,
						pupil_id: pupil.id,
						instrument_id: instrumentId,
						class_id: classId,
						department_label: label,
						minutes_id: row.id,
						exam_date: row.exam_date,
						decision: row.decision,
						number: own?.number ?? null,
						defaults: degree,
						overrides: own?.overrides ?? {},
						warnings,
					});
				}
				groups.push({ id: row.id, department: row.department, department_label: label, exam_date: row.exam_date, titles });
			}

			const directorId = Number(setting("director_teacher_id"));
			const director: Director | null = signers.find((s) => s.id === directorId) ?? null;
			return {
				degrees,
				minutes: groups,
				unlinked,
				next_number: nextNumber([highest?.n ?? null]),
				signers,
				director,
				stamp: setting("stamp"),
			};
		}, "Σφάλμα κατά την ανάκτηση των τίτλων σπουδών"),
	),
	save: new APIServer({ method: "PUT", path: "/degrees/degree", schema: z_DegreeSave }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const args = [body.school_year, body.kind, body.pupil_id, body.instrument_id];
			const [pupil] = await executeQuery<{ id: number }>("SELECT id FROM pupils WHERE id = ?", [body.pupil_id]);
			if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");
			if (body.number !== null) {
				const [holder] = await executeQuery<{ school_year: string }>(`SELECT school_year FROM degrees WHERE number = ? AND NOT (${KEY_SQL})`, [
					body.number,
					...args,
				]);
				if (holder) throw APIError.conflict(`Ο αριθμός ${body.number} έχει ήδη δοθεί σε άλλον τίτλο (${holder.school_year})`);
			}
			try {
				if (body.number === null && Object.keys(body.overrides).length === 0) await executeQuery(`DELETE FROM degrees WHERE ${KEY_SQL}`, args);
				else
					await executeQuery(
						`INSERT INTO degrees (school_year, kind, pupil_id, instrument_id, number, overrides, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
						 ON CONFLICT (school_year, kind, pupil_id, instrument_id)
						 DO UPDATE SET number = excluded.number, overrides = excluded.overrides, updated_at = excluded.updated_at`,
						[...args, body.number, JSON.stringify(body.overrides), Date.now()],
					);
			} catch (error) {
				if (numberTaken(error)) throw APIError.conflict(`Ο αριθμός ${body.number} έχει ήδη δοθεί σε άλλον τίτλο`);
				throw error;
			}
			return "Ο τίτλος αποθηκεύτηκε";
		}, "Σφάλμα κατά την αποθήκευση του τίτλου"),
	),
	number: new APIServer({ method: "PUT", path: "/degrees/numbers", schema: z_DegreesNumber }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const keyOf = (t: { kind: ExamKind; pupil_id: number; instrument_id: number }) =>
				`${body.school_year}:${degreeKey(t.kind, t.pupil_id, t.instrument_id)}`;
			const keys = [...new Set(body.titles.map(keyOf))];
			if (keys.length !== body.titles.length) throw APIError.badRequest("Ο ίδιος τίτλος δόθηκε δύο φορές");
			const now = Date.now();
			// First every chosen title lets its number go (so two of them may swap numbers), then each takes its new one.
			const clear: BatchStatement[] = body.titles.map((t) => [
				`UPDATE degrees SET number = NULL, updated_at = ? WHERE ${KEY_SQL}`,
				[now, body.school_year, t.kind, t.pupil_id, t.instrument_id],
			]);
			if (body.start === null) {
				await executeBatch([...clear, ["DELETE FROM degrees WHERE number IS NULL AND overrides = '{}'"]]);
				return body.titles.length === 1 ? "Ο αριθμός αφαιρέθηκε" : `Αφαιρέθηκαν οι αριθμοί ${body.titles.length} τίτλων`;
			}

			// The list's order (Βυζαντινή, the instruments, the singing), not the order the titles were sent in.
			const [minutesRows, instruments] = await Promise.all([
				executeQuery<{ id: number; department: string; exam_date: string; exam_time: string; entries: string }>(
					"SELECT id, department, exam_date, exam_time, entries FROM exam_minutes WHERE kind = 'final' AND school_year = ?",
					[body.school_year],
				),
				executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
			]);
			const instrumentName = new Map(instruments.map((i) => [i.id, i.name]));
			const order = degreeOrder(
				minutesRows.map((m) => {
					const entries = z_StoredMinutes.shape.entries.safeParse(parseJson(m.entries));
					return { ...m, entries: entries.success ? entries.data : [] };
				}),
				(id) => instrumentName.get(id) ?? "",
			);
			const place = (t: { kind: ExamKind; pupil_id: number; instrument_id: number }) =>
				order.get(degreeKey(t.kind, t.pupil_id, t.instrument_id)) ?? Number.MAX_SAFE_INTEGER;
			const titles = [...body.titles].sort((a, b) => place(a) - place(b));
			const sortedKeys = titles.map(keyOf);

			const last = body.start + keys.length - 1;
			const holders = await executeQuery<{ school_year: string; kind: ExamKind; pupil_id: number; instrument_id: number; number: number }>(
				"SELECT school_year, kind, pupil_id, instrument_id, number FROM degrees WHERE number BETWEEN ? AND ?",
				[body.start, last],
			);
			const taken = new Map(holders.map((h) => [h.number, `${h.school_year}:${degreeKey(h.kind, h.pupil_id, h.instrument_id)}`]));
			const { numbers, conflicts } = planNumbers(body.start, sortedKeys, taken);
			if (conflicts.length > 0)
				throw APIError.conflict(
					conflicts.length === 1
						? `Ο αριθμός ${conflicts[0]} έχει ήδη δοθεί σε άλλον τίτλο: διαλέξτε άλλον αριθμό έναρξης`
						: `Οι αριθμοί ${conflicts.join(", ")} έχουν ήδη δοθεί σε άλλους τίτλους: διαλέξτε άλλον αριθμό έναρξης`,
				);
			const assign: BatchStatement[] = body.titles.map((t) => [
				`INSERT INTO degrees (school_year, kind, pupil_id, instrument_id, number, overrides, updated_at) VALUES (?, ?, ?, ?, ?, '{}', ?)
				 ON CONFLICT (school_year, kind, pupil_id, instrument_id) DO UPDATE SET number = excluded.number, updated_at = excluded.updated_at`,
				[body.school_year, t.kind, t.pupil_id, t.instrument_id, numbers.get(keyOf(t))!, now],
			]);
			try {
				// One batch: either every chosen title has its new number or none changed.
				await executeBatch([...clear, ...assign]);
			} catch (error) {
				if (numberTaken(error)) throw APIError.conflict("Κάποιος από τους αριθμούς δόθηκε μόλις σε άλλον τίτλο: ξαναδοκιμάστε");
				throw error;
			}
			return keys.length === 1 ? `Ο τίτλος πήρε τον αριθμό ${body.start}` : `Οι ${keys.length} τίτλοι αριθμήθηκαν από ${body.start} έως ${last}`;
		}, "Σφάλμα κατά την αρίθμηση των τίτλων"),
	),
};
