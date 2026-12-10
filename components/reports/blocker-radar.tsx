import { RadarIcon, ShieldCheckIcon } from "lucide-react";
import type { RadarItem } from "@/lib/reports";
import { TaskLine } from "./task-line";
import { Lozenge } from "./bits";

/** Strip at the top of the stand-up: tasks blocked or overdue for 2+ days. */
export function BlockerRadar({ items }: { items: RadarItem[] }) {
  if (!items.length) {
    return (
      <section aria-label="Blocker radar" className="flex items-center gap-2.5 rounded-lg border bg-card px-4 py-3 text-sm">
        <ShieldCheckIcon className="size-4 text-success" aria-hidden />
        <span className="font-medium">Blocker radar is clear.</span>
        <span className="text-muted-foreground">Nothing has been blocked or overdue for 2+ days.</span>
      </section>
    );
  }
  return (
    <section aria-labelledby="radar-title" className="overflow-hidden rounded-lg border border-destructive/25 bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-destructive/15 bg-destructive/[0.04] px-4 py-2.5">
        <h2 id="radar-title" className="flex items-center gap-2 text-sm font-semibold">
          <RadarIcon className="size-4 text-destructive" aria-hidden />
          Blocker radar
        </h2>
        <p className="text-xs text-muted-foreground tabular-nums">
          {items.length} task{items.length === 1 ? "" : "s"} stuck for 2+ days
        </p>
      </div>
      <ul className="max-h-72 divide-y overflow-y-auto">
        {items.map((r) => (
          <TaskLine
            key={r.task.id}
            taskKey={r.task.key}
            title={r.task.title}
            className="flex-wrap px-4 py-2 sm:flex-nowrap"
            meta={
              <>
                <span className="hidden max-w-40 truncate text-xs text-muted-foreground md:inline" title={r.task.projectName ?? "Personal"}>
                  {r.task.projectName ?? "Personal"}
                </span>
                <span className="max-w-36 truncate text-xs text-muted-foreground">
                  {r.assigneeName ?? "Unassigned"}
                  {r.ownerName && r.ownerName !== r.assigneeName ? <span className="text-muted-foreground/70"> · owner {r.ownerName}</span> : null}
                </span>
                {r.alsoOverdue && <Lozenge tone="warning">Overdue</Lozenge>}
                <Lozenge tone={r.reason === "blocked" ? "danger" : "warning"}>
                  {r.reason === "blocked" ? "Blocked" : "Overdue"} {r.days}d
                </Lozenge>
              </>
            }
          />
        ))}
      </ul>
    </section>
  );
}
