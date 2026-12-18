# Copilot Instructions for Byzantini-Website

> **Source of truth:** `AGENTS.md` at the repo root is the canonical AI
> guidance file (read by Codex, Cursor, Claude Code, Zed, Windsurf, ...).
> This file is the GitHub Copilot mirror — keep it in sync with `AGENTS.md`.

## Runtime + app shape
- Use Bun everywhere (`bun run ...`, `bun test ...`), not npm/yarn.
- Main web app: Astro 7 + Solid + Tailwind 4 on Cloudflare Workers
  (`astro.config.mjs`, `wrangler.jsonc`); dev port is 4321.
- API entrypoint is the catch-all route `src/pages/api/[...slug].ts`
  (maps slug + HTTP method to route metadata).

## API architecture (project-critical)
- Routes are `APIServer` instances in `lib/api/routes/<group>.ts` exporting a
  `xxxRoutes` object (`new APIServer({method, path, schema?, responseSchema?,
  multipart?, rawBlob?}, [authenticateMiddleware], handler)`); validation is
  Zod (`astro/zod`, `lib/api/schemas.ts`).
- `lib/api/routes/index.ts` imports all groups (server-only registry; base
  class `APIRoute`). The browser uses the **generated** contract
  `lib/api/contract.ts` (`bun run api:contract` after adding/removing/re-pathing
  a route) + type-only `lib/api/types.ts`, via `lib/routes/index.client.ts`.
  Browser code must never import `@lib/api/routes`; `bun run check:bundle`
  guards `dist/client`.
- Entry: `src/pages/api/[...slug].ts` → `APIServer.handle(request, "/api")`;
  always JSON: `{ data } | { message } | { error, details? }`, 404 unknown
  path, 405 wrong method, 400 invalid body.
- Frontmatter: `useAPI(endpoint, req, Astro)` from `lib/hooks/useAPI.server.ts`
  (in-process dispatch); browser: `apiCall` / `useAPIClient` /
  `createAPIResource` (throw `APIRequestError` with `status`/`details`);
  keys look like `Authentication.userLogin`.

## Middleware, validation, and responses
- Use `handlerResult(...)` for handler returns/errors (`lib/api/routes/APIServer.ts`);
  it runs the 1-arg form inside the D1 transaction shim, maps a string result to
  `{ message }` and anything else to `{ data }`. Throw `APIError`
  (`lib/api/routes/APIError.ts`, Greek public message) for expected failures;
  any other error becomes a generic 500 (logged, never leaked).
- `:number` path params arrive as numbers; schemaless routes get `body: unknown`;
  id lists use `z_IdArray` (never empty). Middleware runs before body validation.
- Middleware is attached per route via the `APIServer` middleware array
  (`authenticateMiddleware` from `lib/api/routes/middleware/authenticate.ts`).
  Handlers get the signed-in admin with `currentSession(cookies)` — sessions
  live in `sys_user_sessions` (one row per device, SHA-256 of the cookie), not
  on `sys_users`.
- Admin sign-in (AGENTS.md "Admin authentication"): PBKDF2 passwords
  (`lib/auth/passwords.ts`), providers Google/Apple/Microsoft via `arctic`
  (`lib/auth/providers.ts`, enabled by their env vars), matched on
  `sys_user_identities (provider, subject)` — never by email. OAuth state is
  the HMAC-signed `oauth_flow` cookie; callbacks land on
  `src/pages/oauth2callback/[...provider].astro`. `src/middleware.ts` replaces
  Astro's `checkOrigin` (exempts Apple's cross-site form POST).
- Validation is Zod, declared on the route instance (`schema` for requests,
  `responseSchema` for the `{ data }` payload).

## Pupil register (Μαθητολόγιο)
- Person data lives in `pupils` (identity, keyed by ΑΜ) + `pupil_enrollments`
  (one row per pupil / year / music type / instrument); the legacy
  `registrations` table was dropped.
- `pupils.am` is an INTEGER and NULL for review cases (`orphan_code` `000-Ο1`…,
  `split_from_am` `111-Σ1`…); `registration_url` on the pupil is permanent.
