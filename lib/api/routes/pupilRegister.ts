import { z } from "astro/zod";
import { REGISTER_STATUSES, buildRegisterRows, type RegisterDegreeInput, type RegisterEnrollmentInput, type RegisterPupilInput } from "@lib/pupils/register";
import { currentSchoolYear } from "@lib/pupils/years";
import { executeQuery } from "@lib/utils.server";
import { APIServer, handlerResult } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * «Μητρώο σπουδαστών» (the school's «Γενικό Μητρώο», «Έγγραφα Σχολής» → `?tab=mitroo`, every admin; read-only): every
 * pupil as one row of the register, in ΑΜ order, built by `buildRegisterRows` (lib/pupils/register.ts) from four
 * queries (pupils, their enrollments, the instruments' and the teachers' names), never one per pupil. The page and the
 * print page filter the rows themselves (`filterRegister`), so the whole register (well over a thousand rows) comes in
 * one answer.
 */

const z_RegisterDepartment = z.object({
	class_id: z.number().int(),
	instrument_id: z.number().int(),
	label: z.string(),
	first_year: z.string(),
	last_year: z.string(),
	last_class: z.string(),
});

const z_RegisterRow = z.object({
	id: z.number().int(),
	am: z.number().int().nullable(),
	code: z.string(),
	last_name: z.string(),
	first_name: z.string(),
	fathers_name: z.string(),
	birth_year: z.number().int().nullable(),
	address: z.string(),
	phone: z.string(),
	email: z.string(),
	enrolled_at: z.number(),
	first_year: z.string(),
	last_year: z.string(),
	entry: z.array(z.object({ label: z.string(), class_year: z.string(), placed: z.boolean(), teacher: z.string() })),
	departments: z.array(z_RegisterDepartment),
	status: z.enum(REGISTER_STATUSES),
	stopped_year: z.string(),
	transfer_year: z.string(),
	transfer_from: z.string(),
	notes: z.array(z.string()),
	titles: z.array(z.string()),
});

const z_PupilRegister = z.object({
	/** The running school year: an enrollment in it or later counts as attending. */
	current_year: z.string(),
	rows: z.array(z_RegisterRow),
});

const PUPIL_COLUMNS =
	"id, am, orphan_code, first_name, last_name, fathers_name, birth_date, road, number, tk, region, telephone, cellphone, email, stopped_year, transfer_year, transfer_from";
const ENROLLMENT_COLUMNS = "pupil_id, registration_year, class_id, class_year, instrument_id, teacher_id, evaluation, date";

export const pupilRegisterRoutes = {
	list: new APIServer({ method: "GET", path: "/pupil-register", responseSchema: z_PupilRegister }, [authenticateMiddleware], () =>
		handlerResult(async () => {
			const [pupils, enrollments, instruments, teachers, degrees] = await Promise.all([
				executeQuery<RegisterPupilInput>(`SELECT ${PUPIL_COLUMNS} FROM pupils`),
				executeQuery<RegisterEnrollmentInput>(`SELECT ${ENROLLMENT_COLUMNS} FROM pupil_enrollments`),
				executeQuery<{ id: number; name: string }>("SELECT id, name FROM instruments"),
				executeQuery<{ id: number; fullname: string }>("SELECT id, fullname FROM teachers"),
				// Only the titles given a number count as issued (a row exists for an edited title too, which may never be printed).
				executeQuery<RegisterDegreeInput>("SELECT pupil_id, school_year, kind, instrument_id, number FROM degrees WHERE number IS NOT NULL"),
			]);
			const currentYear = currentSchoolYear();
			return {
				current_year: currentYear,
				rows: buildRegisterRows({
					pupils,
					degrees,
					enrollments,
					instruments: Object.fromEntries(instruments.map((i) => [i.id, i.name])),
					teachers: Object.fromEntries(teachers.map((t) => [t.id, t.fullname])),
					currentYear,
				}),
			};
		}, "Σφάλμα κατά την ανάκτηση του μητρώου"),
	),
};
