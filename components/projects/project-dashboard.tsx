import { ProgressBar, plural } from "@/components/planning/shared";
import { DashboardBoard, type BoardWidget } from "@/components/projects/dashboard-board";
import { MilestonesWidget } from "@/components/projects/milestones-widget";
import type { ChartContext, ChartDef } from "@/lib/chart-model";
import type { TaskView } from "@/lib/data";
import type { BacklogData } from "@/lib/planning";
import type { ReleasesData } from "@/lib/releases";
import { cn } from "@/lib/utils";

/**
 * Project home: the totals, then the project dashboard's widgets (Tuleap: Project milestones and
 * the tracker charts admins put there).
 */
export function ProjectDashboard({
  projectId,
  tasks,
  plan,
  releases,
  widgets,
  charts,
  ctx,
  isAdmin,
  tz,
  today,
}: {
  projectId: string;
  tasks: TaskView[];
  /** The top backlog: what's in it, and the running sprint. */
  plan: BacklogData;
  releases: ReleasesData;
  widgets: BoardWidget[];
  /** Charts this person sees (the project ones can be added as widgets). */
  charts: ChartDef[];
  ctx: ChartContext;
  isAdmin: boolean;
  tz: string;
  today: string;
}) {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const done = oneOff.filter((t) => t.status === "done").length;
  const pct = oneOff.length ? Math.round((done / oneOff.length) * 100) : 0;
  const open = (type: TaskView["type"]) => oneOff.filter((t) => t.type === type && t.status !== "done").length;
  const blocked = oneOff.filter((t) => t.status === "blocked").length;
  const overdue = oneOff.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const looseSprints = [plan.active, ...plan.planned]
    .filter((c): c is NonNullable<typeof c> => !!c && !c.releaseId && (c.status === "active" || (c.startDate <= today && today <= c.endDate)))
    .map((c) => ({ id: c.id, name: c.name, startDate: c.startDate, endDate: c.endDate, status: c.status }));

  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Progress" value={`${pct}%`} hint={`${done} of ${plural(oneOff.length, "item")} done`}>
          <ProgressBar value={done} max={oneOff.length} label="Project progress" className="mt-2.5 h-1" />
        </Kpi>
        <Kpi label="Open stories" value={open("story")} />
        <Kpi label="Open bugs" value={open("bug")} tone={open("bug") ? "danger" : undefined} />
        <Kpi label="Blocked" value={blocked} hint={blocked ? "Needs attention" : "Nothing blocked"} tone={blocked ? "danger" : undefined} />
        <Kpi label="Overdue" value={overdue} hint={overdue ? "Past their due date" : "All on schedule"} tone={overdue ? "danger" : undefined} />
      </dl>

      <DashboardBoard
        projectId={projectId}
        widgets={widgets}
        milestones={
          <MilestonesWidget
            projectId={projectId}
            releases={releases.releases}
            backlogCount={plan.backlog.filter((t) => t.status !== "done").length}
            looseSprints={looseSprints}
            unit={releases.unit}
            today={today}
          />
        }
        tasks={oneOff.filter((t) => t.type === "bug" || t.type === "story")}
        ctx={ctx}
        isAdmin={isAdmin}
        projectCharts={charts.filter((c) => c.shared)}
        tz={tz}
        today={today}
      />
    </div>
  );
}

function Kpi({ label, value, hint, tone, children }: { label: string; value: string | number; hint?: string; tone?: "danger"; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col bg-card px-4 py-3.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-2xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
      {children}
    </div>
  );
}
