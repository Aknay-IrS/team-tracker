import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon, CalendarRangeIcon, LayoutListIcon, Settings2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/app/url-tabs";
import { visibleSections } from "@/lib/access";
import type { SectionKey } from "@/lib/nav-items";
import { EmptyState } from "@/components/page-header";
import { prettyDay } from "@/components/projects/dates";
import { MemberStack, ProjectMark, ProjectStatusBadge, TONE_CLASS, deadlineLabel } from "@/components/projects/project-bits";
import { ProjectDashboard } from "@/components/projects/project-dashboard";
import { ProjectCreateButton } from "@/components/projects/create-button";
import { nextReleaseName } from "@/lib/release-name";
import { BacklogTab } from "@/components/planning/backlog-tab";
import { ReleasesTab } from "@/components/planning/releases-tab";
import { EpicsView } from "@/components/planning/epics-view";
import { BugsView } from "@/components/planning/bugs-view";
import { bugReleases, buildStories, releaseNames } from "@/lib/work-items";
import { requireUser } from "@/lib/auth";
import { getProject, listMembers, listProjects, listTasks } from "@/lib/data";
import { loadBacklog } from "@/lib/planning";
import { loadReleases } from "@/lib/releases";
import { loadChartContext, loadCharts, loadDashboardWidgets } from "@/lib/charts";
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
  const tabOrder: SectionKey[] = ["dashboard", "backlog", "stories", "bugs", "releases"];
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
  const isAdmin = user.role === "admin";
  const wantCharts = has("dashboard") || has("bugs") || has("stories");
  const [plan, releaseData, charts, ctx, widgets] = await Promise.all([
    has("dashboard") ? loadBacklog(user, id, { kind: "top" }) : null,
    has("dashboard") ? loadReleases(user, id) : null,
    wantCharts ? loadCharts(user, id) : [],
    wantCharts ? loadChartContext(id, tasks) : null,
    has("dashboard") ? loadDashboardWidgets(user, id) : [],
  ]);
  const chartProps = ctx
    ? {
        ctx,
        charts,
        isAdmin,
        onDashboard: widgets.flatMap((w) => (w.kind === "chart" ? [w.chart.id] : [])),
        tz: user.timezone,
      }
    : undefined;

  const oneOff = tasks.filter((t) => t.cadence === "once");
  const deadline = deadlineLabel(project.targetDate, today, project.status);
  const stories = buildStories(tasks, releases);
  const bugs = oneOff.filter((t) => t.type === "bug");
  const openStories = stories.epics.filter((e) => e.status !== "done").length;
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
          {isAdmin && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/projects/${project.id}/admin`}>
                <Settings2Icon /> Administration
              </Link>
            </Button>
          )}
          {shown.length > 0 && (
            <ProjectCreateButton
              projectId={project.id}
              projects={choices}
              members={members}
              defaultTab={shown[0]}
              tabs={shown}
              canManageReleases={project.canManage}
              suggestedRelease={nextReleaseName(releases.map((r) => r.name))}
            />
          )}
        </div>
      </header>

      {/* Views */}
      {shown.length === 0 ? (
        <EmptyState
          icon={LayoutListIcon}
          title="No sections for you here"
          description="An admin has switched off or limited every section of this project."
        />
      ) : (
        <UrlTabs values={shown} defaultValue={shown[0]} className="min-w-0 gap-4">
          <div className="border-b">
            <TabsList
              variant="line"
              className="h-9 max-w-full justify-start gap-4 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]"
            >
              {has("dashboard") && (
                <TabsTrigger value="dashboard" className={TAB_CLASS}>
                  Dashboard
                </TabsTrigger>
              )}
              {has("backlog") && (
                <TabsTrigger value="backlog" className={TAB_CLASS}>
                  Backlog
                </TabsTrigger>
              )}
              {has("stories") && (
                <TabsTrigger value="stories" className={TAB_CLASS}>
                  User Stories <TabCount n={openStories} />
                </TabsTrigger>
              )}
              {has("bugs") && (
                <TabsTrigger value="bugs" className={TAB_CLASS}>
                  Bugs <TabCount n={openBugs} />
                </TabsTrigger>
              )}
              {has("releases") && (
                <TabsTrigger value="releases" className={TAB_CLASS}>
                  Releases
                </TabsTrigger>
              )}
            </TabsList>
          </div>
          {has("dashboard") && (
            <TabsContent value="dashboard">
              {plan && releaseData && ctx && (
                <ProjectDashboard
                  projectId={project.id}
                  tasks={tasks}
                  plan={plan}
                  releases={releaseData}
                  widgets={widgets}
                  charts={charts}
                  ctx={ctx}
                  isAdmin={isAdmin}
                  tz={user.timezone}
                  today={today}
                />
              )}
            </TabsContent>
          )}
          {has("backlog") && (
            <TabsContent value="backlog">
              <BacklogTab projectId={project.id} canManage={project.canManage} />
            </TabsContent>
          )}
          {has("stories") && (
            <TabsContent value="stories">
              <EpicsView
                kind="story"
                data={stories}
                projectId={project.id}
                projects={choices}
                members={members}
                charts={chartProps}
                chartItems={oneOff.filter((t) => t.type === "story")}
                today={today}
              />
            </TabsContent>
          )}
          {has("releases") && (
            <TabsContent value="releases">
              <ReleasesTab projectId={project.id} canManage={project.canManage} />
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
                charts={chartProps}
              />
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
