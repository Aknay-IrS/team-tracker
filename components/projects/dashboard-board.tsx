"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, ChevronRightIcon, FlagIcon, Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { addDashboardWidget, moveDashboardWidget, removeDashboardWidget } from "@/app/actions/charts";
import { ChartCard, TYPE_ICON } from "@/components/charts/tracker-charts";
import { applyCriteria, chartSummary, criteriaText, trackerItems, type ChartContext, type ChartDef } from "@/lib/chart-model";
import type { TaskView } from "@/lib/data";
import { cn } from "@/lib/utils";

export type BoardWidget = { id: string; kind: "milestones" } | { id: string; kind: "chart"; chart: ChartDef };

/**
 * The project Dashboard's widgets (Tuleap: only project admins add, move or remove them).
 * Anyone can fold a widget away for themselves.
 */
export function DashboardBoard({
  projectId,
  widgets,
  milestones,
  tasks,
  ctx,
  isAdmin,
  projectCharts,
  tz,
  today,
}: {
  projectId: string;
  widgets: BoardWidget[];
  /** The Project milestones widget, drawn on the server. */
  milestones: React.ReactNode;
  /** The project's bugs and user stories. */
  tasks: TaskView[];
  ctx: ChartContext;
  isAdmin: boolean;
  /** Project charts an admin can add. */
  projectCharts: ChartDef[];
  tz: string;
  today: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const storeKey = `tt:dashboard-folded:${projectId}`;
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser
      setFolded(new Set(JSON.parse(localStorage.getItem(storeKey) ?? "[]")));
    } catch {}
  }, [storeKey]);
  const toggle = (id: string) => {
    const next = new Set(folded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFolded(next);
    try {
      localStorage.setItem(storeKey, JSON.stringify([...next]));
    } catch {}
  };

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.error ?? "Something went wrong");
      else {
        if (done) toast.success(done);
        router.refresh();
      }
    });

  const hasMilestones = widgets.some((w) => w.kind === "milestones");
  const onBoard = new Set(widgets.flatMap((w) => (w.kind === "chart" ? [w.chart.id] : [])));
  const addable = projectCharts.filter((c) => !onBoard.has(c.id));

  const addMenu = isAdmin && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" disabled={pending} data-testid="add-widget">
          {pending ? <Loader2Icon className="animate-spin" /> : <PlusIcon />} Add widget
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem disabled={hasMilestones} onSelect={() => run(() => addDashboardWidget(projectId, { kind: "milestones" }), "Added Project milestones")}>
          <FlagIcon /> Project milestones {hasMilestones && <span className="ml-auto text-xs text-muted-foreground">On the dashboard</span>}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Project charts</DropdownMenuLabel>
        {addable.length ? (
          addable.map((c) => {
            const Icon = TYPE_ICON[c.type];
            return (
              <DropdownMenuItem key={c.id} onSelect={() => run(() => addDashboardWidget(projectId, { kind: "chart", chartId: c.id }), `Added “${c.title}”`)}>
                <Icon />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="text-xs text-muted-foreground">{c.tracker === "bugs" ? "Bugs" : "Stories"}</span>
              </DropdownMenuItem>
            );
          })
        ) : (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {projectCharts.length ? "Every project chart is on the dashboard." : "No project charts yet. Make one in Bugs or User Stories → Charts, for everyone on the project."}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="space-y-3">
      {isAdmin && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">Only admins add, move or remove widgets. Everyone can fold one away for themselves.</p>
          {addMenu}
        </div>
      )}
      {widgets.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground">
          {isAdmin ? "No widgets on this dashboard. Add Project milestones or a project chart." : "No widgets on this dashboard yet."}
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {widgets.map((w, i) => {
            const isFolded = folded.has(w.id);
            const chart = w.kind === "chart" ? w.chart : null;
            const title = chart ? chart.title : "Project milestones";
            const items = chart ? applyCriteria(trackerItems(chart.tracker, tasks), chart.config.criteria, ctx) : [];
            const wide = !chart || chart.type === "gantt";
            const Icon = chart ? TYPE_ICON[chart.type] : FlagIcon;
            return (
              <section key={w.id} className={cn("min-w-0 rounded-lg border bg-card", wide && "lg:col-span-2")} aria-label={title} data-testid="dashboard-widget">
                <header className="flex items-center gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggle(w.id)}
                    aria-expanded={!isFolded}
                    aria-label={isFolded ? `Show ${title}` : `Fold ${title}`}
                    className="-ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {isFolded ? <ChevronRightIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
                  </button>
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold">{title}</h3>
                    {chart && (
                      <p className="truncate text-xs text-muted-foreground">
                        {chartSummary(chart, ctx)} · {criteriaText(chart.tracker, chart.config.criteria, ctx)} ({items.length})
                      </p>
                    )}
                  </div>
                  {chart && (
                    <Link href={`/projects/${projectId}?tab=${chart.tracker}&view=charts`} className="shrink-0 text-xs text-primary hover:underline">
                      Open in {chart.tracker === "bugs" ? "Bugs" : "User Stories"}
                    </Link>
                  )}
                  {isAdmin && (
                    <span className="flex shrink-0 items-center">
                      <Button variant="ghost" size="icon-sm" aria-label={`Move ${title} up`} disabled={pending || i === 0} onClick={() => run(() => moveDashboardWidget(projectId, w.id, -1))}>
                        <ArrowUpIcon />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Move ${title} down`}
                        disabled={pending || i === widgets.length - 1}
                        onClick={() => run(() => moveDashboardWidget(projectId, w.id, 1))}
                      >
                        <ArrowDownIcon />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Remove ${title} from the dashboard`}
                        disabled={pending}
                        onClick={() => run(() => removeDashboardWidget(projectId, w.id), `Removed “${title}” from the dashboard`)}
                      >
                        <XIcon />
                      </Button>
                    </span>
                  )}
                </header>
                {!isFolded && (
                  <div className="border-t px-4 py-4">
                    {chart ? (
                      <ChartCard chart={chart} items={items} ctx={ctx} projectId={projectId} tz={tz} today={today} canEdit={false} bare />
                    ) : (
                      milestones
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
