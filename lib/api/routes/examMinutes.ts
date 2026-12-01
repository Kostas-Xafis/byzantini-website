import { z } from "astro/zod";
import { z_Minutes, z_MinutesKind, z_MinutesList, z_MinutesSave, type z_MinutesCandidate } from "@lib/api/schemas";
import { degreeTitle, type MinutesKind } from "@lib/documents/minutes";
import { executeQuery } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Βοηθήματα»: the minutes («Πρακτικά») of the exams, signed by each exam day's committee (migration 0018,
 * lib/documents/minutes.ts, the «Βοηθήματα» page). Every admin.
 * - «Πρακτικό απολυτηρίων εξετάσεων» (`kind = 'final'`): one exam day of Πτυχιακές / Διπλωματικές per department
 *   (Βυζαντινή, or a traditional instrument), its committee, the ministry decision and its candidates, chosen from the
 *   ones ticked in «Δελτία Υποψηφίων» (both kinds).
 * - «Πρακτικό κατατακτηρίων εξετάσεων» (`kind = 'placement'`): same storage; its candidates are the pupils the year's
 *   κατατακτήριες placed (`evaluation = 1` with a class). Its text waits for the principal's sample.
 *
 * `list` answers the year's Πρακτικά with the candidates they can list, the departments, the teachers and the principal;
 * `get` one Πρακτικό (the print page); `save` creates (`id: null`) or replaces one; `delete` removes it. A Πρακτικό
 * keeps the names as typed: a later change in the register never rewrites signed minutes.
 */

type Candidate = z.infer<typeof z_MinutesCandidate>;
type Minutes = z.infer<typeof z_Minutes>;
type MinutesRow = Omit<Minutes, "committee" | "representative" | "entries"> & { committee: string; representative: string; entries: string };

const COLUMNS =
	"id, kind, school_year, department, department_title, exam_date, exam_time, decision, name_order, committee, representative, entries, created_at, updated_at";

const parseJson = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};

/**
 * A stored row as the API answers it, or null when it cannot be read (unreadable JSON, a shape the schema refuses):
 * logged, and left out of the list, so one damaged row never takes the whole year's list down.
 */
