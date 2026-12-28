import { CircleAlertIcon } from "lucide-react";
import type { CapacityRow, LoadRow } from "@/lib/scrum";
import { cn } from "@/lib/utils";

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Load vs capacity per person in a sprint: estimated hours of their assigned work against the hours they
 * have (working days minus days off, times hours a day). Over capacity is flagged with an icon and words.
 */
export function TeamLoad({ load, capacity }: { load: LoadRow[]; capacity: CapacityRow[] }) {
  const cap = new Map(capacity.map((c) => [c.userId, c.hours]));
  const rows = load.filter((r) => r.items > 0 || (r.userId && cap.has(r.userId)));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.hours, (r.userId && cap.get(r.userId)) || 0)));
  return (
    <figure className="space-y-3 rounded-lg border bg-card p-4" data-testid="team-load">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <figcaption className="text-[13px] font-semibold">
          Load vs capacity <span className="font-normal text-muted-foreground">· estimated hours assigned per person</span>
        </figcaption>
        <ul className="flex items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-[2px] bg-primary" aria-hidden /> Assigned
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-[2px] border border-foreground/40 bg-muted" aria-hidden /> Capacity
          </li>
        </ul>
      </div>
      {!rows.length ? (
        <p className="text-sm text-muted-foreground">No one has work in this sprint yet.</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => {
            const c = r.userId ? cap.get(r.userId) : undefined;
            const over = c !== undefined && r.hours > c;
            return (
              <li key={r.userId ?? "none"} className="grid grid-cols-[8rem_minmax(0,1fr)_8.5rem] items-center gap-3 text-sm">
                <span className="truncate" title={r.name}>
                  {r.name}
                </span>
                <div className="relative h-3" aria-hidden>
                  {c !== undefined && (
                    <div className="absolute inset-y-0 left-0 rounded-[4px] bg-muted ring-1 ring-foreground/20 ring-inset" style={{ width: `${(c / max) * 100}%` }} />
                  )}
                  <div
                    className={cn("absolute top-0.5 bottom-0.5 left-0 rounded-[3px]", over ? "bg-destructive" : "bg-primary")}
                    style={{ width: `${(r.hours / max) * 100}%`, minWidth: r.hours > 0 ? 2 : 0 }}
                    title={`${fmt(r.hours)}h assigned${c !== undefined ? ` of ${fmt(c)}h` : ""}`}
                  />
                </div>
                <span className={cn("flex items-center justify-end gap-1 text-xs tabular-nums", over ? "font-medium text-destructive" : "text-muted-foreground")}>
                  {over && <CircleAlertIcon className="size-3.5" aria-hidden />}
                  {fmt(r.hours)}h{c !== undefined ? ` / ${fmt(c)}h` : ""}
                  {over && <span className="sr-only">, over capacity</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Table</summary>
        <table className="mt-2 w-full max-w-lg text-left tabular-nums">
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-1 font-medium">Person</th>
              <th scope="col" className="py-1 text-right font-medium">Assigned h</th>
              <th scope="col" className="py-1 text-right font-medium">Capacity h</th>
              <th scope="col" className="py-1 text-right font-medium">Points</th>
              <th scope="col" className="py-1 text-right font-medium">Open / items</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.userId ?? "none"} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-1 font-normal">{r.name}</th>
                <td className="py-1 text-right">{fmt(r.hours)}</td>
                <td className="py-1 text-right">{r.userId && cap.has(r.userId) ? fmt(cap.get(r.userId)!) : "—"}</td>
                <td className="py-1 text-right">{fmt(r.points)}</td>
                <td className="py-1 text-right">
                  {r.open} / {r.items}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
