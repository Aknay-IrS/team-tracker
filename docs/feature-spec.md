# Team Tracker: "Jira-class, but light" feature spec

Single source of truth for the four-phase build. Every agent reads this first.
Product principle: **powerful but lightweight**. No settings screens unless
unavoidable, sensible defaults, features appear when used, one screen per task.
Do not copy any product's branding or look.

## Non-negotiables (all agents)

- Read `AGENTS.md`: this Next.js (16) differs from your training data. Check
  `node_modules/next/dist/docs/` before using a Next API you're unsure of.
- **Security model stays intact.** Every Server Action / Route Handler calls
  `requireUser()`/`requireAdmin()` and re-checks access in the data layer
  (`canAccessTask`, `canAccessProject`, `canManageProject` in `lib/data.ts`).
  Never trust ids from the client.
- **Encrypt all user-written text at rest** with `encrypt/decrypt` from
  `lib/crypto.ts`, using a context string `"<entity>:<rowId>:<column>"`
  (add helpers to the `ctx` object pattern in your own module). Binary content
  uses `encryptBytes/decryptBytes` (added by Foundation).
- Validate inputs with zod; cap lengths (comment 5000, checklist item 300, label
  40, name fields 120, attachments 4 MB).
- Server Actions return `ActionResult` (`{ ok: true, id? } | { ok: false, error }`)
  and call `revalidatePath("/", "layout")` after writes, like `app/actions/work.ts`.
- Use the design tokens (see `app/globals.css`, Inter font, white theme, blue
  `primary`, lozenges `rounded-[4px] text-[11px] font-medium`). No hard-coded hex.
  Match the existing polished style (look at `components/tasks/*`,
  `components/projects/project-board.tsx`).
- Accessibility: labelled controls, keyboard operable, focus-visible rings.
- **Only edit files you own** (table below). If you need a change in a file you
  don't own, put it in your final report. Re-read a shared file right before an
  approved additive edit.
- **No new npm dependencies** except where this spec allows it.
- Never connect to the production database. Local dev uses PGlite
  (`./.data/pglite`), migrated on boot by `instrumentation.ts`. A dev server is
  already running on http://localhost:3000. Don't start/stop servers.
- Done = `npx tsc --noEmit` passes, `npx eslint <your files>` clean, and you
  exercised your feature in the browser with Playwright (see Testing). Don't commit.

## Data model (Foundation implements ALL of it in one migration)

Changes to existing tables:

| Table | New columns |
|---|---|
| `projects` | `key text unique not null` (2–6 uppercase letters, e.g. `WEB`), `next_number integer not null default 1` |
| `tasks` | `number integer not null` (per-project sequence; personal tasks use the workspace sequence in `app_settings` key `personalTaskSeq`, shown with prefix `T`), `size task_size null` (`s`,`m`,`l`), `goal_id uuid null → goals set null`, `cycle_id uuid null → cycles set null`, `custom_status_id uuid null → project_statuses set null`, `position double precision not null default 0` (order within a board column), `parent_id uuid null → tasks set null` (task promoted from a checklist item) |
| `users` | `email_mentions boolean not null default true` (instant email for mentions & assignments), `email_digest boolean not null default true` (daily digest) |

Task key = `${project.key}-${number}` or `T-${number}` for personal tasks.
Unique index on `(project_id, number)`.

New tables (all with `created_at timestamptz default now()`; FKs cascade on task/project delete unless noted):

| Table | Columns (enc = encrypted text) |
|---|---|
| `task_comments` | `id`, `task_id`, `author_id → users set null`, `body` enc, `edited_at` |
| `task_activity` | `id`, `task_id`, `actor_id → users set null`, `kind text`, `data` enc JSON; indexes `(task_id, created_at)`, `(created_at)`, `(actor_id, created_at)` |
| `checklist_items` | `id`, `task_id`, `text` enc, `done bool`, `position double`, `done_at`, `done_by_id → users set null` |
| `labels` | `id`, `name` enc, `color text` (one of `PROJECT_COLORS`) |
| `task_labels` | `task_id`, `label_id` (PK pair) |
| `task_watchers` | `task_id`, `user_id` (PK pair) |
| `notifications` | `id`, `user_id` (cascade), `task_id null`, `actor_id → users set null`, `kind text`, `data` enc JSON, `read_at`, `emailed_at`; index `(user_id, read_at, created_at)` |
| `cycles` | `id`, `project_id`, `name` enc, `start_date date`, `end_date date`, `status cycle_status` (`planned`,`active`,`completed`), `completed_at` |
| `goals` | `id`, `project_id`, `name` enc, `description` enc null, `color text`, `target_date date null`, `status goal_status` (`active`,`done`) |
| `project_statuses` | `id`, `project_id`, `name` enc, `category task_status`, `position double` |
| `task_dependencies` | `task_id` (the waiting task), `depends_on_id → tasks cascade` (PK pair), `created_by_id → users set null` |
| `time_entries` | `id`, `task_id`, `user_id → users set null`, `minutes int`, `day date`, `note` enc null; indexes `(user_id, day)`, `(task_id)` |
| `attachments` | `id`, `task_id`, `uploader_id → users set null`, `filename` enc, `content_type text`, `size int`, `data bytea` (encrypted bytes) |

Migration `0002` must **backfill** existing rows: derive a unique `key` per
existing project from its name (decryption isn't available in SQL, so use
`'P' || row_number` style keys like `P1`, `P2`… then let owners rename keys in
Manage), number existing tasks per project by `created_at`, set each project's
`next_number`, and seed `personalTaskSeq`. Test it on the local PGlite DB, which
already has data.

Activity `kind` values: `created`, `status`, `assignee`, `priority`, `due`,
`title`, `notes`, `size`, `goal`, `cycle`, `label_added`, `label_removed`,
`comment`, `checklist_added`, `checklist_done`, `dependency_added`,
`dependency_removed`, `time_logged`, `attachment_added`, `attachment_removed`,
`moved` (custom status / board column), `checkin`.
`data` is a small JSON object, e.g. `{ "from": "todo", "to": "done" }`.

Notification `kind` values: `mention`, `assigned`, `comment`, `status`,
`blocker` (radar), `report` (Friday report ready).

## Shared plumbing (Foundation)

- `lib/keys.ts`: `allocateTaskNumber(projectId | null)` (atomic
  `UPDATE … RETURNING`, no interactive transactions: the Neon HTTP driver has
  none), `formatTaskKey`, `parseTaskKey`, `suggestProjectKey(name)`.
- `lib/activity.ts`: `recordActivity({ taskId, actorId, kind, data })` writes the
  row, then calls `onActivity(event)` from `lib/notify.ts`.
- `lib/notify.ts`: **stub** `onActivity(event)` (no-op) and `watch(taskId, userId)`.
  Owned by the Notifications agent afterwards.
- `lib/crypto.ts`: add `encryptBytes(buf, context)` / `decryptBytes(buf, context)`.
- `lib/mail/transport.ts`: move the actual sending out of `lib/email.ts`'s
  `deliver()` into `sendMail({ to, subject, html, text })` here (same behaviour:
  Resend when `RESEND_API_KEY` is set, otherwise print to the dev log).
  `deliver()` just calls it. Owned by the Integrations agent afterwards.
- `app/actions/work.ts`: allocate numbers on task create; record activity for
  create / status / assignee / priority / due / title / notes / check-in;
  auto-watch creator and assignee.
- `lib/data.ts`: `TaskView` gains `key`, `number`, `size`, `goalId`, `cycleId`,
  `customStatusId`, `position`, `parentId`, `labelIds`. `ProjectView` gains `key`.
  Add `getTaskByKey(user, key)`.
- Task panel: `components/task-panel/task-panel-host.tsx` (client; mounted in
  `app/(app)/layout.tsx`) opens a right-side panel when the URL has
  `?task=<KEY>`; `useOpenTask()` hook returns `open(key)` / `close()`.
  `components/task-panel/task-detail.tsx` renders header (key, title, status,
  assignee, priority, due, project) plus **section slots**, each its own file
  that exports a component taking `{ taskId, taskKey, canEdit }` and fetching its own
  data through its own server action:
  `sections/comments.tsx`, `sections/activity.tsx`, `sections/attachments.tsx`,
  `sections/checklist.tsx`, `sections/labels.tsx`, `sections/dependencies.tsx`,
  `sections/time.tsx`, `sections/planning.tsx` (size, goal, cycle).
  Foundation ships them as minimal stubs. Also `/t/[key]` full page rendering
  the same `TaskDetail` (shareable link) and a `WatchButton` stub at
  `components/task-panel/watch-button.tsx`.
- Placeholder pages with `PageHeader`: `/inbox`, `/standup`, `/reports`.
  Sidebar (`components/app/app-sidebar.tsx`) gets **Inbox**, **Stand-up** and
  **Reports**. Top bar gets `components/notifications/notification-bell.tsx` (stub).
- Project page tabs: add **Backlog**, **Goals** tabs rendering stubs
  `components/planning/backlog-tab.tsx`, `components/planning/goals-tab.tsx`.
