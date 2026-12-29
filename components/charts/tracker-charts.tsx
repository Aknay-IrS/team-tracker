"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BarChart3Icon,
  CalendarRangeIcon,
  ChevronDownIcon,
  LayoutDashboardIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PieChartIcon,
  PlusIcon,
  TableIcon,
  Trash2Icon,
  TrendingDownIcon,
  UsersIcon,
  UserIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { addDashboardWidget, deleteChart, saveChart } from "@/app/actions/charts";
import {
  CHART_TYPES,
  TRACKER_WORDS,
  chartSummary,
  criteriaText,
  dateFields,
  listFields,
  type ChartConfig,
  type ChartContext,
  type ChartDef,
  type ChartTracker,
  type ChartType,
} from "@/lib/chart-model";
import type { TaskView } from "@/lib/data";
import { cn } from "@/lib/utils";
import { ChartBody } from "./chart-views";

export const TYPE_ICON: Record<ChartType, typeof PieChartIcon> = {
  pie: PieChartIcon,
  bar: BarChart3Icon,
  gantt: CalendarRangeIcon,
  burndown: TrendingDownIcon,
};

/**
 * A tracker's Charts view (Tuleap: the report's Charts renderer). Charts count the items the
 * view's criteria select; "+ Add a chart" offers Pie, Bar, Gantt and Burndown.
 */
