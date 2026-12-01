import { z } from "astro/zod";
import type { TeacherClasses, TeacherInstruments, TeacherLocations, Teachers } from "@_types/entities";
import { Bucket } from "@lib/bucket";
import { extensionOfType, fileBaseName, safeBaseName, splitFileName, versionedFileName } from "@lib/bucket/fileNames";
import { isUploadImageType, MAX_UPLOAD_BYTES, THUMB_WIDTHS, thumbnailKey } from "@lib/bucket/publicFiles";
import { executeBatch, executeQuery, type BatchStatement } from "@lib/utils.server";
import { z_BlobUpload, z_IdArray, z_PublicTeacher, z_TeacherClassesResponse, z_TeacherInstruments, z_TeacherLocations, z_Teachers } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult, HTTP } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Teachers — Phase 4 route group (contracts + handlers in one place).
 * Ported from lib/routes/teachers.client|server.ts.
 */

const bucketPicturePrefix = "kathigites/picture/";
const bucketCVPrefix = "kathigites/cv/";

/**
 * Deletes the on-demand thumbnails (`kathigites/thumbs/w<N>/<name>`) of a picture that was deleted, replaced or
 * renamed. Best-effort: a missing or failing thumbnail delete never fails the request (a stale thumbnail is only
 * orphaned — its key embeds the old versioned name, which nothing links to any more).
 */
async function deletePictureThumbs(picture: string | null | undefined) {
	if (!picture) return;
	const keys = THUMB_WIDTHS.map((w) => thumbnailKey(bucketPicturePrefix + picture, w)).filter((k): k is string => k !== null);
	const results = await Promise.allSettled(keys.map((key) => Bucket.delete(key)));
	for (const r of results) if (r.status === "rejected") console.warn("Teacher thumbnail delete failed:", r.reason);
}

const SIGNATURE_PREFIX = "signatures/";
const SIGNATURE_TYPES = ["image/png", "image/jpeg", "image/webp"];

async function signatureTeacherOr404(id: number) {
	const [teacher] = await executeQuery<{ id: number; signature: string }>("SELECT id, signature FROM teachers WHERE id = ?", [id]);
	if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");
	return teacher;
}

const positiveInt = (message = "Μη έγκυρος θετικός ακέραιος") => z.number().int().min(0, message);

// ---- Group-specific request schemas (kept inside this file) ----
const z_SimpleTeacher = z_Teachers.omit({ picture: true, cv: true, signature: true, signature_name: true });

const teacherJoins = z.object({
	teacherClasses: z.array(z.number().int()),
	teacherLocations: z.array(z.number().int()),
	teacherInstruments: z.array(z.number().int()),
	priorities: z.array(z.number().int()),
	registrations_number: z.array(z.string()),
});

const JOIN_TABLES = ["teacher_classes", "teacher_locations", "teacher_instruments"] as const;

/** Removes the classes, study centres and instruments of the teachers (statements for `executeBatch`). */
const deleteJoins = (ids: number[]): BatchStatement[] => JOIN_TABLES.map((table) => [`DELETE FROM ${table} WHERE teacher_id IN (???)`, ids]);

/**
 * Inserts a teacher's classes (with their priorities and registration numbers, by position), study centres and
 * instruments. `id` null: the teacher the same batch has just inserted (the newest row: ids only grow).
 */
function insertJoins(id: number | null, joins: z.output<typeof teacherJoins>): BatchStatement[] {
	const teacher = id === null ? "(SELECT MAX(id) FROM teachers)" : "?";
	const idArgs = id === null ? [] : [id];
	return [
		...joins.teacherClasses.map((class_id, i): BatchStatement => [
			`INSERT INTO teacher_classes (teacher_id, class_id, priority, registration_number) VALUES (${teacher}, ?, ?, ?)`,
			[...idArgs, class_id, joins.priorities[i], joins.registrations_number[i] || null],
		]),
		...joins.teacherLocations.map((location_id): BatchStatement => [
			`INSERT INTO teacher_locations (teacher_id, location_id) VALUES (${teacher}, ?)`,
			[...idArgs, location_id],
		]),
		...joins.teacherInstruments.map((instrument_id): BatchStatement => [
			`INSERT INTO teacher_instruments (teacher_id, instrument_id) VALUES (${teacher}, ?)`,
			[...idArgs, instrument_id],
		]),
	];
}