- Cron: `app/api/cron/daily/route.ts` (GET, requires
  `Authorization: Bearer ${CRON_SECRET}`; constant-time compare; 401 otherwise)
  calls `runDigests()` (`lib/jobs/digests.ts`), `runBlockerRadar()`
  (`lib/jobs/blockers.ts`), `runFridayReports()` (`lib/jobs/reports.ts`, acts only
  on Fridays), `rollCycles()` (`lib/jobs/cycles.ts`), all stubs, each wrapped in
  try/catch. `vercel.json` gets `"crons": [{ "path": "/api/cron/daily", "schedule": "0 3 * * *" }]`
  (08:30 IST).

## File ownership (parallel phase, after Foundation)

| Agent | Owns (create/edit) | Builds |
|---|---|---|
| **A1 Conversation** | `components/task-panel/sections/{comments,activity,attachments}.tsx`, `app/actions/comments.ts`, `app/actions/attachments.ts`, `app/api/attachments/[id]/route.ts`, `components/mentions/*` | Comments (create, edit own, delete own/admin), @mentions with an autocomplete of project members, stored as `@[Name](userId)` tokens and rendered as chips; activity timeline (human sentences from activity rows, merged with comments by time); attachments (upload ≤ 4 MB via Server Action, encrypted bytes, authenticated download route with `Content-Disposition: attachment` and `nosniff`, delete own/admin). Record activity + call `onActivity`. |
| **A2 Details** | `components/task-panel/sections/{checklist,labels,dependencies,time,planning}.tsx`, `app/actions/checklist.ts`, `app/actions/labels.ts`, `app/actions/dependencies.ts`, `app/actions/time.ts`, `app/actions/planning-fields.ts`, `components/labels/*` | Checklist (add, tick, reorder, delete, **promote item to task** sets `parent_id`); labels (pick, create inline with colour, remove); dependencies ("Waiting on" picker by key/title; shows blocking tasks with status; a task with open dependencies shows a "Waiting" indicator; prevent cycles and self-deps); time (log minutes with day + note, list entries, total; delete own); planning fields (size S/M/L, goal, cycle pickers scoped to the task's project). |
| **B Board & search** | `components/projects/project-board.tsx`, `components/tasks/task-list.tsx`, `components/tasks/filter-bar.tsx`, `components/tasks/badges.tsx`, `components/search/*`, `app/actions/board.ts`, `app/actions/statuses.ts`, `components/projects/statuses-dialog.tsx` | Drag-and-drop board (**may add `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`**) across and within columns, keyboard-accessible, persisted `position`/`status`/`custom_status_id`, optimistic; custom statuses per project (manage dialog: add/rename/reorder/delete, each mapped to a category; board columns = custom statuses when defined, else the 4 defaults); show task key, labels, size, "waiting" indicator and checklist progress on cards and rows; label filter; titles open the task panel via `useOpenTask`; **⌘K / Ctrl+K command palette** (tasks by key/title, projects, people, pages; server action searches decrypted data in memory within the user's access). Mount the palette by adding one line to `app/(app)/layout.tsx` (approved shared edit). |
| **C Notifications** | `lib/notify.ts`, `lib/jobs/digests.ts`, `app/(app)/inbox/**`, `components/notifications/*`, `components/task-panel/watch-button.tsx`, `app/actions/notifications.ts`, `components/settings/notifications-card.tsx`, `lib/email.ts` (additive: new templates only) | `onActivity` fan-out: mention → mentioned user; assignment → new assignee; comment/status → watchers; never notify the actor; auto-watch on comment/mention. Inbox page (unread/all, mark read, mark all read, click opens task panel). Bell with unread count + popover of latest 8. Instant email for `mention`/`assigned` when `email_mentions`; daily digest of unread items when `email_digest` (via `runDigests`). Settings card with the two toggles (approved shared edit: one line in `app/(app)/settings/page.tsx`). Watch/unwatch button. Emails must not contain task content beyond the title and must link to `/t/<KEY>`. |
| **D Reports** | `app/(app)/standup/**`, `app/(app)/reports/**`, `lib/jobs/blockers.ts`, `lib/jobs/reports.ts`, `lib/reports.ts`, `components/reports/*`, `app/actions/reports.ts`, `app/api/reports/[projectId]/route.ts` | **Auto stand-up** (`/standup`): per person (team members in the viewer's projects), "Yesterday" (completed/moved tasks, comments, check-ins from activity in the viewer's time zone), "Today" (in-progress + due today + open daily routines), "Blocked" (blocked status or open dependencies). Copy-as-text button. **Blocker radar**: tasks blocked or overdue ≥ 2 days, shown at top of stand-up; `runBlockerRadar` creates `blocker` notifications for project owners (once per task per day). **Friday report** (`/reports`): per project for a chosen week: done, in progress, blocked, new, hours logged, cycle progress, goals progress; print-friendly view and PDF download via existing `jspdf` (`lib/export.ts` patterns); `runFridayReports` emails project owners on Fridays. |
| **E Planning** | `components/planning/*`, `app/actions/cycles.ts`, `app/actions/goals.ts`, `lib/jobs/cycles.ts`, `lib/planning.ts` | **Cycles**: create (1 or 2 weeks, default start next Monday), start, complete (unfinished tasks roll to the next planned cycle, or the backlog if none); at most one active cycle per project; `rollCycles` auto-completes cycles whose end date passed and starts the next planned one. **Backlog tab**: active cycle and its tasks, planned cycles, backlog (one-off tasks with no cycle); move tasks between them (buttons/menus, no new deps); sizes visible, with totals per cycle (S=1, M=2, L=3 points). **Burndown**: SVG chart for the active cycle (remaining points per day vs ideal line), with the activity table as history. **Goals tab**: create/edit/complete goals with colour and target date, progress = done tasks / tasks linked, list linked tasks. |

| **G Integrations** (admin only) | `lib/mail/**`, `lib/db/index.ts`, `lib/db/external.ts`, `instrumentation.ts`, `scripts/migrate.mjs`, `app/(app)/admin/integrations/**`, `components/integrations/*`, `app/actions/integrations.ts`; approved shared edits: one `await syncDbConfig()` line in `getCurrentUser` (`lib/auth.ts`) and the admin nav entry | See "Integrations" below. **May add `pg`, `@types/pg`, `nodemailer`, `@types/nodemailer`.** |

**Integrator (main session)** owns everything else, including `lib/help.ts`,
`app/(app)/layout.tsx`, `components/app/*`, `lib/data.ts`, `lib/db/*`,
`app/actions/work.ts` after Foundation, and the project page.

## Testing

Browser tests use Playwright, installed in a temporary folder outside the repository, with a signed-in
member session saved there too (never commit sessions, tokens or test accounts).
Viewport 1440x900, colorScheme light, plus a 390x844 check. Verification codes
and emails in dev are printed to `.next/dev/logs/next-development.log` (no real email is sent
without `RESEND_API_KEY`). You may create demo data; don't delete others' data.

## Integrations (agent G): bring your own database and email

Admin-only (`requireAdmin()` on every action, page and route). Every change is
written to the audit log. Secrets are stored **encrypted** in `app_settings`
(`encrypt(value, "setting:<key>")`), are never sent back to the browser (show a
masked hint like `postgres://app:••••@db.acme.com/tracker`), and changing them
requires the admin to re-enter their password (verify with `lib/password.ts`).

### Own PostgreSQL ("data residency")
Wizard at `/admin/integrations`:
1. **Connect**: admin pastes a `postgres://` URL. TLS required by default
   (`sslmode=require`); an explicit "allow non-TLS (private network only)" checkbox.
2. **Test**: connect with `pg` (TCP, short timeouts), check server version
   ≥ 13 and that the user can `CREATE TABLE` in the schema. Report clear errors
   (unreachable/firewall, auth failed, TLS, permissions).
3. **Prepare**: run all Drizzle migrations from `./drizzle` on the target
   (`drizzle-orm/node-postgres/migrator`), showing which ran.
4. **Copy data**: copy every table from the current database to the target in
   FK order, in batches, as-is (data is already encrypted with the same key),
   then verify row counts per table. The target must be empty (refuse otherwise
   unless "it's already a Team Tracker database" is detected and confirmed).
5. **Switch**: store the encrypted URL in the **bootstrap** database (the one in
   `DATABASE_URL` / PGlite) under `app_settings.externalDatabaseUrl` plus a
   `dbConfigVersion`. `lib/db/index.ts` routes all queries to the external DB
   when configured. Instances pick it up via `syncDbConfig()` (reads the
   bootstrap DB at most every 30 s, cached in `globalThis`) called from
   `getCurrentUser`, the auth actions' entry, cron and API routes; also at boot
   in `instrumentation.ts`. Keep `db` usage elsewhere unchanged (the existing
   Proxy pattern). The bootstrap DB keeps only settings plus the old data as a
   backup until the admin clicks "Delete old copy" (behind a confirmation).
6. **Switch back**: copy back (optional) and clear the pointer.
- `scripts/migrate.mjs` (runs on each deploy) also migrates the external DB
  when one is configured, decrypting the pointer with `DATA_ENCRYPTION_KEY`.
- The admin page shows "Database: built-in / external (host, version, latency)",
  "Pending migrations: N" with a **Run migrations** button, and a health check.
- Help text: the database must be reachable from the app's servers (allowlist
  them in the firewall) or use a self-hosted install; PostgreSQL only.
- With no external DB configured, behaviour must be byte-for-byte the same as
  today (Neon HTTP in production, PGlite in dev).
- Local testing: there is no local Postgres server. You may install
  `@electric-sql/pglite-socket` **in a temporary folder only** (not the repo)
  to expose a second PGlite over the Postgres wire protocol as a fake "in-house" DB.

### Own email
Provider choice (default **Resend via env**, as now):
- **Microsoft 365 / Outlook**: Microsoft Graph `POST /users/{sender}/sendMail`
  with OAuth client-credentials (tenant id, client id, client secret, sender
  mailbox). Token via `https://login.microsoftonline.com/<tenant>/oauth2/v2.0/token`,
  cached until expiry. Include setup steps in the UI (app registration,
  `Mail.Send` application permission + admin consent, optionally restricted to
  the sender mailbox with an application access policy). Plain `fetch`, no SDK.
- **SMTP** (in-house Exchange, Gmail, Zoho…): host, port, security
  (STARTTLS/TLS), username, password, from address, via `nodemailer`.
- **Send test email** to the admin's address; show the provider's error text.
- `sendMail()` picks the configured provider, falling back to env Resend, then
  the dev log. Cache the config for 30 s.

## Import (agents H1 + H2): bring work over from other tools

Admin only, at `/admin/import` (sidebar: Administration → Import). Sources:
Jira Cloud (API token), Jira CSV export (works for Server / Data Center),
Tuleap (access key), Tuleap tracker CSV export, and any CSV / Excel file
(Trello, Asana, Monday, spreadsheets) with a column mapping.

- Contract: `lib/import/types.ts`. Adapters (`lib/import/sources/*`) turn a
  source into `SourceIssue` pages; `lib/import/engine.ts` maps them onto our
  rows; `lib/import/registry.ts` picks the adapter. Adapters never touch the DB.
- Wizard: source → connect / upload → (columns, generic CSV only) → projects
  (new project with suggested key, or existing) → map statuses, people (by email,
  then unique name) and options → preview (first 10 items) → progress → done.
- Runs in steps: the page calls `runImportStep` in a loop; each step handles one
  page (≈50 items) and stops starting new work after 30 s. A lease on
  `import_runs` keeps steps from overlapping. Pause / resume, and reloading the
  page resumes the run (`?run=<id>`).
- Tables (migration `0003_imports`): `import_runs` (config and mapping
  encrypted; secrets blanked when the run ends), `import_items` (what each run
  created; unique per source system + entity + source id, so a re-run skips
  what's already there), `import_pending` (sub-tasks waiting for their parent,
  links waiting for both ends; resolved in a final pass), `import_files` +
  `import_file_chunks` (uploaded rows, encrypted, deleted when the run ends).
- Uploads: CSV is parsed in the browser (`lib/import/csv-parse.ts`) and sent in
  parts of ≤1000 rows / ~2.5 MB, so files bigger than the 4.5 MB request limit
  work. Excel (.xlsx ≤ 4 MB) is parsed on the server with exceljs.
- Mapping rules: priority Highest/Blocker/Critical→urgent, High/Major→high,
  Low/Lowest/Minor/Trivial→low, else medium; story points ≤2→S, ≤5→M, >5→L;
  epics→goals, sprints→cycles (one active per project, extras planned),
  sub-tasks→checklist items on the parent, "blocks" links→dependencies,
  labels reuse same-named labels. Notes end with "Imported from KEY (Jira)" and
  "Originally assigned to NAME" when the person wasn't matched. Comments keep
  their date; unmatched authors are prefixed "Name: ". Attachments ≤4 MB, max
  50 per task. One `imported` activity row per task. No notifications or emails.
- Undo deletes what the run created in batches (checklist items, tasks with
  their comments/files, goals, cycles, unused new labels, members it added, new
  projects that are still empty). Audit log: `import.connect`, `import.upload`,
  `import.start`, `import.finish`, `import.fail`, `import.undo`, `import.discard`.

## Single sign-on (Google, Microsoft)

For people who **already have a verified account**: they can sign in with their
company Google or Microsoft identity instead of a password. SSO never creates
accounts, never verifies an unverified one, and never signs in disabled or
locked accounts. Sign-up is unchanged.

- Flow: OpenID Connect authorization code + PKCE (S256), `state` and `nonce`,
  server-side code exchange with the client secret (`lib/sso/oidc.ts`, `jose`).
  The ID token is verified against the provider's JWKS (cached), with `iss`,
  `aud` (+ `azp` when there are several audiences), `exp`/`iat` (60 s skew, max
  age 10 min) and `nonce`.
- Routes: `GET /api/auth/sso/{google|microsoft}/start?next=/path` and
  `GET /api/auth/sso/{provider}/callback` (the redirect URI is
  `APP_URL + /api/auth/sso/<provider>/callback`). The flow secrets live in a
  10-minute, encrypted, HttpOnly, SameSite=Lax cookie (`__Host-tt_sso` in
  production); `state` is also one-time on the server (rate_limits table), so a
  captured callback can't be replayed. `next` accepts same-origin paths only.
- Google: issuer `https://accounts.google.com`; requires `email_verified === true`.
  Optional allowed domains: both the `hd` claim and the email's domain must match.
- Microsoft: single tenant only (issuer
  `https://login.microsoftonline.com/<tenant>/v2.0`, and `tid` must equal it),
  because Microsoft's `email` claim isn't verified across tenants. Uses `email`,
  else `preferred_username`; allowed domains are required.
- Matching: lower-cased email, same lookup as password login. Requires
  status active, `email_verified_at` set, not locked. On success: same session as
  password login, `last_login_at` set, `failed_logins` reset. There is no second
  sign-in step (no 2FA) in password login, so none in SSO either.
- Errors: `/login?sso_error=denied|expired|cancelled|unavailable|rate&sso=<provider>`,
  one generic message for every refusal (no account enumeration).
- Audit: `auth.sso_login` (detail: provider), `auth.sso_denied` (detail:
  `provider: reason`, e.g. `no_account`, `unverified`, `disabled`, `locked`,
  `email_not_verified`, `wrong_tenant`, `domain_not_allowed`, `token_bad_nonce`,
  `state_replayed`). Callbacks are rate-limited to 30 per IP per 15 minutes.
- Admin: Admin → Integrations → Single sign-on (`components/integrations/sso-card.tsx`,
  `app/actions/sso.ts`). Per provider: enabled, client ID, client secret
  (write-only), tenant ID (Microsoft), allowed domains; shows the redirect URI
  with a Copy button and setup steps. Saving needs the admin's password.
  Stored encrypted in `app_settings.ssoConfig` (no migration). "Check settings"
  validates the form and fetches the provider's discovery document.
- Environment fallback (settings saved in the admin page win): `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`, `GOOGLE_ALLOWED_DOMAINS` (optional);
  `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID`,
  `MICROSOFT_ALLOWED_DOMAINS` (required for Microsoft to be offered).
- Development only: an "Issuer override" field points a provider at a local mock
  OIDC server for end-to-end tests. It is rejected when saving in production and
  ignored at runtime in production.

### Custom OpenID Connect and SAML 2.0 (agent A2, platform batch)

Same account rules, session, `next` handling, error codes, rate limit (30 SSO
callbacks per IP per 15 min) and audit events as above (`auth.sso_login` /
`auth.sso_denied` with detail `oidc: <reason>` or `saml: <reason>`). Both are
configured only in Admin → Integrations (stored encrypted in
`app_settings.ssoConfig` under `oidc` / `saml`), each with enabled, a display
name ("Continue with <name>" on /login), required allowed email domains, and
saving behind the admin's password. Code: `lib/sso/{config,oidc,flow,saml,saml-xml,certs,net}.ts`,
`components/integrations/sso-{card,oidc,saml,shared}.tsx`.

- **Custom OIDC** (id `oidc`; Okta, Auth0, Keycloak, OneLogin, JumpCloud, Ping,
  Authentik…): same flow as Google/Microsoft (`/api/auth/sso/oidc/{start,callback}`,
  PKCE, state, nonce). Admin enters issuer (discovery at
  `<issuer minus trailing slash>/.well-known/openid-configuration`, `issuer` must
  match exactly), client ID, client secret (write-only; a blank secret is kept
  only if issuer and client ID are unchanged), scopes (default
  `openid email profile`, must include `openid`), client authentication
  (`client_secret_basic` default, or `client_secret_post`), allowed domains
  (required) and "require email_verified" (default on). The issuer and every
  discovered endpoint pass the outbound host policy (`lib/sso/net.ts` +
  `lib/mail/host-policy.ts`: https only, private networks allowed, link-local /
  cloud metadata never, http only for localhost in development). ID tokens:
  RS256, ES256, PS256, RS384, RS512, ES384 (never `none`/HMAC); same `iss`,
  `aud`/`azp`, `exp`/`iat`, `nonce` checks. No `prompt` parameter is sent.
- **SAML 2.0** (`@node-saml/node-saml`): SP-initiated only.
  `GET /api/auth/saml/login?next=` sends an AuthnRequest (HTTP-Redirect binding,
  NameIDPolicy emailAddress unless an email attribute is set, no
  RequestedAuthnContext; signed with RSA-SHA256 when "sign requests" is on) and
  sets a 10-minute encrypted HttpOnly cookie (`__Host-tt_saml` in production,
  SameSite=None + Secure because the IdP returns with a cross-site POST) holding
  the request ID, a random RelayState and `next`. `POST /api/auth/saml/acs`
  requires: that cookie, RelayState equal to it (RelayState is never a URL),
  Response InResponseTo = the request ID, the request ID unused (server-side,
  `rate_limits`), no DOCTYPE, no EncryptedAssertion (refused as
  `encrypted_assertion_not_supported`), every SignatureMethod RSA-SHA256/512 or
  RSA-PSS-SHA256 and every DigestMethod SHA-256/512 (SHA-1 refused); then
  node-saml with `wantAssertionsSigned: true` (the assertion itself must be
  signed by a configured certificate; KeyInfo keys are ignored), audience = our
  entity ID, issuer = IdP entity ID, `validateInResponseTo: always`,
  `rejectReplayedAssertions` (assertion IDs remembered until expiry), 60 s skew,
  max assertion age 10 min; then a bearer SubjectConfirmation with Recipient =
  ACS and InResponseTo = request ID, and Destination (if present) = ACS. The
  email comes from the verified assertion only: NameID when its format is
  emailAddress, else the named attribute, else common email attributes
  (`email`, `mail`, the `…/claims/emailaddress` claim, `urn:oid:0.9.2342.19200300.100.1.3`);
  several different values are refused.
- SAML admin: SP entity ID = `APP_URL/api/auth/saml/metadata`, ACS =
  `APP_URL/api/auth/saml/acs`, public SP metadata at the entity ID URL
  (`?download=1` as a file), copy fields and guides for AD FS, Okta, Entra ID,
  OneLogin, Google Workspace and others. IdP settings: SSO URL (HTTP-Redirect),
  entity ID, 1–2 RSA (≥2048-bit) signing certificates (fingerprints and expiry
  shown), optional email attribute, domains, "sign authentication requests"
  (generates an RSA-2048 key + 10-year self-signed certificate once, stored
  encrypted in the same setting; the certificate appears in the SP metadata,
  the key is never sent to the browser). "Fill in from metadata" accepts IdP
  metadata XML or a URL (fetched with the host policy, no redirects, 1 MB cap,
  DOCTYPE refused) and fills the form without saving.
- Audit reasons added: `no_flow`, `unsolicited`, `relay_state_mismatch`,
  `bad_in_response_to`, `request_replayed`, `assertion_replayed`,
  `bad_signature`, `signature_wrapping`, `multiple_assertions`,
  `weak_signature_algorithm`, `encrypted_assertion_not_supported`,
  `wrong_audience`, `wrong_issuer`, `wrong_recipient`, `wrong_destination`,
  `not_yet_valid`, `assertion_expired`, `no_valid_subject_confirmation`,
  `ambiguous_email`, `xml_doctype`, `idp_status_<code>`.
- Limitations: no SAML single logout, no encrypted assertions, no IdP-initiated
  sign-in, one custom OIDC and one SAML provider; host checks resolve DNS
  before the request (not pinned), like the other integrations.

## Branding (agent B): the client's own name, logo and colour

- Admin → Branding (`app/(app)/admin/branding`, `components/branding/*`,
  `app/actions/branding.ts`). Live preview of the sidebar header, sign-in card and
  email header. Admin-only, zod-validated, rate-limited (60 changes / 10 min per
  admin), every change audited (`admin.branding_updated` with the changed fields,
  `admin.branding_logo_uploaded|removed`, `admin.branding_icon_uploaded|removed`,
  `admin.branding_upload_rejected`, `admin.branding_reset`). No password re-entry:
  branding holds no secrets and is fully reversible.
- Settings: workspace name (≤ 60, default `APP_NAME` or "Team Tracker"), brand
  colour (preset accent id or `#rrggbb`), sign-in message (≤ 160), email footer
  (≤ 300, line breaks kept), home page (`product` default | `signin`), "Powered by
  Team Tracker" on sign-in pages (default on; only shown once a custom name or logo
  is set).
