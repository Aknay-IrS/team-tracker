import Link from "next/link";
import { FlameIcon, HistoryIcon, MapIcon, PackageCheckIcon } from "lucide-react";
import { BurndownChart } from "@/components/planning/burndown-chart";
import { ProgressBar, plural } from "@/components/planning/shared";
import { shortDay } from "@/components/projects/dates";
import type { ReleaseView } from "@/lib/releases";
import type { BurndownUnit } from "@/lib/db/schema";

/** Working days (Monday to Friday) from a to b, both included. Tuleap's timeframes leave out weekends. */
function workingDays(a: string, b: string) {
  if (b < a) return 0;
  let n = 0;
  const end = Date.parse(`${b}T00:00:00Z`);
  for (let t = Date.parse(`${a}T00:00:00Z`); t <= end; t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

const pctOf = (n: number, of: number) => (of > 0 ? Math.min(100, Math.max(0, Math.round((n / of) * 100))) : 0);

/**
 * Tuleap's Project Milestones widget: Roadmap (what's in the backlog, upcoming releases),
 * What's hot (releases in progress: days to go, effort left, their open sprints, burnup),
 * Recently closed (with their initial effort), and how many are in the past.
 */
export function MilestonesWidget({
  projectId,
  releases,
  backlogCount,
  looseSprints,
  unit,
  today,
}: {
  projectId: string;
  releases: ReleaseView[];
  /** Open items in the top backlog. */
  backlogCount: number;
  /** Open sprints that aren't in a release. */
  looseSprints: { id: string; name: string; startDate: string; endDate: string; status: string }[];
  unit: BurndownUnit;
  today: string;
}) {
  const base = `/projects/${projectId}`;
  const effortWord = unit === "hours" ? "hours" : "points";
  const isCurrent = (r: ReleaseView) =>
    r.status === "in_progress" || (r.status === "planned" && !!r.startDate && r.startDate <= today && (!r.releaseDate || today <= r.releaseDate));
  const hot = releases.filter((r) => r.status !== "released" && isCurrent(r));
  const upcoming = releases
    .filter((r) => r.status === "planned" && !isCurrent(r))
    .sort((a, b) => (a.startDate ?? a.releaseDate ?? "9999").localeCompare(b.startDate ?? b.releaseDate ?? "9999"));
  const closed = releases
    .filter((r) => r.status === "released")
    .sort((a, b) => (b.releasedDay ?? "").localeCompare(a.releasedDay ?? ""));
  const recent = closed.slice(0, 3);

  return (
    <div className="space-y-5 text-sm" data-testid="milestones-widget">
      {/* Roadmap */}
      <section aria-labelledby="ms-roadmap" className="space-y-2">
        <h4 id="ms-roadmap" className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <MapIcon className="size-3.5" aria-hidden /> Roadmap
        </h4>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <Link href={`${base}?tab=backlog`} className="hover:text-primary hover:underline">
            <span className="font-semibold tabular-nums">{backlogCount}</span> {backlogCount === 1 ? "item" : "items"} in the backlog
          </Link>
          <span>
            <span className="font-semibold tabular-nums">{upcoming.length}</span> upcoming {upcoming.length === 1 ? "release" : "releases"}
          </span>
        </div>
        {upcoming.length > 0 && (
          <ul className="divide-y rounded-md border">
            {upcoming.slice(0, 4).map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                <Link href={`${base}/releases/${r.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-primary hover:underline">
                  {r.name}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {r.startDate ? shortDay(r.startDate, today) : "No start"} – {r.releaseDate ? shortDay(r.releaseDate, today) : "no date"}
                </span>
                <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{plural(r.counts.items, "item")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* What's hot */}
      <section aria-labelledby="ms-hot" className="space-y-2">
        <h4 id="ms-hot" className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <FlameIcon className="size-3.5" aria-hidden /> What&apos;s hot
        </h4>
        {hot.length === 0 && looseSprints.length === 0 ? (
          <p className="text-muted-foreground">No release or sprint is in progress.</p>
        ) : (
          <ul className="space-y-3">
            {hot.map((r) => {
              const start = r.startDate ?? r.sprints[0]?.startDate ?? null;
              const total = start && r.releaseDate ? workingDays(start, r.releaseDate) : 0;
              const gone = start && r.releaseDate ? workingDays(start, today < r.releaseDate ? today : r.releaseDate) : 0;
              const toGo = Math.max(0, total - gone);
              const usePoints = r.counts.points > 0;
              const initial = usePoints ? r.counts.points : r.counts.items;
              const left = usePoints ? r.counts.points - r.counts.donePoints : r.counts.items - r.counts.done;
              const openSprints = r.sprints.filter((s) => s.status !== "completed" && (s.status === "active" || (s.startDate <= today && today <= s.endDate)));
              return (
                <li key={r.id} className="space-y-3 rounded-md border p-3" data-testid="hot-release">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Link href={`${base}/releases/${r.id}`} className="font-semibold hover:text-primary hover:underline">
                      {r.name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {start ? shortDay(start, today) : "No start"} – {r.releaseDate ? shortDay(r.releaseDate, today) : "no release date"}
                    </span>
                    <Link href={`${base}/releases/${r.id}`} className="ml-auto text-xs text-primary hover:underline">
                      Overview
                    </Link>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Meter
                      label="Days to go"
                      value={total ? `${toGo} of ${total} working days` : "Needs a start and release date"}
                      pct={pctOf(gone, total)}
                      aria={`${pctOf(gone, total)}% of the time gone`}
                    />
                    <Meter
                      label="Remaining effort"
                      value={initial ? `${Math.round(left * 10) / 10} of ${Math.round(initial * 10) / 10} ${usePoints ? effortWord : "items"} left` : "Nothing in it yet"}
                      pct={pctOf(initial - left, initial)}
                      aria={`${pctOf(left, initial)}% of the effort left`}
                    />
                  </div>
                  {openSprints.length > 0 && (
                    <ul className="space-y-1">
                      {openSprints.map((s) => (
                        <SprintRow key={s.id} base={base} sprint={s} today={today} />
                      ))}
                    </ul>
                  )}
                  {r.burnup && <BurndownChart data={r.burnup} mode="up" title={`${r.name} burnup`} noun="release" />}
                </li>
              );
            })}
            {looseSprints.length > 0 && (
              <li className="space-y-1 rounded-md border p-3">
                <p className="text-xs font-medium text-muted-foreground">Sprints not in a release</p>
                <ul className="space-y-1">
                  {looseSprints.map((s) => (
                    <SprintRow key={s.id} base={base} sprint={s} today={today} />
                  ))}
                </ul>
              </li>
            )}
          </ul>
        )}
      </section>

      {/* Recently closed + past */}
      <section aria-labelledby="ms-closed" className="space-y-2">
        <h4 id="ms-closed" className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          <PackageCheckIcon className="size-3.5" aria-hidden /> Recently closed
        </h4>
        {recent.length === 0 ? (
          <p className="text-muted-foreground">No release has shipped yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                <Link href={`${base}/releases/${r.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-primary hover:underline">
                  {r.name}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{r.releasedDay ? `Shipped ${shortDay(r.releasedDay, today)}` : "Shipped"}</span>
                <span className="w-28 shrink-0 text-right text-xs text-muted-foreground tabular-nums" title="Initial effort">
                  {r.counts.points ? `${r.counts.points} ${effortWord === "hours" ? "pts" : "points"}` : plural(r.counts.items, "item")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link href={`${base}?tab=releases`} className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary hover:underline">
          <HistoryIcon className="size-3.5" aria-hidden />
          {plural(closed.length, "past release")}
        </Link>
      </section>
    </div>
  );
}

function Meter({ label, value, pct, aria }: { label: string; value: string; pct: number; aria: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground tabular-nums">{value}</span>
      </div>
      <ProgressBar value={pct} max={100} label={aria} className="h-1.5" />
    </div>
  );
}

function SprintRow({ base, sprint: s, today }: { base: string; sprint: { id: string; name: string; startDate: string; endDate: string }; today: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
      <span className="font-medium">{s.name}</span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {shortDay(s.startDate, today)} – {shortDay(s.endDate, today)}
      </span>
      <span className="ml-auto flex gap-3 text-xs">
        <Link href={`${base}/sprints/${s.id}`} className="text-primary hover:underline">
          Overview
        </Link>
        <Link href={`${base}/sprints/${s.id}?tab=taskboard`} className="text-primary hover:underline">
          Taskboard
        </Link>
      </span>
    </li>
  );
}
