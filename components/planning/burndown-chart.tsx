"use client";

import { useEffect, useId, useRef, useState } from "react";
import { shortDay } from "@/components/projects/dates";
import type { Burndown } from "@/lib/planning";
import { cn } from "@/lib/utils";
import { addDayKeys, diffDays, plural } from "./shared";

const H = 200;
const PAD = { l: 30, r: 14, t: 18, b: 26 };

function niceStep(max: number) {
  if (max <= 5) return 1;
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * mag >= raw) return m * mag;
  return 10 * mag;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * Burndown (work left per day vs an ideal straight line) or burnup (work done
 * per day vs total scope), in points or hours. Plain SVG.
 */
export function BurndownChart({
  data,
  mode = "down",
  title,
  noun = "sprint",
}: {
  data: Burndown;
  mode?: "down" | "up";
  title?: string;
  /** What the chart covers, for the summary ("sprint has ended"). */
  noun?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [hover, setHover] = useState<number | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const unit = data.unit === "hours" ? "hour" : "point";
  const Unit = data.unit === "hours" ? "Hours" : "Points";
  const up = mode === "up";
  // What the main line shows each day.
  const valueOf = (p: { remaining: number; scope: number }) => (up ? Math.round((p.scope - p.remaining) * 10) / 10 : p.remaining);
  const n = diffDays(data.startDate, data.endDate) + 1;
  const days = Array.from({ length: n }, (_, i) => addDayKeys(data.startDate, i));
  const ideal = (i: number) => (n > 1 ? (up ? data.scope * (i / (n - 1)) : data.scope * (1 - i / (n - 1))) : 0);
  const yMaxRaw = Math.max(1, data.scope, ...data.actual.map((p) => Math.max(p.remaining, p.scope)));
  const step = niceStep(yMaxRaw);
  const yMax = Math.ceil(yMaxRaw / step) * step;
  const ticks = Array.from({ length: yMax / step + 1 }, (_, i) => i * step);

  const plotW = width - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (n > 1 ? (i * plotW) / (n - 1) : plotW / 2);
  const y = (v: number) => PAD.t + plotH - (v / yMax) * plotH;

  const todayIdx = diffDays(data.startDate, data.today);
  const showToday = todayIdx >= 0 && todayIdx < n;
  const labelEvery = Math.ceil(n / Math.max(2, Math.floor(plotW / 44)));

  const last = data.actual.at(-1);
  const lastIdx = data.actual.length - 1;
  const idealNow = lastIdx >= 0 ? ideal(lastIdx) : data.scope;
  // Behind the ideal line: more left (burndown) or less done (burnup).
  const gap = last ? (up ? idealNow - valueOf(last) : last.remaining - idealNow) : 0;
  const daysLeft = diffDays(data.today, data.endDate) + 1;
  const when = daysLeft > 1 ? `${plural(daysLeft, "day")} left` : daysLeft === 1 ? "last day" : `${noun} has ended`;
  const units = (v: number) => `${fmt(v)} ${unit}${fmt(v) === "1" ? "" : "s"}`;
  const summary = last
    ? (up ? `${units(valueOf(last))} done of ${fmt(last.scope)}, ${when}. ` : `${units(last.remaining)} of ${fmt(data.scope)} remaining, ${when}. `) +
      (Math.abs(gap) < 0.5 ? "On track with the ideal line." : gap > 0 ? `${units(gap)} behind the ideal line.` : `${units(-gap)} ahead of the ideal line.`) +
      (data.unestimated ? ` ${plural(data.unestimated, "task")} without an estimate count${data.unestimated === 1 ? "s" : ""} as 0.` : "")
    : `The ${noun} hasn't started yet.`;

  const path = data.actual.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(valueOf(p))}`).join(" ");
  const scopePath = data.actual.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.scope)}`).join(" ");
  const h = hover !== null && hover <= lastIdx ? hover : null;

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * plotW;
    const i = Math.round(n > 1 ? (px / plotW) * (n - 1) : 0);
    setHover(Math.min(Math.max(i, 0), lastIdx));
  }

  return (
    <figure className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <figcaption id={titleId} className="text-[13px] font-semibold">
          {title ?? (up ? "Burnup" : "Burndown")}{" "}
          <span className="font-normal text-muted-foreground">· {up ? `${unit}s done per day` : `remaining ${unit}s per day`}</span>
        </figcaption>
        <ul className="flex items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <svg width="16" height="8" aria-hidden>
              <line x1="0" x2="16" y1="4" y2="4" className="stroke-primary" strokeWidth="2" />
            </svg>
            {up ? "Done" : "Remaining"}
          </li>
          {up && (
            <li className="flex items-center gap-1.5">
              <svg width="16" height="8" aria-hidden>
                <line x1="0" x2="16" y1="4" y2="4" className="stroke-amber-500" strokeWidth="2" />
              </svg>
              Scope
            </li>
          )}
          <li className="flex items-center gap-1.5">
            <svg width="16" height="8" aria-hidden>
              <line x1="0" x2="16" y1="4" y2="4" className="stroke-muted-foreground/60" strokeWidth="1.5" strokeDasharray="3 3" />
            </svg>
            Ideal
          </li>
        </ul>
      </div>
      <div ref={wrap} className="relative">
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descId}
          className="block max-w-full overflow-visible select-none"
        >
          {/* Grid + y axis labels */}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className="stroke-border" strokeWidth={1} />
              <text x={PAD.l - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">
                {t}
              </text>
            </g>
          ))}
          <text
            x={10}
            y={PAD.t + plotH / 2}
            transform={`rotate(-90 10 ${PAD.t + plotH / 2})`}
            textAnchor="middle"
            className="fill-muted-foreground text-[10px]"
          >
            {Unit}
          </text>
          {/* X axis labels */}
          {days.map((d, i) =>
            (i % labelEvery === 0 && n - 1 - i >= Math.max(2, labelEvery)) || i === 0 || i === n - 1 ? (
              <text
                key={d}
                x={x(i)}
                y={H - 8}
                textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
                className="fill-muted-foreground text-[10px] tabular-nums"
              >
                {i === 0 || i === n - 1 ? shortDay(d, data.today) : Number(d.slice(8))}
              </text>
            ) : null,
          )}
          {/* Today marker */}
          {showToday && (
            <g>
              <line
                x1={x(todayIdx)}
                x2={x(todayIdx)}
                y1={PAD.t - 4}
                y2={PAD.t + plotH}
                className="stroke-foreground/35"
                strokeWidth={1}
                strokeDasharray="2 3"
              />
              <text
                x={x(todayIdx)}
                y={PAD.t - 8}
                textAnchor={todayIdx === n - 1 ? "end" : todayIdx === 0 ? "start" : "middle"}
                className="fill-foreground text-[10px] font-medium"
              >
                Today
              </text>
            </g>
          )}
          {/* Ideal */}
          <line
            x1={x(0)}
            y1={y(up ? 0 : data.scope)}
            x2={x(n - 1)}
            y2={y(up ? data.scope : 0)}
            className="stroke-muted-foreground/60"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
          {/* Scope (burnup) */}
          {up && data.actual.length > 1 && (
            <path d={scopePath} fill="none" className="stroke-amber-500" strokeWidth={2} strokeLinejoin="round" />
          )}
          {/* Actual */}
          {data.actual.length > 1 && (
            <path d={path} fill="none" className="stroke-primary" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          )}
          {data.actual.map((p, i) => (
            <circle
              key={p.day}
              cx={x(i)}
              cy={y(valueOf(p))}
              r={i === lastIdx || i === h ? 4 : 2.5}
              className="fill-primary stroke-card"
              strokeWidth={2}
            />
          ))}
          {/* Hover crosshair */}
          {h !== null && (
            <line x1={x(h)} x2={x(h)} y1={PAD.t} y2={PAD.t + plotH} className="stroke-primary/40" strokeWidth={1} />
          )}
          <rect
            x={PAD.l}
            y={PAD.t}
            width={plotW}
            height={plotH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {h !== null && (
          <div
            className={cn(
              "pointer-events-none absolute z-10 min-w-28 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md",
              x(h) > width / 2 && "-translate-x-full",
            )}
            style={{ left: x(h) > width / 2 ? x(h) - 10 : x(h) + 10, top: PAD.t }}
            aria-hidden
          >
            <div className="font-medium">{shortDay(data.actual[h].day, data.today)}</div>
            <div className="flex justify-between gap-3 tabular-nums">
              <span className="text-muted-foreground">{up ? "Done" : "Remaining"}</span>
              {fmt(valueOf(data.actual[h]))}
            </div>
            {up && (
              <div className="flex justify-between gap-3 tabular-nums">
                <span className="text-muted-foreground">Scope</span>
                {fmt(data.actual[h].scope)}
              </div>
            )}
            <div className="flex justify-between gap-3 tabular-nums">
              <span className="text-muted-foreground">Ideal</span>
              {fmt(ideal(h))}
            </div>
          </div>
        )}
      </div>
      <p id={descId} className="text-xs text-muted-foreground">
        {summary}
      </p>
      <details className="group text-xs">
        <summary className="cursor-pointer rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          Day by day
        </summary>
        <table className="mt-2 w-full max-w-sm text-left tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1 font-medium">Day</th>
              <th scope="col" className="py-1 text-right font-medium">{up ? "Done" : "Remaining"}</th>
              {up && <th scope="col" className="py-1 text-right font-medium">Scope</th>}
              <th scope="col" className="py-1 text-right font-medium">Ideal</th>
            </tr>
          </thead>
          <tbody>
            {data.actual.map((p, i) => (
              <tr key={p.day} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-1 font-normal">
                  {shortDay(p.day, data.today)}
                  {p.day === data.today && <span className="text-muted-foreground"> (today)</span>}
                </th>
                <td className="py-1 text-right">{fmt(valueOf(p))}</td>
                {up && <td className="py-1 text-right">{fmt(p.scope)}</td>}
                <td className="py-1 text-right">{fmt(ideal(i))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
