import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt, decryptOpt } from "./crypto";
import type { CurrentUser } from "./auth";
import type { Cadence, Priority, ProjectStatus, TaskSize, TaskStatus, TaskType } from "./db/schema";
import { formatTaskKey, parseTaskKey } from "./key-format";
import { currentPeriods, recentPeriods } from "./periods";

/* ─── Encryption contexts (AAD) ─── each value is bound to its row + column. */
export const ctx = {
  taskTitle: (id: string) => `task:${id}:title`,
  taskNotes: (id: string) => `task:${id}:notes`,
  projectName: (id: string) => `project:${id}:name`,
  projectDesc: (id: string) => `project:${id}:description`,
  checkinNote: (id: string) => `checkin:${id}:note`,
};

/* ─── Types returned to the UI ────────────────────────────────────────────── */

export type ProjectView = {
  id: string;
  /** Task key prefix, e.g. "WEB". */
  key: string;
  name: string;
  description: string | null;
  color: string;
  status: ProjectStatus;
  ownerId: string | null;
  startDate: string | null;
  targetDate: string | null;
  createdAt: Date;
  /** Everyone who can see the project: added by hand or through a group. */
  memberIds: string[];
  /** Only the people added by hand (what the Manage dialog edits). */
  directMemberIds: string[];
  /** Groups assigned to the project. */
  groupIds: string[];
  taskCount: number;
  doneCount: number;
  canManage: boolean;
};

export type TaskView = {
  id: string;
  /** Human key: `WEB-12`, or `T-7` for personal tasks. */
  key: string;
  number: number;
  title: string;
  notes: string | null;
  cadence: Cadence;
  status: TaskStatus;
  priority: Priority;
  paused: boolean;
  dueDate: string | null;
  completedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  projectId: string | null;
  projectName: string | null;
  projectColor: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  createdById: string | null;
  size: TaskSize | null;
  type: TaskType;
  /** Story points; null = not estimated. */
  points: number | null;
  /** Original estimate in minutes; null = not estimated. */
  estimateMinutes: number | null;
  /** Remaining effort set by hand (minutes); null = estimate minus time logged. */
  remainingMinutes: number | null;
  goalId: string | null;
  cycleId: string | null;
  releaseId: string | null;
  customStatusId: string | null;
  /** The project's own name for its status (like QA), when the project has its own statuses. */
  statusName: string | null;
  /** Order within a board column. */
  position: number;
  /** Product backlog order; null = not ranked yet. */
  rank: number | null;
  /** Set when the task was promoted from a checklist item. */
  parentId: string | null;
  labelIds: string[];
  /** Recurring tasks only: is the current day/week checked off? */
  doneThisPeriod: boolean;
  /** Recurring tasks only: oldest → newest, the last 7 periods. */
  history: { key: string; done: boolean }[];
};

export type Member = { id: string; name: string; email: string; role: "admin" | "member" };

/* ─── Access control ──────────────────────────────────────────────────────── */

export async function accessibleProjectIds(user: CurrentUser): Promise<string[] | "all"> {
  if (user.role === "admin") return "all";
  const rows = await db
    .select({ id: schema.projectMembers.projectId })
    .from(schema.projectMembers)
    .where(eq(schema.projectMembers.userId, user.id));
  return rows.map((r) => r.id);
}

export async function canAccessProject(user: CurrentUser, projectId: string) {
  const ids = await accessibleProjectIds(user);
  return ids === "all" || ids.includes(projectId);
}

export async function canManageProject(user: CurrentUser, projectId: string) {
  if (user.role === "admin") return true;
  const [p] = await db
    .select({ ownerId: schema.projects.ownerId })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId));
  return p?.ownerId === user.id;
}

/** SQL condition selecting the tasks this user may see. */
async function taskScope(user: CurrentUser): Promise<SQL | undefined> {
  const ids = await accessibleProjectIds(user);
  if (ids === "all") return undefined;
  const personal = and(
    isNull(schema.tasks.projectId),
    or(eq(schema.tasks.createdById, user.id), eq(schema.tasks.assigneeId, user.id)),
  );
  return ids.length ? or(inArray(schema.tasks.projectId, ids), personal) : personal;
}

