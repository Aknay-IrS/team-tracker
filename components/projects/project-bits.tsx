import { UserIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { COLOR_CLASSES, PROJECT_STATUS_LABEL } from "@/lib/constants";
import type { Member } from "@/lib/data";
import type { ProjectStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

const AVATAR_SIZE = {
  sm: "size-6 text-[10px]",
  md: "size-7 text-[11px]",
} as const;

export function MemberStack({
  members,
  max = 4,
  size = "sm",
  className,
}: {
  members: Member[];
  max?: number;
  size?: keyof typeof AVATAR_SIZE;
  className?: string;
}) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <div className={cn("flex items-center -space-x-1.5", className)}>
      {shown.map((m) => (
        <Tooltip key={m.id}>
          <TooltipTrigger asChild>
            <Avatar className={cn("ring-2 ring-card after:hidden", AVATAR_SIZE[size])} aria-label={m.name}>
              <AvatarFallback className="bg-accent text-[length:inherit] font-semibold text-accent-foreground">
                {initialsOf(m.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent>{m.name}</TooltipContent>
        </Tooltip>
      ))}
      {extra > 0 && (
        <Avatar className={cn("ring-2 ring-card after:hidden", AVATAR_SIZE[size])} aria-label={`${extra} more`}>
          <AvatarFallback className="bg-muted text-[length:inherit] font-medium text-muted-foreground tabular-nums">
            +{extra}
          </AvatarFallback>
        </Avatar>
      )}
    </div>
  );
}

/** A single person's initials avatar (with tooltip), or a dashed placeholder when nobody is assigned. */
export function PersonAvatar({ name, className }: { name: string | null; className?: string }) {
  const label = name ? `Assigned to ${name}` : "Unassigned";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {name ? (
          <span
            role="img"
            aria-label={label}
            className={cn(
              "inline-grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[10px] font-semibold text-accent-foreground select-none",
              className,
            )}
          >
            {initialsOf(name)}
          </span>
        ) : (
          <span
            role="img"
            aria-label={label}
            className={cn(
              "inline-grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-muted-foreground/40 text-muted-foreground",
              className,
            )}
          >
            <UserIcon className="size-3" aria-hidden />
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent>{name ?? "Unassigned"}</TooltipContent>
    </Tooltip>
  );
}

const STATUS_STYLE: Record<ProjectStatus, string> = {
  active: "bg-success/12 text-success",
  on_hold: "bg-warning/18 text-amber-700 dark:text-warning",
  completed: "bg-primary/10 text-primary",
  archived: "bg-muted text-muted-foreground",
};

/** Status lozenge: small, square-ish, subtle tint. */
export function ProjectStatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-[4px] px-1.5 text-[11px] leading-none font-medium whitespace-nowrap",
        STATUS_STYLE[status],
        className,
      )}
    >
      {PROJECT_STATUS_LABEL[status]}
    </span>
  );
}

export function ColorDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full", COLOR_CLASSES[color]?.dot ?? "bg-slate-500", className)}
    />
  );
}

/** Small rounded-square colour marker used to identify a project. */
export function ProjectMark({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-3 shrink-0 rounded-[3px]", COLOR_CLASSES[color]?.dot ?? "bg-slate-500", className)}
    />
  );
}

/** "12 days left", "Due today", "3 days overdue" relative to `today` (YYYY-MM-DD in the user's zone). */
export function deadlineLabel(target: string | null, today: string, status: ProjectStatus) {
  if (!target) return null;
  const days = Math.round((Date.parse(`${target}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (status === "completed" || status === "archived") return { text: `Target ${target}`, tone: "muted" as const };
  if (days > 1) return { text: `${days} days left`, tone: days <= 7 ? ("warn" as const) : ("muted" as const) };
  if (days === 1) return { text: "Due tomorrow", tone: "warn" as const };
  if (days === 0) return { text: "Due today", tone: "warn" as const };
  return { text: `${-days} day${days === -1 ? "" : "s"} overdue`, tone: "danger" as const };
}

export const TONE_CLASS = {
  muted: "text-muted-foreground",
  warn: "text-amber-700 dark:text-warning",
  danger: "text-destructive",
};
