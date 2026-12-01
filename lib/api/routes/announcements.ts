import { z } from "astro/zod";
import type { AnnouncementImages, Announcements } from "@_types/entities";
import { Bucket } from "@lib/bucket";
import { extensionOfType, fileBaseName, splitFileName, versionedFileName } from "@lib/bucket/fileNames";
import { MAX_UPLOAD_BYTES } from "@lib/bucket/publicFiles";
import { compressImageForThumb } from "@lib/images";
import { executeBatch, executeQuery, questionMarks, type BatchResult } from "@lib/utils.server";
import { z_AnnouncementImageUpload, z_AnnouncementImages, z_Announcements, z_IdArray } from "@lib/api/schemas";
import { APIError } from "./APIError";
import { APIServer, handlerResult, HTTP } from "./APIServer";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * Announcements — Phase 4 port (contracts + handlers in one place).
 * Ported from lib/routes/announcements.client|server.ts.
 *
 * Route keys mirror the old `AnnouncementsRoutes` so components keep working:
 * get, getImages, getForPage, getById, getImagesById, getByTitle, post,
 * update, delete, postImage, imagesDelete.
 */

const bucketPrefix = "anakoinoseis/images/";

type ImageRow = Pick<AnnouncementImages, "announcement_id" | "name">;

/** The stored files of image rows: the image and its thumbnail. */
const imageKeys = (images: readonly ImageRow[]) =>
	images.flatMap(({ announcement_id, name }) =>
		name ? [`${bucketPrefix}${announcement_id}/${name}`, `${bucketPrefix}${announcement_id}/thumb_${name}`] : [],
	);

// ---- Local types & group-specific request/response schemas ----
const positiveInt = (message = "Μη έγκυρος θετικός ακέραιος") => z.number().int().min(0, message);

// The old postReq merged `links: string()` over the announcement shape (no Greek
// message on that single field), so re-declare it here for parity.
const postReq = z_Announcements.omit({ id: true, views: true }).extend({ links: z.string() });
const updateReq = z_Announcements.omit({ views: true });

// `getForPage` selects only id/title/date/content/views + main_image/total_images
// (no `links`), and `main_image` is nullable when no image is flagged as main.
const z_PageAnnouncement = z.object({
	id: positiveInt("Μη έγκυρο id"),
	title: z.string().min(1, "Μη έγκυρος τίτλος"),
	date: z.number().int("Μη έγκυρη ημερομηνία"),
	content: z.string("Μη έγκυρο περιεχόμενο"),
	views: positiveInt("Μη έγκυρες προβολές"),
	main_image: z.string().nullable(),
	total_images: z.number().int(),
});
export type PageAnnouncement = z.infer<typeof z_PageAnnouncement>;
// `getByTitle` images only carry name/is_main (no id/announcement_id).
const z_ImageOnPage = z.object({
	name: z.string("Μη έγκυρο όνομα").nullable(),
	is_main: z.union([z.boolean(), z.literal(0), z.literal(1), z.null()]),
});
const z_GetByTitleResponse = z_Announcements.extend({ images: z.array(z_ImageOnPage) });
const insertResponse = z.object({ insertId: z.number().int().min(0, "Μη έγκυρο insertId") });

