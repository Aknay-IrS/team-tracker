"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  ChevronRightIcon,
  InboxIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  Trash2Icon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { LOZENGE } from "@/components/tasks/badges";
import { completeCycle, deleteCycle, startCycle } from "@/app/actions/cycles";
import type { BacklogData, CycleStats, CycleView, PlanTask } from "@/lib/planning";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { FlagIcon, GaugeIcon, PresentationIcon, Settings2Icon } from "lucide-react";
import { RankedBacklog } from "./ranked-backlog";
import { ScrumSettingsDialog, type ScrumSettingsView } from "./scrum-settings-dialog";
import { SprintPlanningDialog } from "./sprint-planning-dialog";
import { BurndownChart } from "./burndown-chart";
import { CycleDialog } from "./cycle-dialog";
import { PlanTaskRow, QuickAdd, type MoveTarget } from "./plan-task-row";
import { ProgressBar, dayRange, diffDays, plural, pts } from "./shared";

export type BacklogScrum = {
  settings: ScrumSettingsView;
  members: { id: string; name: string }[];
  canEditSettings: boolean;
  canRank: boolean;
  productOwnerName: string | null;
  scrumMasterName: string | null;
};

export function BacklogView({
  projectId,
  canManage,
  data,
  scrum,
}: {
  projectId: string;
  /** Can plan, start and complete sprints (owner, admin, Product Owner, Scrum Master). */
  canManage: boolean;
  data: BacklogData;
  scrum: BacklogScrum;
}) {
  const { active, planned, completed, backlog, today } = data;
  const targets: MoveTarget[] = [
    ...(active ? [{ id: active.id, name: active.name, hint: "Active" }] : []),
    ...planned.map((c) => ({ id: c.id, name: c.name, hint: dayRange(c.startDate, c.endDate, today) })),
    { id: null, name: "Backlog" },
  ];
  const dialogProps = { projectId, defaultStart: data.defaultStart, nextName: data.nextName, taken: data.taken };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight">Sprints and backlog</h2>
          <p className="text-xs text-muted-foreground">
            Sprints run 1–4 weeks. Unfinished work rolls over when a sprint ends.
            {scrum.productOwnerName && <> Product Owner: <span className="font-medium text-foreground">{scrum.productOwnerName}</span>.</>}
            {scrum.scrumMasterName && <> Scrum Master: <span className="font-medium text-foreground">{scrum.scrumMasterName}</span>.</>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {scrum.canEditSettings && (
            <ScrumSettingsDialog projectId={projectId} settings={scrum.settings} members={scrum.members}>
              <Button size="sm" variant="ghost">
                <Settings2Icon /> Scrum settings
              </Button>
            </ScrumSettingsDialog>
          )}
          {canManage && (
            <CycleDialog {...dialogProps}>
              <Button size="sm" variant="outline">
                <PlusIcon /> New sprint
              </Button>
            </CycleDialog>
          )}
        </div>
      </div>

      {scrum.settings.productGoal && (
        <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/[0.04] px-4 py-3">
          <FlagIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wide text-primary uppercase">Product Goal</p>
            <p className="text-sm whitespace-pre-wrap">{scrum.settings.productGoal}</p>
          </div>
        </div>
      )}

      {active ? (
        <ActiveCycle cycle={active} data={data} canManage={canManage} projectId={projectId} targets={targets} next={planned[0]} />
      ) : (
        <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-3.5">
          <div>
            <p className="text-sm font-medium">No active sprint</p>
            <p className="text-xs text-muted-foreground">
              {planned.length
                ? `${planned[0].name} is planned for ${dayRange(planned[0].startDate, planned[0].endDate, today)}. It starts automatically on its start date.`
                : canManage
                  ? "Plan a sprint, move tasks into it from the backlog, then start it."
                  : "The project owner hasn't planned a sprint yet."}
            </p>
          </div>
        </div>
      )}

      {planned.map((c, i) => (
        <PlannedCycle
          key={c.id}
          cycle={c}
          today={today}
          canManage={canManage}
          canStart={!active}
          projectId={projectId}
          targets={targets}
          defaultOpen={i === 0}
          dialogProps={dialogProps}
        />
      ))}

      <section aria-labelledby="backlog-h" className="overflow-hidden rounded-lg border bg-card">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-4 py-2.5">
          <InboxIcon className="size-4 text-muted-foreground" aria-hidden />
          <h3 id="backlog-h" className="text-sm font-semibold">
            Backlog
          </h3>
          <StatsLine stats={data.backlogStats} compact />
          <span className="ml-auto text-[11px] text-muted-foreground">
            {scrum.canRank ? "Highest priority first. Drag to reorder." : "Highest priority first."}
          </span>
        </header>
        <RankedBacklog
          key={backlog.map((t) => t.id).join(",")}
          projectId={projectId}
          tasks={backlog}
          targets={targets}
          canRank={scrum.canRank}
          empty="Nothing waiting. New one-off tasks land here."
        />
        <div className="border-t">
          <QuickAdd projectId={projectId} cycleId={null} label="the backlog" />
        </div>
      </section>

      {completed.length > 0 && (
        <details className="group rounded-lg border bg-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <ChevronRightIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
            Completed sprints
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{completed.length}</span>
          </summary>
          <ul className="divide-y border-t">
            {completed.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <CheckCircle2Icon className="size-4 text-success" aria-hidden />
                <Link href={`/projects/${projectId}/sprints/${c.id}`} className="font-medium hover:text-primary hover:underline">
                  {c.name}
                </Link>
                <span className="text-xs text-muted-foreground tabular-nums">{dayRange(c.startDate, c.endDate, today)}</span>
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {pts(c.stats.donePoints)} · {plural(c.stats.doneCount, "task")} done
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function StatsLine({ stats, compact }: { stats: CycleStats; compact?: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
      {compact ? (
        <span>
          {plural(stats.taskCount, "task")} · {pts(stats.points)}
        </span>
      ) : (
        <>
          <span>
            <span className="font-semibold text-foreground">{stats.donePoints}</span> of {pts(stats.points)} done
          </span>
          <span aria-hidden>·</span>
          <span>
            {stats.doneCount} of {plural(stats.taskCount, "task")}
          </span>
        </>
      )}
      {stats.unsized > 0 && (
        <span
          className={cn(LOZENGE, "bg-warning/15 text-amber-700 dark:text-warning")}
          title="Unsized tasks count as 0 points. Size them from the row menu."
        >
          {stats.unsized} unsized
        </span>
      )}
    </span>
  );
}

function TaskList({ tasks, targets, empty }: { tasks: PlanTask[]; targets: MoveTarget[]; empty: string }) {
  if (!tasks.length) return <p className="px-4 py-5 text-center text-xs text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y">
      {tasks.map((t) => (
        <PlanTaskRow key={t.id} task={t} targets={targets} />
      ))}
    </ul>
  );
}

function daysLeftLabel(start: string, end: string, today: string) {
  if (today < start) return { text: `Starts in ${plural(diffDays(today, start), "day")}`, tone: "text-muted-foreground" };
  const d = diffDays(today, end);
  if (d < 0) return { text: `Ended ${plural(-d, "day")} ago`, tone: "text-destructive" };
  if (d === 0) return { text: "Last day", tone: "text-amber-700 dark:text-warning" };
  return { text: `${plural(d + 1, "day")} left`, tone: d < 3 ? "text-amber-700 dark:text-warning" : "text-muted-foreground" };
}

function ActiveCycle({
  cycle,
  data,
  canManage,
  projectId,
  targets,
  next,
}: {
  cycle: CycleView;
  data: BacklogData;
  canManage: boolean;
  projectId: string;
  targets: MoveTarget[];
  next?: CycleView;
}) {
  const left = daysLeftLabel(cycle.startDate, cycle.endDate, data.today);
  const s = cycle.stats;
  return (
    <section aria-labelledby={`cy-${cycle.id}`} className="overflow-hidden rounded-lg border bg-card shadow-xs">
      <header className="space-y-3 border-b px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 id={`cy-${cycle.id}`} className="text-[15px] font-semibold">
            {cycle.name}
          </h3>
          <span className={cn(LOZENGE, "bg-primary/10 text-primary")}>Active</span>
          <span className="text-xs text-muted-foreground tabular-nums">{dayRange(cycle.startDate, cycle.endDate, data.today)}</span>
          <span className={cn("text-xs font-medium", left.tone)}>{left.text}</span>
          <span className="ml-auto flex flex-wrap gap-1.5">
            <SprintLinks cycle={cycle} projectId={projectId} canManage={canManage} />
            {canManage && <CompleteButton cycle={cycle} next={next} />}
          </span>
        </div>
        {cycle.goal && <SprintGoalLine goal={cycle.goal} />}
        <div className="space-y-2">
          <StatsLine stats={s} />
          <ProgressBar value={s.donePoints} max={s.points} label={`${cycle.name} points done`} />
        </div>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <div className="min-w-0">
          <TaskList tasks={cycle.tasks} targets={targets} empty="No tasks in this sprint yet. Move some in from the backlog." />
          <div className="border-t">
            <QuickAdd projectId={projectId} cycleId={cycle.id} label={cycle.name} />
          </div>
        </div>
        {data.burndown && (
          <div className="min-w-0 border-t bg-muted/20 p-4 lg:border-t-0 lg:border-l">
            <BurndownChart data={data.burndown} />
          </div>
        )}
      </div>
    </section>
  );
}

function CompleteButton({ cycle, next }: { cycle: CycleView; next?: CycleView }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const unfinished = cycle.tasks.filter((t) => t.status !== "done");
  const done = cycle.tasks.length - unfinished.length;
  const dest = next ? next.name : "the backlog";

  function run() {
    start(async () => {
      const res = await completeCycle(cycle.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      toast.success(`${cycle.name} completed`, {
        description: res.moved
          ? `${plural(res.moved, "unfinished task")} moved to ${res.toName ?? "the backlog"}.`
          : "Everything was finished.",
      });
    });
  }

  return (
    <>
      <Button size="sm" variant="outline" className="h-7" onClick={() => setOpen(true)}>
        <CheckCircle2Icon /> Complete sprint
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Complete {cycle.name}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <ul className="space-y-1">
                  <li>
                    <span className="font-medium text-foreground">{plural(done, "task")}</span> done (
                    {cycle.stats.donePoints} of {pts(cycle.stats.points)}).
                  </li>
                  <li>
                    {unfinished.length ? (
                      <>
                        <span className="font-medium text-foreground">{plural(unfinished.length, "unfinished task")}</span> will
                        move to <span className="font-medium text-foreground">{dest}</span>.
                      </>
                    ) : (
                      "Nothing left over."
                    )}
                  </li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                run();
              }}
              disabled={pending}
            >
              {pending && <Loader2Icon className="animate-spin" />}
              Complete sprint
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function StartButton({ cycle, disabled }: { cycle: CycleView; disabled?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      className="h-7"
      disabled={pending || disabled}
      title={disabled ? "Complete the active sprint first" : undefined}
      onClick={() =>
        start(async () => {
          const res = await startCycle(cycle.id);
          if (!res.ok) toast.error(res.error);
          else toast.success(`${cycle.name} started`);
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <PlayIcon />}
      Start {cycle.name}
    </Button>
  );
}

function PlannedCycle({
  cycle,
  today,
  canManage,
  canStart,
  projectId,
  targets,
  defaultOpen,
  dialogProps,
}: {
  cycle: CycleView;
  today: string;
  canManage: boolean;
  canStart: boolean;
  projectId: string;
  targets: MoveTarget[];
  defaultOpen: boolean;
  dialogProps: Omit<React.ComponentProps<typeof CycleDialog>, "children" | "cycle" | "open" | "onOpenChange">;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const bodyId = `cy-body-${cycle.id}`;

  function remove() {
    start(async () => {
      const res = await deleteCycle(cycle.id);
      if (!res.ok) toast.error(res.error);
      else toast.success(`${cycle.name} deleted`);
      setConfirmDelete(false);
    });
  }

  return (
    <section aria-labelledby={`cy-${cycle.id}`} className="overflow-hidden rounded-lg border bg-card">
      <header className={cn("flex items-center gap-2 py-1.5 pr-2 pl-2", open && "border-b")}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronRightIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} aria-hidden />
          <h3 id={`cy-${cycle.id}`} className="text-sm font-semibold">
            {cycle.name}
          </h3>
          <span className={cn(LOZENGE, "bg-muted text-muted-foreground ring-1 ring-inset ring-border")}>Planned</span>
          <span className="text-xs text-muted-foreground tabular-nums">{dayRange(cycle.startDate, cycle.endDate, today)}</span>
          <StatsLine stats={cycle.stats} compact />
        </button>
        <span className="hidden sm:flex">
          <SprintLinks cycle={cycle} projectId={projectId} canManage={canManage} />
        </span>
        {canManage && (
          <>
            <span className="hidden sm:block">
              <StartButton cycle={cycle} disabled={!canStart} />
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" aria-label={`${cycle.name} options`} disabled={pending}>
                  <MoreHorizontalIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  disabled={!canStart}
                  className="sm:hidden"
                  onSelect={() =>
                    start(async () => {
                      const res = await startCycle(cycle.id);
                      if (!res.ok) toast.error(res.error);
                      else toast.success(`${cycle.name} started`);
                    })
                  }
                >
                  <PlayIcon /> Start sprint
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <PencilIcon /> Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmDelete(true)}>
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {editing && <CycleDialog {...dialogProps} cycle={cycle} open onOpenChange={setEditing} />}
            <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Delete {cycle.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {cycle.tasks.length
                      ? `Its ${plural(cycle.tasks.length, "task")} go back to the backlog. The tasks themselves are kept.`
                      : "It has no tasks."}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={remove} className="bg-destructive text-white hover:bg-destructive/90">
                    Delete sprint
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
      </header>
      {cycle.goal && (
        <div className={cn("px-4 pb-2", open && "border-b pt-2")}>
          <SprintGoalLine goal={cycle.goal} />
        </div>
      )}
      <div id={bodyId} hidden={!open}>
        <div className="flex gap-1.5 border-b px-3 py-1.5 sm:hidden">
          <SprintLinks cycle={cycle} projectId={projectId} canManage={canManage} />
        </div>
        <TaskList tasks={cycle.tasks} targets={targets} empty="No tasks yet. Move tasks here from the backlog or add one below." />
        <div className="border-t">
          <QuickAdd projectId={projectId} cycleId={cycle.id} label={cycle.name} />
        </div>
      </div>
    </section>
  );
}

function SprintGoalLine({ goal }: { goal: string }) {
  return (
    <p className="flex items-start gap-1.5 text-sm">
      <FlagIcon className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
      <span>
        <span className="font-medium">Sprint goal:</span> <span className="text-muted-foreground">{goal}</span>
      </span>
    </p>
  );
}

/** "Plan" (capacity and velocity) and the sprint page (report, review, retrospective). */
function SprintLinks({ cycle, projectId, canManage }: { cycle: CycleView; projectId: string; canManage: boolean }) {
  const [planning, setPlanning] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setPlanning(true)}>
        <GaugeIcon /> Plan
      </Button>
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" asChild>
        <Link href={`/projects/${projectId}/sprints/${cycle.id}`}>
          <PresentationIcon /> {cycle.status === "planned" ? "Sprint page" : "Review & retro"}
        </Link>
      </Button>
      {planning && <SprintPlanningDialog cycleId={cycle.id} name={cycle.name} canEdit={canManage} open onOpenChange={setPlanning} />}
    </>
  );
}