- Storage (no migration): `app_settings.brand` (JSON), `brandLogo` and `brandIcon`
  (base64 PNG ≤ 700 KB). Not encrypted: none of it is secret, and the logo is public.
- `lib/brand.ts`: `getBrand()` (React `cache` per request + 30 s in-process cache,
  cleared on save; other instances see changes within 30 s; falls back to defaults
  if the database can't be read), `brandMark()`, `logoPath()`, `iconPath(size)`,
  `logoUrlAbsolute()`, `brandLogoForPdf()`. Client-safe colour maths and checks in
  `lib/brand-color.ts`; image validation in `lib/brand-image.ts`.
- Images: PNG, JPEG or WebP only (no SVG), ≤ 1 MB. The first bytes must be that
  format's signature AND sharp must decode the file as the same format (≥ 16 px,
  ≤ 40 MP). Output is always re-encoded PNG with metadata stripped (EXIF applied
  then dropped), so appended or embedded payloads (polyglots) are discarded. Logo:
  fits in 512 × 512. App icon: 512 × 512 on white, either a centre-cropped square
  upload or generated from the logo (regenerated on each logo upload until a
  separate icon is uploaded).
- Serving: `GET /api/brand/logo?v=` and `GET /api/brand/icon?size=32|180|192|512&v=`
  (public; 404 when unset). Headers: `Content-Type: image/png`,
  `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none';
  sandbox`, `Cross-Origin-Resource-Policy: cross-origin` (email clients), and a
  one-year immutable cache when `v` matches the current version (60 s otherwise).
