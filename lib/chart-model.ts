/**
 * Tracker charts (Tuleap: the Charts renderer of a tracker report): what each chart type plots,
 * the fields it can use, and the counting. Pure code, shared by the browser and the server.
 */
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "./constants";
import type { TaskView } from "./data";
import type { ChartConfig, ChartTracker, ChartType, CycleStatus, ReleaseStatus } from "./db/schema";

export type { ChartConfig, ChartTracker, ChartType };

export type ChartDef = {
  id: string;
  tracker: ChartTracker;
  type: ChartType;
  title: string;
  config: ChartConfig;
  /** A project chart (everyone on the project sees it); else personal. */
  shared: boolean;
  /** A personal chart of this person. */
  mine: boolean;
};

export type ChartContext = {
  /** Custom list (select), checkbox and date fields. */
  fields: { id: string; name: string; kind: "select" | "checkbox" | "date"; options: string[] }[];
  /** Item id → field id → value. */
  values: Record<string, Record<string, string>>;
  releases: { id: string; name: string; status: ReleaseStatus; startDate: string | null; releaseDate: string | null }[];
  /** Item id → the release it ships in (its own or a parent's). */
  releaseOf: Record<string, string | null>;
  sprints: { id: string; name: string; status: CycleStatus; startDate: string; endDate: string }[];
};

export const CHART_TYPES: { type: ChartType; label: string; hint: string }[] = [
  { type: "pie", label: "Pie", hint: "How the items split across the values of one list field." },
  { type: "bar", label: "Bar", hint: "Items per value of one field, optionally split by a second list field." },
  { type: "gantt", label: "Gantt", hint: "Each item as a bar from a start date to an end date, by week, month or year." },
  { type: "burndown", label: "Burndown", hint: "Work left in a sprint or release, day by day, against the ideal line." },
];

export const TRACKER_WORDS: Record<ChartTracker, { one: string; many: string; Many: string }> = {
  bugs: { one: "bug", many: "bugs", Many: "Bugs" },
  stories: { one: "story", many: "stories", Many: "User stories" },
};

const NOT_SET = "Not set";

/** List fields a pie or bar can count by. */
export function listFields(ctx: ChartContext): { key: string; label: string }[] {
  return [
    { key: "status", label: "Status" },
    { key: "base", label: "Status category (To do, In progress, Blocked, Done)" },
    { key: "priority", label: "Priority" },
    { key: "assignee", label: "Assigned to" },
    { key: "release", label: "Release" },
    { key: "sprint", label: "Sprint" },
    ...ctx.fields.filter((f) => f.kind !== "date").map((f) => ({ key: `field:${f.id}`, label: f.name })),
  ];
}

/** Date fields a Gantt can start and end on. */
export function dateFields(ctx: ChartContext): { key: string; label: string }[] {
  return [
    { key: "created", label: "Created on" },
    { key: "due", label: "Due date" },
    { key: "completed", label: "Finished on" },
    ...ctx.fields.filter((f) => f.kind === "date").map((f) => ({ key: `field:${f.id}`, label: f.name })),
  ];
}

export function fieldLabel(key: string | null | undefined, ctx: ChartContext) {
  if (!key) return "";
  return [...listFields(ctx), ...dateFields(ctx)].find((f) => f.key === key)?.label.replace(/ \(.*\)$/, "") ?? "A removed field";
}

/** The value an item has for a list field, as shown on the chart. */
export function valueOf(t: TaskView, key: string, ctx: ChartContext): string {
  switch (key) {
    case "status":
      return t.statusName || STATUS_LABEL[t.status];
    case "base":
      return STATUS_LABEL[t.status];
    case "priority":
      return PRIORITY_LABEL[t.priority];
    case "assignee":
      return t.assigneeName ?? "Unassigned";
    case "release": {
      const r = ctx.releaseOf[t.id] ?? null;
      return (r && ctx.releases.find((x) => x.id === r)?.name) || "No release";
    }
    case "sprint":
      return (t.cycleId && ctx.sprints.find((s) => s.id === t.cycleId)?.name) || "No sprint";
  }
  if (key.startsWith("field:")) {
    const id = key.slice(6);
    const f = ctx.fields.find((x) => x.id === id);
    const v = ctx.values[t.id]?.[id];
    if (f?.kind === "checkbox") return v === "true" || v === "1" ? "Yes" : "No";
    return v || NOT_SET;
  }
  return NOT_SET;
}

