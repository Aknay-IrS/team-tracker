"use client";

import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { isEstimatedInPoints, pointsOf } from "@/lib/effort";
import { useEffect, useMemo, useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { AlertCircleIcon, CalendarIcon, CheckIcon, ChevronDownIcon, ClockIcon, PauseIcon, Trash2Icon, UserIcon, XIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "@/lib/constants";
import { bulkSetStatus, deleteTasks, setTaskStatus, toggleCheckin } from "@/app/actions/work";
import type { Member, TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import {
  CadenceBadge,
  ChecklistBadge,
  LabelChips,
  LOZENGE,
  PriorityIcon,
  ProjectPill,
  STATUS_STYLE,
  TaskKey,
  WaitingBadge,
} from "./badges";
import { getTaskMeta, type TaskMetaResult } from "@/app/actions/board";
import type { ProjectOption } from "./task-dialog";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { LogTimeDialog } from "./log-time-dialog";

type Optimistic =
  | { type: "checkin"; id: string; done: boolean }
  | { type: "status"; ids: string[]; status: TaskStatus }
  | { type: "remove"; ids: string[] };

function reduce(tasks: TaskView[], a: Optimistic): TaskView[] {
  switch (a.type) {
    case "checkin":
      return tasks.map((t) =>
        t.id === a.id
          ? {
              ...t,
              doneThisPeriod: a.done,
              history: t.history.map((h, i) => (i === t.history.length - 1 ? { ...h, done: a.done } : h)),
            }
          : t,
      );
    case "status":
      return tasks.map((t) => (a.ids.includes(t.id) && t.cadence === "once" ? { ...t, status: a.status } : t));
    case "remove":
      return tasks.filter((t) => !a.ids.includes(t.id));
  }
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

/** Small, token-friendly palette for assignee avatars; picked deterministically per name. */
const AVATAR_TONES = [
  "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-amber-500/20 text-amber-800 dark:text-amber-300",
  "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
];
function avatarTone(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(h) % AVATAR_TONES.length];
}

/** Fixed column widths so metadata lines up from row to row (and with the header). */
const COL = {
  projectLg: "lg:w-36",
  priority: "w-4",
  due: "sm:w-[68px]",
  status: "sm:w-[100px]",
  avatar: "w-6 shrink-0",
  action: "w-6 shrink-0",
};

const fromDay = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Today's local "YYYY-MM-DD", computed after mount to avoid hydration mismatch. */
const noopSubscribe = () => () => {};
function useToday(initial?: string) {
  const local = useSyncExternalStore(
    noopSubscribe,
    () => format(new Date(), "yyyy-MM-dd"),
    () => undefined,
  );
  return initial ?? local;
}

export function TaskList({
  tasks,
  showProject = true,
  selectable = false,
  today: todayProp,
  emptyMessage = "Nothing here yet.",
  dense = false,
}: {
  tasks: TaskView[];
  projects: ProjectOption[];
  members: Member[];
  showProject?: boolean;
  selectable?: boolean;
  /** The user's current day key, if known on the server (keeps overdue styling consistent). */
  today?: string;
  emptyMessage?: string;
  /** Compact rows (no notes preview), e.g. for dashboard checklists. */
  dense?: boolean;
}) {
  const [optimistic, apply] = useOptimistic(tasks, reduce);
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const today = useToday(todayProp);
  const { open: openTask } = useOpenTask();
  // Quick "Log time" (one dialog for the whole list; the task stays set while it animates closed).
  const [logTask, setLogTask] = useState<TaskView | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  // Label filter (`?label=id,id`, set by the filter bar): tasks with any of the labels.
  const labelParam = useSearchParams().get("label") ?? "";
  const shown = useMemo(() => {
    const wanted = labelParam.split(",").filter(Boolean);
    return wanted.length ? optimistic.filter((t) => t.labelIds.some((l) => wanted.includes(l))) : optimistic;
  }, [optimistic, labelParam]);

  // Labels, checklist progress and "waiting" counts, refreshed with the tasks.
  const [meta, setMeta] = useState<TaskMetaResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    const ids = tasks.map((t) => t.id);
    if (!ids.length) return;
    getTaskMeta(ids.slice(0, 1000))
      .then((res) => {
        if (!cancelled && res.ok) setMeta(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tasks]);
  const labelsById = useMemo(() => new Map((meta?.labels ?? []).map((l) => [l.id, l])), [meta]);

  // Drop selections for tasks that no longer exist.
  const visibleSelected = useMemo(
    () => new Set([...selected].filter((id) => shown.some((t) => t.id === id))),
    [selected, shown],
  );

  const run = (action: Optimistic, call: () => Promise<{ ok: boolean; error?: string }>, success?: string) => {
    startTransition(async () => {
      apply(action);
      const res = await call();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else if (success) toast.success(success);
    });
  };

  const toggleDone = (t: TaskView) => {
    if (t.cadence === "once") {
      const status: TaskStatus = t.status === "done" ? "todo" : "done";
      run({ type: "status", ids: [t.id], status }, () => setTaskStatus(t.id, status));
    } else {
      const done = !t.doneThisPeriod;
      run({ type: "checkin", id: t.id, done }, () => toggleCheckin(t.id, done));
    }
  };

  const toggleSelect = (id: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  const allSelected = shown.length > 0 && visibleSelected.size === shown.length;

  if (!shown.length) {
    return (
      <p className="rounded-lg border border-dashed bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }

  return (
    // inline-size containment: long titles/notes truncate instead of widening the page.
    <div className="relative [contain:inline-size]">
      <div className="overflow-hidden rounded-lg border bg-card">
        {selectable && (
          <div className="flex h-9 items-center gap-3 border-b bg-muted/40 px-3 text-xs text-muted-foreground">
            <Checkbox
              aria-label="Select all tasks"
              checked={allSelected ? true : visibleSelected.size ? "indeterminate" : false}
              onCheckedChange={(v) => setSelected(v ? new Set(shown.map((t) => t.id)) : new Set())}
            />
            <span className="w-[18px]" aria-hidden />
            <span className="flex-1 font-medium tabular-nums">
              {visibleSelected.size ? `${visibleSelected.size} of ` : ""}
              {shown.length} task{shown.length === 1 ? "" : "s"}
            </span>
            <div className="hidden items-center gap-4 text-[11px] font-medium tracking-wide uppercase sm:flex" aria-hidden>
              {showProject && <span className={cn("hidden lg:block", COL.projectLg)}>Project</span>}
              <span className={COL.priority} />
              <span className={COL.due}>Due</span>
              <span className={COL.status}>Status</span>
            </div>
            <span className={cn("hidden sm:block", COL.action)} aria-hidden />
            <span className={cn("hidden sm:block", COL.avatar)} aria-hidden />
          </div>
        )}

        <ul className="divide-y">
          {shown.map((t) => {
            const done = t.cadence === "once" ? t.status === "done" : t.doneThisPeriod;
            const overdue = Boolean(
              t.cadence === "once" && t.status !== "done" && t.dueDate && today && t.dueDate < today,
            );
            const isSelected = visibleSelected.has(t.id);
            const m = meta?.meta[t.id];
            const labels = t.labelIds.map((id) => labelsById.get(id)).filter((l) => l !== undefined);
            return (
              <li
                key={t.id}
                className={cn(
                  "group flex items-start gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50 sm:min-h-11 sm:items-center sm:py-1.5",
                  isSelected && "bg-accent/60 hover:bg-accent/80",
                  t.paused && "text-muted-foreground",
                )}
              >
                {selectable && (
                  <Checkbox
                    className="mt-0.5 sm:mt-0"
                    aria-label={`Select ${t.title}`}
                    checked={isSelected}
                    onCheckedChange={(v) => toggleSelect(t.id, Boolean(v))}
                  />
                )}

                <button
                  type="button"
                  onClick={() => toggleDone(t)}
                  disabled={t.paused}
                  aria-pressed={done}
                  aria-label={
                    t.cadence === "once"
                      ? done
                        ? `Mark "${t.title}" as not done`
                        : `Mark "${t.title}" as done`
                      : done
                        ? `Undo check-in for "${t.title}"`
                        : `Check in "${t.title}" for this ${t.cadence === "daily" ? "day" : "week"}`
                  }
                  className={cn(
                    "grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-all focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 max-sm:mt-px",
                    done
                      ? "border-success bg-success text-background"
                      : "border-muted-foreground/45 text-transparent hover:border-success hover:bg-success/10 hover:text-success",
                  )}
                >
                  <CheckIcon className="size-[11px]" strokeWidth={3.5} />
                </button>

                <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                  {/* Title + inline notes preview */}
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <TaskKey value={t.key} />
                    <TaskTypeIcon type={t.type} />
                    <button
                      type="button"
                      onClick={() => openTask(t.key)}
                      className={cn(
                        "max-w-full min-w-0 shrink truncate rounded-sm text-left text-sm font-medium text-foreground outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50",
                        done && "font-normal text-muted-foreground line-through decoration-muted-foreground/50",
                        t.paused && "text-muted-foreground",
                      )}
                    >
                      {t.title}
                    </button>
                    {(labels.length > 0 || isEstimatedInPoints(t) || m?.checklist || (m?.waiting ?? 0) > 0) && (
                      <span className="flex shrink-0 items-center gap-1.5">
                        {labels.length > 0 && <LabelChips labels={labels} compact />}
                        {isEstimatedInPoints(t) && <PointsChip points={pointsOf(t)} className="h-4 min-w-4 text-[10px]" />}
                        {m?.checklist && <ChecklistBadge done={m.checklist.done} total={m.checklist.total} />}
                        {(m?.waiting ?? 0) > 0 && <WaitingBadge count={m!.waiting} className="h-4 px-1 text-[10px]" />}
                      </span>
                    )}
                    {t.paused && (
                      <span className={cn(LOZENGE, "shrink-0 bg-muted text-muted-foreground ring-1 ring-border ring-inset")}>
                        <PauseIcon className="size-3" aria-hidden /> Paused
                      </span>
                    )}
                    {!dense && t.notes && (
                      <span className="hidden w-0 min-w-0 flex-1 truncate text-xs text-muted-foreground/80 md:block">
                        {t.notes}
                      </span>
                    )}
                  </div>

                  {/* Metadata columns (wrap under the title on small screens) */}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:mt-0 sm:flex-nowrap sm:gap-4">
                    {showProject && (
                      <span className={cn("min-w-0 sm:hidden lg:flex", COL.projectLg)}>
                        <ProjectPill name={t.projectName} color={t.projectColor} />
                      </span>
                    )}

                    <PriorityCell priority={t.priority} />

                    <span className={cn("flex items-center", COL.due, t.cadence === "once" && !t.dueDate && "max-sm:hidden")}>
                      {t.cadence !== "once" ? (
                        <HistoryDots task={t} />
                      ) : t.dueDate ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-xs whitespace-nowrap tabular-nums",
                            overdue ? "font-medium text-destructive" : "text-muted-foreground",
                          )}
                          title={overdue ? "Overdue" : "Due date"}
                        >
                          {overdue ? (
                            <AlertCircleIcon className="size-3.5" aria-hidden />
                          ) : (
                            <CalendarIcon className="size-3.5 opacity-70" aria-hidden />
                          )}
                          {overdue && <span className="sr-only">Overdue, due </span>}
                          {format(fromDay(t.dueDate), "d MMM")}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground/40" aria-hidden>
                          —
                        </span>
                      )}
                    </span>

                    <span className={cn("flex items-center", COL.status)}>
                      {t.cadence === "once" ? (
                        <StatusMenu
                          status={t.status}
                          label={t.statusName}
                          onChange={(s) => run({ type: "status", ids: [t.id], status: s }, () => setTaskStatus(t.id, s))}
                        />
                      ) : (
                        <CadenceBadge cadence={t.cadence} />
                      )}
                    </span>
                  </div>
                </div>

                <span className={cn("flex justify-end max-sm:mt-px", COL.action)}>
                  {t.cadence === "once" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setLogTask(t);
                        setLogOpen(true);
                      }}
                      aria-label={`Log time on ${t.key}`}
                      title="Log time"
                      className="size-6 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                    >
                      <ClockIcon className="size-3.5" />
                    </Button>
                  )}
                </span>

                <span className={cn("flex justify-end max-sm:mt-px", COL.avatar)}>
                  {t.assigneeName ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Avatar className="size-6" aria-label={`Assigned to ${t.assigneeName}`} role="img">
                          <AvatarFallback className={cn("text-[10px] font-semibold", avatarTone(t.assigneeName))}>
                            {initials(t.assigneeName)}
                          </AvatarFallback>
                        </Avatar>
                      </TooltipTrigger>
                      <TooltipContent>{t.assigneeName}</TooltipContent>
                    </Tooltip>
                  ) : (
                    <span
                      role="img"
                      aria-label="Unassigned"
                      title="Unassigned"
                      className="grid size-6 place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground/60"
                    >
                      <UserIcon className="size-3" aria-hidden />
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {selectable && visibleSelected.size > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 flex justify-center">
          <div
            role="toolbar"
            aria-label="Bulk actions"
            className="flex items-center gap-1.5 rounded-lg border bg-popover p-1.5 pl-3 shadow-lg shadow-foreground/5"
          >
            <span className="pr-2 text-sm font-medium tabular-nums">{visibleSelected.size} selected</span>
            <span className="h-5 w-px bg-border" aria-hidden />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" disabled={pending}>
                  Set status <ChevronDownIcon className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Applies to one-off tasks</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onSelect={() => {
                      const ids = [...visibleSelected];
                      run({ type: "status", ids, status: s }, () => bulkSetStatus(ids, s), `Updated ${ids.length} task(s)`);
                    }}
                  >
                    <span className={cn("size-2 rounded-[3px]", STATUS_STYLE[s].dot)} aria-hidden />
                    {STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={pending}>
                  <Trash2Icon className="size-3.5" /> Delete
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Delete {visibleSelected.size} task{visibleSelected.size === 1 ? "" : "s"}?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    Tasks and their check-in history are removed permanently. You can only delete tasks you created or that
                    belong to projects you manage.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={() => {
                      const ids = [...visibleSelected];
                      setSelected(new Set());
                      run({ type: "remove", ids }, () => deleteTasks(ids), `Deleted ${ids.length} task(s)`);
                    }}
                  >
                    Delete
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            <Button size="icon" variant="ghost" className="size-8" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
              <XIcon className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {logTask && (
        <LogTimeDialog
          taskId={logTask.id}
          taskKey={logTask.key}
          taskTitle={logTask.title}
          open={logOpen}
          onOpenChange={setLogOpen}
        />
      )}
    </div>
  );
}

function PriorityCell({ priority }: { priority: TaskView["priority"] }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn("flex shrink-0 justify-center", COL.priority, priority === "medium" && "max-sm:hidden")}>
          <PriorityIcon priority={priority} />
        </span>
      </TooltipTrigger>
      <TooltipContent>{PRIORITY_LABEL[priority]} priority</TooltipContent>
    </Tooltip>
  );
}

/** `label`: the project's own status name (like QA). The menu still offers the four basic statuses; the task panel offers the project's own. */
function StatusMenu({ status, label, onChange }: { status: TaskStatus; label?: string | null; onChange: (s: TaskStatus) => void }) {
  const s = STATUS_STYLE[status];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Status: ${label || STATUS_LABEL[status]}. Change status`}
          className={cn(
            LOZENGE,
            "group/status gap-0.5 pr-1 transition outline-none hover:brightness-95 focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=open]:ring-2 data-[state=open]:ring-ring/40 dark:hover:brightness-110",
            s.cls,
          )}
        >
          {label || STATUS_LABEL[status]}
          <ChevronDownIcon className="size-3 opacity-50 transition-opacity group-hover/status:opacity-90" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {STATUSES.map((x) => (
          <DropdownMenuItem key={x} onSelect={() => x !== status && onChange(x)}>
            <span className={cn("size-2 rounded-[3px]", STATUS_STYLE[x].dot)} aria-hidden />
            {STATUS_LABEL[x]}
            {x === status && <CheckIcon className="ml-auto size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HistoryDots({ task }: { task: TaskView }) {
  const done = task.history.filter((h) => h.done).length;
  return (
    <div
      className="flex items-center gap-[3px]"
      role="img"
      aria-label={`Completed ${done} of the last ${task.history.length} ${task.cadence === "daily" ? "days" : "weeks"}`}
    >
      {task.history.map((h, i) => {
        const current = i === task.history.length - 1;
        return (
          <span
            key={h.key}
            title={`${h.key}: ${h.done ? "done" : current ? "not yet" : "missed"}`}
            className={cn(
              "h-3 w-1.5 rounded-[2px] transition-colors",
              h.done ? "bg-success" : "bg-muted-foreground/15",
              current && !h.done && "bg-transparent ring-1 ring-muted-foreground/40 ring-inset",
            )}
          />
        );
      })}
    </div>
  );
}
