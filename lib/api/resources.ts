import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth";
import { accessibleProjectIds, getTask, getTaskByKey, listMembers, listProjects, type TaskView } from "@/lib/data";
import { ApiError, badRequest, notFound } from "./errors";
import type { ApiUser } from "./serializers";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A task the user can see, by uuid or key (`WEB-12`), else 404. */
export async function resolveTask(user: CurrentUser, idOrKey: string): Promise<TaskView> {
  const v = decodeURIComponent(idOrKey).trim();
  const task = UUID_RE.test(v) ? await getTask(user, v.toLowerCase()) : await getTaskByKey(user, v);
  if (!task) throw notFound("Task");
  return task;
}

/** A project the user can see, by uuid or key (`WEB`), including archived ones. */
export async function resolveProject(user: CurrentUser, idOrKey: string) {
  const v = decodeURIComponent(idOrKey).trim();
  const all = await listProjects(user, { includeArchived: true });
  const p = UUID_RE.test(v) ? all.find((x) => x.id === v.toLowerCase()) : all.find((x) => x.key === v.toUpperCase());
  return p ?? null;
}

/**
 * People the caller can see: everyone for admins (as in the admin pages), else the
 * active members of projects the caller belongs to, plus the caller.
 */
export async function visibleUsers(user: CurrentUser): Promise<ApiUser[]> {
  const ids = await accessibleProjectIds(user);
  if (ids === "all") return (await listMembers()).map((m) => ({ id: m.id, name: m.name, email: m.email }));
  const u = schema.users;
  const rows = ids.length
    ? await db
        .selectDistinct({ id: u.id, name: u.name, email: u.email })
        .from(schema.projectMembers)
        .innerJoin(u, eq(u.id, schema.projectMembers.userId))
        .where(and(inArray(schema.projectMembers.projectId, ids), eq(u.status, "active")))
        .orderBy(asc(u.name))
    : [];
  if (!rows.some((r) => r.id === user.id)) rows.push({ id: user.id, name: user.name, email: user.email });
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

/** Resolves an assignee given as a user id or an email to a visible user's id. */
export async function resolveAssignee(user: CurrentUser, value: string): Promise<string> {
  const v = value.trim().toLowerCase();
  const people = await visibleUsers(user);
  const hit = UUID_RE.test(v) ? people.find((p) => p.id === v) : people.find((p) => p.email.toLowerCase() === v);
  if (!hit) throw badRequest("Unknown assignee. Use the id or email of someone who shares a project with you.");
  return hit.id;
}

/** Turns a zod error into a 400 with a readable message naming the field. */
export function zodFail(err: z.ZodError): ApiError {
  const issue = err.issues[0];
  const path = issue.path.join(".");
  if (issue.code === "unrecognized_keys") return badRequest(`Unknown field(s): ${issue.keys.join(", ")}.`);
  return badRequest(path ? `${path}: ${issue.message}` : issue.message);
}
