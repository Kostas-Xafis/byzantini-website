import { z } from "astro/zod";
import { z_CertificatePlacements, z_CertificatePupilData, z_CertificateSigner, z_PlacementDateSave, type z_CertificatePupil } from "@lib/api/schemas";
import { pupilPlacements, type CertificateEnrollment } from "@lib/documents/certificates";
import { executeQuery } from "@lib/utils.server";
import { APIError } from "./APIError";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Βοηθήματα»: the two certificates the principal signs for one pupil (lib/documents/certificates, the
 * «Βοηθήματα» page and the pupil's card in the Μαθητολόγιο):
 * - «Βεβαίωση σπουδών»: the pupil's years at the school (enrolled or placed, then year by year), from the register.
 * - «Βεβαίωση κατάταξης»: a pupil placed by the κατατακτήριες exams of a school year (date, ministry decision, class).
 *
 * The routes answer the register's data; the page computes the certificates (client-safe lib), lets the secretariat
 * correct any text and prints it. Nothing of a certificate is stored, only the day of each year's κατατακτήριες
 * (`exam_sheet_settings` key `placement_date:<year>`). The ministry decisions, the principal and the stamp are the
 * «Δελτία Υποψηφίων»'s settings (`decision:<year>`, `director_teacher_id`, `stamp`). Every admin.
 */

type Pupil = z.infer<typeof z_CertificatePupil>;
type Signer = z.infer<typeof z_CertificateSigner>;

const PUPIL_COLUMNS = "id, first_name, last_name, fathers_name, birth_date, am, orphan_code, transfer_year, transfer_from, stopped_year";
const ENROLLMENT_COLUMNS = "registration_year, class_id, class_year, instrument_id, teacher_id, evaluation, pass";
const PLACEMENT_DATE = "placement_date:";
const DECISION = "decision:";

/** The «Δελτία Υποψηφίων» settings the certificates read: decisions and exam days by year, the principal, the stamp. */
async function signing() {
	const settings = await executeQuery<{ key: string; value: string }>(
		`SELECT key, value FROM exam_sheet_settings
		 WHERE key IN ('director_teacher_id', 'stamp') OR key LIKE '${DECISION}%' OR key LIKE '${PLACEMENT_DATE}%'`,
	);
	const byYear = (prefix: string) => Object.fromEntries(settings.filter((s) => s.key.startsWith(prefix)).map((s) => [s.key.slice(prefix.length), s.value]));
	const directorId = Number(settings.find((s) => s.key === "director_teacher_id")?.value);
	let director: Signer | null = null;
	if (Number.isInteger(directorId) && directorId > 0) {
		const [teacher] = await executeQuery<Omit<Signer, "former" | "gender"> & { former: number; gender: string }>(
			"SELECT id, fullname, gender, signature_name, signature, former FROM teachers WHERE id = ?",
			[directorId],
		);
		if (teacher) director = { ...teacher, gender: teacher.gender === "F" ? "F" : "M", former: !!teacher.former };
	}
	return {
		decisions: byYear(DECISION),
		placementDates: byYear(PLACEMENT_DATE),
		director,
		stamp: settings.find((s) => s.key === "stamp")?.value ?? "",
	};
}

const yearOr400 = (year: string) => {
	if (!/^\d{4}-\d{4}$/.test(year) || Number(year.slice(5)) !== Number(year.slice(0, 4)) + 1) throw APIError.badRequest("Μη έγκυρο σχολικό έτος");
	return year;
};

export const certificatesRoutes = {
	pupil: new APIServer(
		{ method: "GET", path: "/certificates/pupil/[id:number]", responseSchema: z_CertificatePupilData },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const [pupil] = await executeQuery<Pupil>(`SELECT ${PUPIL_COLUMNS} FROM pupils WHERE id = ?`, [params.id]);
				if (!pupil) throw APIError.notFound("Ο μαθητής δεν βρέθηκε");
				const [enrollments, instruments, settings] = await Promise.all([
					executeQuery<CertificateEnrollment & { evaluation: number }>(
						`SELECT ${ENROLLMENT_COLUMNS} FROM pupil_enrollments WHERE pupil_id = ? ORDER BY registration_year, id`,
						[pupil.id],
					),
					executeQuery<{ id: number; name: string }>(
						"SELECT id, name FROM instruments WHERE id IN (SELECT instrument_id FROM pupil_enrollments WHERE pupil_id = ?)",
						[pupil.id],
					),
					signing(),
				]);
				return {
					pupil,
					enrollments,
					instruments: Object.fromEntries(instruments.map((i) => [String(i.id), i.name])),
					decisions: settings.decisions,
					placement_dates: settings.placementDates,
					director: settings.director,
					stamp: settings.stamp,
				};
			}, "Σφάλμα κατά την ανάκτηση του μαθητή"),
	),
	placements: new APIServer(
		{ method: "GET", path: "/certificates/placements/[year:string]", responseSchema: z_CertificatePlacements },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const year = yearOr400(params.year);
				// Every Βυζαντινή / Παραδοσιακή enrollment of the pupils enrolled that year: a placement is found in a pupil's history.
				const ofYear = "SELECT pupil_id FROM pupil_enrollments WHERE registration_year = ? AND class_id IN (0, 1)";
				const [pupils, enrollments, instruments, [pending], settings] = await Promise.all([
					executeQuery<Pupil>(`SELECT ${PUPIL_COLUMNS} FROM pupils WHERE id IN (${ofYear})`, [year]),
					executeQuery<CertificateEnrollment & { pupil_id: number; evaluation: number }>(
						`SELECT pupil_id, ${ENROLLMENT_COLUMNS} FROM pupil_enrollments WHERE class_id IN (0, 1) AND pupil_id IN (${ofYear})`,
						[year],
					),
					executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
					executeQuery<{ n: number }>(
						"SELECT COUNT(*) AS n FROM pupil_enrollments WHERE registration_year = ? AND class_id IN (0, 1) AND evaluation = 1 AND class_year = ''",
						[year],
					),
					signing(),
				]);
				const enrollmentsOf = new Map<number, CertificateEnrollment[]>();
				for (const e of enrollments) enrollmentsOf.set(e.pupil_id, [...(enrollmentsOf.get(e.pupil_id) ?? []), e]);
				const instrumentName = new Map(instruments.map((i) => [i.id, i.name]));

				const rows = pupils.flatMap((pupil) =>
					pupilPlacements(pupil, enrollmentsOf.get(pupil.id) ?? [])
						.filter((p) => p.registration_year === year)
						.map((p) => ({
							pupil,
							class_id: p.class_id,
							instrument_id: p.instrument_id,
							instrument_name: p.class_id === 0 ? "Βυζαντινή Μουσική" : (instrumentName.get(p.instrument_id) ?? "Παραδοσιακή Μουσική"),
							class_year: p.class_year,
							flagged: p.flagged,
						})),
				);
				rows.sort(
					(a, b) =>
						Number(b.flagged) - Number(a.flagged) ||
						a.class_id - b.class_id ||
						a.instrument_name.localeCompare(b.instrument_name, "el") ||
						a.pupil.last_name.localeCompare(b.pupil.last_name, "el") ||
						a.pupil.first_name.localeCompare(b.pupil.first_name, "el"),
				);
				return {
					year,
					exam_date: settings.placementDates[year] ?? "",
					decision: settings.decisions[year] ?? "",
					rows,
					pending: pending?.n ?? 0,
					director: settings.director,
					stamp: settings.stamp,
				};
			}, "Σφάλμα κατά την ανάκτηση των κατατάξεων"),
	),
	savePlacementDate: new APIServer(
		{ method: "PUT", path: "/certificates/placement-date", schema: z_PlacementDateSave },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const key = `${PLACEMENT_DATE}${yearOr400(body.school_year)}`;
				if (!body.date) {
					await executeQuery("DELETE FROM exam_sheet_settings WHERE key = ?", [key]);
					return "Η ημερομηνία των κατατακτηρίων διαγράφηκε";
				}
				await executeQuery("INSERT INTO exam_sheet_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [
					key,
					body.date,
				]);
				return "Η ημερομηνία των κατατακτηρίων αποθηκεύτηκε";
			}, "Σφάλμα κατά την αποθήκευση της ημερομηνίας"),
	),
};
