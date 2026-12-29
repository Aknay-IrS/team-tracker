"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2Icon } from "lucide-react";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { addDayKeys, diffDays, plural } from "@/components/planning/shared";
import { shortDay } from "@/components/projects/dates";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { getChartBurndown } from "@/app/actions/charts";
import { countBy, dateOf, fieldLabel, valueOf, type ChartContext, type ChartDef } from "@/lib/chart-model";
import type { TaskView } from "@/lib/data";
import type { Burndown } from "@/lib/planning";
import { cn } from "@/lib/utils";

/** Categorical colours in a fixed order (validated for colour-blind separation); a 6th value and beyond fold into "Other". */
const SERIES = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const OTHER = "color-mix(in oklch, var(--muted-foreground) 45%, transparent)";
const MAX_SERIES = SERIES.length;

type Row = { label: string; count: number; color: string };

/** Top values keep their own colour; the rest are summed into "Other". */
function withColors(rows: { label: string; count: number }[]): Row[] {
  if (rows.length <= MAX_SERIES) return rows.map((r, i) => ({ ...r, color: SERIES[i] }));
  const top = rows.slice(0, MAX_SERIES - 1).map((r, i) => ({ ...r, color: SERIES[i] }));
  const rest = rows.slice(MAX_SERIES - 1).reduce((n, r) => n + r.count, 0);
  return [...top, { label: `Other (${rows.length - MAX_SERIES + 1} values)`, count: rest, color: OTHER }];
}

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

export function ChartBody({
  chart,
  items,
  ctx,
  projectId,
  tz,
  today,
  table,
}: {
  chart: Pick<ChartDef, "type" | "config">;
  /** Items the criteria select. */
  items: TaskView[];
  ctx: ChartContext;
  projectId: string;
  tz: string;
  today: string;
  /** Show the numbers as a table instead of the drawing. */
  table: boolean;
}) {
  if (chart.type === "burndown") return <BurndownBody projectId={projectId} milestone={chart.config.milestone ?? "current"} items={items} />;
  if (!items.length) return <Empty>No items match this chart&apos;s criteria.</Empty>;
  if (chart.type === "pie") return <PieBody items={items} field={chart.config.field ?? "status"} ctx={ctx} table={table} />;
  if (chart.type === "bar") return <BarBody items={items} field={chart.config.field ?? "status"} groupBy={chart.config.groupBy ?? null} ctx={ctx} table={table} />;
  return (
    <GanttBody
      items={items}
      start={chart.config.start ?? "created"}
      end={chart.config.end ?? "due"}
      scale={chart.config.scale ?? "month"}
      ctx={ctx}
      tz={tz}
      today={today}
      table={table}
    />
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed bg-muted/30 px-4 py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/* ─── Pie ─────────────────────────────────────────────────────────────────── */

function PieBody({ items, field, ctx, table }: { items: TaskView[]; field: string; ctx: ChartContext; table: boolean }) {
  const rows = withColors(countBy(items, field, ctx));
  const total = items.length;
  const [hover, setHover] = useState<number | null>(null);
  if (table) return <CountTable rows={rows} total={total} head={fieldLabel(field, ctx)} />;

  const R = 70;
  const C = 80;
  // Each slice starts where the ones before it end (12 o'clock first).
  const before = rows.map((_, i) => rows.slice(0, i).reduce((n, r) => n + r.count, 0));
  const arcs = rows.map((r, i) => {
    const a0 = -Math.PI / 2 + (before[i] / total) * Math.PI * 2;
    const a1 = a0 + (r.count / total) * Math.PI * 2;
    return { ...r, a0, a1 };
  });
  const point = (a: number, rad = R) => [C + rad * Math.cos(a), C + rad * Math.sin(a)] as const;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <svg viewBox="0 0 160 160" className="size-40 shrink-0" role="img" aria-label={`${fieldLabel(field, ctx)}: ${rows.map((r) => `${r.label} ${r.count}`).join(", ")}`}>
        {arcs.map((a, i) => {
          const whole = a.a1 - a.a0 >= Math.PI * 2 - 1e-6;
          const [x0, y0] = point(a.a0);
          const [x1, y1] = point(a.a1);
          const large = a.a1 - a.a0 > Math.PI ? 1 : 0;
          const lift = hover === i ? 4 : 0;
          const mid = (a.a0 + a.a1) / 2;
          return (
            <g
              key={a.label}
              transform={`translate(${lift * Math.cos(mid)} ${lift * Math.sin(mid)})`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className="transition-transform"
            >
              {whole ? (
                <circle cx={C} cy={C} r={R} fill={a.color} />
              ) : (
                // A 2px surface-coloured edge separates the slices.
                <path d={`M${C},${C} L${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} Z`} fill={a.color} stroke="var(--card)" strokeWidth={2} strokeLinejoin="round" />
              )}
              <title>{`${a.label}: ${a.count} (${pct(a.count, total)}%)`}</title>
            </g>
          );
        })}
      </svg>
      <Legend rows={rows} total={total} hover={hover} onHover={setHover} />
    </div>
  );
}

function Legend({ rows, total, hover, onHover }: { rows: Row[]; total: number; hover: number | null; onHover: (i: number | null) => void }) {
  return (
    <ul className="min-w-0 flex-1 space-y-1 text-sm">
      {rows.map((r, i) => (
        <li
          key={r.label}
          onMouseEnter={() => onHover(i)}
          onMouseLeave={() => onHover(null)}
          className={cn("flex items-center gap-2 rounded px-1.5 py-0.5", hover === i && "bg-muted")}
        >
          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: r.color }} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{r.label}</span>
          <span className="tabular-nums">{r.count}</span>
          <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{pct(r.count, total)}%</span>
        </li>
      ))}
    </ul>
  );
}