export async function canAccessTask(user: CurrentUser, taskId: string) {
  const scope = await taskScope(user);
  const [row] = await db
    .select({ id: schema.tasks.id })
    .from(schema.tasks)
    .where(and(eq(schema.tasks.id, taskId), scope));
  return Boolean(row);
}

/* ─── Members ─────────────────────────────────────────────────────────────── */

export async function listMembers(): Promise<Member[]> {
  return db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role })
    .from(schema.users)
    .where(eq(schema.users.status, "active"))
    .orderBy(asc(schema.users.name));
}

/* ─── Projects ────────────────────────────────────────────────────────────── */

export async function listProjects(user: CurrentUser, opts: { includeArchived?: boolean } = {}): Promise<ProjectView[]> {
  const ids = await accessibleProjectIds(user);
  if (ids !== "all" && ids.length === 0) return [];

  const rows = await db
    .select()
    .from(schema.projects)
    .where(ids === "all" ? undefined : inArray(schema.projects.id, ids))
    .orderBy(desc(schema.projects.createdAt));
  if (!rows.length) return [];
  const projectIds = rows.map((r) => r.id);

  const [members, counts, groups] = await Promise.all([
    db.select().from(schema.projectMembers).where(inArray(schema.projectMembers.projectId, projectIds)),
    db
      .select({
        projectId: schema.tasks.projectId,
        total: sql<number>`count(*)::int`,
        done: sql<number>`count(*) filter (where ${schema.tasks.status} = 'done')::int`,
      })
      .from(schema.tasks)
      .where(inArray(schema.tasks.projectId, projectIds))
      .groupBy(schema.tasks.projectId),
    db.select().from(schema.projectGroups).where(inArray(schema.projectGroups.projectId, projectIds)),
  ]);

  return rows
    .filter((p) => opts.includeArchived || p.status !== "archived")
    .map((p) => {
      const c = counts.find((x) => x.projectId === p.id);
      return {
        id: p.id,
        key: p.key,
        name: decrypt(p.name, ctx.projectName(p.id)),
        description: decryptOpt(p.description, ctx.projectDesc(p.id)),
        color: p.color,
        status: p.status,
        ownerId: p.ownerId,
        startDate: p.startDate,
        targetDate: p.targetDate,
        createdAt: p.createdAt,
        memberIds: members.filter((m) => m.projectId === p.id).map((m) => m.userId),
        directMemberIds: members.filter((m) => m.projectId === p.id && m.direct).map((m) => m.userId),
        groupIds: groups.filter((g) => g.projectId === p.id).map((g) => g.groupId),
        taskCount: c?.total ?? 0,
        doneCount: c?.done ?? 0,
        canManage: user.role === "admin" || p.ownerId === user.id,
      };
    });
}

export async function getProject(user: CurrentUser, id: string) {
  if (!(await canAccessProject(user, id))) return null;
  const all = await listProjects(user, { includeArchived: true });
  return all.find((p) => p.id === id) ?? null;
}

/* ─── Tasks ───────────────────────────────────────────────────────────────── */

export type TaskFilters = {
  /** Only these task ids (archived projects are not hidden when set). */
  ids?: string[];
  projectIds?: string[];
  cadence?: Cadence[];
  status?: TaskStatus[];
  priority?: Priority[];
  assigneeId?: string | "me" | "unassigned";
  q?: string;
  includePaused?: boolean;
  dueFrom?: string;
  dueTo?: string;
  personalOnly?: boolean;
};

