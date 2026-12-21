# AGENTS.md — AI Co-Development Guide

This is the canonical instruction file for AI coding agents (Codex, Cursor,
Claude Code, Zed, Windsurf, Gemini, GitHub Copilot, ...) working on
**Byzantini-Website**. Read it fully before making changes.

- `CLAUDE.md` is a symlink to this file (Claude Code compatibility).
- `.github/copilot-instructions.md` is a summarized mirror for GitHub Copilot;
  keep it in sync when this file changes meaningfully.

## What this project is

A full-stack music school platform (website + admin panel, Greek language UI)
for the Byzantine music school of Metamorfosi. Astro + Solid frontend on
Cloudflare Workers (static assets), with a typed internal API, Cloudflare D1
database, R2 storage, the Cloudflare Images binding (announcement thumbnails,
`lib/images.ts`) and two aux Cloudflare Workers reached through **service
bindings**: `byzantini-website-emails` (`services/emailWorker`) and
`byzantini-website-pdf-gen` (`services/pdfWorker`).

> The Pages → Workers and Turso → D1 migration is complete; its plans, runbooks
> and tooling live in git history only. The facts it established that still
> matter are under **Platform gotchas** below. Open improvements are tracked in
> `docs/IMPROVEMENTS.md`.

<!-- workbench rules v4: kept by `wb integrate`; run it again to update. Project notes go outside these markers. -->
## Open work lives on the workbench

Kostas tracks every project on one local board, the workbench (`wb open` → http://localhost:4321). This project is `byzantini-website` there. Open work goes on the board, never in a markdown list: tasks, bugs, ideas, and everything that waits on Kostas. Use the `wb` command, or the workbench MCP server's tools when you have them (named in brackets).

- **A prompt that names an item** (`wb-` and four letters or digits) means reading it first: `wb show <ref>` (get_item). Its body, notes and pictures are the brief. When Kostas answers a decision or reports a result, record it on the item word for word (`wb note`, add_note) before acting on it.
- **Your work, while you do it:** `wb start <ref> --branch <branch>` when you begin (start_item), or `wb add "…"` first when there's no item yet (add_item). `wb done <ref> "<branch or commit>: what changed"` when it lands (finish_item), `wb wait <ref> "why"` when you're blocked (wait_item); when it's on another item, say which (`--on wb-xxxx`, `on`), and your work goes back to to-do by itself the moment that item is answered or finished.
- **Decide open questions yourself and keep moving:** Kostas has no time to explain. Ask only about money, accounts, stores, anything that can't be undone, or what the product should be. First read the rulings (`wb rulings`, list_rulings): what Kostas already decided, one line each. Follow them. When you pick up an answered decision, rewrite its drafted ruling as one clear line (`wb rule <id> "…"`, update_ruling).
- **When you must ask,** it's its own item: one `decision` for related questions (`--pick many`), its brief opening with your recommendation (`--recommend`), which goes ahead by itself unless Kostas objects; a `check` (numbered steps, what right and wrong look like); a `setup` (each click, what to copy back). Changed something? A `notice` says what, never a wording or layout review. Reviews and notices go ahead by themselves after the usual wait. `--blocks <your item>` files the ask and waits on it in one step; `--goal` attaches it to the goal it serves. Kostas reads it on a phone without the repo: the content in the body, plain words, no "see docs/x.md", no internal codes. Read `wb guide` before your first.
- **Anything on screen gets a screenshot** on its item: `wb image add <ref> shot.png "what to look at"` (attach_image). Keep the file out of the repo.
- **Item refs** go in commit messages and PR titles (the ref in brackets at the end of the title), which links them to the item on the board. They never go into code or committed docs (this block names none), and an item is never `#12` (that's a pull request).
- **No `wb` and no MCP server** (a cloud session, CI)? End your report with a "For the workbench" list of what to add, start, finish or ask, and Kostas files it.
<!-- /workbench rules -->

## Stack (do not change without a good reason)

- Runtime & package manager: **Bun** — never use `npm`/`yarn`/`pnpm`.
- Frontend: Astro 7.2.9 + SolidJS + Tailwind 4; dev port is 4321.
- API: `src/pages/api/[...slug].ts` catch-all → `APIServer.handle` (Isokratis-style
  route instances, see the API architecture section below).
- Validation: Zod (`astro/zod`); schemas in `lib/api/schemas.ts`.
- Database: Cloudflare D1 (binding `DB`, `cloudflare:workers` env) — see
  `lib/db.ts`; schema in `migrations/` (`wrangler d1 migrations apply`).
- Storage: Cloudflare R2 (`S3_BUCKET` binding) in production; in dev the SAME
  binding is emulated locally by miniflare (persisted under
  `.wrangler/state/v3/r2`, wiped+seeded from prod by `bun run replicate:bucket`
  — see `lib/bucket/index.ts`). The retired dev HTTP store (`bucket:serve`,
  `scripts/bucketServer.ts`) is gone; the R2 binding works in dev like D1's
  does.
- Deploy: `@astrojs/cloudflare` adapter → `dist/server/entry.mjs` + `dist/client/`;
  config in `wrangler.jsonc`; manual deploys via `bun run cf deploy`
  (CI/Pages integration is retired).
- Env: server-side runtime values via `cloudflare:workers` env (bindings + CF
  secrets/vars in prod) merged with `import.meta.env`; **dev values live in
  Vite-native `.env`** (gitignored — Bun/Vite auto-load it, `getEnv()` merges
  both views). The site no longer uses `.dev.vars` (deleted 2026-09; pure-
  wrangler services still do — wrangler dev reads secrets only from their
  `.dev.vars`). `.env.production` holds prod mirrors; only `VITE_`/`PUBLIC_`
  are inlined client-side.
- TS config: `tsconfig.json` extends `astro/tsconfigs/strict`, no emit;
  runtime types from generated `worker-configuration.d.ts` (`bun run types`).
  `include` covers `lib`, `src`, `types` and `scripts` (the old `scritps` typo
  meant `scripts/` was never typechecked).

## Command reference (use Bun)

Core loop:

| Task | Command | Notes |
| --- | --- | --- |
| Install | `bun install` · `bun run services:install` | real lockfile is `bun.lock`; the workers keep their own `bun.lock` (not workspaces) |
| Dev server | `bun run dev` | Astro dev, port **4321** |
| Build | `bun run build` | production build |
| Types | `bun run types` | regenerate `worker-configuration.d.ts` after `wrangler.jsonc` changes |
| Typecheck | `bun run typecheck` | TypeScript 7 native `tsc --noEmit` (~2 s; fast gate for every change) · `bun run typecheck:ts6` runs the same check on TS 6 (~10 s) |
| Astro check | `bun run astro-check` | `astro check` (slower, more rules); clean: 0 errors, warnings and hints |
| Full gate | `bun run check` | contract drift check + typecheck + tests |
| Unit tests | `bun test tests/unit` | no dev server needed |
| API contract | `bun run api:contract` · `--check` | regenerate / verify `lib/api/contract.ts` |
| Bundle guard | `bun run check:bundle` | after `bun run build`: no server code in `dist/client` |
| Worker gates | `bun run services:typecheck` · `bun run services:test` | both workers' typechecks; the pdfWorker's golden-PDF suite and the emailWorker's offline campaign suite (never sends) |
| Tests | `bun run test` | site suite (`tests/` only); needs the dev server (the sysusers suite also needs the emails worker running locally — `createRegisterLink` sends the invite; the pdf suite needs the PDF worker started **before** the dev server); env from tests/.env.test, 10s per test timeout |
| Format | `bun run format` | prettier (tabs, width 160) over source dirs — see note below |
| E2E smoke tests | `bun run e2e` | Playwright (Chromium, 1280 + 375 px) in `e2e/`, **not** part of `bun run test`; needs the dev server (`E2E_BASE_URL`, default `http://e2e.localhost:4321` — a host of its own, since cookies ignore the port), the emails worker and tests/.env.test; once per machine `bunx playwright install chromium`; see e2e/README.md |
| Format check | `bun run format:check` | fails on the existing repo; use on files you touch only |

Database tooling (wrangler D1 commands — local dev database is the miniflare
SQLite at `.wrangler/state/v3/d1`):

| Task | Command | Notes |
| --- | --- | --- |
| Query dev DB | `bun run db:query -- "SELECT 1"` | `wrangler d1 execute DB --local` |
| Query remote DB | `bun run db:query:prod -- "..."` | production D1 |
| Recent query logs | `bun run db:logs` | |
| Export prod DB | `bun run db:replicate` | `wrangler d1 export` (remote) |
| Reset dev DB | `bun run db:reset` | wipes local D1, rebuilds it from `dbSnapshots/dev-snapshot.sql`, then applies any pending migrations |
| Apply migrations | `bunx wrangler d1 migrations apply DB --local` | fresh checkouts after `bun install` |
| Clean test fixtures | `bun run dev:clean` | removes the rows `bun run test` and `bun run e2e` write to the local dev DB (test pupils, their enrollments, `pupils.test.*` / `subscriptions.test.*` subscriptions, `e2e.*@example.com` admins, activity-log rows of throwaway `@example.com` admins / test fixtures) and re-derives `total_enrollments`; **applies** (the script alone, `bun scripts/cleanDevTestData.ts`, is a dry run). The pupils/fees suites already delete their own pupils and pick test ΑΜs with `uniqueTestAm()` (`tests/localDb.ts`) |
| Registry backfill | `bun run registry:backfill` · `-- --apply` | the school's history before the online register: pupils of «Γενικό Μητρώο» + enrollments 2015-2016 … 2022-2023 from the owner's Excel (`school_registry/`, gitignored; `scripts/registryBackfill.ts`, parsing in `scripts/registry/parse.ts`); dry run + report by default, idempotent, `--sql <file>` saves the SQL; `--remote` targets production — never as routine work |
| Stopped / transfers | `bun scripts/registryStatus.ts` · `--apply` | after the register matching: «Διέκοψε» and «Μετεγγραφή» from the owner's Excel onto the pupils (see «Διέκοψε / Μετεγγραφή»); dry run + report (`--verbose` lists every pupil); idempotent; `--remote` targets production — never as routine work |
| Register matching | `bun scripts/registryReconcile.ts` · `--apply` | after the backfill: gives every pupil the ΑΜ of the principal's «Γενικό Μητρώο», numbers the rest, applies his decisions (see «Matching the register»); dry run + report + Excel for the principal; idempotent; `--remote` targets production — never as routine work |
| Fees backfill | `bun run fees:backfill` · `-- --apply` | pins the 2026-2027 fee catalog on that year's enrollments and computes their fees (`scripts/feesBackfill.ts`, docs/FEES.md §4); dry run + per-pupil report by default; `--remote` targets production — never as routine work |

Aux services (separate Cloudflare Workers in `services/`, **part of this
repository** since 2026-10 — the old `Byz-PdfWorker` / `Automated-Mails-Byz`
repos are retired; pdfWorker kept its history, emailWorker came in as a
snapshot). Each has its own `package.json`/`bun.lock`/`wrangler.jsonc` and
deploys on its own — run wrangler from inside the folder with
`--config wrangler.jsonc` and **without** the `--bun` flag — the Bun runtime
wedges wrangler dev). **Both are reached via service bindings** declared in the
site's `wrangler.jsonc` (`EMAIL_SERVICE`, `PDF_SERVICE` — top level AND under
`env.production`/`env.preview`, since bindings are not inherited by named
environments); local `astro dev` resolves them to the `wrangler dev` sessions
automatically (cross-command service bindings — start a worker when you
exercise its feature). No service URLs anywhere:
- **PDF** `byzantini-website-pdf-gen` (`services/pdfWorker`): `bunx wrangler dev --config wrangler.jsonc` (port 8787) / `bunx wrangler deploy --config wrangler.jsonc`. Templates+font bundled in `assets/`; the browser never calls it — `lib/pdf.client.ts` posts to the site's `Pdf.generate` route (`POST /api/pdf`, session-cookie auth), which proxies through the `PDF_SERVICE` binding with `Authorization: Bearer <PDF_SERVICE_AUTH_TOKEN>` (site secret; must match the worker's `SERVICE_AUTH_TOKEN` secret). No referer/session back-call, no `IS_DEV`. It also prints the school's documents (`Documents.pdf` / `Documents.email`) with headless Chrome through its `BROWSER` binding; `wrangler dev` uses a local Chrome, downloaded on first use.
- **Emails** `byzantini-website-emails` (`services/emailWorker` — the whole `email/` stack moved here, incl. the campaign CLI): `bunx wrangler dev --config wrangler.jsonc` (port 8788) / `bunx wrangler deploy --config wrangler.jsonc`. **No public address** (`workers_dev: false`, `preview_urls: false`; `POST /`, plus `/design`, `/campaign-test` and `/usage` for «Μαζικά email»): only the site's `EMAIL_SERVICE` binding reaches it. **The site calls this worker in EVERY environment** (registration confirmations + sysuser invites): the dry-run decision lives in the worker (`decideDryRun` in `src/dryRun.ts`), not behind an `isProduction()` gate on the site, so local dev exercises the real send path instead of skipping it. **It sends only with the production switch, the Cloudflare secret `DRY_RUN=false`** (`bunx wrangler secret put DRY_RUN --config wrangler.jsonc`): secrets survive a deploy and live in no file (the worker's `wrangler.jsonc` has no `vars`; never put `DRY_RUN` or the old `ENVIRONMENT=production` there, never write the switch into a local file). Everything else renders the email, logs `[dry-run:<reason>]` with a masked recipient and returns 200: no switch (`no_send_switch`: a local `wrangler dev` never sends, whatever its `.dev.vars` holds, a real MailerSend key included; the error-digest cron neither), `DRY_RUN=true` (forced), `dryRun: true` in the request body (`request`, a request can only turn sending off), no `MAILERSEND_API_KEY`, an old `ENVIRONMENT=development` line, a call to localhost. No request header tells production apart (service-binding calls carry no `CF-Connecting-IP`), hence the explicit switch. **Preview never sends**: `scripts/cf.ts deploy:preview` sets the var `EMAIL_DRY_RUN=1`, and `sendAutomatedEmail` (`lib/api/routes/emailService.ts`) then adds `dryRun: true` to every request to the production emails worker preview binds. Transactional sends go via MailerSend REST (the `mailersend` npm package is gaxios-based and cannot run on workerd); the site calls it through the `EMAIL_SERVICE` binding with the `AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN` in the body (must match the worker's `SERVICE_AUTH_TOKEN` secret); per-send templates are read from the worker's own `BUCKET` R2 binding (`html_templates/<name>` — no `<SITE_URL>` HTTP fetch). **Templates are published with `wrangler r2 object put`, never through the worker** (`scripts/publishTemplates.ts`): `templates:build --prod` writes `byzantini-bucket/html_templates/<name>` `--remote` with the existing `wrangler login` (no token, no URL, no S3 credentials); `templates:build --dev` writes the same keys into the local R2 the worker's `wrangler dev` reads (`services/emailWorker/.wrangler/state`, wrangler's default next to the config; `--persist-to <dir>` for a session started with that flag); `--dry-run` lists the keys and writes nothing. The campaign CLI (`bun run campaign`) reads recipients from **Cloudflare D1** through `wrangler d1 execute --remote` (`src/db.ts` — spawned per query, uses the existing `wrangler login`, **no API token / no server**): `--db prod` ⇒ `byzantini-db`, default `dev` ⇒ `byzantini-db-preview`.

