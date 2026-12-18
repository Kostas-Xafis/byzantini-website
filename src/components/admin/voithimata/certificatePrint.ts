import type { PlacementCertificate, StudyCertificate } from "@lib/documents/certificates";
import type { DegreeCertificate } from "@lib/documents/degrees";
import type { DocumentEmailTarget } from "@lib/documents/email";
import type { Signer } from "../documents/paperKit.solid";
import { toast } from "../toast";

/**
 * Hand-over of the certificates to their print page (`/admin/voithimata/print?doc=<id>`, a new tab). Nothing of a
 * certificate is stored on the server, and the secretariat's corrections must reach the print exactly as previewed, so
 * the page that prints gets the finished certificates through the browser: written to `localStorage` under the id just
 * before the tab opens, moved by the print page into its own `sessionStorage` (a reload keeps it, closing the tab drops
 * it) and deleted from `localStorage` at once. A leftover older than ten minutes is removed on the next print.
 */

export type PrintPage = (
	| { kind: "study"; classId: number; certificate: StudyCertificate }
	| { kind: "placement"; classId: number; certificate: PlacementCertificate }
	| { kind: "degree"; classId: number; certificate: DegreeCertificate }
) & {
	/** «Βεβαίωση σπουδών, Παπαδόπουλος Γεώργιος»: the certificate's own PDF name. */
	title: string;
	/** The pupil it is about, for «Αποστολή με email». */
	email: DocumentEmailTarget;
};

export type PrintPayload = { title: string; created_at: number; director: Signer | null; stamp: string; pages: PrintPage[] };

const PREFIX = "voithimata-print:";
const MAX_AGE = 10 * 60 * 1000;

/** Opens the print page for `pages` in a new tab. */
export function openCertificatesPrint(payload: Omit<PrintPayload, "created_at">) {
	const id = crypto.randomUUID().slice(0, 12);
	const key = PREFIX + id;
	try {
		for (let i = localStorage.length - 1; i >= 0; i--) {
			const stale = localStorage.key(i);
			if (!stale?.startsWith(PREFIX)) continue;
			// A corrupt leftover is removed too, and never stops this print being stored.
			let created = 0;
			try {
				created = (JSON.parse(localStorage.getItem(stale) ?? "{}") as Partial<PrintPayload>).created_at ?? 0;
			} catch {
				created = 0;
			}
			if (Date.now() - created > MAX_AGE) localStorage.removeItem(stale);
		}
		localStorage.setItem(key, JSON.stringify({ ...payload, created_at: Date.now() } satisfies PrintPayload));
	} catch {
		// Storage blocked (private window, full): the print page says so.
	}
	const opened = window.open(`/admin/voithimata/print?doc=${id}`, "_blank");
	if (!opened) {
		// Blocked: the names must not wait in the browser for the next print.
		try {
			localStorage.removeItem(key);
		} catch {
			// nothing stored
		}
		toast.warning("Ο φυλλομετρητής δεν άνοιξε τη σελίδα εκτύπωσης: επιτρέψτε τα αναδυόμενα παράθυρα για αυτή τη σελίδα και ξαναπατήστε «Εκτύπωση».");
	}
}

/** The print page's certificates (null: opened by hand, from another browser, or after the hand-over expired). */
export function takeCertificatesPrint(id: string): PrintPayload | null {
	const key = PREFIX + id;
	try {
		const kept = sessionStorage.getItem(key);
		if (kept) return JSON.parse(kept) as PrintPayload;
		const handed = localStorage.getItem(key);
		if (!handed) return null;
		sessionStorage.setItem(key, handed);
		localStorage.removeItem(key);
		return JSON.parse(handed) as PrintPayload;
	} catch {
		return null;
	}
}

/** `yyyy-mm-dd` ↔ local-midnight timestamp, for the shared ηη/μμ/εεεε date field. */
export const isoToTime = (iso: string) => {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : 0;
};
export const dateToIso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
