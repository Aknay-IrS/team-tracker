import { initialsOf } from "@/components/projects/project-bits";
import { cn } from "@/lib/utils";

export const LOZENGE = "inline-flex h-5 items-center gap-1 rounded-[4px] px-1.5 text-[11px] leading-none font-medium whitespace-nowrap";

export const TONE = {
  neutral: "bg-muted text-muted-foreground ring-1 ring-inset ring-border",
  primary: "bg-primary/10 text-primary",
  danger: "bg-destructive/10 text-destructive",
  warning: "bg-warning/18 text-amber-700 dark:text-warning",
  success: "bg-success/12 text-[color-mix(in_oklch,var(--success)_78%,black)] dark:text-success",
} as const;

export function Lozenge({ tone = "neutral", children, className }: { tone?: keyof typeof TONE; children: React.ReactNode; className?: string }) {
  return <span className={cn(LOZENGE, TONE[tone], className)}>{children}</span>;
}

export function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-semibold text-accent-foreground select-none",
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** Small uppercase group heading inside cards. */
export function GroupLabel({ children, count, className }: { children: React.ReactNode; count?: number; className?: string }) {
  return (
    <h4 className={cn("flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase", className)}>
      {children}
      {count !== undefined && <span className="font-medium tabular-nums text-muted-foreground/70">{count}</span>}
    </h4>
  );
}