- Where it applies: sidebar header (icon + name), `<Logo/>` / `<LogoMark/>`
  everywhere via `BrandProvider` in the root layout (`product` prop forces Team
  Tracker's own mark: landing page and /why), auth layout (logo, sign-in message,
  "Powered by"), page titles (`%s · <name>`), favicon / apple-touch icon links when
  an icon exists (app/icon.svg etc. remain the defaults), email header (logo image
  via `APP_URL` + `/api/brand/logo?v=…`, else the name) and footer text (HTML and
  plain text; added in `deliver()`, so every template gets it), PDF report headers
  (name + logo). "/" redirects to /login (or /dashboard when signed in) when home
  page = sign-in. `EMAIL_FROM` and email subjects are unchanged.
- Colour: the workspace colour is the default accent for everyone (server-rendered
  `data-accent` on `<html>`; custom hex as `data-accent="custom"` with a scoped
  `<style>`). A person's own accent from Settings (localStorage) still overrides it.
  Custom colours must give white button text a WCAG AA contrast of ≥ 4.5:1; dark
  mode derives the shade from the colour's hue/chroma.

## Licence & support (agent L): offline licence keys, update notice, diagnostics

- **Token**: `TTL1.<base64url(JSON)>.<base64url(Ed25519 sig over "TTL1.<body>")>`.
  Payload `{ v:1, id, licensee, domains?, seats (0 = unlimited), plan ("standard",
  "free", …), issuedAt, expiresAt (ISO date | null), perpetual?, notes? }`.
  `expiresAt: null` only with `plan: "free"`; `perpetual: true` only with free + null
  expiry ("Lifetime free licence"). Verified with `node:crypto` against
  `LICENSE_PUBLIC_KEY` in `lib/license.ts` (the product owner's key; private key
  lives offline at `~/team-tracker-license/private.pem`, never in the repo).
- **Status** (`evaluateLicence`, pure): none | valid | expiring (≤ 30 days) |
  expired | invalid (bad signature/format, or APP_URL host not in `domains`;
  `*.x.com` matches subdomains) | over_seats (non-disabled users > seats).
  Precedence invalid > expired > over_seats > expiring > valid. Date-only expiry
  lasts to the end of that UTC day.
- **Never locks anyone out.** Every status keeps the app fully working. The only
  restriction: `canAddUser()` refuses NEW accounts (sign-up, admin invite) when a
  genuine licence's seat limit is reached; no/invalid licence or a failing check
  always allows.
- **No revocation, by design.** Verification is local only: no network call, no
  revocation list, no phone-home. The update check only compares version numbers
  and never reads or changes licence status. A perpetual licence can only stop
  being valid through a code change. Unit-tested (fetch/sockets stubbed to throw).
