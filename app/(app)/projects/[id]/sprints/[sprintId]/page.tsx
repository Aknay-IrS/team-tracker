import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon, FlagIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LOZENGE } from "@/components/tasks/badges";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { dayRange } from "@/components/planning/shared";
import { RetroBoard, SprintGoalEditor, SprintReportView, SprintReviewForm } from "@/components/planning/sprint-page";
import { requireUser } from "@/lib/auth";
import { visibleSections } from "@/lib/access";
import { canAccessProject, getProject, listTasks } from "@/lib/data";
import { loadBurndown, projectUnit } from "@/lib/planning";
import { canRunSprints, loadRetro, loadSprint, loadSprintReport } from "@/lib/scrum";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Sprint" };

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

  const [canRun, report, retro, tasks, unit] = await Promise.all([
    canRunSprints(user, id),
    started ? loadSprintReport(user, sprintId) : null,
    started ? loadRetro(user, sprintId) : [],
    started ? listTasks(user, { projectIds: [id], includePaused: true }) : [],
    projectUnit(id),
  ]);
  const burndown = started ? await loadBurndown(sprint, tasks.filter((t) => t.cadence === "once"), user, today, unit) : null;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild className="-ml-2 h-7 px-2 text-xs text-muted-foreground">
        <Link href={`/projects/${id}`}>
          <ArrowLeftIcon /> {project.name}
        </Link>
      </Button>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="font-display text-2xl">{sprint.name}</h1>
          <span className={cn(LOZENGE, STATUS[sprint.status].cls)}>{STATUS[sprint.status].label}</span>
          <span className="text-sm text-muted-foreground tabular-nums">{dayRange(sprint.startDate, sprint.endDate, today)}</span>
        </div>
        <div className="flex items-start gap-2 text-sm">
          <FlagIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <SprintGoalEditor cycleId={sprint.id} goal={sprint.goal} canEdit={canRun} />
        </div>
      </header>

      {!started ? (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          The sprint report, review and retrospective open once this sprint starts. Plan it from the project&apos;s Backlog &amp; sprints tab.
        </p>
      ) : (
        <>
          <section aria-labelledby="report-h" className="space-y-3">
            <h2 id="report-h" className="text-base font-semibold tracking-tight">
              Sprint report
            </h2>
            {report && <SprintReportView report={report} />}
            {burndown && (
              <div className="rounded-lg border bg-card p-4">
                <BurndownChart data={burndown} />
              </div>
            )}
          </section>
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
              <p className="text-xs text-muted-foreground">Everyone on the project can add cards and vote. Turn an action into a task for the next sprint.</p>
            </div>
            <RetroBoard cycleId={sprint.id} cards={retro} userId={user.id} canModerate={canRun} />
          </section>
        </>
      )}
    </div>
  );
}
