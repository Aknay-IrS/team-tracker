import {
  CalendarDaysIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronsUpIcon,
  CircleDotIcon,
  EqualIcon,
  HourglassIcon,
  ListChecksIcon,
  RepeatIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { CADENCE_LABEL, COLOR_CLASSES, PRIORITY_LABEL, STATUS_LABEL } from "@/lib/constants";
import type { Cadence, Priority, TaskSize, TaskStatus } from "@/lib/db/schema";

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

/** `label`: the project's own name for the status (like QA); the colour still follows the basic status. */
export function StatusBadge({ status, label, className }: { status: TaskStatus; label?: string | null; className?: string }) {
  const s = STATUS_STYLE[status];
  return <span className={cn(LOZENGE, s.cls, className)}>{label || STATUS_LABEL[status]}</span>;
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

/** Muted monospace task key, e.g. WEB-12. */
export function TaskKey({ value, className }: { value: string; className?: string }) {
  return <span className={cn("shrink-0 font-mono text-[11px] font-normal text-muted-foreground tabular-nums", className)}>{value}</span>;
}

const SIZE_LABEL: Record<TaskSize, string> = { s: "Small", m: "Medium", l: "Large" };

/** S / M / L size lozenge. */
export function SizeBadge({ size, className }: { size: TaskSize; className?: string }) {
  return (
    <span
      className={cn(LOZENGE, "min-w-5 justify-center bg-muted px-1 font-semibold text-muted-foreground ring-1 ring-inset ring-border", className)}
      title={`Size: ${SIZE_LABEL[size]}`}
    >
      <span aria-hidden>{size.toUpperCase()}</span>
      <span className="sr-only">Size {SIZE_LABEL[size]}</span>
    </span>
  );
}

/** Checklist progress, e.g. "2/5"; turns green when complete. */
export function ChecklistBadge({ done, total, className }: { done: number; total: number; className?: string }) {
  const complete = total > 0 && done === total;
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 text-[11px] font-medium whitespace-nowrap tabular-nums",
        complete ? "text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success" : "text-muted-foreground",
        className,
      )}
      title={`Checklist: ${done} of ${total} done`}
    >
      <ListChecksIcon className="size-3.5" aria-hidden />
      <span className="sr-only">Checklist </span>
      {done}/{total}
    </span>
  );
}

/** Shown when a task waits on unfinished dependencies. */
export function WaitingBadge({ count, className }: { count: number; className?: string }) {
  const label = `Waiting on ${count} task${count === 1 ? "" : "s"}`;
  return (
    <span
      className={cn(LOZENGE, "bg-warning/18 text-amber-800 dark:text-warning", className)}
      title={label}
      aria-label={label}
      role="img"
    >
      <HourglassIcon className="size-3" aria-hidden />
      Waiting
    </span>
  );
}

export type LabelChip = { id: string; name: string; color: string };

/** Labels as small coloured chips; overflow collapses into "+n". */
export function LabelChips({
  labels,
  max = 3,
  compact = false,
  className,
}: {
  labels: LabelChip[];
  max?: number;
  /** Dots only (names in the tooltip), for dense rows. */
  compact?: boolean;
  className?: string;
}) {
  if (!labels.length) return null;
  const shown = labels.slice(0, max);
  const extra = labels.length - shown.length;
  const all = labels.map((l) => l.name).join(", ");
  if (compact) {
    return (
      <span className={cn("inline-flex shrink-0 items-center gap-0.5", className)} title={all} role="img" aria-label={`Labels: ${all}`}>
        {labels.slice(0, 5).map((l) => (
          <span key={l.id} className={cn("size-2 rounded-full ring-1 ring-card", (COLOR_CLASSES[l.color] ?? COLOR_CLASSES.slate).dot)} />
        ))}
      </span>
    );
  }
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-1", className)} aria-label={`Labels: ${all}`} role="list">
      {shown.map((l) => {
        const c = COLOR_CLASSES[l.color] ?? COLOR_CLASSES.slate;
        return (
          <span key={l.id} role="listitem" className={cn(LOZENGE, "max-w-[9rem] gap-1 px-1.5 font-medium", c.soft, c.text)}>
            <span className={cn("size-1.5 shrink-0 rounded-full", c.dot)} aria-hidden />
            <span className="truncate">{l.name}</span>
          </span>
        );
      })}
      {extra > 0 && (
        <span role="listitem" className={cn(LOZENGE, "bg-muted px-1 text-muted-foreground")} title={all}>
          +{extra}
        </span>
      )}
    </span>
  );
}