function CountTable({ rows, total, head }: { rows: { label: string; count: number }[]; total: number; head: string }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          <th className="py-1.5 font-medium">{head}</th>
          <th className="py-1.5 text-right font-medium">Items</th>
          <th className="py-1.5 text-right font-medium">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-b last:border-0">
            <td className="py-1.5">{r.label}</td>
            <td className="py-1.5 text-right tabular-nums">{r.count}</td>
            <td className="py-1.5 text-right text-muted-foreground tabular-nums">{pct(r.count, total)}%</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="text-xs text-muted-foreground">
          <td className="pt-1.5">Total</td>
          <td className="pt-1.5 text-right tabular-nums">{total}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}

/* ─── Bar ─────────────────────────────────────────────────────────────────── */

function BarBody({ items, field, groupBy, ctx, table }: { items: TaskView[]; field: string; groupBy: string | null; ctx: ChartContext; table: boolean }) {
  const bars = countBy(items, field, ctx);
  const groups = groupBy ? withColors(countBy(items, groupBy, ctx)) : null;
  const [hover, setHover] = useState<string | null>(null);
  // Bar value → group label → count (groups beyond the 5th fold into Other).
  const cells = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    if (!groups || !groupBy) return m;
    const own = new Set(groups.filter((g) => g.color !== OTHER).map((g) => g.label));
    const other = groups.find((g) => g.color === OTHER)?.label;
    for (const t of items) {
      const b = valueOf(t, field, ctx);
      let g = valueOf(t, groupBy, ctx);
      if (!own.has(g) && other) g = other;
      const row = m.get(b) ?? new Map<string, number>();
      row.set(g, (row.get(g) ?? 0) + 1);
      m.set(b, row);
    }
    return m;
  }, [items, field, groupBy, groups, ctx]);
  const max = Math.max(1, ...bars.map((b) => b.count));

  if (table) {
    if (!groups) return <CountTable rows={bars} total={items.length} head={fieldLabel(field, ctx)} />;
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">{fieldLabel(field, ctx)}</th>
              {groups.map((g) => (
                <th key={g.label} className="py-1.5 pr-3 text-right font-medium">
                  {g.label}
                </th>
              ))}
              <th className="py-1.5 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.label} className="border-b last:border-0">
                <td className="py-1.5 pr-3">{b.label}</td>
                {groups.map((g) => (
                  <td key={g.label} className="py-1.5 pr-3 text-right tabular-nums">
                    {cells.get(b.label)?.get(g.label) ?? 0}
                  </td>
                ))}
                <td className="py-1.5 text-right font-medium tabular-nums">{b.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups && groups.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label={`Split by ${fieldLabel(groupBy, ctx)}`}>
          {groups.map((g) => (
            <li key={g.label} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px]" style={{ background: g.color }} aria-hidden />
              {g.label}
            </li>
          ))}
        </ul>
      )}
      <ul className="space-y-1.5" role="list" aria-label={`Items by ${fieldLabel(field, ctx)}`}>
        {bars.map((b) => {
          const segs = groups ? groups.map((g) => ({ ...g, count: cells.get(b.label)?.get(g.label) ?? 0 })).filter((s) => s.count) : [{ label: b.label, count: b.count, color: SERIES[0] }];
          return (
            <li key={b.label} className="grid grid-cols-[minmax(6rem,10rem)_1fr_2.5rem] items-center gap-2 text-sm">
              <span className="truncate text-muted-foreground" title={b.label}>
                {b.label}
              </span>
              <div className="flex h-5 items-stretch gap-[2px]" style={{ width: `${(b.count / max) * 100}%` }}>
                {segs.map((s, i) => (
                  <div
                    key={s.label}
                    className={cn(
                      "min-w-[3px] transition-opacity",
                      i === segs.length - 1 && "rounded-r-[4px]",
                      hover && hover !== `${b.label}|${s.label}` && "opacity-60",
                    )}
                    style={{ flexGrow: s.count, flexBasis: 0, background: s.color }}
                    onMouseEnter={() => setHover(`${b.label}|${s.label}`)}
                    onMouseLeave={() => setHover(null)}
                    title={groups ? `${b.label} · ${s.label}: ${s.count}` : `${b.label}: ${s.count}`}
                  />
                ))}
              </div>
              <span className="text-right tabular-nums">{b.count}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ─── Gantt ───────────────────────────────────────────────────────────────── */

const PX_PER_DAY = { week: 26, month: 5, year: 1.1 } as const;
const MAX_ROWS = 150;
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function GanttBody({
  items,
  start,
  end,
  scale,
  ctx,
  tz,
  today,
  table,
}: {
  items: TaskView[];
  start: string;
  end: string;
  scale: "week" | "month" | "year";
  ctx: ChartContext;
  tz: string;
  today: string;
  table: boolean;
}) {
  const { open } = useOpenTask();
  const all = items.map((t) => ({ t, s: dateOf(t, start, ctx, tz), e: dateOf(t, end, ctx, tz) }));
  const dated = all
    .filter((r): r is { t: TaskView; s: string; e: string } => !!r.s && !!r.e && r.e >= r.s)
    .sort((a, b) => a.s.localeCompare(b.s) || a.e.localeCompare(b.e));
  const missing = all.length - dated.length;
  const rows = dated.slice(0, MAX_ROWS);
  const note = [
    missing ? `${plural(missing, "item")} without both dates (or ending before they start) aren't drawn.` : "",
    dated.length > MAX_ROWS ? `Showing the first ${MAX_ROWS} of ${dated.length}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (!rows.length) return <Empty>No item has both a {fieldLabel(start, ctx).toLowerCase()} and a {fieldLabel(end, ctx).toLowerCase()}.</Empty>;

  if (table) {
    return (
      <div className="space-y-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3 font-medium">Item</th>
              <th className="py-1.5 pr-3 font-medium">{fieldLabel(start, ctx)}</th>
              <th className="py-1.5 pr-3 font-medium">{fieldLabel(end, ctx)}</th>
              <th className="py-1.5 text-right font-medium">Days</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, s, e }) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="py-1.5 pr-3">
                  <span className="font-mono text-xs text-muted-foreground">{t.key}</span> {t.title}
                </td>
                <td className="py-1.5 pr-3 tabular-nums">{shortDay(s, today)}</td>
                <td className="py-1.5 pr-3 tabular-nums">{shortDay(e, today)}</td>
                <td className="py-1.5 text-right tabular-nums">{diffDays(s, e) + 1}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    );
  }

  // The time axis: from the scale period holding the first start to the one holding the last end.
  const first = rows.reduce((m, r) => (r.s < m ? r.s : m), rows[0].s);
  const last = rows.reduce((m, r) => (r.e > m ? r.e : m), rows[0].e);
  const from = periodStart(first < today && today < last ? first : first, scale);
  const to = periodEnd(last, scale);
  const days = diffDays(from, to) + 1;
  const px = PX_PER_DAY[scale];
  const width = Math.max(320, Math.round(days * px));
  const x = (d: string) => diffDays(from, d) * px;
  const ticks: { day: string; label: string }[] = [];
  for (let d = from; d <= to; d = nextPeriod(d, scale)) ticks.push({ day: d, label: tickLabel(d, scale) });
  const todayX = today >= from && today <= to ? x(today) : null;
  const ROW = 28;

  return (
    <div className="space-y-2">
      <div className="max-h-[30rem] overflow-auto rounded-md border">
        <div className="grid min-w-max" style={{ gridTemplateColumns: `14rem ${width}px` }}>
          <div className="sticky top-0 left-0 z-30 border-r border-b bg-muted px-2 py-1.5 text-xs font-medium text-muted-foreground">Item</div>
          <div className="sticky top-0 z-20 h-7 border-b bg-muted text-[11px] text-muted-foreground">
            {ticks.map((t) => (
              <span key={t.day} className="absolute top-1.5 border-l pl-1 whitespace-nowrap" style={{ left: x(t.day) }}>
                {t.label}
              </span>
            ))}
          </div>
          {rows.map(({ t, s, e }) => {
            const done = t.status === "done";
            const left = x(s);
            const w = Math.max(4, (diffDays(s, e) + 1) * px);
            return (
              <div key={t.id} className="contents">
                <button
                  type="button"
                  onClick={() => open(t.key)}
                  className="sticky left-0 z-10 flex min-w-0 items-center gap-1.5 border-r border-b bg-card px-2 text-left text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  style={{ height: ROW }}
                  title={`${t.key} ${t.title}`}
                >
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{t.key}</span>
                  <span className="truncate">{t.title}</span>
                </button>
                <div className="relative border-b" style={{ height: ROW }}>
                  {ticks.map((tk) => (
                    <span key={tk.day} className="absolute inset-y-0 border-l border-border/60" style={{ left: x(tk.day) }} aria-hidden />
                  ))}
                  {todayX !== null && <span className="absolute inset-y-0 w-px bg-destructive/70" style={{ left: todayX }} aria-hidden />}
                  <span
                    className={cn("absolute top-1/2 h-3.5 -translate-y-1/2 rounded-[4px]", done && "opacity-50")}
                    style={{ left, width: w, background: SERIES[0] }}
                    title={`${t.key} ${t.title}: ${shortDay(s, today)} – ${shortDay(e, today)} (${plural(diffDays(s, e) + 1, "day")})${done ? ", done" : ""}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Faded bars are done. {todayX !== null && "The red line is today. "}
        {note}
      </p>
    </div>
  );
}

function periodStart(d: string, scale: "week" | "month" | "year") {
  if (scale === "year") return `${d.slice(0, 4)}-01-01`;
  if (scale === "month") return `${d.slice(0, 7)}-01`;
  const wd = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  return addDayKeys(d, -wd);
}
function nextPeriod(d: string, scale: "week" | "month" | "year") {
  if (scale === "week") return addDayKeys(d, 7);
  const dt = new Date(`${d}T00:00:00Z`);
  if (scale === "month") dt.setUTCMonth(dt.getUTCMonth() + 1);
  else dt.setUTCFullYear(dt.getUTCFullYear() + 1);
  return dt.toISOString().slice(0, 10);
}
function periodEnd(d: string, scale: "week" | "month" | "year") {
  return addDayKeys(nextPeriod(periodStart(d, scale), scale), -1);
}
function tickLabel(d: string, scale: "week" | "month" | "year") {
  const m = MONTH[Number(d.slice(5, 7)) - 1];
  if (scale === "year") return d.slice(0, 4);
  if (scale === "month") return d.slice(5, 7) === "01" ? `${m} ${d.slice(0, 4)}` : m;
  return `${m} ${Number(d.slice(8, 10))}`;
}

/* ─── Burndown ────────────────────────────────────────────────────────────── */

function BurndownBody({ projectId, milestone, items }: { projectId: string; milestone: string; items: TaskView[] }) {
  const key = `${milestone}|${items.map((t) => t.id).join(",")}`;
  const [state, setState] = useState<{ key: string; data: Burndown | null; note?: string; error?: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    getChartBurndown(
      projectId,
      milestone,
      items.map((t) => t.id),
    )
      .then((r) => {
        if (cancelled) return;
        setState(r.ok ? { key, data: r.data, note: r.note } : { key, data: null, error: r.error });
      })
      .catch(() => !cancelled && setState({ key, data: null, error: "Couldn't load the burndown." }));
    return () => {
      cancelled = true;
    };
    // `key` covers the milestone and the items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, projectId]);

  if (!state || state.key !== key)
    return (
      <div className="flex h-40 items-center justify-center text-sm text-muted-foreground" aria-busy="true">
        <Loader2Icon className="mr-2 size-4 animate-spin" /> Loading the burndown…
      </div>
    );
  if (state.error) return <Empty>{state.error}</Empty>;
  if (!state.data) return <Empty>{state.note ?? "Nothing to show."}</Empty>;
  return <BurndownChart data={state.data} noun={milestone.startsWith("release:") ? "release" : "sprint"} />;
}
