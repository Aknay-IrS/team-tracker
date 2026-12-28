import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ArrowLeftIcon,
  CalendarRangeIcon,
  DownloadIcon,
  PlusIcon,
  RepeatIcon,
  LayoutListIcon,
  Settings2Icon,
  WorkflowIcon,
} from "lucide-react";
import { WorkflowDialog } from "@/components/projects/workflow-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/app/url-tabs";
import { MembersTab } from "@/components/projects/members-tab";
import { SectionsDialog } from "@/components/projects/sections-dialog";
import { visibleSections } from "@/lib/access";
import type { SectionKey } from "@/lib/nav-items";
import { EmptyState } from "@/components/page-header";
import { ProjectDialog } from "@/components/projects/project-dialog";
import { ProjectBoard } from "@/components/projects/project-board";
import { StatusesButton } from "@/components/projects/statuses-dialog";
import { prettyDay } from "@/components/projects/dates";
import { MemberStack, ProjectMark, ProjectStatusBadge, TONE_CLASS, deadlineLabel } from "@/components/projects/project-bits";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { TaskList } from "@/components/tasks/task-list";
import { BacklogTab } from "@/components/planning/backlog-tab";
import { GoalsTab } from "@/components/planning/goals-tab";
import { ReleasesTab } from "@/components/planning/releases-tab";
import { EpicsView } from "@/components/planning/epics-view";
import { BugsView } from "@/components/planning/bugs-view";
import { bugReleases, buildEpics, releaseNames } from "@/lib/work-items";
import { requireUser } from "@/lib/auth";
import { getProject, listMembers, listProjects, listTasks } from "@/lib/data";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Project" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ProjectPage(props: PageProps<"/projects/[id]">) {
  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3 h-7 px-2 text-xs text-muted-foreground">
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

  const [tasks, members, allProjects, releases, sectionMap] = await Promise.all([
    listTasks(user, { projectIds: [id], includePaused: true }),
    listMembers(),
    listProjects(user),
    releaseNames(id),
    visibleSections(user, [project]),
  ]);
  const sections = sectionMap.get(id) ?? new Set<SectionKey>();
  const tabOrder: SectionKey[] = ["board", "backlog", "releases", "epics", "bugs", "goals", "recurring", "all", "members"];
  const shown = tabOrder.filter((k) => sections.has(k));
  const has = (k: SectionKey) => sections.has(k);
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
  const epics = buildEpics(tasks, releases);
  const bugs = oneOff.filter((t) => t.type === "bug");
  const openEpics = epics.epics.filter((e) => e.status !== "done").length;
  const openBugs = bugs.filter((b) => b.status !== "done").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <ProjectMark color={project.color} className="size-3.5" />
            <h1 className="font-display text-2xl break-words">{project.name}</h1>
            <span className="font-mono text-xs font-medium text-muted-foreground" title="Task key prefix">
              {project.key}
            </span>
            <ProjectStatusBadge status={project.status} />
          </div>
          {project.description && (
            <p className="max-w-3xl text-sm whitespace-pre-wrap text-muted-foreground">{project.description}</p>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-2">
              <MemberStack members={projectMembers} max={6} />
              <span className="tabular-nums">
                {projectMembers.length} member
                {projectMembers.length === 1 ? "" : "s"}
              </span>
            </span>
            {(project.startDate || project.targetDate) && (
              <span className="flex items-center gap-1.5 tabular-nums">
                <CalendarRangeIcon className="size-3.5" aria-hidden />
                <span className="sr-only">Schedule:</span>
                {project.startDate ? prettyDay(project.startDate) : "No start"} –{" "}
                {project.targetDate ? prettyDay(project.targetDate) : "No target"}
              </span>
            )}
            {deadline && <span className={cn("font-medium", TONE_CLASS[deadline.tone])}>{deadline.text}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/export?projects=${project.id}`}>
              <DownloadIcon /> Export
            </Link>
          </Button>
          <StatusesButton projectId={project.id} canManage={project.canManage} />
          {project.canManage && (
            <SectionsDialog projectId={project.id} members={members}>
              <Button variant="outline" size="sm">
                <LayoutListIcon /> Sections
              </Button>
            </SectionsDialog>
          )}
          {project.canManage && (
            <WorkflowDialog projectId={project.id}>
              <Button variant="outline" size="sm">
                <WorkflowIcon /> Fields &amp; workflow
              </Button>
            </WorkflowDialog>
          )}
          {project.canManage && (
            <ProjectDialog members={members} project={project} currentUserId={user.id}>
              <Button variant="outline" size="sm">
                <Settings2Icon /> Manage
              </Button>
            </ProjectDialog>
          )}
          <TaskDialog projects={choices} members={members} defaultProjectId={project.id}>
            <Button size="sm">
              <PlusIcon /> New task
            </Button>
          </TaskDialog>
        </div>
      </header>

      {/* Summary strip */}
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
        <Stat label="Progress" value={`${pct}%`} hint={`${done} of ${oneOff.length} tasks done`}>
          <div
            className="mt-2.5 h-1 overflow-hidden rounded-full bg-foreground/[0.07]"
            role="progressbar"
            aria-label="Project progress"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
        </Stat>
        <Stat label="Recurring this period" value={`${recurringDone}/${recurringActive}`} hint="Checked off today / this week" />
        <Stat
          label="Blocked"
          value={String(blocked)}
          hint={blocked ? "Needs attention" : "Nothing blocked"}
          tone={blocked ? "danger" : undefined}
        />
        <Stat
          label="Overdue"
          value={String(overdue)}
          hint={overdue ? "Past their due date" : "All on schedule"}
          tone={overdue ? "danger" : undefined}
        />
      </dl>

      {/* Views */}
      {shown.length === 0 ? (
        <EmptyState
          icon={LayoutListIcon}
          title="No sections for you here"
          description="The project owner has switched off or limited every section of this project."
        />
      ) : (
        <UrlTabs values={shown} defaultValue={shown[0]} className="min-w-0 gap-4">
          <div className="border-b">
            <TabsList
              variant="line"
              className="h-9 max-w-full justify-start gap-4 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]"
            >
              {has("board") && (
                <TabsTrigger value="board" className={TAB_CLASS}>
                  Board
                </TabsTrigger>
              )}
              {has("backlog") && (
                <TabsTrigger value="backlog" className={TAB_CLASS}>
                  Backlog &amp; sprints
                </TabsTrigger>
              )}
              {has("releases") && (
                <TabsTrigger value="releases" className={TAB_CLASS}>
                  Releases
                </TabsTrigger>
              )}
              {has("epics") && (
                <TabsTrigger value="epics" className={TAB_CLASS}>
                  Epics <TabCount n={openEpics} />
                </TabsTrigger>
              )}
              {has("bugs") && (
                <TabsTrigger value="bugs" className={TAB_CLASS}>
                  Bugs <TabCount n={openBugs} />
                </TabsTrigger>
              )}
              {has("goals") && (
                <TabsTrigger value="goals" className={TAB_CLASS}>
                  Goals
                </TabsTrigger>
              )}
              {has("recurring") && (
                <TabsTrigger value="recurring" className={TAB_CLASS}>
                  Recurring <TabCount n={recurring.length} />
                </TabsTrigger>
              )}
              {has("all") && (
                <TabsTrigger value="all" className={TAB_CLASS}>
                  All tasks <TabCount n={tasks.length} />
                </TabsTrigger>
              )}
              {has("members") && (
                <TabsTrigger value="members" className={TAB_CLASS}>
                  Members <TabCount n={project.memberIds.length} />
                </TabsTrigger>
              )}
            </TabsList>
          </div>
          {has("board") && (
            <TabsContent value="board">
              <ProjectBoard tasks={tasks} projects={choices} members={members} projectId={project.id} today={today} />
            </TabsContent>
          )}
          {has("backlog") && (
            <TabsContent value="backlog">
              <BacklogTab projectId={project.id} canManage={project.canManage} />
            </TabsContent>
          )}
          {has("releases") && (
            <TabsContent value="releases">
              <ReleasesTab projectId={project.id} canManage={project.canManage} />
            </TabsContent>
          )}
          {has("epics") && (
            <TabsContent value="epics">
              <EpicsView data={epics} projectId={project.id} projects={choices} members={members} />
            </TabsContent>
          )}
          {has("bugs") && (
            <TabsContent value="bugs">
              <BugsView
                bugs={bugs}
                releases={releases}
                releaseOf={bugReleases(oneOff)}
                projectId={project.id}
                projects={choices}
                members={members}
                today={today}
              />
            </TabsContent>
          )}
          {has("goals") && (
            <TabsContent value="goals">
              <GoalsTab projectId={project.id} canManage={project.canManage} />
            </TabsContent>
          )}
          {has("recurring") && (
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
          )}
          {has("all") && (
            <TabsContent value="all">
              <TaskList tasks={tasks} projects={choices} members={members} selectable />
            </TabsContent>
          )}
          {has("members") && (
            <TabsContent value="members">
              <MembersTab projectId={project.id} members={members} />
            </TabsContent>
          )}
        </UrlTabs>
      )}
    </div>
  );
}

const TAB_CLASS =
  "flex-none rounded-none px-0.5 pb-2 data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] after:bg-primary";

function TabCount({ n }: { n: number }) {
  return (
    <span className="rounded-[4px] bg-muted px-1.5 py-px text-[11px] font-medium text-muted-foreground tabular-nums">{n}</span>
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
    <div className="flex flex-col bg-card px-4 py-3.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-1 text-2xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>
        {value}
      </dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
      {children}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2.5">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
        <Skeleton className="h-6 w-40" />
      </div>
      <Skeleton className="h-24 rounded-lg" />
      <Skeleton className="h-9 w-64" />
      <div className="grid gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-72 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
