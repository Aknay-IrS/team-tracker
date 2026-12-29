"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { encrypt } from "@/lib/crypto";
import { audit } from "@/lib/audit";
import { canAccessProject, listTasks } from "@/lib/data";
import { chartCtx } from "@/lib/charts";
import { loadBurndown, projectUnit, type Burndown } from "@/lib/planning";
import { effectiveRelease, releaseBurnup } from "@/lib/releases";
import { placeTasks } from "@/lib/effort-data";
import { currentPeriods, dayKey } from "@/lib/periods";
import type { ActionResult } from "./work";

const UUID = z.string().uuid();
const KEY = z.string().max(60).regex(/^(status|base|priority|assignee|release|sprint|created|due|completed|field:[0-9a-f-]{36})$/);
const Criteria = z
  .object({ show: z.enum(["open", "done", "all"]).optional(), release: z.string().max(40).nullable().optional() })
  .optional();

const ChartInput = z.object({
  id: UUID.optional(),
  projectId: UUID,
  tracker: z.enum(["bugs", "stories"]),
  type: z.enum(["pie", "bar", "gantt", "burndown"]),
  title: z.string().trim().min(1, "Give the chart a title.").max(80, "Keep the title under 80 characters."),
  shared: z.boolean(),
  config: z.object({
    field: KEY.optional(),
    groupBy: KEY.nullable().optional(),
    start: KEY.optional(),
    end: KEY.optional(),
    scale: z.enum(["week", "month", "year"]).optional(),
    milestone: z
      .string()
      .regex(/^(current|sprint:[0-9a-f-]{36}|release:[0-9a-f-]{36})$/)
      .optional(),
    criteria: Criteria,
  }),
});
export type ChartInput = z.input<typeof ChartInput>;

const fail = (error: string) => ({ ok: false as const, error });
const changed = () => revalidatePath("/", "layout");
const MAX_CHARTS = 40;

/**
 * Saves a chart. Anyone on the project can keep personal charts; only admins make project
 * charts (Tuleap: tracker admins define the charts everyone sees).
 */
export async function saveChart(input: ChartInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = ChartInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the chart's settings.");
  const v = parsed.data;
  if (!(await canAccessProject(user, v.projectId))) return fail("Project not found.");
  if (v.shared && user.role !== "admin") return fail("Only admins can make charts for the whole project.");
  const c = v.config;
  if ((v.type === "pie" || v.type === "bar") && !c.field) return fail("Choose the field to count by.");
  if (v.type === "bar" && c.groupBy && c.groupBy === c.field) return fail("Split by a different field than the one the bars count.");
  if (v.type === "gantt" && (!c.start || !c.end)) return fail("Choose the start and end dates.");
  const config = {
    ...(v.type === "pie" || v.type === "bar" ? { field: c.field } : {}),
    ...(v.type === "bar" ? { groupBy: c.groupBy ?? null } : {}),
    ...(v.type === "gantt" ? { start: c.start, end: c.end, scale: c.scale ?? "month" } : {}),
    ...(v.type === "burndown" ? { milestone: c.milestone ?? "current" } : {}),
    criteria: c.criteria ?? {},
  };
  const ownerId = v.shared ? null : user.id;

  if (v.id) {
    const [row] = await db.select().from(schema.trackerCharts).where(eq(schema.trackerCharts.id, v.id));
    if (!row || row.projectId !== v.projectId) return fail("That chart no longer exists.");
    const mayEdit = row.ownerId === null ? user.role === "admin" : row.ownerId === user.id;
    if (!mayEdit) return fail("You can't change this chart.");
    await db
      .update(schema.trackerCharts)
      .set({ type: v.type, title: encrypt(v.title, chartCtx.title(v.id)), config, ownerId, updatedAt: new Date() })
      .where(eq(schema.trackerCharts.id, v.id));
    // A chart made personal again leaves the project dashboard.
    if (ownerId) await db.delete(schema.projectDashboardWidgets).where(eq(schema.projectDashboardWidgets.chartId, v.id));
    await audit(user.id, "chart.update", { type: "chart", id: v.id });
    changed();
    return { ok: true, id: v.id };
  }

  const count = await db.$count(schema.trackerCharts, eq(schema.trackerCharts.projectId, v.projectId));
  if (count >= MAX_CHARTS) return fail(`A project can have up to ${MAX_CHARTS} charts.`);
  const id = crypto.randomUUID();
  await db.insert(schema.trackerCharts).values({
    id,
    projectId: v.projectId,
    tracker: v.tracker,
    type: v.type,
    title: encrypt(v.title, chartCtx.title(id)),
    config,
    ownerId,
    createdById: user.id,
    position: Date.now() / 1000,
  });
  await audit(user.id, "chart.create", { type: "chart", id }, v.shared ? "project" : "personal");
  changed();
  return { ok: true, id };
}

