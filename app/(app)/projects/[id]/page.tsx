import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeftIcon,
  CalendarRangeIcon,
  DownloadIcon,
  PencilIcon,
  PlusIcon,
  RepeatIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/page-header";
import { ProjectDialog } from "@/components/projects/project-dialog";
import { ProjectBoard } from "@/components/projects/project-board";
import { prettyDay } from "@/components/projects/date-picker";
import {
  ColorDot,
  MemberStack,
  ProjectStatusBadge,
  TONE_CLASS,
  deadlineLabel,
} from "@/components/projects/project-bits";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { TaskList } from "@/components/tasks/task-list";
import { requireUser } from "@/lib/auth";
import { getProject, listMembers, listProjects, listTasks } from "@/lib/data";
import { COLOR_CLASSES } from "@/lib/constants";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Project" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-4 text-muted-foreground">
        <Link href="/projects">
          <ArrowLeftIcon /> All projects
        </Link>
      </Button>
      <Suspense fallback={<DetailSkeleton />}>
        <ProjectDetail params={props.params} />
      </Suspense>
    </>
  );
}

async function ProjectDetail({ params }: { params: PageProps<"/projects/[id]">["params"] }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const user = await requireUser();
  const project = await getProject(user, id);
  if (!project) notFound();

  const [tasks, members, allProjects] = await Promise.all([
    listTasks(user, { projectIds: [id], includePaused: true }),
    listMembers(),
    listProjects(user),
  ]);
  const { today } = currentPeriods(user.timezone);
  const byId = new Map(members.map((m) => [m.id, m]));
  const projectMembers = project.memberIds.map((mid) => byId.get(mid)).filter((m) => m !== undefined);
  const choices = (allProjects.some((p) => p.id === id) ? allProjects : [project, ...allProjects]).map((p) => ({
    id: p.id,
    name: p.name,
    color: p.color,
    memberIds: p.memberIds,
  }));

  const oneOff = tasks.filter((t) => t.cadence === "once");
  const recurring = tasks.filter((t) => t.cadence !== "once");
  const done = oneOff.filter((t) => t.status === "done").length;
  const blocked = oneOff.filter((t) => t.status === "blocked").length;
  const overdue = oneOff.filter((t) => t.status !== "done" && t.dueDate && t.dueDate < today).length;
  const recurringDone = recurring.filter((t) => !t.paused && t.doneThisPeriod).length;
  const recurringActive = recurring.filter((t) => !t.paused).length;
  const pct = oneOff.length ? Math.round((done / oneOff.length) * 100) : 0;
  const deadline = deadlineLabel(project.targetDate, today, project.status);
  const color = COLOR_CLASSES[project.color] ?? COLOR_CLASSES.slate;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="relative overflow-hidden rounded-2xl border bg-card p-6 sm:p-8">
        <span className={cn("absolute inset-y-0 left-0 w-1", color.bar)} aria-hidden />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <ColorDot color={project.color} className="size-3" />
              <ProjectStatusBadge status={project.status} />
              {deadline && (
                <span className={cn("text-xs", TONE_CLASS[deadline.tone])}>{deadline.text}</span>
              )}
            </div>
            <h1 className="font-display text-3xl tracking-tight break-words sm:text-4xl">{project.name}</h1>
            {project.description && (
              <p className="max-w-3xl text-sm whitespace-pre-wrap text-muted-foreground">{project.description}</p>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-sm text-muted-foreground">
              {(project.startDate || project.targetDate) && (
                <span className="flex items-center gap-1.5">
                  <CalendarRangeIcon className="size-4" />
                  {project.startDate ? prettyDay(project.startDate) : "—"} → {project.targetDate ? prettyDay(project.targetDate) : "—"}
                </span>
              )}
              <span className="flex items-center gap-2">
                <MemberStack members={projectMembers} max={6} />
                {projectMembers.length} member{projectMembers.length === 1 ? "" : "s"}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link href={`/export?projects=${project.id}`}>
                <DownloadIcon /> Export
              </Link>
            </Button>
            {project.canManage && (
              <ProjectDialog members={members} project={project} currentUserId={user.id}>
                <Button variant="outline">
                  <PencilIcon /> Manage
                </Button>
              </ProjectDialog>
            )}
            <TaskDialog projects={choices} members={members} defaultProjectId={project.id}>
              <Button>
                <PlusIcon /> New task
              </Button>
            </TaskDialog>
          </div>
        </div>
      </div>

      {/* Stats */}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Progress" value={`${pct}%`} hint={`${done} of ${oneOff.length} tasks done`}>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", color.bar)} style={{ width: `${pct}%` }} />
          </div>
        </Stat>
        <Stat label="Recurring today / this week" value={`${recurringDone}/${recurringActive}`} hint="Checked off this period" />
        <Stat label="Blocked" value={String(blocked)} hint={blocked ? "Needs attention" : "Nothing blocked"} tone={blocked ? "danger" : undefined} />
        <Stat label="Overdue" value={String(overdue)} hint={overdue ? "Past their due date" : "All on schedule"} tone={overdue ? "danger" : undefined} />
      </dl>

      {/* Views */}
      <Tabs defaultValue="board" className="gap-4">
        <TabsList>
          <TabsTrigger value="board">Board</TabsTrigger>
          <TabsTrigger value="recurring">
            Recurring <span className="ml-1 text-xs text-muted-foreground tabular-nums">{recurring.length}</span>
          </TabsTrigger>
          <TabsTrigger value="all">
            All tasks <span className="ml-1 text-xs text-muted-foreground tabular-nums">{tasks.length}</span>
          </TabsTrigger>
        </TabsList>
        <TabsContent value="board">
          <ProjectBoard tasks={tasks} projects={choices} members={members} projectId={project.id} today={today} />
        </TabsContent>
        <TabsContent value="recurring">
          {recurring.length ? (
            <TaskList tasks={recurring} projects={choices} members={members} />
          ) : (
            <EmptyState
              icon={RepeatIcon}
              title="No recurring tasks"
              description="Add daily stand-ups, weekly reviews or any routine the team checks off every period."
              action={
                <TaskDialog projects={choices} members={members} defaultProjectId={project.id} defaultCadence="daily">
                  <Button variant="outline">
                    <PlusIcon /> Add a recurring task
                  </Button>
                </TaskDialog>
              }
            />
          )}
        </TabsContent>
        <TabsContent value="all">
          <TaskList tasks={tasks} projects={choices} members={members} selectable />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
  children,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "danger";
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</dt>
      <dd className={cn("mt-2 text-2xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>
        {value}
      </dd>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      {children}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-8">
      <Skeleton className="h-48 rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
