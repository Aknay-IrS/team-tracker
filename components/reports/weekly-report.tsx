import { CADENCE_LABEL, COLOR_CLASSES, STATUS_LABEL } from "@/lib/constants";
import type { TaskStatus } from "@/lib/db/schema";
import { formatMinutes, rangeLabel, reportSummary, type ReportTask, type WeeklyReport } from "@/lib/reports";
import { cn } from "@/lib/utils";
import { TaskLine } from "./task-line";
import { GroupLabel, Lozenge } from "./bits";

/** Print rules: hide the app chrome and controls, let the report use the full page. */
const PRINT_CSS = `@media print{
  @page{margin:14mm}
  [data-slot=sidebar],[data-slot=sidebar-gap],[data-slot=sidebar-container],header.sticky,[data-print=hide]{display:none!important}
  [data-slot=sidebar-wrapper],[data-slot=sidebar-inset],#content{display:block!important;max-width:none!important;padding:0!important;margin:0!important;background:#fff!important}
  [data-report] section,[data-report] article{break-inside:avoid}
  [data-report] button{pointer-events:none}
}`;

const STATUS_TONE: Record<TaskStatus, "neutral" | "primary" | "danger" | "success"> = {
  todo: "neutral",
  in_progress: "primary",
  blocked: "danger",
  done: "success",
};