- **Admin UI** `/admin/licence` (admins only): status card (licensee, plan, seats
  used/total, expiry; free: "Free licence, granted by …"; lifetime: "Lifetime free
  licence for … Never expires. Works fully offline and cannot be revoked or
  switched off remotely."), paste → Check key (preview) → Install; Replace;
  Remove (back to evaluation). "How licensing works" note. About this copy
  (version, build, database type, Node). Updates: "Check for updates" switch
  (default OFF) + "Check now". Support: Download diagnostics.
- **Notices** (`<LicenceNotice/>` at the top of the app content, admins only,
  status cached 60 s per instance): evaluation → one subtle line "Unlicensed copy —
  evaluation"; expiring → days left; expired → "Licence expired on … — renew to keep
  receiving updates and support"; over seats; wrong domain; newer version available
  (only when the switch is on). Members never see anything.
- **Settings** (app_settings): `licenceToken` (plain; not secret; install/remove
  audit-logged), `updateCheckEnabled` ("1"/"0"), `updateCheckResult` (JSON).
- **Update check**: `UPDATE_CHECK_URL` (env only; default
  `https://teamtracker.wehelpdevs.com/api/version`; https, or http on loopback).
  One plain GET, `User-Agent: TeamTracker-UpdateCheck`, no cookies/ids/counts,
  8 s timeout, ≤ 16 KB answer, semver compare. Daily job `update-check` in
  `DAILY_JOBS` runs only when the switch is on.
- **`GET /api/version`** (public, no auth, `Cache-Control: public, max-age=300,
  s-maxage=3600`): `{ version, releasedAt?, notesUrl? }` from package.json +
  `RELEASED_AT`/`BUILD_DATE`, `RELEASE_NOTES_URL`. `lib/version.ts` also reads
  `BUILD_SHA` (or `VERCEL_GIT_COMMIT_SHA`) and `BUILD_DATE`.
- **`GET /api/admin/diagnostics`** (admin only; 401/403 JSON otherwise; audit
  `admin.diagnostics_download`): JSON download with version/build, Node/platform,
  database kind + reachability + server major version + pending-migration count,
  integrations as booleans (email provider name, SSO provider ids, webhooks, API
  tokens, chat, push, cron secret set), licence status (id, plan, seats, expiry; no
  token, no licensee), update-check state, usage as ranges ("10-49"), scheduler
  `…LastRun` markers. No names, emails, titles, hosts, URLs, tokens or keys.
- **Issuing (owner only)**: CLI `scripts/license/keygen.mjs`, `issue.mjs`
  (`--plan free`, `--lifetime`); web `/admin/licence/issue`, existing only when
  `LICENSE_SIGNING_KEY` (Ed25519 PEM or base64) is set AND the admin's email is in
  `LICENSE_ISSUER_EMAILS`; otherwise 404 (page and actions). Preview → Issue
  (password re-entry) → token shown once with Copy. Register: encrypted JSON in
  app_settings `licenceRegister` (context `setting:licenceRegister`) with search,
  Free filter, Renew (prefill), Copy again. Audit `admin.licence_issue` (no token).
  Sidebar link "Issue licences" only for that user. See scripts/license/README.md.

## Install as an app and push notifications (PWA)

- **Manifest** `app/manifest.ts` → `/manifest.webmanifest` (per request): name /
  short name from workspace branding (`getBrand()`), `start_url /dashboard`, scope
  `/`, standalone, white theme/background; icons `public/icons/icon-{192,512}.png`
  and maskable `maskable-{192,512}.png` (generated from `app/icon.svg` with sharp),
  or the custom workspace icon (`/api/brand/icon`) when one is set. Shortcuts:
  Today, Tasks, Inbox. iOS: `appleWebApp` metadata (capable, title, default status
  bar) in `app/layout.tsx`; apple-touch-icon is `app/apple-icon.png`.
- **Service worker** `public/sw.js` (scope `/`, versioned cache `tt-static-v1`,
  skipWaiting + clients.claim, navigation preload): `push` shows the notification
  (title, body, icon, monochrome badge `icons/badge-96.png`, tag, `data.url`);
  `notificationclick` focuses/navigates an open window or opens the URL, same-origin
  paths only (anything else → `/inbox`); navigations that fail offline get
  `public/offline.html`. Only the offline page and two icons are cached; no pages,
  API responses or user data. Registered on every app page by `InstallPrompt`.
- **VAPID** (`lib/push/vapid.ts`): key pair generated on first use per install,
  stored in app_settings `pushVapid` (encrypted, context `setting:pushVapid`).
  Subject: `mailto:` from `EMAIL_FROM`, else `APP_URL` when https. Nothing to
  configure, no third-party account.
- **Subscriptions** (`push_subscriptions`): endpoint unique, p256dh, auth encrypted
  (context `push:<id>:auth`), user agent. Endpoints must be a real browser push
  service over https on the default port (`fcm.googleapis.com`,
  `android.googleapis.com`, `*.push.services.mozilla.com`, `*.notify.windows.com`,
  `web.push.apple.com`, `*.push.apple.com`); `http://localhost` only in development
  (SSRF guard, `lib/push/endpoint.ts`, re-checked before every send). Keys must be a
  65-byte P-256 point and 16-byte secret. Max 20 devices per person (oldest
  dropped). A browser already registered to someone else moves to whoever turns it
  on (shared device).
- **Actions** (`app/actions/push.ts`, signed-in users, own rows only):
  `getPushPublicKey`, `getPushDeviceStatus(endpoint)`, `savePushSubscription`
  (30/hour), `removePushSubscription(endpoint)`, `sendTestPush(endpoint)` (10 per
  10 min; this device only; refused when `notify_push` is off).
- **Delivery** `sendPushToUser(userId, { title, body?, url?, tag? })`
  (`lib/push/send.ts`): only when the user is active and `notify_push` is on; all
  their devices, 4 at a time; RFC 8291 aes128gcm + VAPID via web-push's
  `generateRequestDetails`, sent with fetch (10 s timeout, no redirects); TTL 1 day,
  Urgency normal, Topic = hash of tag; payload JSON `{title, body, url, tag}` with
  `url` forced to a same-origin path; 404/410 delete the subscription, 2xx sets
  `last_used_at`; never throws, logs only status codes.
- **UI**: `PushToggle` (Settings → Notifications, "Notifications on this device"):
  states unsupported, iOS-not-installed (Share → Add to Home Screen steps; iOS 16.4+),
  blocked (how to re-allow), off, on (+ "Send a test notification"). Permission is
  requested only from the click. `InstallPrompt` (app layout): dismissible banner
  (60 days, localStorage `tt-install-dismissed`) on phones not yet installed —
  Android/Chrome via `beforeinstallprompt`, iOS Safari with Share → Add to Home
  Screen; on desktop only if the browser fires `beforeinstallprompt`; respects
  reduced motion and the safe area. Help: Settings → "Install the app".

## Personal messages in Microsoft Teams and Google Chat (agent T)

Implements `DmProvider` (`lib/chat/types.ts`) as `teamsDmProvider` (`lib/chat/teams-bot.ts`)
and `gchatDmProvider` (`lib/chat/gchat-app.ts`); `lib/chat/dm.ts` calls them. `send()` never
throws and returns `sent | not_linked | not_configured | failed`; 10 s timeout, one retry
on 429/5xx honouring Retry-After (≤ 8 s), one token refresh on 401, no redirects.

- **Settings**: encrypted JSON in `app_settings` (`chatTeamsBot`, `chatGchatApp`, context
  `setting:<key>`); secrets (client secret, service-account key) are write-only, never
  returned. Status (last error / last sent, no secrets) in `chatAppStatus:teams|gchat`.
  Actions `app/actions/chat-apps.ts`: get/save/disconnect/test per provider; save and
  disconnect need the admin's password (shared `integrations-password` counter), tests
  20 per 15 min; everything audited (`admin.chat_teams_*`, `admin.chat_gchat_*`).
  Changing the Teams app or tenant drops existing Teams links. Disconnect deletes the
  config, all links of that provider and the status.
- **Links**: `chat_user_links` (provider `teams` / `gchat`), ref encrypted with context
  `chat_link:<userId>:<provider>`. Only active users with a verified email are matched
  (by email, case-insensitive). Teams ref `{serviceUrl, conversationId, tenantId, userId,
  aadObjectId}`; Google Chat ref `{space, userName}`.
- **Teams** (Bot Framework REST, no SDK): endpoint `POST /api/chat/teams/messages`.
  Accepts Bot Framework tokens (iss `https://api.botframework.com`, keys from the Bot
  Framework OpenID config, aud = app ID, key endorsements must include the channel,
  `serviceurl` claim must equal the activity's) or tokens from the configured Entra
  tenant (iss `login.microsoftonline.com/<tid>/v2.0` or `sts.windows.net/<tid>/`, tid
  must match). Activity tenant must equal the configured tenant; only `personal`
  conversations. serviceUrl must be https on `smba.trafficmanager.net`,
  `*.botframework.com|us`, `*.teams.microsoft.com|us` (http://localhost in development).
  On message / bot added / installationUpdate add: member lookup
  (`GET {serviceUrl}/v3/conversations/{id}/members/{userId}`, email then UPN), link,
  reply. On removal: unlink. Sends an Adaptive Card 1.4 (title, text, FactSet, Open URL).
  Bot token: client credentials from the tenant, scope `https://api.botframework.com/.default`,
  cached. `GET /api/chat/teams/manifest` (admins): zip with manifest 1.17 (bot in
  personal scope, id = app ID, validDomains = APP_URL host, version 1.0.<revision>),
  color.png 192×192, outline.png 32×32.
- **Google Chat** (classic Chat app over HTTP): endpoint `POST /api/chat/gchat/events`.
  Audience mode chosen by the admin: "project number" (iss
  `chat@system.gserviceaccount.com`, keys from its service-account JWKS, aud = project
  number) or "HTTP endpoint URL" (Google ID token, iss accounts.google.com, aud = the
  events URL, email `chat@system.gserviceaccount.com` verified). ADDED_TO_SPACE / MESSAGE
  in a DM links and replies synchronously; REMOVED_FROM_SPACE unlinks; rooms ignored.
  Optional allowed email domains. Sending: service-account JWT (RS256, scope chat.bot,
  aud `https://oauth2.googleapis.com/token`; the key file's token_uri is ignored),
  cached token, `POST /v1/{space}/messages` with cardsV2 + text fallback.
- **Incoming endpoints**: 240 requests/min per IP, body ≤ 256 KB, 503 when not
  configured, 401 for bad tokens, 403 for the wrong tenant.
- **Development only**: a "test server override" base URL per provider (rejected and
  ignored when NODE_ENV is production) points all Microsoft / Google endpoints at a mock.
- **UI**: `TeamsBotCard`, `GchatAppCard` (server components on /admin/chat): status, the
  endpoint URL to copy, setup steps, fields, connected-people count, last error,
  "Download Teams app package", "Send me a test message", "Disconnect".

## Chat channels, personal messages and reminders

- **Admin → Chat & reminders** (`/admin/chat`, `app/actions/chat.ts`, `components/chat/*`).
- **Channel posts** (`chat_channels`, `lib/chat/channels.ts`): kind `slack | teams | gchat`,
  name + incoming-webhook URL (both encrypted, contexts `chat_channel:<id>:name|url`;
  the UI only ever sees the host), scope (workspace = every project, or one project),
  events (`lib/chat/constants.ts`): `task_created`, `status_changed`, `task_done`,
  `task_assigned`, `comment_added`, `task_blocked` (instant) and `due_summary`,
  `daily_summary`, `standup_summary` (weekdays), `friday_report` (Fridays) (daily job).
  Adding a channel or replacing its URL needs the admin's password; edit / pause /
  delete / test are audited (`admin.chat_channel_*`). Test sends are rate-limited.
- **URL allowlist** (`lib/chat/http.ts`): Slack `https://hooks.slack.com/services/…`;
  Google Chat `https://chat.googleapis.com/v1/spaces/<space>/messages?key=…&token=…`;
  Teams Workflows (`*.logic.azure.com`, `*.environment.api.powerplatform.com`,
  `*.logic.azure.us`, path containing `/workflows/`); retired Office 365 connector
  URLs are refused with an explanation. `http(s)://localhost|127.0.0.1` only when
  `NODE_ENV !== "production"`. Every send also passes `lib/mail/host-policy`, never
  follows redirects, times out after 8 s and retries once (network error, 5xx, 429
  honouring Retry-After ≤ 5 s). `last_status / last_error / last_sent_at` are recorded.
- **Rendering** (`lib/chat/render.ts`): Slack Block Kit (plain_text sections, escaped
  mrkdwn fields, a button); Teams `{type:"message", attachments:[{contentType:
  "application/vnd.microsoft.card.adaptive", content: AdaptiveCard 1.4}]}` using
  RichTextBlock/TextRun (no markdown parsing); Google Chat `cardsV2` with HTML-escaped
  widgets. Content: task key, title, project name, status, people's names, link. Never
  notes or comment text; personal tasks are never posted.
- **Events**: `onActivity` (lib/notify.ts) calls `postActivityToChannels`
  (`lib/chat/events.ts`) via `after()` for created / status / assignee / comment (comment
  edits are not posted). A project channel only gets its own project; one message per
  channel per activity (most specific event wins: done > blocked > status changed …).
- **Personal messages** (`lib/chat/dm.ts` `sendDm(user, msg)`): providers in order Slack
  (`lib/chat/slack.ts`), Teams, Google Chat; stops at the first that sends. Honors
  `users.notify_chat`. Slack app: bot token `xoxb-…` (scopes chat:write, users:read,
  users:read.email, im:write), stored encrypted in `app_settings.chatSlackApp`; saving
  runs `auth.test` and needs the password. Users are found with `users.lookupByEmail`
  and cached in `chat_user_links` (`chat_link:<userId>:slack`; "not found" cached 24 h;
  stale ids re-looked-up once); `chat.postMessage` to the user id. 429 → wait
  Retry-After (≤ 10 s) and retry once. Last error / last sent kept in
  `app_settings.chatSlackStatus`. Development-only "Slack API override" for mocks.
- **Notifications → push + chat**: for every notification `onActivity` creates
  (mention, assigned, comment, status), after the response each recipient also gets
  `sendPushToUser` (if `notify_push`) and `sendDm` (if `notify_chat`): one per person per
  event. Email behaviour is unchanged. Notifications created by jobs (blocker radar,
  weekly report) are not pushed.
- **Reminders** (`lib/jobs/reminders.ts`, HOURLY_JOBS `reminders`): per active, verified
  user with at least one channel on, at `reminder_hour` in `users.timezone`. Occurrence
  = today if the local hour has passed, else yesterday; sent at the first run that finds
  it unsent (catch-up), and skipped if another occurrence was sent < 12 h earlier. So a
  once-a-day trigger (Vercel Cron 03:00 UTC) still sends one per person per day. One
  message: overdue / due today / due tomorrow (one-off, assigned, not done, not paused,
  not archived), check-in nudges (daily tasks not checked in today; weekly tasks on the
  person's Friday if not checked in this week) and an optional weekday stand-up prompt
  (`app_settings.reminderSettings.standupPrompt`, off by default). Dedupe in
  `reminders_sent`: kind `run` (subject "") per occurrence, plus one row per task line
  (`overdue | due_today | due_tomorrow | checkin`, subject = task id) and `standup`.
  Delivery: email (`sendReminderEmail`) if `email_reminders`, push if `notify_push`,
  chat if `notify_chat`.
- **Channel digests** (`lib/jobs/channel-digest.ts`, DAILY_JOBS `chat-digests`): UTC days;
  claimed once per channel per day (`app_settings.chatDigest:<channelId>`). Daily summary
  = per project counts (due today / overdue / done yesterday); due list = up to 20 tasks
  with assignee; stand-up = per person done yesterday / in progress / blocked (project
  tasks only, via `buildStandup`); Friday report = `reportSummary` per project (max 10).
- **Settings → Notifications** (`components/chat/notification-prefs-form.tsx`): email
  mentions, digest, reminders by email, reminder hour (shows time zone), push toggle +
  `<PushToggle/>`, chat messages (only when a provider is configured, naming it).

## Public REST API and outgoing webhooks (platform batch, agent A1)

Full reference for integrators: `docs/api.md`.

- **Tokens** (`api_tokens`, `lib/api/tokens.ts`, `app/actions/api-tokens.ts`):
  `tt_<8 a-z0-9>_<32 random bytes base64url>`; stored `prefix` + `token_hash` =
  HMAC-SHA-256(AUTH_SECRET, "api-token:" + token); name encrypted
  (`api_token:<id>:name`); scopes JSON `["read"]` or `["read","write"]`; expiry 30 /
  90 / 365 days / never. Shown once. Max 20 live per user, 20 creations per hour.
  Settings → API tokens (`components/settings/api-tokens-card.tsx`,
  `components/api/tokens-manager.tsx`): list (name, prefix, access, created, last
  used, expiry), create, revoke. Admin → API & webhooks lists every unrevoked token
  and can revoke any. Audit: `api_token.create`, `api_token.revoke`.
- **Auth** (`lib/api/auth.ts` `handleApi`): `Authorization: Bearer`, lookup by hash
  (unique index); one 401 message for unknown / revoked / expired / disabled owner /
  unverified owner. `last_used_at` written at most once a minute. Rate limits in
  `rate_limits`: 600 requests / 10 min per token (`X-RateLimit-*`, 429 +
  `Retry-After`); 30 failed authentications / 15 min per IP, then 429 for that IP.
  No CORS headers. JSON errors `{error:{code,message}}`.
- **Same rules as the UI:** `handleApi` runs the handler inside
  `runAsApiUser(user, fn)` (`lib/api/context.ts`, AsyncLocalStorage);
  `getCurrentUser()` in `lib/auth.ts` returns that user when set. The routes call the
  UI's own server functions (`saveTask`, `deleteTasks`, `setTaskSize`,
  `addLabelToTask`/`removeLabelFromTask`, `listComments`/`addComment`) and
  `lib/data.ts` readers, so access checks, validation, encryption, activity,
  notifications and webhooks are identical. Admin-only actions are not exposed.
- **Endpoints** (`app/api/v1/**`): `GET /me`; `GET /projects`, `/projects/{idOrKey}`;
  `GET/POST /tasks` (filters `project`, `status`, `cadence`, `assignee` (me /
  unassigned / id / email), `updated_since`); `GET/PATCH/DELETE /tasks/{idOrKey}`;
  `GET/POST /tasks/{idOrKey}/comments`; `GET /users` (members of shared projects +
  self; admins: all active). Cursor pagination `limit` (1–200, default 50) / `cursor`
  (opaque, keyset on created_at desc + id). Unknown body fields → 400. Unknown paths →
  JSON 404 (`app/api/v1/[...path]`).
- **Webhooks** (`webhooks`, `webhook_deliveries`, `lib/webhooks/*`,
  `app/actions/webhooks.ts`, Admin → API & webhooks `/admin/api`): name, URL, secret
  encrypted (`webhook:<id>:name|url|secret`); "include content" stored encrypted in
  `app_settings` key `webhook_options:<id>` (context
  `app_settings:webhook_options:<id>`). Create / edit / roll secret / delete need the
  admin's password (10 tries / 15 min); on/off, test and redeliver don't (test +
  redeliver: 30 / 10 min). Max 50 webhooks. URL: https only (http://localhost in
  development), no credentials, `lib/mail/host-policy.ts` rules, re-checked before
  every attempt; redirects not followed. Audit: `webhook.create|update|enable|
  disable|roll_secret|delete|redeliver|auto_disable`.
- **Events:** `recordActivity` calls `emitActivityWebhooks` (created → task.created;
  status → task.status_changed + task.updated; assignee → task.assigned (when set) +
  task.updated; other field kinds → task.updated with `changes`; comment (not edits)
  → comment.created). `deleteTasks` snapshots `task.deleted` before deleting;
  `saveProject` (create) emits `project.created`. `emitEvent(event, data, {projectId})`
  stores one encrypted delivery per matching active hook (payload context
  `webhook_delivery:<id>:payload`) and sends them in `after()`. Personal tasks never
  emit. Notes / comment text only for hooks with include content.
- **Delivery:** POST JSON `{id, event, created_at, data}`; headers
  `X-TeamTracker-Event|Delivery|Timestamp|Signature` (`sha256=` HMAC of
  `"timestamp.body"`); 10 s timeout; 2xx = delivered. Retries 1 m, 5 m, 30 m, 2 h,
  12 h (6 attempts) via hourly job `webhooks` (`runWebhookRetries`, also purges
  finished deliveries older than 30 days) and opportunistically after new emits.
  Rows are claimed (lease 5 min) so no double send. 20 consecutive failed attempts →
  hook turned off, in-app notification (kind `webhook`, href `/admin/api`) to all
  active admins.

## Self-hosting (agent P): Docker, own PostgreSQL, first-run setup

Goal: a client's IT team installs Team Tracker on their own servers/cloud with
their own PostgreSQL. Guides: `docs/self-hosting.md` (Docker) and
`docs/deploy-own-cloud.md` (own Vercel + Neon/Supabase).

- **Drivers** (`lib/db/index.ts`): `DATABASE_URL` on `*.neon.tech` → Neon HTTP
  (unchanged); any other host (or `DB_DRIVER=pg`) → node-postgres `Pool`
  (`DATABASE_POOL_MAX`, default 10); no URL → PGlite (dev). TLS for pg:
  `DATABASE_SSL=verify|require|disable` (else the URL's sslmode; default
  `verify` for non-local hosts), `DATABASE_SSL_CA` for a private CA. The
  exported `db` / `bootstrapDb` API is unchanged; the external database
  feature routes on top as before. `bootstrapPool()` exposes the pg pool.
- **Migrations** (`scripts/migrate.mjs`): Neon at build time as before; plain
  PostgreSQL via node-postgres under a `pg_advisory_lock`, all pending
  migrations in one transaction. `DB_BACKUP_DIR` set + pending migrations (not
  on a brand-new DB) → backup first: `pg_dump -Fc`, else JSON per table; both
  failing aborts. Keeps `DB_BACKUP_KEEP` (10). `--verify-key` (Docker start):
  app_settings `encryptionKeyCheck` (encrypted marker, context
  `setting:encryptionKeyCheck`) must decrypt with `DATA_ENCRYPTION_KEY`, else
  refuse to start; `--new-key` refuses a freshly generated key on a DB with users.
- **Docker**: `Dockerfile` (node:24-alpine, `npm ci`, `next build` with
  `BUILD_STANDALONE=1` → `output: "standalone"` only then; migrate script
  bundled with esbuild; runtime has `pg_dump` 17 + tini; user `node`;
  `HEALTHCHECK` on `/api/health`). `scripts/docker-entrypoint.sh`: loads/creates
  `/data/secrets.env` (0600; DATA_ENCRYPTION_KEY, AUTH_SECRET, CRON_SECRET; env
  wins), loud one-time backup warning, checks env, prints a per-start
  `SETUP_CODE` (unless set), migrates with backup to `/data/backups`, starts
  `server.js`. `docker-compose.yml`: app + postgres:17, volumes, healthchecks,
  commented Caddy.
- **Scheduler** (`lib/scheduler.ts`, started in `instrumentation.ts` when
  `SCHEDULER=on` and not on Vercel): checks every `SCHEDULER_TICK_SECONDS`
  (60); hourly jobs once per UTC hour, daily jobs once per UTC day at/after
  `DAILY_JOBS_HOUR` (3). Lease rows `schedulerLease:hourly|daily` in
  app_settings (bootstrap DB), claimed by one conditional upsert; a "running"
  lease expires after 30 min. One log line per run.
- **Health**: `GET /api/health` → 200 `{ok,version,db:"ok"}` / 503
  `{ok:false,…,db:"unreachable"}` (3 s timeout). Public (proxy matcher skips /api).
- **First-run setup** (`app/setup/**`): with zero users, `/`, `/login` and
  `/signup` redirect to `/setup`; with any user `/setup` is a real 404 (users
  cached per process once seen). Steps: site address (APP_URL vs browser
  origin), admin account (setup code if `SETUP_CODE` set, name, email, password
  + repeat, same validation as sign-up; created as admin and **verified**:
  email may not be configured yet and this person controls the server), then
  `/setup/done` (admins only): email → Admin → Integrations, and "back up your
  key" (shows the secrets file path, never the key). Race-safe: app_settings
  `setupClaim` taken by one conditional upsert (stale after 2 min, kept as
  `done` afterwards) + re-count of users under the claim. Rate limit: bucket
  `setup`, 10 per 15 min per IP. Audit: `setup.first_admin`.

## Effort, estimates and burndowns

- **Task types:** epic, story, task (default), bug, sub-task. Allowed parents: an epic holds stories, tasks and bugs; a story holds tasks, bugs and sub-tasks; a task or bug holds sub-tasks. Parents must be in the same project, and loops are refused. Tasks promoted from a checklist became sub-tasks in migration 0005.
- **Story points:** a whole number 0–100 (picker offers 0, 1, 2, 3, 5, 8, 13, 20, 40, plus Other). The old S/M/L sizes were copied to 1/2/3 points; setting a size through the API or importer also sets the matching points. Points count once, at the highest level that has them: points on tasks beneath a pointed story or epic are ignored in totals, cycle stats, velocity and burndowns.
- **Hours:** an original estimate (`6`, `6h`, `1h 30m`, `2d`; a day is 8 hours, max 1,000 hours) and an optional remaining value set by hand. Otherwise remaining = estimate − time logged (never below 0). Done tasks have nothing left.
- **Task panel → Type and effort:** type, parent, points, estimate, time logged with % against the estimate, remaining, a progress bar, and for tasks with children a roll-up of everything beneath them.
- **Burndown and burnup:** per cycle, in points or hours. Each project has a default unit, which the owner or an admin sets in Reports. History is rebuilt from cycle and status changes; for hours, earlier days add back time logged after them. Tasks without an estimate in the chosen unit count 0 and are called out under the chart.
- **Reports → Effort and burndown:** totals, burndown and burnup for any started cycle, velocity for the last 8 completed cycles (points committed vs done, hours logged), estimate vs logged by epic or story, person and type, and the 10 tasks furthest over their estimate.
- **Elsewhere:** type icons and points on boards, lists and backlog rows; API fields `type`, `points`, `estimate_hours`, `remaining_hours`, `parent` / `parent_id`; webhook change fields; spreadsheet export columns (key, work type, points, estimate, logged and remaining hours); Jira Cloud, Jira CSV and generic CSV imports bring across story points, issue type and estimates (epics still become goals and sub-tasks checklist items).

## Releases, epics and bugs

- **Releases** (project tab): a version such as v1.4 with optional start and release dates and a status (planned, in progress, released). Epics, stories, bugs and tasks are put in a release; their children come along unless they have a release of their own (`tasks.release_id`, inherited through `parent_id`). Each release shows items and points done (points counted once, at the highest pointed level), epics/stories done, open and fixed bugs, the sprints that hold its work, and a burnup from start to release date. Marking it released saves release notes drafted from finished work (What's new, Fixed, Not finished); notes can be edited, redrafted and copied. A released release is locked until reopened. Managing releases needs the project owner or an admin; any member can add items.
- **Epics** (project tab): every epic with progress across everything beneath it, points, open bugs and its release; direct children listed with their own progress. "+ Story" and "+ Bug" create an item already under the epic.
- **Bugs** (project tab): open, high/urgent, fixed in 30 days and fixed in total, filtered by open/fixed and by release.
- **Sprints**: the UI calls cycles "sprints". Code, database, API and webhook field names still say `cycle`.
- API: tasks include `release_id`; webhook `task.updated` reports `release` changes. Exports have a Release column.

## Scrum

- **Roles** (Backlog & sprints → Scrum settings, owner or admin): Product Owner and Scrum Master per project (`projects.product_owner_id`, `scrum_master_id`). The Product Owner can order the backlog; both can plan, start and complete sprints, as can the owner and admins.
- **Product Goal** and **Definition of Done** per project (encrypted). The DoD shows as a checklist on each story, task and bug (`task_dod_checks`); marking a task done with unticked items shows a warning, it doesn't block.
- **Ranked product backlog** (`tasks.rank`, lower first; unranked after ranked, by number). Drag by the handle, or focus it and use ↑ ↓ Home End.
- **Sprints** of 1–4 weeks with a **sprint goal**. Starting a sprint early moves its start to today and keeps its length. `cycles.started_at` records the real start.
- **Sprint planning** ("Plan"): working days, each member's days off and focus hours (`sprint_capacity`), average velocity of the last 3 completed sprints, a suggestion scaled by availability, and warnings when the sprint holds more points or hours than that.
- **Sprint page** (`/projects/:id/sprints/:sprintId`): sprint report rebuilt from activity (committed at start, added after start, removed, completed, not completed), burndown, **sprint review** (goal met yes/no, notes, items to demo) and **retrospective** (Went well, To improve, Actions; votes; an action can become a task in the next planned sprint).
- **Planning poker** in the task panel ("Estimate together"): one open round per task, secret votes from the deck 0–100, ?, coffee; reveal, then accept the card nearest the average (sets story points) or vote again. The panel refreshes every 4 s while a round is open.
- **Reports → Effort and burndown → Flow and forecast**: cumulative flow for the last 30 days (from status activity) and a forecast of sprints left at the average velocity of the last 3 sprints.

## Custom fields and workflow

- Per project (Fields & workflow, owner or admin): up to 25 fields of type text, number, pick-list, date or yes/no (`project_fields`, values encrypted in `task_field_values`). A field can be "needed before Done".
- Workflow rules (`project_transitions`): when set, only listed status moves are allowed. Every status must stay reachable and leavable. Enforced in the task form, status changes, bulk changes, board moves and the REST API (through the same save path). Field changes record `field` activity (webhook field `custom_field`).

## Agile menu, groups, menu rules and project sections

- **Agile in the sidebar** (Tuleap-style project navigation): the projects a person is on (up to 10; admins see the ones they're on), each expanding to its visible sections, its active sprints (to the sprint page) and in-progress releases. Project tabs follow `?tab=` so links open the right one.
- **Create in context**: the backlog and sprint add box picks a kind (story, task, bug, epic); releases have New item; epics have Story, Task, Bug; the task panel has "Add under this" with the kinds allowed beneath (epic → story, task, bug; story → task, bug, sub-task; task or bug → sub-task). One server action (`createItem`) creates and places the item, and removes it again if placing fails.
- **Groups** (Admin → Groups): named sets of people. A group added to a project makes everyone in it a member; people added to the group later join automatically, and leave when removed (unless also added by hand). `project_members.direct` tells the two apart, so every existing membership check keeps working.
- **Members tab**: people (owner, added by hand, via group) and groups; the owner or an admin adds and removes them.
- **Menu rules** (Admin → Menus): each sidebar menu (Inbox, Tasks, Projects, Agile, Stand-up, Reports, Export, Why) can be switched off, limited to some groups or people, or hidden from some. Hidden menus also send the page back to Today. Admins always see everything. Today and Settings always stay.
- **Project sections** (project → Sections, owner or admin): the same rules for Board, Backlog & sprints, Releases, Epics, Bugs, Goals, Recurring, All tasks and Members. A switched-off section is hidden from everyone; the owner and admins ignore allow / hide lists. The sprint page follows Backlog & sprints.
- Tables: `user_groups`, `user_group_members`, `project_groups`, `nav_settings`, `nav_grants` (migration 0008, additive).

## Tuleap-style planning: releases hold sprints

- `cycles.release_id` (migration 0009): a sprint belongs to a release (Tuleap: Release > Sprint). Sprints made before stay outside releases and show under "Sprints without a release".
- **Backlog** (project tab, formerly "Backlog & sprints"): top backlog on the left (open items with no release, own or inherited, and not in a live sprint), releases on the right (not shipped) with items, points, progress and their sprints. Drag rows onto a release; "New release" here.
- **Release page** `/projects/[id]/releases/[releaseId]`: Planning (release backlog left, the release's sprints right, "New sprint" creates the sprint in the release, drag between them), Overview (the release card: counts, burnup, notes, status), Taskboard (board of the release's items).
- **Sprint page**: breadcrumb Project › Backlog › Release › Sprint; tabs Overview (report, burndown), Taskboard, Review & retro.
- **Placement rules** (`placeItem`): into a sprint → also into the sprint's release; to a release backlog → out of any live sprint, in that release; to the top backlog → out of sprint and release. Editing a sprint into a release pulls its items into the release. Completing a release sprint rolls unfinished work to the release's next planned sprint, else to the release backlog.
- **Sidebar**: under each project, current releases (open, in progress or dated around today; up to five) with their current sprints, as Tuleap's sidebar does.

## Scrum rules, agile extras and timeline charts

- **Sprint goal lock**: `setSprintGoal` refuses once a sprint is active or completed.
- **Cancel sprint** (`cancelSprint`): Product Owner only (owner or admin when no PO is set). Sets `cycles.cancelled_at` and completes the sprint; unfinished items go back to the release backlog. Cancelled sprints are left out of velocity, forecasts and the team table. Audit entry `sprint.cancel`.
- **Adding to a running sprint** (`placeItem`) returns `needsConfirm`; the UI asks "Add anyway".
- **Done means Done** (`projects.enforce_dod`): moving to Done is refused until every DoD check on the item is ticked.
- **WIP limits** (`board_wip_limits`): per column (base status or custom column), set by the owner or an admin; shown as `n/limit`, red when over. Display only, as in Tuleap Kanban.
- **Taskboard** (release and sprint pages): swimlane per backlog item, children as cards per status column; drag uses `moveTask` (workflow rules apply); add a child in place; collapse rows; hide finished rows.
- **Impediments** (sprint Overview): open items Blocked (days since the status change) or waiting on unfinished dependencies (days since the link was made).
- **Load vs capacity** (sprint Overview): estimate hours per assignee over the sprint's items and their children, against capacity hours.
- **Forecast vs deadline** (`lib/timeline.ts`): pace = average done points of the last 3 finished sprints; finish = today + remaining ÷ pace × sprint length. Status: done, on_track, at_risk (< 3 days of slack), late (after the date, or the date passed with work open), unknown (no pace), no_deadline. Shown on release lanes, release cards, release Overview, Reports and the portfolio timeline.
- **Charts**: release burndown next to the burnup; sprint burnup next to the burndown; project burnup in Reports (scope grows as items are created; ideal line to the target date; dashed forecast to the finish day; "Due" marker); points done per person per sprint (last 6 sprints).
- **Portfolio timeline** `/reports/timeline` (needs the Reports menu): projects (start → target), releases, sprints, Today line, dashed forecast extension when late, with a table view.

## Import: create destinations in the dropdowns, warn about duplicates

- **Statuses** map to a base status, an existing board column of the destination projects (matched by name), or `{ column, category }` for a new column. The engine creates the column per destination project (`project_statuses`), after the last column of its category; a board with no columns of its own first gets the four standard columns. Imported tasks get `custom_status_id`.
- **Other columns** (spreadsheets: every column the reader doesn't use, `SourceIssue.extra`) map to custom fields by name: existing, or new with kind text / number / select / date. Values are coerced per kind (numbers, loose dates); new choice values are appended to a select field's options (up to 100).
- **Name clashes**: a new column or field name that already exists, or two columns into one field, shows an amber note under the dropdown and a "Continue anyway?" dialog before the preview. Continuing uses the existing column / field.
- **Duplicates**: the preview scans up to 1,000 items (15 s) for titles already in an existing destination project or repeated in the source (items imported before, sub-tasks and epics-as-goals excluded). With any found, Start becomes "Skip duplicates and start" / "Import anyway" (`mapping.duplicates`). Skipped duplicates are counted (`counts.duplicates`, also in `skipped`).
- Identical spreadsheet rows now each get their own identity (`CsvIndex.repeats`, index v3), so "Import anyway" brings in every copy, while re-importing the same file still skips rows imported before.
- **Undo** removes the fields it created unless values were entered since, and the board columns it created unless tasks sit in them.


## User guide (/guide)

A page for everyone, linked in the sidebar under Account (User guide). Tabs (?tab=): Start here (animated
board picture, role tiles, paths, all guides), Who can do what (plain-language roles: Everyone, Project
member, Project owner, Product Owner, Scrum Master, Admin, plus a side-by-side table; text checked against
canManageProject / canRunSprints / canRankBacklog / canCancelSprints), How to (step-by-step guides with
Back/Next, ticked steps kept in localStorage, a button per step that opens the screen), Install & deploy
(on-prem Docker, own cloud, backup/upgrade, a separate demo site; matches docs/self-hosting.md and
docs/deploy-own-cloud.md), Workflows, What is… (glossary), Every screen (lib/help.ts, same text as the Help
panel). Search covers all of it and opens the exact step. Admin-only guides and admin screens are hidden from
members; Issue licences only shows to the licence issuer. Content: lib/guide.ts (types, roles, glossary) and lib/guide-content.ts (guides, workflows; server-only). Animations use
tw-animate-css and tt-guide-* keyframes in globals.css, and stop under prefers-reduced-motion.
Rule: anything the guide says must be true in the app; change the guide with the feature.
Security rules for the guide: the guides and workflows live in lib/guide-content.ts (server-only) and the page
sends each person only what they may see (admin guides, install guides and admin screens go to admins only).
Never show routes, file paths, internal addresses or personal email addresses in guide or help text; say where
things are in words ("Sidebar → Administration → Groups"). The licence-issuing tool is never described in the
guide or the help.
