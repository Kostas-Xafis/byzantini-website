import { z } from "astro/zod";
import { Bucket } from "@lib/bucket";
import { dbExec } from "@lib/db";
import { dumpDatabase } from "@lib/sqlDump";
import { APIServer, handlerResult } from "./APIServer";
import { APIError } from "./APIError";
import { authenticateMiddleware } from "./middleware/authenticate";

/**
 * SettingsBackup — «Αντίγραφο ασφαλείας» in the settings: the database dump, the list of stored files and each file.
 *
 * Open to every signed-in admin, the secretariat included (owner's decision, 2026-12-21; it was sysadmin + owner
 * from 2026-12-01). The backup is complete on purpose, so it restores the whole platform: the dump holds every table
 * the database has (read from `sqlite_master`, so a new migration's table is in it without a change here; the admins'
 * password hashes included) and the file list is every key in the bucket, private ones too (signatures, the stamp,
 * the header font, email attachments, contacts backups). Taking the database copy is written to the activity log
 * (`getDatabase` is a POST so `afterWrite` records it; the per-file downloads that follow are not, or one backup would
 * write hundreds of rows).
 */
const guard = [authenticateMiddleware];

/** browser-safe base64 (node:buffer cannot be imported from the shared registry). */
const bytesToBase64 = (bytes: Uint8Array) => {
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	return btoa(binary);
};

const getFileReq = z.object({ key: z.string().min(1, "Invalid bucket key") });

const toUint8Array = async (content: Awaited<ReturnType<typeof Bucket.get>>) => {
	if (!content) return null;
	if (content instanceof ArrayBuffer) return new Uint8Array(content);
	if ("arrayBuffer" in content && typeof content.arrayBuffer === "function") {
		return new Uint8Array(await content.arrayBuffer());
	}
	return null;
};

const safeDecode = (value: string) => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

const getKeyCandidates = (rawKey: string) => {
	const decoded = safeDecode(rawKey);
	const candidates = new Set<string>([
		rawKey,
		decoded,
		rawKey.normalize("NFC"),
		rawKey.normalize("NFD"),
		decoded.normalize("NFC"),
		decoded.normalize("NFD"),
		rawKey.replace(/\u00A0/g, " "),
		decoded.replace(/\u00A0/g, " "),
	]);
	return [...candidates];
};

export const settingsBackupRoutes = {
	getDatabase: new APIServer({ method: "POST", path: "/settings/backup/database", responseSchema: z.object({ sql: z.string() }) }, guard, () =>
		handlerResult(async () => {
			// Restorable SQL in the `wrangler d1 export` format (see lib/sqlDump.ts).
			const sql = await dumpDatabase(async (query) => (await dbExec<Record<string, unknown>>(query)).rows);
			return { sql };
		}, "Σφάλμα κατά τη λήψη αντιγράφου βάσης"),
	),
	getFiles: new APIServer({ method: "GET", path: "/settings/backup/files", responseSchema: z.object({ files: z.array(z.string()) }) }, guard, () =>
		handlerResult(async () => {
			const files = await Bucket.list();
			return { files };
		}, "Σφάλμα κατά τη λήψη λίστας αρχείων bucket"),
	),
	getFile: new APIServer(
		{ method: "POST", path: "/settings/backup/file", schema: getFileReq, responseSchema: z.object({ key: z.string(), dataBase64: z.string() }) },
		guard,
		({ body }) =>
			handlerResult(async () => {
				const { key: rawKey } = body;

				const keyCandidates = getKeyCandidates(rawKey);
				let file: Awaited<ReturnType<typeof Bucket.get>> | null = null;
				let key = rawKey;
				for (const candidate of keyCandidates) {
					file = await Bucket.get(candidate);
					if (file) {
						key = candidate;
						break;
					}
				}

				const bytes = await toUint8Array(file);
				if (!bytes) {
					throw APIError.notFound(`Το αρχείο δεν βρέθηκε: ${rawKey}`);
				}

				const dataBase64 = bytesToBase64(bytes);
				return { key, dataBase64 };
			}, "Σφάλμα κατά τη λήψη αρχείου bucket"),
	),
};
