import { BookmarkIcon, BugIcon, CheckSquareIcon, CornerDownRightIcon, ZapIcon, type LucideIcon } from "lucide-react";
import type { TaskType } from "@/lib/db/schema";
import { TASK_TYPE_LABEL } from "@/lib/effort";
import { cn } from "@/lib/utils";

const ICON: Record<TaskType, { icon: LucideIcon; className: string }> = {
  epic: { icon: ZapIcon, className: "text-violet-600 dark:text-violet-400" },
  story: { icon: BookmarkIcon, className: "text-emerald-600 dark:text-emerald-400" },
  task: { icon: CheckSquareIcon, className: "text-sky-600 dark:text-sky-400" },
  bug: { icon: BugIcon, className: "text-rose-600 dark:text-rose-400" },
  subtask: { icon: CornerDownRightIcon, className: "text-muted-foreground" },
};

/** Small coloured icon for a task type. Plain tasks are hidden unless `showTask`. */
export function TaskTypeIcon({ type, className, showTask = false }: { type: TaskType; className?: string; showTask?: boolean }) {
  if (type === "task" && !showTask) return null;
  const { icon: Icon, className: tone } = ICON[type];
  return (
    <Icon className={cn("size-3.5 shrink-0", tone, className)} role="img" aria-label={TASK_TYPE_LABEL[type]}>
      <title>{TASK_TYPE_LABEL[type]}</title>
    </Icon>
  );
}

/** Small "5 pts" chip. */
export function PointsChip({ points, className }: { points: number | null; className?: string }) {
  if (points === null) return null;
  return (
    <span
      className={cn("inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-muted px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground", className)}
      title={`${points} story point${points === 1 ? "" : "s"}`}
    >
      {points}
      <span className="sr-only"> story point{points === 1 ? "" : "s"}</span>
    </span>
  );
}
