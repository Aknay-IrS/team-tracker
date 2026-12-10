import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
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

export function MemberStack({ members, max = 4, className }: { members: Member[]; max?: number; className?: string }) {
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  return (
    <div className={cn("flex -space-x-2", className)}>
      {shown.map((m) => (
        <Tooltip key={m.id}>
          <TooltipTrigger asChild>
            <Avatar className="size-7 ring-2 ring-card">
              <AvatarFallback className="bg-accent text-[10px] font-semibold text-accent-foreground">
                {initialsOf(m.name)}
              </AvatarFallback>
            </Avatar>
          </TooltipTrigger>
          <TooltipContent>{m.name}</TooltipContent>
        </Tooltip>
      ))}
      {extra > 0 && (
        <Avatar className="size-7 ring-2 ring-card">
          <AvatarFallback className="bg-muted text-[10px] font-medium text-muted-foreground">+{extra}</AvatarFallback>
        </Avatar>
      )}
    </div>
  );
}

const STATUS_STYLE: Record<ProjectStatus, string> = {
  active: "bg-success/12 text-success border-success/20",
  on_hold: "bg-warning/15 text-amber-700 dark:text-warning border-warning/25",
  completed: "bg-primary/10 text-primary border-primary/20",
  archived: "bg-muted text-muted-foreground",
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  return (
    <Badge variant="outline" className={cn("font-medium", STATUS_STYLE[status])}>
      {PROJECT_STATUS_LABEL[status]}
    </Badge>
  );
}

export function ColorDot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block size-2.5 shrink-0 rounded-full", COLOR_CLASSES[color]?.dot ?? "bg-slate-500", className)} />;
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
