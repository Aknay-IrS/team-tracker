import { Suspense, cache } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CalendarDaysIcon,
  CircleDotIcon,
  FolderKanbanIcon,
  PlusIcon,
  RepeatIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { TaskList } from "@/components/tasks/task-list";
import { requireUser } from "@/lib/auth";
import { dashboardData, listMembers } from "@/lib/data";
import { COLOR_CLASSES, PROJECT_STATUS_LABEL } from "@/lib/constants";
import { parseDay } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Today" };

export default function DashboardPage() {
  return (
    <>
      <PageHeader
        title="Today"
        description={
          <Suspense fallback={<span className="inline-block h-4 w-48 animate-pulse rounded bg-muted align-middle" />}>
            <Greeting />
          </Suspense>
        }
        actions={
          <Suspense fallback={<Button disabled><PlusIcon /> New task</Button>}>
            <NewTaskButton />
          </Suspense>
        }
      />
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard />
      </Suspense>
    </>
  );
}

/** One load per request, shared by every streamed section of the page. */
const load = cache(async () => {
  const user = await requireUser();
  const [data, members] = await Promise.all([dashboardData(user), listMembers()]);
  return { user, data, members };
});

async function Greeting() {
  const { user, data } = await load();
  const { today } = data.periods;
  const first = user.name.split(/\s+/)[0];
  return (
    <>
      {format(parseDay(today), "EEEE, d MMMM")} · Here&apos;s where things stand, {first}.
    </>
  );
}

async function NewTaskButton() {
  const { data, members } = await load();
  const projects = data.projects.map((p) => ({ id: p.id, name: p.name, color: p.color, memberIds: p.memberIds }));
  return (
    // Today is under My work: a task made here is personal (no project).
    <TaskDialog projects={projects} members={members} personal>
      <Button>
        <PlusIcon /> New task
      </Button>
    </TaskDialog>
  );
}