function fromRow(row: MinutesRow): Minutes | null {
	const parsed = z_Minutes.safeParse({
		...row,
		committee: parseJson(row.committee),
		representative: parseJson(row.representative),
		entries: parseJson(row.entries),
	});
	if (parsed.success) return parsed.data;
	console.error(`[exam-minutes] unreadable row #${row.id}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
	return null;
}

const departmentOf = (classId: number, instrumentId: number) => (classId === 0 ? "byz" : `par-${instrumentId}`);

/** Ticked «Δελτία Υποψηφίων» of the year, Πτυχιακές and Διπλωματικές (the owner's decision: who sits the exam is ticked there). */
async function finalCandidates(year: string): Promise<Candidate[]> {
	const rows = await executeQuery<{ pupil_id: number; instrument_id: number; kind: string; first_name: string; last_name: string; fathers_name: string }>(
		`SELECT s.pupil_id, s.instrument_id, s.kind, p.first_name, p.last_name, p.fathers_name
		 FROM exam_sheets s JOIN pupils p ON p.id = s.pupil_id
		 WHERE s.school_year = ? AND s.kind IN ('ptyxio', 'diploma') AND json_extract(s.overrides, '$.included') = 1`,
		[year],
	);
	return rows.map((r) => {
		const exam = r.kind === "diploma" ? "diploma" : "ptyxio";
		return {
			pupil_id: r.pupil_id,
			department: departmentOf(r.instrument_id === 0 ? 0 : 1, r.instrument_id),
			exam,
			first_name: r.first_name,
			last_name: r.last_name,
			father: r.fathers_name,
			title: degreeTitle(exam),
		};
	});
}

/** The pupils the year's κατατακτήριες placed: an enrollment of the year with `evaluation` and a class (Βυζαντινή, Παραδοσιακή). */
async function placementCandidates(year: string): Promise<Candidate[]> {
	const rows = await executeQuery<{
		pupil_id: number;
		class_id: number;
		instrument_id: number;
		class_year: string;
		first_name: string;
		last_name: string;
		fathers_name: string;
	}>(
		`SELECT e.pupil_id, e.class_id, CASE WHEN e.class_id = 0 THEN 0 ELSE e.instrument_id END AS instrument_id, e.class_year,
		        p.first_name, p.last_name, p.fathers_name
		 FROM pupil_enrollments e JOIN pupils p ON p.id = e.pupil_id
		 WHERE e.registration_year = ? AND e.evaluation = 1 AND e.class_year != '' AND e.class_id IN (0, 1)`,
		[year],
	);
	const seen = new Set<string>();
	const candidates: Candidate[] = [];
	for (const r of rows) {
		const department = departmentOf(r.class_id, r.instrument_id);
		const key = `${r.pupil_id}:${department}`;
		if (seen.has(key)) continue;
		seen.add(key);
		candidates.push({
			pupil_id: r.pupil_id,
			department,
			exam: "",
			first_name: r.first_name,
			last_name: r.last_name,
			father: r.fathers_name,
			title: r.class_year,
		});
	}
	return candidates;
}

const parseYearKind = (params: { year: string; kind: string }): { year: string; kind: MinutesKind } => {
	const kind = z_MinutesKind.safeParse(params.kind);
	const consecutive = /^\d{4}-\d{4}$/.test(params.year) && Number(params.year.slice(5)) === Number(params.year.slice(0, 4)) + 1;
	if (!kind.success || !consecutive) throw APIError.badRequest("Μη έγκυρο σχολικό έτος ή είδος πρακτικού");
	return { year: params.year, kind: kind.data };
};

export const examMinutesRoutes = {
	list: new APIServer(
		{ method: "GET", path: "/exam-minutes/list/[year:string]/[kind:string]", responseSchema: z_MinutesList },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const { year, kind } = parseYearKind(params);
				const [rows, candidates, instruments, teachers, director] = await Promise.all([
					executeQuery<MinutesRow>(
						`SELECT ${COLUMNS} FROM exam_minutes WHERE school_year = ? AND kind = ? ORDER BY exam_date = '', exam_date, exam_time, department, id`,
						[year, kind],
					),
					kind === "final" ? finalCandidates(year) : placementCandidates(year),
					executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
					executeQuery<{ id: number; fullname: string; gender: string; former: number }>(
						"SELECT id, fullname, gender, former FROM teachers ORDER BY former, fullname",
					),
					executeQuery<{ value: string }>("SELECT value FROM exam_sheet_settings WHERE key = 'director_teacher_id'"),
				]);
				const minutes = rows.map(fromRow).filter((m): m is Minutes => m !== null);
				const instrumentName = new Map(instruments.map((i) => [i.id, i.name]));
				const departments = [...new Set([...candidates.map((c) => c.department), ...minutes.map((m) => m.department)])]
					.map((key) => {
						const classId = key === "byz" ? 0 : 1;
						const label = classId === 0 ? "Βυζαντινή Μουσική" : (instrumentName.get(Number(key.slice(4))) ?? "Παραδοσιακή Μουσική");
						return { key, label, class_id: classId };
					})
					.sort((a, b) => a.class_id - b.class_id || a.label.localeCompare(b.label, "el"));
				const directorId = Number(director[0]?.value);
				return {
					minutes,
					candidates,
					departments,
					teachers: teachers.map((t) => ({
						id: t.id,
						fullname: t.fullname.replace(/\s+/g, " ").trim(),
						gender: t.gender === "F" ? "F" : "M",
						former: !!t.former,
					})),
					director_id: Number.isInteger(directorId) && directorId > 0 ? directorId : null,
				};
			}, "Σφάλμα κατά την ανάκτηση των πρακτικών"),
	),
	get: new APIServer({ method: "GET", path: "/exam-minutes/[id:number]", responseSchema: z_Minutes }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const [row] = await executeQuery<MinutesRow>(`SELECT ${COLUMNS} FROM exam_minutes WHERE id = ?`, [params.id]);
			if (!row) throw APIError.notFound("Το πρακτικό δεν βρέθηκε");
			const minutes = fromRow(row);
			if (!minutes) throw new Error(`exam_minutes #${row.id} cannot be read`);
			return minutes;
		}, "Σφάλμα κατά την ανάκτηση του πρακτικού"),
	),
	save: new APIServer(
		{ method: "PUT", path: "/exam-minutes", schema: z_MinutesSave, responseSchema: z.object({ id: z.number().int().positive() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const now = Date.now();
				const values = [
					body.kind,
					body.school_year,
					body.department,
					body.department_title,
					body.exam_date,
					body.exam_time,
					body.decision,
					body.name_order,
					JSON.stringify(body.committee),
					JSON.stringify(body.representative),
					JSON.stringify(body.entries),
				];
				if (body.id === null) {
					const [row] = await executeQuery<{ id: number }>(
						`INSERT INTO exam_minutes (kind, school_year, department, department_title, exam_date, exam_time, decision, name_order,
						   committee, representative, entries, created_at, updated_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
						[...values, now, now],
					);
					return { id: row!.id };
				}
				const [row] = await executeQuery<{ id: number }>(
					`UPDATE exam_minutes SET kind = ?, school_year = ?, department = ?, department_title = ?, exam_date = ?, exam_time = ?,
					   decision = ?, name_order = ?, committee = ?, representative = ?, entries = ?, updated_at = ?
					 WHERE id = ? RETURNING id`,
					[...values, now, body.id],
				);
				if (!row) throw APIError.notFound("Το πρακτικό δεν βρέθηκε");
				return { id: row.id };
			}, "Σφάλμα κατά την αποθήκευση του πρακτικού"),
	),
	delete: new APIServer({ method: "DELETE", path: "/exam-minutes/[id:number]" }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const [row] = await executeQuery<{ id: number }>("DELETE FROM exam_minutes WHERE id = ? RETURNING id", [params.id]);
			if (!row) throw APIError.notFound("Το πρακτικό δεν βρέθηκε");
			return "Το πρακτικό διαγράφηκε";
		}, "Σφάλμα κατά τη διαγραφή του πρακτικού"),
	),
};
