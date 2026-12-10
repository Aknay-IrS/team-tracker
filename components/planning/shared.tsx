import { LOZENGE } from "@/components/tasks/badges";
import { shortDay } from "@/components/projects/dates";
import type { TaskSize } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export const SIZE_LABEL: Record<TaskSize, string> = { s: "S", m: "M", l: "L" };
export const SIZE_NAME: Record<TaskSize, string> = { s: "Small", m: "Medium", l: "Large" };
export const SIZE_PTS: Record<TaskSize, number> = { s: 1, m: 2, l: 3 };

/** Compact T-shirt size lozenge; a dashed "–" when unsized. */
export function SizeBadge({ size, className }: { size: TaskSize | null; className?: string }) {
  if (!size) {
    return (
      <span
        className={cn(LOZENGE, "w-6 justify-center border border-dashed border-muted-foreground/35 text-muted-foreground", className)}
        title="Not sized (0 points)"
      >
        <span aria-hidden>–</span>
        <span className="sr-only">Not sized</span>
      </span>
    );
  }
  return (
    <span
      className={cn(LOZENGE, "w-6 justify-center bg-muted font-semibold text-foreground/75 ring-1 ring-inset ring-border", className)}
      title={`${SIZE_NAME[size]} (${SIZE_PTS[size]} pt${SIZE_PTS[size] === 1 ? "" : "s"})`}
    >
      <span aria-hidden>{SIZE_LABEL[size]}</span>
      <span className="sr-only">
        Size {SIZE_NAME[size]}, {SIZE_PTS[size]} point{SIZE_PTS[size] === 1 ? "" : "s"}
      </span>
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  label,
  className,
  barClassName,
}: {
  value: number;
  max: number;
  label: string;
  className?: string;
  barClassName?: string;
}) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div
      className={cn("h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]", className)}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuetext={`${value} of ${max} (${pct}%)`}
    >
      <div className={cn("h-full rounded-full bg-primary transition-[width]", barClassName)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** "Dec 14 – Dec 20" (year shown only outside `today`'s year). */
export const dayRange = (start: string, end: string, today: string) => `${shortDay(start, today)} – ${shortDay(end, today)}`;

export const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export const addDayKeys = (k: string, n: number) => {
  const d = new Date(`${k}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const pts = (n: number) => `${n} pt${n === 1 ? "" : "s"}`;
