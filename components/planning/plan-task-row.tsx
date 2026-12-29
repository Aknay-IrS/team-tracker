"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowRightIcon, CheckIcon, ClockIcon, InboxIcon, Loader2Icon, MoreHorizontalIcon, PackageIcon, PlusIcon, RulerIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge, STATUS_STYLE } from "@/components/tasks/badges";
import { PersonAvatar } from "@/components/projects/project-bits";
import { LogTimeDialog } from "@/components/tasks/log-time-dialog";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { planTask } from "@/app/actions/cycles";
import { runPlace } from "./drop-target";
import { createItem } from "@/app/actions/items";
import { STATUS_LABEL } from "@/lib/constants";
import type { Place, PlanTask } from "@/lib/planning";
import { POINT_SCALE, pointsOf, isEstimatedInPoints, TASK_TYPE_LABEL } from "@/lib/effort";
import type { TaskType } from "@/lib/db/schema";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { cn } from "@/lib/utils";

const QUICK_POINTS = [1, 2, 3, 5, 8] as const;

/** A place a row can be moved to: a sprint, a release's backlog, or the top backlog. */
export type MoveTarget = { key: string; name: string; hint?: string; place: Place };

/** One task in a cycle / the backlog: key, type, title (opens the panel), status, points, assignee, move menu. */
export function PlanTaskRow({
  task,
  targets,
  handle,
  rowProps,
}: {
  task: PlanTask;
  targets: MoveTarget[];
  /** Drag handle for ranking (product backlog). */
  handle?: React.ReactNode;
  rowProps?: React.LiHTMLAttributes<HTMLLIElement>;
}) {
  const [pending, start] = useTransition();
  const [logOpen, setLogOpen] = useState(false);
  const { open } = useOpenTask();
  const done = task.status === "done";

  function plan(patch: { points?: number | null }, success: string) {
    start(async () => {
      const res = await planTask({ taskId: task.id, ...patch });
      if (!res.ok) toast.error(res.error);
      else toast.success(success);
    });
  }

  function moveTo(t: MoveTarget) {
    start(async () => {
      await runPlace({ taskId: task.id, key: task.key, ...t.place }, t.name);
    });
  }

  // Where the row is now: its sprint, or (outside a sprint) its release's backlog.
  const here = (t: MoveTarget) => (t.place.cycleId ? t.place.cycleId === task.cycleId : !task.cycleId && t.place.releaseId === task.releaseId);
  const moveTargets = targets.filter((t) => !here(t));

  return (
    <li
      {...rowProps}
      className={cn(
        "group flex min-h-11 items-center gap-2.5 px-3 py-1.5 transition-colors hover:bg-muted/50 sm:gap-3",
        pending && "opacity-60",
        rowProps?.className,
      )}
    >
      {handle}
      <span
        className={cn("size-2 shrink-0 rounded-full sm:hidden", STATUS_STYLE[task.status].dot)}
        role="img"
        aria-label={STATUS_LABEL[task.status]}
      />
      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground sm:w-16">{task.key}</span>
      <TaskTypeIcon type={task.type} className="-ml-1" />
      <button
        type="button"
        onClick={() => open(task.key)}
        className={cn(
          "min-w-0 flex-1 truncate rounded-sm text-left text-sm font-medium",
          "hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          done && "text-muted-foreground line-through decoration-muted-foreground/50",
        )}
        title={task.title}
      >
        {task.title}
      </button>
      <StatusBadge status={task.status} label={task.statusName} className="hidden sm:inline-flex" />
      {isEstimatedInPoints(task) ? (
        <PointsChip points={pointsOf(task)} />
      ) : (
        <span className="w-5 shrink-0 text-center text-xs text-muted-foreground/60" title="No story points" aria-label="No story points">
          –
        </span>
      )}
      <PersonAvatar name={task.assigneeName} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-mr-1.5 size-7 text-muted-foreground"
            aria-label={`Plan ${task.key}: move or estimate`}
            disabled={pending}
          >
            {pending ? <Loader2Icon className="size-4 animate-spin" /> : <MoreHorizontalIcon className="size-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
          {moveTargets.map((t) => (
            <DropdownMenuItem key={t.key} onSelect={() => moveTo(t)}>
              {t.place.cycleId ? <ArrowRightIcon /> : t.place.releaseId ? <PackageIcon /> : <InboxIcon />}
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.hint && <span className="text-xs text-muted-foreground">{t.hint}</span>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <RulerIcon /> Story points
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {POINT_SCALE.map((p) => (
                <DropdownMenuItem key={p} onSelect={() => plan({ points: p }, `${task.key}: ${p} point${p === 1 ? "" : "s"}`)}>
                  <span className="w-6 text-right font-semibold tabular-nums">{p}</span>
                  point{p === 1 ? "" : "s"}
                  {task.points === p && <CheckIcon className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => plan({ points: null }, `${task.key}: points cleared`)}>
                <span className="w-6 text-right">–</span>
                No points
                {!isEstimatedInPoints(task) && <CheckIcon className="ml-auto" />}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {task.cadence === "once" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setLogOpen(true)}>
                <ClockIcon /> Log time
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {task.cadence === "once" && (
        <LogTimeDialog taskId={task.id} taskKey={task.key} taskTitle={task.title} open={logOpen} onOpenChange={setLogOpen} />
      )}
    </li>
  );
}

/** Inline "add a task" straight into a cycle (or the backlog when `cycleId` is null). */
export function QuickAdd({
  projectId,
  cycleId = null,
  releaseId = null,
  parentId = null,
  label,
  types = ["story", "task", "bug", "epic"],
  onAdded,
}: {
  projectId: string;
  cycleId?: string | null;
  releaseId?: string | null;
  parentId?: string | null;
  /** Where it goes, for messages: "the backlog", "Sprint 4", "v1.2", "AUTH-12". */
  label: string;
  /** Kinds of item that can be created here; the first is picked to start with. */
  types?: TaskType[];
  onAdded?: (id: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState<TaskType>(types[0]);
  const [points, setPoints] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const inputId = `qa-${parentId ?? releaseId ?? cycleId ?? "backlog"}`;
  const kind = TASK_TYPE_LABEL[type].toLowerCase();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    start(async () => {
      const res = await createItem({ projectId, title: t, type, points, cycleId, releaseId, parentId });
      if (!res.ok || !res.id) {
        toast.error(res.ok ? "Couldn't add it." : res.error);
        return;
      }
      setTitle("");
      setPoints(null);
      toast.success(`${TASK_TYPE_LABEL[type]} added to ${label}`);
      onAdded?.(res.id);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <label htmlFor={inputId} className="sr-only">
        New task title for {label}
      </label>
      {types.length > 1 && (
        <Select value={type} onValueChange={(v) => setType(v as TaskType)} disabled={pending}>
          <SelectTrigger size="sm" className="h-8 w-[6.5rem] shrink-0" aria-label={`Kind of item to add to ${label}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {types.map((t) => (
              <SelectItem key={t} value={t}>
                <TaskTypeIcon type={t} showTask />
                {TASK_TYPE_LABEL[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <div className="relative min-w-0 flex-1 basis-48">
        <PlusIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={inputId}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={`Add ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}…`}
          maxLength={300}
          className="h-8 border-transparent bg-transparent pl-8 shadow-none hover:bg-muted/60 focus-visible:bg-background"
          disabled={pending}
        />
      </div>
      {title.trim() && (
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Story points" className="flex items-center gap-0.5 rounded-md border p-0.5">
            {QUICK_POINTS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={points === p}
                aria-label={`${p} point${p === 1 ? "" : "s"}`}
                onClick={() => setPoints(points === p ? null : p)}
                className={cn(
                  "h-6 w-7 rounded-[4px] text-xs font-semibold tabular-nums text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  points === p && "bg-primary text-primary-foreground hover:bg-primary/90",
                )}
              >
                {p}
              </button>
            ))}
          </div>
          <Button type="submit" size="sm" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            Add
          </Button>
        </div>
      )}
    </form>
  );
}
