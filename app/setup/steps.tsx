import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const SETUP_STEPS = ["Site address", "Admin account", "Email", "Back up key"] as const;

/** Progress across the four setup steps (0-based `current`). */
export function SetupSteps({ current }: { current: number }) {
  return (
    <ol className="mb-8 grid grid-cols-4 gap-2" aria-label="Setup progress">
      {SETUP_STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="space-y-2" aria-current={active ? "step" : undefined}>
            <div className={cn("h-1 rounded-full bg-border", (done || active) && "bg-primary")} />
            <p className={cn("flex items-center gap-1 text-xs text-muted-foreground", active && "font-medium text-foreground")}>
              {done && <CheckIcon className="size-3 text-primary" aria-hidden />}
              <span className="truncate">{label}</span>
              {done && <span className="sr-only"> (done)</span>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
