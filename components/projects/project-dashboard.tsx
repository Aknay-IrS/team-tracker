import Link from "next/link";
import { BugIcon, IterationCwIcon, PackageIcon } from "lucide-react";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { DeadlineBadge } from "@/components/planning/deadline-forecast";
import { ProgressBar, plural } from "@/components/planning/shared";
import { shortDay } from "@/components/projects/dates";
import { STATUS_STYLE } from "@/components/tasks/badges";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import type { BacklogData } from "@/lib/planning";
import { cn } from "@/lib/utils";

const WEEKS = 8;
const DAY = 86_400_000;

/** Project home: how the work is going, at a glance. */
export function ProjectDashboard({
  projectId,
  tasks,
  plan,
  today,
}: {
  projectId: string;
  tasks: TaskView[];
  /** The top backlog's planning data: running sprint, burndown, releases. */
  plan: BacklogData | null;
  today: string;
}) {
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const done = oneOff.filter((t) => t.status === "done").length;
  const pct = oneOff.length ? Math.round((done / oneOff.length) * 100) : 0;
  const open = (type: TaskView["type"]) => oneOff.filter((t) => t.type === type && t.status !== "done").length;
  const blocked = oneOff.filter((t) => t.status === "blocked").length;
  const overdue = oneOff.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const base = `/projects/${projectId}`;

  const rows = [
    { label: "Stories", items: oneOff.filter((t) => t.type === "story") },
    { label: "Tasks", items: oneOff.filter((t) => t.type === "task" || t.type === "subtask") },
    { label: "Bugs", items: oneOff.filter((t) => t.type === "bug") },
  ];
  const releases = (plan?.releases ?? []).filter((r) => r.status !== "released");
  const active = plan?.active ?? null;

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

      <div className="grid gap-5 lg:grid-cols-2">
        <Card
          title={active ? `Running sprint: ${active.name}` : "Running sprint"}
          icon={IterationCwIcon}
          action={active ? <Link href={`${base}/sprints/${active.id}`}>Open sprint</Link> : <Link href={`${base}?tab=backlog`}>Plan a sprint</Link>}
        >
          {active && plan?.burndown ? (
            <BurndownChart data={plan.burndown} />
          ) : (
            <Empty>{active ? "The burndown starts filling in after the first day." : "No sprint is running. Plan one on the Backlog and start it."}</Empty>
          )}
        </Card>

        <Card title="Releases" icon={PackageIcon} action={<Link href={`${base}?tab=releases`}>All releases</Link>}>
          {releases.length ? (
            <ul className="space-y-3.5">
              {releases.slice(0, 6).map((r) => (
                <li key={r.id} className="space-y-1.5">
                  <div className="flex min-w-0 items-center gap-2 text-sm">
                    <Link href={`${base}/releases/${r.id}`} className="min-w-0 truncate font-medium hover:text-primary hover:underline">
                      {r.name}
                    </Link>
                    <DeadlineBadge f={r.forecast} />
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                      {r.releaseDate ? `Due ${shortDay(r.releaseDate, today)}` : "No date"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <ProgressBar value={r.doneItems} max={r.items} label={`${r.name} progress`} className="h-1.5 flex-1" />
                    <span className="w-20 text-right">
                      {r.doneItems} of {r.items} done
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No release planned yet.</Empty>
          )}
        </Card>

        <Card title="Work by status">
          <StatusBars rows={rows} />
        </Card>

        <Card title={`Bugs opened and closed, last ${WEEKS} weeks`} icon={BugIcon} action={<Link href={`${base}?tab=bugs`}>All bugs</Link>}>
          <BugTrend bugs={oneOff.filter((t) => t.type === "bug")} today={today} />
        </Card>
      </div>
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

function Card({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-4 rounded-lg border bg-card p-4">
      <header className="flex items-center gap-2">
        {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
        <h3 className="min-w-0 truncate text-sm font-semibold">{title}</h3>
        {action && <span className="ml-auto shrink-0 text-xs text-primary hover:underline">{action}</span>}
      </header>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed bg-muted/30 px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/** One stacked bar per kind of work, split by status, with a legend (never colour alone: counts are in the hover and the table). */
function StatusBars({ rows }: { rows: { label: string; items: TaskView[] }[] }) {
  const counts = rows.map((r) => ({
    label: r.label,
    total: r.items.length,
    by: Object.fromEntries(STATUSES.map((s) => [s, r.items.filter((t) => t.status === s).length])) as Record<TaskStatus, number>,
  }));
  if (!counts.some((c) => c.total)) return <Empty>Nothing here yet.</Empty>;
  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        {STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-[3px]", STATUS_STYLE[s].dot)} aria-hidden />
            {STATUS_LABEL[s]}
          </li>
        ))}
      </ul>
      <table className="w-full text-sm">
        <caption className="sr-only">Work by status</caption>
        <tbody>
          {counts.map((c) => (
            <tr key={c.label}>
              <th scope="row" className="w-16 py-1.5 pr-3 text-left text-xs font-medium text-muted-foreground">
                {c.label}
              </th>
              <td className="py-1.5">
                {c.total ? (
                  <div className="flex h-3 gap-0.5 overflow-hidden rounded-[4px]" role="img" aria-label={STATUSES.map((s) => `${STATUS_LABEL[s]} ${c.by[s]}`).join(", ")}>
                    {STATUSES.filter((s) => c.by[s]).map((s) => (
                      <div
                        key={s}
                        className={cn("h-full first:rounded-l-[4px] last:rounded-r-[4px]", STATUS_STYLE[s].dot)}
                        style={{ width: `${(c.by[s] / c.total) * 100}%` }}
                        title={`${c.label}: ${c.by[s]} ${STATUS_LABEL[s].toLowerCase()}`}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="h-3 rounded-[4px] bg-muted" title={`No ${c.label.toLowerCase()}`} />
                )}
              </td>
              <td className="w-10 py-1.5 pl-3 text-right text-xs text-muted-foreground tabular-nums">{c.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Bugs opened vs closed per week: two thin bars per week, one shared axis. */
function BugTrend({ bugs, today }: { bugs: TaskView[]; today: string }) {
  const end = new Date(`${today}T00:00:00Z`).getTime() + DAY;
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const from = end - (WEEKS - i) * 7 * DAY;
    const to = from + 7 * DAY;
    const inWeek = (d: Date | null) => !!d && d.getTime() >= from && d.getTime() < to;
    return {
      label: shortDay(new Date(from).toISOString().slice(0, 10), today),
      opened: bugs.filter((b) => inWeek(b.createdAt)).length,
      closed: bugs.filter((b) => b.status === "done" && inWeek(b.completedAt)).length,
    };
  });
  const max = Math.max(1, ...weeks.flatMap((w) => [w.opened, w.closed]));
  if (!weeks.some((w) => w.opened || w.closed)) return <Empty>No bugs opened or closed in the last {WEEKS} weeks.</Empty>;
  return (
    <div className="space-y-3">
      <ul className="flex gap-4 text-xs text-muted-foreground" aria-label="Legend">
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-chart-4" aria-hidden /> Opened
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-chart-2" aria-hidden /> Closed
        </li>
      </ul>
      <div className="flex h-36 items-end gap-2 border-b border-border/70" role="img" aria-label={weeks.map((w) => `Week of ${w.label}: ${w.opened} opened, ${w.closed} closed`).join(". ")}>
        {weeks.map((w) => (
          <div key={w.label} className="group flex h-full flex-1 items-end justify-center gap-0.5" title={`Week of ${w.label}: ${w.opened} opened, ${w.closed} closed`}>
            <div className="w-2.5 rounded-t-[4px] bg-chart-4 group-hover:opacity-80" style={{ height: `${(w.opened / max) * 100}%` }} />
            <div className="w-2.5 rounded-t-[4px] bg-chart-2 group-hover:opacity-80" style={{ height: `${(w.closed / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="flex gap-2 text-[10px] text-muted-foreground tabular-nums">
        {weeks.map((w, i) => (
          <span key={w.label} className="flex-1 text-center">
            {i % 2 === 0 ? w.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}
