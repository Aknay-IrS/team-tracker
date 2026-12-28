import type { TeamPoints } from "@/lib/scrum";

/** Sequential steps of one hue, light → dark; text stays in text ink. */
const STEPS = ["bg-primary/8", "bg-primary/16", "bg-primary/28", "bg-primary/42", "bg-primary/58"];

/** Heat table: points each person finished in each recent sprint. */
export function TeamPointsTable({ data }: { data: TeamPoints }) {
  if (!data.sprints.length) {
    return (
      <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
        Finish a sprint to see who completed what.
      </p>
    );
  }
  const max = Math.max(1, ...data.people.flatMap((p) => p.points));
  const totals = data.sprints.map((_, i) => data.people.reduce((s, p) => s + p.points[i], 0));
  const step = (v: number) => STEPS[Math.min(STEPS.length - 1, Math.floor((v / max) * (STEPS.length - 1e-9)))];
  return (
    <div className="overflow-x-auto rounded-lg border bg-card" data-testid="team-points">
      <table className="w-full min-w-max text-sm tabular-nums">
        <caption className="px-4 pt-3 pb-2 text-left text-[13px] font-semibold">
          Points done per person <span className="font-normal text-muted-foreground">· last {data.sprints.length} finished sprints</span>
        </caption>
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            <th scope="col" className="px-4 py-2 text-left font-medium">
              Person
            </th>
            {data.sprints.map((s) => (
              <th key={s.id} scope="col" className="px-2 py-2 text-right font-medium">
                {s.name}
              </th>
            ))}
            <th scope="col" className="px-4 py-2 text-right font-medium">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {!data.people.length && (
            <tr>
              <td colSpan={data.sprints.length + 2} className="px-4 py-3 text-muted-foreground">
                No pointed work was finished in these sprints.
              </td>
            </tr>
          )}
          {data.people.map((p) => (
            <tr key={p.userId ?? "none"} className="border-b border-border/60 last:border-0">
              <th scope="row" className="px-4 py-1.5 text-left font-normal">
                {p.name}
              </th>
              {p.points.map((v, i) => (
                <td key={data.sprints[i].id} className="p-0.5 text-right">
                  <span
                    className={`block rounded-[4px] px-2 py-1 ${v ? step(v) : "text-muted-foreground"}`}
                    title={`${p.name}, ${data.sprints[i].name}: ${v} points`}
                  >
                    {v || "·"}
                  </span>
                </td>
              ))}
              <td className="px-4 py-1.5 text-right font-medium">{p.total}</td>
            </tr>
          ))}
        </tbody>
        {data.people.length > 0 && (
          <tfoot>
            <tr className="border-t text-xs text-muted-foreground">
              <th scope="row" className="px-4 py-2 text-left font-medium">
                Team
              </th>
              {totals.map((t, i) => (
                <td key={data.sprints[i].id} className="px-2 py-2 text-right font-medium">
                  {t}
                </td>
              ))}
              <td className="px-4 py-2 text-right font-medium">{totals.reduce((s, t) => s + t, 0)}</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
