"use client";

import { useTransition } from "react";
import { Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { TaskTypeIcon } from "@/components/tasks/type-icon";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { shortDay } from "@/components/projects/dates";
import { setProjectBurndownUnit } from "@/app/actions/effort";
import type { BurndownUnit } from "@/lib/db/schema";
import { formatMinutes, percent, toHours, variance } from "@/lib/effort";
import type { EffortTotals } from "@/lib/effort-data";
import type { EffortReport, GroupRow, VelocityRow } from "@/lib/effort-report";
import { cn } from "@/lib/utils";
import { ProjectSelect, type ProjectOption } from "./project-select";
import { useQueryNav } from "./use-query-nav";

const CYCLE_STATUS = { planned: "Planned", active: "Active", completed: "Completed" } as const;

export function EffortReportView({ report, projects }: { report: EffortReport; projects: ProjectOption[] }) {
  const { set, pending } = useQueryNav();
  const [saving, start] = useTransition();
  const t = report.totals;
  const estimatedLogged = t.logged - t.loggedUnestimated;
  const accuracy = variance(t.estimate, estimatedLogged);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 print:hidden sm:flex-row sm:flex-wrap sm:items-center">
        <ProjectSelect projects={projects} value={report.projectId} onChange={(v) => set({ project: v, cycle: null })} />
        {report.cycles.length > 0 && (
          <Select value={report.cycleId ?? undefined} onValueChange={(v) => set({ cycle: v })}>
            <SelectTrigger className="w-full sm:w-64" aria-label="Sprint">
              <SelectValue placeholder="Choose a sprint" />
            </SelectTrigger>
            <SelectContent>
              {[...report.cycles].reverse().map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <span className="truncate">{c.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.status === "planned" ? `${shortDay(c.startDate, report.today)} – ${shortDay(c.endDate, report.today)}` : CYCLE_STATUS[c.status]}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={report.unit}
          aria-label="Count in"
          onValueChange={(v) => v && set({ unit: v === report.defaultUnit ? null : v })}
        >
          <ToggleGroupItem value="points" className="px-3 text-xs">
            Story points
          </ToggleGroupItem>
          <ToggleGroupItem value="hours" className="px-3 text-xs">
            Hours
          </ToggleGroupItem>
        </ToggleGroup>
        {report.canManage && report.unit !== report.defaultUnit && (
          <Button
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() =>
              start(async () => {
                const res = await setProjectBurndownUnit(report.projectId, report.unit as BurndownUnit);
                if (!res.ok) toast.error(res.error);
                else {
                  toast.success(`This project's burndowns now count ${report.unit === "hours" ? "hours" : "story points"}.`);
                  set({ unit: null });
                }
              })
            }
          >
            Make this the project default
          </Button>
        )}
        {(pending || saving) && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      </div>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label="Done" value={`${t.done} of ${t.tasks}`} hint={t.tasks ? `${Math.round((t.done / t.tasks) * 100)}% of tasks` : "No tasks yet"} />
        <Tile label="Story points" value={`${t.donePoints} of ${t.points}`} hint={!t.tasks ? "No tasks yet" : t.unpointed ? `${t.unpointed} without points` : "All pointed"} />
        <Tile label="Estimated" value={formatMinutes(t.estimate)} hint={!t.tasks ? "No tasks yet" : t.unestimated ? `${t.unestimated} without an estimate` : "All estimated"} />
        <Tile
          label="Logged"
          value={formatMinutes(t.logged)}
          hint={accuracy === null ? "Add estimates to compare" : `${percent(accuracy)} vs estimate`}
          tone={accuracy !== null && accuracy > 0.1 ? "warn" : undefined}
        />
        <Tile label="Remaining" value={formatMinutes(t.remaining)} hint="On estimated, unfinished tasks" />
      </dl>

      {report.burndown ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-lg border bg-card p-4">
            <BurndownChart data={report.burndown} />
          </section>
          <section className="rounded-lg border bg-card p-4">
            <BurndownChart data={report.burndown} mode="up" />
          </section>
        </div>
      ) : (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          Burndown and burnup charts appear once this project has a sprint that has started. Plan one inside a release, from the project&apos;s Backlog.
        </p>
      )}

      {report.velocity.length > 0 && (
        <section className="rounded-lg border bg-card p-4">
          <VelocityChart rows={report.velocity} today={report.today} />
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        <GroupTable
          title="Epics and stories"
          empty="No epics or stories yet. Set a task's type to Epic or Story in its panel, then put work under it."
          rows={report.byEpic}
          showKey
        />
        <GroupTable title="By person" empty="No tasks yet." rows={report.byPerson} />
        <GroupTable title="By type" empty="No tasks yet." rows={report.byType} />
        <Overruns report={report} />
      </div>
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "warn" }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
      <dd className={cn("text-xs text-muted-foreground", tone === "warn" && "text-amber-700 dark:text-amber-400")}>{hint}</dd>
    </div>
  );
}

/** Logged vs estimate as a small bar: full width = the larger of the two. */
function EffortBar({ totals }: { totals: EffortTotals }) {
  const est = totals.estimate;
  const logged = totals.logged - totals.loggedUnestimated;
  const max = Math.max(est, logged, 1);
  const over = est > 0 && logged > est;
  return (
    <div className="relative h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden>
      {est > 0 && <div className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/25" style={{ width: `${(est / max) * 100}%` }} />}
      <div className={cn("absolute inset-y-0 left-0 rounded-full", over ? "bg-amber-500" : "bg-primary")} style={{ width: `${(logged / max) * 100}%` }} />
    </div>
  );
}

function GroupTable({ title, rows, empty, showKey }: { title: string; rows: GroupRow[]; empty: string; showKey?: boolean }) {
  const { open } = useOpenTask();
  return (
    <section className="min-w-0 rounded-lg border bg-card">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>
      ) : (
        // `relative`: keeps the screen-reader-only header inside the scroll box.
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[34rem] text-sm tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-4 py-2 text-left font-medium">
                  Name
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Done
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Points
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Estimate
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Logged
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Left
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  <span className="sr-only">Logged against estimate</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const v = variance(r.totals.estimate, r.totals.logged - r.totals.loggedUnestimated);
                return (
                  <tr key={r.id} className="border-b last:border-0">
                    <th scope="row" className="max-w-56 px-4 py-2 text-left font-normal">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {r.type && <TaskTypeIcon type={r.type} showTask />}
                        {showKey && r.key ? (
                          <button type="button" className="min-w-0 truncate text-left hover:underline" onClick={() => open(r.key!)}>
                            <span className="mr-1.5 font-mono text-xs text-muted-foreground">{r.key}</span>
                            {r.label}
                          </button>
                        ) : (
                          <span className="truncate">{r.label}</span>
                        )}
                      </span>
                    </th>
                    <td className="px-2 py-2 text-right">
                      {r.totals.done}/{r.totals.tasks}
                    </td>
                    <td className="px-2 py-2 text-right">
                      {r.totals.donePoints}/{r.totals.points}
                    </td>
                    <td className="px-2 py-2 text-right">{r.totals.estimate ? formatMinutes(r.totals.estimate) : "–"}</td>
                    <td className="px-2 py-2 text-right">
                      {formatMinutes(r.totals.logged)}
                      {v !== null && r.totals.logged > 0 && (
                        <span className={cn("ml-1 text-xs", v > 0.1 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>{percent(v)}</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">{formatMinutes(r.totals.remaining)}</td>
                    <td className="px-4 py-2">
                      <EffortBar totals={r.totals} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Overruns({ report }: { report: EffortReport }) {
  const { open } = useOpenTask();
  return (
    <section className="min-w-0 rounded-lg border bg-card">
      <h2 className="border-b px-4 py-3 text-sm font-semibold">Took longer than estimated</h2>
      {report.overruns.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">Nothing has gone over its estimate.</p>
      ) : (
        <ul className="divide-y text-sm">
          {report.overruns.map((o) => (
            <li key={o.id} className="flex min-w-0 items-center gap-2 px-4 py-2">
              <TaskTypeIcon type={o.type} showTask />
              <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => open(o.key)}>
                <span className="mr-1.5 font-mono text-xs text-muted-foreground">{o.key}</span>
                {o.title}
              </button>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {formatMinutes(o.logged)} / {formatMinutes(o.estimate)}
              </span>
              <span className="w-12 shrink-0 text-right text-xs font-medium text-amber-700 tabular-nums dark:text-amber-400">{percent(o.ratio)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Points committed vs done per completed cycle, with hours logged. */
function VelocityChart({ rows, today }: { rows: VelocityRow[]; today: string }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.committed, r.done)));
  const avg = rows.reduce((n, r) => n + r.done, 0) / rows.length;
  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <figcaption className="text-[13px] font-semibold">
          Velocity <span className="font-normal text-muted-foreground">· story points per completed sprint</span>
        </figcaption>
        <ul className="flex items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-muted-foreground/25" aria-hidden /> Committed
          </li>
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-primary" aria-hidden /> Done
          </li>
        </ul>
      </div>
      <div className="flex h-40 items-end gap-3 overflow-x-auto border-b pb-px" role="img" aria-label={`Average velocity ${Math.round(avg * 10) / 10} points per sprint`}>
        {rows.map((r) => (
          <div key={r.id} className="flex h-full min-w-14 flex-1 flex-col items-center justify-end gap-1" title={`${r.name}: ${r.done} of ${r.committed} points, ${formatMinutes(r.loggedMinutes)} logged`}>
            <span className="text-[11px] font-medium tabular-nums">{r.done}</span>
            <div className="flex w-full max-w-16 items-end justify-center gap-1" style={{ height: "100%" }}>
              <div className="w-1/2 rounded-t bg-muted-foreground/25" style={{ height: `${(r.committed / max) * 100}%` }} />
              <div className="w-1/2 rounded-t bg-primary" style={{ height: `${(r.done / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-3 overflow-x-auto">
        {rows.map((r) => (
          <div key={r.id} className="min-w-14 flex-1 truncate text-center text-[11px] text-muted-foreground" title={r.name}>
            {r.name}
            <div className="tabular-nums">{toHours(r.loggedMinutes)}h</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Average {Math.round(avg * 10) / 10} points per sprint over the last {rows.length} completed sprint{rows.length === 1 ? "" : "s"}
        {rows.at(-1) ? `, up to ${shortDay(rows.at(-1)!.endDate, today)}` : ""}. The figure under each name is hours logged during it.
      </p>
    </figure>
  );
}