export async function listTasks(user: CurrentUser, f: TaskFilters = {}): Promise<TaskView[]> {
  const conds: (SQL | undefined)[] = [await taskScope(user)];
  if (f.ids) conds.push(f.ids.length ? inArray(schema.tasks.id, f.ids) : sql`false`);
  if (f.personalOnly) conds.push(isNull(schema.tasks.projectId));
  else if (f.projectIds?.length) conds.push(inArray(schema.tasks.projectId, f.projectIds));
  if (f.cadence?.length) conds.push(inArray(schema.tasks.cadence, f.cadence));
  if (f.status?.length) conds.push(inArray(schema.tasks.status, f.status));
  if (f.priority?.length) conds.push(inArray(schema.tasks.priority, f.priority));
  if (f.assigneeId === "me") conds.push(eq(schema.tasks.assigneeId, user.id));
  else if (f.assigneeId === "unassigned") conds.push(isNull(schema.tasks.assigneeId));
  else if (f.assigneeId) conds.push(eq(schema.tasks.assigneeId, f.assigneeId));
  if (!f.includePaused) conds.push(eq(schema.tasks.paused, false));
  if (f.dueFrom) conds.push(gte(schema.tasks.dueDate, f.dueFrom));
  if (f.dueTo) conds.push(lte(schema.tasks.dueDate, f.dueTo));

  const rows = await db
    .select({
      task: schema.tasks,
      projectName: schema.projects.name,
      projectKey: schema.projects.key,
      projectColor: schema.projects.color,
      projectStatus: schema.projects.status,
      assigneeName: schema.users.name,
    })
    .from(schema.tasks)
    .leftJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
    .leftJoin(schema.users, eq(schema.tasks.assigneeId, schema.users.id))
    .where(and(...conds))
    .orderBy(desc(schema.tasks.createdAt));

  const visible = rows.filter((r) => r.projectStatus !== "archived" || f.projectIds?.length || f.ids?.length);
  const recurringIds = visible.filter((r) => r.task.cadence !== "once").map((r) => r.task.id);
  const daily = recentPeriods("daily", user.timezone, 7);
  const weekly = recentPeriods("weekly", user.timezone, 7);
  const checkins = recurringIds.length
    ? await db
        .select({ taskId: schema.taskCheckins.taskId, periodKey: schema.taskCheckins.periodKey })
        .from(schema.taskCheckins)
        .where(
          and(
            inArray(schema.taskCheckins.taskId, recurringIds),
            inArray(schema.taskCheckins.periodKey, [...daily, ...weekly]),
          ),
        )
    : [];
  const done = new Set(checkins.map((c) => `${c.taskId}|${c.periodKey}`));
  const visibleIds = visible.map((r) => r.task.id);
  const labelRows = visibleIds.length
    ? await db
        .select({ taskId: schema.taskLabels.taskId, labelId: schema.taskLabels.labelId })
        .from(schema.taskLabels)
        .where(inArray(schema.taskLabels.taskId, visibleIds))
    : [];
  const labelsByTask = new Map<string, string[]>();
  for (const l of labelRows) labelsByTask.set(l.taskId, [...(labelsByTask.get(l.taskId) ?? []), l.labelId]);

  // Projects with their own statuses: the status name each task shows (like QA instead of In progress).
  const projectIds = [...new Set(visible.map((r) => r.task.projectId).filter((p): p is string => !!p))];
  const statusRows = projectIds.length
    ? await db
        .select()
        .from(schema.projectStatuses)
        .where(inArray(schema.projectStatuses.projectId, projectIds))
        .orderBy(asc(schema.projectStatuses.position), asc(schema.projectStatuses.createdAt))
    : [];
  const statusName = (t: { projectId: string | null; status: TaskStatus; customStatusId: string | null }) => {
    if (!t.projectId || !statusRows.length) return null;
    const list = statusRows.filter((x) => x.projectId === t.projectId);
    const own = list.find((x) => x.id === t.customStatusId && x.category === t.status) ?? list.find((x) => x.category === t.status);
    if (!own) return null;
    try {
      return decrypt(own.name, `project_status:${own.id}:name`);
    } catch {
      return null;
    }
  };

  const q = f.q?.trim().toLowerCase();
  const out: TaskView[] = [];
  for (const r of visible) {
    const t = r.task;
    const title = decrypt(t.title, ctx.taskTitle(t.id));
    const notes = decryptOpt(t.notes, ctx.taskNotes(t.id));
    if (q && !title.toLowerCase().includes(q) && !notes?.toLowerCase().includes(q)) continue;
    const keys = t.cadence === "daily" ? daily : t.cadence === "weekly" ? weekly : [];
    const history = keys.map((key) => ({ key, done: done.has(`${t.id}|${key}`) }));
    out.push({
      id: t.id,
      key: formatTaskKey(t.projectId ? r.projectKey : null, t.number),
      number: t.number,
      title,
      notes,
      cadence: t.cadence,
      status: t.status,
      priority: t.priority,
      paused: t.paused,
      dueDate: t.dueDate,
      completedAt: t.completedAt,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      projectId: t.projectId,
      projectName: r.projectName && t.projectId ? decrypt(r.projectName, ctx.projectName(t.projectId)) : null,
      projectColor: r.projectColor,
      assigneeId: t.assigneeId,
      assigneeName: r.assigneeName,
      createdById: t.createdById,
      size: t.size,
      type: t.type,
      points: t.points,
      estimateMinutes: t.estimateMinutes,
      remainingMinutes: t.remainingMinutes,
      goalId: t.goalId,
      cycleId: t.cycleId,
      releaseId: t.releaseId,
      customStatusId: t.customStatusId,
      statusName: t.cadence === "once" ? statusName(t) : null,
      position: t.position,
      rank: t.rank,
      parentId: t.parentId,
      labelIds: labelsByTask.get(t.id) ?? [],
      doneThisPeriod: history.at(-1)?.done ?? false,
      history,
    });
  }
  return out;
}

