import { z } from "astro/zod";
import { z_TeacherPromote, z_TeacherRanksList, z_TeacherRanksSave, type z_CertificateSigner } from "@lib/api/schemas";
import { rankOrderError, type RankRow, type RankTitle } from "@lib/teachers/upgrade";
import { executeBatch, executeQuery, type BatchStatement } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Αναδιαβάθμιση διδασκόντων» (tab `anavathmisi` of «Έγγραφα Σχολής», lib/teachers/upgrade.ts, migration 0024): a
 * Δάσκαλος or Ἐπιμελητής who completes five school years of teaching is upgraded to Καθηγητής by the ministry.
 *
 * - `list`: every current teacher (not «Πρώην») with the school years they had pupils, per music type (the register),
 *   and their stored ranks (`teacher_ranks`), plus the principal and the stamp for the letter. The page computes the
 *   rest (years, five-year hint, the letter); nothing of the letter is stored.
 * - `save`: a teacher's rank today (`teachers.title`) and the ranks of one music type (from which school year, by
 *   which ministry decision), in one batch.
 * - `promote`: «Ορισμός ως Καθηγητές» after the ministry's approval: `teachers.title = 0` and the Καθηγητής rank (from
 *   the school year, with the decision), for every picked teacher in one batch.
 * Every admin.
 */

type Signer = z.infer<typeof z_CertificateSigner>;

/** The principal who signs and the stamp (the «Δελτία Υποψηφίων» settings every document shares). */
async function signing(): Promise<{ director: Signer | null; stamp: string }> {
	const settings = await executeQuery<{ key: string; value: string }>(
		"SELECT key, value FROM exam_sheet_settings WHERE key IN ('director_teacher_id', 'stamp')",
	);
	const directorId = Number(settings.find((s) => s.key === "director_teacher_id")?.value);
	let director: Signer | null = null;
	if (Number.isInteger(directorId) && directorId > 0) {
		const [teacher] = await executeQuery<Omit<Signer, "former" | "gender"> & { former: number; gender: string }>(
			"SELECT id, fullname, gender, signature_name, signature, former FROM teachers WHERE id = ?",
			[directorId],
		);
		if (teacher) director = { ...teacher, gender: teacher.gender === "F" ? "F" : "M", former: !!teacher.former };
	}
	return { director, stamp: settings.find((s) => s.key === "stamp")?.value ?? "" };
}

/** "2019-2020" (two consecutive years), else 400. */
const yearOr400 = (year: string) => {
	if (Number(year.slice(5)) !== Number(year.slice(0, 4)) + 1) throw APIError.badRequest("Μη έγκυρο σχολικό έτος");
	return year;
};

const asTitle = (title: number): RankTitle => (title === 1 || title === 2 ? title : 0);

export const teacherRanksRoutes = {
	list: new APIServer({ method: "GET", path: "/teachers/upgrade", responseSchema: z_TeacherRanksList }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const [teachers, classes, years, ranks, sign] = await Promise.all([
				executeQuery<{ id: number; fullname: string; gender: string | null; title: number | null }>(
					"SELECT id, fullname, gender, title FROM teachers WHERE former = 0 ORDER BY fullname",
				),
				executeQuery<{ teacher_id: number; class_id: number }>("SELECT teacher_id, class_id FROM teacher_classes"),
				executeQuery<{ teacher_id: number; class_id: number; year: string; pupils: number }>(
					`SELECT e.teacher_id, e.class_id, e.registration_year AS year, COUNT(DISTINCT e.pupil_id) AS pupils
					 FROM pupil_enrollments e JOIN teachers t ON t.id = e.teacher_id AND t.former = 0
					 GROUP BY e.teacher_id, e.class_id, e.registration_year`,
				),
				executeQuery<RankRow & { teacher_id: number }>(
					"SELECT teacher_id, class_id, title, from_year, decision FROM teacher_ranks ORDER BY teacher_id, class_id, from_year",
				),
				signing(),
			]);
			const of = <T extends { teacher_id: number }>(rows: T[]) => {
				const map = new Map<number, T[]>();
				for (const row of rows) map.set(row.teacher_id, [...(map.get(row.teacher_id) ?? []), row]);
				return map;
			};
			const classesOf = of(classes);
			const yearsOf = of(years);
			const ranksOf = of(ranks);
			return {
				teachers: teachers.map((t) => ({
					id: t.id,
					fullname: t.fullname,
					gender: t.gender === "F" ? ("F" as const) : ("M" as const),
					title: asTitle(t.title ?? 0),
					classes: (classesOf.get(t.id) ?? []).map((c) => c.class_id),
					years: (yearsOf.get(t.id) ?? []).map(({ class_id, year, pupils }) => ({ class_id, year, pupils })),
					ranks: (ranksOf.get(t.id) ?? []).map(({ class_id, title, from_year, decision }) => ({
						class_id,
						title: asTitle(title),
						from_year,
						decision,
					})),
				})),
				...sign,
			};
		}, "Σφάλμα κατά την ανάκτηση των διδασκόντων"),
	),
	save: new APIServer({ method: "PUT", path: "/teachers/upgrade/ranks", schema: z_TeacherRanksSave }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const [teacher] = await executeQuery<{ id: number }>("SELECT id FROM teachers WHERE id = ?", [body.teacher_id]);
			if (!teacher) throw APIError.notFound("Ο διδάσκων δεν βρέθηκε");
			for (const rank of body.ranks) yearOr400(rank.from_year);
			const invalid = rankOrderError(body.ranks);
			if (invalid) throw APIError.badRequest(invalid);
			const now = Date.now();
			await executeBatch([
				["UPDATE teachers SET title = ? WHERE id = ?", [body.title, body.teacher_id]],
				["DELETE FROM teacher_ranks WHERE teacher_id = ? AND class_id = ?", [body.teacher_id, body.class_id]],
				...body.ranks.map((rank): BatchStatement => [
					"INSERT INTO teacher_ranks (teacher_id, class_id, title, from_year, decision, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
					[body.teacher_id, body.class_id, rank.title, rank.from_year, rank.decision, now],
				]),
			]);
			return "Οι βαθμίδες αποθηκεύτηκαν";
		}, "Σφάλμα κατά την αποθήκευση των βαθμίδων"),
	),
	promote: new APIServer({ method: "PUT", path: "/teachers/upgrade/promote", schema: z_TeacherPromote }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const year = yearOr400(body.school_year);
			const ids = [...new Set(body.ids)];
			const found = await executeQuery<{ id: number }>("SELECT id FROM teachers WHERE id IN (???) AND former = 0", ids);
			if (found.length !== ids.length) throw APIError.notFound("Κάποιος από τους διδάσκοντες δεν βρέθηκε");
			const now = Date.now();
			await executeBatch([
				["UPDATE teachers SET title = 0 WHERE id IN (???)", ids],
				...ids.map((id): BatchStatement => [
					`INSERT INTO teacher_ranks (teacher_id, class_id, title, from_year, decision, updated_at) VALUES (?, ?, 0, ?, ?, ?)
						 ON CONFLICT (teacher_id, class_id, title) DO UPDATE SET from_year = excluded.from_year, decision = excluded.decision, updated_at = excluded.updated_at`,
					[id, body.class_id, year, body.decision, now],
				]),
			]);
			return "Η αναβάθμιση καταχωρίστηκε";
		}, "Σφάλμα κατά τον ορισμό ως Καθηγητές"),
	),
};
