"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowRightIcon, CheckIcon, InboxIcon, Loader2Icon, MoreHorizontalIcon, PlusIcon, RulerIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { planTask } from "@/app/actions/cycles";
import { saveTask } from "@/app/actions/work";
import { STATUS_LABEL } from "@/lib/constants";
import type { TaskSize } from "@/lib/db/schema";
import type { PlanTask } from "@/lib/planning";
import { cn } from "@/lib/utils";
import { SIZE_LABEL, SIZE_NAME, SIZE_PTS, SizeBadge } from "./shared";

export type MoveTarget = { id: string | null; name: string; hint?: string };

/** One task in a cycle / the backlog: key, title (opens the panel), status, size, assignee, move menu. */
export function PlanTaskRow({ task, targets }: { task: PlanTask; targets: MoveTarget[] }) {
  const [pending, start] = useTransition();
  const { open } = useOpenTask();
  const done = task.status === "done";

  function plan(patch: { cycleId?: string | null; size?: TaskSize | null }, success: string) {
    start(async () => {
      const res = await planTask({ taskId: task.id, ...patch });
      if (!res.ok) toast.error(res.error);
      else toast.success(success);
    });
  }

  const moveTo = targets.filter((t) => t.id !== task.cycleId);

  return (
    <li
      className={cn(
        "group flex min-h-11 items-center gap-2.5 px-3 py-1.5 transition-colors hover:bg-muted/50 sm:gap-3",
        pending && "opacity-60",
      )}
    >
      <span
        className={cn("size-2 shrink-0 rounded-full sm:hidden", STATUS_STYLE[task.status].dot)}
        role="img"
        aria-label={STATUS_LABEL[task.status]}
      />
      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground sm:w-16">{task.key}</span>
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
      <StatusBadge status={task.status} className="hidden sm:inline-flex" />
      <SizeBadge size={task.size} />
      <PersonAvatar name={task.assigneeName} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-mr-1.5 size-7 text-muted-foreground"
            aria-label={`Plan ${task.key}: move or size`}
            disabled={pending}
          >
            {pending ? <Loader2Icon className="size-4 animate-spin" /> : <MoreHorizontalIcon className="size-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-52">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
          {moveTo.map((t) => (
            <DropdownMenuItem
              key={t.id ?? "backlog"}
              onSelect={() => plan({ cycleId: t.id }, `Moved ${task.key} to ${t.name}`)}
            >
              {t.id ? <ArrowRightIcon /> : <InboxIcon />}
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.hint && <span className="text-xs text-muted-foreground">{t.hint}</span>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <RulerIcon /> Size
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {(["s", "m", "l"] as const).map((s) => (
                <DropdownMenuItem key={s} onSelect={() => plan({ size: s }, `${task.key} sized ${SIZE_LABEL[s]}`)}>
                  <span className="w-4 font-semibold">{SIZE_LABEL[s]}</span>
                  {SIZE_NAME[s]}
                  <span className="ml-auto text-xs text-muted-foreground">{SIZE_PTS[s]} pt</span>
                  {task.size === s && <CheckIcon className="ml-1" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => plan({ size: null }, `${task.key} unsized`)}>
                <span className="w-4">–</span>
                No size
                {!task.size && <CheckIcon className="ml-auto" />}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/** Inline "add a task" straight into a cycle (or the backlog when `cycleId` is null). */
export function QuickAdd({ projectId, cycleId, label }: { projectId: string; cycleId: string | null; label: string }) {
  const [title, setTitle] = useState("");
  const [size, setSize] = useState<TaskSize | null>(null);
  const [pending, start] = useTransition();
  const inputId = `qa-${cycleId ?? "backlog"}`;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const t = title.trim();
    if (!t) return;
    start(async () => {
      const res = await saveTask({ title: t, projectId, cadence: "once" });
      if (!res.ok || !res.id) {
        toast.error(res.ok ? "Couldn't add the task." : res.error);
        return;
      }
      if (cycleId || size) {
        const placed = await planTask({ taskId: res.id, cycleId: cycleId ?? undefined, size: size ?? undefined });
        if (!placed.ok) toast.error(placed.error);
      }
      setTitle("");
      setSize(null);
      toast.success(`Added to ${label}`);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2 px-3 py-2">
      <label htmlFor={inputId} className="sr-only">
        New task title for {label}
      </label>
      <div className="relative min-w-0 flex-1 basis-48">
        <PlusIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={inputId}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task…"
          maxLength={300}
          className="h-8 border-transparent bg-transparent pl-8 shadow-none hover:bg-muted/60 focus-visible:bg-background"
          disabled={pending}
        />
      </div>
      {title.trim() && (
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Size" className="flex items-center gap-0.5 rounded-md border p-0.5">
            {(["s", "m", "l"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={size === s}
                aria-label={`${SIZE_NAME[s]} (${SIZE_PTS[s]} point${SIZE_PTS[s] === 1 ? "" : "s"})`}
                onClick={() => setSize(size === s ? null : s)}
                className={cn(
                  "h-6 w-7 rounded-[4px] text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  size === s && "bg-primary text-primary-foreground hover:bg-primary/90",
                )}
              >
                {SIZE_LABEL[s]}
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
