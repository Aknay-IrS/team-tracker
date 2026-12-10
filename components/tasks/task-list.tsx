"use client";

import { useMemo, useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import { format } from "date-fns";
import { toast } from "sonner";
import { CalendarIcon, CheckIcon, ChevronDownIcon, PauseIcon, Trash2Icon, XIcon } from "lucide-react";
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
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import { bulkSetStatus, deleteTasks, setTaskStatus, toggleCheckin } from "@/app/actions/work";
import type { Member, TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import { CadenceBadge, PriorityBadge, ProjectPill, STATUS_STYLE } from "./badges";
import { TaskDialog, type ProjectOption } from "./task-dialog";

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
  projects,
  members,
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

  // Drop selections for tasks that no longer exist.
  const visibleSelected = useMemo(
    () => new Set([...selected].filter((id) => optimistic.some((t) => t.id === id))),
    [selected, optimistic],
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

  const allSelected = optimistic.length > 0 && visibleSelected.size === optimistic.length;

  if (!optimistic.length) {
    return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }

  return (
    <div className="relative">
      {selectable && (
        <div className="flex items-center gap-3 px-3 pb-2 text-xs text-muted-foreground">
          <Checkbox
            aria-label="Select all tasks"
            checked={allSelected ? true : visibleSelected.size ? "indeterminate" : false}
            onCheckedChange={(v) => setSelected(v ? new Set(optimistic.map((t) => t.id)) : new Set())}
          />
          <span>
            {optimistic.length} task{optimistic.length === 1 ? "" : "s"}
          </span>
        </div>
      )}

      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {optimistic.map((t) => {
          const done = t.cadence === "once" ? t.status === "done" : t.doneThisPeriod;
          const overdue = t.cadence === "once" && t.status !== "done" && t.dueDate && today && t.dueDate < today;
          return (
            <li
              key={t.id}
              className={cn(
                "group flex items-start gap-3 px-3 py-3 transition-colors hover:bg-muted/40 sm:px-4",
                visibleSelected.has(t.id) && "bg-accent/50",
                t.paused && "opacity-60",
              )}
            >
              {selectable && (
                <Checkbox
                  className="mt-1"
                  aria-label={`Select ${t.title}`}
                  checked={visibleSelected.has(t.id)}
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
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] transition-all focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed",
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-muted-foreground/40 text-transparent hover:border-primary hover:text-primary/50",
                )}
              >
                <CheckIcon className="size-3" strokeWidth={3} />
              </button>

              <div className="min-w-0 flex-1">
                <TaskDialog task={t} projects={projects} members={members}>
                  <button
                    type="button"
                    className={cn(
                      "block max-w-full truncate text-left text-sm font-medium hover:underline hover:decoration-muted-foreground/40 hover:underline-offset-4",
                      done && "text-muted-foreground line-through decoration-muted-foreground/50",
                    )}
                  >
                    {t.title}
                  </button>
                </TaskDialog>
                {!dense && t.notes && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{t.notes}</p>}

                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  {showProject && <ProjectPill name={t.projectName} color={t.projectColor} />}
                  {t.cadence !== "once" && <CadenceBadge cadence={t.cadence} />}
                  {t.paused && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                      <PauseIcon className="size-3" /> Paused
                    </span>
                  )}
                  {t.priority !== "medium" && <PriorityBadge priority={t.priority} />}
                  {t.dueDate && (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-[11px] whitespace-nowrap",
                        overdue ? "font-medium text-destructive" : "text-muted-foreground",
                      )}
                    >
                      <CalendarIcon className="size-3" />
                      {overdue ? "Overdue · " : ""}
                      {format(fromDay(t.dueDate), "d MMM")}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {t.cadence !== "once" && <HistoryDots task={t} />}
                {t.cadence === "once" && (
                  <StatusMenu
                    status={t.status}
                    onChange={(s) => run({ type: "status", ids: [t.id], status: s }, () => setTaskStatus(t.id, s))}
                  />
                )}
                {t.assigneeName ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Avatar className="size-7">
                        <AvatarFallback className="bg-accent text-[10px] font-semibold text-accent-foreground">
                          {initials(t.assigneeName)}
                        </AvatarFallback>
                      </Avatar>
                    </TooltipTrigger>
                    <TooltipContent>{t.assigneeName}</TooltipContent>
                  </Tooltip>
                ) : (
                  <span className="hidden size-7 rounded-full border border-dashed sm:block" title="Unassigned" />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {selectable && visibleSelected.size > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 flex justify-center">
          <div className="flex items-center gap-2 rounded-full border bg-popover px-3 py-2 shadow-lg">
            <span className="px-2 text-sm font-medium">{visibleSelected.size} selected</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="rounded-full" disabled={pending}>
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
                    <span className={cn("size-2 rounded-full", STATUS_STYLE[s].dot)} />
                    {STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="outline" className="rounded-full text-destructive hover:text-destructive" disabled={pending}>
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
            <Button size="icon" variant="ghost" className="size-8 rounded-full" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
              <XIcon className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusMenu({ status, onChange }: { status: TaskStatus; onChange: (s: TaskStatus) => void }) {
  const s = STATUS_STYLE[status];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Status: ${STATUS_LABEL[status]}. Change status`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition hover:ring-1 hover:ring-border",
            s.cls,
          )}
        >
          <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
          {STATUS_LABEL[status]}
          <ChevronDownIcon className="size-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {STATUSES.map((x) => (
          <DropdownMenuItem key={x} onSelect={() => x !== status && onChange(x)}>
            <span className={cn("size-2 rounded-full", STATUS_STYLE[x].dot)} />
            {STATUS_LABEL[x]}
            {x === status && <CheckIcon className="ml-auto size-3.5" />}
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
      className="hidden items-center gap-1 sm:flex"
      role="img"
      aria-label={`Completed ${done} of the last ${task.history.length} ${task.cadence === "daily" ? "days" : "weeks"}`}
    >
      {task.history.map((h, i) => (
        <span
          key={h.key}
          title={`${h.key}: ${h.done ? "done" : "missed"}`}
          className={cn(
            "size-2 rounded-full transition-colors",
            h.done ? "bg-primary" : "bg-muted-foreground/20",
            i === task.history.length - 1 && "ring-1 ring-primary/40 ring-offset-1 ring-offset-card",
          )}
        />
      ))}
    </div>
  );
}
