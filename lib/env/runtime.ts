/**
 * Access to the Workers runtime env (bindings, vars, secrets) via the
 * `cloudflare:workers` module.
 *
 * `@astrojs/cloudflare` v14: `Astro.locals.runtime` no longer carries `env`
 * (Runtime is just `{ cfContext }`), so this is the supported way to read the
 * runtime environment (see `~/Projects/Isokratis` for the same pattern).
 *
 * Guarded & lazy: under `bun test` (no workerd) the module does not resolve
 * and we fall back to `undefined` — tests rely on `import.meta.env` only.
 */

type WaitUntil = (promise: Promise<unknown>) => void;

let runtimeEnv: Record<string, any> | undefined;
let runtimeWaitUntil: WaitUntil | undefined;

try {
	const workers = await import(/* @vite-ignore */ "cloudflare:workers" as string);
	runtimeEnv = workers.env;
	runtimeWaitUntil = typeof workers.waitUntil === "function" ? workers.waitUntil : undefined;
} catch {
	runtimeEnv = undefined;
	runtimeWaitUntil = undefined;
}

/**
 * Keeps work going after the response is returned (an email send): on the edge an
 * un-awaited promise may be cancelled once the response is out, so it is handed to the
 * request's `waitUntil` (the `cloudflare:workers` export). Outside workerd (`bun test`)
 * the promise simply runs on. A rejection is logged under `label`, never thrown.
 */
export function runInBackground(promise: Promise<unknown>, label = "background task"): void {
	const guarded = promise.catch((error) => console.error(`[${label}]`, error));
	try {
		runtimeWaitUntil?.(guarded);
	} catch (error) {
		// Outside a request context: the promise still runs, only without waitUntil.
		console.error(`[${label}] waitUntil unavailable`, error);
	}
}

export { runtimeEnv };
