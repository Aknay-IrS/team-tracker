"use client";

import { useEffect, useId, useRef, useState } from "react";
import { shortDay } from "@/components/projects/dates";
import type { ProjectFlow } from "@/lib/scrum";
import { cn } from "@/lib/utils";

const H = 200;
const PAD = { l: 30, r: 12, t: 12, b: 24 };
// Bottom to top: done, blocked, in progress, to do.
const BANDS = [
  { key: "done", label: "Done", fill: "fill-emerald-500/70", swatch: "bg-emerald-500/70" },
  { key: "blocked", label: "Blocked", fill: "fill-rose-500/70", swatch: "bg-rose-500/70" },
  { key: "in_progress", label: "In progress", fill: "fill-sky-500/70", swatch: "bg-sky-500/70" },
  { key: "todo", label: "To do", fill: "fill-slate-400/50", swatch: "bg-slate-400/50" },
] as const;

/** Cumulative flow (items per status each day, stacked) and a "when will the backlog be done" forecast. */
export function FlowAndForecast({ data, today }: { data: ProjectFlow; today: string }) {
  const f = data.forecast;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section className="min-w-0 rounded-lg border bg-card p-4">
        <FlowChart flow={data.flow} today={today} />
      </section>
      <section className="rounded-lg border bg-card p-4" aria-labelledby="forecast-h">
        <h3 id="forecast-h" className="text-[13px] font-semibold">
          Forecast
        </h3>
        <dl className="mt-3 space-y-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Open work</dt>
            <dd className="font-semibold tabular-nums">
              {f.remainingPoints} points
              {f.unpointed > 0 && <span className="font-normal text-muted-foreground"> + {f.unpointed} without points</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Velocity</dt>
            <dd className="font-semibold tabular-nums">{f.avgVelocity === null ? "Not known yet" : `${f.avgVelocity} points per sprint`}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">At this pace</dt>
            <dd className="font-semibold tabular-nums">
              {f.sprintsLeft === null
                ? "Finish a sprint to get a forecast"
                : f.sprintsLeft === 0
                  ? "Nothing left"
                  : `${f.sprintsLeft} more sprint${f.sprintsLeft === 1 ? "" : "s"}${f.finishBy ? `, around ${shortDay(f.finishBy, today)}` : ""}`}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">
          Uses the average of the last 3 finished sprints ({f.sprintDays}-day sprints). Items without points aren&apos;t counted, so point them for a better forecast.
        </p>
      </section>
    </div>
  );
}

function FlowChart({ flow, today }: { flow: ProjectFlow["flow"]; today: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = flow.length;
  const totals = flow.map((d) => d.todo + d.in_progress + d.blocked + d.done);
  const yMax = Math.max(1, ...totals);
  const plotW = width - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n > 1 ? (i * plotW) / (n - 1) : plotW / 2);
  const y = (v: number) => PAD.t + plotH - (v / yMax) * plotH;

  const paths = BANDS.map((b, bi) => {
    const below = (d: (typeof flow)[number]) => BANDS.slice(0, bi).reduce((s, x) => s + d[x.key], 0);
    const top = flow.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(below(d) + d[b.key])}`).join(" ");
    const bottom = [...flow]
      .map((d, i) => ({ d, i }))
      .reverse()
      .map(({ d, i }) => `L${x(i)},${y(below(d))}`)
      .join(" ");
    return { ...b, d: `${top} ${bottom} Z` };
  });
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(plotW / 56)));
  const h = hover !== null ? flow[hover] : null;
  const last = flow.at(-1);

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <figcaption id={titleId} className="text-[13px] font-semibold">
          Cumulative flow <span className="font-normal text-muted-foreground">· items in each status, last {n} days</span>
        </figcaption>
        <ul className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
          {[...BANDS].reverse().map((b) => (
            <li key={b.key} className="flex items-center gap-1.5">
              <span className={cn("size-2.5 rounded-sm", b.swatch)} aria-hidden />
              {b.label}
            </li>
          ))}
        </ul>
      </div>
      <div ref={wrap} className="relative">
        <svg
          width={width}
          height={H}
          role="img"
          aria-labelledby={titleId}
          aria-describedby={`${titleId}-d`}
          className="block max-w-full"
          onPointerLeave={() => setHover(null)}
        >
          <desc id={`${titleId}-d`}>
            {last ? `Today: ${last.todo} to do, ${last.in_progress} in progress, ${last.blocked} blocked, ${last.done} done.` : "No data."}
          </desc>
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={width - PAD.r} y1={y(yMax * t)} y2={y(yMax * t)} className="stroke-border" strokeDasharray={t ? "3 3" : undefined} />
              <text x={PAD.l - 6} y={y(yMax * t) + 3} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {Math.round(yMax * t)}
              </text>
            </g>
          ))}
          {paths.map((p) => (
            <path key={p.key} d={p.d} className={p.fill} />
          ))}
          {flow.map((d, i) =>
            i % labelEvery === 0 || i === n - 1 ? (
              <text key={d.day} x={x(i)} y={H - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} className="fill-muted-foreground text-[10px]">
                {shortDay(d.day, today)}
              </text>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={PAD.t + plotH} className="stroke-foreground/40" />}
          <rect
            x={PAD.l}
            y={PAD.t}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const i = Math.round(n > 1 ? ((e.clientX - box.left) / box.width) * (n - 1) : 0);
              setHover(Math.min(Math.max(i, 0), n - 1));
            }}
          />
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-1 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
            style={{ left: Math.min(Math.max(x(hover) - 70, 0), width - 150) }}
          >
            <p className="font-medium">{shortDay(h.day, today)}</p>
            <p className="text-muted-foreground tabular-nums">
              {h.todo} to do · {h.in_progress} in progress · {h.blocked} blocked · {h.done} done
            </p>
          </div>
        )}
      </div>
    </figure>
  );
}
