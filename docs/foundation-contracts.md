# Foundation contracts (implemented; read the source for details)

- `lib/key-format.ts` (client-safe): `PROJECT_KEY_RE`, `PERSONAL_PREFIX = "T"`,
  `formatTaskKey(projectKey | null, number)`, `parseTaskKey(key)` →
  `{ prefix, number, personal } | null`, `suggestProjectKey(name, taken?)`.
  Existing projects were backfilled with keys `P1`, `P2`…
- `lib/keys.ts` (server): re-exports the above + `allocateTaskNumber(projectId | null)`.
- `lib/activity.ts`: `ActivityKind`, `ActivityData`, `ActivityEvent { id, taskId,
  actorId, kind, data, createdAt }`, `activityCtx(id)`, `decodeActivityData(id, data)`,
  `recordActivity({ taskId, actorId, kind, data? })` → `ActivityEvent | null`
  (never throws; calls `onActivity`).
- `lib/notify.ts`: `NotificationKind`, `onActivity(event)` (stub, owned by agent C),
  `watch(taskId, userId)`, `unwatch(taskId, userId)`.
- `lib/crypto.ts`: `encryptBytes(buf, ctx)`, `decryptBytes(buf, ctx)` (+ existing
  `encrypt`, `decrypt`, `encryptOpt`, `decryptOpt`).
- `lib/mail/transport.ts`: `MailMessage { to, subject, html, text }`, `sendMail(msg)`.
  `lib/email.ts` `deliver()` calls it.
- `lib/data.ts`: `TaskView` has `key, number, size, goalId, cycleId,
  customStatusId, position, parentId, labelIds`; `ProjectView.key`;
  `TaskFilters.ids`; `getTask(user, id)`, `getTaskByKey(user, key)`;
  access helpers `accessibleProjectIds`, `canAccessProject`, `canManageProject`,
  `canAccessTask`; `listMembers()`; `ctx` encryption-context helpers.
- `app/actions/task-detail.ts`: `getTaskDetail(keyOrId)` → `{ ok: true, detail:
  { task, project, assignees, projects, members, canEdit } } | { ok: false, error }`.
- Task panel: `useOpenTask()` from `components/task-panel/use-open-task.ts` →
  `{ open(key), close() }` (URL `?task=KEY`, history.pushState). `TaskPanelHost`
  mounted in the app layout. `TaskDetail` renders sections in order: Planning,
  Checklist, Labels, Dependencies, Attachments, Time, Comments, Activity.
  Section props: `TaskSectionProps = { taskId, taskKey, canEdit }`
  (`components/task-panel/types.ts`). Frame: `TaskSection({ title, actions?, children })`
  (`components/task-panel/task-section.tsx`). `WatchButton({ taskId })` stub.
  Full page: `/t/[key]`.
- `NotificationBell({ className? })` (stub link to /inbox) in the top bar.
- Project page tabs: `BacklogTab`, `GoalsTab` with props `{ projectId, canManage }`.
- Jobs `(now?: Date) => Promise<string>`: `runDigests` (lib/jobs/digests.ts),
  `runBlockerRadar` (lib/jobs/blockers.ts), `runFridayReports` (lib/jobs/reports.ts,
  Friday-only), `rollCycles` (lib/jobs/cycles.ts). Cron: `GET /api/cron/daily`
  with `Authorization: Bearer $CRON_SECRET`. Test locally by calling the job
  functions or the route with a CRON_SECRET you set only in your test process.
- Placeholder pages: `/inbox`, `/standup`, `/reports`, `/admin/integrations`.
- Dependencies already installed (do NOT run npm install): `@dnd-kit/core`,
  `@dnd-kit/sortable`, `@dnd-kit/utilities`, `pg`, `@types/pg`, `nodemailer`,
  `@types/nodemailer`.
