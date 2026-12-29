"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { PersonAvatar } from "@/components/projects/project-bits";
import { COLUMN_ACCENT } from "@/components/projects/project-board";
import { TaskKey } from "@/components/tasks/badges";
import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { getBoardData, moveTask, type BoardStatus } from "@/app/actions/board";
import { createItem } from "@/app/actions/items";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import { CHILD_TYPES } from "@/lib/effort";
import type { TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";

type Column = { id: string; name: string; category: TaskStatus; custom: boolean };
type Lane = { root: TaskView; cards: TaskView[]; solo: boolean };

const MIME = "application/x-tt-card";

function columnOf(t: Pick<TaskView, "status" | "customStatusId">, statuses: BoardStatus[]): string {
  if (!statuses.length) return t.status;
  const own = statuses.find((s) => s.id === t.customStatusId);
  if (own && own.category === t.status) return own.id;
  return (statuses.find((s) => s.category === t.status) ?? statuses[0]).id;
}

/**
 * Tuleap-style Taskboard: one swimlane per backlog item of the sprint or release, its children as cards
 * moving across the status columns. Items with no children sit in a lane of their own as a single card.
 */
export function Taskboard({
  scope,
  tasks,
  projectId,
  cycleId,
}: {
  /** The milestone's backlog items (the lanes). */
  scope: TaskView[];
  /** Every one-off task of the project, so children of the lanes are found even if not placed themselves. */
  tasks: TaskView[];
  projectId: string;
  /** For a sprint: new cards are placed in it. */
  cycleId?: string | null;
}) {
  const router = useRouter();
  const { open } = useOpenTask();
  const [statuses, setStatuses] = useState<BoardStatus[]>([]);
  // The project's own statuses arrive after the first paint; until then, a placeholder instead of the standard four.
  const [loaded, setLoaded] = useState(false);
  const [wip, setWip] = useState<Record<string, number>>({});
  const [hideDone, setHideDone] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [moved, setMoved] = useState<Map<string, { status: TaskStatus; customStatusId: string | null }>>(new Map());
  const [seen, setSeen] = useState(tasks);
  if (seen !== tasks) {
    setSeen(tasks);
    setMoved(new Map());
  }
  const [, start] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getBoardData(projectId)
      .then((r) => {
        if (!cancelled && r.ok) {
          setStatuses(r.statuses);
          setWip(r.wip);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, tasks]);

  const columns: Column[] = useMemo(
    () =>
      statuses.length
        ? // Only the statuses switched on for the taskboard (project Administration → Statuses).
          statuses.filter((s) => s.onTaskboard).map((s) => ({ id: s.id, name: s.name, category: s.category, custom: true }))
        : STATUSES.map((s) => ({ id: s, name: STATUS_LABEL[s], category: s, custom: false })),
    [statuses],
  );

  const lanes: Lane[] = useMemo(() => {
    const view = (t: TaskView) => {
      const m = moved.get(t.id);
      return m ? { ...t, ...m } : t;
    };
    const children = new Map<string, TaskView[]>();
    for (const t of tasks) {
      if (!t.parentId) continue;
      const list = children.get(t.parentId) ?? [];
      list.push(view(t));
      children.set(t.parentId, list);
    }
    const inScope = new Set(scope.map((t) => t.id));
    const roots = scope.filter((t) => !t.parentId || !inScope.has(t.parentId));
    const descendants = (id: string, seenIds = new Set<string>()): TaskView[] => {
      const out: TaskView[] = [];
      for (const c of children.get(id) ?? []) {
        if (seenIds.has(c.id)) continue;
        seenIds.add(c.id);
        out.push(c, ...descendants(c.id, seenIds));
      }
      return out;
    };
    return roots
      .map((r) => {
        const root = view(r);
        const cards = descendants(r.id).sort((a, b) => a.number - b.number);
        return cards.length ? { root, cards, solo: false } : { root, cards: [root], solo: true };
      })
      .sort((a, b) => (a.root.rank ?? Infinity) - (b.root.rank ?? Infinity) || a.root.number - b.root.number);
  }, [scope, tasks, moved]);

  const shown = hideDone ? lanes.filter((l) => !(l.root.status === "done" && l.cards.every((c) => c.status === "done"))) : lanes;
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const l of lanes) for (const t of l.cards) c[columnOf(t, statuses)] = (c[columnOf(t, statuses)] ?? 0) + 1;
    return c;
  }, [lanes, statuses]);

  function drop(taskId: string, col: Column) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const current = moved.get(taskId) ?? task;
    if (columnOf(current, statuses) === col.id) return;
    const place = { status: col.category, customStatusId: col.custom ? col.id : null };
    setMoved((m) => new Map(m).set(taskId, place));
    start(async () => {
      const res = await moveTask(taskId, place);
      if (!res.ok) {
        toast.error(res.error);
        setMoved((m) => {
          const n = new Map(m);
          n.delete(taskId);
          return n;
        });
        return;
      }
      router.refresh();
    });
  }

  if (!lanes.length) {
    return (
      <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-6 text-center text-sm text-muted-foreground">
        Nothing planned here yet. Add items from the Planning tab, then track their tasks here.
      </p>
    );
  }

  if (!loaded) {
    return (
      <div className="space-y-2" aria-busy="true" data-testid="taskboard-loading">
        <Skeleton className="h-9 rounded-lg" />
        {lanes.slice(0, 4).map((l) => (
          <Skeleton key={l.root.id} className="h-20 rounded-lg" />
        ))}
      </div>
    );
  }

  // Cards in statuses hidden from the taskboard: say so, so nothing silently disappears.
  const hiddenNames = statuses.filter((s) => !s.onTaskboard && counts[s.id]).map((s) => `${s.name} (${counts[s.id]})`);
  const grid = { gridTemplateColumns: `minmax(14rem, 18rem) repeat(${columns.length}, minmax(11rem, 1fr))` };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <p className="text-sm text-muted-foreground">One row per item. Drag cards across columns; the workflow rules still apply.</p>
          {hiddenNames.length > 0 && (
            <p className="text-xs text-muted-foreground" data-testid="taskboard-hidden">
              Not shown here: {hiddenNames.join(", ")}. An admin chooses the taskboard&apos;s statuses in the project&apos;s Administration.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Switch id="tb-hide-done" checked={hideDone} onCheckedChange={setHideDone} />
          <Label htmlFor="tb-hide-done" className="text-sm font-normal">
            Hide finished rows
          </Label>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border" data-testid="taskboard">
        <div className="min-w-max">
          <div className="sticky top-0 z-10 grid border-b bg-muted/60 text-xs font-medium" style={grid}>
            <div className="px-3 py-2 text-muted-foreground">Item</div>
            {columns.map((c) => {
              const limit = wip[c.id];
              const over = limit !== undefined && (counts[c.id] ?? 0) > limit;
              return (
                <div key={c.id} className="flex items-center gap-1.5 border-l px-3 py-2">
                  <span className={cn("size-2 rounded-full", COLUMN_ACCENT[c.category])} aria-hidden />
                  <span className="truncate">{c.name}</span>
                  <span
                    className={cn(
                      "ml-auto tabular-nums",
                      over ? "rounded-[4px] bg-destructive/12 px-1.5 text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {counts[c.id] ?? 0}
                    {limit !== undefined && `/${limit}`}
                    {over && <span className="sr-only">, over the limit</span>}
                  </span>
                </div>
              );
            })}
          </div>
          {shown.map((lane) => {
            const isCollapsed = collapsed.has(lane.root.id);
            const done = lane.cards.filter((c) => c.status === "done").length;
            return (
              <div key={lane.root.id} className="grid border-b last:border-b-0" style={grid} data-testid="swimlane">
                <div className="space-y-1.5 bg-card px-3 py-2">
                  <div className="flex items-start gap-1.5">
                    <button
                      type="button"
                      className="mt-0.5 text-muted-foreground hover:text-foreground"
                      aria-label={isCollapsed ? `Expand ${lane.root.key}` : `Collapse ${lane.root.key}`}
                      aria-expanded={!isCollapsed}
                      onClick={() =>
                        setCollapsed((s) => {
                          const n = new Set(s);
                          if (n.has(lane.root.id)) n.delete(lane.root.id);
                          else n.add(lane.root.id);
                          return n;
                        })
                      }
                    >
                      {isCollapsed ? <ChevronRightIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
                    </button>
                    <button type="button" className="min-w-0 text-left" onClick={() => open(lane.root.key)}>
                      <span className="flex items-center gap-1.5">
                        <TaskTypeIcon type={lane.root.type} showTask />
                        <TaskKey value={lane.root.key} />
                        <PointsChip points={lane.root.points} />
                      </span>
                      <span className="line-clamp-2 text-sm font-medium hover:underline">{lane.root.title}</span>
                    </button>
                  </div>
                  {!lane.solo && (
                    <div className="flex items-center gap-2 pl-5">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <div className="h-full rounded-full bg-success" style={{ width: `${(done / lane.cards.length) * 100}%` }} />
                      </div>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {done}/{lane.cards.length} done
                      </span>
                    </div>
                  )}
                  {CHILD_TYPES[lane.root.type].length > 0 && !isCollapsed && (
                    <AddCard projectId={projectId} parent={lane.root} cycleId={cycleId ?? null} onAdded={() => router.refresh()} />
                  )}
                </div>
                {columns.map((col) => (
                  <Cell key={col.id} col={col} onDrop={drop} label={`${lane.root.key}, ${col.name}`}>
                    {!isCollapsed &&
                      lane.cards
                        .filter((c) => columnOf(c, statuses) === col.id)
                        .map((c) => <Card key={c.id} task={c} onOpen={() => open(c.key)} />)}
                    {isCollapsed && (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {lane.cards.filter((c) => columnOf(c, statuses) === col.id).length || ""}
                      </span>
                    )}
                  </Cell>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Cell({
  col,
  onDrop,
  label,
  children,
}: {
  col: Column;
  onDrop: (taskId: string, col: Column) => void;
  label: string;
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      role="group"
      aria-label={label}
      data-column={col.name}
      className={cn("min-h-16 space-y-1.5 border-l p-1.5 transition-colors", over && "bg-primary/5 ring-2 ring-primary/40 ring-inset")}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const id = e.dataTransfer.getData(MIME);
        if (!id) return;
        e.preventDefault();
        onDrop(id, col);
      }}
    >
      {children}
    </div>
  );
}

function Card({ task, onOpen }: { task: TaskView; onOpen: () => void }) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(MIME, task.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      data-testid="tb-card"
      data-key={task.key}
      className={cn(
        "cursor-grab rounded-md border bg-card p-2 text-sm shadow-xs active:cursor-grabbing",
        task.status === "done" && "opacity-70",
        task.status === "blocked" && "border-destructive/40",
      )}
    >
      <button type="button" className="block w-full text-left" onClick={onOpen}>
        <span className="flex items-center gap-1.5">
          <TaskTypeIcon type={task.type} />
          <TaskKey value={task.key} />
          <span className="ml-auto flex items-center gap-1">
            <PointsChip points={task.points} />
            {task.assigneeName && <PersonAvatar name={task.assigneeName} className="size-5 text-[10px]" />}
          </span>
        </span>
        <span className={cn("mt-1 line-clamp-3", task.status === "done" && "line-through decoration-muted-foreground/60")}>
          {task.title}
        </span>
      </button>
    </div>
  );
}

function AddCard({
  projectId,
  parent,
  cycleId,
  onAdded,
}: {
  projectId: string;
  parent: TaskView;
  cycleId: string | null;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const type = CHILD_TYPES[parent.type].includes("task") ? "task" : "subtask";
  if (!open) {
    return (
      <Button variant="ghost" size="sm" className="h-7 gap-1 pl-5 text-xs text-muted-foreground" onClick={() => setOpen(true)}>
        <PlusIcon className="size-3.5" /> Add {type === "task" ? "task" : "sub-task"}
      </Button>
    );
  }
  return (
    <form
      className="flex gap-1 pl-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        start(async () => {
          const res = await createItem({ projectId, title, type, parentId: parent.id, cycleId });
          if (!res.ok) return void toast.error(res.error);
          setTitle("");
          setOpen(false);
          onAdded();
        });
      }}
    >
      <Input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        placeholder={`New ${type === "task" ? "task" : "sub-task"} under ${parent.key}`}
        aria-label={`New task under ${parent.key}`}
        className="h-7 text-xs"
      />
      <Button type="submit" size="sm" className="h-7" disabled={pending}>
        Add
      </Button>
    </form>
  );
}