/** One task the user can see, by id (includes paused tasks and archived projects). */
export async function getTask(user: CurrentUser, id: string): Promise<TaskView | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const [task] = await listTasks(user, { ids: [id], includePaused: true });
  return task ?? null;
}

/** Resolves a key like `WEB-12` / `T-7` to a task the user can see, else null. */
export async function getTaskByKey(user: CurrentUser, key: string): Promise<TaskView | null> {
  const parsed = parseTaskKey(key);
  if (!parsed) return null;
  const candidates: { id: string }[] = [];
  if (parsed.personal) {
    candidates.push(
      ...(await db
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .where(and(isNull(schema.tasks.projectId), eq(schema.tasks.number, parsed.number)))),
    );
  } else {
    candidates.push(
      ...(await db
        .select({ id: schema.tasks.id })
        .from(schema.tasks)
        .innerJoin(schema.projects, eq(schema.tasks.projectId, schema.projects.id))
        .where(and(eq(schema.projects.key, parsed.prefix), eq(schema.tasks.number, parsed.number)))),
    );
  }
  if (!candidates.length) return null;
  // listTasks applies the user's access scope.
  const [task] = await listTasks(user, { ids: candidates.map((c) => c.id), includePaused: true });
  return task ?? null;
}

/* ─── Dashboard ───────────────────────────────────────────────────────────── */

const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export async function dashboardData(user: CurrentUser) {
  const periods = currentPeriods(user.timezone);
  const [mine, everyone, projects] = await Promise.all([
    listTasks(user, { assigneeId: "me" }),
    listTasks(user, {}),
    listProjects(user),
  ]);

  const daily = mine.filter((t) => t.cadence === "daily");
  const weekly = mine.filter((t) => t.cadence === "weekly");
  const open = mine
    .filter((t) => t.cadence === "once" && t.status !== "done")
    .sort(
      (a, b) =>
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
    );
  const overdue = open.filter((t) => t.dueDate && t.dueDate < periods.today);

  // Team completion rate of recurring tasks over the last 7 days.
  const recurring = everyone.filter((t) => t.cadence === "daily");
  const last7 = recentPeriods("daily", user.timezone, 7).map((key, i) => ({
    key,
    done: recurring.filter((t) => t.history[i]?.done).length,
    total: recurring.length,
  }));

  return {
    periods,
    daily,
    weekly,
    open,
    overdue,
    projects,
    last7,
    stats: {
      dailyDone: daily.filter((t) => t.doneThisPeriod).length,
      dailyTotal: daily.length,
      weeklyDone: weekly.filter((t) => t.doneThisPeriod).length,
      weeklyTotal: weekly.length,
      openCount: open.length,
      overdueCount: overdue.length,
      teamOpen: everyone.filter((t) => t.cadence === "once" && t.status !== "done").length,
      teamDoneThisWeek: everyone.filter(
        (t) => t.completedAt && t.completedAt >= new Date(`${periods.weekRange[0]}T00:00:00Z`),
      ).length,
    },
  };
}
