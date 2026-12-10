"use client";

import { useOpenTask } from "@/components/task-panel/use-open-task";
import { cn } from "@/lib/utils";

/** A task row: monospace key + title, opening the task panel. Extra meta sits on the right. */
export function TaskLine({
  taskKey,
  title,
  meta,
  className,
}: {
  taskKey: string;
  title: string;
  meta?: React.ReactNode;
  className?: string;
}) {
  const { open } = useOpenTask();
  return (
    <li className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5", className)}>
      <button
        type="button"
        onClick={() => open(taskKey)}
        className="group flex min-w-[9rem] flex-1 basis-[9rem] items-baseline gap-2 rounded-[4px] py-0.5 text-left text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground group-hover:text-primary">{taskKey}</span>
        <span className="truncate group-hover:underline group-hover:decoration-muted-foreground/40 group-hover:underline-offset-2">
          {title}
        </span>
      </button>
      {meta && <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5">{meta}</span>}
    </li>
  );
}
