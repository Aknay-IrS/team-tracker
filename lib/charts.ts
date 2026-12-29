import "server-only";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { db, schema } from "./db";
import { decrypt } from "./crypto";
import type { CurrentUser } from "./auth";
import type { TaskView } from "./data";
import { loadFields, fieldCtx } from "./workflow";
import { effectiveRelease } from "./releases";
import { planCtx, safeDecrypt } from "./planning";
import type { ChartDef, ChartContext } from "./chart-model";

export const chartCtx = { title: (id: string) => `tracker_chart:${id}:title` };

function safe(v: string, ctx: string) {
  try {
    return decrypt(v, ctx);
  } catch {
    return "";
  }
}

const toDef = (r: typeof schema.trackerCharts.$inferSelect, userId: string): ChartDef => ({
  id: r.id,
  tracker: r.tracker,
  type: r.type,
  title: safe(r.title, chartCtx.title(r.id)) || "Chart",
  config: r.config ?? {},
  shared: r.ownerId === null,
  mine: r.ownerId === userId,
});

/** Charts this person sees on a project: the project's charts, then their own. The caller has checked access. */
export async function loadCharts(user: CurrentUser, projectId: string): Promise<ChartDef[]> {
  const rows = await db
    .select()
    .from(schema.trackerCharts)
    .where(
      and(
        eq(schema.trackerCharts.projectId, projectId),
        or(isNull(schema.trackerCharts.ownerId), eq(schema.trackerCharts.ownerId, user.id)),
      ),
    )
    .orderBy(asc(schema.trackerCharts.position), asc(schema.trackerCharts.createdAt));
  return rows.map((r) => toDef(r, user.id)).sort((a, b) => Number(b.shared) - Number(a.shared));
}

/**
 * Everything a chart needs besides the items themselves: list and date fields with each item's
 * values, releases (and which release each item ships in), and sprints.
 */
export async function loadChartContext(projectId: string, tasks: TaskView[]): Promise<ChartContext> {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const ids = oneOff.map((t) => t.id);
  const [fields, releaseRows, sprintRows] = await Promise.all([
    loadFields(projectId),
    db
      .select({ id: schema.releases.id, name: schema.releases.name, status: schema.releases.status, startDate: schema.releases.startDate, releaseDate: schema.releases.releaseDate })
      .from(schema.releases)
      .where(eq(schema.releases.projectId, projectId))
      .orderBy(asc(schema.releases.createdAt)),
    db
      .select({ id: schema.cycles.id, name: schema.cycles.name, status: schema.cycles.status, startDate: schema.cycles.startDate, endDate: schema.cycles.endDate })
      .from(schema.cycles)
      .where(eq(schema.cycles.projectId, projectId))
      .orderBy(asc(schema.cycles.startDate)),
  ]);
  const usable = fields.filter((f) => f.kind === "select" || f.kind === "checkbox" || f.kind === "date");
  const values: Record<string, Record<string, string>> = {};
  if (usable.length && ids.length) {
    const rows = await db
      .select()
      .from(schema.taskFieldValues)
      .where(and(inArray(schema.taskFieldValues.fieldId, usable.map((f) => f.id)), inArray(schema.taskFieldValues.taskId, ids)));
    for (const r of rows) {
      const v = safe(r.value, fieldCtx.value(r.taskId, r.fieldId));
      if (v) (values[r.taskId] ??= {})[r.fieldId] = v;
    }
  }
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  return {
    fields: usable.map((f) => ({ id: f.id, name: f.name, kind: f.kind as "select" | "checkbox" | "date", options: f.options })),
    values,
    releases: releaseRows.map((r) => ({ id: r.id, name: safeDecrypt(r.name, planCtx.releaseName(r.id)), status: r.status, startDate: r.startDate, releaseDate: r.releaseDate })),
    releaseOf: Object.fromEntries(oneOff.map((t) => [t.id, effectiveRelease(t, byId)])),
    sprints: sprintRows.map((c) => ({ id: c.id, name: safeDecrypt(c.name, planCtx.cycleName(c.id)), status: c.status, startDate: c.startDate, endDate: c.endDate })),
  };
}

export type DashboardWidget = { id: string; kind: "milestones" } | { id: string; kind: "chart"; chart: ChartDef };

/** The project Dashboard's widgets, in order. Until an admin changes it: Project milestones. */
export async function loadDashboardWidgets(user: CurrentUser, projectId: string): Promise<DashboardWidget[]> {
  const [p] = await db.select({ set: schema.projects.dashboardSet }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!p?.set) return [{ id: "default-milestones", kind: "milestones" }];
  const rows = await db
    .select({ w: schema.projectDashboardWidgets, c: schema.trackerCharts })
    .from(schema.projectDashboardWidgets)
    .leftJoin(schema.trackerCharts, eq(schema.trackerCharts.id, schema.projectDashboardWidgets.chartId))
    .where(eq(schema.projectDashboardWidgets.projectId, projectId))
    .orderBy(asc(schema.projectDashboardWidgets.position), asc(schema.projectDashboardWidgets.createdAt));
  const out: DashboardWidget[] = [];
  for (const { w, c } of rows) {
    if (w.kind === "milestones") out.push({ id: w.id, kind: "milestones" });
    // Only project charts go on the project dashboard; a chart that became personal is skipped.
    else if (c && c.ownerId === null) out.push({ id: w.id, kind: "chart", chart: toDef(c, user.id) });
  }
  return out;
}
