import type { UpgradeLetter } from "@lib/teachers/upgrade";
import type { Signer } from "../documents/paperKit.solid";
import { toast } from "../toast";

/**
 * Hand-over of the «Αναδιαβάθμιση διδασκόντων» letter to its print page (`/admin/voithimata/anavathmisi?doc=<id>`, a
 * new tab), as the certificates do (voithimata/certificatePrint.ts): nothing of the letter is stored on the server and
 * the corrections must print exactly as previewed, so the letter goes through `localStorage` under the id just before
 * the tab opens, and the print page moves it into its own `sessionStorage` (a reload keeps it, closing the tab drops
 * it). A leftover older than ten minutes is removed on the next print.
 */

export type UpgradePrintPayload = { title: string; created_at: number; classId: number; director: Signer | null; stamp: string; letter: UpgradeLetter };

const PREFIX = "anavathmisi-print:";
const MAX_AGE = 10 * 60 * 1000;

/** Opens the print page of the letter in a new tab. */
export function openUpgradePrint(payload: Omit<UpgradePrintPayload, "created_at">) {
	const id = crypto.randomUUID().slice(0, 12);
	const key = PREFIX + id;
	try {
		for (let i = localStorage.length - 1; i >= 0; i--) {
			const stale = localStorage.key(i);
			if (!stale?.startsWith(PREFIX)) continue;
			let created = 0;
			try {
				created = (JSON.parse(localStorage.getItem(stale) ?? "{}") as Partial<UpgradePrintPayload>).created_at ?? 0;
			} catch {
				created = 0;
			}
			if (Date.now() - created > MAX_AGE) localStorage.removeItem(stale);
		}
		localStorage.setItem(key, JSON.stringify({ ...payload, created_at: Date.now() } satisfies UpgradePrintPayload));
	} catch {
		// Storage blocked (private window, full): the print page says so.
	}
	const opened = window.open(`/admin/voithimata/anavathmisi?doc=${id}`, "_blank");
	if (!opened) {
		try {
			localStorage.removeItem(key);
		} catch {
			// nothing stored
		}
		toast.warning("Ο φυλλομετρητής δεν άνοιξε τη σελίδα εκτύπωσης: επιτρέψτε τα αναδυόμενα παράθυρα για αυτή τη σελίδα και ξαναπατήστε «Εκτύπωση».");
	}
}

/** The print page's letter (null: opened by hand, from another browser, or after the hand-over expired). */
export function takeUpgradePrint(id: string): UpgradePrintPayload | null {
	const key = PREFIX + id;
	try {
		const kept = sessionStorage.getItem(key);
		if (kept) return JSON.parse(kept) as UpgradePrintPayload;
		const handed = localStorage.getItem(key);
		if (!handed) return null;
		sessionStorage.setItem(key, handed);
		localStorage.removeItem(key);
		return JSON.parse(handed) as UpgradePrintPayload;
	} catch {
		return null;
	}
}
