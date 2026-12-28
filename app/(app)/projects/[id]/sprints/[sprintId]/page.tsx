import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ChevronRightIcon, FlagIcon } from "lucide-react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrlTabs } from "@/components/app/url-tabs";
import { Taskboard } from "@/components/planning/taskboard";
import { Skeleton } from "@/components/ui/skeleton";
import { LOZENGE } from "@/components/tasks/badges";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { dayRange } from "@/components/planning/shared";
import { RetroBoard, SprintGoalEditor, SprintReportView, SprintReviewForm } from "@/components/planning/sprint-page";
import { requireUser } from "@/lib/auth";
import { visibleSections } from "@/lib/access";
import { canAccessProject, getProject, listTasks } from "@/lib/data";
import { loadBurndown, planCtx, projectUnit, safeDecrypt } from "@/lib/planning";
import { canRunSprints, loadRetro, loadSprint, loadSprintPlan, loadSprintReport } from "@/lib/scrum";
import { loadImpediments } from "@/lib/reports";
import { ImpedimentsList } from "@/components/planning/impediments";
import { TeamLoad } from "@/components/planning/team-load";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Sprint" };

const TAB =
  "flex-none rounded-none px-0.5 pb-2 data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] after:bg-primary";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function SprintPage(props: PageProps<"/projects/[id]/sprints/[sprintId]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-lg" />}>
      <SprintDetail params={props.params} />
    </Suspense>
  );
}

const STATUS = {
  planned: { label: "Planned", cls: "bg-muted text-muted-foreground" },
  active: { label: "Active", cls: "bg-primary/10 text-primary" },
  completed: { label: "Completed", cls: "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success" },
} as const;

async function SprintDetail({ params }: { params: PageProps<"/projects/[id]/sprints/[sprintId]">["params"] }) {
  const { id, sprintId } = await params;
  if (!UUID.test(id) || !UUID.test(sprintId)) notFound();
  const user = await requireUser();
  if (!(await canAccessProject(user, id))) notFound();
  const sprint = await loadSprint(sprintId);
  if (!sprint || sprint.projectId !== id) notFound();
  const project = await getProject(user, id);
  if (!project) notFound();
  if (!(await visibleSections(user, [project])).get(id)?.has("backlog")) notFound();
  const { today } = currentPeriods(user.timezone);
  const started = sprint.status !== "planned";

  const [canRun, report, retro, tasks, unit, releaseRow, plan] = await Promise.all([
    canRunSprints(user, id),
    started ? loadSprintReport(user, sprintId) : null,
    started ? loadRetro(user, sprintId) : [],
    listTasks(user, { projectIds: [id], includePaused: true }),
    projectUnit(id),
    sprint.releaseId
      ? db.select({ id: schema.releases.id, name: schema.releases.name }).from(schema.releases).where(eq(schema.releases.id, sprint.releaseId))
      : Promise.resolve([]),
    loadSprintPlan(user, sprintId),
  ]);
  const release = releaseRow[0] ? { id: releaseRow[0].id, name: safeDecrypt(releaseRow[0].name, planCtx.releaseName(releaseRow[0].id)) } : null;
  const sprintTasks = tasks.filter((t) => t.cadence === "once" && t.cycleId === sprint.id);
  const oneOff = tasks.filter((t) => t.cadence === "once");
  // The sprint's items and everything under them.
  const scopeIds = new Set(sprintTasks.map((t) => t.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of oneOff) {
      if (t.parentId && scopeIds.has(t.parentId) && !scopeIds.has(t.id)) {
        scopeIds.add(t.id);
        grew = true;
      }
    }
  }
  const [burndown, impediments] = await Promise.all([
    started ? loadBurndown(sprint, oneOff, user, today, unit) : null,
    sprint.status === "completed" ? [] : loadImpediments(oneOff.filter((t) => scopeIds.has(t.id)), tasks, today, user.timezone),
  ]);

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
        {release && (
          <>
            <ChevronRightIcon className="size-3" aria-hidden />
            <Link href={`/projects/${id}/releases/${release.id}`} className="hover:text-foreground hover:underline">
              {release.name}
            </Link>
          </>
        )}
        <ChevronRightIcon className="size-3" aria-hidden />
        <span className="text-foreground">{sprint.name}</span>
      </nav>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-display text-2xl">{sprint.name}</h1>
          {sprint.cancelled ? (
            <span className={cn(LOZENGE, "bg-muted text-muted-foreground")}>Cancelled</span>
          ) : (
            <span className={cn(LOZENGE, STATUS[sprint.status].cls)}>{STATUS[sprint.status].label}</span>
          )}
          <span className="text-sm text-muted-foreground tabular-nums">{dayRange(sprint.startDate, sprint.endDate, today)}</span>
        </div>
        <div className="flex items-start gap-2 text-sm">
          <FlagIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <SprintGoalEditor cycleId={sprint.id} goal={sprint.goal} canEdit={canRun && sprint.status === "planned"} />
        </div>
      </header>

      <UrlTabs values={["overview", "taskboard", "review"]} defaultValue="overview" className="min-w-0 gap-4">
        <div className="border-b">
          <TabsList variant="line" className="h-9 max-w-full justify-start gap-4 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]">
            <TabsTrigger value="overview" className={TAB}>
              Overview
            </TabsTrigger>
            <TabsTrigger value="taskboard" className={TAB}>
              Taskboard
            </TabsTrigger>
            <TabsTrigger value="review" className={TAB}>
              Review &amp; retro
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="overview" className="space-y-3">
          {!started ? (
            <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
              The sprint report opens once this sprint starts. Plan it from {release ? `${release.name}'s Planning` : "the Backlog"}.
            </p>
          ) : (
            <>
              {report && <SprintReportView report={report} />}
              {burndown && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-lg border bg-card p-4">
                    <BurndownChart data={burndown} />
                  </div>
                  <div className="rounded-lg border bg-card p-4">
                    <BurndownChart data={burndown} mode="up" title="Sprint burnup" />
                  </div>
                </div>
              )}
            </>
          )}
          {sprint.status !== "completed" && <ImpedimentsList items={impediments} />}
          {plan && <TeamLoad load={plan.load} capacity={plan.rows} />}
        </TabsContent>
        <TabsContent value="taskboard">
          <Taskboard scope={sprintTasks} tasks={tasks.filter((t) => t.cadence === "once")} projectId={id} cycleId={sprint.id} />
        </TabsContent>
        <TabsContent value="review" className="space-y-6">
          {!started ? (
            <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
              The review and retrospective open once this sprint starts.
            </p>
          ) : (
            <>
              <section aria-labelledby="review-h" className="space-y-3">
                <h2 id="review-h" className="text-base font-semibold tracking-tight">
                  Sprint review
                </h2>
                <SprintReviewForm
                  cycleId={sprint.id}
                  goal={sprint.goal}
                  goalMet={sprint.goalMet}
                  notes={sprint.reviewNotes}
                  canEdit={canRun}
                  demo={report?.completed ?? []}
                />
              </section>
              <section aria-labelledby="retro-h" className="space-y-3">
                <div>
                  <h2 id="retro-h" className="text-base font-semibold tracking-tight">
                    Retrospective
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Everyone on the project can add cards and vote. Turn an action into a task for the next sprint.
                  </p>
                </div>
                <RetroBoard cycleId={sprint.id} cards={retro} userId={user.id} canModerate={canRun} />
              </section>
            </>
          )}
        </TabsContent>
      </UrlTabs>
    </div>
  );
}