/** A date an item has for a date field (YYYY-MM-DD), or null. */
export function dateOf(t: TaskView, key: string, ctx: ChartContext, tz?: string): string | null {
  const day = (d: Date | string | null) => {
    if (!d) return null;
    const date = typeof d === "string" ? new Date(d) : d;
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  };
  if (key === "created") return day(t.createdAt);
  if (key === "due") return t.dueDate;
  if (key === "completed") return day(t.completedAt);
  if (key.startsWith("field:")) {
    const v = ctx.values[t.id]?.[key.slice(6)];
    return v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  }
  return null;
}

/** The natural order of a field's values (priority high → low, statuses in board order); else most items first. */
function orderOf(key: string, ctx: ChartContext): string[] | null {
  if (key === "base") return STATUSES.map((s) => STATUS_LABEL[s]);
  if (key === "priority") return PRIORITIES.map((p) => PRIORITY_LABEL[p]);
  if (key === "release") return ctx.releases.map((r) => r.name);
  if (key === "sprint") return ctx.sprints.map((s) => s.name);
  if (key.startsWith("field:")) {
    const f = ctx.fields.find((x) => x.id === key.slice(6));
    if (f?.kind === "select") return f.options;
    if (f?.kind === "checkbox") return ["Yes", "No"];
  }
  return null;
}

const LAST = new Set([NOT_SET, "Unassigned", "No release", "No sprint"]);

/** Items per value of a field, in the field's order ("Not set" and the like last). */
export function countBy(items: TaskView[], key: string, ctx: ChartContext): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of items) {
    const v = valueOf(t, key, ctx);
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  const order = orderOf(key, ctx);
  const rows = [...counts].map(([label, count]) => ({ label, count }));
  return rows.sort((a, b) => {
    const la = LAST.has(a.label) ? 1 : 0;
    const lb = LAST.has(b.label) ? 1 : 0;
    if (la !== lb) return la - lb;
    if (order) {
      const ia = order.indexOf(a.label);
      const ib = order.indexOf(b.label);
      if (ia !== ib) return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
    }
    return b.count - a.count || a.label.localeCompare(b.label);
  });
}

/** The view's search criteria (Tuleap: the report's criteria) applied to a tracker's items. */
export function applyCriteria(items: TaskView[], criteria: ChartConfig["criteria"], ctx: ChartContext): TaskView[] {
  const show = criteria?.show ?? "all";
  const release = criteria?.release ?? null;
  return items.filter((t) => {
    if (show === "open" && t.status === "done") return false;
    if (show === "done" && t.status !== "done") return false;
    if (!release) return true;
    const r = ctx.releaseOf[t.id] ?? null;
    return release === "__none" ? r === null : r === release;
  });
}

/** In plain words, what the criteria select ("Open bugs in v1.6"). */
export function criteriaText(tracker: ChartTracker, criteria: ChartConfig["criteria"], ctx: ChartContext) {
  const w = TRACKER_WORDS[tracker];
  const show = criteria?.show ?? "all";
  const what = show === "open" ? `Open ${w.many}` : show === "done" ? `${tracker === "bugs" ? "Fixed" : "Done"} ${w.many}` : `All ${w.many}`;
  const r = criteria?.release;
  if (!r) return what;
  if (r === "__none") return `${what} not in a release`;
  return `${what} in ${ctx.releases.find((x) => x.id === r)?.name ?? "a removed release"}`;
}

/** A tracker's items: bugs, or user stories. */
export function trackerItems(tracker: ChartTracker, tasks: TaskView[]) {
  const type = tracker === "bugs" ? "bug" : "story";
  return tasks.filter((t) => t.cadence === "once" && t.type === type);
}

/** A short description of what a chart shows, for its subtitle. */
export function chartSummary(c: Pick<ChartDef, "type" | "config">, ctx: ChartContext) {
  const cfg = c.config;
  if (c.type === "pie") return `By ${fieldLabel(cfg.field, ctx).toLowerCase()}`;
  if (c.type === "bar") return cfg.groupBy ? `By ${fieldLabel(cfg.field, ctx).toLowerCase()}, split by ${fieldLabel(cfg.groupBy, ctx).toLowerCase()}` : `By ${fieldLabel(cfg.field, ctx).toLowerCase()}`;
  if (c.type === "gantt") return `${fieldLabel(cfg.start, ctx)} to ${fieldLabel(cfg.end, ctx).toLowerCase()}, by ${cfg.scale ?? "month"}`;
  const m = cfg.milestone ?? "current";
  if (m === "current") return "The running sprint";
  const [kind, id] = m.split(":");
  const name = kind === "sprint" ? ctx.sprints.find((s) => s.id === id)?.name : ctx.releases.find((r) => r.id === id)?.name;
  return name ? `${kind === "sprint" ? "Sprint" : "Release"} ${name}` : "A removed sprint or release";
}