export async function deleteChart(chartId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(chartId).success) return fail("Invalid chart.");
  const [row] = await db.select().from(schema.trackerCharts).where(eq(schema.trackerCharts.id, chartId));
  if (!row) return fail("That chart no longer exists.");
  const mayEdit = row.ownerId === null ? user.role === "admin" : row.ownerId === user.id;
  if (!mayEdit || !(await canAccessProject(user, row.projectId))) return fail("You can't delete this chart.");
  await db.delete(schema.trackerCharts).where(eq(schema.trackerCharts.id, chartId));
  await audit(user.id, "chart.delete", { type: "chart", id: chartId });
  changed();
  return { ok: true };
}

/**
 * A burndown chart's data: work left per day in a sprint or release, counting only the items
 * the chart's criteria select (and what sits beneath them).
 */
export async function getChartBurndown(
  projectId: string,
  milestone: string,
  itemIds: string[],
): Promise<{ ok: true; data: Burndown | null; note?: string } | { ok: false; error: string }> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success || !z.array(UUID).max(5000).safeParse(itemIds).success) return fail("Invalid chart.");
  if (!(await canAccessProject(user, projectId))) return fail("Project not found.");
  const all = (await listTasks(user, { projectIds: [projectId], includePaused: true })).filter((t) => t.cadence === "once");
  // The chosen items and everything beneath them.
  const keep = new Set(itemIds.filter((id) => all.some((t) => t.id === id)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of all) if (t.parentId && keep.has(t.parentId) && !keep.has(t.id)) {
      keep.add(t.id);
      grew = true;
    }
  }
  const tasks = all.filter((t) => keep.has(t.id));
  const { today } = currentPeriods(user.timezone);
  const unit = await projectUnit(projectId);

  if (milestone === "current" || milestone.startsWith("sprint:")) {
    const cycles = await db.select().from(schema.cycles).where(eq(schema.cycles.projectId, projectId));
    const cycle = milestone === "current" ? cycles.find((c) => c.status === "active") : cycles.find((c) => c.id === milestone.slice(7));
    if (!cycle) return { ok: true, data: null, note: milestone === "current" ? "No sprint is running." : "That sprint no longer exists." };
    return { ok: true, data: await loadBurndown(cycle, tasks, user, today, unit) };
  }
  if (milestone.startsWith("release:")) {
    const [r] = await db
      .select()
      .from(schema.releases)
      .where(and(eq(schema.releases.projectId, projectId), eq(schema.releases.id, milestone.slice(8))));
    if (!r) return { ok: true, data: null, note: "That release no longer exists." };
    const byId = new Map(all.map((t) => [t.id, t]));
    const members = tasks.filter((t) => effectiveRelease(t, byId) === r.id);
    const releasedDay = r.releasedAt ? dayKey(r.releasedAt, user.timezone) : null;
    const start = r.startDate ?? dayKey(r.createdAt, user.timezone);
    const end = releasedDay && (!r.releaseDate || releasedDay < r.releaseDate) ? releasedDay : r.releaseDate;
    if (!end) return { ok: true, data: null, note: "The release needs a release date for its burndown." };
    if (!members.length) return { ok: true, data: null, note: "None of these items are in the release." };
    return { ok: true, data: releaseBurnup({ releaseId: r.id, start, end, today, tz: user.timezone, unit, members, places: placeTasks(members) }) };
  }
  return fail("Invalid chart.");
}

/* ─── Project dashboard (Tuleap: only project admins add, move or remove widgets) ─── */