const shortDay = (k: string | null) =>
  k ? new Date(`${k}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "";

export function WeeklyReportView({ report: r }: { report: WeeklyReport }) {
  const s = reportSummary(r);
  const c = COLOR_CLASSES[r.project.color] ?? COLOR_CLASSES.slate;
  const stats: { label: string; value: string | number; tone?: "danger" | "warning" }[] = [
    { label: "Completed", value: s.completed },
    { label: "In progress", value: s.inProgress },
    { label: "Blocked", value: s.blocked, tone: s.blocked ? "danger" : undefined },
    { label: "New", value: s.created },
    { label: "Overdue", value: s.overdue, tone: s.overdue ? "warning" : undefined },
    { label: "Hours logged", value: s.hours },
  ];
  const maxMinutes = Math.max(1, ...r.hours.map((h) => h.minutes));

  return (
    <div data-report className="space-y-6">
      <style>{PRINT_CSS}</style>

      <div className="flex flex-wrap items-end justify-between gap-2 border-b pb-4">
        <div>
          <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <span className={cn("size-2.5 rounded-[3px]", c.dot)} aria-hidden />
            <span className="font-mono">{r.project.key}</span>
            {r.project.ownerName && <span>· Owner {r.project.ownerName}</span>}
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">{r.project.name}</h2>
        </div>
        <p className="text-sm text-muted-foreground tabular-nums">Week of {rangeLabel(r.week.from, r.week.to)}</p>
      </div>

      <section
        aria-label="Summary"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3 lg:grid-cols-6 print:grid-cols-6"
      >
        {stats.map((x) => (
          <div key={x.label} className="flex flex-col gap-1 bg-card p-4 sm:px-5">
            <p className="text-xs font-medium text-muted-foreground">{x.label}</p>
            <p
              className={cn(
                "text-2xl font-semibold tracking-tight tabular-nums",
                x.tone === "danger" && "text-destructive",
                x.tone === "warning" && "text-amber-700 dark:text-warning",
              )}
            >
              {x.value}
            </p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-3 print:grid-cols-1">
        <div className="space-y-6 lg:col-span-2 print:col-span-1">
          <TaskSection title="Completed" items={r.completed} empty="Nothing completed this week." meta={(t) => <Meta who={t.assigneeName} extra={shortDay(t.completedOn)} />} />
          <TaskSection title="In progress" items={r.inProgress} empty="Nothing in progress." meta={(t) => <Meta who={t.assigneeName} extra={t.dueDate ? `due ${shortDay(t.dueDate)}` : undefined} />} />
          <TaskSection
            title="Blocked"
            items={r.blocked}
            empty="Nothing blocked."
            tone="danger"
            meta={(t) => {
              const b = r.blocked.find((x) => x.id === t.id)!;
              return (
                <>
                  {b.waitingOn.length > 0 && <span className="max-w-40 truncate text-xs text-muted-foreground">Waiting on {b.waitingOn.join(", ")}</span>}
                  {b.isBlocked && <Lozenge tone="danger">Blocked</Lozenge>}
                  <Meta who={t.assigneeName} />
                </>
              );
            }}
          />
          <TaskSection title="Overdue" items={r.overdue} empty="Nothing overdue." meta={(t) => <Meta who={t.assigneeName} extra={<Lozenge tone="warning">due {shortDay(t.dueDate)}</Lozenge>} />} />
          <TaskSection title="New this week" items={r.created} empty="No new tasks." meta={(t) => <Meta who={t.assigneeName} extra={t.cadence === "once" ? <Lozenge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Lozenge> : <Lozenge>{CADENCE_LABEL[t.cadence]}</Lozenge>} />} />
        </div>

        <div className="space-y-6">
          <Panel title="Hours logged" subtitle={formatMinutes(r.totalMinutes)}>
            {r.hours.length ? (
              <ul className="space-y-2.5">
                {r.hours.map((h) => (
                  <li key={h.userId ?? h.name} className="text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate">{h.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">{formatMinutes(h.minutes)}</span>
                    </div>
                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(h.minutes / maxMinutes) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No time logged this week.</p>
            )}
          </Panel>

          <Panel title="Sprint" subtitle={r.cycle ? (r.cycle.status === "active" ? "Active" : r.cycle.status === "completed" ? "Completed" : "Planned") : undefined}>
            {r.cycle ? (
              <div className="space-y-2 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{r.cycle.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{rangeLabel(r.cycle.startDate, r.cycle.endDate)}</span>
                </div>
                <Progress label={`${r.cycle.name} points`} done={r.cycle.donePoints} total={r.cycle.totalPoints} />
                <p className="text-xs text-muted-foreground tabular-nums">
                  {r.cycle.donePoints} of {r.cycle.totalPoints} points · {r.cycle.doneTasks} of {r.cycle.totalTasks} tasks done
                  {r.cycle.unsized ? ` · ${r.cycle.unsized} unsized` : ""}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No active sprint.</p>
            )}
          </Panel>

          <Panel title="Goals" subtitle={r.goals.length ? `${r.goals.filter((g) => g.status === "done").length} of ${r.goals.length} complete` : undefined}>
            {r.goals.length ? (
              <ul className="space-y-3">
                {r.goals.map((g) => {
                  const gc = COLOR_CLASSES[g.color] ?? COLOR_CLASSES.slate;
                  return (
                    <li key={g.id} className="space-y-1.5 text-sm">
                      <div className="flex items-center gap-2">
                        <span className={cn("size-2 shrink-0 rounded-full", gc.dot)} aria-hidden />
                        <span className="truncate">{g.name}</span>
                        {g.status === "done" && <Lozenge tone="success">Done</Lozenge>}
                        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                          {g.done}/{g.total}
                        </span>
                      </div>
                      <Progress label={`${g.name} progress`} done={g.done} total={g.total} barClass={gc.bar} />
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No goals yet.</p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Meta({ who, extra }: { who: string | null; extra?: React.ReactNode }) {
  return (
    <>
      {extra && (typeof extra === "string" ? <span className="text-xs text-muted-foreground tabular-nums">{extra}</span> : extra)}
      <span className="hidden max-w-32 truncate text-xs text-muted-foreground sm:inline print:inline">{who ?? "Unassigned"}</span>
    </>
  );
}

function TaskSection({
  title,
  items,
  empty,
  meta,
  tone,
}: {
  title: string;
  items: ReportTask[];
  empty: string;
  meta: (t: ReportTask) => React.ReactNode;
  tone?: "danger";
}) {
  return (
    <section aria-label={title} className={cn("rounded-lg border bg-card", tone === "danger" && items.length > 0 && "border-destructive/30")}>
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <GroupLabel count={items.length} className={cn(tone === "danger" && items.length > 0 && "text-destructive")}>
          {title}
        </GroupLabel>
      </div>
      {items.length ? (
        <ul className="divide-y">
          {items.map((t) => (
            <TaskLine key={t.id} taskKey={t.key} title={t.title} meta={meta(t)} className="px-4 py-1.5" />
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  );
}

function Panel({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <GroupLabel>{title}</GroupLabel>
        {subtitle && <span className="text-xs text-muted-foreground tabular-nums">{subtitle}</span>}
      </div>
      {children}
    </section>
  );
}

function Progress({ label, done, total, barClass }: { label: string; done: number; total: number; barClass?: string }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div
      className="h-1.5 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn("h-full rounded-full", barClass ?? "bg-primary")} style={{ width: `${pct}%` }} />
    </div>
  );
}
