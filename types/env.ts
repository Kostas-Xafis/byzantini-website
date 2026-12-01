/**
 * The merged server env returned by `getEnv()` (lib/env/env.ts): the Vite/Astro built-ins plus the site's vars and
 * secrets, as their source provides them (no coercion). Bindings are not typed here: read them from `runtimeEnv` or the
 * handler `env`.
 */
export type EnvTypes = {
	MODE: string;
	DEV: boolean;
	PROD: boolean;
	SSR: boolean;
	BASE_URL: string;
	SITE?: string;

	SECRET?: string;
	GOOGLE_MAPS_KEY?: string;
	GOOGLE_CLIENT_ID?: string;
	GOOGLE_CLIENT_SECRET?: string;
	/** Sign in with Apple (lib/auth/providers.ts): the Services ID, team, key id and the `.p8` key (PEM). */
	APPLE_CLIENT_ID?: string;
	APPLE_TEAM_ID?: string;
	APPLE_KEY_ID?: string;
	APPLE_PRIVATE_KEY?: string;
	/** Microsoft (Entra ID) sign-in; the tenant defaults to `common` (work, school and personal accounts). */
	MICROSOFT_CLIENT_ID?: string;
	MICROSOFT_CLIENT_SECRET?: string;
	MICROSOFT_TENANT?: string;
	AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN?: string;
	PDF_SERVICE_AUTH_TOKEN?: string;
	/** "1" on the preview worker (set by `scripts/cf.ts deploy:preview`): serve the draft pages (lib/content/drafts.server.ts). Never set in production. */
	DRAFT_PAGES?: string;
	/** "1" on the preview worker (set by `scripts/cf.ts deploy:preview`): every email request asks the emails worker for a dry run (lib/api/routes/emailService.ts). Never set in production. */
	EMAIL_DRY_RUN?: string;
	/** Comma-separated inboxes for the «Δήλωση Ενδιαφέροντος» emails (lib/api/routes/interestDeclarations.ts); unset → both departments' addresses. */
	INTEREST_NOTIFY_EMAILS?: string;
};

/** `getEnv()` under `bun test` (tests/testHelpers.ts `testEnv`): `process.env` with tests/.env.test loaded, all strings. */
export type TestEnvTypes = EnvTypes & {
	VITE_URL?: string;
	TEST_EMAIL?: string;
	TEST_PASSWORD?: string;
};
