"use client";

import { CircleCheckIcon, HourglassIcon, OctagonAlertIcon } from "lucide-react";
import { TaskKey } from "@/components/tasks/badges";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import type { Impediment } from "@/lib/reports";
import { cn } from "@/lib/utils";

const days = (n: number) => (n === 0 ? "today" : n === 1 ? "1 day" : `${n} days`);

/** The sprint's impediments: blocked items, then items waiting on unfinished work. */
export function ImpedimentsList({ items }: { items: Impediment[] }) {
  const { open } = useOpenTask();
  return (
    <section aria-labelledby="imp-h" className="space-y-2 rounded-lg border bg-card p-4" data-testid="impediments">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="imp-h" className="text-sm font-semibold">
          Impediments
        </h2>
        <span className="text-xs text-muted-foreground">Blocked or waiting on unfinished work</span>
      </div>
      {!items.length ? (
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <CircleCheckIcon className="size-4 text-success" aria-hidden /> Nothing is in the way.
        </p>
      ) : (
        <ul className="divide-y">
          {items.map((i) => {
            const Icon = i.reason === "blocked" ? OctagonAlertIcon : HourglassIcon;
            return (
              <li key={i.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
                <span
                  className={cn(
                    "inline-flex w-24 shrink-0 items-center gap-1 text-xs font-medium",
                    i.reason === "blocked" ? "text-destructive" : "text-[color-mix(in_oklch,var(--warning)_70%,black)] dark:text-warning",
                  )}
                >
                  <Icon className="size-3.5" aria-hidden />
                  {i.reason === "blocked" ? "Blocked" : "Waiting"}
                </span>
                <button type="button" onClick={() => open(i.key)} className="min-w-0 flex-1 text-left hover:underline">
                  <TaskKey value={i.key} className="mr-1.5" />
                  {i.title}
                  {i.waitingOn.length > 0 && (
                    <span className="block text-xs text-muted-foreground">
                      on {i.waitingOn.map((w) => w.key).join(", ")}
                      {i.hiddenWaiting > 0 && ` and ${i.hiddenWaiting} you can't see`}
                    </span>
                  )}
                </button>
                <span className="w-28 shrink-0 text-xs text-muted-foreground">{i.assigneeName ?? "Unassigned"}</span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{days(i.days)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