async function adminOf(projectId: string): Promise<{ error: string } | { userId: string }> {
  const user = await requireUser();
  if (!UUID.safeParse(projectId).success) return { error: "Invalid project." };
  if (user.role !== "admin") return { error: "Only admins change the project dashboard." };
  if (!(await canAccessProject(user, projectId))) return { error: "Project not found." };
  return { userId: user.id };
}

/** The dashboard's rows, writing out the default (Project milestones) the first time an admin changes it. */
async function widgetRows(projectId: string) {
  const [p] = await db.select({ set: schema.projects.dashboardSet }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p?.set) {
    await db.transaction(async (tx) => {
      await tx.delete(schema.projectDashboardWidgets).where(eq(schema.projectDashboardWidgets.projectId, projectId));
      await tx.insert(schema.projectDashboardWidgets).values({ projectId, kind: "milestones", position: 0 });
      await tx.update(schema.projects).set({ dashboardSet: true }).where(eq(schema.projects.id, projectId));
    });
  }
  return db
    .select()
    .from(schema.projectDashboardWidgets)
    .where(eq(schema.projectDashboardWidgets.projectId, projectId))
    .orderBy(asc(schema.projectDashboardWidgets.position), asc(schema.projectDashboardWidgets.createdAt));
}

export async function addDashboardWidget(projectId: string, widget: { kind: "milestones" } | { kind: "chart"; chartId: string }): Promise<ActionResult> {
  const a = await adminOf(projectId);
  if ("error" in a) return fail(a.error);
  const rows = await widgetRows(projectId);
  if (rows.length >= 20) return fail("A dashboard can hold up to 20 widgets.");
  if (widget.kind === "milestones") {
    if (rows.some((r) => r.kind === "milestones")) return fail("Project milestones is already on the dashboard.");
    await db.insert(schema.projectDashboardWidgets).values({ projectId, kind: "milestones", position: (rows.at(-1)?.position ?? 0) + 1 });
  } else {
    if (!UUID.safeParse(widget.chartId).success) return fail("Invalid chart.");
    const [c] = await db
      .select()
      .from(schema.trackerCharts)
      .where(and(eq(schema.trackerCharts.id, widget.chartId), eq(schema.trackerCharts.projectId, projectId), isNull(schema.trackerCharts.ownerId)));
    if (!c) return fail("Only project charts can go on the project dashboard.");
    if (rows.some((r) => r.chartId === c.id)) return fail("That chart is already on the dashboard.");
    await db.insert(schema.projectDashboardWidgets).values({ projectId, kind: "chart", chartId: c.id, position: (rows.at(-1)?.position ?? 0) + 1 });
  }
  await audit(a.userId, "project.dashboard.add", { type: "project", id: projectId }, widget.kind);
  changed();
  return { ok: true };
}

export async function removeDashboardWidget(projectId: string, widgetId: string): Promise<ActionResult> {
  const a = await adminOf(projectId);
  if ("error" in a) return fail(a.error);
  const rows = await widgetRows(projectId);
  // The default widget has no row of its own until the dashboard is written out.
  const target = widgetId === "default-milestones" ? rows.find((r) => r.kind === "milestones") : rows.find((r) => r.id === widgetId);
  if (!target) return fail("That widget is no longer on the dashboard.");
  await db.delete(schema.projectDashboardWidgets).where(eq(schema.projectDashboardWidgets.id, target.id));
  await audit(a.userId, "project.dashboard.remove", { type: "project", id: projectId }, target.kind);
  changed();
  return { ok: true };
}

export async function moveDashboardWidget(projectId: string, widgetId: string, dir: -1 | 1): Promise<ActionResult> {
  const a = await adminOf(projectId);
  if ("error" in a) return fail(a.error);
  const rows = await widgetRows(projectId);
  const i = widgetId === "default-milestones" ? rows.findIndex((r) => r.kind === "milestones") : rows.findIndex((r) => r.id === widgetId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= rows.length) return { ok: true };
  const order = [...rows];
  [order[i], order[j]] = [order[j], order[i]];
  await db.transaction(async (tx) => {
    for (const [n, r] of order.entries()) await tx.update(schema.projectDashboardWidgets).set({ position: n }).where(eq(schema.projectDashboardWidgets.id, r.id));
  });
  changed();
  return { ok: true };
}