Shared-secret bootstrap/rotation: `bun run worker-secrets` (`scripts/workerSecrets.ts`) — sets the two matching site↔worker pairs on the deployed workers (defaults: pdfWorker/emailWorker + site envs `production`,`preview`; `--help` for flags) and **mirrors the values into the local env files** (site `.env`/`.env.production`, the services' `.dev.vars`, the pdfWorker's `.env.production`), so dev and `wrangler dev` pick the new tokens automatically. It never writes the emails worker's `DRY_RUN` switch (it warns when the worker's `.dev.vars` holds `DRY_RUN=false`). Requires `wrangler login`; values are generated locally, never passed as argv and never printed.

Deploy (manual, requires Cloudflare credentials — do NOT run casually, not in tests):
`bun run cf deploy` (build + `wrangler deploy --config dist/server/wrangler.json`)
or `bun run cf deploy:preview`. Deployed worker names are adapter-suffixed —
`byzantini-website-production` / `byzantini-website-preview` (the bare
`byzantini-website` has no worker); target those for `wrangler secret`/`tail`.
Preview is the production build with its config rewritten by `previewDeployConfig`
(`scripts/cf.ts`): preview D1/R2, no custom domain, its own rate-limit namespace
(`1002`, production is `1001`) and the vars `DRAFT_PAGES=1` + `EMAIL_DRY_RUN=1`.

## API architecture (project-critical, preserve the pattern)

- Routes are **instances** of `APIServer` (Isokratis-style) in
  `lib/api/routes/<group>.ts` — each exports a `xxxRoutes` object with the
  route keys (`Books.get`, `Authentication.userLogin`, ...) the app uses.
  Contracts live on the instance: `{ method, path, schema?, responseSchema?, multipart?, rawBlob? }`.
  `APIRoute` (`lib/api/routes/APIRoute.ts`) is the base class (contract,
  registry, path matching); `APIServer` adds handler, middleware and dispatch.
- Central registry: `lib/api/routes/index.ts` imports every group (which
  registers the routes) and exposes `routeGroups`, `routeEntries()`,
  `getRoute(name)`. It is **server-only** — never import `@lib/api/routes`
  from browser code.
- **Client contract (generated):** `lib/api/contract.ts` = `APIEndpoints`
  (`endpoint → { method, path, multipart, rawBlob }`), written by
  `bun run api:contract` from the registry — **regenerate it after adding,
  removing or re-pathing a route**. `lib/api/types.ts` derives
  `APIEndpointNames`/`APIArgs`/`APIResponse` with `import type` only (never
  add a value import there) and holds the compile-time drift check
  (`ContractInSync`); `tests/unit/apiContract.test.ts` and `bun run check`
  (`api:contract --check`) catch the rest. `lib/routes/index.client.ts` is the
  stable browser import path (`API`, `APIEndpoints`, types).
- `src/pages/api/[...slug].ts` is the single API entrypoint:
  `APIServer.handle(request, "/api")` — route match, middleware (auth, rate
  limit — runs **before** body validation, so anonymous callers get 401, not a
  validation report), Zod validation (JSON or multipart-with-coercion),
  handler, response validation, all inside one try/catch.
- Path params arrive percent-decoded; `[name:number]` params are numbers (a
  non-decimal segment does not match → 404). `body` is `z.output` of the
  route's schema (`unknown` without one — declare a schema to read a body).
- **Errors:** every `/api` response is a JSON envelope
  `{ data } | { message } | { error, details? }`. Handlers throw `APIError`
  (`lib/api/routes/APIError.ts`: `badRequest` 400, `forbidden` 403,
  `notFound` 404, `conflict` 409, `gone` 410) for expected failures — its
  message is public (Greek, no SQL). Anything else is `console.error`-logged
  and the caller gets the route's `handlerResult` message or "Σφάλμα
  διακομιστή" with 500. Unknown path → 404, wrong method → 405 (`Allow`),
  invalid body → 400 with treeified `details` (the registration form maps them
  to fields).
- Callers: frontmatter uses `useAPI(endpoint, req, Astro)` from
  `lib/hooks/useAPI.server.ts` — dispatches **in-process** (no self-fetch —
  Cloudflare error 1042, see Platform gotchas). Browser code uses `apiCall`
  (`lib/hooks/apiCall.ts`), `useAPIClient` or `createAPIResource`; they share
  the codec in `lib/api/transport.ts` and throw `APIRequestError` (`status`,
  `details`) — a network failure stays fetch's `TypeError`.
- `bun run check:bundle` (after `bun run build`) fails if server-only markers
  (SQL, `cloudflare:workers`, env names) reach `dist/client`.
- Validation uses **Zod** (`astro/zod`) — schemas in `lib/api/schemas.ts`;
  entity types in `types/entities.ts` are `z.infer`s of them (type-only).

## Database access rules

- Use the wrappers in `lib/utils.server.ts`: `executeQuery(...)`,
  `executeTransaction(...)`, `executeBatch(...)` — do not create ad-hoc DB calls. They handle the D1
  binding, `???` placeholder expansion and `query_logs` logging. Low-level
  access is `dbExec`/`getDb` in `lib/db.ts`.
- Multiple-value SQL uses `???` placeholders (expanded by
  `questionMarks` in `lib/db.ts`).
- **D1 has no interactive transactions**: `executeTransaction` executes
  statements immediately (no rollback). Writes that belong together go into ONE
  `executeBatch([[sql, args], …])` (a `db.batch`: one transaction, all or nothing;
  D1 sessions expose no commit/rollback either — never emulate rollback). JS cannot
  look between the statements, so a later one depends on an earlier one in SQL
  (`(SELECT MAX(id) FROM …)` for the row just inserted, a guard every statement
  repeats) and the caller reads `changes` / `rows` after. A stock or a limit changes
  with one guarded statement (`… WHERE quantity - sold >= ?`, then `changes`), never
  read-then-write; a total that rows can give is computed (`SUM`/`COUNT`), or
  re-derived inside the same batch. Examples: `Payments.post` (a sale never
  oversells), `Teachers.update`, `Pupils.post` (pupil + enrollment + counter).
- **Files and rows**: a new file is stored before the row points at it; a file is
  deleted only after its row is gone, through `Bucket.deleteUnreferenced` (best
  effort, logs instead of failing the request). A failure then leaves at worst an
  orphaned file, never a row on a missing file.
- Unit tests run route handlers on an in-memory SQLite with every migration
  (`tests/fakeD1.ts`, installed with `setTestDatabase` from `lib/db.ts`; its
  `failOn` makes a batch fail halfway): `tests/unit/atomicWrites.test.ts`.
- Prefer SQL parameterization; never interpolate user input into SQL strings.
- Schema changes go through `migrations/NNNN_*.sql` +
  `wrangler d1 migrations apply DB --local` (never ad-hoc DDL in route code).

## Platform gotchas (verified — do not re-research)

- **Cloudflare error 1042**: a Worker that `fetch`es its own origin fails on the
  real edge (works in miniflare). Server-side code must dispatch API calls
  in-process (`lib/hooks/useAPI.server.ts` → `APIServer.handle`), never
  `fetch(origin + "/api/...")`.
- **D1 has no transactions** (no interactive transactions, sessions have no
  commit/rollback): atomic multi-statement flows use `db.batch([...])`
  (`executeBatch` in `lib/utils.server.ts`).
- **`@astrojs/cloudflare` v14**: no `locals.runtime.env` (`Runtime` is
  `{ cfContext }`); server env comes from `cloudflare:workers` through the
  guarded bridge `lib/env/runtime.ts` (guarded because `bun test` runs outside
  workerd). The build emits `dist/server/entry.mjs` + `dist/server/wrangler.json`
  and **wipes `dist/server/`**, so derived deploy configs (preview) must be
  generated after the build (`scripts/cf.ts` does).
- **Wrangler persistence is config-relative**: with `--config dist/server/wrangler.json`
  local state lands in `dist/server/.wrangler` unless `--persist-to .wrangler/state`
  is passed (`scripts/cf.ts` passes it).