export function TrackerCharts({
  projectId,
  tracker,
  items,
  criteria,
  ctx,
  charts,
  isAdmin,
  onDashboard,
  tz,
  today,
}: {
  projectId: string;
  tracker: ChartTracker;
  /** Items the view's criteria select right now. */
  items: TaskView[];
  criteria: ChartConfig["criteria"];
  ctx: ChartContext;
  charts: ChartDef[];
  isAdmin: boolean;
  /** Chart ids already on the project dashboard. */
  onDashboard: string[];
  tz: string;
  today: string;
}) {
  const [editing, setEditing] = useState<{ chart?: ChartDef; type: ChartType } | null>(null);
  const mine = charts.filter((c) => c.tracker === tracker);
  const w = TRACKER_WORDS[tracker];

  const add = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline">
          <PlusIcon /> Add a chart <ChevronDownIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Chart type</DropdownMenuLabel>
        {CHART_TYPES.map((t) => {
          const Icon = TYPE_ICON[t.type];
          return (
            <DropdownMenuItem key={t.type} onSelect={() => setEditing({ type: t.type })} className="items-start">
              <Icon className="mt-0.5" />
              <span>
                <span className="block font-medium">{t.label}</span>
                <span className="block text-xs text-muted-foreground">{t.hint}</span>
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-4" data-testid="tracker-charts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Charts count the {w.many} the filters above select: {criteriaText(tracker, criteria, ctx).toLowerCase()} ({items.length}).
        </p>
        {add}
      </div>
      {mine.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-8 text-center">
          <p className="text-sm font-medium">No charts yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Add a pie, bar, Gantt or burndown chart of these {w.many}.{" "}
            {isAdmin ? "Charts you make for the whole project can also go on the project Dashboard." : "Your charts are yours; an admin can add charts everyone sees."}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {mine.map((c) => (
            <ChartCard
              key={c.id}
              chart={c}
              items={items}
              ctx={ctx}
              projectId={projectId}
              tz={tz}
              today={today}
              canEdit={c.shared ? isAdmin : c.mine}
              canPin={isAdmin && c.shared}
              pinned={onDashboard.includes(c.id)}
              onEdit={() => setEditing({ chart: c, type: c.type })}
            />
          ))}
        </div>
      )}
      {editing && (
        <ChartDialog
          key={editing.chart?.id ?? editing.type}
          projectId={projectId}
          tracker={tracker}
          ctx={ctx}
          criteria={criteria}
          isAdmin={isAdmin}
          chart={editing.chart}
          type={editing.type}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** One chart with its title, what it shows, and its menu. Also used on the project dashboard. */
export function ChartCard({
  chart,
  items,
  ctx,
  projectId,
  tz,
  today,
  canEdit,
  canPin,
  pinned,
  onEdit,
  bare,
}: {
  chart: ChartDef;
  items: TaskView[];
  ctx: ChartContext;
  projectId: string;
  tz: string;
  today: string;
  canEdit: boolean;
  canPin?: boolean;
  pinned?: boolean;
  onEdit?: () => void;
  /** On the dashboard the widget frame brings the title. */
  bare?: boolean;
}) {
  const router = useRouter();
  const [table, setTable] = useState(false);
  const [pending, start] = useTransition();
  const Icon = TYPE_ICON[chart.type];
  const wide = chart.type === "gantt";

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "Something went wrong");
      else {
        toast.success(done);
        router.refresh();
      }
    });

  const body = (
    <ChartBody chart={chart} items={items} ctx={ctx} projectId={projectId} tz={tz} today={today} table={table && chart.type !== "burndown"} />
  );
  if (bare) return body;

  return (
    <section className={cn("min-w-0 space-y-3 rounded-lg border bg-card p-4", wide && "lg:col-span-2")} aria-label={chart.title} data-testid="chart-card">
      <header className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold">{chart.title}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {chartSummary(chart, ctx)} · {chart.shared ? "Project chart" : "Only you"}
            {pinned && " · On the dashboard"}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${chart.title}: chart actions`} disabled={pending}>
              {pending ? <Loader2Icon className="animate-spin" /> : <MoreHorizontalIcon />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {chart.type !== "burndown" && (
              <DropdownMenuItem onSelect={() => setTable((t) => !t)}>
                {table ? <PieChartIcon /> : <TableIcon />} {table ? "Show the chart" : "Show as a table"}
              </DropdownMenuItem>
            )}
            {canPin && (
              <DropdownMenuItem
                disabled={pinned}
                onSelect={() => run(() => addDashboardWidget(projectId, { kind: "chart", chartId: chart.id }), "Added to the project dashboard")}
              >
                <LayoutDashboardIcon /> {pinned ? "On the project dashboard" : "Add to project dashboard"}
              </DropdownMenuItem>
            )}
            {canEdit && onEdit && (
              <DropdownMenuItem onSelect={onEdit}>
                <PencilIcon /> Edit chart
              </DropdownMenuItem>
            )}
            {canEdit && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => run(() => deleteChart(chart.id), "Chart deleted")}>
                  <Trash2Icon /> Delete chart
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {body}
    </section>
  );
}

/** Make or change a chart: its type, title, what it plots, and who sees it. */
function ChartDialog({
  projectId,
  tracker,
  ctx,
  criteria,
  isAdmin,
  chart,
  type: initialType,
  onClose,
}: {
  projectId: string;
  tracker: ChartTracker;
  ctx: ChartContext;
  criteria: ChartConfig["criteria"];
  isAdmin: boolean;
  chart?: ChartDef;
  type: ChartType;
  onClose: () => void;
}) {
  const router = useRouter();
  const w = TRACKER_WORDS[tracker];
  const lists = listFields(ctx);
  const dates = dateFields(ctx);
  const [type, setType] = useState<ChartType>(chart?.type ?? initialType);
  const [title, setTitle] = useState(chart?.title ?? "");
  const [field, setField] = useState(chart?.config.field ?? "status");
  const [groupBy, setGroupBy] = useState<string>(chart?.config.groupBy ?? "__none");
  const [startF, setStartF] = useState(chart?.config.start ?? "created");
  const [endF, setEndF] = useState(chart?.config.end ?? "due");
  const [scale, setScale] = useState<"week" | "month" | "year">(chart?.config.scale ?? "month");
  const [milestone, setMilestone] = useState(chart?.config.milestone ?? "current");
  const [shared, setShared] = useState(chart ? chart.shared : isAdmin);
  const [pending, start] = useTransition();
  const label = CHART_TYPES.find((t) => t.type === type)?.label ?? "Chart";
  const placeholder = type === "pie" || type === "bar" ? `${w.Many} by ${lists.find((f) => f.key === field)?.label.replace(/ \(.*\)$/, "").toLowerCase()}` : type === "gantt" ? `${w.Many} schedule` : "Burndown";
  // Editing keeps the criteria the chart was saved with; a new chart takes the view's current ones.
  const savedCriteria = chart ? chart.config.criteria : criteria;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveChart({
        id: chart?.id,
        projectId,
        tracker,
        type,
        title: title.trim() || placeholder,
        shared,
        config: {
          field,
          groupBy: groupBy === "__none" ? null : groupBy,
          start: startF,
          end: endF,
          scale,
          milestone,
          criteria: chart ? (savedCriteria ?? {}) : (criteria ?? {}),
        },
      });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      toast.success(chart ? "Chart saved" : "Chart added");
      onClose();
      router.refresh();
    });
  }

  const openSprints = ctx.sprints.filter((s) => s.status !== "completed");
  const pastSprints = ctx.sprints.filter((s) => s.status === "completed");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{chart ? "Edit chart" : `New ${label.toLowerCase()} chart`}</DialogTitle>
            <DialogDescription>{CHART_TYPES.find((t) => t.type === type)?.hint}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="chart-title">Title</Label>
              <Input id="chart-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder} maxLength={80} />
            </div>
            <Pick label="Chart type" value={type} onChange={(v) => setType(v as ChartType)} options={CHART_TYPES.map((t) => ({ key: t.type, label: t.label }))} />

            {(type === "pie" || type === "bar") && (
              <Pick label={type === "pie" ? "Count by" : "Bars by"} value={field} onChange={setField} options={lists} />
            )}
            {type === "bar" && (
              <Pick
                label="Split each bar by"
                value={groupBy}
                onChange={setGroupBy}
                options={[{ key: "__none", label: "Nothing" }, ...lists.filter((f) => f.key !== field)]}
              />
            )}
            {type === "gantt" && (
              <>
                <Pick label="Start date" value={startF} onChange={setStartF} options={dates} />
                <Pick label="End date" value={endF} onChange={setEndF} options={dates} />
                <Pick
                  label="Scale"
                  value={scale}
                  onChange={(v) => setScale(v as typeof scale)}
                  options={[
                    { key: "week", label: "Week" },
                    { key: "month", label: "Month" },
                    { key: "year", label: "Year" },
                  ]}
                />
              </>
            )}
            {type === "burndown" && (
              <Pick
                label="Sprint or release"
                value={milestone}
                onChange={setMilestone}
                options={[
                  { key: "current", label: "The running sprint" },
                  ...openSprints.map((s) => ({ key: `sprint:${s.id}`, label: `Sprint ${s.name}` })),
                  ...ctx.releases.map((r) => ({ key: `release:${r.id}`, label: `Release ${r.name}` })),
                  ...pastSprints.map((s) => ({ key: `sprint:${s.id}`, label: `Sprint ${s.name} (finished)` })),
                ]}
              />
            )}
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Who sees it</legend>
            {isAdmin ? (
              <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                {(
                  [
                    [true, UsersIcon, "Everyone on the project", "Can go on the project Dashboard."],
                    [false, UserIcon, "Only me", "A personal chart."],
                  ] as const
                ).map(([v, I, t, hint]) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={shared === v}
                    onClick={() => setShared(v)}
                    className={cn(
                      "flex items-start gap-2 rounded-md border p-2.5 text-left text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      shared === v ? "border-primary bg-primary/5" : "hover:bg-muted",
                    )}
                  >
                    <I className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span>
                      <span className="block font-medium">{t}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Only you. Admins make charts for the whole project.</p>
            )}
          </fieldset>

          <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            Saved with the filters {chart ? "it was saved with" : "set now"}: {criteriaText(tracker, savedCriteria, ctx).toLowerCase()}. Here the chart follows the
            filters you pick; on the project Dashboard it uses the saved ones.
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2Icon className="animate-spin" />} {chart ? "Save chart" : "Add chart"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { key: string; label: string }[] }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.key} value={o.key}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
