"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ChevronDownIcon, PackageIcon, PlusIcon, ZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/page-header";
import { StatusBadge } from "@/components/tasks/badges";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { TaskDialog, type ProjectOption } from "@/components/tasks/task-dialog";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { setTaskParent } from "@/app/actions/effort";
import type { Member } from "@/lib/data";
import type { EpicView, EpicsData, Progress } from "@/lib/work-items";
import { cn } from "@/lib/utils";
import { ProgressBar, plural, pts } from "./shared";

type Filter = "open" | "done" | "all";

export function EpicsView({
  data,
  projectId,
  projects,
  members,
}: {
  data: EpicsData;
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const openCount = data.epics.filter((e) => e.status !== "done").length;
  const shown = data.epics.filter((e) => (filter === "all" ? true : filter === "done" ? e.status === "done" : e.status !== "done"));

  const newEpic = (
    <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType="epic">
      <Button size="sm" variant="outline">
        <PlusIcon /> New epic
      </Button>
    </TaskDialog>
  );

  if (!data.epics.length) {
    return (
      <EmptyState
        icon={ZapIcon}
        title="No epics yet"
        description="An epic is a big piece of work made of stories. Create one, then add stories under it to see its progress."
        action={newEpic}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight">Epics</h2>
          <p className="text-xs text-muted-foreground">
            Progress counts everything beneath an epic. {data.outside.stories} {data.outside.stories === 1 ? "story" : "stories"} and {plural(data.outside.bugs, "bug")} aren&apos;t in an epic.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Show epics" className="flex rounded-md border p-0.5 text-xs">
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
          {newEpic}
        </div>
      </div>
      {shown.length ? (
        <div className="space-y-3">
          {shown.map((e) => (
            <EpicCard key={e.id} epic={e} projectId={projectId} projects={projects} members={members} />
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-sm text-muted-foreground">
          {filter === "open" ? "Every epic is done." : "No epics are done yet."}
        </p>
      )}
    </div>
  );
}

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
  projectId,
  projects,
  members,
}: {
  epic: EpicView;
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
}) {
  const [expanded, setExpanded] = useState(e.status !== "done" && e.children.length <= 8);
  const { open } = useOpenTask();
  const listId = `epic-${e.id}-children`;

  async function linkUnder(id: string) {
    const res = await setTaskParent(id, e.id);
    if (!res.ok) toast.error(`Created, but couldn't put it under ${e.key}: ${res.error}`);
  }

  return (
    <article aria-labelledby={`epic-${e.id}`} className={cn("overflow-hidden rounded-lg border bg-card shadow-xs", e.status === "done" && "bg-muted/30")}>
      <div className="space-y-3 p-4">
        <div className="flex items-start gap-2.5">
          <TaskTypeIcon type="epic" className="mt-1 size-4" />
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
              <StatusBadge status={e.status} />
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
            <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType="task" onCreated={linkUnder}>
              <Button variant="ghost" size="sm" className="h-7 text-xs">
                <PlusIcon /> Task
              </Button>
            </TaskDialog>
            <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType="bug" onCreated={linkUnder}>
              <Button variant="ghost" size="sm" className="h-7 text-xs">
                <PlusIcon /> Bug
              </Button>
            </TaskDialog>
            <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultWorkType="story" onCreated={linkUnder}>
              <Button variant="outline" size="sm" className="h-7 text-xs">
                <PlusIcon /> Story
              </Button>
            </TaskDialog>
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
                <StatusBadge status={c.status} className="hidden md:inline-flex" />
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
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