export const announcementsRoutes = {
	get: new APIServer({ method: "GET", path: "/announcements", responseSchema: z.array(z_Announcements) }, () =>
		handlerResult(() => executeQuery<Announcements>("SELECT * FROM announcements"), "Σφάλμα κατά την ανάκτηση των ανακοινώσεων"),
	),
	getImages: new APIServer({ method: "GET", path: "/announcements/images", responseSchema: z.array(z_AnnouncementImages) }, [authenticateMiddleware], () =>
		handlerResult(() => executeQuery<AnnouncementImages>("SELECT * FROM announcement_images"), "Σφάλμα κατά την ανάκτηση των εικόνων των ανακοινώσεων"),
	),
	getForPage: new APIServer({ method: "GET", path: "/announcements/page", responseSchema: z.array(z_PageAnnouncement) }, () =>
		handlerResult(
			() =>
				executeQuery<PageAnnouncement>(
					`SELECT a.id, a.title, a.date, a.content, a.views,
			(SELECT ai.name FROM announcement_images as ai WHERE ai.announcement_id = a.id AND ai.is_main) as main_image,
			COUNT(i.name) as total_images
		FROM announcements as a LEFT JOIN announcement_images as i ON a.id = i.announcement_id
		GROUP BY a.id ORDER BY a.date DESC`,
				),
			"Σφάλμα κατά την ανάκτηση των ανακοινώσεων",
		),
	),
	getById: new APIServer({ method: "POST", path: "/announcements/id", schema: z_IdArray, responseSchema: z_Announcements }, ({ body }) =>
		handlerResult(async () => {
			const [id] = body;
			const [announcement] = await executeQuery<Announcements>("SELECT * FROM announcements WHERE id = ?", [id]);
			if (!announcement) throw APIError.notFound("Η ανακοίνωση δεν βρέθηκε");
			return announcement;
		}),
	),
	getImagesById: new APIServer(
		{ method: "GET", path: "/announcements/images/[id:number]", responseSchema: z.array(z_AnnouncementImages) },
		[authenticateMiddleware],
		({ params }) =>
			handlerResult(async () => {
				const { id } = params;
				const images = await executeQuery<AnnouncementImages>("SELECT * FROM announcement_images WHERE announcement_id = ?", [id]);
				if (!images || !images.length) throw APIError.notFound("Οι εικόνες δεν βρέθηκαν");
				return images;
			}),
	),
	getByTitle: new APIServer({ method: "POST", path: "/announcements/title/[title:string]", responseSchema: z_GetByTitleResponse }, ({ params }) =>
		handlerResult(async (T) => {
			// Titles are matched by their comma-less form: announcement URLs drop
			// commas (the platform router rejects %2C), so lookups receive the
			// comma-stripped title ("… μουσικής, 25 Ιουνίου" → "… μουσικής 25 Ιουνίου").
			const [announcement] = await T.executeQuery<Announcements>("SELECT * FROM announcements WHERE REPLACE(title, ',', '') = ? LIMIT 1", [params.title]);
			if (!announcement) throw APIError.notFound("Η ανακοίνωση δεν βρέθηκε");
			const images = await T.executeQuery<AnnouncementImages>("SELECT name, is_main FROM announcement_images WHERE announcement_id = ?", [
				announcement.id,
			]);
			await T.executeQuery("UPDATE announcements SET views = views + 1 WHERE id = ?", [announcement.id]);
			return { ...announcement, images };
		}, "Η ανακοίνωση δεν βρέθηκε"),
	),
	// `content` is stored as typed: the text format (lib/announcements/format.ts) links bare addresses when it
	// renders. (The old handlers wrapped them in <a href='…'> here — re-wrapping them on every edit.)
	post: new APIServer({ method: "POST", path: "/announcements", schema: postReq, responseSchema: insertResponse }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			body.links = body.links.replaceAll("youtu.be/", "www.youtube.com/embed/").replaceAll("watch?v=", "embed/");
			const { insertId } = await T.executeQuery(`INSERT INTO announcements (title, content, date, links) VALUES (???)`, body);
			return { insertId };
		}, "Σφάλμα κατά την προσθήκη της ανακοίνωσης"),
	),
	update: new APIServer({ method: "PUT", path: "/announcements", schema: updateReq }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async (T) => {
			const [existing] = await T.executeQuery<Pick<Announcements, "title">>("SELECT title FROM announcements WHERE id = ?", [body.id]);
			if (!existing) throw APIError.notFound("Η ανακοίνωση δεν βρέθηκε");
			body.links = body.links.replaceAll("youtu.be/", "www.youtube.com/embed/").replaceAll("watch?v=", "embed/");
			await T.executeQuery(`UPDATE announcements SET title = ?, content = ?, date = ?, links = ? WHERE id = ?`, body);
			return "Announcement updated successfully";
		}, "Σφάλμα κατά την ενημέρωση της ανακοίνωσης"),
	),
	/**
	 * Deletes announcements with their image rows in one batch, then the image files of exactly the rows deleted
	 * (`RETURNING`): a failure never leaves an announcement or an image row on a missing file, at worst an orphaned file.
	 * The sitemap is built from the table, so it follows by itself.
	 */
	delete: new APIServer({ method: "DELETE", path: "/announcements", schema: z_IdArray }, [authenticateMiddleware], ({ body }) =>
		handlerResult(async () => {
			const ids = body;
			const announcements = await executeQuery<Pick<Announcements, "id">>(`SELECT id FROM announcements WHERE id IN (${questionMarks(ids)})`, ids);
			if (!announcements || !announcements.length) throw APIError.notFound("Οι ανακοινώσεις δεν βρέθηκαν");
			const [images] = await executeBatch<ImageRow>([
				[`DELETE FROM announcement_images WHERE announcement_id IN (???) RETURNING announcement_id, name`, ids],
				[`DELETE FROM announcements WHERE id IN (???)`, ids],
			]);
			await Bucket.deleteUnreferenced(imageKeys(images.rows));
			return "Announcement/s deleted successfully";
		}, "Σφάλμα κατά τη διαγραφή των ανακοινώσεων"),
	),
	postImage: new APIServer(
		{ method: "POST", path: "/announcements/images", multipart: true, schema: z_AnnouncementImageUpload, responseSchema: insertResponse },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				const { announcement_id, fileData, fileType, is_main } = body;
				if (fileData.size > MAX_UPLOAD_BYTES) throw new APIError(HTTP.PAYLOAD_TOO_LARGE, "Το αρχείο είναι πολύ μεγάλο (έως 10 MB)");
				const [announcement] = await executeQuery<Pick<Announcements, "id">>("SELECT id FROM announcements WHERE id = ?", [announcement_id]);
				if (!announcement) throw APIError.notFound("Η ανακοίνωση δεν βρέθηκε");

				// A fresh versioned name per upload: re-uploading "photo.jpg" never overwrites (or shares a key with) a
				// stored photo, so replacing one is upload-new-then-delete-old on the client.
				const fileName = versionedFileName(fileBaseName(body.name), splitFileName(body.name).ext || extensionOfType(fileType));

				// Files first: a failed upload leaves no row behind. Then the row, in one batch with the main-image swap.
				// `keys`: the image and its thumbnail (`thumb_<name>`) in the announcement's folder.
				const keys = imageKeys([{ announcement_id, name: fileName }]);
				let results: BatchResult<ImageRow>[];
				try {
					const fileBytes = await fileData.arrayBuffer();
					await Bucket.put(fileBytes, keys[0], fileType);
					// Thumbnail is generated in-process via the Cloudflare Images binding
					// (retired the external dockerized image-compression service).
					const thumb = await compressImageForThumb(fileBytes, fileType);
					await Bucket.put(thumb.bytes, keys[1], thumb.contentType);

					// A new main image replaces the previous one in ONE batch (delete the old main row(s) + insert the new
					// one): never two main images, and never none if the upload failed above. The insert is guarded: an
					// announcement deleted meanwhile gets no image row.
					results = await executeBatch<ImageRow>([
						...(is_main
							? [
									[
										"DELETE FROM announcement_images WHERE announcement_id = ? AND is_main = 1 RETURNING announcement_id, name",
										[announcement_id],
									] as const,
								]
							: []),
						[
							"INSERT INTO announcement_images (announcement_id, name, is_main) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM announcements WHERE id = ?1)",
							[announcement_id, fileName, is_main ? 1 : 0],
						],
					]);
				} catch (e) {
					// No row points at the new files (a retry stores them under a new name).
					await Bucket.deleteUnreferenced(keys);
					throw e;
				}
				const inserted = results[results.length - 1];
				// The replaced main image's files go only after the new row is in place.
				const replaced = is_main ? imageKeys(results[0].rows) : [];
				if (inserted.changes === 0) {
					await Bucket.deleteUnreferenced([...keys, ...replaced]);
					throw APIError.notFound("Η ανακοίνωση δεν βρέθηκε");
				}
				await Bucket.deleteUnreferenced(replaced);
				return { insertId: inserted.insertId };
			}, "Σφάλμα κατά την προσθήκη της εικόνας"),
	),
	imagesDelete: new APIServer(
		{ method: "DELETE", path: "/announcements/images/id/[announcement_id:number]", schema: z_IdArray },
		[authenticateMiddleware],
		({ body }) =>
			handlerResult(async () => {
				// One statement returns exactly the rows it deleted; their files go after (a retry finds nothing left: 404).
				const [deleted] = await executeBatch<ImageRow>([[`DELETE FROM announcement_images WHERE id IN (???) RETURNING announcement_id, name`, body]]);
				if (deleted.rows.length === 0) throw APIError.notFound("Οι εικόνες δεν βρέθηκαν");
				await Bucket.deleteUnreferenced(imageKeys(deleted.rows));
				return "Images deleted successfully";
			}, "Σφάλμα κατά τη διαγραφή των εικόνων"),
	),
};
