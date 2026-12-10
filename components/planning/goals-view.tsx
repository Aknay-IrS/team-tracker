"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  TargetIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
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
import { EmptyState } from "@/components/page-header";
import { LOZENGE, StatusBadge } from "@/components/tasks/badges";
import {
  ColorDot,
  TONE_CLASS,
  deadlineLabel,
} from "@/components/projects/project-bits";
import { shortDay } from "@/components/projects/dates";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import {
  deleteGoal,
  linkTasksToGoal,
  setGoalStatus,
  unlinkTaskFromGoal,
} from "@/app/actions/goals";
import { COLOR_CLASSES } from "@/lib/constants";
import type { GoalView, GoalsData, PlanTask } from "@/lib/planning";
import { cn } from "@/lib/utils";
import { GoalDialog } from "./goal-dialog";
import { ProgressBar, SizeBadge, plural, pts } from "./shared";

export function GoalsView({
  projectId,
  canManage,
  data,
}: {
  projectId: string;
  canManage: boolean;
  data: GoalsData;
}) {
  const active = data.goals.filter((g) => g.status === "active");
  const done = data.goals.filter((g) => g.status === "done");
  const goalNames = new Map(data.goals.map((g) => [g.id, g.name]));

  if (!data.goals.length) {
    return (
      <EmptyState
        icon={TargetIcon}
        title="No goals yet"
        description="Goals are outcomes the team is working towards. Link tasks to a goal to see its progress."
        action={
          canManage ? (
            <GoalDialog projectId={projectId}>
              <Button variant="outline">
                <PlusIcon /> New goal
              </Button>
            </GoalDialog>
          ) : undefined
        }
      />
    );
  }

  const card = (g: GoalView) => (
    <GoalCard
      key={g.id}
      goal={g}
      today={data.today}
      canManage={canManage}
      projectId={projectId}
      candidates={data.candidates}
      goalNames={goalNames}
    />
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight">Goals</h2>
          <p className="text-xs text-muted-foreground">
            Progress counts the linked tasks that are done, and their points.
          </p>
        </div>
        {canManage && (
          <GoalDialog projectId={projectId}>
            <Button size="sm" variant="outline">
              <PlusIcon /> New goal
            </Button>
          </GoalDialog>
        )}
      </div>
      {active.length > 0 ? (
        <div className="grid items-start gap-3 md:grid-cols-2">
          {active.map(card)}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          All goals are complete.
        </p>
      )}
      {done.length > 0 && (
        <section aria-labelledby="goals-done" className="space-y-3">
          <h3
            id="goals-done"
            className="text-xs font-semibold tracking-wide text-muted-foreground uppercase"
          >
            Completed <span className="tabular-nums">· {done.length}</span>
          </h3>
          <div className="grid items-start gap-3 md:grid-cols-2">
            {done.map(card)}
          </div>
        </section>
      )}
    </div>
  );
}

