import { CalendarDaysIcon, ChevronDownIcon, ChevronUpIcon, ChevronsUpIcon, CircleDotIcon, EqualIcon, RepeatIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CADENCE_LABEL, COLOR_CLASSES, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/constants";
import type { Cadence, Priority, TaskStatus } from "@/lib/db/schema";

/** Shared lozenge shape: compact, squared-off, tinted. */
export const LOZENGE =
  "inline-flex h-5 items-center gap-1 rounded-[4px] px-1.5 text-[11px] leading-none font-medium whitespace-nowrap";

export const PRIORITY_STYLE: Record<Priority, { icon: React.ComponentType<{ className?: string; strokeWidth?: number }>; cls: string }> = {
  urgent: { icon: ChevronsUpIcon, cls: "text-destructive" },
  high: { icon: ChevronUpIcon, cls: "text-orange-600 dark:text-orange-400" },
  medium: { icon: EqualIcon, cls: "text-muted-foreground/80" },
  low: { icon: ChevronDownIcon, cls: "text-slate-400 dark:text-slate-500" },
};

/** Just the coloured priority glyph, labelled for assistive tech. */
export function PriorityIcon({ priority, className }: { priority: Priority; className?: string }) {
  const s = PRIORITY_STYLE[priority];
  return (
    <span role="img" aria-label={`${PRIORITY_LABEL[priority]} priority`} className={cn("inline-grid place-items-center", className)}>
      <s.icon className={cn("size-4", s.cls)} strokeWidth={2.5} aria-hidden />
    </span>
  );
}

export function PriorityBadge({ priority, className }: { priority: Priority; className?: string }) {
  const s = PRIORITY_STYLE[priority];
  return (
    <span className={cn(LOZENGE, "border bg-background pl-1 text-foreground/80", className)}>
      <s.icon className={cn("size-3.5", s.cls)} strokeWidth={2.5} aria-hidden />
      {PRIORITY_LABEL[priority]}
    </span>
  );
}

export const STATUS_STYLE: Record<TaskStatus, { dot: string; cls: string }> = {
  todo: { dot: "bg-muted-foreground/50", cls: "bg-muted text-foreground/70 ring-1 ring-inset ring-border" },
  in_progress: { dot: "bg-primary", cls: "bg-primary/10 text-primary dark:bg-primary/15" },
  blocked: { dot: "bg-destructive", cls: "bg-destructive/10 text-destructive dark:bg-destructive/15" },
  done: {
    dot: "bg-success",
    cls: "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:bg-success/15 dark:text-success",
  },
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const s = STATUS_STYLE[status];
  return <span className={cn(LOZENGE, s.cls, className)}>{STATUS_LABEL[status]}</span>;
}

export function CadenceBadge({ cadence, className }: { cadence: Cadence; className?: string }) {
  const Icon = cadence === "once" ? CircleDotIcon : cadence === "daily" ? RepeatIcon : CalendarDaysIcon;
  return (
    <span className={cn(LOZENGE, "bg-muted text-muted-foreground ring-1 ring-inset ring-border", className)}>
      <Icon className="size-3" aria-hidden />
      {CADENCE_LABEL[cadence]}
    </span>
  );
}

export function ProjectPill({ name, color, className }: { name: string | null; color: string | null; className?: string }) {
  if (!name) {
    return (
      <span className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground", className)}>
        <span className="size-2 shrink-0 rounded-[3px] border border-muted-foreground/50" aria-hidden />
        Personal
      </span>
    );
  }
  const c = COLOR_CLASSES[color ?? "slate"] ?? COLOR_CLASSES.slate;
  return (
    <span className={cn("inline-flex max-w-[12rem] min-w-0 items-center gap-1.5 text-xs text-foreground/80", className)} title={name}>
      <span className={cn("size-2 shrink-0 rounded-[3px]", c.dot)} aria-hidden />
      <span className="truncate">{name}</span>
    </span>
  );
}
