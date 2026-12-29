"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { BugIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/page-header";
import { TaskDialog, type ProjectOption } from "@/components/tasks/task-dialog";
import { TaskList } from "@/components/tasks/task-list";
import type { Member, TaskView } from "@/lib/data";
import type { ReleaseName } from "@/lib/work-items";
import { RendererTabs, type ChartsProps } from "@/components/charts/renderer-tabs";
import { TrackerCharts } from "@/components/charts/tracker-charts";
import { cn } from "@/lib/utils";

type Show = "open" | "fixed" | "all";
const ANY = "__any";
const NONE = "__none";

export function BugsView({
  bugs,
  releases,
  releaseOf,
  projectId,
  projects,
  members,
  today,
  charts,
}: {
  /** The Charts view's data (Tuleap: the report's Charts renderer). */
  charts?: ChartsProps;
  bugs: TaskView[];
  releases: ReleaseName[];
  /** Bug id → release id it ships in (own or inherited). */
  releaseOf: Record<string, string | null>;
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
  today: string;
}) {
  const [show, setShow] = useState<Show>("open");
  const [release, setRelease] = useState<string>(ANY);
  const params = useSearchParams();
  const [view, setView] = useState<"list" | "charts">(params.get("view") === "charts" && charts ? "charts" : "list");

  const report = (
    <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType="bug">
      <Button size="sm" variant="outline">
        <PlusIcon /> Report a bug
      </Button>
    </TaskDialog>
  );

  if (!bugs.length) {
    return (
      <EmptyState
        icon={BugIcon}
        title="No bugs"
        description="Bugs reported in this project show up here, with what's open, what's fixed and which release they're in."
        action={report}
      />
    );
  }

  const open = bugs.filter((b) => b.status !== "done");
  const fixed = bugs.length - open.length;
  const urgent = open.filter((b) => b.priority === "urgent" || b.priority === "high").length;
  const blocked = open.filter((b) => b.status === "blocked").length;
  const monthAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86_400_000);
  const fixedRecently = bugs.filter((b) => b.status === "done" && b.completedAt && new Date(b.completedAt) >= monthAgo).length;

  const shown = bugs.filter((b) => {
    if (show === "open" && b.status === "done") return false;
    if (show === "fixed" && b.status !== "done") return false;
    if (release === ANY) return true;
    const r = releaseOf[b.id] ?? null;
    return release === NONE ? r === null : r === release;
  });

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4">
        <Tile label="Open" value={open.length} tone={open.length ? "danger" : undefined} />
        <Tile label="High or urgent" value={urgent} hint={blocked ? `${blocked} blocked` : undefined} tone={urgent ? "danger" : undefined} />
        <Tile label="Fixed in 30 days" value={fixedRecently} />
        <Tile label="Fixed in total" value={fixed} hint={`of ${bugs.length} reported`} />
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Show bugs" className="flex rounded-md border p-0.5 text-xs">
            {(
              [
                ["open", `Open · ${open.length}`],
                ["fixed", `Fixed · ${fixed}`],
                ["all", "All"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={show === v}
                onClick={() => setShow(v)}
                className={cn(
                  "rounded-[5px] px-2.5 py-1 tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  show === v ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {releases.length > 0 && (
            <Select value={release} onValueChange={setRelease}>
              <SelectTrigger size="sm" aria-label="Release" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All releases</SelectItem>
                <SelectItem value={NONE}>Not in a release</SelectItem>
                {releases.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {report}
      </div>
      {charts && <RendererTabs value={view} onChange={setView} list="All bugs" charts="Bug charts" />}
      {view === "charts" && charts ? (
        <TrackerCharts
          {...charts}
          projectId={projectId}
          tracker="bugs"
          items={shown}
          criteria={{ show: show === "fixed" ? "done" : show, release: release === ANY ? null : release === NONE ? "__none" : release }}
          today={today}
        />
      ) : (
        <TaskList
          tasks={shown}
          projects={projects}
          members={members}
          showProject={false}
          today={today}
          emptyMessage={show === "open" ? "No open bugs here." : "No bugs match."}
        />
      )}
    </div>
  );
}

function Tile({ label, value, hint, tone }: { label: string; value: number; hint?: string; tone?: "danger" }) {
  return (
    <div className="flex flex-col bg-card px-4 py-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-xl font-semibold tracking-tight tabular-nums", tone === "danger" && "text-destructive")}>{value}</dd>
      {hint && <dd className="text-xs text-muted-foreground">{hint}</dd>}
    </div>
  );
}