- The public form identifies a returning pupil with `Pupils.identify`: ΑΜ (or
  first name + surname) plus the ΑΜΚΑ, or a phone on file when the pupil has no
  ΑΜΚΑ (`lib/pupils/identify.ts`); it returns only pre-fill fields and a one-hour
  identity token that `Pupils.post` takes (`identity`). Public text says
  «Αριθμός Μητρώου Μαθητού», never a bare «Αριθμός Μητρώου». The public form has
  no ΑΜ field for new students: every new pupil (form or `Pupils.create`,
  «Νέος μαθητής») gets the lowest free ΑΜ at once (`insertWithNextAm`, `NEXT_AM_SQL`;
  9000+ are test fixtures); a registration the secretariat deletes before it is
  completed gives its ΑΜ back (`releaseAmOfUnfinished`), and the next new pupil
  fills the gap. The ΑΜ is in the success popup and the confirmation email. `scripts/registryReconcile.ts` matches the database to the
  principal's «Γενικό Μητρώο».
- «Διέκοψε» / «Μετεγγραφή» are pupil fields (migration 0014: `stopped_year`, `transfer_year`, `transfer_from`) with
  badges and filters in the Μαθητολόγιο (`?status=stopped|transfer`); a stopped pupil who enrolls in a later year
  loses the mark. `scripts/registryStatus.ts` fills them from the owner's Excel register.
- Routes are `Pupils.*`; enrollment listings return the JOINED row
  (`z_JoinedEnrollments`) which keeps the old `registrations` wire shape (with
  `am` as a string) for the admin table and the PDF/Excel exports.
- Newsletter routes are `EmailSubscriptions.*` but deliberately keep their
  public paths (`/registrations/email-*`) — they are inside sent emails.
  A public sign-up is double opt-in (migration 0017): stored `confirmed = 0`
  until the emailed link (`/subscriptions/confirm/`) is used; anything that
  sends to the list reads `confirmed = 1` only.

## Database + transactions
- Access DB through `executeQuery(...)` / `executeTransaction(...)` /
  `executeBatch(...)` (`lib/utils.server.ts`) and `getDb`/`dbExec`
  (`lib/db.ts`); the D1 binding comes from `cloudflare:workers` env.
- SQL supports `???` placeholder expansion (`questionMarks` in `lib/db.ts`).
- **D1 has no interactive transactions** — `executeTransaction` runs
  statements immediately (no rollback); writes that belong together go into one
  `executeBatch` (a `db.batch`, all or nothing), with stock/limit changes as one
  guarded statement (check `changes`). Files: stored before the row points at
  them, deleted only after the row is gone (`Bucket.deleteUnreferenced`).
- Schema changes go through `migrations/` (`wrangler d1 migrations apply
  DB --local`), never ad-hoc DDL.
- Query logging is built-in (`query_logs` writes from `lib/db.ts`); avoid
  bypassing wrappers.

## Public sub-pages and SEO

- Page URLs end with `/` (canonical + 301 in `src/middleware.ts`); sitemaps are only the routes `src/pages/sitemap-*.xml.ts`.
- `/mathimata/` and `/odigoi/` are preview-only drafts: `draftPagesEnabled()` (`lib/content/drafts.server.ts`, var `DRAFT_PAGES=1` on preview) gates the pages and every link to them. Preview also sets `EMAIL_DRY_RUN=1` (emails only rendered and logged) and has its own rate-limit namespace (`scripts/cf.ts` `previewDeployConfig`).
- Sub-pages (`src/components/subpages/`): `/kathigites/<slug>/`, `/spoudastiria/<slug>/`, `/mathimata/<course>/`, `/odigoi/<slug>/`; slugs from `lib/utilities/slug.ts`.
- Teacher bios (`teachers.bio`): 150–200 words, professional facts only, never the whole CV — new teacher: `docs/TEACHER_BIOS.md`. Course/guide copy: `lib/content/*`, claims to verify in `docs/SEO_CONTENT_REVIEW.md`.