- **Cross-site form check** (Astro's `security.checkOrigin` rule, now applied by
  `src/middleware.ts` so Apple's callback can be exempted) rejects form/multipart
  POSTs without an `Origin` header (403) — `tests/testHelpers.ts` sends `Origin: VITE_URL`.
- Running `bun run build` while `bun run dev` is up repoints
  `.wrangler/deploy/config.json` at `dist/server`; restart the dev server after.
- `bun run astro-check` is clean (0 errors, warnings and hints): keep it that way. Two of its quirks:
  - An expression in a frontmatter `return` is not type-checked, so an import used only there reads as unused.
    Build the response first: `const toLogin = valid ? null : Astro.redirect(...); if (toLogin) return toLogin;`.
  - In `<script>` blocks the Cloudflare types' `Element` hides the DOM's `append`: use `appendChild`.
- Reference architecture: `~/Projects/Isokratis` (read-only — never edit it).

## Pupil register (Μαθητολόγιο)

The person data that used to live on `registrations` is split into two tables
(migration `0002_pupils.sql`); the legacy `registrations` table was dropped in
`0003_drop_registrations.sql`. Name/phone/ΑΜ normalisation lives in
`lib/pupils/normalize.ts` (unit-tested in `tests/unit/`).

- `pupils` — identity, one row per person, keyed by ΑΜ (Αριθμός Μητρώου, an
  INTEGER). `am` is NULL for the two review cases: true orphans (no ΑΜ at all →
  `orphan_code` `000-Ο1`…) and rows split off a shared ΑΜ (`split_from_am` →
  `111-Σ1`…). `needs_review` marks the ~62 rows the secretaries must resolve.
  `registration_url` lives here and is permanent (the links already emailed to
  students keep working).
- `pupil_enrollments` — history, one row per pupil / school year / music type /
  instrument. `class_id` is the music type (0 Βυζαντινή, 1 Παραδοσιακή,
  2 Ευρωπαϊκή); `source` records whether the row came from `migration`, the
  public `form` or an `admin`.
- `total_enrollments` replaces the old `total_registrations` counter (counts
  enrollment rows, re-derivable from the table).
- Routes: `Pupils.*` (`lib/api/routes/pupils.ts`). The enrollment listing routes
  return the **joined** row (`z_JoinedEnrollments`) — a superset of the old
  `registrations` row, so the admin table, the Excel/PDF exports and the PDF
  worker keep their shape. `am` is a STRING there ('706', or the orphan code).
- Newsletter routes live in `EmailSubscriptions.*`
  (`lib/api/routes/emailSubscriptions.ts`) but keep their public paths
  (`/registrations/email-*`) — those URLs are inside already-sent emails.
  **Double opt-in** (migration 0017, statements in `lib/newsletter/confirmation.server.ts`,
  unit-tested on an in-memory SQLite built from `migrations/`): `emailSubscribe`
  (public, rate-limited) stores a new address `confirmed = 0` with the SHA-256 of
  a 7-day link (`confirm_token`, `confirm_requested_at`) and emails it
  (`newsletter_confirm.html`, after the answer); an unconfirmed address that asks
  again gets a new link at most every 15 minutes (the old one dies), a confirmed
  one gets nothing, and the answer is the same in every case. The link opens
  `/subscriptions/confirm/?token=…` (on-demand, `noindex`, not in the sitemap),
  whose button confirms through `emailConfirm` (`emailConfirmValidate` decides
  whether to show it; both public, rate-limited, called through `dispatchAPI` so
  the visitor's IP counts); used, expired or unknown links get one friendly
  message. Opening the page confirms nothing (mail scanners open links).
  `confirmed_at` records the consent. Unconfirmed rows older than 7 days are
  deleted on the next sign-up. The column defaults make every other writer's row
  confirmed: the rows from before 0017 and `Pupils.post`'s unchanged insert.
  **Everything that sends to the list reads `confirmed = 1` only** (the campaign
  CLI's `CONFIRMED_SUBSCRIPTION` in `services/emailWorker/src/campaign/queries.ts`);
  unsubscribe removes confirmed and unconfirmed rows alike. API test addresses:
  `subscriptions.test.*@example.com` (`bun run dev:clean`).
- The public form (`RegistrationForm.solid.tsx`) is a three-step flow: pick a
  music type → identify → the form. The identification card offers three equal
  choices: «Γνωρίζω τον Αριθμό Μητρώου Μαθητού» (ΑΜ + «ΑΜΚΑ ή τηλέφωνο»),
  «Δεν θυμάμαι…» (first name + surname + «ΑΜΚΑ ή τηλέφωνο») and «Νέος μαθητής»,
  with the department's secretariat phone + hours under them. **Public text says
  «Αριθμός Μητρώου Μαθητού», never a bare «Αριθμός Μητρώου»** (families took it
  for their ID-card number — owner's decision). A new student's form has NO ΑΜ
  field (it confused families and the secretariat); the form sends the `000`
  placeholder and the server gives the pupil the next ΑΜ, which the success popup
  shows (see «Automatic ΑΜ» below). The identification happens ONCE; switching department afterwards must not send the
  user back through it. **`Pupils.post` ignores the `am` field**: a returning pupil is reached only through the
  identity token (a typed ΑΜ once let a stranger overwrite a pupil without ΑΜΚΑ by guessing surname + birth year, and
  take any free number); without a token the pupil is found by a real ΑΜΚΑ (never the placeholder) or created.
  API tests that need a fixed test ΑΜ create the pupil with `Pupils.create`.
- **Identification** (`Pupils.identify`, `POST /pupils/lookup`, rate-limited;
  rules in `lib/pupils/identify.ts`): the proof is the ΑΜΚΑ when the pupil has a
  real one on file, otherwise a phone on file (landline or mobile, digits only) —
  for the pupils from before ΑΜΚΑ was required (the backfill has none). The name
  path needs exactly one match (same words, any order, never a prefix) and never
  says whether a name exists. The answer holds only the pre-fill fields plus a
  one-hour HMAC **identity token** (`lib/pupils/identityToken.server.ts`, key from
  `SECRET`); `Pupils.post` with `identity` writes to that pupil without the
  ΑΜ + ΑΜΚΑ check (expired/forged → 410, the form goes back to the
  identification). The `?regid` link (`Pupils.getByReregistrationUrl`) answers
  the same shape. An identified pupil's ΑΜΚΑ on file is never replaced from the
  form; one without gives it now, and if another pupil already holds it both are
  flagged `needs_review` with a «πιθανό διπλότυπο» note instead of refusing
  (`tests/api/pupilsIdentify.test.ts`).
- **Automatic ΑΜ** (owner's decision, 2026-11, approved by the school's
  principal): the ΑΜ is never assigned by hand. Every new pupil, from the public
  form or «Νέος μαθητής», gets the next ΑΜ at once (`insertWithNextAm` in
  `pupils.ts`): the **lowest free number** (`NEXT_AM_SQL`), so a gap is always
  filled by the next new pupil; with no gap, one above the highest. 9000+ are
  test fixtures (`TEST_AM_FLOOR`). `Pupils.post` answers the `am`; the success
  popup and the confirmation email (`{{am}}` in the `epitixis_*` templates) show
  it. **A registration that is not completed gives its ΑΜ back**: when the
  secretariat deletes a pupil's enrollments and none is left, and all of them
  were of the current school year or later, the ΑΜ is freed and the pupil
  flagged with a note (`releaseAmOfUnfinished`; a pupil with an earlier year
  keeps it). A pupil without ΑΜ (given back, or an old record) is numbered again
  when enrolled by the form or «Νέα εγγραφή» (`assignNextAm`). The principal adds
  the numbers to his register from the Excel `registryReconcile.ts` writes.
  (`tests/api/pupilsWithoutAm.test.ts`)
- **An ΑΜΚΑ already in the register cannot create a new pupil**: when `Pupils.post`
  («Νέος μαθητής») finds the ΑΜΚΑ on a pupil with the same surname and birth date,
  the enrollment goes to that pupil (a second department, or a family who chose
  «Νέος μαθητής» again); anyone else gets 409 (naming nobody — public route) and
  the form offers «Συνέχεια με Αριθμό Μητρώου Μαθητού», back to the
  identification (by ΑΜ). Placeholders (one repeated digit, `isPlaceholderAmka`)
  are not checked: several pupils hold `00000000000`.
- **No duplicate from the form** (`tests/api/pupilsRegistration.test.ts`): when the
  pupil `Pupils.post` resolves to already has an enrollment of that school year,
  `class_id` and `instrument_id` (a second press, a retry), it answers that
  enrollment: no new row, no fee recalculation, no second email. Every answer
  carries a fresh identity `token` for the pupil written; the form keeps it and its
  identification step then offers «Ο ίδιος μαθητής σε άλλο τμήμα», so a further
  department never makes a second pupil (the placeholder ΑΜΚΑ included). The
  public ΑΜΚΑ is exactly 11 digits (or "", which only older clients send). The
  teacher must teach that `class_id` and not be former (-1 = none), the instrument
  must be of the department's `instruments.type` (Βυζαντινή: 0), else 400 with
  per-field `details` (`lib/pupils/registrationChoice.ts`). A failed
  identification by ΑΜ answers the same message whether or not the pupil has an
  ΑΜΚΑ on file.
- **«Νέος μαθητής»** in the Μαθητολόγιο (`Pupils.create`, every admin): adds a
  pupil by hand (ΑΜ optional — without one it gets the next ΑΜ; a taken ΑΜ or
  ΑΜΚΑ is a 409), e.g. to fill in the years
  before the online register. Their enrollments are added with «Νέα εγγραφή»,
  whose «Ημερομηνία Εγγραφής» defaults to today and takes the real day for a
  past year (years without a fee catalog are not priced).
- **«Τόπος γέννησης»** (`pupils.birth_place`, migration 0027, the principal's answer of December 2026): typed in the
  nominative, as people say it («Λάρισα», «Αμαρούσιο Αττικής»); '' = not given. The public form asks it (required)
  **only for the classes that lead to a title** (owner's rule): Βυζαντινή from Ε' Έτος up, Παραδοσιακή from Β' Ανωτέρα
  up, the diploma years included, never Ευρωπαϊκή (`asksBirthPlace` in `lib/pupils/birthPlace.ts`, from
  `classYearsByMusicType` + `FINAL_CLASS`); otherwise the field is hidden and not sent. `Pupils.post` stores it on a new
  pupil and replaces it on a returning one only when the form sends a non-empty value; `Pupils.identify` pre-fills it.
  In the Μαθητολόγιο it is editable for every pupil («Επεξεργασία», «Νέος μαθητής») and the card shows it only when
  set. The degree titles print it in the accusative (see «Πτυχία και Διπλώματα»). Release: apply 0027 remotely
  BEFORE deploying the site (`Pupils.post` / `create` write the column).
- **Fees (Δίδακτρα, docs/FEES.md)**: «Υπό Κατάταξη» is the `evaluation`
  status (`class_year = ''` until placement; display via `classYearLabel`
  in `lib/classYears.ts`), not a class year. Prices come from the versioned
  `fee_catalogs` (settings) + `fee_catalog_rules` (price rules with
  precedence, migration 0007; `fee_catalogs.data` is legacy, never read) —
  routes `FeeCatalog.*`; each enrollment pins the catalog
  active at registration (`fee_catalog_id`). The pure calculation is
  `lib/fees` (client-safe); `lib/fees/recalculate.server.ts` recalculates a
  pupil-year after every enrollment write (`Pupils.post/enroll/
  updateEnrollment/deleteEnrollments`) — never write `total_payment` of a
  pinned enrollment by hand except as a manual price (`fee_manual`).
- The secretaries resolve the remaining review cases in the admin
  Μαθητολόγιο page (the «Μόνο προς έλεγχο» filter + «Σημείωση ελέγχου»;
  deep link `/admin/pupils?review=1`); `bun run dev:clean` removes the
  fixtures the API suite writes to the local dev DB.
- **History before 2023-24** comes from the school's Excel register through
  `bun run registry:backfill` (enrollments `source = 'registry'`, unpriced, no
  payments). It infers what the sheets do not say — «Κατάταξη» (`evaluation`)
  on a first enrollment above the starting class, «Προήχθη» (`pass`) when the
  next enrollment is a higher class — and writes a «Σημείωση ελέγχου» for the
  inferred placements (no review flag) and for duplicate / shared ΑΜs (flagged).
  Backfilled pupils have no ΑΜΚΑ and only a birth year (stored as 1 January).
- **Matching the register** (`scripts/registryReconcile.ts`, plan in
  `scripts/registry/reconcile.ts`, run after the backfill): the principal's
  «Γενικό Μητρώο» (ΑΜ 1 … N, no gaps) decides who holds which ΑΜ. A pupil without
  ΑΜ who strictly matches a free register entry (spelling-tolerant names + same
  father's name + birth year) gets that ΑΜ; every other pupil without ΑΜ gets
  N+1, N+2 … in the order they first enrolled; the principal's decisions on the
  cases the data cannot settle are in the gitignored
  `school_registry/reconcile-decisions.json` (they name pupils: never in code;
  each checked against the names it expects); the numbers he freed, and any number without a register entry, go to
  the current year's first new pupils, so the register keeps no gaps (a register number whose person is not in the
  database is reported, never given away; new numbers continue after the register's last). It clears
  the `000-Ο…` codes and "ΑΜ pending" notes, writes an Excel for the principal
  (`school_registry/Νέοι αριθμοί μητρώου <date>.xlsx`: the new numbers + the
  corrections his register needs) and is idempotent. Dry run by default; `--apply`;
  `--remote` is production (back up first).
- **«Διέκοψε» / «Μετεγγραφή»** (migration 0014, `pupils.stopped_year`, `transfer_year`, `transfer_from`): a pupil
  who stopped (the last school year attended) or came from another school (the year, and the school when known).
  Badges in the Μαθητολόγιο list and card, filters «Διέκοψαν» / «Μετεγγραφές» (`?status=stopped|transfer`,
  `Pupils.search` `status`), fields in «Επεξεργασία». The secretariat no longer writes them into «Σημείωση ελέγχου»
  (a multi-line field now). A stopped pupil who enrolls in a later year loses the mark (`clearStoppedOnReturn`).
  Filled from the Excel by `scripts/registryStatus.ts` (rules in `scripts/registry/status.ts`: «ΔΙΕΚΟΨΕ» in the
  «Γενικό Μητρώο»; «Μετεγγραφή …» / «ΒΕΒΑΙΩΣΗ <ωδείο>» in the yearly sheets, by ΑΜ, and the 2025-2026 ministry export
  by ΑΜΚΑ; the secretariat's «Μεταγραφή» notes move into the field); run after the register matching, dry run by
  default, idempotent, never overwrites a different value; `--remote` is production (back up first).
  Teachers of those years who left are **«Πρώην διδάσκων»** (`teachers.former`,
  migration 0012): hidden, no classes, never offered in the enrollment forms
  except on the enrollment that already has them. The teachers page lists the
  current teachers by default; «Πρώην διδάσκοντες» (`?former=1`) shows only the
  former ones. «Χωρίς μαθητές 3 έτη» (`?idle=1`, `lib/teachers/activity.ts`,
  from `Teachers.lastYears`) is only a hint — nobody is marked automatically
  (owner's decision); «Ορισμός ως πρώην» (`Teachers.markFormer`) does it for the
  selected teachers (former, hidden, classes removed).
- **«Αρχική» dashboard** (`TotalsTable.solid.tsx`): «Χρειάζονται προσοχή»
  tiles from `Pupils.dashboardSummary` (`GET /pupils/dashboard/<since>`, one
  statement): pupils to review, unpaid fees of the current school year
  (`payment_amount < total_payment`), public-form enrollments after `since`.
  `since` is the admin's previous visit, remembered per device in
  `localStorage` (`admin-dashboard-visits`; a new visit starts after 30 min
  away, the first one counts the last 7 days). Below them, «Εγγραφές» reads
  `Pupils.dashboardYears` (`GET /pupils/dashboard/years`): per school year and
  music type, plus `to_date` — the enrollments that year had by **today's
  calendar date** (`sameDayCutoff`, Greek time), so the running year is
  compared with the same point of the previous one, never with its final
  total (the chart shows the last five years; the rest fold under
  «Παλαιότερα έτη», open/closed remembered per device) — and this week's / month's enrollments (`schoolWeekAndMonthStart`).
  The «Βρείτε μαθητή» box opens `/admin/pupils?q=…` (the default field, ΑΜ or
  name).
- **Μαθητολόγιο search** (`Pupils.search`, matching in `lib/pupils/search.ts`):
  a field picker in the search box chooses what the query matches — `am_name`
  (default: the ΑΜ or the name), `all` (every field below too, a match on the
  pupil's own details ranking above one through an enrollment; a music type by
  its name), `amka`, `phone`, `email`, `teacher`, `instrument` (pupils ever
  enrolled with a matching teacher / instrument; a whole name keeps to that
  name) or `music_type` (the query is the class_id). Names and
  queries split into words on anything that is not a letter or digit, so
  `π. Θεόδωρος`, `(Κακλής)` and `Γεωργίου-Ελένη` match however they are typed.
  The field is in the URL as `?by=` (left out for the default; an old `?by=am`
  or `?by=name` link opens on the default). In «Εγγραφές» the ΑΜ of each row
  opens `/admin/pupils?pupil=<id>` in a new tab (`cellLinks` on `Table`).

## Δήλωση Ενδιαφέροντος (interest declarations)

- A short public form for families with questions before they register: first name, surname, email, phone, the
  department (required; for Παραδοσιακή / Ευρωπαϊκή also the instrument or lesson, required, from `instruments` of
  that type; `lib/interest/departments.ts`, migration 0016 `class_id` / `instrument_id`) and an optional message (`src/components/interest/InterestForm.solid.tsx`) — once, on `/epikoinonia/`
  (`#dilosi-endiaferontos`, after «Στοιχεία τμημάτων»); the home page's hero links to it with the «Δήλωση Ενδιαφέροντος / για νέους σπουδαστές»
  box under the registrations card (`Landing.astro`, `#dilosiLink`). Hidden `website` field = honeypot (a filled one answers success and stores nothing).
- `InterestDeclarations.post` (public, `rateLimitMiddleware("interest")`, migration 0013 `interest_declarations`)
  stores the row, then emails each secretariat inbox the `interest_declaration.html` template
  (`services/emailWorker/render/emails/InterestDeclaration.tsx`) with **reply-to = the family** (`replyTo` on
  `sendAutomatedEmail` → the worker's `reply_to`); the department is in the subject and the body. Inboxes: both departments' addresses
  (`DEFAULT_INTEREST_RECIPIENTS`), or `INTEREST_NOTIFY_EMAILS` (comma-separated var) to override. A mail failure is
  logged, never fails the request (the row is already saved). Rows older than 12 months are pruned on each insert
  (privacy policy «Δήλωση ενδιαφέροντος» / «Πόσο χρόνο κρατάμε τα δεδομένα»).
- Admin page «Δηλώσεις ενδιαφέροντος» (`/admin/interest`, `InterestPage.solid.tsx`, every admin): read and delete
  (`InterestDeclarations.list` / `delete`). Deleting = handled; the «Αρχική» tile counts what is still stored
  (`interest` in `Pupils.dashboardSummary`). Test rows use `interest.test.*@example.com` (`bun run dev:clean`).
- Release: apply 0013 remotely, `templates:build --prod`, deploy the emails worker (for `replyTo`; an older worker
  ignores it and replies go to the school's sender), then the site.

## Δελτία Υποψηφίων (exam candidate sheets)

- The «Δελτίον Υποψηφίου» the principal signs for every candidate of the June Πτυχιακές / Διπλωματικές exams (one A4
  page each), replacing the Word files he wrote by hand. The «Δελτία Υποψηφίων» tab of «Έγγραφα Σχολής»
  (`/admin/documents?tab=deltia`, every admin, `src/components/admin/examSheets/`); migration 0015; routes `ExamSheets.*` (`lib/api/routes/examSheets.ts`).
- **Candidates** are the pupils in the exam year's final class (`FINAL_CLASS`: Ε' Έτος / Β' Ανωτέρα for Πτυχιακές,
  Β' Έτος Διπλώματος / Β' Διπλώματος for Διπλωματικές); one sheet per pupil and department: Βυζαντινή (instrument 0)
  or each traditional instrument (and the singing), so a pupil with two instruments has two sheets.
- **The sheet is computed** from the register every time (`buildSheet` in `lib/examSheets/build.ts`, client-safe, unit
  tested): the year table (every year of that department up to the exam year, repeats included; Διπλωματικές only the
  diploma years), the narrative («Ἐνεγράφη …» / «Κατετάγη …» with that year's ministry decision / «Μετεγγράφη ἐκ …»,
  gendered «περατώσας/περατώσασα» with the gender guessed from the first name), the grades (default «Ἄριστα 10»), the
  teacher of the exam year as signer. Fixed text in `lib/examSheets/text.ts` (polytonic, copied from the principal's
  sheets). Names go through `toPolytonic` (`lib/examSheets/polytonic.ts`, best effort, tested on the 2026 names).
  `warnings` list what to check (missing decision, transfer school, capitals in a name, …).
- **Edits are overrides**: `exam_sheets.overrides` holds only the fields that differ from the computed sheet (`diffSheet`
  / `mergeSheet`), so the untouched fields follow the register; an empty save deletes the row («Επαναφορά»). Nobody sits
  the exam by default (`included: false`): the secretariat ticks candidates one by one or with «Όλοι» per department
  (`ExamSheets.setIncluded`, one request for many sheets, keeps their other edits).
- `exam_sheet_settings` (key/value): `decision:<school year>` (ministry decision of the κατατακτήριες, edited in the
  page), `batch:<year>:<kind>:<department>` (Αριθμ. Πρωτ., date, exam month: one per department), `director_teacher_id`.
- **Signatures** belong to the teachers: the «Υπογραφή» file field and «Όνομα υπογραφής» in the teacher's
  «Προσθήκη» / «Επεξεργασία» modal on the «Καθηγητές» page (every admin; `signatureSave` in
  `controls/Teachers/helpers.tsx`). `teachers.signature` is the bare file name (`<id>-<random>.<ext>`,
  new on every upload); the file lives in R2 under `signatures/` (`SIGNATURE_PREFIX` in `teachers.ts` adds it), which is
  **not** a public prefix: only `Teachers.signature` streams it, to signed-in admins; `teachers.signature_name` is the
  printed name (polytonic, with the title); both come with `Teachers.get` but are written only through `Teachers.signature`
  / `signatureUpload` / `signatureDelete` / `signatureName`. The principal who signs every document is set in «Έγγραφα Σχολής» →
  «Υπογραφές και αποφάσεις» (`ExamSheets.saveDirector`). Bulk load from a folder of PNGs + `signatures.json`:
  `bun scripts/examSignatures.ts <folder>` (dry run; `--apply`; `--remote` for production). The scans are personal
  data: never in the repository (the repo is public; `deltia-mathiton/` is gitignored).
- **The school's stamp** (principal's request) is printed between the teacher's and the principal's signature (left of
  the one signature when the teacher is the principal); each signature is cropped to its ink in the browser before it
  is placed (`signatureTrim.ts`: centred on its strokes, whatever margins the scan has; the print page waits for the
  crops) and dips onto the printed name below it; the
  signatures and the stamp print in pen blue whatever the scan's colour (SVG filter `InkFilter` in
  `ExamSheetPaper.solid.tsx`; the stored files are untouched). One image
  for every sheet: R2 `signatures/stamp-<id>.<ext>` (private, like the signatures), its file name in
  `exam_sheet_settings` key `stamp`; uploaded, replaced or removed in «Υπογραφές και αποφάσεις» → «Σφραγίδα της Σχολής»
  (`ExamSheets.stamp` / `stampUpload` / `stampDelete`; `list` answers `stamp`). The original is in the principal's Word
  files (`deltia-mathiton/stamp.jpeg`).
- **Header font**: the school's name (the three red lines of the letterhead only, principal's wish) is in the
  principal's uncial «Anna Byzant» (ANNA-MAPIA-600); the lines under it stay in Anaktoria. Its licence is unknown and the repo is public, so it is NOT in `public/fonts/`: it is the R2
  object `exam-sheets/anna-byzant.ttf` (not a public prefix), streamed to signed-in admins by `ExamSheets.font`;
  without it the header falls back to Anaktoria. A copy is in the gitignored `deltia-mathiton/fonts/`; load it with
  `bunx wrangler r2 object put byzantini-bucket/exam-sheets/anna-byzant.ttf --file deltia-mathiton/fonts/anna-byzant.ttf
  --content-type font/ttf` plus `--local --persist-to .wrangler/state` (dev) or `--remote` (production).
- **Printing**: `/admin/exam-sheets/print?year=&kind=&keys=` (`src/pages/admin/exam-sheets/print.astro`, same session
  gate) renders the sheets (`ExamSheetPaper`, A4 in mm, Noto Serif from Google Fonts for polytonic, header in Anaktoria)
  and opens the print dialog once fonts and signatures are loaded («Αποθήκευση ως PDF» gives the PDF); `&preview=1`
  skips the dialog. `fitToPage` lowers the body text (11.5 → 9 pt) until a page fits; the editor warns when even that
  is not enough.

## Έγγραφα Σχολής (certificates, candidate sheets, exam minutes)

- Admin page «Έγγραφα Σχολής» (`/admin/documents`, every admin, `src/components/admin/documents/DocumentsPage.solid.tsx`;
  the tabs in `voithimata/` and `examSheets/`): every document the principal signs, one tab each (`?tab=`), listed on the
  left by group (a select below `xl`), never pill buttons: «Βεβαιώσεις»: «Βεβαίωση σπουδών» (`spoudon`, the default),
  «Βεβαίωση κατάταξης» (`kataxis`); «Εξετάσεις»: «Δελτία Υποψηφίων» (`deltia`), «Πρακτικό απολυτηρίων»
  (`praktiko-apolytirion`), «Πρακτικό κατατακτηρίων» (`praktiko-katataktirion`); «Ρυθμίσεις»: «Υπογραφές και
  αποφάσεις» (`rythmiseis`: principal, stamp, ministry decisions; `ExamSheetsSettings`). The old `/admin/voithimata`
  and `/admin/exam-sheets` addresses redirect there (AdminRouter); the print pages keep their paths. **Nothing is
  ticked by default** in any of its lists (owner's rule): the secretariat picks what to print or list. The principal's
  samples are in the gitignored `deltia-mathiton/voithimata/`.
- **Shared page kit** (`src/components/admin/documents/`): `paperKit.solid.tsx` (`DocumentPaper`: one A4 page with the
  letterhead, the department's footer, the pen-blue ink filter and the fit-to-page text; `SignatureImage`, `StampImage`,
  `signerName`, `orBlank`, …) and `PrintShell.solid.tsx` (the print page's toolbar, waits for fonts and signatures,
  then the print dialog; `?preview=1` skips it), inside `src/layouts/PrintLayout.astro` (the page does the session gate).
  The «Δελτία Υποψηφίων» use the same kit. Styles: `examSheet.css` (`.exam-sheet*`).
- Routes: `Certificates.*` (`lib/api/routes/certificates.ts`) and `ExamMinutes.*` (`lib/api/routes/examMinutes.ts`);
  activity-log category «Έγγραφα Σχολής» (with `ExamSheets.*`).
- **«Βεβαίωση σπουδών» / «Βεβαίωση κατάταξης»** (tabs `spoudon` / `kataxis`, `?pupil=<id>`; also two buttons on the
  pupil's card in the Μαθητολόγιο): computed from the register by `lib/documents/certificates.ts` (client-safe,
  unit-tested; reuses `entryOf` / `departmentEnrollments` / `levelLabel` of `lib/examSheets/build.ts`), corrected in an
  editor with a live A4 preview, printed at `/admin/voithimata/print?doc=<id>`. **Nothing of a certificate is stored**:
  the corrected certificates reach the print tab through `localStorage`, moved at once into that tab's
  `sessionStorage` (`certificatePrint.ts`). Text fields accept `**bold**`.
  - Study certificate: `history` (how the pupil came in: ἐνεγράφη / κατετάγη with the year's `decision:<year>` /
    μετεγγράφη; the years table with the ΑΜ; a closing line, `studyClosings`: still attending, «Περάτωσε …» after the final class; otherwise
    «Προήχθη στὸ <next class>» / «Παραμένει στὸ <same class>» / «Ὡστόσο δὲν περάτωσε …», picked in «Τελευταία πρόταση»:
    the register cannot tell whether a pupil who left passed the last year (`pass` is marked only on the backfilled
    years), so only `pass = 1` (promoted) and `stopped_year` (did not complete) choose by themselves, else the
    secretariat must pick, principal's correction) or `year` (enrolled for one school year, no table). Signed by the
    principal (`director_teacher_id`), centred on the page with the stamp just left of it (principal's request, as his
    «Βεβαίωση πτυχίου» sample; `SignOff` in `CertificatePaper.solid.tsx`).
  - Placement certificate: placements are enrollments with `evaluation = 1` and a class (ticked), plus, on request, a
    department's first enrollment above its starting class without the mark (not diploma years, not the transfer
    year). Routes `Certificates.pupil` / `placements` / `savePlacementDate`; the exam day is the only stored value
    (`exam_sheet_settings` key `placement_date:<school year>`, also set next to the year's decision in «Υπογραφές και
    αποφάσεις»: `ExamSheets.decisions` / `saveDecisions` rows carry `exam_date`, a row without it keeps the stored day;
    the same rows carry `final_date`, the day of the απολυτήριες, key `final_date:<school year>`, principal's request:
    a new «Πρακτικό απολυτηρίων» takes it as its day, and each Πρακτικό keeps its own, since those exams span several
    days); the decision comes from `decision:<year>` and can be
    changed for one print. The father's name in the genitive by `fatherGenitive` (best effort, editable).
  - **Genitives are learned in every document** (principal's answer, 2026-12): «τοῦ Ἰωάννου», «Παναγιώτου», «Ζαχαρίου»,
    «Ἀνδρέου», «Σωκράτους»; everyday names and surnames keep the ending without ς («Παντελῆ», «Σωτήρη», «Ἠλία»,
    «Ὑπαλληλίδη»). One helper, `fatherGenitive` (`GENITIVE_EXCEPTIONS` in `certificates.ts`); the titles' `maleGenitive`
    is it on a polytonic name.
- **«Πρακτικό απολυτηρίων εξετάσεων»** (tab `praktiko-apolytirion`; migration 0018 `exam_minutes`; routes
  `ExamMinutes.*`; logic in `lib/documents/minutes.ts`, fixed text in `minutesText.ts`, monotonic, copied from the
  principal's files): one Πρακτικό per exam day and department (Βυζαντινή or one traditional instrument). A
  new Πρακτικό's day is the year's `final_date:` of «Υπογραφές και αποφάσεις» (`ExamMinutes.list` answers it as
  `exam_date`; changed in the editor for another day). A new Πρακτικό lists nobody (`newMinutes`): the editor adds candidates one by one or «Όλοι οι ελεύθεροι»; the tab's
  table «… ανά τμήμα» counts per department how many are already in a Πρακτικό and starts a new one. Its
  candidates are the ones ticked in «Δελτία Υποψηφίων» of that year, both kinds (ΤΙΤΛΟΣ ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ, ΒΑΘΜΟΣ blank
  by default). The committee is stored «Επώνυμο Όνομα» in the nominative (for the signatures); the list at the top
  prints the accusative, guessed by `accusativeName` unless typed in (`name_acc`). The principal presides. Names are
  stored as typed: a later change in the register does not rewrite signed minutes.
  - Printing: `/admin/voithimata/praktiko?id=…`. `MinutesPaper` splits rows across A4 pages by measuring
    (`rowsThatFit`): letterhead on page 1 only, page number from page 2, table header on every page, the last 2 rows go
    with the signatures. `DocumentPaper` has optional `letterhead` / `pageNumber` / `fit` props for multi-page documents.
- **«Πρακτικό κατατακτηρίων εξετάσεων»** (tab `praktiko-katataktirion`, same model, routes, editor and print page as the
  απολυτήριες, `kind = 'placement'`; migration 0019 adds `exam_minutes.section` and `instrument`; one `MinutesTab` serves
  both kinds): one Πρακτικό per department examined: «Σχολή Βυζαντινής Μουσικής», «… – Τμήμα Τραγουδιού», or an
  instrument «… – Τμήμα Οργάνων πανελληνίου και ευρύτερου ανατολικού ρεπερτορίου (Χορδόφωνα: Βιολί)» (`placementSchool`).
  Πρακτικά of one exam day and group share the committee letter (`section`, «Γ.») and print together
  (`/admin/voithimata/praktiko?id=15,16`). Candidates follow the certificates' rule (`pupilPlacements`): pupils marked
  «Κατάταξη» are listed, first enrollments above the starting class without the mark are only offered. ΕΤΟΣ ΚΑΤΑΤΑΞΗΣ
  comes from the placed class (`placedClassLabel`); the day and decision default to the year's `placement_date:` /
  `decision:`. The table: α.α. / ΕΠΙΘΕΤΟ / ΟΝΟΜΑ / ΠΑΤΡΩΝΥΜΟ / (ΟΡΓΑΝΟ, instruments only) / ΕΤΟΣ ΚΑΤΑΤΑΞΗΣ; the committee
  is written «π. Όνομα Επώνυμο» (accusative guessed), the ministry's representative appears only at the signatures, and
  the pages carry no page numbers (as the samples).
- **Polytonic Πρακτικά** (migration 0025 `exam_minutes.polytonic`, the editor's «Πολυτονικό κείμενο», principal's
  request): the text is stored and assembled in monotonic and converted as it is drawn (`MinutesPaper` →
  `lib/documents/minutesPolytonic.ts`): the fixed text of minutesText.ts through a hand-written polytonic dictionary
  (`FIXED`: a new fixed sentence needs its polytonic entry), names and other values word by word through `toPolytonic`
  (plus -οῦ / -ῶν, short words, graves). A value typed in polytonic stays as typed. A new Πρακτικό takes the setting of
  the year's last one.
- Release: apply migrations 0018, 0019 and 0025 remotely BEFORE deploying the site (the minutes routes read their
  columns; without them every `ExamMinutes.*` route answers 500).

## «Λήψη PDF» and «Αποστολή με email» (every document of «Έγγραφα Σχολής»)

- Two buttons (`DocumentActions`, `src/components/admin/documents/`) on every preview: the editors, the tabs' previews, the
  print pages' toolbar, and above each sheet when a print page shows several (`PrintPages document`). «Λήψη PDF»
  everywhere; «Αποστολή με email» only where a `DocumentEmailTarget` is given, i.e. the document is one student's:
  βεβαίωση σπουδών / κατάταξης / πτυχίου, title, δελτίο υποψηφίου. An editor that stores its edits blocks the email while
  something is unsaved.
- **The PDF is the preview**: `documentPdf.client.ts` copies the papers (`.exam-sheet`) as they are on screen into one
  self-contained HTML page (stylesheets, the school's fonts and every image inlined: the signatures, the stamp and «Anna
  Byzant» are private; Google Fonts stay links) and `Documents.pdf` (`lib/api/routes/documents.ts`) has the PDF worker
  print it (`{ type: "document", html }` → `services/pdfWorker/src/documentPdf.ts`) with **Cloudflare Browser Run**
  (headless Chrome, the worker's `BROWSER` binding, `quickAction("pdf")`; owner's choice over making it in the admin's
  browser). Scripts off, only Google Fonts may load, `cacheTTL: 0`. Workers Paid includes 10 browser hours a month.
  The papers are read only after everything has loaded and copied in one step: a page may rebuild itself meanwhile (the
  register does) and a detached paper has no styles. A font that fails to load is an error, except the optional «Anna
  Byzant». A new document needs no PDF code: build it on `DocumentPaper` and give it `DocumentActions`.
- **The email**: `Documents.recipient` offers the address of the Μαθητολόγιο (the admin may type another); `Documents.email`
  makes the PDF, attaches it and answers only once the emails worker accepted it (`dry_run: true` = nothing left). One
  template per kind, `DOCUMENT_EMAILS` in `lib/documents/email.ts` ↔ `documents/*.html`, all from
  `services/emailWorker/render/emails/StudentDocument.tsx`; reply-to is the department's inbox. The worker's `POST /` takes
  `attachments: [{ filename, content (base64) }]`, refuses a malformed one, and says `X-Dry-Run: 1|0`. Nothing is stored;
  the activity log keeps who sent which document to which address («Αποστολή εγγράφου με email»).
- Tests: `tests/unit/documentEmail.test.ts`, `tests/api/documents.test.ts`, `e2e/documents.spec.ts` (both workers running),
  `documentPdf.test.ts` / `attachments.test.ts` in the workers. Playwright's headless shell draws the letterhead's small
  lines in another font when it prints: compare a PDF with the installed Chrome.
- Release, in this order: `templates:build --prod`, the emails worker (an older one would send the email without its file),
  the PDF worker (new `BROWSER` binding), then the site. No migration.

## Μητρώο σπουδαστών (the general register)

- The principal's «Γενικό Μητρώο» (one line per ΑΜ, 1 … N, in ΑΜ order) viewed and printed from the Μαθητολόγιο:
  «Έγγραφα Σχολής», group «Μητρώο», tab `mitroo` («Μητρώο σπουδαστών», every admin, `src/components/admin/register/`).
  Read-only, no migration. Route `PupilRegister.list` (`GET /pupil-register`, `lib/api/routes/pupilRegister.ts`): four
  queries (pupils, enrollments, instrument and teacher names), one row per pupil built by `buildRegisterRows`
  (`lib/pupils/register.ts`, client-safe, `tests/unit/pupilRegister.test.ts`). The whole register comes in one answer
  and the browser filters it (`filterRegister`).
- A row has the columns of the principal's Excel: ΑΜ, names, Όνομα Πατρός, Έτος Γέννησης, Διεύθυνση, «Ημ/νία
  Εγγραφής» (the first enrollment's date), «Τμήμα και τάξη εγγραφής» (the first year's departments and classes,
  «(Κατάταξη)» when placed), «Διδάσκων Καθηγητής» (the first year's teacher), e-mail, Τηλέφωνο, Παρατηρήσεις, plus
  «Φοίτηση» (each department's years and last class). Status: `active` (enrolled in the running school year or later),
  `stopped` («Διέκοψε»), `finished` (the last year was a department's last class: Ε' Έτος, Β' Ανωτέρα, the second
  diploma year; no degree is recorded anywhere, so the notes say «Τελευταία τάξη», never «Πτυχίο»), `left`, `none` (no
  enrollment). Notes: «Μετεγγραφή <έτος> από <σχολή>», «Διέκοψε μετά το <έτος>», «Τελευταία τάξη: …» (kept: a title may not be issued).
  Column «ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ» (`titles`, a default column, principal's wish): the titles of the `degrees` table, read by
  `PupilRegister.list` (one more query, `degrees` is only read), as «Πτυχίο Βυζαντινής 2026 (Αρ. 267)» / «Δίπλωμα Λαούτο 2026
  (Αρ. 268)» (`titleText`), several per pupil, oldest first. **Only a title with a number counts as issued**: a `degrees` row
  also exists for a title that was merely edited and may never be printed, and the number is what the school's book holds.
  Titles from before the platform are not in the table, so they do not show.
- Filters and columns live in the URL, the same for the tab and the print page (`q`, `am_from`, `am_to`, `year_from`,
  `year_to`, `dept` = `0` | `1` | `1:<instrument>` | `2` …, `status`, `cols`). With a department, the year range is the
  first year in that department. Pupils without ΑΜ, and pupils with an ΑΜ but no enrollment (status `none`, principal's decision: not printed), are listed apart
  under the table (`withoutAm`, `withoutEnrollment`) and never printed; `filterRegister` never returns them and «Χωρίς εγγραφή»
  is no status filter. Pupils who stopped stay in. `REGISTER_COLUMNS`: the defaults
  are the principal's columns without address, phone, e-mail and «Φοίτηση»; printed widths in mm (`columnWidths`:
  numbers and dates keep theirs, the text columns share the rest, each above its minimum).
- Printing: `/admin/mitroo/print?…` (`RegisterPrint.solid.tsx`, `register.css`): landscape A4 through the named page
  `register-landscape` (PrintLayout's `@page` stays portrait for the other documents); the letterhead and «ΓΕΝΙΚΟ ΜΗΤΡΩΟ
  ΣΠΟΥΔΑΣΤΩΝ» with the filters and the count on page 1, the table's header on every page, «Σελίδα X από Y» and the
  print date at the foot. The rows are measured once in a hidden copy of a page and split by `splitPages` (the whole
  register, about 60 pages, in a second or two), not page by page like the Πρακτικά.

## Πτυχία και Διπλώματα (titles of studies, «Βεβαίωση πτυχίου»)

- Tab «Πτυχία και Διπλώματα» (`?tab=ptyxia`, group «Τίτλοι σπουδών», `src/components/admin/degrees/`); migration 0023
  `degrees`; routes `Degrees.*` (`lib/api/routes/degrees.ts`); logic in `lib/documents/degrees.ts` (client-safe,
  unit-tested), fixed text in `degreesText.ts` (polytonic, from the principal's June 2026 titles and 2025 Word files).
- **The three documents are linked**: a title exists for every candidate (linked to a pupil) of the year's «Πρακτικά
  απολυτηρίων» (`exam_minutes` kind `final`): the Πρακτικό gives the kind (ΠΤΥΧΙΟ / ΔΙΠΛΩΜΑ), the grade (ΒΑΘΜΟΣ, blank
  until typed there), the committee (president first; the members are the rest minus the special teacher), the
  decision and the ministry's representative (genitive guessed, `representativeGenitive`); the pupil's «Δελτίο
  Υποψηφίου» (`buildSheet` + its `exam_sheets` overrides) gives the name, father (genitive by `maleGenitive`), birth
  year, gender, subject grades and the special teacher; the register gives the narrative (enrolled / placed with that
  year's `decision:` / transferred; the school's old name before 2022-2023). `buildDegree` recomputes it on every list;
  the title's own edits are `degrees.overrides` (only what differs), so a later change in the δελτίο or the πρακτικό
  reaches every untouched field. «Επαναφορά» keeps the number and the birth place. Βυζαντινή's «Πρακτικό» and
  «Θεωρητικό» (`parts`) default to the Πρακτικό's ΒΑΘΜΟΣ and are edited one by one (they may differ, principal's
  answer): `overrides.parts` holds `null` for a part as computed (`diffDegree` / `mergeDegree`).
- **Birth place** («ἐγεννήθη εἰς …», accusative, polytonic: «Λάρισαν», «Ἀμαρούσιον Ἀττικῆς»): a value typed on the
  title wins (always stored in its overrides); else the one typed on the pupil's other titles; else the Μαθητολόγιο's
  `pupils.birth_place` turned into the accusative by `birthPlaceAccusative` (`lib/documents/birthPlace.ts`, best
  effort: declines the name and an adjective before it, keeps a region in the genitive, a list of plural / neuter
  names, a polytonic value as typed; unit-tested). **«Ἀρ. τίτλου»** is one running number across all titles (`degrees.number`,
  unique): `Degrees.number` numbers the ticked titles in list order from a start (default: one above the highest; the
  first time the secretariat types the next number of its book), 409 when a number belongs to a title not chosen. The
  list order (principal's answer): Βυζαντινή first, then the instruments (by name), then the singing; a department's
  Πρακτικά by exam day and hour (`sortDegreeMinutes`); the route re-sorts the titles it gets by it (`degreeOrder`).
- Printing: `/admin/voithimata/ptyxia?year=&keys=` (`DegreePaper`: the titles' own letterhead, Βυζαντινή brown,
  Παραδοσιακή red, GFS Neohellenic from Google Fonts, the uncial «Anna Byzant»), options in the tab and the address:
  `letterhead=0` (pre-printed paper), `frame=0` (no double frame), `signatures=1` (scanned signatures and stamp;
  by default signed and stamped by hand, as the titles are). Letterhead and frame are on by default: the school prints
  everything on blank paper (one paper for Βυζαντινή, another for Παραδοσιακή; principal's answer). «Word» builds one
  .docx of the ticked titles in the browser (`degreeWord.ts`, the `docx` package, loaded on demand; fonts named, not
  embedded; the frame as a Word page border).
- «Βεβαίωση πτυχίου» (`?tab=ptyxiou&year=&title=<key>`, under «Βεβαιώσεις»): from the merged title and its Πρακτικό
  (`buildDegreeCertificate`), edited and printed like the other certificates (nothing stored; `kind: "degree"` in
  `certificatePrint.ts`).
- Release: apply migrations 0023 and 0027 remotely BEFORE deploying the site (every `Degrees.*` route reads the table;
  `Degrees.list` reads `pupils.birth_place`).

## Μαζικά email (campaigns from the admin panel)

- Admin page «Μαζικά email» (`/admin/emails`, every admin, `src/components/admin/emails/`; migrations 0020, 0021; routes
  `EmailCampaigns.*`; logic in `lib/campaigns/`): write an email (title, text, optional button, images, attachments), pick
  who gets it, have the assistant design it, send it. The campaign CLI stays for SMS and the templates with personal links.
- **Recipients** (`audience.ts`, SQL in `audience.server.ts`): groups that add up, each address once. `students` (school
  years, departments with class years, teachers, instruments: all on the same enrollment, empty = all; «χωρίς όσους έχουν
  ήδη εγγραφεί στο …»), `teachers` (current ones, by department or by name), `newsletter` (the whole list, or without the
  recently enrolled). Same rules as the CLI: only `confirmed = 1` subscriptions, never a teacher's or admin's address in a
  list group, nobody in `email_optouts` («Δεν λαμβάνουν ποτέ»). Addresses are matched in code, not with a join on LOWER().
- **The email**: the body uses the announcements' marks (`lib/announcements/format.ts`), rendered by `render.ts` into
  `shell.ts`, which is **generated** from the React Email layout: run `bun run campaign-shell` in `services/emailWorker`
  after changing the layout (a worker test fails otherwise). The panel's preview and the sent email are the same HTML.
  Images live under the public `emails/files/`, attachments (15 MB together, streamed into each request so the worker never copies them) under the private `emails/attachments/`.
- **Sending**: `send` takes the number the admin confirmed (409 if the audience changed) and freezes the HTML and one
  `email_campaign_recipients` row per address in one batch. The emails worker's every-minute cron
  (`services/emailWorker/src/campaignQueue.ts`) sends 35 a run, at most 900 in 24 hours. A row is claimed before MailerSend
  is called and only a certain refusal (429, account) puts it back: an unclear answer is `failed` and only an admin
  retries it, so nobody gets an email twice by itself. Unsubscribes and opt-outs are read again at send time. Five failures
  in a row or a refused account pause the campaign. Without the worker's send switch everything is a dry run
  (`dry_run = 1`, the page says so); preview refuses to send.
- **MailerSend's limits** (Hobby plan: 1,000 API requests a UTC day, every email is one; 5,000 emails per 30 days, more
  charged at $1.50 per 1,000): `services/emailWorker/src/mailLimits.ts` asks MailerSend itself (`/v1/api-quota`, free,
  every queue run; `/v1/analytics/date` «sent», at most every 10 minutes, cached in `mail_limits`), so every sender counts:
  the panel, the site's own emails, the campaign CLI. Campaigns never use the last `daily_reserve` requests of the day or
  the last `reserve` emails of the 30 days (kept for registrations and invites): the queue waits with `pause_reason`
  'daily' | 'period' and `not_before`, status still `sending`, and goes on by itself. The 30 days are counted from the
  plan's renewal day when it is set in the panel (`mail_limits.period_start`), otherwise the last 30 days, which are never
  fewer than MailerSend's own count. The CLI stops at the same room (default numbers). The panel: «Όρια αποστολής» card on
  the list (`MailLimits`, `EmailCampaigns.limits` → worker `POST /usage`; the plan's numbers by owner/sysadmin,
  `EmailCampaigns.saveLimits`, permission `mailLimits`), and the send estimate in the editor (`lib/campaigns/limits.ts`).
- **Designed emails** (`email_campaigns.design`, '' = plain text): a list of blocks (`lib/campaigns/design.ts`: hero, event
  card, box, steps, schedule, quote, image, button, …) that `designHtml.ts` draws with email-safe tables; never HTML from a
  model or a person. The weekday of an event card is computed. Once designed, the blocks are the email; `body` only waits for
  «Επιστροφή στο απλό κείμενο». `EmailBlocks` edits them, a click in the preview opens the block (`EmailPreview`: a
  same-origin frame without scripts). A new kind of block goes into `design.ts`, `designHtml.ts`, `z_Design`, `EmailBlocks`
  and the brief.
- **The assistant** («Διόρθωση και σχεδίαση», then a chat for small edits; `EmailAssistant`, `EmailCampaigns.design`,
  `design.server.ts`, worker `POST /design`): **DeepSeek V4.1 Flash** (`deepseek-flash`, owner's choice) on the school's
  DeepSeek account, secret `DEEPSEEK_API_KEY` of the emails worker; without it, or when DeepSeek fails, the same model on
  Cloudflare Workers AI (`AI` binding). Only the email's text and file names go out, never recipients. The brief and its
  worked examples are `services/emailWorker/src/designPrompt.ts`: to change how the emails look, change the examples first,
  then look at real answers. The first design thinks (low effort), an edit does not. A polytonic draft is proofread in a
  pass of its own, and the polytonic rules are sent only then (in the brief itself they made it write polytonic everywhere).
  The model makes mistakes: a first design that lost a number or link is asked for again, unknown links are dropped
  (`readDesign`), and every answer shows the changed facts (`changedFacts`) and words (`wordChanges`). Limits per UTC day in
  `email_review_usage`: 150 runs, 8,000 of Cloudflare's 10,000 free neurons. `checks.ts` finds wrong weekdays, a missing
  attachment or link, … without a model. A personal Claude subscription must not serve the staff's requests (Anthropic's
  terms).
- **Viber channels** (migration 0022, `lib/viber/`, routes `ViberChannels.*` and `EmailCampaigns.viberPost`; the cards
  `ViberChannels` on the list and `ViberPost` in an email): the same campaign posted to the school's **Viber Channels**.
  Viber has no API for group chats or Communities (owner's choice: channels); its Channels Post API is free. A channel is
  connected with the token its super admin copies from the channel's info, «Developer Tools» (Viber 17.7+): stored sealed
  (`lib/utilities/seal.server.ts`, key from SECRET; rotating SECRET means connecting again), never sent back. Connecting
  points the channel's webhook at production's `/api/viber/webhook` (public, only answers 200; Viber refuses posts before
  it is set), so connect after the site is deployed. A post is the pictures (one with the text as caption when it fits 768
  characters), then the text (Viber's own `*bold*` / `_italic_`, `lib/campaigns/viber.ts`, client-safe: the panel shows
  it), then the files, sent as the channel's super admin (`get_account_info` each time). Viber downloads media from the
  site: a picture that is not a JPEG of at most 1 MB gets a `<key>.viber.jpeg` copy, an attachment a public copy under
  `emails/files/` (deleted with the campaign's files). Posts go out at once, to drafts and sent campaigns alike, and are
  recorded in `viber_posts`; preview refuses, and a local run cannot post pictures or files (Viber cannot reach
  localhost).
- Local run: the emails worker with `--persist-to ../../.wrangler/state --test-scheduled`, then
  `GET :8788/__scheduled?cron=*+*+*+*+*`. Restart the site's dev server when the worker reloads (the binding goes stale).
- Release: apply 0020, 0021, 0022 and 0026 remotely, copy the addresses of `campaign-blocklist.json` into `email_optouts`, deploy the emails
  worker, then the site.

## Αναδιαβάθμιση διδασκόντων (teacher upgrade to Καθηγητής)

- The principal's request: a Δάσκαλος or Επιμελητής (`teachers.title` 1 / 2) who completes five school years of teaching
  is upgraded to Καθηγητής by the ministry, on the school's letter. **Βυζαντινή only** (`UPGRADE_DEPARTMENTS`): the teachers
  of Παραδοσιακή are «Καθηγητὲς Παραδοσιακῆς Μουσικῆς», neither the rule nor the Δάσκαλος wording applies (principal,
  December 2026); the tab says so. Tab «Αναδιαβάθμιση διδασκόντων» of «Έγγραφα Σχολής»
  (`/admin/documents?tab=anavathmisi`, group «Διδάσκοντες», every admin, `src/components/admin/teacherUpgrade/`); migration
  0024 `teacher_ranks`; routes `TeacherRanks.*` (`lib/api/routes/teacherRanks.ts`); pure logic `lib/teachers/upgrade.ts`
  (client-safe, `tests/unit/teacherUpgrade.test.ts`).
- **The years come from the register**: per department (today only Βυζαντινή), the school years a current teacher had
  pupils (`pupil_enrollments.teacher_id`); the completed ones (before the running school year) count, the running one counts
  once it ends. The list shows them (years without pupils between two years with are marked), highlights five or more
  («συμπληρώνει πενταετία», four plus the running year: «κλείνει με το …»): only a hint, the secretariat decides. Επιμελητής
  years count too (the principal's letters do so).
- **What the register cannot know** is `teacher_ranks` (one row per teacher, music type, approval and rank: `from_year`, the
  ministry `decision`), edited in «Βαθμίδες» (`TeacherRanks.save`, which also sets the rank today, `teachers.title`).
  **Approvals (`track`, migration 0029)**: a teacher approved separately for several degrees («είχε 3 πτυχία»: the January
  2026 letter names one teacher in β–γ as Δάσκαλος from 2019-2020 by one decision and in δ from 2020-2021 by another) has
  one rank history per track («Προσθήκη πτυχίου», at most 3, `track_label` a note for the secretariat, never printed); the
  letter names him once per track, each with the department's years from that track's first rank (the register cannot
  tell a degree's pupils apart). `save` renumbers the tracks 0, 1, …; `promote` adds the Καθηγητής rank to every track. Every completed
  year belongs to the latest rank started by then; years before the first stored rank and years as Καθηγητής stay out of the
  letter; without stored ranks the rank today covers every year with a blank decision (a warning says so).
- **The letter** (`buildUpgradeLetter`, as the principal's letters of 2026): protocol number and date, the ministry's address
  block, one lettered paragraph (α., β., … στ., ζ.) per teacher, teachers with the same years, ranks and decisions in one
  paragraph, one teacher in the singular (the paragraph opens with «Διὰ τοῦ παρόντος …»), gendered ranks, names through
  `toPolytonic`, `**bold**` as in the certificates. Nothing is ticked by default; the text is corrected in the editor and
  handed to the print page (`/admin/voithimata/anavathmisi?doc=`, `upgradePrint.ts`, like the certificates); nothing of the
  letter is stored. Signed with the certificates' `SignOff` (principal and stamp from «Υπογραφές και αποφάσεις»).
- **After the approval**: «Ορισμός ως Καθηγητές» (`TeacherRanks.promote`) sets `teachers.title = 0` and stores the Καθηγητής
  rank (school year, decision) for the picked teachers in one batch. Undo: «Βαθμίδες» → «Τίτλος σήμερα» and untick the rank.
- Release: apply 0024 and 0029 remotely BEFORE deploying the site (`TeacherRanks.*` read the table and its `track` columns).

## Οδηγίες χρήσης (user guides in the admin panel)

- Page «Οδηγίες» (`/admin/odigies`, every admin, second item of the nav): step-by-step guides for a secretary who has
  never used the platform, one per `?guide=` (`eggrafes` Α «Εγγραφές και Μαθητολόγιο», `katataktiries` Β1 «Κατατακτήριες
  εξετάσεις», `apolytiries` Β2 «Απολυτήριες εξετάσεις»), `#<section>` scrolls to a section. Each guide prints on its own
  («Εκτύπωση οδηγού»: clean A4, no dashboard; print CSS in `GuidesPage.solid.tsx`). Every «Έγγραφα Σχολής» tab links to
  its section («Οδηγίες για αυτή τη σελίδα», `DOCUMENT_TAB_GUIDES`).
- The content is data: `lib/content/adminGuides.ts` (sections of blocks: `p`, `h3`, `steps`, `list`, `note` with tone
  tip / check / warning / undo, `timeline`, `checklist`, `faq`, `draft`; marks `**bold**`, `[label](/admin/…)`; text in
  «…» shows in semibold), drawn by `src/components/admin/guides/`. `tests/unit/adminGuides.test.ts` checks ids, «» pairs,
  that every link opens a real admin page / guide section / documents tab, and the no-em-dash rule.
- **When a feature's screens change (a label, a button, a step, a new tab or field), update its guide in the same
  change**, and its `updated` date. Labels in «…» are copied from the screen; monotonic Greek, plain words; invented names
  only (never a real pupil, teacher or number). A section still to be written is a `draft` block plus a
  `// ΣΥΜΠΛΗΡΩΝΕΤΑΙ: …` comment; text to re-check after a feature lands carries `// ΣΥΜΠΛΗΡΩΝΕΤΑΙ (έλεγχος): …`.

## Admin authentication (sign-in, sessions, providers)

Migration `0008_auth_identities_sessions.sql`; code in `lib/auth/` (server-only
except `oauth.client.ts`) and `lib/api/routes/authentication.ts`.

- **Sessions** (`lib/auth/sessions.ts`): one `sys_user_sessions` row per
  device; the HttpOnly `session_id` cookie holds a random token and the table
  stores only its **SHA-256** (`id`). Signing in on a second device never
  signs the first out; logout ends only the current device; signing in again
  in the same browser ends the session its old cookie held (`startSession`). A per-isolate
  cache (60 s) keeps lookups cheap — a revoked session dies everywhere within
  that window. `sys_users` no longer has `session_id`/`session_exp_date`;
  routes get the admin with `currentSession(cookies)` (`middleware/authenticate.ts`),
  never by querying a session column.
- **Passwords** (`lib/auth/passwords.ts`): PBKDF2-SHA256, format
  `pbkdf2$<iterations>$<salt>$<hash>` (workerd caps iterations at 100 000).
  Legacy `<sha256>:<salt>` hashes (SHA-256 over password + `SECRET` + salt)
  still verify and are re-hashed on the next sign-in — **do not rotate
  `SECRET` until every admin has signed in once** after 0008, or their legacy
  hashes stop verifying. `password = ''` means "no password"
  (provider-only admin). New passwords: ≥ 8 chars (`z_NewPassword`).
- **Providers** (`lib/auth/providers.ts`, on `arctic`): Google, Apple,
  Microsoft — each enabled only when its env vars are set (`types/env.ts`).
  Accounts are matched on `sys_user_identities (provider, subject)`, never on
  the email the provider reports (Microsoft's `email` is unverified; Apple may
  give a private-relay address). The only email match left is the one-time
  adoption of **pre-0008 Google admins** (`sys_users.google_email_match = 1`,
  verified Google email); connecting or disconnecting Google clears it.
  Signing up on an invite needs a provider that vouches for the email
  (`verifiesEmail` + `emailVerified`): Microsoft is refused there (password
  or Google instead) and hidden on the signup page (`signupProviders`).
- **OAuth flow**: `Authentication.oauthStart` (`intent`: `login` | `signup`
  with an invite `link` | `link` = connect to the signed-in admin) sets the
  HMAC-signed `oauth_flow` cookie (`lib/auth/oauthFlow.ts`; carries state,
  PKCE verifier, admin id, redirect) → provider →
  `src/pages/oauth2callback/[...provider].astro` (`/oauth2callback` for
  Google — the URI registered in Google Cloud — `/oauth2callback/<id>` for the
  others) → in-process `Authentication.oauthCallback` (`dispatchAPI` in
  `useAPI.server.ts` forwards its `Set-Cookie`). The page continues with a
  script, not a 302: the session cookie is `SameSite=Strict` and would not be
  sent on a redirect chain that started on the provider's site. Apple returns
  with a **cross-site form POST**, so Astro's `security.checkOrigin` is off and
  `src/middleware.ts` (`lib/utilities/originCheck.ts`) applies the same rule
  with that one path exempted; Apple's flow cookie is `SameSite=None; Secure`.
- **«Ο λογαριασμός μου»** (`/admin/account`, `AccountPage.solid.tsx`): connect /
  disconnect providers (the last way in cannot be removed; only providers
  enabled in that environment count), set or change the
  password (only the new one, twice — the current password is never asked or
  shown, by owner decision), list and sign out devices. A password change signs out every other device and kills pending reset links. The signed-in admin
  in the UI comes from `Authentication.me` (`src/components/admin/currentUser.ts`),
  not `localStorage` (the old `sys_user` key is removed on sight).
- **Ended sessions** (`lib/auth/sessionExpiry.client.ts`): any 401 in the
  dashboard (`apiCall`, `lib/pdf.client.ts`) and a re-check whenever the tab
  becomes visible again (`AdminLayout`) send the admin to
  `/login?redirect_url=…&expired=1` («Η συνεδρία σας έληξε»), and back to the
  same page after signing in. `admin/[...slug].astro` adds `expired=1` when a
  stale cookie is present.
- **«Ξεχάσατε τον κωδικό;»** (`/login/forgot` → email →
  `/login/reset/<token>`): `Authentication.requestPasswordReset` (same answer
  whether or not the email is an admin; rate-limited), `validatePasswordReset`,
  `resetPassword` (one-time: `DELETE … RETURNING`; signs every device out and
  this one in). Links last 1 hour; `sys_user_password_resets` stores only the
  token's SHA-256 (0008). Email template `sysuser_password_reset.html`
  (`services/emailWorker/render/emails/SysuserPasswordReset.tsx`) — **publish it
  with `bun run templates:build --prod` before deploying**, or reset emails fail
  (the page still answers the generic message; the error is logged).
- **Admin invites** (`SysUsers.createRegisterLink`, «Διαχειριστές»): a 24-hour
  link bound to the invited email, used up on signup. **The link goes only to
  the invited inbox**: `createRegisterLink` / `resendInvite` answer it only
  outside production (`isProduction()`; the API tests and e2e read it there),
  so no admin can take over someone else's invite. `sys_user_register_links`
  (recreated in 0008) stores only the link's **SHA-256** (`id`) plus `email`,
  `invited_by`, `created_at`, `expires_at`; one pending invite per email (a new
  invite replaces the old link). «Εκκρεμείς προσκλήσεις» under the admins table
  (shown only while some exist): `SysUsers.getInvites` (unexpired, never the
  link), `resendInvite` (new link + another 24 h; the old link dies) and
  `revokeInvite` (by email) — open to every admin, like inviting. Invites sent
  before 0008 are dropped by the migration: re-send them after deploying.
- **Roles** (`lib/auth/roles.ts`, client-safe; `sys_users.role` in 0008):
  `sysadmin` (the maintainer) · `owner` (the school's owner) · `secretary`
  (the secretariat). `PERMISSIONS` lists the only restricted features —
  `queryLogs` (sysadmin), `feeCatalog`, `activityLog`, `deleteAdmins`, `googleContacts` and `mailLimits`
  (sysadmin + owner),
  `manageRoles` (sysadmin); **everything else is open to every signed-in
  admin**, the «Αντίγραφο ασφαλείας» in the settings included (owner's decision, 2026-12-21; `SettingsBackup.*`):
  every admin downloads the whole backup, every table (password hashes included) and every stored file, private
  ones too; each database copy is in the activity log. A new table or storage prefix needs no change there: the dump
  reads `sqlite_master` and the file list is the whole bucket (`tests/unit/sqlDump.test.ts` dumps and restores every
  migration's tables); a file that still fails after three tries is named in the .zip's `missing-files.txt`.
  Routes enforce them with `requirePermission("…")` after
  `authenticateMiddleware`; the UI reads `Authentication.me().permissions` to
  hide what an admin cannot use (`restricted(...)` in `AdminRouter` for typed
  URLs). Every new account (invite, password or provider signup) is a
  `secretary`; roles change only through `SysUsers.setRole` (sysadmin, never
  one's own role). Only a sysadmin may delete a sysadmin and at least one
  always remains. The role is cached with the session (60 s per isolate).
  To add a restricted feature: a `PERMISSIONS` entry + `requirePermission` on
  its routes + a `permissions.<name>` check in the UI.
- **Activity log** («Ιστορικό ενεργειών», `/admin/activity`, sysadmin + owner):
  `APIServer.afterWrite` (installed by the registry, which also sets each
  route's `endpoint` key) calls `lib/activity/record.server.ts` after every
  successful non-GET request; only endpoints listed in
  `lib/activity/labels.ts` (`ACTIVITY_LABELS`, Greek labels) by a signed-in
  admin are written to `sys_activity` (0008) with the admin's email, the label
  and a short target summary (ids, a title/name — never passwords or whole
  bodies). Rows are kept 2 years. **Adding a route that changes data? Add it
  to `ACTIVITY_LABELS`** (`tests/unit/activity.test.ts` checks every entry is
  a real non-GET route). Routes: `Activity.list` (cursor + admin/category
  filters), `Activity.admins`. `query_logs` stays the raw SQL trace (sysadmin).
- **«Σφάλματα»** (`/admin/errors`, sysadmin; docs/ERROR_ALERTING.md): every
  5xx the API answers (and a failed `afterWrite`) reaches
  `APIServer.onServerError` → `lib/errors/record.server.ts` → `sys_errors`
  (0008; one row per distinct error, counted; messages scrubbed by
  `lib/errors/describe.ts` — never bodies, cookies or query strings); crashed
  pages are recorded by `src/middleware.ts`. The emails worker's cron
  (`*/15`, `services/emailWorker/src/errorDigest.ts`, its own `DB` binding to
  production `byzantini-db`) emails the **sysadmins** what is new, marks it
  notified and prunes rows after 90 days. `GET /api/health` (public) is for the
  external uptime monitor. Routes: `Errors.list`/`Errors.delete`, `Health.get`.
- **«Επαφές Google»** (`/admin/contacts`, sysadmin + owner; migration 0011,
  `lib/contacts/`, routes `GoogleContacts.*`): keeps the contacts of the school's
  Google account (the secretariat's phone) in sync with the Μαθητολόγιο and the
  teachers through the People API — replaces the yearly `.vcf` imports. One
  contact per **phone number** (siblings on one number = one contact; a teacher's
  number is named after the teacher), labels «Σχολή · …», a `clientData` key so
  re-runs update instead of duplicating; numbers on more than 3 pupils (and no
  teacher) are left out and reported. An earlier card taken over («adopted»: it
  holds only that number's numbers, or is named after a person on it) keeps what
  it held of its own (other numbers, emails, note; recorded in `clientData`
  `byz_own_*`), a card with a number that does not parse is never taken over, and
  a card holding anything of its own is never deleted («Δεν διαγράφονται»). The pure plan is `lib/contacts/plan.ts`
  (unit-tested); `GoogleContacts.connect` starts an OAuth round trip with intent
  `contacts` (same `/oauth2callback`, `contacts` scope, offline) and the refresh
  token is stored AES-GCM-encrypted (key from `SECRET` — rotating it means
  reconnecting). `preview` writes nothing; `apply` re-checks the plan hash, backs
  every contact up to R2 (`contacts_backups/`, not public), then writes. While the
  Google consent screen is in "Testing" Google expires the token after 7 days.
- **Provider setup** (secrets in `.env` for dev, `wrangler secret put` for
  production; redirect URIs `https://<host>/oauth2callback[/<id>]`):
  `GOOGLE_CLIENT_ID/SECRET`; `APPLE_CLIENT_ID` (Services ID), `APPLE_TEAM_ID`,
  `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the `.p8` PEM; Apple needs a paid
  developer account and does not accept `localhost` redirect URIs);
  `MICROSOFT_CLIENT_ID/SECRET` (+ optional `MICROSOFT_TENANT`, default
  `common`).

## Public sub-pages and SEO

- **URLs end with a slash.** Every public HTML page's canonical form is
  `/path/` (`Links.astro` normalises canonical/`og:url`); `src/middleware.ts`
  301s GET/HEAD page requests without it (`lib/utilities/trailingSlash.ts` —
  not `/api`, `/admin`, `/login`, `/oauth2callback`, `/unsubscribe` or paths
  with a file extension). Prerendered pages get Cloudflare's own 307. Write
  internal links with the slash. Old announcement URLs (e.g. with commas) 301
  to `announcementPath` (`lib/utilities/announcementUrl.ts`).
- **Sitemaps are the dynamic routes only** (`src/pages/sitemap-*.xml.ts`,
  helpers `lib/utilities/sitemap.ts`): `sitemap-0.xml` lists the static pages,
  the course pages and guides, one URL per visible teacher and per study
  centre; announcements have their own. A new public page goes into
  `PUBLIC_PAGES` there. `lastmod` only where a real date exists.
- **Sub-pages** (shared parts in `src/components/subpages/`, one data loader
  `directory.ts`): `/kathigites/<slug>/` (teacher: short bio, subjects, study
  centres, colleagues; `ProfilePage`), `/spoudastiria/<slug>/` (study centre;
  `Place`), `/mathimata/` + `/mathimata/<course>/` (departments; `Course`,
  `FAQPage`), `/odigoi/` + `/odigoi/<slug>/` (prerendered guides; `Article`).
  Slugs are Greek→Latin from the name (`lib/utilities/slug.ts`; a repeated
  name gets `-<id>`), never stored — renaming a teacher or centre changes its
  URL. `/spoudastiria/[slug].astro` also receives the centres' photos
  (`/spoudastiria/<file>`) and hands them back to the bucket catch-all.
- **Teacher bios** (`teachers.bio`, migration 0009; admin field «Σύντομο
  βιογραφικό»): 150–200 words of professional facts only — never the whole CV
  and nothing personal (owner's privacy rule). The CV PDFs answer with
  `Link: <…/kathigites/<slug>/>; rel="canonical"` (`lib/bucket/cvCanonical.ts`).
  Initial bios: `scripts/data/teacherBios.json` + `scripts/teacherBios.ts`.
  **A new teacher needs a bio? Follow `docs/TEACHER_BIOS.md`** (rules, style,
  steps; `--only <id>`, production SQL only fills an empty bio).
- **The course pages and guides are drafts — preview only** until the school
  signs off the copy (`docs/SEO_CONTENT_REVIEW.md`): `draftPagesEnabled()`
  (`lib/content/drafts.server.ts`) is true in local dev and on the preview
  worker (`scripts/cf.ts deploy:preview` sets the var `DRAFT_PAGES=1`), false in
  production. Preview and production deploy the **same build**, so the gate is
  runtime: those pages are server-rendered and answer 404 in production
  (`noindex` + a «Πρόχειρη σελίδα» banner on preview), and every link to them
  checks it — the department pills
  (`departmentHref`, else the `/kathigites/#<τμήμα>` tab), the sitemap entries;
  the prerendered homepage cards and `public/llms.txt` leave them out, and the
  navbar has no «Μαθήματα» item at all, not even on preview. To publish: remove
  the gate and its uses, re-add the llms.txt entries and the navbar item
  (kept as a comment in `Navbar.astro`).
- **Editorial copy** for the course pages and guides lives in
  `lib/content/courses.ts` / `guides.ts` (shapes in `types.ts`; inline marks
  `**bold**` and `[label](/path/)` only, rendered by `lib/content/inline.ts`).
  School-specific claims are listed for the school to verify in
  `docs/SEO_CONTENT_REVIEW.md` — keep it in step when the copy changes.
- **Announcement text** (`announcements.content`) is a line-based Markdown subset —
  one block per line: `## ` heading, `- ` / `1. ` lists, `**bold**`, `*italic*`,
  `[label](https://…)`, bare URLs/emails auto-linked — rendered to escaped HTML by
  `lib/announcements/format.ts` (client-safe; also `announcementExcerpt`/`PlainText` for
  excerpts and meta) and styled by `.announcement-text` in `global.css`. The admin
  «Περιεχόμενο» field is `AnnouncementTextEditor.solid.tsx` (toolbar + preview, edits in
  `lib/announcements/editing.ts`). Content is stored as typed — the routes no longer wrap
  URLs in `<a>` (old rows that have them still render). The one-off reformat of the
  pre-format announcements is `scripts/announcementsFormat.ts` (+ `scripts/data/announcementsFormatted.json`;
  dry run / `--apply` local / `--remote-sql <file>` for the owner).

## Env, storage and external services

- Server-side env comes from the `cloudflare:workers` env module
  (`lib/env/runtime.ts` bridge) — never ad-hoc globals. Vars and secrets are
  read with `getEnv()` (`lib/env/env.ts`): `import.meta.env` merged **once**
  (memoised, frozen) with the runtime env, runtime wins, values are **not
  coerced** (strings stay strings). Bindings (`DB`, `S3_BUCKET`,
  `EMAIL_SERVICE`, ...) come from `runtimeEnv` / the handler `env`. **Site dev values live in `.env`** (gitignored, auto-loaded by
  Bun/Vite): `SECRET`, `GOOGLE_CLIENT_ID/SECRET` (+ optional `APPLE_*`,
  `MICROSOFT_*` — see Admin authentication), `GOOGLE_MAPS_KEY`,
  `AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN`, `PDF_SERVICE_AUTH_TOKEN`.
  The public-route rate limiter (`lib/api/routes/middleware/rateLimit.ts`) skips
  loopback clients, so local dev and `bun run test` are never throttled; set
  `RATE_LIMIT_LOCAL=1` in `.env` only when testing the limiter itself.
  Production runtime secrets stay **Cloudflare secrets** (`wrangler secret
  put`, never in files). The site has **no `.dev.vars`**; pure-wrangler
  services (pdfWorker/emailWorker dev) still keep theirs.
- `VITE_`/`PUBLIC_` client vars come from Vite-native `.env` files
  (gitignored; `.env` for dev, `.env.production` for builds). `.env.production`
  also mirrors the prod token pairs for archival/recovery — only
  `VITE_`/`PUBLIC_` keys are ever inlined client-side; non-prefixed keys are
  NOT inlined into the worker (runtime reads them from the CF secret).
- Who may do what is decided by **roles** (`sys_users.role`, see Admin
  authentication), never by comparing emails. The old `@env/ownerEmail` /
  `VITE_OWNER_EMAIL` is gone (the variable may stay in `.env`; nothing reads it).
- Storage goes through `Bucket` (`lib/bucket/index.ts`) — always the R2
  binding `S3_BUCKET`: real R2 in production, miniflare-emulated locally
  (`.wrangler/state/v3/r2`). Dev data comes from `bun run replicate:bucket`,
  which wipes the local store and seeds it from production (D1-style) plus a
  `bucket/YY-MM-DD/` archive; restart the dev server after replicating.
  Never access the binding directly in route code. `Bucket` methods are
  context-free (`Bucket.put(data, key, type)`); `list` paginates past 1000
  keys; `move` copies first, deletes the source only after, keeps the source's
  metadata and is a no-op onto the same key.
- **Public files** (`src/pages/[...slug].ts`, rules in `lib/bucket/publicFiles.ts`):
  the catch-all serves only bucket-root files and `PUBLIC_BUCKET_PREFIXES`
  (`anakoinoseis/images/`, `kathigites/`, `spoudastiria/`, `choir/`,
  `emails/files/`, `forms/`) — `html_templates/` / `pdf_templates/` and anything new are
  404 until added there. Stored Content-Type + `nosniff`; only raster images,
  PDFs and fonts inline, everything else a sandboxed attachment, except an HTML page
  put by hand in `forms/` (`wrangler r2 object put … --content-type "text/html; charset=utf-8"`,
  a link to share where a file cannot go, e.g. Viber): it opens in the browser inside a
  sandbox without `allow-same-origin` (`FORM_PAGE_CSP`: no cookies, storage or API of the
  site), never cached or indexed; delete it once it is done. Admin uploads
  accept JPEG/PNG/WebP/GIF (+ PDF for CVs) up to 10 MB — no SVG.
- **Security headers** (`lib/utilities/securityHeaders.ts`, applied in
  `src/middleware.ts`; prerendered pages get the same from `public/_headers`,
  kept in sync by `tests/unit/securityHeaders.test.ts`): nosniff,
  Referrer-Policy, Permissions-Policy, frame protection and HSTS everywhere;
  an enforced CSP on `/admin`, `/login`, `/oauth2callback` that lists exactly
  what they load (jsDelivr, cdnjs, Google Fonts, Cloudflare analytics,
  https avatars, blob:/data:). **Loading something new from another origin in
  the dashboard? Add it to `STRICT_CSP`** (and regenerate `public/_headers`'
  `/login/*` line) — otherwise the browser blocks it. Headers a route sets
  itself win.
- JSON inside an inline `<script>` (JSON-LD, page data) goes through
  `jsonForScript` (`lib/utilities/safeJson.ts`), never bare `JSON.stringify`.
- **Worker↔worker calls go through service bindings, never HTTP URLs**: the
  site's `wrangler.jsonc` declares `EMAIL_SERVICE` (`byzantini-website-emails`)
  and `PDF_SERVICE` (`byzantini-website-pdf-gen`) at top level and under each
  named environment. Handlers reach them via the handler `env` (runtimeEnv)
  as `Fetcher`s: `lib/api/routes/emailService.ts` (`sendAutomatedEmail`) and
  `lib/api/routes/pdf.ts` (`Pdf.generate`, proxies `POST /api/pdf` to the PDF
  worker). Local secrets: `AUTOMATED_EMAILS_SERVICE_AUTH_TOKEN` (emails worker
  body token) and `PDF_SERVICE_AUTH_TOKEN` (PDF worker bearer token) — each
  must match the corresponding worker's `SERVICE_AUTH_TOKEN`. Do not reintroduce
  service URLs or shared-token secrets in code.
- PDF generation is delegated to the Cloudflare Worker `byzantini-website-pdf-gen`
  (`services/pdfWorker`; templates+font bundled in its assets). The browser
  client `lib/pdf.client.ts` posts to the site's `Pdf.generate` route
  (`POST /api/pdf`, session-cookie authenticated), which proxies through the
  `PDF_SERVICE` binding with `Authorization: Bearer <PDF_SERVICE_AUTH_TOKEN>`.
  The old Docker/Cloud Run service and direct browser→worker URL are retired
  and must not be referenced.
- Image thumbnails (announcements) are generated in-process on the Cloudflare
  Images binding (`IMAGES` in `wrangler.jsonc`) via `lib/images.ts`
  (`compressImageForThumb`) — the old `services/imageCompression`
  Docker/Cloud Run service is deleted and must not be referenced.

## Secrets policy (hard rules)

- `.dev.vars`, `.env`, `.env.production`, `tests/.env.test`,
  `email/credentials.json` and any `**/.env*` are gitignored and must NEVER
  be: committed, copied into source files, or have their values printed into
  diffs/logs/chats.
- Never write real credentials or tokens into code, tests or docs. Use env
  vars / placeholders.
- If you see a credential that was committed historically, flag it for the
  owner to rotate — do not "fix" it silently in the same commit.

## Coding conventions

- TypeScript: **two pinned compilers**. `typescript` 6.0.3 stays the package
  every tool imports (`@astrojs/check` → `bun run astro-check`, editors'
  tsserver), because TS 7 ships no classic JS API. `typescript7`
  (`npm:typescript@7.0.2`, the Go-native compiler) only runs the CLI checks:
  `bun run typecheck` and the workers' `typecheck`/`typecheck:cli` call
  `node_modules/typescript7/bin/tsc` **by path** (both packages declare a
  `tsc` bin; `node_modules/.bin/tsc` is TS 6). Each worker has its own
  `typescript7` devDependency. Config extends `astro/tsconfigs/strict`, `noEmit`;
  keep it TS 7-valid (no `baseUrl`, relative `paths`). Keep path aliases from `tsconfig.json`
  (`@routes/*` → `lib/routes/*`, `@utilities/*`, `@hooks/*`, `@env/*`,
  `@bucket/*`, `@lib/*`, `@_types/*`, `@components/*`, `@layouts/*`,
  `@pages/*`). `baseUrl` is gone (deprecated in TS 6, non-functional in TS 7)
  — `paths` targets are relative (`./lib/...`). Prefer `@utilities/*`/`@lib/*`
  over relative imports inside `lib/`.

### TypeScript 6/7 gotchas (do not "fix" these back)

- `types/helpers.ts` `IsAny` uses the function-variance form; the classic
  `0 extends 1 & T ? true : false` mis-evaluates when `T` is a generic
  parameter instantiated with `any` under TS 6 and silently breaks every
  `EndpointRoute<any, any>` / `AnyEndpoint` check (mass error cascade).
- Solid ref variables use definite assignment (`let el!: HTMLDivElement`)
  because TS 6 narrows closure captures; a `let x: T | undefined = undefined`
  ref becomes `never` inside `onMount` callbacks.
- `astro` no longer exports `ComponentInstance` (Astro 5) — use
  `astroHTML.JSX.Element` (see `src/components/other/Popup.astro`).
- Formatting: tabs, print width 160, `bracketSameLine` (`.prettierrc`);
  `.editorconfig` requires tab indentation and UTF-8. **Caveat:** the existing
  codebase is not fully prettier-formatted and `src/pages/kathigites/index.astro`
  currently fails the astro prettier plugin's parser (`< />` empty tag) — do
  NOT run `bun run format` repo-wide as part of a change; instead format only
  the files you touch (`bunx prettier --write <files>`).
- **Always do a format pass before committing**: run prettier on the files
  the commit changes, e.g.
  `bunx prettier --write $(git diff --cached --name-only --diff-filter=ACMR -- '*.ts' '*.tsx' '*.astro' '*.mjs' '*.css' '*.json')`,
  then re-stage them. Markdown docs are not prettier-formatted — leave them
  out. Skip a file only if prettier can't parse it (e.g.
  `src/pages/kathigites/index.astro`) and say so.
- Do not touch `dist/`, `.astro/`, `.cache/`, `.wrangler/` — generated.
- User-facing text is Greek — preserve existing Greek labels and wording; add
  Greek for new UI strings, do not translate existing ones.
- **No em dashes (—) in text people read** (owner's rule): website pages, the admin
  dashboard, error and toast messages, emails (React Email templates and
  `text_templates`), SMS, `public/llms*.txt`, alt/title texts. Write a comma, a colon,
  parentheses or a full stop instead, and `-` for an empty value. Code comments and
  docs are not covered.
- **Pupils are of every age: never «οικογένεια» / «οικογένειες»** for the people who
  register or write to the school (owner's rule, 2026-12-09): write «ο μαθητής», «ο
  ενδιαφερόμενος», «όποιος γράφεται», and «γονέας ή κηδεμόνας» only where the text is about
  a minor (the registration form, the privacy policy). The email assistant's brief says the
  same (`designPrompt.ts`, `AUDIENCE` in `lib/campaigns/design.server.ts`).
- Solid components use `.solid.tsx`, Astro components use `.astro`.
- **Date fields** (`type: "date"` → `src/components/input/DateInput.solid.tsx`)
  are a ηη/μμ/εεεε text field (auto slashes, impossible dates refused through
  `setCustomValidity`) plus a calendar button that opens the browser's own
  picker on a hidden `<input type="date">`; read them with
  `ExtendedFormData.date()`. Helpers in `lib/utilities/forms.ts`. Never a bare
  visible `<input type="date">` (it shows the browser's locale order, mm/dd in
  an English browser) and never a datepicker library (air-datepicker is gone).
  Two looks: used on its own (`<DateInput>`, or `DateField` of
  `voithimata/CertificateEditor.solid.tsx` for a yyyy-mm-dd value) it is the
  dashboard's flat token field, calendar button inside on the right, as wide
  as its container: wrap it in the `<label>` with its text, size it with the
  container (`class` on the field's box for a width in a flex row, `ariaLabel`
  when no label wraps it); `Input` (`type: "date"`, modals and the public form)
  renders `variant="form"`, the shared `input/*` look.
- **Dashboard height and scrolling**: the window never scrolls in `/admin`. `<main>` (`AdminNav.solid.tsx`) is the room the
  nav leaves and clips; each page is `h-full` with its own `overflow-y-auto` (`PanelPage`, `Table`, …). Never size a page
  or table with `vh`/`dvh` guesses: use `h-full`, flex/grid and `min-h-0`. Scrollers are positioning parents (rule in
  `AdminLayout.astro`), because an `sr-only` (absolute) element that hangs from outside its scroller stretches the document.
- **Dashboard colours are tokens** (`src/styles/global.css` `@theme`, dark values
  in the `.dark` block below it): `bg-page`, `bg-surface`, `bg-surface-muted`,
  `bg-surface-sunken`, `text-ink`, `text-ink-muted`, `border-line`, `bg-brand` /
  `text-brand-ink` / `bg-brand-hover`, `bg-accent-soft`, `text-accent-ink`
  (brand red as text/icon/outline — pale in dark), `shadow-shade`, `text-danger`.
  Use them in admin UI instead of `bg-white dark:bg-dark`-style pairs or new hex
  values: one class, both themes. Everything under `src/components/admin` is on
  them (`bg-white` is gone from the admin; `AdminLayout`'s old
  `html.dark .bg-white` patch is deleted — a new `bg-white` would now stay white
  in dark mode). Left on their own `dark:` pairs on purpose: status colours
  (green/amber/blue/sky/violet toasts, badges, notes), the modal backdrop, the
  admin sidebar (`AdminNav`), and the shared `input/*` controls, whose light look
  must stay identical on the public form (only their surface uses `bg-surface`).
  Anything that must stay white in both themes (brand logos) is plain `bg-white`
  (nothing repaints it any more).
- **Tailwind classes are canonical**: write what IntelliSense suggests
  (`h-dvh`, `z-1000`, `bg-linear-to-r`, `p-0.75`, `mask-contain`, `important!`
  at the end) rather than arbitrary values (`h-[100dvh]`, `z-[1000]`, …) — both
  compile to the same CSS. Its `cssConflict` warnings on `dark:`/`group-*` pairs
  (`bg-red-100 dark:bg-dark`) are false positives: selector variants don't
  conflict.
- **Icons are the project's own inline-SVG set** (Font Awesome is gone):
  `lib/icons.ts` (`ICONS`: name → 24×24 markup, one stroke, `currentColor`;
  typed `IconName`, so a typo fails `typecheck`) rendered by
  `<Icon name="…" />` — `src/components/other/Icon.solid.tsx` / `Icon.astro`
  (decorative by default, `title` → `role="img"`; `spin` for spinners;
  `size` defaults to `1em`, so `text-*` sizes it like a glyph). Hand-built DOM
  uses `createIcon(name, { class })`. Icon props in data are `IconName`
  (input `icon`, `ActionIcon`, nav links, `Panel` cards). The base `.icon`
  rule (inline-block, content-box, text-like `vertical-align`) is in
  `global.css`'s base layer, so `hidden`/`flex`/`size-*` utilities win. Need
  a new glyph? Draw it on the same grid in `lib/icons.ts` (no third-party
  icon paths except CC0 brand marks); never reintroduce an icon font.

## Tests

- Test files: `tests/api/*.test.ts` (need the dev server) and
  `tests/unit/*.test.ts` (no server); helpers in `tests/testHelpers.ts`
  (`useTestAPI(...)`, `testEnv`) and `tests/rawAPI.ts` (anonymous raw requests
  for 401/404/405/malformed-input tests). Response-shape assertions are zod:
  `expectBody(json, schema)` takes the schemas from `lib/api/schemas.ts`
  (test-local `z.object(...)` only for narrower shapes).
- Tests require `tests/.env.test` (`VITE_URL`, `TEST_EMAIL`, `TEST_PASSWORD`)
  and a running dev API server; run `bun run test` after touching an API
  endpoint.
- `TEST_EMAIL` / `TEST_PASSWORD` come from the test env files — never hardcode
  them.
- **End-to-end smoke tests** (`e2e/`, Playwright, `bun run e2e` — kept out of
  `bun run test`): admin password sign-in → «Αρχική», an ended session →
  `/login?…&expired=1` and back, what a secretary / an owner sees, the public
  registration form (empty submit, new student without an ΑΜ field) and the public navbar at
  1024/1366 px. Projects `desktop` (1280 px, everything) and `phone` (375 px,
  titles tagged `@phone`). The runner runs on Bun (`bunx --bun playwright test`).
  Needs the dev server (`E2E_BASE_URL`, default `http://e2e.localhost:4321`:
  cookies ignore the port, so the suite's admin sessions stay off `localhost`), the
  emails worker (invites) and tests/.env.test. The harness admin acts only
  through the API: every browser sign-in is a throwaway `e2e.<role>.*@example.com`
  admin (invite → signup → `setRole`) deleted when the test ends
  (`e2e/support/fixtures.ts`, with its activity-log rows); every test also fails
  on a CSP violation in its page (report it, never loosen the policy for it); the registration test's «Δοκιμαστικός Μαθητής»
  (orphan row, ΑΜΚΑ 99…, `pupils.test.e2e.*@example.com`) is deleted too, and
  `bun run dev:clean` catches both. `e2e/` is typechecked by `bun run typecheck`.
  Do not edit `package.json`/`tsconfig.json` while the Astro dev server runs:
  its restart fails and every request answers 500 until it is restarted.
- **PDF golden hashes**: the PDF worker's output is a pure function of the
  request (no metadata timestamps; the printed school year comes from
  `registration_year`), so each dummy fixture in
  `services/pdfWorker/tests/fixtures/registrations.ts` has one exact SHA-256 in
  `fixtures/golden.json`. `services/pdfWorker/tests/pdf.test.ts` checks it
  in-process (no wrangler); `tests/api/pdf.test.ts` checks the same hashes
  through `/api/pdf` → `PDF_SERVICE` → the local worker. Both also assert the
  PDF is filled (parseable, page count, embedded DidactGothic, size floor), so
  a blank or truncated PDF fails. After an **intended** change to the PDF
  layout, templates, font or pdf-lib version: `cd services/pdfWorker && bun run
  test:update-golden`, inspect `tests/__output__/*.pdf` (gitignored), then
  commit the new `golden.json`. Never update the golden to silence a failure
  you have not looked at.

## Adding a new API endpoint (checklist)

1. Add the route to the group file in `lib/api/routes/<group>.ts`:
   `new APIServer({ method, path, schema?, responseSchema?, multipart?, rawBlob? }, [authenticateMiddleware?], handler)`
   (zod schema — reuse/extend `lib/api/schemas.ts`; Greek messages; throw
   `APIError` for expected failures).
2. Export it from the group's `xxxRoutes` object — the registry and the
   `APIArgs`/`APIResponse` types update automatically.
3. Run `bun run api:contract` to regenerate the client contract
   (`lib/api/contract.ts`) — `typecheck` fails until you do.
4. Call it with `apiCall("Group.endpoint", payload)` in browser code or
   `useAPI("Group.endpoint", payload, Astro)` (`useAPI.server.ts`) in frontmatter.
5. Add tests under `tests/api/` and run `bun run test`.

## Do / Don't

- DO: extend existing route groups and utilities instead of adding new
  transport/API layers; use `handlerResult` for handler error handling and
  `APIError` for expected failures (never return raw DB error text).
- DO: run `bun run typecheck` before declaring a change done; run targeted
  tests for API changes.
- DO: keep diffs minimal and focused; don't reformat unrelated files.
- DO: run a prettier format pass on the changed files before every commit.
- DON'T: run any `wrangler deploy`/`d1 ... --remote` command as part
  of routine work or to "verify" a change (deploys require real credentials).
- DON'T: use `npm`/`npx`/`yarn`; use `bun`/`bunx`.
- DON'T: restart or rewrite parts of the architecture that work (database
  layer, route assembly, bucket abstraction) without an explicit request.
- DON'T: commit generated files, env files, snapshots, `bucket/`,
  `dbSnapshots/`, `notAssets/`, `public/images`, `email/` — they are
  gitignored on purpose.
