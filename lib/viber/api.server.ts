import { APIError } from "@lib/api/routes/APIError";

/**
 * Viber's Channels Post API (https://developers.viber.com/docs/tools/channels-post-api/), server-only. Every call is a JSON
 * POST with the channel's token in the body; `status` 0 is success. A channel's super admin finds the token in the
 * channel's info, «Developer Tools» (Viber 17.7 or later). Viber has no API for group chats or Communities.
 */

const BASE = "https://chatapi.viber.com/pa";
const TIMEOUT_MS = 20_000;

export type ViberMember = { id: string; name?: string; role?: string };
export type ViberAccount = {
	id: string;
	name?: string;
	uri?: string;
	icon?: string;
	webhook?: string;
	subscribers_count?: number;
	members?: ViberMember[];
};

/** Viber's error codes, in words for the secretariat. */
const ERRORS: Record<number, string> = {
	1: "Το Viber δεν μπόρεσε να ανοίξει μια εικόνα ή ένα αρχείο του μηνύματος.",
	2: "Ο κωδικός του καναλιού δεν ισχύει. Ζητήστε νέο από τον super admin και συνδέστε το κανάλι ξανά.",
	3: "Το Viber δεν δέχτηκε το μήνυμα.",
	4: "Το Viber δεν δέχτηκε το μήνυμα: λείπει κάτι.",
	7: "Το κανάλι έχει αποκλειστεί από το Viber.",
	8: "Το κανάλι δεν βρέθηκε στο Viber.",
	9: "Το κανάλι έχει ανασταλεί από το Viber.",
	10: "Η σύνδεση του καναλιού δεν ολοκληρώθηκε. Συνδέστε το κανάλι ξανά.",
	12: "Πάρα πολλές δημοσιεύσεις στο Viber. Δοκιμάστε ξανά σε λίγα λεπτά.",
};

export class ViberError extends Error {
	constructor(
		readonly status: number,
		readonly detail: string,
	) {
		super(ERRORS[status] ?? `Το Viber απάντησε με σφάλμα (${status}).`);
	}
}

export async function viberCall<T = Record<string, unknown>>(path: "get_account_info" | "set_webhook" | "post", body: object): Promise<T> {
	let response: Response;
	try {
		response = await fetch(`${BASE}/${path}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
	} catch (error) {
		console.error(`[viber] ${path}`, error);
		throw new ViberError(-1, "no answer");
	}
	const answer = (await response.json().catch(() => ({}))) as { status?: number; status_message?: string };
	if (!response.ok || answer.status !== 0) throw new ViberError(answer.status ?? response.status, answer.status_message ?? "");
	return answer as T;
}

/** The channel a token opens, or a 400 for the panel. */
export async function accountOf(token: string): Promise<ViberAccount> {
	try {
		return await viberCall<ViberAccount>("get_account_info", { auth_token: token });
	} catch (error) {
		if (error instanceof ViberError && error.status === 2) throw APIError.badRequest("Ο κωδικός δεν είναι σωστός. Αντιγράψτε τον ξανά από το Viber.");
		throw error instanceof ViberError ? APIError.conflict(error.message) : error;
	}
}

/** Who posts: Viber wants a super admin's id, and shows the channel's name. */
export const posterOf = (account: ViberAccount): string | undefined => account.members?.find((member) => member.role === "superadmin")?.id;