const z_JoinedTeacher = z_SimpleTeacher.extend(teacherJoins.shape);
const postReq = z_JoinedTeacher.omit({ id: true });
const updateReq = z_JoinedTeacher;

const fileDeleteReq = z.object({
	id: positiveInt("Μη έγκυρο id"),
	type: z.union([z.literal("cv"), z.literal("picture")], { message: "Μη έγκυρος τύπος" }),
});

// Columns safe to serve without a session (mirror of z_PublicTeacher): never ΑΜΚΑ, phone or email.
const publicTeacherColumns = "id, fullname, picture, cv, linktree, bio, gender, title, visible, online";
type PublicTeacher = Omit<Teachers, "amka" | "email" | "telephone">;

export const teachersRoutes = {
	get: new APIServer({ method: "GET", path: "/teachers", responseSchema: z.array(z_Teachers) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<Teachers>("SELECT * FROM teachers"), "Σφάλμα κατά την ανάκτηση των δασκάλων"),
	),
	getPublic: new APIServer({ method: "GET", path: "/teachers/public", responseSchema: z.array(z_PublicTeacher) }, () =>
		handlerResult(async () => {
			// The registration form offers hidden teachers (they may still teach) but never former ones. Only the teachers the
			// public pages show (visible) keep their picture, bio, CV and link: a hidden teacher is just a name to pick.
			const teachers = await executeQuery<PublicTeacher>(`SELECT ${publicTeacherColumns} FROM teachers WHERE former = 0 ORDER BY fullname ASC`);
			return teachers.map((t) => (t.visible ? t : { ...t, picture: null, cv: null, bio: null, linktree: null }));
		}, "Σφάλμα κατά την ανάκτηση των δασκάλων"),
	),
	getById: new APIServer({ method: "POST", path: "/teachers/id", schema: z_IdArray, responseSchema: z_Teachers }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const [id] = body;
			const [teacher] = await executeQuery<Teachers>("SELECT * FROM teachers WHERE id=?", [id]);
			if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");
			return teacher;
		}, "Σφάλμα κατά την ανάκτηση του δασκάλου"),
	),
	getByPriorityClasses: new APIServer(
		{ method: "GET", path: "/teachers/priority/[class_type:string]", responseSchema: z.array(z_PublicTeacher) },
		({ params }) =>
			handlerResult(() => {
				const class_id = ["byz", "par", "eur"].findIndex((v) => v === params.class_type);
				if (class_id === -1) throw APIError.badRequest("Μη έγκυρος τύπος μουσικής");
				return executeQuery<PublicTeacher>(
					`SELECT ${publicTeacherColumns.replace(/(\w+)/g, "t.$1")} FROM teachers as t JOIN teacher_classes as tc ON t.id = tc.teacher_id WHERE tc.class_id=? AND visible=1 AND former=0 ORDER BY tc.priority ASC`,
					[class_id],
				);
			}, "Σφάλμα κατά την ανάκτηση των δασκάλων"),
	),
	getByFullnames: new APIServer({ method: "GET", path: "/teachers/fullnames", responseSchema: z.array(z_Teachers) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<Teachers>("SELECT * FROM teachers ORDER BY fullname ASC"), "Σφάλμα κατά την ανάκτηση των δασκάλων"),
	),
	getClasses: new APIServer({ method: "GET", path: "/teachers/teacherClasses", responseSchema: z.array(z_TeacherClassesResponse) }, () =>
		handlerResult(() => executeQuery<TeacherClasses>("SELECT * FROM teacher_classes"), "Σφάλμα κατά την ανάκτηση των μαθημάτων των δασκάλων"),
	),
	getClassesById: new APIServer(
		{ method: "POST", path: "/teachers/teacherClassesById", schema: z_IdArray, responseSchema: z.array(z_TeacherClassesResponse) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(
				() => executeQuery<TeacherClasses>("SELECT * FROM teacher_classes WHERE teacher_id IN (???)", body),
				"Σφάλμα κατά την ανάκτηση των μαθημάτων του δασκάλου",
			),
	),
	getLocations: new APIServer({ method: "GET", path: "/teachers/locations", responseSchema: z.array(z_TeacherLocations) }, () =>
		handlerResult(() => executeQuery<TeacherLocations>("SELECT * FROM teacher_locations")),
	),
	getLocationsById: new APIServer(
		{ method: "POST", path: "/teachers/locationsById", schema: z_IdArray, responseSchema: z.array(z_TeacherLocations) },
		[authenticateMiddleware],
		({ body }) => handlerResult(() => executeQuery<TeacherLocations>("SELECT * FROM teacher_locations WHERE teacher_id IN (???)", body)),
	),
	getInstruments: new APIServer({ method: "GET", path: "/teachers/instruments", responseSchema: z.array(z_TeacherInstruments) }, () =>
		handlerResult(() => executeQuery<TeacherInstruments>("SELECT * FROM teacher_instruments")),
	),
	getInstrumentsById: new APIServer(
		{ method: "POST", path: "/teachers/instrumentsById", schema: z_IdArray, responseSchema: z.array(z_TeacherInstruments) },
		[authenticateMiddleware],
		({ body }) => handlerResult(() => executeQuery<TeacherInstruments>("SELECT * FROM teacher_instruments WHERE teacher_id IN (???)", body)),
	),
	// The teacher and their classes, study centres and instruments are written in ONE batch: a failure halfway (a class
	// twice in the form, a lost connection) never leaves a teacher without them, or with half of them.
	post: new APIServer(
		{ method: "POST", path: "/teachers", schema: postReq, responseSchema: z.object({ insertId: z.number() }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const [teacher] = await executeBatch([
					[`INSERT INTO teachers (fullname, amka, email, telephone, linktree, bio, gender, title, visible, online, former) VALUES (???)`, body],
					...insertJoins(null, body),
				]);
				return { insertId: teacher.insertId };
			}, "Σφάλμα κατά την προσθήκη του δασκάλου"),
	),
	update: new APIServer({ method: "PUT", path: "/teachers", schema: updateReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const [existing] = await executeQuery<{ id: number }>("SELECT id FROM teachers WHERE id = ?", [body.id]);
			if (!existing) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");
			await executeBatch([
				[
					`UPDATE teachers SET fullname=?, amka=?, email=?, telephone=?, linktree=?, bio=?, gender=?, title=?, visible=?, online=?, former=? WHERE id=?`,
					body,
				],
				...deleteJoins([body.id]),
				...insertJoins(body.id, body),
			]);
			return "Teacher added successfully";
		}, "Σφάλμα κατά την ανανέωση του δασκάλου"),
	),
	fileUpload: new APIServer(
		{ method: "PUT", path: "/teachers/file/[id:number]", rawBlob: true, schema: z_BlobUpload },
		[authenticateMiddleware],
		({ params, body }) =>
			handlerResult(async () => {
				const { id } = params;
				const [teacher] = await executeQuery<Teachers>("SELECT * FROM teachers WHERE id = ?", [id]);
				if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");

				const blob = body;
				if (blob.size > MAX_UPLOAD_BYTES) throw new APIError(HTTP.PAYLOAD_TOO_LARGE, "Το αρχείο είναι πολύ μεγάλο (έως 10 MB)");
				const filetype = blob.type;
				const column = filetype === "application/pdf" ? "cv" : isUploadImageType(filetype) ? "picture" : null;
				if (!column) throw new APIError(HTTP.UNSUPPORTED_MEDIA_TYPE, "Μη υποστηριζόμενος τύπος αρχείου");
				const prefix = column === "cv" ? bucketCVPrefix : bucketPicturePrefix;

				// Replace safely: store the new file under a fresh versioned name, point the row at it, and only then
				// delete the previous file — a failed upload leaves the old one in place.
				const filename = versionedFileName(teacher.fullname, extensionOfType(filetype));
				await Bucket.put(await blob.arrayBuffer(), prefix + filename, filetype);
				await executeQuery(`UPDATE teachers SET ${column} = ? WHERE id = ?`, [filename, id]);
				const previous = teacher[column];
				if (previous && previous !== filename) {
					await Bucket.delete(prefix + previous);
					if (column === "picture") await deletePictureThumbs(previous);
				}
				return column === "cv" ? "Pdf uploaded successfully" : "Image uploaded successfully";
			}, "Σφάλμα κατά την αποθήκευση του αρχείου"),
	),
	fileRename: new APIServer({ method: "PUT", path: "/teachers/file/rename/[id:number]" }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async (T) => {
			const { id } = params;
			const [teacher] = await T.executeQuery<Teachers>("SELECT * FROM teachers WHERE id = ?", [id]);
			if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");

			// Files follow the teacher's name (`<fullname>-<version>.<ext>`); a renamed teacher's files get the new name
			// with a fresh version. Copy first, point the row at the copy, then delete the old key — a failure at any step
			// leaves the row on a file that exists.
			const newName = safeBaseName(teacher.fullname);
			for (const [column, prefix] of [
				["cv", bucketCVPrefix],
				["picture", bucketPicturePrefix],
			] as const) {
				const current = teacher[column];
				if (!current || fileBaseName(current) === newName) continue;
				const newFileName = versionedFileName(newName, splitFileName(current).ext);
				if (!(await Bucket.copy(prefix + current, prefix + newFileName))) continue;
				await T.executeQuery(`UPDATE teachers SET ${column} = ? WHERE id = ? AND ${column} = ?`, [newFileName, id, current]);
				await Bucket.delete(prefix + current);
				if (column === "picture") await deletePictureThumbs(current);
			}
			return "Files renamed successfully";
		}, "Σφάλμα κατά τη μετονομασία των αρχείων"),
	),
	fileDelete: new APIServer({ method: "PUT", path: "/teachers/file", schema: fileDeleteReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const [teacher] = await T.executeQuery<Teachers>("SELECT * FROM teachers WHERE id = ?", [body.id]);
			if (!teacher) throw APIError.notFound("Ο καθηγητής δεν βρέθηκε");
			// The row first, the file after: a failure never leaves the teacher on a missing file (at worst an orphaned one).
			if (body.type === "cv") {
				await T.executeQuery(`UPDATE teachers SET cv = NULL WHERE id = ?`, [body.id]);
				await Bucket.deleteUnreferenced([teacher.cv && bucketCVPrefix + teacher.cv]);
				return "Pdf deleted successfully" as string;
			} else if (body.type === "picture") {
				await T.executeQuery(`UPDATE teachers SET picture = NULL WHERE id = ?`, [body.id]);
				await Bucket.deleteUnreferenced([teacher.picture && bucketPicturePrefix + teacher.picture]);
				await deletePictureThumbs(teacher.picture);
				return "Image deleted successfully";
			}
			throw APIError.badRequest("Μη υποστηριζόμενος τύπος αρχείου");
		}, "Σφάλμα κατά τη διαγραφή του αρχείου"),
	),
	/**
	 * Deletes teachers with their classes, study centres and instruments in one batch, then their files (CV, picture
	 * and its thumbnails, signature): a failure never leaves a teacher row without its classes or on a missing file.
	 */
	delete: new APIServer({ method: "DELETE", path: "/teachers", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const ids = body;
			const files = await executeQuery<Pick<Teachers, "cv" | "picture" | "signature">>(
				`SELECT cv, picture, signature FROM teachers WHERE id IN (???)`,
				ids,
			);
			await executeBatch([...deleteJoins(ids), [`DELETE FROM teachers WHERE id IN (???)`, ids]]);
			await Bucket.deleteUnreferenced(
				files.flatMap((file) => [
					file.signature && SIGNATURE_PREFIX + file.signature,
					file.cv && bucketCVPrefix + file.cv,
					file.picture && bucketPicturePrefix + file.picture,
				]),
			);
			for (const file of files) await deletePictureThumbs(file.picture);
			return "Teacher/s deleted successfully";
		}, "Σφάλμα κατά τη διαγραφή του δασκάλου/δασκάλων"),
	),
	/**
	 * The latest school year (`registration_year`, "2025-2026") in which each teacher had a pupil — null when never.
	 * The admin teachers page uses it for the «Χωρίς μαθητές 3 έτη» hint (`lib/teachers/activity.ts`).
	 */
	lastYears: new APIServer(
		{ method: "GET", path: "/teachers/last-years", responseSchema: z.array(z.object({ teacher_id: z.number(), last_year: z.string().nullable() })) },
		[authenticateMiddleware],
		() =>
			handlerResult(() =>
				executeQuery<{ teacher_id: number; last_year: string | null }>(
					`SELECT t.id AS teacher_id, MAX(e.registration_year) AS last_year
					 FROM teachers t LEFT JOIN pupil_enrollments e ON e.teacher_id = t.id
					 GROUP BY t.id`,
				),
			),
	),
	/**
	 * «Ορισμός ως πρώην»: the teachers stop working for the school. Like the backfill's former teachers
	 * (migration 0012) they are hidden and lose their classes, study centres and instruments, so the public site and the enrollment forms
	 * no longer offer them; their enrollments keep their name. Undo: edit the teacher (untick «Πρώην»,
	 * re-add the classes).
	 */
	markFormer: new APIServer({ method: "PUT", path: "/teachers/former", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			await executeBatch([[`UPDATE teachers SET former = 1, visible = 0 WHERE id IN (???)`, body], ...deleteJoins(body)]);
			return "Teacher/s marked as former";
		}, "Σφάλμα κατά τον ορισμό ως πρώην"),
	),
	/**
	 * The teachers' scanned signatures for the «Δελτία Υποψηφίων» (migration 0015), set in the teacher's «Επεξεργασία» / «Προσθήκη»
	 * form by every admin. The files live in R2 under `signatures/`, which is NOT a public prefix (lib/bucket/publicFiles.ts):
	 * only `signature` streams one, to a signed-in admin. `signature_name` is the name printed under it.
	 */
	signature: new APIServer({ method: "GET", path: "/teachers/signature/[id:number]" }, [authenticateMiddleware], async ({ params }) => {
		const teacher = await signatureTeacherOr404(params.id).catch(() => null);
		const object = teacher?.signature ? await Bucket.get(SIGNATURE_PREFIX + teacher.signature) : null;
		if (!object) return APIServer.jsonError("Δεν υπάρχει υπογραφή", HTTP.NOT_FOUND);
		return new Response(await object.arrayBuffer(), {
			headers: {
				"Content-Type": object.httpMetadata?.contentType ?? "image/png",
				"Cache-Control": "private, max-age=3600",
				"X-Content-Type-Options": "nosniff",
			},
		});
	}),
	signatureUpload: new APIServer(
		{ method: "PUT", path: "/teachers/signature/[id:number]", rawBlob: true, schema: z_BlobUpload },
		[authenticateMiddleware],
		({ params, body }) =>
			handlerResult(async () => {
				const teacher = await signatureTeacherOr404(params.id);
				if (body.size > MAX_UPLOAD_BYTES) throw new APIError(HTTP.PAYLOAD_TOO_LARGE, "Το αρχείο είναι πολύ μεγάλο (έως 10 MB)");
				if (!SIGNATURE_TYPES.includes(body.type)) throw new APIError(HTTP.UNSUPPORTED_MEDIA_TYPE, "Η υπογραφή πρέπει να είναι εικόνα PNG, JPEG ή WebP");
				// A fresh name each time: the old file is deleted only once the row points at the new one.
				const filename = `${teacher.id}-${crypto.randomUUID().slice(0, 12)}.${extensionOfType(body.type)}`;
				await Bucket.put(await body.arrayBuffer(), SIGNATURE_PREFIX + filename, body.type);
				await executeQuery("UPDATE teachers SET signature = ? WHERE id = ?", [filename, teacher.id]);
				if (teacher.signature) await Bucket.delete(SIGNATURE_PREFIX + teacher.signature).catch((e) => console.warn("Old signature delete failed:", e));
				return "Η υπογραφή αποθηκεύτηκε";
			}, "Σφάλμα κατά την αποθήκευση της υπογραφής"),
	),
	signatureDelete: new APIServer({ method: "DELETE", path: "/teachers/signature/[id:number]" }, [authenticateMiddleware], ({ params }) =>
		handlerResult(async () => {
			const teacher = await signatureTeacherOr404(params.id);
			await executeQuery("UPDATE teachers SET signature = '' WHERE id = ?", [teacher.id]);
			if (teacher.signature) await Bucket.delete(SIGNATURE_PREFIX + teacher.signature).catch((e) => console.warn("Signature delete failed:", e));
			return "Η υπογραφή διαγράφηκε";
		}, "Σφάλμα κατά τη διαγραφή της υπογραφής"),
	),
	signatureName: new APIServer(
		{ method: "PUT", path: "/teachers/signature-name", schema: z.object({ id: z.number().int().positive(), signature_name: z.string().trim().max(120) }) },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				await signatureTeacherOr404(body.id);
				await executeQuery("UPDATE teachers SET signature_name = ? WHERE id = ?", [body.signature_name, body.id]);
				return "Το όνομα υπογραφής αποθηκεύτηκε";
			}, "Σφάλμα κατά την αποθήκευση του ονόματος"),
	),
};
