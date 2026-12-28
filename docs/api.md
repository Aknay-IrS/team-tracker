# Team Tracker REST API (v1) and webhooks

The API lets your own scripts and tools read and update Team Tracker. Webhooks tell
your tools when something changes. Both run on your own Team Tracker install; nothing
is sent anywhere unless an admin adds a webhook.

- Base URL: `https://<your-team-tracker>/api/v1`
- JSON in, JSON out (UTF-8). Dates are `YYYY-MM-DD`, timestamps ISO 8601 in UTC.
- Every object has a `id` (UUID). Tasks also have a human `key` such as `WEB-12`
  (`T-7` for personal tasks); projects have a `key` such as `WEB`. Anywhere a path
  takes `{idOrKey}` you can use either.

Contents: [Authentication](#authentication) · [Errors](#errors) · [Rate limits](#rate-limits) ·
[Pagination](#pagination) · [Endpoints](#endpoints) · [Webhooks](#webhooks)

---

## Authentication

Every request needs a personal API token:

```
Authorization: Bearer tt_ab12cd34_Q2xhc3NpZmllZC1leGFtcGxlLXRva2VuLWRvbnQtdXNl
```

- Create tokens in **Settings → API tokens**. Pick a name, the access (**Read only**
  = scope `read`; **Read and write** = scopes `read` + `write`) and an expiry (30, 90
  or 365 days, or never). The token is shown **once**; Team Tracker stores only an
  HMAC-SHA-256 fingerprint of it.
- Format: `tt_<8 lowercase letters/digits>_<43 base64url characters>`. The first part
  (`tt_ab12cd34`) is the token's prefix, shown in lists so you can recognise it.
- A token **acts as its owner**, with exactly the access that person has in the app:
  the same project membership rules, the same "who may delete" rules. Admin-only
  operations (users, settings, integrations, webhooks) are not available through the
  API in v1.
- A token stops working when it is revoked (by its owner in Settings, or by an admin
  in **Admin → API & webhooks**), when it expires, or when its owner's account is
  disabled.
- Up to 20 live tokens per person.
- The API is meant for server-to-server use. It sends no CORS headers, so browsers
  on other sites can't call it.

Check a token:

```sh
curl -s https://tracker.example.com/api/v1/me \
  -H "Authorization: Bearer $TT_TOKEN"
```

```json
{
  "data": {
    "id": "8a0d20f3-214f-4433-9de9-feffa8c29c1f",
    "name": "Asha Rao",
    "email": "asha@example.com",
    "role": "member",
    "timezone": "Asia/Kolkata",
    "token": { "prefix": "tt_ab12cd34", "scopes": ["read", "write"], "expires_at": "2027-03-15T10:00:00.000Z" }
  }
}
```

## Errors

Errors always look like this:

```json
{ "error": { "code": "validation_failed", "message": "due_date: use the format YYYY-MM-DD" } }
```

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `validation_failed` | A field or query parameter is invalid, an unknown field was sent, bad `limit` / `cursor` |
| 400 | `invalid_json` | The body isn't valid JSON or isn't a JSON object |
| 401 | `unauthorized` | Missing, malformed, unknown, revoked or expired token, or the owner is disabled (one message for all, on purpose) |
| 403 | `insufficient_scope` | A write request with a read-only token |
| 403 | `forbidden` | You can see it but may not do this (e.g. delete someone else's task) |
| 404 | `not_found` | It doesn't exist **or you can't see it** (no difference, so access can't be probed) |
| 413 | `validation_failed` | Body larger than 64 KB |
| 415 | `invalid_json` | `Content-Type` isn't `application/json` |
| 429 | `rate_limited` | Too many requests; see `Retry-After` |
| 500 | `internal_error` | Something went wrong on our side |

## Rate limits

- **Per token:** 600 requests per 10 minutes. Every authenticated response carries
  `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` (Unix seconds).
  Over the limit you get `429` with `Retry-After` (seconds).
- **Per IP, failed authentication:** after 30 failed authentications in 15 minutes,
  every request from that address gets `429` until the window ends, even with a
  valid token.

## Pagination

List endpoints return a page and a cursor:

```json
{ "data": [ … ], "next_cursor": "WyIyMDI2LTEyLTE1VDEzOjU5OjQ1LjEwNVoiLCI4YzY3…", "has_more": true }
```

- `?limit=` 1–200, default 50.
- Pass `?cursor=<next_cursor>` (with the same filters) for the next page. When
  `has_more` is `false`, `next_cursor` is `null`.
- Tasks, projects and comments are ordered **newest first** by creation time; the
  order is stable while you page. Users are ordered by name.

```sh
cursor=""
while :; do
  page=$(curl -s "https://tracker.example.com/api/v1/tasks?limit=200${cursor:+&cursor=$cursor}" -H "Authorization: Bearer $TT_TOKEN")
  echo "$page" | jq -r '.data[] | "\(.key)\t\(.status)\t\(.title)"'
  cursor=$(echo "$page" | jq -r '.next_cursor // empty')
  [ -z "$cursor" ] && break
done
```

---

## Endpoints

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/me` | read |
| GET | `/projects` | read |
| GET | `/projects/{idOrKey}` | read |
| GET | `/tasks` | read |
| POST | `/tasks` | write |
| GET | `/tasks/{idOrKey}` | read |
| PATCH | `/tasks/{idOrKey}` | write |
| DELETE | `/tasks/{idOrKey}` | write |
| GET | `/tasks/{idOrKey}/comments` | read |
| POST | `/tasks/{idOrKey}/comments` | write |
| GET | `/users` | read |

Writes go through the same code as the app: the same validation, encryption at rest,
activity history, notifications (mentions, assignments, watchers) and webhooks.

### GET /me

The token's owner and the token. See [Authentication](#authentication).

### GET /projects

Projects you can see (members see projects they belong to; admins see all),
archived ones included.

Query: `status` (comma-separated: `active`, `on_hold`, `completed`, `archived`),
`limit`, `cursor`.

```sh
curl -s "https://tracker.example.com/api/v1/projects?status=active" -H "Authorization: Bearer $TT_TOKEN"
```

```json
{
  "data": [
    {
      "id": "54eb7d64-77cc-4b0c-a7b5-bc02d008b8f0",
      "key": "WEB",
      "name": "Website relaunch",
      "description": "New marketing site",
      "color": "indigo",
      "status": "active",
      "owner_id": "8a0d20f3-214f-4433-9de9-feffa8c29c1f",
      "member_ids": ["8a0d20f3-214f-4433-9de9-feffa8c29c1f", "2840933b-0d77-4c15-9ad9-7b71496aecec"],
      "start_date": "2026-11-01",
      "target_date": "2027-02-28",
      "task_count": 42,
      "done_count": 17,
      "can_manage": true,
      "created_at": "2026-11-01T09:12:00.000Z"
    }
  ],
  "next_cursor": null,
  "has_more": false
}
```

### GET /projects/{idOrKey}

One project, by id or key (`/projects/WEB`, case-insensitive). `404` if you can't see it.
Response: `{ "data": <project> }`.

### GET /tasks

Tasks you can see: tasks in your projects plus your personal tasks (ones you created
or are assigned). Admins see all tasks. Paused tasks are included (`"paused": true`).
Tasks of archived projects are left out unless you filter by that project.

| Query | Meaning |
| --- | --- |
| `project` | Project id or key; `none` = personal tasks only |
| `status` | Comma-separated: `todo`, `in_progress`, `blocked`, `done` |
| `cadence` | Comma-separated: `once`, `daily`, `weekly` |
| `assignee` | `me`, `unassigned`, a user id or an email |
| `updated_since` | ISO date or date-time; tasks changed at or after it |
| `limit`, `cursor` | [Pagination](#pagination) |

```sh
curl -s "https://tracker.example.com/api/v1/tasks?project=WEB&status=todo,in_progress&assignee=me" \
  -H "Authorization: Bearer $TT_TOKEN"
```

A task:

```json
{
  "id": "8c67f144-a22d-4cd0-8852-09ddc762c2ec",
  "key": "WEB-12",
  "number": 12,
  "title": "Write launch announcement",
  "notes": "Draft in the shared drive.",
  "status": "in_progress",
  "priority": "high",
  "cadence": "once",
  "paused": false,
  "due_date": "2027-01-15",
  "size": "m",
  "type": "story",
  "points": 5,
  "estimate_hours": 6,
  "remaining_hours": null,
  "parent_id": "0b6e…",
  "release_id": null,
  "project": { "id": "54eb7d64-77cc-4b0c-a7b5-bc02d008b8f0", "key": "WEB", "name": "Website relaunch" },
  "assignee": { "id": "2840933b-0d77-4c15-9ad9-7b71496aecec", "name": "Ravi Kumar" },
  "created_by_id": "8a0d20f3-214f-4433-9de9-feffa8c29c1f",
  "labels": [{ "id": "1f0c…", "name": "marketing" }],
  "completed_at": null,
  "created_at": "2026-12-15T13:59:45.105Z",
  "updated_at": "2026-12-15T14:20:01.448Z",
  "url": "https://tracker.example.com/t/WEB-12"
}
```

`status` values: `todo`, `in_progress`, `blocked`, `done`. `priority`: `low`, `medium`,
`high`, `urgent`. `size`: `s`, `m`, `l` or `null` (older sizing; setting it also sets
`points` to 1, 2 or 3). `type`: `epic`, `story`, `task`, `bug`, `subtask`. `points`: story
points, a whole number 0–100, or `null`. `estimate_hours`: the original estimate.
`remaining_hours`: set by hand, or `null` when it's worked out as the estimate minus
time logged. `parent_id`: the task this one sits under, or `null`. `release_id`: the release
(version) the task was put in, or `null`; a task without one ships with its parent's. `cadence`: `once`
(a normal task), `daily` or `weekly` (routines; their status is always `todo` and they
have no due date).

**Sync pattern:** remember the time of your last sync and ask for
`?updated_since=<that time>`; page through all results.

### GET /tasks/{idOrKey}

One task, by id or key (`/tasks/WEB-12`, `/tasks/web-12`). `404` if it doesn't exist
or you can't see it. Response: `{ "data": <task> }`.

### POST /tasks

Creates a task. Returns `201` and `{ "data": <task> }`.

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string, required | 1–300 characters |
| `notes` | string or null | up to 10,000 characters |
| `project` | string or null | project id or key; omitted / null = a personal task |
| `cadence` | `once` (default), `daily`, `weekly` | |
| `status` | default `todo` | ignored (`todo`) for daily / weekly |
| `priority` | default `medium` | |
| `assignee` | string or null | user id or email; omitted = you. Must be someone who shares a project with you, and (unless you are an admin) a member of the task's project |
| `due_date` | `YYYY-MM-DD` or null | one-off tasks only |
| `size` | `s`, `m`, `l` or null | older sizing; also sets `points` |
| `type` | `epic`, `story`, `task` (default), `bug`, `subtask` | |
| `points` | whole number 0–100, or null | story points |
| `estimate_hours` | number 0–1000, or null | e.g. `1.5` |
| `remaining_hours` | number 0–1000, or null | null = estimate minus time logged |
| `parent` | string or null | id or key of a task in the same project. An epic holds stories, tasks and bugs; a story holds tasks, bugs and sub-tasks; a task or bug holds sub-tasks |
| `labels` | array of strings | names (case-insensitive) or ids of existing labels, max 50 |

Unknown fields are rejected with `400`, so typos don't silently do nothing.

```sh
curl -s https://tracker.example.com/api/v1/tasks \
  -H "Authorization: Bearer $TT_TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Fix checkout bug","project":"WEB","priority":"urgent","assignee":"ravi@example.com","due_date":"2027-01-10","labels":["bug"]}'
```

### PATCH /tasks/{idOrKey}

Changes only the fields you send. Same fields as `POST` except `cadence`. Send `null`
to clear `notes`, `due_date`, `size`, `points`, `estimate_hours`, `remaining_hours`,
`parent`, `assignee` (unassign) or `project` (make it personal). If a create is refused
because of `type` or `parent`, no task is made. `labels` replaces the whole set. Moving a task to another project gives
it a new key in that project. Returns `{ "data": <task> }`.

```sh
curl -s -X PATCH https://tracker.example.com/api/v1/tasks/WEB-12 \
  -H "Authorization: Bearer $TT_TOKEN" -H "Content-Type: application/json" \
  -d '{"status":"done"}'
```

Each change is recorded in the task's activity history, notifies watchers as in the
app and fires webhooks.

### DELETE /tasks/{idOrKey}

Deletes a task, with the app's rule: you created it, you own its project, or you are
an admin. Otherwise `403`. Returns `204` with no body.

### GET /tasks/{idOrKey}/comments

Comments on a task, newest first. Query: `limit`, `cursor`.

```json
{
  "data": [
    {
      "id": "c57110bf-5aa1-4350-a813-219ba529ede1",
      "task_id": "8c67f144-a22d-4cd0-8852-09ddc762c2ec",
      "author": { "id": "8a0d20f3-214f-4433-9de9-feffa8c29c1f", "name": "Asha Rao" },
      "body": "Looks good, @Ravi Kumar please ship it",
      "body_raw": "Looks good, @[Ravi Kumar](2840933b-0d77-4c15-9ad9-7b71496aecec) please ship it",
      "mentions": ["2840933b-0d77-4c15-9ad9-7b71496aecec"],
      "created_at": "2026-12-15T13:59:45.737Z",
      "edited_at": null
    }
  ],
  "next_cursor": null,
  "has_more": false
}
```

### POST /tasks/{idOrKey}/comments

Body: `{ "body": "text" }` (up to 5,000 characters). To mention someone, write
`@[Name](userId)`; mentions of people who can't see the task become plain text.
Mentioned people are notified as in the app. Returns `201` and `{ "data": <comment> }`.

```sh
curl -s https://tracker.example.com/api/v1/tasks/WEB-12/comments \
  -H "Authorization: Bearer $TT_TOKEN" -H "Content-Type: application/json" \
  -d '{"body":"Deployed to staging."}'
```

### GET /users

People you can see: active members of the projects you belong to, plus you. Admins
see every active user. Use these ids or emails for `assignee`.

```json
{ "data": [{ "id": "2840933b-0d77-4c15-9ad9-7b71496aecec", "name": "Ravi Kumar", "email": "ravi@example.com" }], "next_cursor": null, "has_more": false }
```

---

## Webhooks

Admins add webhooks in **Admin → API & webhooks**: a name, an `https://` URL, the
events, optionally one project, and whether to include content. A signing secret
(`whsec_…`) is generated and shown once; **Roll secret** replaces it. URLs and
secrets are encrypted at rest.

URL rules: `https://` only (`http://localhost` is accepted in development); no user
name or password in the URL; link-local and cloud-metadata addresses are refused,
and loopback is refused in production unless `INTEGRATIONS_ALLOW_LOCALHOST=1`. The
address is checked again before every delivery, and redirects are never followed.

### Events

| Event | When |
| --- | --- |
| `task.created` | A task is created in the app or through the API (also when a checklist item becomes a task; bulk imports send no events) |
| `task.updated` | Any recorded change: status, assignee, priority, due date, title, notes, size, goal, sprint (`cycle`), release, labels, board column. One event per change, with `changes` |
| `task.status_changed` | Status changed (also sent as `task.updated`) |
| `task.assigned` | Assigned to someone (also sent as `task.updated`) |
| `task.deleted` | A task is deleted |
| `comment.created` | A comment is added |
| `project.created` | A project is created |
| `ping` | **Send test event** on the admin page |

Tasks without a project (personal tasks) never produce webhook events. A webhook
limited to one project only receives that project's events.

### The request

```
POST <your URL>
Content-Type: application/json
User-Agent: TeamTracker-Webhooks/1.0
X-TeamTracker-Event: task.status_changed
X-TeamTracker-Delivery: 85336a38-f4ef-42eb-bbdd-8ea6cf62a950
X-TeamTracker-Timestamp: 1797343305
X-TeamTracker-Signature: sha256=5d2c…e91f
```

```json
{
  "id": "ada6ad9b-6aac-40ce-ba32-903a2738ec95",
  "event": "task.status_changed",
  "created_at": "2026-12-15T14:01:44.120Z",
  "data": {
    "task": {
      "id": "8c67f144-a22d-4cd0-8852-09ddc762c2ec",
      "key": "WEB-12",
      "title": "Write launch announcement",
      "status": "blocked",
      "priority": "high",
      "cadence": "once",
      "size": "m",
      "due_date": "2027-01-15",
      "assignee": { "id": "2840933b-0d77-4c15-9ad9-7b71496aecec", "name": "Ravi Kumar" },
      "project": { "id": "54eb7d64-77cc-4b0c-a7b5-bc02d008b8f0", "key": "WEB", "name": "Website relaunch" },
      "url": "https://tracker.example.com/t/WEB-12",
      "created_at": "2026-12-15T13:59:45.105Z",
      "updated_at": "2026-12-15T14:01:44.090Z"
    },
    "actor": { "id": "8a0d20f3-214f-4433-9de9-feffa8c29c1f", "name": "Asha Rao" },
    "changes": { "status": { "from": "in_progress", "to": "blocked" } }
  }
}
```

- `id` is the event id. Each webhook gets its own delivery (`X-TeamTracker-Delivery`);
  a **Redeliver** sends the same body (same event `id`) with a new delivery id, so
  de-duplicate on `id`.
- `data.task` is the task as it is when the event is sent. `changes` holds the field
  that changed (`status`, `assignee` (user ids), `priority`, `due_date`, `title`,
  `notes: {"changed": true}`, `size`, `type`, `points`, `estimate_minutes`, `remaining_minutes`, `parent`, `goal`, `cycle` (sprint), `release`, `labels: {"added"|"removed": name}`,
  `board_column`).
- `comment.created` adds `data.comment` = `{ id, author: {id, name}, created_at }`.
- `task.deleted` carries the task as it was just before deletion.
- `project.created` carries `data.project` = `{ id, key, name, status, start_date, target_date, url, created_at }`.
- **Privacy:** people appear as id + name only (no email). Task **notes**
  (`task.notes`) and comment **text** (`comment.body`) are only included when the
  webhook has **Include content** ticked (off by default).
- Events may arrive out of order; use `created_at`.

### Delivery and retries

- Sent right after the change, with a 10-second timeout. Any `2xx` answer counts as
  delivered; the response body is ignored. `3xx` counts as a failure.
- Failed deliveries are retried after **1 min, 5 min, 30 min, 2 h and 12 h** (6
  attempts in total), by the scheduled job (hourly on self-hosted installs; with
  only a daily cron, retries happen at that run) and opportunistically whenever a new
  event is sent.
- After **20 failed attempts in a row** the webhook is turned off and every admin gets
  an in-app notification. Switching it back on resets the counter.
- The admin page lists recent deliveries with their status, HTTP code or error, and
  a **Redeliver** button. Deliveries are deleted after 30 days.

### Verifying the signature

`X-TeamTracker-Signature` is `sha256=` + hex HMAC-SHA-256 of
`"<X-TeamTracker-Timestamp>.<raw request body>"` with the webhook's secret. Verify it
over the **raw** body (before parsing JSON), compare in constant time, and reject
timestamps older than 5 minutes to stop replays.

**Node.js (Express)**

```js
import express from "express";
import { createHmac, timingSafeEqual } from "node:crypto";

const SECRET = process.env.TT_WEBHOOK_SECRET; // whsec_…
const app = express();

app.post("/hooks/team-tracker", express.raw({ type: "application/json" }), (req, res) => {
  const ts = req.get("X-TeamTracker-Timestamp") ?? "";
  const sig = req.get("X-TeamTracker-Signature") ?? "";
  const body = req.body.toString("utf8");
  const expected = "sha256=" + createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");
  const valid = sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!valid || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.sendStatus(401);

  const event = JSON.parse(body);
  console.log(event.event, event.data.task?.key);
  res.sendStatus(204);
});

app.listen(3001);
```

**Python (Flask)**

```python
import hashlib, hmac, json, os, time
from flask import Flask, request, abort

SECRET = os.environ["TT_WEBHOOK_SECRET"].encode()  # whsec_…
app = Flask(__name__)

@app.post("/hooks/team-tracker")
def team_tracker():
    ts = request.headers.get("X-TeamTracker-Timestamp", "")
    sig = request.headers.get("X-TeamTracker-Signature", "")
    body = request.get_data()  # raw bytes
    expected = "sha256=" + hmac.new(SECRET, ts.encode() + b"." + body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected) or abs(time.time() - int(ts or 0)) > 300:
        abort(401)
    event = json.loads(body)
    print(event["event"], event["data"].get("task", {}).get("key"))
    return "", 204
```

Answer quickly (within 10 seconds) and do slow work in the background.
