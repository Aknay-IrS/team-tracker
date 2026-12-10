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
    <TaskDialog projects={projects} members={members}>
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
      {/* ── Stats ── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <RingStat label="Daily done" done={stats.dailyDone} total={stats.dailyTotal} icon={RepeatIcon} />
        <RingStat label="Weekly done" done={stats.weeklyDone} total={stats.weeklyTotal} icon={CalendarDaysIcon} />
        <NumberStat label="Open tasks" value={stats.openCount} hint={`${stats.teamOpen} across the team`} icon={CircleDotIcon} />
        <NumberStat
          label="Overdue"
          value={stats.overdueCount}
          hint={stats.overdueCount ? "Needs attention" : "You're on track"}
          icon={AlertTriangleIcon}
          tone={stats.overdueCount ? "danger" : "default"}
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        {/* ── Checklists ── */}
        <div className="space-y-8 lg:col-span-2">
          <Section
            title="Daily"
            subtitle={`${stats.dailyDone} of ${stats.dailyTotal} checked off today`}
            action={
              <TaskDialog projects={projectOptions} members={members} defaultCadence="daily">
                <Button variant="ghost" size="sm">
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
                <Button variant="ghost" size="sm">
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
              <Button variant="ghost" size="sm" asChild>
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
              <Button variant="ghost" size="sm" asChild>
                <Link href="/projects">
                  View all <ArrowRightIcon />
                </Link>
              </Button>
            }
          >
            {activeProjects.length ? (
              <ul className="space-y-2">
                {activeProjects.map((p) => {
                  const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
                  const c = COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate;
                  return (
                    <li key={p.id}>
                      <Link
                        href={`/projects/${p.id}`}
                        className="block rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40"
                      >
                        <div className="flex items-center gap-2">
                          <span className={cn("size-2.5 shrink-0 rounded-full", c.dot)} />
                          <span className="truncate text-sm font-medium">{p.name}</span>
                          {p.status !== "active" && (
                            <span className="ml-auto text-[11px] text-muted-foreground">{PROJECT_STATUS_LABEL[p.status]}</span>
                          )}
                        </div>
                        <div className="mt-3 flex items-center gap-3">
                          <div
                            className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                            role="progressbar"
                            aria-valuenow={pct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${p.name} progress`}
                          >
                            <div className={cn("h-full rounded-full", c.bar)} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="w-16 text-right text-xs text-muted-foreground tabular-nums">
                            {p.doneCount}/{p.taskCount}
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
      <div className="mb-3 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function RingStat({
  label,
  done,
  total,
  icon: Icon,
}: {
  label: string;
  done: number;
  total: number;
  icon: React.ComponentType<{ className?: string }>;
}) {
  const pct = total ? done / total : 0;
  const r = 20;
  const circ = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-4 rounded-xl border bg-card p-5">
      <div className="relative size-14 shrink-0">
        <svg viewBox="0 0 48 48" className="size-14 -rotate-90" aria-hidden>
          <circle cx="24" cy="24" r={r} fill="none" strokeWidth="4" className="stroke-muted" />
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            className="stroke-primary transition-[stroke-dashoffset] duration-500"
            strokeDasharray={circ}
            strokeDashoffset={circ * (1 - pct)}
          />
        </svg>
        <span className="absolute inset-0 grid place-items-center text-xs font-semibold tabular-nums">
          {Math.round(pct * 100)}%
        </span>
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Icon className="size-3.5" /> {label}
        </p>
        <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
          {done}
          <span className="text-base font-normal text-muted-foreground">/{total}</span>
        </p>
      </div>
    </div>
  );
}

function NumberStat({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
}: {
  label: string;
  value: number;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  tone?: "default" | "danger";
}) {
  return (
    <div className={cn("rounded-xl border bg-card p-5", tone === "danger" && "border-destructive/30 bg-destructive/5")}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className={cn("size-3.5", tone === "danger" && "text-destructive")} /> {label}
      </p>
      <p className={cn("mt-1 text-3xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function CompletionChart({ days }: { days: { key: string; done: number; total: number }[] }) {
  const hasData = days.some((d) => d.total > 0);
  return (
    <div className="rounded-xl border bg-card p-5">
      {hasData ? (
        <div className="flex h-36 items-end gap-2" role="list" aria-label="Daily completion, last 7 days">
          {days.map((d, i) => {
            const pct = d.total ? d.done / d.total : 0;
            const isToday = i === days.length - 1;
            return (
              <div key={d.key} role="listitem" className="flex h-full flex-1 flex-col items-center gap-2">
                <div className="relative flex w-full flex-1 items-end overflow-hidden rounded-md bg-muted/60">
                  <div
                    className="w-full rounded-md transition-[height] duration-500"
                    style={{
                      height: `${Math.max(pct * 100, d.done ? 6 : 0)}%`,
                      background: "var(--chart-1)",
                      opacity: isToday ? 1 : 0.7,
                    }}
                    title={`${d.key}: ${d.done}/${d.total}`}
                  />
                </div>
                <span className={cn("text-[11px] text-muted-foreground", isToday && "font-semibold text-foreground")}>
                  {format(parseDay(d.key), "EEEEE")}
                </span>
                <span className="sr-only">
                  {d.key}: {d.done} of {d.total} done
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">Daily tasks will show the team&apos;s rhythm here.</p>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-40 rounded-xl" />
            </div>
          ))}
        </div>
        <div className="space-y-6">
          <Skeleton className="h-48 rounded-xl" />
          <Skeleton className="h-64 rounded-xl" />
        </div>
      </div>
    </div>
  );
}