## Env, storage, and external services
- Server-side env comes from `cloudflare:workers` (`lib/env/runtime.ts`
  bridge); read vars/secrets with `getEnv()` (`lib/env/env.ts`: one memoised
  merge of `import.meta.env` + runtime env, runtime wins, no coercion).
  **Site dev values live in `.env`** (gitignored, auto-loaded by Bun/Vite:
  SECRET, GOOGLE_*, tokens); production runtime
  secrets are Cloudflare secrets. The site has **no `.dev.vars`**; the
  pure-wrangler services keep theirs (wrangler dev reads secrets only from
  `.dev.vars`). Non-prefixed `.env.production` keys are never inlined.
- Client `VITE_`/`PUBLIC_` vars come from Vite-native `.env` files
  (gitignored).
- Access is role-based (`sys_users.role`: `sysadmin` · `owner` · `secretary`,
  `lib/auth/roles.ts`). Restricted routes use `requirePermission("<permission>")`
  after `authenticateMiddleware`; the UI hides features via
  `Authentication.me().permissions`. Never gate features by email.
- Every successful data change by a signed-in admin is logged to
  `sys_activity` («Ιστορικό ενεργειών») — only endpoints listed in
  `lib/activity/labels.ts`; add new mutating routes there with a Greek label.
- Unexpected server errors are recorded in `sys_errors` («Σφάλματα»,
  `/admin/errors`, sysadmin) via `APIServer.onServerError`; the emails worker's
  cron emails the sysadmins a digest (`services/emailWorker/src/errorDigest.ts`).
  `GET /api/health` is the uptime-monitor target.
- «Επαφές Google» (`/admin/contacts`, `lib/contacts/`, `GoogleContacts.*`)
  syncs the school Google account's contacts from the pupil register and the
  teachers via the People API (one contact per phone number; preview, then apply
  after an R2 backup). Never reintroduce `.vcf` exports.
- A 401 in the dashboard sends the admin to `/login?…&expired=1` and back
  (`lib/auth/sessionExpiry.client.ts`); password reset is
  `/login/forgot` → `/login/reset/<token>` (`Authentication.*PasswordReset`).
- Admin invites store only the link's SHA-256 (`sys_user_register_links.id`)
  and answer the link to the inviting admin only outside production;
  pending ones are listed, resent and revoked under the admins table
  (`SysUsers.getInvites` / `resendInvite` / `revokeInvite`).
- Admin colours are tokens in `src/styles/global.css` (`bg-surface`,
  `text-ink`, `border-line`, `bg-brand`, `text-accent-ink`, `shadow-shade`,
  `text-danger`, …, dark values on `.dark`) — use them instead of
  `bg-white dark:bg-dark` pairs or new hex values. All of `src/components/admin`
  is on them and the `html.dark .bg-white` patch is gone, so a new `bg-white`
  stays white in dark mode (brand logos included). Status colours,
  `AdminNav` and the shared `input/*` controls keep their own `dark:` pairs.
- Tailwind classes are canonical (what IntelliSense suggests: `h-dvh`, `z-1000`,
  `bg-linear-to-r`, `important!` at the end), not arbitrary values; its
  `cssConflict` warnings on `dark:`/`group-*` pairs are false positives.
- Date fields (`DateInput.solid.tsx`) are ηη/μμ/εεεε text + the browser's own
  picker behind a calendar button; read with `ExtendedFormData.date()`. No
  datepicker library, no visible `<input type="date">` (locale order). On its
  own it is the dashboard's flat token field (wrap it in its `<label>`);
  `Input` uses `variant="form"` (the shared `input/*` look).
- Icons: the project's own inline-SVG set in `lib/icons.ts` (typed `IconName`),
  rendered with `<Icon name="…" />` (`src/components/other/Icon.solid.tsx` /
  `Icon.astro`) or `createIcon()` for hand-built DOM. No Font Awesome / icon
  fonts; new glyphs are drawn on the same 24×24 grid.
- Storage abstraction is `Bucket` (`lib/bucket/index.ts`): always the
  Cloudflare R2 binding `S3_BUCKET` — real R2 in production, miniflare-emulated
  locally (`.wrangler/state/v3/r2`, wiped+seeded from prod by
  `bun run replicate:bucket`; restart the dev server afterwards). No
  `bucket:serve` / HTTP store anymore. The public catch-all serves only the
  prefixes in `lib/bucket/publicFiles.ts`; inline-script JSON uses
  `jsonForScript` (`lib/utilities/safeJson.ts`). Security headers + the
  dashboard's strict CSP live in `lib/utilities/securityHeaders.ts` (mirrored
  in `public/_headers`); new third-party origins in the admin go into
  `STRICT_CSP`.
