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

Playwright 1.65.2 is installed at
`/private/tmp/claude-501/s/764653632173/scratchpad/shots/node_modules`.
A signed-in **member** session is saved at
`/private/tmp/claude-501/s/764653632173/scratchpad/shots/state.json` (demo user,
owner of project "Website relaunch" with tasks). Put your scripts in
`/private/tmp/claude-501/s/764653632173/scratchpad/shots/<your-agent>/` and run
them with node from inside `/private/tmp/claude-501/s/764653632173/scratchpad/shots`.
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
  `@electric-sql/pglite-socket` **in your scratchpad folder only** (not the repo)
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
