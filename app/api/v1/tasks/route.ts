import { handleApi, readJson } from "@/lib/api/auth";
import { pageParams, paginate } from "@/lib/api/pagination";
import { serializeTasks } from "@/lib/api/serializers";
import { badRequest, notFound } from "@/lib/api/errors";
import { resolveAssignee, resolveProject } from "@/lib/api/resources";
import { createTask } from "@/lib/api/task-writes";
import { listTasks, type TaskFilters } from "@/lib/data";
import { CADENCES, STATUSES } from "@/lib/constants";

const list = (v: string | null) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/**
 * GET /api/v1/tasks?project=&status=&assignee=&cadence=&updated_since=&limit=&cursor=
 * Tasks the caller can see (same rules as the app), newest first.
 */
export function GET(req: Request) {
  return handleApi(req, { scope: "read" }, async ({ user }) => {
    const url = new URL(req.url);
    const sp = url.searchParams;
    const page = pageParams(url);
    const f: TaskFilters = { includePaused: true };

    const project = sp.get("project");
    if (project === "none") f.personalOnly = true;
    else if (project) {
      const p = await resolveProject(user, project);
      if (!p) throw notFound("Project");
      f.projectIds = [p.id];
    }
    const status = list(sp.get("status"));
    if (status.some((s) => !(STATUSES as readonly string[]).includes(s))) {
      throw badRequest(`status must be one or more of: ${STATUSES.join(", ")}.`);
    }
    if (status.length) f.status = status as TaskFilters["status"];
    const cadence = list(sp.get("cadence"));
    if (cadence.some((c) => !(CADENCES as readonly string[]).includes(c))) {
      throw badRequest(`cadence must be one or more of: ${CADENCES.join(", ")}.`);
    }
    if (cadence.length) f.cadence = cadence as TaskFilters["cadence"];
    const assignee = sp.get("assignee");
    if (assignee === "me" || assignee === "unassigned") f.assigneeId = assignee;
    else if (assignee) f.assigneeId = await resolveAssignee(user, assignee);

    let since: Date | null = null;
    const rawSince = sp.get("updated_since");
    if (rawSince) {
      since = new Date(rawSince);
      if (!/^\d{4}-\d{2}-\d{2}/.test(rawSince) || Number.isNaN(since.getTime())) {
        throw badRequest("updated_since must be an ISO 8601 date or date-time, e.g. 2026-01-31T09:00:00Z.");
      }
    }

    let tasks = await listTasks(user, f);
    if (since) tasks = tasks.filter((t) => t.updatedAt >= since);
    const res = paginate(tasks, (t) => ({ at: t.createdAt, id: t.id }), page);
    return { data: await serializeTasks(res.items), next_cursor: res.next_cursor, has_more: res.has_more };
  });
}

/** POST /api/v1/tasks : create a task (write scope). */
export function POST(req: Request) {
  return handleApi(req, { scope: "write", status: 201 }, async ({ user }) => {
    const task = await createTask(user, await readJson(req));
    const [data] = await serializeTasks([task]);
    return { data };
  });
}
