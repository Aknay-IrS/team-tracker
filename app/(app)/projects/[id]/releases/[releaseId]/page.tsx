import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRightIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/app/url-tabs";
import { LOZENGE } from "@/components/tasks/badges";
import { BacklogTab } from "@/components/planning/backlog-tab";
import { ReleaseCard } from "@/components/planning/releases-view";
import { dayRange } from "@/components/planning/shared";
import { Taskboard } from "@/components/planning/taskboard";
import { ForecastPanel } from "@/components/planning/deadline-forecast";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { requireUser } from "@/lib/auth";
import { visibleSections } from "@/lib/access";
import { getProject, listTasks } from "@/lib/data";
import { loadReleases } from "@/lib/releases";
import { releaseOfTask } from "@/lib/planning";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Release" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAB =
  "flex-none rounded-none px-0.5 pb-2 data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] after:bg-primary";

const STATUS = {
  planned: { label: "Planned", cls: "bg-muted text-muted-foreground" },
  in_progress: { label: "In progress", cls: "bg-primary/10 text-primary" },
  released: { label: "Released", cls: "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success" },
} as const;

/** A release (Tuleap milestone): Overview, Planning (release backlog and its sprints), Taskboard. */
export default function ReleasePage(props: PageProps<"/projects/[id]/releases/[releaseId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-lg" />}>
      <ReleaseDetail params={props.params} />
    </Suspense>
  );
}

async function ReleaseDetail({ params }: { params: PageProps<"/projects/[id]/releases/[releaseId]">["params"] }) {
  const { id, releaseId } = await params;
  if (!UUID.test(id) || !UUID.test(releaseId)) notFound();
  const user = await requireUser();
  const project = await getProject(user, id);
  if (!project) notFound();
  const sections = (await visibleSections(user, [project])).get(id);
  if (!sections?.has("backlog") && !sections?.has("releases")) notFound();
  const [data, tasks] = await Promise.all([
    loadReleases(user, id),
    listTasks(user, { projectIds: [id], includePaused: true }),
  ]);
  const release = data.releases.find((r) => r.id === releaseId);
  if (!release) notFound();
  const { today } = currentPeriods(user.timezone);
  const oneOff = tasks.filter((t) => t.cadence === "once");
  const byId = new Map(oneOff.map((t) => [t.id, t]));
  const inRelease = oneOff.filter((t) => releaseOfTask(t, byId) === releaseId);
  const tabs = [...(sections?.has("backlog") ? ["planning"] : []), "overview", "taskboard"];

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <Link href={`/projects/${id}?tab=backlog`} className="hover:text-foreground hover:underline">
          {project.name}
        </Link>
        <ChevronRightIcon className="size-3" aria-hidden />
        <Link href={`/projects/${id}?tab=backlog`} className="hover:text-foreground hover:underline">
          Backlog
        </Link>
        <ChevronRightIcon className="size-3" aria-hidden />
        <span className="text-foreground">{release.name}</span>
      </nav>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-display text-2xl">{release.name}</h1>
        <span className={cn(LOZENGE, STATUS[release.status].cls)}>{STATUS[release.status].label}</span>
        {(release.startDate || release.releaseDate) && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {dayRange(release.startDate ?? release.releaseDate!, release.releaseDate ?? release.startDate!, today)}
          </span>
        )}
      </header>

      <UrlTabs values={tabs} defaultValue={tabs[0]} className="min-w-0 gap-4">
        <div className="border-b">
          <TabsList variant="line" className="h-9 max-w-full justify-start gap-4 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]">
            {tabs.includes("planning") && (
              <TabsTrigger value="planning" className={TAB}>
                Planning
              </TabsTrigger>
            )}
            <TabsTrigger value="overview" className={TAB}>
              Overview
            </TabsTrigger>
            <TabsTrigger value="taskboard" className={TAB}>
              Taskboard
            </TabsTrigger>
          </TabsList>
        </div>
        {tabs.includes("planning") && (
          <TabsContent value="planning">
            <BacklogTab projectId={id} canManage={project.canManage} releaseId={releaseId} />
          </TabsContent>
        )}
        <TabsContent value="overview" className="space-y-4">
          {release.forecast && <ForecastPanel f={release.forecast} today={today} title="Will it ship on time?" />}
          {release.burnup && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border bg-card p-4">
                <BurndownChart data={release.burnup} mode="up" title="Release burnup" noun="release" />
              </div>
              <div className="rounded-lg border bg-card p-4">
                <BurndownChart data={release.burnup} mode="down" title="Release burndown" noun="release" />
              </div>
            </div>
          )}
          <ReleaseCard release={release} data={data} canManage={project.canManage} projectId={id} />
        </TabsContent>
        <TabsContent value="taskboard">
          <Taskboard scope={inRelease} tasks={oneOff} projectId={id} />
        </TabsContent>
      </UrlTabs>
    </div>
  );
}