- **Worker↔worker calls use service bindings, never HTTP URLs.** The site's
  `wrangler.jsonc` declares `EMAIL_SERVICE` (`byzantini-website-emails`) and
  `PDF_SERVICE` (`byzantini-website-pdf-gen`) at top level and under each
  named environment; handlers reach them as `Fetcher`s via the handler `env`
  (see `lib/api/routes/emailService.ts` and `lib/api/routes/pdf.ts`). Local
  `astro dev` resolves them to the workers' own `wrangler dev` sessions
  (cross-command service bindings).
- PDF generation is delegated to the Cloudflare Worker
  `byzantini-website-pdf-gen` (`services/pdfWorker`, templates+font bundled);
  `lib/pdf.client.ts` posts to the site's `Pdf.generate` route
  (`POST /api/pdf`, session-cookie auth), which proxies through the
  `PDF_SERVICE` binding with `Authorization: Bearer <PDF_SERVICE_AUTH_TOKEN>`
  (must match the worker's `SERVICE_AUTH_TOKEN` secret). The browser never
  calls the worker URL; no `VITE_PDF_SERVICE_URL`.
- The school's documents («Έγγραφα Σχολής») have «Λήψη PDF» and, for one student's document, «Αποστολή με email»
  (`src/components/admin/documents/DocumentActions.solid.tsx`): the previewed pages go as self-contained HTML to
  `Documents.pdf` / `Documents.email` (`lib/api/routes/documents.ts`) and the PDF worker prints them with headless Chrome
  (its `BROWSER` binding). Email templates per kind: `lib/documents/email.ts`.
- Transactional emails go to the Cloudflare Worker `byzantini-website-emails`
  (`services/emailWorker` — the whole `email/` stack moved there; MailerSend
  REST API; secrets `MAILERSEND_API_KEY` + `SERVICE_AUTH_TOKEN`); the site
  calls it through the `EMAIL_SERVICE` binding with
  `AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN` in the body **in every environment** —
  the dry-run decision lives in the worker (`decideDryRun`, `src/dryRun.ts`):
  it sends only with the production switch, the Cloudflare secret
  `DRY_RUN=false` (in no file); anything else (a local `wrangler dev`, the
  preview site's `dryRun: true` from `EMAIL_DRY_RUN=1`) renders + logs the
  email and never sends. The worker has no public address
  (`workers_dev: false`) and reads its
  per-send templates from its own `BUCKET` R2 binding (`html_templates/<name>`,
  no `SITE_URL` HTTP fetch); `templates:build --prod/--dev` writes them with
  `wrangler r2 object put` (`--remote` / the worker's local state). The campaign CLI (`bun run campaign`) reads
  recipients from Cloudflare D1 via spawned `wrangler d1 execute --remote`
  (`src/db.ts` — uses the existing `wrangler login`, no API token/server).
- Aux workers live in this repo under `services/` (own `package.json`/`bun.lock`,
  not workspaces; `bun run services:install|typecheck|test`). The emailWorker's
  campaign opt-outs are a gitignored `campaign-blocklist.json` — never commit
  real contact data.
- Aux workers: run wrangler from inside the `services/*` folder with
  `--config wrangler.jsonc` and WITHOUT `--bun` (the Bun runtime wedges
  wrangler dev; `--config` avoids the repo's `.wrangler/deploy` conflict).
- Shared-secret rotation: `bun run worker-secrets` (root
  `scripts/workerSecrets.ts`) sets/rotates the two matching site↔worker token
  pairs on the deployed workers (`wrangler login` required; values never
  printed) and mirrors them into the local env files (site `.env`/
  `.env.production`, the services' `.dev.vars`, the pdfWorker's
  `.env.production`); it never writes the emails worker's `DRY_RUN` switch.

## Workflows and conventions
- Core commands: `bun run dev`, `bun run build`,
  `bun run types`, `bun run test`, `bun run db:query -- "..."`,
  `bun run db:reset` (rebuilds from the snapshot and applies pending
  migrations), `bun run typecheck`, `bun run check`.
- Before every commit, run a prettier format pass on the changed files only
  (`bunx prettier --write <files>`); never format the whole repo.
- `bun run typecheck` runs the TypeScript 7 native compiler (`typescript7`
  alias, called by path); `typescript` stays 6.0.3 for `astro check` and
  editors (TS 7 has no classic JS API). Keep tsconfigs TS 7-valid.
- Database maintenance helpers: `bun run dev:clean` removes the rows the API
  and e2e suites write to the local dev DB.
- Fees (docs/FEES.md): «Υπό Κατάταξη» is the enrollment `evaluation` status, not
  a class year; prices come from versioned catalogs = settings + price rules
  (`fee_catalogs` + `fee_catalog_rules`, `FeeCatalog.*`),
  computed by the pure `lib/fees` and recalculated per pupil-year after every
  enrollment write. `bun run fees:backfill` (dry run by default, `--apply`)
  fills the 2026-2027 fees.
- History before 2023-24 (pupils + enrollments 2015-2023) comes from the
  school's Excel register via `bun run registry:backfill` (dry run by default,
  `--apply`; enrollments `source = 'registry'`). Teachers who left are
  «Πρώην διδάσκων» (`teachers.former`, migration 0012): hidden, no classes.
- Pupils that still need attention are reviewed in the admin Μαθητολόγιο page
  (the «Μόνο προς έλεγχο» filter + «Σημείωση ελέγχου», deep link
  `/admin/pupils?review=1`). The «Αρχική» dashboard's attention tiles come from
  `Pupils.dashboardSummary` (review count, unpaid fees of the current year, new
  online enrollments since the admin's previous visit).
- Tests use API helpers in `tests/testHelpers.ts` (`useTestAPI(...)`); env comes
  from `tests/.env.test`, 10s per-test timeout; they need the dev server (and,
  for the sysusers suite, which sends the invite email, the emails worker
  running locally on 8788; for the pdf suite, the PDF worker on 8787 started
  before the dev server).
- End-to-end smoke tests: `bun run e2e` (Playwright on Bun, `e2e/`, not part of
  `bun run test`; Chromium at 1280 and 375 px). Needs the dev server
  (`E2E_BASE_URL`, default `http://e2e.localhost:4321`, its own cookie host), the emails worker and
  tests/.env.test; browsers via `bunx playwright install chromium`. Browser
  sign-ins use throwaway `e2e.*@example.com` admins that the fixtures delete;
  see `e2e/README.md`.
- PDF output is checked against golden SHA-256 hashes
  (`services/pdfWorker/tests/fixtures/golden.json`, dummy fixtures only) by the
  worker suite and `tests/api/pdf.test.ts`. Regenerate only after an intended
  layout/template/font/pdf-lib change (`bun run test:update-golden` in
  `services/pdfWorker`), after inspecting `tests/__output__/`.
- Preserve existing Greek user-facing messages and labels when editing related
  flows.
- The admin «Οδηγίες» (`/admin/odigies`, content in `lib/content/adminGuides.ts`)
  are step-by-step user guides: when a feature's screens change, update its
  guide in the same change (labels in «…» exactly as on screen).
- No em dashes (—) in text people read (pages, admin UI, messages, emails, SMS,
  `public/llms*.txt`): use a comma, colon, parentheses or a full stop, and `-` for
  an empty value. Code comments and docs are not covered.
- Keep TS path aliases from `tsconfig.json` (`@routes/*`, `@utilities/*`,
  `@hooks/*`, `@env/*`, etc.).
- Extend existing route groups/utilities instead of introducing a new
  transport or API plumbing layer.

> The Pages → Workers and Turso → D1 migration is complete (history in git only).
> Platform gotchas that still apply (error 1042, D1 batch-only atomicity, adapter
> v14 env, build wiping `dist/server/`) are in `AGENTS.md`; open improvements are
> tracked in `docs/IMPROVEMENTS.md`.
