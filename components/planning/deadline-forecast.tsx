import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, CircleHelpIcon, CircleXIcon, type LucideIcon } from "lucide-react";
import { shortDay } from "@/components/projects/dates";
import type { DeadlineStatus, TimelineForecast } from "@/lib/timeline";
import { cn } from "@/lib/utils";

const GOOD = "bg-success/12 text-[color-mix(in_oklch,var(--success)_72%,black)] dark:text-success";
const WARN = "bg-warning/18 text-[color-mix(in_oklch,var(--warning)_62%,black)] dark:text-warning";

export const DEADLINE_STYLE: Record<DeadlineStatus, { label: string; icon: LucideIcon; cls: string }> = {
  done: { label: "Done", icon: CircleCheckIcon, cls: GOOD },
  on_track: { label: "On track", icon: CircleCheckIcon, cls: GOOD },
  at_risk: { label: "At risk", icon: CircleAlertIcon, cls: WARN },
  late: { label: "Late", icon: CircleXIcon, cls: "bg-destructive/12 text-destructive" },
  unknown: { label: "No forecast yet", icon: CircleHelpIcon, cls: "bg-muted text-muted-foreground" },
  no_deadline: { label: "No date set", icon: CircleDashedIcon, cls: "bg-muted text-muted-foreground" },
};

/** Icon + label lozenge: never colour alone. */
export function DeadlineBadge({ f, className }: { f: TimelineForecast; className?: string }) {
  const s = DEADLINE_STYLE[f.status];
  const Icon = s.icon;
  return (
    <span
      className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-[4px] px-1.5 text-[11px] font-medium", s.cls, className)}
      title={forecastSentence(f)}
      data-testid="deadline-status"
      data-status={f.status}
    >
      <Icon className="size-3" aria-hidden />
      {s.label}
    </span>
  );
}

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** One plain sentence: when, against which date. */
export function forecastSentence(f: TimelineForecast, today?: string): string {
  const d = (k: string) => shortDay(k, today);
  if (f.status === "done") return "All work is done.";
  if (f.status === "unknown") {
    if (f.remaining <= 0) return `${f.unpointed} open item${f.unpointed === 1 ? " has" : "s have"} no points, so there is nothing to forecast.`;
    return "Finish a sprint to learn the team's pace; the forecast appears after that.";
  }
  const when = f.finishBy ? `around ${d(f.finishBy)}` : "at an unknown date";
  const pace = f.avgVelocity ? ` at ${f.avgVelocity} points a sprint` : "";
  if (f.status === "no_deadline") return `Should be done ${when}${pace}. Set a date to compare against.`;
  if (f.deadline && f.deadline < (today ?? f.deadline)) return `The date (${d(f.deadline)}) has passed with ${f.remaining} points open.`;
  if (f.status === "late") return `Should be done ${when}${pace}: ${days(f.slipDays ?? 0)} after ${d(f.deadline!)}.`;
  if (f.status === "at_risk") return `Should be done ${when}${pace}, just before ${d(f.deadline!)}.`;
  return `Should be done ${when}${pace}, ${days(-(f.slipDays ?? 0))} before ${d(f.deadline!)}.`;
}

/** Card: status, the forecast sentence, and the numbers behind it. */
export function ForecastPanel({ f, today, title = "Forecast" }: { f: TimelineForecast; today: string; title?: string }) {
  return (
    <section className="space-y-2 rounded-lg border bg-card p-4" aria-label={title} data-testid="forecast-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        <DeadlineBadge f={f} />
      </div>
      <p className="text-sm">{forecastSentence(f, today)}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Open work</dt>
          <dd className="font-medium tabular-nums">
            {f.remaining} pts{f.unpointed > 0 && <span className="text-muted-foreground"> + {f.unpointed} unpointed</span>}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Pace</dt>
          <dd className="font-medium tabular-nums">{f.avgVelocity === null ? "Not known" : `${f.avgVelocity} pts / sprint`}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Forecast</dt>
          <dd className="font-medium tabular-nums">
            {f.finishBy ? shortDay(f.finishBy, today) : "—"}
            {f.sprintsLeft ? <span className="text-muted-foreground"> ({f.sprintsLeft} sprint{f.sprintsLeft === 1 ? "" : "s"})</span> : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Due</dt>
          <dd className="font-medium tabular-nums">{f.deadline ? shortDay(f.deadline, today) : "No date"}</dd>
        </div>
      </dl>
      <p className="text-[11px] text-muted-foreground">
        Pace is the average of the last 3 finished sprints ({f.sprintDays}-day sprints). Unpointed items aren&apos;t counted.
      </p>
    </section>
  );
}
