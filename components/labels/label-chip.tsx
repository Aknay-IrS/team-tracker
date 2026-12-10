import { XIcon } from "lucide-react";
import { COLOR_CLASSES } from "@/lib/constants";
import { LOZENGE } from "@/components/tasks/badges";
import { cn } from "@/lib/utils";

/** Colour dot classes for a label colour (one of PROJECT_COLORS; falls back to slate). */
export const labelDot = (color: string) => (COLOR_CLASSES[color] ?? COLOR_CLASSES.slate).dot;

/**
 * A label lozenge (tinted by its colour). Pass `onRemove` to show a small
 * remove button. Safe in server and client components when `onRemove` is omitted.
 */
export function LabelChip({
  name,
  color,
  onRemove,
  disabled,
  className,
}: {
  name: string;
  color: string;
  onRemove?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const c = COLOR_CLASSES[color] ?? COLOR_CLASSES.slate;
  return (
    <span className={cn(LOZENGE, c.soft, c.text, "max-w-[14rem]", onRemove && "pr-0.5", className)} title={name}>
      <span className={cn("size-1.5 shrink-0 rounded-full", c.dot)} aria-hidden />
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={disabled}
          aria-label={`Remove label ${name}`}
          className="ml-0.5 grid size-4 place-items-center rounded-[3px] opacity-70 outline-none hover:bg-foreground/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none"
        >
          <XIcon className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Compact list of label chips for cards and rows; unknown ids are skipped. */
export function LabelChips({
  ids,
  labels,
  max = 3,
  className,
}: {
  ids: string[];
  labels: { id: string; name: string; color: string }[];
  max?: number;
  className?: string;
}) {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const list = ids.map((id) => byId.get(id)).filter((l): l is NonNullable<typeof l> => Boolean(l));
  if (!list.length) return null;
  const shown = list.slice(0, max);
  const extra = list.length - shown.length;
  return (
    <span className={cn("inline-flex min-w-0 flex-wrap items-center gap-1", className)}>
      {shown.map((l) => (
        <LabelChip key={l.id} name={l.name} color={l.color} />
      ))}
      {extra > 0 && (
        <span className={cn(LOZENGE, "bg-muted text-muted-foreground")} title={list.slice(max).map((l) => l.name).join(", ")}>
          +{extra}
        </span>
      )}
    </span>
  );
}
