import { expect } from "bun:test";
import type { z } from "astro/zod";
import { getEnv } from "../lib/env/env";
import { getRoute, type APIArgs, type APIEndpointNames, type APIResponse } from "../lib/api/routes";
import { assertOwnProp } from "../lib/utilities/assert";
import { objToFormData } from "../lib/utilities/forms";
import { convertToUrlFromArgs } from "../lib/utilities/url";
import type { TestEnvTypes } from "../types/env";

/** `getEnv()` under `bun test`: `process.env` with tests/.env.test loaded (no runtime env outside workerd). */
export const testEnv = getEnv() as TestEnvTypes;
const { VITE_URL = "http://localhost:4321/" } = testEnv;
let session_id = "";
let collectingId = false;
async function setSessionId() {
	while (collectingId) {
		await new Promise((r) => setTimeout(r, 500));
	}
	if (session_id !== "") return;
	collectingId = true;
	try {
		const { TEST_EMAIL, TEST_PASSWORD } = testEnv;
		if (TEST_EMAIL == null || TEST_PASSWORD == null) throw new Error("TEST_MAIL and TEST_PASSWORD must be set in the environment");
		const response = await useTestAPI(
			"Authentication.userLogin",
			{
				RequestObject: { email: TEST_EMAIL, password: TEST_PASSWORD },
			},
			false,
		);

		const body = await getJson<APIResponse["Authentication.userLogin"]>(response);
		expect(body?.data?.isValid).toBe(true);
		// The token only travels in the HttpOnly cookie, never in the body.
		session_id = sessionCookieOf(response) ?? "";
		expect(session_id).not.toBe("");
	} finally {
		// Always release the lock: previously a failed login left `collectingId`
		// stuck at `true` and every later test spun here until its timeout.
		collectingId = false;
	}
}
/** The `session_id` value a response sets (sign-in, signup), or undefined. */
export function sessionCookieOf(response: Response): string | undefined {
	const cookie = response.headers.getSetCookie().find((c) => c.startsWith("session_id="));
	const value = cookie?.split(";")[0].slice("session_id=".length);
	return value || undefined;
}

/**
 * The harness admin's cookie, only on signed-in calls: `useTestAPI(…, false)` is an anonymous visitor (the public form,
 * a signup). Sending the cookie there anyway made a signup end the harness's own session (a sign-in ends the session the
 * browser had).
 */
const sessionHeader = (signedIn: boolean): Record<string, string> => (signedIn && session_id ? { Cookie: `session_id=${session_id}` } : {});

// testing purposes version — Phase 4 envelope: server returns `{ data }` | `{ message }` | `{ error }`
export const useTestAPI = async <T extends APIEndpointNames>(endpoint: T, req?: APIArgs[T], getSessionId = true) => {
	try {
		if (getSessionId) {
			await setSessionId();
		}
		// The server registry, not the browser contract: requests are validated against the route's Zod schema.
		const Route = getRoute(endpoint);
		let fetcher: any = undefined;
		if (req === undefined) {
			const url = VITE_URL + "/api" + Route.path;
			return (fetcher = fetch(url, { method: Route.method, headers: { ...sessionHeader(getSessionId), Origin: VITE_URL } }));
		} else {
			assertOwnProp(req, "RequestObject");
			assertOwnProp(req, "UrlArgs");
			if (Route.schema) {
				const result = Route.schema.safeParse(req.RequestObject);
				if (!result.success) {
					throw new Error((result.error.issues as any[]).map((i: any) => i.message).join("; ") || "Μη έγκυρο αίτημα");
				}
				if (Route.multipart) {
					req.RequestObject = objToFormData(req.RequestObject as any);
				}
			}
			const { RequestObject, UrlArgs } = req;
			const IsBlob = RequestObject instanceof Blob;
			const body = (IsBlob || Route.multipart ? RequestObject : (RequestObject && JSON.stringify(RequestObject)) || null) as any;
			const headers = {
				...sessionHeader(getSessionId),
				// Astro ≥6 enforces CSRF origin checks on form posts — the test client
				// must send an Origin header like a real browser would.
				Origin: VITE_URL,
			};
			fetcher = fetch(VITE_URL + "/api" + convertToUrlFromArgs(Route.path, UrlArgs), {
				method: Route.method,
				headers: Route.multipart ? headers : { ...headers, "Content-Type": (IsBlob && RequestObject.type) || "application/json" },
				body,
			});
			return fetcher as Promise<Response>;
		}
	} catch (err) {
		console.error(err);
		throw err;
	}
};

/** Phase 4 envelope: `{ data }` | `{ message }` | `{ error }`. */
export function expectBody(body: any, expected?: string | z.ZodType, isError = false) {
	if (isError) {
		expect(typeof body.error).toBe("string");
		if (typeof expected === "string") expect(body.error).toBe(expected);
		return;
	}
	if (typeof expected === "string") {
		expect(body.message).toBe(expected);
		return;
	}
	expect(body.data).toBeDefined();
	if (expected) {
		const result = expected.safeParse(body.data);
		if (!result.success) throw new Error(`Response shape mismatch: ${JSON.stringify(result.error.issues)}`);
	}
}

export async function getJson<T>(res: Response): Promise<any> {
	// Include the response body in the failure message — a bare "Expected 200,
	// Received 400" hides the server's actual validation error.
	expect(res.status, `API returned ${res.status}: ${await res.clone().text()}`).toBe(200);
	const json = await res.json();
	expect(json).toBeDefined();
	return json;
}

/**
 * Reads a bucket object through the dev server's file proxy
 * (`src/pages/[...slug].ts` → Bucket → the locally emulated R2 binding).
 * Returns the bytes, or null when the object does not exist (404).
 */
/**
 * A public bucket file through the site's catch-all (null on 404). `asAdmin` sends the harness admin's cookie: a hidden
 * or former teacher's CV/picture is served only to a signed-in admin.
 */
export async function fetchBucketFile(filename: string, { asAdmin = false }: { asAdmin?: boolean } = {}): Promise<ArrayBuffer | null> {
	const base = VITE_URL.endsWith("/") ? VITE_URL : `${VITE_URL}/`;
	const url =
		base +
		filename
			.split("/")
			.map((segment) => encodeURIComponent(segment))
			.join("/");
	if (asAdmin) await setSessionId();
	const res = await fetch(url, asAdmin ? { headers: { Cookie: `session_id=${session_id}` } } : undefined);
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`Bucket proxy GET failed (${res.status}) for ${filename}`);
	return res.arrayBuffer();
}

const instrumentsByType = new Map<string, number>();
/**
 * An instrument the public form accepts for that department (`Pupils.post` checks it): 0 for Βυζαντινή, otherwise the
 * first instrument of type `par` / `eur` in the dev database.
 */
export async function departmentInstrument(classId: 0 | 1 | 2): Promise<number> {
	if (classId === 0) return 0;
	const type = classId === 1 ? "par" : "eur";
	if (!instrumentsByType.has(type)) {
		const instruments: { id: number; type: string }[] = (
			await getJson<APIResponse["Instruments.get"]>(await useTestAPI("Instruments.get", undefined, false))
		).data;
		const found = instruments.find((instrument) => instrument.type === type);
		if (!found) throw new Error(`No instrument of type ${type} in the dev database`);
		instrumentsByType.set(type, found.id);
	}
	return instrumentsByType.get(type)!;
}
