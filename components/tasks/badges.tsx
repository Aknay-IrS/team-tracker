import { ArrowDownIcon, ArrowUpIcon, ChevronsUpIcon, MinusIcon, RepeatIcon, CalendarDaysIcon, CircleDotIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CADENCE_LABEL, COLOR_CLASSES, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/constants";
import type { Cadence, Priority, TaskStatus } from "@/lib/db/schema";

const PRIORITY_STYLE: Record<Priority, { cls: string; icon: React.ComponentType<{ className?: string }> }> = {
  urgent: { cls: "bg-destructive/10 text-destructive", icon: ChevronsUpIcon },
  high: { cls: "bg-orange-500/10 text-orange-600 dark:text-orange-300", icon: ArrowUpIcon },
  medium: { cls: "bg-muted text-muted-foreground", icon: MinusIcon },
  low: { cls: "bg-muted/60 text-muted-foreground/80", icon: ArrowDownIcon },
};

export function PriorityBadge({ priority, className }: { priority: Priority; className?: string }) {
  const s = PRIORITY_STYLE[priority];
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", s.cls, className)}
    >
      <s.icon className="size-3" aria-hidden />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export const STATUS_STYLE: Record<TaskStatus, { dot: string; cls: string }> = {
  todo: { dot: "bg-muted-foreground/50", cls: "bg-muted text-muted-foreground" },
  in_progress: { dot: "bg-sky-500", cls: "bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  blocked: { dot: "bg-destructive", cls: "bg-destructive/10 text-destructive" },
  done: { dot: "bg-success", cls: "bg-success/12 text-success" },
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap", s.cls, className)}
    >
      <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function CadenceBadge({ cadence, className }: { cadence: Cadence; className?: string }) {
  const Icon = cadence === "once" ? CircleDotIcon : cadence === "daily" ? RepeatIcon : CalendarDaysIcon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground",
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      {CADENCE_LABEL[cadence]}
    </span>
  );
}

export function ProjectPill({ name, color, className }: { name: string | null; color: string | null; className?: string }) {
  if (!name) {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap", className)}>
        <span className="size-2 rounded-full border border-muted-foreground/40" aria-hidden />
        Personal
      </span>
    );
  }
  const c = COLOR_CLASSES[color ?? "slate"] ?? COLOR_CLASSES.slate;
  return (
    <span
      className={cn("inline-flex max-w-[12rem] items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", c.soft, c.text, className)}
      title={name}
    >
      <span className={cn("size-2 shrink-0 rounded-full", c.dot)} aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}
