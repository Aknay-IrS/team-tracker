"use client";

import { useState } from "react";
import Link from "next/link";
import { PackageIcon } from "lucide-react";
import { DeadlineBadge, forecastSentence } from "@/components/planning/deadline-forecast";
import { shortDay } from "@/components/projects/dates";
import type { PortfolioRow } from "@/lib/releases";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const t = (d: string) => Date.parse(`${d}T00:00:00Z`);
const add = (d: string, n: number) => new Date(t(d) + n * DAY).toISOString().slice(0, 10);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

type Tip = { x: number; y: number; title: string; lines: string[] } | null;

/**
 * Every project on one time axis: the project's span (start → target date), its releases as bars below it,
 * its sprints as ticks, a forecast extension when the work runs past the date, and a Today line.
 */
export function PortfolioTimeline({ rows, today }: { rows: PortfolioRow[]; today: string }) {
  const [tip, setTip] = useState<Tip>(null);
  const dates = rows.flatMap((r) => [
    r.start,
    r.target,
    // A forecast widens the range only when it runs past a date that is set.
    r.target ? r.forecast.finishBy : null,
    ...r.releases.flatMap((x) => [x.start, x.end, x.end ? (x.forecast?.finishBy ?? null) : null]),
    ...r.sprints.flatMap((s) => [s.start, s.end]),
  ]).filter((d): d is string => Boolean(d));
  let from = [add(today, -30), ...dates].sort()[0];
  let to = [add(today, 60), ...dates].sort().at(-1)!;
  if (from < add(today, -365)) from = add(today, -365);
  if (to > add(today, 540)) to = add(today, 540);
  // Whole months.
  from = `${from.slice(0, 7)}-01`;
  const end = new Date(t(to));
  to = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  const span = t(to) - t(from);
  const pct = (d: string) => Math.min(100, Math.max(0, ((t(d) - t(from)) / span) * 100));
  const months: string[] = [];
  for (let d = from; d < to; ) {
    months.push(d);
    const x = new Date(t(d));
    d = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  }
  const labelEvery = Math.ceil(months.length / 12);
  const todayPct = pct(today);

  const show = (e: React.MouseEvent, title: string, lines: string[]) => {
    const box = (e.currentTarget.closest("[data-chart]") as HTMLElement).getBoundingClientRect();
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, title, lines });
  };
  const bar = (start: string | null, finish: string | null) => {
    const s = start ?? finish;
    const f = finish ?? start;
    if (!s || !f) return null;
    const l = pct(s);
    return { left: `${l}%`, width: `${Math.max(0.6, pct(f) - l)}%` };
  };

  if (!rows.length) return <p className="text-sm text-muted-foreground">No projects to show.</p>;

  return (
    <div className="space-y-3">
      <ul className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground" aria-label="Legend">
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[3px] bg-foreground/45" aria-hidden /> Project: start to target date (or today)
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2 w-4 rounded-[3px] border border-foreground/40 bg-muted" aria-hidden /> Release
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[3px] border border-dashed border-destructive" aria-hidden /> Forecast past the date
        </li>
        <li className="flex items-center gap-1.5">
          <span className="h-2.5 w-0.5 bg-foreground/50" aria-hidden /> Sprint
        </li>
      </ul>
      <div className="relative overflow-x-auto rounded-lg border bg-card" data-chart onMouseLeave={() => setTip(null)}>
        <div className="min-w-[48rem]">
          {/* Month axis */}
          <div className="grid grid-cols-[15rem_minmax(0,1fr)] border-b text-[10px] text-muted-foreground">
            <div className="px-3 py-1.5 text-xs font-medium">Project</div>
            <div className="relative h-7">
              {months.map((m, i) => (
                <div key={m} className="absolute inset-y-0 border-l border-border/70" style={{ left: `${pct(m)}%` }}>
                  {i % labelEvery === 0 && (
                    <span className="absolute top-1.5 left-1 whitespace-nowrap tabular-nums">
                      {MONTHS[Number(m.slice(5, 7)) - 1]}
                      {(m.slice(5, 7) === "01" || i === 0) && ` ${m.slice(0, 4)}`}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
          {rows.map((r) => {
            // No target date: the bar runs to today or the last sprint, whichever is later.
            const lastSprint = r.sprints.reduce<string>((m, x) => (x.end > m ? x.end : m), today);
            const pBar = bar(r.start, r.target ?? lastSprint);
            const late = r.target && r.forecast.finishBy && r.forecast.finishBy > r.target ? bar(r.target, r.forecast.finishBy) : null;
            return (
              <div key={r.id} className="border-b last:border-b-0" data-testid="portfolio-project">
                <div className="grid grid-cols-[15rem_minmax(0,1fr)] items-center">
                  <div className="flex min-w-0 items-center gap-2 px-3 py-2">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />
                    <Link href={`/projects/${r.id}`} className="min-w-0 truncate text-sm font-medium hover:underline" title={r.name}>
                      {r.name}
                    </Link>
                    <DeadlineBadge f={r.forecast} className="ml-auto" />
                  </div>
                  <div className="relative h-9">
                    <Grid months={months} pct={pct} todayPct={todayPct} />
                    {pBar && (
                      <div
                        className="absolute top-2.5 h-4 rounded-[4px] opacity-80"
                        style={{ ...pBar, background: r.color }}
                        onMouseMove={(e) =>
                          show(e, r.name, [
                            `${shortDay(r.start, today)} → ${r.target ? shortDay(r.target, today) : "no target date"}`,
                            forecastSentence(r.forecast, today),
                          ])
                        }
                      />
                    )}
                    {late && (
                      <div
                        className="absolute top-2.5 h-4 rounded-[4px] border-2 border-dashed border-destructive"
                        style={late}
                        onMouseMove={(e) => show(e, `${r.name}: forecast`, [forecastSentence(r.forecast, today)])}
                      />
                    )}
                    {r.sprints.map((s) => (
                      <div
                        key={s.id}
                        className={cn("absolute bottom-0.5 h-1.5 rounded-[2px]", s.cancelled ? "bg-muted-foreground/30" : s.status === "active" ? "bg-primary" : "bg-foreground/45")}
                        style={{ left: `${pct(s.start)}%`, width: `max(3px, calc(${pct(s.end) - pct(s.start)}% - 2px))` }}
                        onMouseMove={(e) =>
                          show(e, s.name, [
                            `${shortDay(s.start, today)} → ${shortDay(s.end, today)}`,
                            s.cancelled ? "Cancelled" : s.status === "active" ? "Running" : s.status === "completed" ? "Completed" : "Planned",
                          ])
                        }
                      />
                    ))}
                  </div>
                </div>
                {r.releases.map((x) => {
                  const b = bar(x.start, x.releasedDay ?? x.end);
                  const rLate = x.forecast && x.end && x.forecast.finishBy && x.forecast.finishBy > x.end ? bar(x.end, x.forecast.finishBy) : null;
                  return (
                    <div key={x.id} className="grid grid-cols-[15rem_minmax(0,1fr)] items-center" data-testid="portfolio-release">
                      <div className="flex min-w-0 items-center gap-1.5 py-1 pr-3 pl-7 text-xs">
                        <PackageIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <Link href={`/projects/${r.id}/releases/${x.id}?tab=overview`} className="min-w-0 truncate hover:underline" title={x.name}>
                          {x.name}
                        </Link>
                        {x.forecast ? (
                          <DeadlineBadge f={x.forecast} className="ml-auto" />
                        ) : (
                          <span className="ml-auto text-[11px] text-muted-foreground">Released</span>
                        )}
                      </div>
                      <div className="relative h-6">
                        <Grid months={months} pct={pct} todayPct={todayPct} />
                        {b && (
                          <div
                            className={cn("absolute top-1.5 h-3 rounded-[4px] border border-foreground/30", x.status === "released" ? "bg-muted-foreground/25" : "bg-muted")}
                            style={b}
                            onMouseMove={(e) =>
                              show(e, x.name, [
                                `${x.start ? shortDay(x.start, today) : "No start"} → ${x.end ? shortDay(x.end, today) : "no date"}`,
                                x.forecast ? forecastSentence(x.forecast, today) : `Released ${x.releasedDay ? shortDay(x.releasedDay, today) : ""}`,
                              ])
                            }
                          />
                        )}
                        {rLate && (
                          <div
                            className="absolute top-1.5 h-3 rounded-[4px] border-2 border-dashed border-destructive"
                            style={rLate}
                            onMouseMove={(e) => show(e, `${x.name}: forecast`, [forecastSentence(x.forecast!, today)])}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        {/* Today label */}
        <div className="pointer-events-none absolute top-0 grid w-full min-w-[48rem] grid-cols-[15rem_minmax(0,1fr)]" aria-hidden>
          <div />
          <div className="relative">
            <span className="absolute -translate-x-1/2 rounded-sm bg-foreground px-1 text-[10px] font-medium text-background" style={{ left: `${todayPct}%`, top: 16 }}>
              Today
            </span>
          </div>
        </div>
        {tip && (
          <div
            className="pointer-events-none absolute z-20 max-w-72 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: tip.x + 12, top: tip.y + 12 }}
            role="status"
          >
            <div className="font-medium">{tip.title}</div>
            {tip.lines.map((l, i) => (
              <div key={i} className="text-muted-foreground">
                {l}
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Table</summary>
        <table className="mt-2 w-full max-w-3xl text-left tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1 font-medium">Project / release</th>
              <th scope="col" className="py-1 font-medium">Start</th>
              <th scope="col" className="py-1 font-medium">Due</th>
              <th scope="col" className="py-1 font-medium">Forecast</th>
              <th scope="col" className="py-1 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((r) => [
              <tr key={r.id} className="border-b border-border/60">
                <th scope="row" className="py-1 font-medium">{r.name}</th>
                <td className="py-1">{shortDay(r.start, today)}</td>
                <td className="py-1">{r.target ? shortDay(r.target, today) : "—"}</td>
                <td className="py-1">{r.forecast.finishBy ? shortDay(r.forecast.finishBy, today) : "—"}</td>
                <td className="py-1"><DeadlineBadge f={r.forecast} /></td>
              </tr>,
              ...r.releases.map((x) => (
                <tr key={x.id} className="border-b border-border/60">
                  <th scope="row" className="py-1 pl-4 font-normal">{x.name}</th>
                  <td className="py-1">{x.start ? shortDay(x.start, today) : "—"}</td>
                  <td className="py-1">{x.end ? shortDay(x.end, today) : "—"}</td>
                  <td className="py-1">{x.forecast?.finishBy ? shortDay(x.forecast.finishBy, today) : "—"}</td>
                  <td className="py-1">{x.forecast ? <DeadlineBadge f={x.forecast} /> : "Released"}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function Grid({ months, pct, todayPct }: { months: string[]; pct: (d: string) => number; todayPct: number }) {
  return (
    <>
      {months.map((m) => (
        <div key={m} className="absolute inset-y-0 border-l border-border/50" style={{ left: `${pct(m)}%` }} aria-hidden />
      ))}
      <div className="absolute inset-y-0 border-l-2 border-foreground/50" style={{ left: `${todayPct}%` }} aria-hidden />
    </>
  );
}
