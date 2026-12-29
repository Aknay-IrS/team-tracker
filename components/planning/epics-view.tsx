"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpenIcon, ChevronDownIcon, PackageIcon, PlusIcon, ZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/page-header";
import { StatusBadge } from "@/components/tasks/badges";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { TaskDialog, type ProjectOption } from "@/components/tasks/task-dialog";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import type { Member, TaskView } from "@/lib/data";
import { RendererTabs, type ChartsProps } from "@/components/charts/renderer-tabs";
import { TrackerCharts } from "@/components/charts/tracker-charts";
import type { EpicView, EpicsData, Progress } from "@/lib/work-items";
import { cn } from "@/lib/utils";
import { ProgressBar, plural, pts } from "./shared";

type Filter = "open" | "done" | "all";

type Kind = "epic" | "story";
const WORDS = {
  epic: { one: "epic", many: "epics", title: "Epics", outside: "story", outsideMany: "stories" },
  story: { one: "story", many: "stories", title: "User Stories", outside: "task", outsideMany: "tasks" },
} as const;

/** Epics with what sits under them, or (kind "story") user stories with their tasks, bugs and sub-tasks. */
export function EpicsView({
  data,
  projectId,
  projects,
  members,
  kind = "epic",
  charts,
  chartItems = [],
  today = "",
}: {
  /** User stories only: the Charts view (Tuleap: the report's Charts renderer) and the stories it counts. */
  charts?: ChartsProps;
  chartItems?: TaskView[];
  today?: string;
  data: EpicsData;
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
  kind?: Kind;
}) {
  const w = WORDS[kind];
  const [filter, setFilter] = useState<Filter>("open");
  const openCount = data.epics.filter((e) => e.status !== "done").length;
  const shown = data.epics.filter((e) => (filter === "all" ? true : filter === "done" ? e.status === "done" : e.status !== "done"));
  const params = useSearchParams();
  const [view, setView] = useState<"list" | "charts">(params.get("view") === "charts" && charts ? "charts" : "list");

  const newEpic = (
    <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType={kind}>
      <Button size="sm" variant="outline">
        <PlusIcon /> New {w.one}
      </Button>
    </TaskDialog>
  );

  if (!data.epics.length) {
    return (
      <EmptyState
        icon={kind === "epic" ? ZapIcon : BookOpenIcon}
        title={`No ${w.many} yet`}
        description={
          kind === "epic"
            ? "An epic is a big piece of work made of stories. Create one, then add stories under it to see its progress."
            : "A user story is something a user needs. Create one, then add its tasks and sub-tasks under it."
        }
        action={newEpic}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight">{w.title}</h2>
          <p className="text-xs text-muted-foreground">
            Progress counts everything beneath {kind === "epic" ? "an epic" : "a story"}. {data.outside.stories}{" "}
            {data.outside.stories === 1 ? w.outside : w.outsideMany} and {plural(data.outside.bugs, "bug")} aren&apos;t in {kind === "epic" ? "an epic" : "a story"}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label={`Show ${w.many}`} className="flex rounded-md border p-0.5 text-xs">
            {(
              [
                ["open", `Open · ${openCount}`],
                ["done", `Done · ${data.epics.length - openCount}`],
                ["all", "All"],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={filter === v}
                onClick={() => setFilter(v)}
                className={cn(
                  "rounded-[5px] px-2.5 py-1 tabular-nums focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  filter === v ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {/* Stories: the project header already has New story. */}
          {kind === "epic" && newEpic}
        </div>
      </div>
      {charts && <RendererTabs value={view} onChange={setView} list="All stories" charts="Story charts" />}
      {view === "charts" && charts ? (
        <TrackerCharts
          {...charts}
          projectId={projectId}
          tracker="stories"
          items={chartItems.filter((t) => (filter === "all" ? true : filter === "done" ? t.status === "done" : t.status !== "done"))}
          criteria={{ show: filter }}
          today={today}
        />
      ) : shown.length ? (
        <div className="space-y-3">
          {shown.map((e) => (
            <EpicCard key={e.id} epic={e} kind={kind} projectId={projectId} projects={projects} members={members} />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          {filter === "open" ? `Every ${w.one} is done.` : `No ${w.many} are done yet.`}
        </p>
      )}
    </div>
  );
}

const ADD_LABEL = { task: "Task", bug: "Bug", story: "Story", subtask: "Sub-task" } as const;

function ProgressLine({ p, label }: { p: Progress; label: string }) {
  const pct = p.items ? Math.round((p.done / p.items) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span>
          {p.items ? (
            <>
              <span className="font-semibold text-foreground">{p.done}</span> of {plural(p.items, "item")} done
            </>
          ) : (
            "Nothing beneath it yet"
          )}
          {p.points > 0 && <> · {p.donePoints} of {pts(p.points)}</>}
          {p.bugsOpen > 0 && (
            <>
              {" "}
              · <span className="font-medium text-destructive">{plural(p.bugsOpen, "open bug")}</span>
            </>
          )}
        </span>
        <span className="font-medium text-foreground">{pct}%</span>
      </div>
      <ProgressBar value={p.done} max={p.items} label={label} className="h-1" barClassName="bg-violet-500" />
    </div>
  );
}

function EpicCard({
  epic: e,
  kind,
  projectId,
  projects,
  members,
}: {
  epic: EpicView;
  kind: Kind;
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
}) {
  const [expanded, setExpanded] = useState(e.status !== "done" && e.children.length <= 8);
  const { open } = useOpenTask();
  const listId = `epic-${e.id}-children`;

  // What can be added under it: an epic takes tasks, bugs and stories; a story takes sub-tasks, bugs and tasks.
  const adds = kind === "epic" ? (["task", "bug", "story"] as const) : (["subtask", "bug", "task"] as const);

  return (
    <article aria-labelledby={`epic-${e.id}`} className={cn("overflow-hidden rounded-lg border bg-card shadow-xs", e.status === "done" && "bg-muted/30")}>
      <div className="space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          <TaskTypeIcon type={kind} className="mt-1 size-4" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono text-[11px] text-muted-foreground">{e.key}</span>
              <button
                id={`epic-${e.id}`}
                type="button"
                onClick={() => open(e.key)}
                className="rounded-sm text-left text-[15px] leading-snug font-semibold break-words hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {e.title}
              </button>
              <StatusBadge status={e.status} label={e.statusName} />
            </div>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {e.releaseName ? (
                <span className="flex items-center gap-1">
                  <PackageIcon className="size-3" aria-hidden /> {e.releaseName}
                </span>
              ) : (
                <span>No release</span>
              )}
              {e.assigneeName && <span>Owner {e.assigneeName}</span>}
            </p>
          </div>
          <PointsChip points={e.points} />
        </div>
        <ProgressLine p={e.progress} label={`${e.title} progress`} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-xs text-muted-foreground"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((x) => !x)}
            disabled={!e.children.length}
          >
            <ChevronDownIcon className={cn("transition-transform", !expanded && "-rotate-90")} />
            {e.children.length ? `${expanded ? "Hide" : "Show"} ${plural(e.children.length, "item")}` : "Nothing under it"}
          </Button>
          <div className="ml-auto flex gap-1.5">
            {adds.map((t, i) => (
              <TaskDialog key={t} projects={projects} members={members} defaultProjectId={projectId} defaultWorkType={t} defaultParentId={e.id}>
                <Button variant={i === adds.length - 1 ? "outline" : "ghost"} size="sm" className="h-7 text-xs">
                  <PlusIcon /> {ADD_LABEL[t]}
                </Button>
              </TaskDialog>
            ))}
          </div>
        </div>
      </div>
      {expanded && e.children.length > 0 && (
        <ul id={listId} className="divide-y border-t">
          {e.children.map((c) => (
            <li key={c.id} className="grid gap-1 px-4 py-2 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-center sm:gap-4">
              <div className="flex min-w-0 items-center gap-2.5">
                <TaskTypeIcon type={c.type} showTask />
                <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{c.key}</span>
                <button
                  type="button"
                  onClick={() => open(c.key)}
                  title={c.title}
                  className={cn(
                    "min-w-0 flex-1 truncate rounded-sm text-left text-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    c.status === "done" && "text-muted-foreground line-through decoration-muted-foreground/50",
                  )}
                >
                  {c.title}
                </button>
                <StatusBadge status={c.status} label={c.statusName} className="hidden md:inline-flex" />
                <span className="flex w-7 shrink-0 justify-end">
                  <PointsChip points={c.points} />
                </span>
              </div>
              <div className="flex items-center gap-2 pl-6 text-[11px] text-muted-foreground tabular-nums sm:pl-0">
                {c.progress.items ? (
                  <>
                    <ProgressBar value={c.progress.done} max={c.progress.items} label={`${c.key} progress`} className="h-1 flex-1" />
                    <span className="w-10 text-right">
                      {c.progress.done}/{c.progress.items}
                    </span>
                  </>
                ) : (
                  <span className="truncate">{c.releaseName && c.releaseName !== e.releaseName ? `In ${c.releaseName}` : ""}</span>
                )}
              </div>
              {c.children && c.children.length > 0 && (
                <ul className="mt-1 ml-6 space-y-1 border-l pl-3 sm:col-span-2" aria-label={`Under ${c.key}`}>
                  {c.children.map((g) => (
                    <li key={g.id} className="flex min-w-0 items-center gap-2.5">
                      <TaskTypeIcon type={g.type} showTask />
                      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{g.key}</span>
                      <button
                        type="button"
                        onClick={() => open(g.key)}
                        title={g.title}
                        className={cn(
                          "min-w-0 flex-1 truncate rounded-sm text-left text-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                          g.status === "done" && "text-muted-foreground line-through decoration-muted-foreground/50",
                        )}
                      >
                        {g.title}
                      </button>
                      <StatusBadge status={g.status} label={g.statusName} className="hidden md:inline-flex" />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