function GoalCard({
  goal,
  today,
  canManage,
  projectId,
  candidates,
  goalNames,
}: {
  goal: GoalView;
  today: string;
  canManage: boolean;
  projectId: string;
  candidates: PlanTask[];
  goalNames: Map<string, string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const { open } = useOpenTask();
  const isDone = goal.status === "done";
  const total = goal.tasks.length;
  const pct = total ? Math.round((goal.doneCount / total) * 100) : 0;
  const deadline = deadlineLabel(
    goal.targetDate,
    today,
    isDone ? "completed" : "active",
  );
  const listId = `goal-tasks-${goal.id}`;

  function act(
    fn: () => Promise<{ ok: boolean; error?: string }>,
    success: string,
  ) {
    start(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else toast.success(success);
    });
  }

  return (
    <article
      aria-labelledby={`goal-${goal.id}`}
      className={cn(
        "overflow-hidden rounded-lg border bg-card shadow-xs",
        pending && "opacity-70",
        isDone && "bg-muted/30",
      )}
    >
      <div className="space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          <ColorDot color={goal.color} className="mt-1.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h3
                id={`goal-${goal.id}`}
                className="text-[15px] leading-snug font-semibold break-words"
              >
                {goal.name}
              </h3>
              {isDone && (
                <span
                  className={cn(
                    LOZENGE,
                    "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success",
                  )}
                >
                  <CheckCircle2Icon className="size-3" aria-hidden /> Achieved
                </span>
              )}
            </div>
            {goal.targetDate && deadline && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Target {shortDay(goal.targetDate, today)}
                {!isDone && (
                  <>
                    {" · "}
                    <span
                      className={cn("font-medium", TONE_CLASS[deadline.tone])}
                    >
                      {deadline.text}
                    </span>
                  </>
                )}
              </p>
            )}
          </div>
          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-mt-1 -mr-1.5 size-7 text-muted-foreground"
                  aria-label={`${goal.name} options`}
                >
                  <MoreHorizontalIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}>
                  <PencilIcon /> Edit
                </DropdownMenuItem>
                {isDone ? (
                  <DropdownMenuItem
                    onSelect={() =>
                      act(
                        () => setGoalStatus(goal.id, "active"),
                        "Goal reopened",
                      )
                    }
                  >
                    <RotateCcwIcon /> Reopen
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onSelect={() =>
                      act(
                        () => setGoalStatus(goal.id, "done"),
                        "Goal marked as achieved",
                      )
                    }
                  >
                    <CheckCircle2Icon /> Mark achieved
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => setConfirmDelete(true)}
                >
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {goal.description && (
          <p className="line-clamp-3 text-sm whitespace-pre-wrap text-muted-foreground">
            {goal.description}
          </p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
            {!total ? (
              <span>No tasks linked yet</span>
            ) : (
              <span>
                <span className="font-semibold text-foreground">
                  {goal.doneCount}
                </span>{" "}
                of {plural(total, "task")} done
                {goal.points > 0 && (
                  <>
                    {" "}
                    · {goal.donePoints} of {pts(goal.points)}
                  </>
                )}
              </span>
            )}
            <span className="font-medium text-foreground">{pct}%</span>
          </div>
          <ProgressBar
            value={goal.doneCount}
            max={total}
            label={`${goal.name} progress`}
            barClassName={COLOR_CLASSES[goal.color]?.bar ?? "bg-primary"}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-xs text-muted-foreground"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((e) => !e)}
            disabled={!total}
          >
            <ChevronDownIcon
              className={cn("transition-transform", !expanded && "-rotate-90")}
            />
            {total
              ? `${expanded ? "Hide" : "Show"} ${plural(total, "task")}`
              : "No linked tasks"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="ml-auto h-7 text-xs"
            onClick={() => setPicking(true)}
          >
            <PlusIcon /> Add tasks
          </Button>
        </div>
      </div>

      {expanded && total > 0 && (
        <ul id={listId} className="divide-y border-t">
          {goal.tasks.map((t) => (
            <li
              key={t.id}
              className="flex min-h-10 items-center gap-2.5 px-4 py-1.5"
            >
              <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">
                {t.key}
              </span>
              <button
                type="button"
                onClick={() => open(t.key)}
                title={t.title}
                className={cn(
                  "min-w-0 flex-1 truncate rounded-sm text-left text-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  t.status === "done" &&
                    "text-muted-foreground line-through decoration-muted-foreground/50",
                )}
              >
                {t.title}
              </button>
              <StatusBadge
                status={t.status}
                className="hidden sm:inline-flex"
              />
              <SizeBadge size={t.size} />
              <Button
                variant="ghost"
                size="icon-sm"
                className="-mr-2 size-7 text-muted-foreground hover:text-destructive"
                aria-label={`Unlink ${t.key} from ${goal.name}`}
                onClick={() =>
                  act(() => unlinkTaskFromGoal(t.id), `${t.key} unlinked`)
                }
              >
                <XIcon className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <GoalDialog
          projectId={projectId}
          goal={goal}
          open
          onOpenChange={setEditing}
        />
      )}
      {picking && (
        <TaskPicker
          goal={goal}
          candidates={candidates}
          goalNames={goalNames}
          onClose={() => setPicking(false)}
        />
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{goal.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {total
                ? `Its ${plural(total, "linked task")} stay in the project, just unlinked.`
                : "It has no linked tasks."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => act(() => deleteGoal(goal.id), "Goal deleted")}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              Delete goal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

function TaskPicker({
  goal,
  candidates,
  goalNames,
  onClose,
}: {
  goal: GoalView;
  candidates: PlanTask[];
  goalNames: Map<string, string>;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, start] = useTransition();
  const options = candidates.filter((t) => t.goalId !== goal.id);

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit() {
    start(async () => {
      const res = await linkTasksToGoal(goal.id, [...selected]);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${plural(selected.size, "task")} linked to ${goal.name}`);
      onClose();
    });
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="gap-1 border-b px-6 pt-5 pb-4">
          <DialogTitle className="text-lg font-semibold tracking-tight">
            Add tasks to {goal.name}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Pick one-off tasks from this project. A task belongs to one goal at
            a time.
          </DialogDescription>
        </DialogHeader>
        <div className="px-6 py-4">
          <Command className="rounded-md border">
            <CommandInput placeholder="Search by key or title…" />
            <CommandList className="max-h-72">
              <CommandEmpty>No tasks found.</CommandEmpty>
              <CommandGroup>
                {options.map((t) => {
                  const checked = selected.has(t.id);
                  const other = t.goalId ? goalNames.get(t.goalId) : null;
                  return (
                    <CommandItem
                      key={t.id}
                      value={`${t.key} ${t.title}`}
                      onSelect={() => toggle(t.id)}
                      aria-checked={checked}
                      className="gap-2.5 py-1.5"
                    >
                      <Checkbox
                        checked={checked}
                        aria-hidden
                        tabIndex={-1}
                        className="pointer-events-none"
                      />
                      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">
                        {t.key}
                      </span>
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate",
                          t.status === "done" &&
                            "text-muted-foreground line-through",
                        )}
                      >
                        {t.title}
                      </span>
                      {other && (
                        <span className="max-w-28 truncate text-[11px] text-muted-foreground">
                          in {other}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            </CommandList>
          </Command>
        </div>
        <DialogFooter className="gap-2 border-t bg-muted/40 px-6 py-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={pending || !selected.size}
          >
            {pending && <Loader2Icon className="animate-spin" />}
            {selected.size
              ? `Link ${plural(selected.size, "task")}`
              : "Link tasks"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
