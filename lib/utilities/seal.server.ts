/**
 * Secrets kept in the database (a Google refresh token, a Viber channel's token), sealed with AES-GCM under a key derived
 * from SECRET. Each use has its own `purpose`, so one sealed value never opens as another. Rotating SECRET means
 * connecting again.
 */

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export type SealPurpose = { salt: string; info: string };

async function key(secret: string, purpose: SealPurpose) {
	const base = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, ["deriveKey"]);
	return crypto.subtle.deriveKey(
		{ name: "HKDF", hash: "SHA-256", salt: encoder.encode(purpose.salt), info: encoder.encode(purpose.info) },
		base,
		{ name: "AES-GCM", length: 256 },
		false,
		["encrypt", "decrypt"],
	);
}

/** "v1.<iv>.<ciphertext>". */
export async function seal(value: string, secret: string, purpose: SealPurpose): Promise<string> {
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(secret, purpose), encoder.encode(value)));
	return `v1.${b64url(iv)}.${b64url(ciphertext)}`;
}

/** The value, or null when it was sealed with another SECRET or purpose, or is malformed. */
export async function unseal(sealed: string, secret: string, purpose: SealPurpose): Promise<string | null> {
	const [version, iv, ciphertext] = sealed.split(".");
	if (version !== "v1" || !iv || !ciphertext) return null;
	try {
		const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv) }, await key(secret, purpose), fromB64url(ciphertext));
		return new TextDecoder().decode(plain);
	} catch {
		return null;
	}
}