async function Dashboard() {
  const { data, members } = await load();
  const { stats, periods, projects } = data;
  const projectOptions = projects.map((p) => ({ id: p.id, name: p.name, color: p.color, memberIds: p.memberIds }));
  const [weekStart, weekEnd] = periods.weekRange;
  const activeProjects = projects.filter((p) => p.status === "active" || p.status === "on_hold").slice(0, 6);

  return (
    <div className="space-y-8">
      {/* ── Summary strip ── */}
      <section
        aria-label="Summary"
        className="grid grid-cols-2 overflow-hidden rounded-lg border bg-card lg:grid-cols-4 [&>*]:border-border max-lg:[&>*:nth-child(-n+2)]:border-b [&>*:nth-child(odd)]:border-r lg:[&>*:not(:last-child)]:border-r"
      >
        <ProgressStat label="Daily check-ins" done={stats.dailyDone} total={stats.dailyTotal} icon={RepeatIcon} />
        <ProgressStat label="Weekly check-ins" done={stats.weeklyDone} total={stats.weeklyTotal} icon={CalendarDaysIcon} />
        <NumberStat label="Open tasks" value={stats.openCount} hint={`${stats.teamOpen} across the team`} icon={CircleDotIcon} />
        <NumberStat
          label="Overdue"
          value={stats.overdueCount}
          hint={stats.overdueCount ? "Needs attention" : "Nothing overdue"}
          icon={AlertTriangleIcon}
          tone={stats.overdueCount ? "danger" : "default"}
        />
      </section>

      <div className="grid gap-8 lg:grid-cols-3">
        {/* ── Checklists ── */}
        <div className="space-y-8 lg:col-span-2">
          <Section
            title="Daily"
            subtitle={`${stats.dailyDone} of ${stats.dailyTotal} checked off today`}
            action={
              <TaskDialog projects={projectOptions} members={members} defaultCadence="daily">
                <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
                  <PlusIcon /> Add daily
                </Button>
              </TaskDialog>
            }
          >
            <TaskList
              tasks={data.daily}
              projects={projectOptions}
              members={members}
              today={periods.today}
              dense
              emptyMessage="No daily tasks assigned to you. Add habits like stand-up notes or inbox zero."
            />
          </Section>

          <Section
            title="This week"
            subtitle={`${format(parseDay(weekStart), "d MMM")} – ${format(parseDay(weekEnd), "d MMM")} · ${stats.weeklyDone} of ${stats.weeklyTotal} done`}
            action={
              <TaskDialog projects={projectOptions} members={members} defaultCadence="weekly">
                <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
                  <PlusIcon /> Add weekly
                </Button>
              </TaskDialog>
            }
          >
            <TaskList
              tasks={data.weekly}
              projects={projectOptions}
              members={members}
              today={periods.today}
              dense
              emptyMessage="No weekly tasks assigned to you."
            />
          </Section>

          <Section
            title="Up next"
            subtitle={
              stats.overdueCount
                ? `${stats.openCount} open · ${stats.overdueCount} overdue`
                : `${stats.openCount} open one-off task${stats.openCount === 1 ? "" : "s"}`
            }
            action={
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" asChild>
                <Link href="/tasks?assignee=me">
                  All my tasks <ArrowRightIcon />
                </Link>
              </Button>
            }
          >
            <TaskList
              tasks={data.open.slice(0, 12)}
              projects={projectOptions}
              members={members}
              today={periods.today}
              emptyMessage="Nothing open. Enjoy the calm."
            />
          </Section>
        </div>

        {/* ── Sidebar column ── */}
        <div className="space-y-8">
          <Section title="Team rhythm" subtitle="Daily check-ins, last 7 days">
            <CompletionChart days={data.last7} />
          </Section>

          <Section
            title="Projects"
            subtitle={`${projects.length} active`}
            action={
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" asChild>
                <Link href="/projects">
                  View all <ArrowRightIcon />
                </Link>
              </Button>
            }
          >
            {activeProjects.length ? (
              <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                {activeProjects.map((p) => {
                  const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
                  const c = COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate;
                  return (
                    <li key={p.id}>
                      <Link
                        href={`/projects/${p.id}`}
                        className="block px-4 py-3 transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                      >
                        <div className="flex items-center gap-2">
                          <span className={cn("size-2.5 shrink-0 rounded-[3px]", c.dot)} aria-hidden />
                          <span className="truncate text-sm font-medium">{p.name}</span>
                          {p.status !== "active" && (
                            <span className="rounded-[4px] bg-muted px-1.5 text-[11px] leading-5 font-medium text-muted-foreground">
                              {PROJECT_STATUS_LABEL[p.status]}
                            </span>
                          )}
                          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{pct}%</span>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <div
                            className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${p.name} progress`}
                          >
                            <div className={cn("h-full rounded-full", c.bar)} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-[11px] text-muted-foreground tabular-nums">
                            {p.taskCount ? `${p.doneCount} of ${p.taskCount} done` : "No tasks yet"}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState
                icon={FolderKanbanIcon}
                title="No projects yet"
                description="Group related work into projects to track progress together."
                action={
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/projects">Go to projects</Link>
                  </Button>
                }
              />
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}

/* ─── Pieces ──────────────────────────────────────────────────────────────── */

function Section({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-2.5 flex min-h-8 items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground tabular-nums">{subtitle}</p>}
        </div>
        {action && <div className="-mr-2 shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

function StatLabel({ icon: Icon, children, className }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("flex items-center gap-1.5 text-xs font-medium text-muted-foreground", className)}>
      <Icon className="size-3.5" aria-hidden /> {children}
    </p>
  );
}

function ProgressStat({
  label,
  done,
  total,
  icon,
}: {
  label: string;
  done: number;
  total: number;
  icon: React.ComponentType<{ className?: string }>;
}) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const complete = total > 0 && done === total;
  return (
    <div className="flex flex-col gap-2 p-4 sm:px-5">
      <StatLabel icon={icon}>{label}</StatLabel>
      <div className="flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight tabular-nums">{done}</span>
        <span className="text-sm text-muted-foreground tabular-nums">/ {total}</span>
        <span className={cn("ml-auto text-xs font-medium tabular-nums", complete ? "text-success" : "text-muted-foreground")}>
          {pct}%
        </span>
      </div>
      <div
        className="h-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${label}: ${done} of ${total}`}
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", complete ? "bg-success" : "bg-primary")}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function NumberStat({
  label,
  value,
  hint,
  icon,
  tone = "default",
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "default" | "danger";
}) {
  const danger = tone === "danger";
  return (
    <div className="flex flex-col gap-2 p-4 sm:px-5">
      <StatLabel icon={icon} className={cn(danger && "text-destructive")}>
        {label}
      </StatLabel>
      <div className="flex items-baseline gap-2">
        <span className={cn("text-2xl font-semibold tracking-tight tabular-nums", danger && "text-destructive")}>{value}</span>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn("size-1.5 rounded-full", danger ? "bg-destructive" : "bg-success")} aria-hidden />
        {hint}
      </p>
    </div>
  );
}

function CompletionChart({ days }: { days: { key: string; done: number; total: number }[] }) {
  const hasData = days.some((d) => d.total > 0);
  const done = days.reduce((n, d) => n + d.done, 0);
  const total = days.reduce((n, d) => n + d.total, 0);
  const rate = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="rounded-lg border bg-card p-4 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold tracking-tight tabular-nums">{hasData ? `${rate}%` : "—"}</span>
          <span className="text-xs text-muted-foreground">completion</span>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {done} of {total} check-ins
        </span>
      </div>

      <div className="mt-4 flex gap-2">
        {/* Y axis */}
        <div className="flex h-32 flex-col justify-between pb-px text-right text-[10px] leading-none text-muted-foreground/70 tabular-nums" aria-hidden>
          <span className="-translate-y-1/2">100%</span>
          <span>50%</span>
          <span className="translate-y-1/2">0</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative h-32">
            {/* Gridlines */}
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between" aria-hidden>
              <span className="border-t border-dashed border-border" />
              <span className="border-t border-dashed border-border" />
              <span className="border-t border-border" />
            </div>

            <ol className="relative flex h-full items-end gap-1.5 sm:gap-2" aria-label="Daily completion, last 7 days">
              {days.map((d, i) => {
                const pct = d.total ? d.done / d.total : 0;
                const isToday = i === days.length - 1;
                return (
                  <li key={d.key} className="flex h-full flex-1 items-end justify-center" title={`${format(parseDay(d.key), "EEE d MMM")}: ${d.done}/${d.total}`}>
                    <span className="sr-only">
                      {format(parseDay(d.key), "EEEE d MMMM")}: {d.done} of {d.total} done
                    </span>
                    <div
                      aria-hidden
                      className={cn(
                        "w-full max-w-7 rounded-t-[3px] transition-[height] duration-500",
                        d.done ? (isToday ? "bg-primary" : "bg-primary/55") : "bg-muted-foreground/15",
                      )}
                      style={{ height: d.done ? `${Math.max(pct * 100, 4)}%` : "2px" }}
                    />
                  </li>
                );
              })}
            </ol>

            {!hasData || done === 0 ? (
              <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-center">
                <span className="rounded-md border bg-card px-2.5 py-1 text-xs text-muted-foreground shadow-xs">
                  {hasData ? "No check-ins in the last 7 days" : "Add daily tasks to see the rhythm"}
                </span>
              </div>
            ) : null}
          </div>

          <div className="mt-2 flex gap-1.5 sm:gap-2" aria-hidden>
            {days.map((d, i) => (
              <span
                key={d.key}
                className={cn(
                  "flex-1 text-center text-[11px] text-muted-foreground",
                  i === days.length - 1 && "font-semibold text-foreground",
                )}
              >
                {format(parseDay(d.key), "EEEEE")}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8">
      <Skeleton className="h-[106px] rounded-lg" />
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-40 rounded-lg" />
            </div>
          ))}
        </div>
        <div className="space-y-6">
          <Skeleton className="h-48 rounded-lg" />
          <Skeleton className="h-64 rounded-lg" />
        </div>
      </div>
    </div>
  );
}
