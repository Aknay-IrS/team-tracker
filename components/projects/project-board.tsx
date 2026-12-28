"use client";

import { PointsChip, TaskTypeIcon } from "@/components/tasks/type-icon";
import { isEstimatedInPoints, pointsOf } from "@/lib/effort";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDownToLineIcon,
  ArrowUpToLineIcon,
  CalendarIcon,
  ClockIcon,
  GaugeIcon,
  GripVerticalIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { LogTimeDialog } from "@/components/tasks/log-time-dialog";
import {
  ChecklistBadge,
  LabelChips,
  PriorityBadge,
  TaskKey,
  WaitingBadge,
  type LabelChip,
} from "@/components/tasks/badges";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { setWipLimit, getBoardData, moveTask, type BoardData, type BoardStatus, type TaskMeta } from "@/app/actions/board";
import { STATUSES, STATUS_LABEL } from "@/lib/constants";
import type { Member, TaskView } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";
import { cn } from "@/lib/utils";
import { PersonAvatar } from "./project-bits";
import { shortDay } from "./dates";

type ProjectChoice = { id: string; name: string; color: string; memberIds: string[] };

export const COLUMN_ACCENT: Record<TaskStatus, string> = {
  todo: "bg-muted-foreground/40",
  in_progress: "bg-primary",
  blocked: "bg-destructive",
  done: "bg-success",
};

type Column = { id: string; name: string; category: TaskStatus; custom: boolean };
type Placement = Pick<TaskView, "status" | "customStatusId" | "position">;
type Items = Record<string, string[]>;

const GAP = 1024;

/** Which column a task sits in. Mirrors `columnOf` in app/actions/board.ts. */
function columnOf(t: Pick<TaskView, "status" | "customStatusId">, statuses: BoardStatus[]): string {
  if (!statuses.length) return t.status;
  const own = statuses.find((s) => s.id === t.customStatusId);
  if (own && own.category === t.status) return own.id;
  return (statuses.find((s) => s.category === t.status) ?? statuses[0]).id;
}

/** Board order: position, then newest first. */
const byBoardOrder = (a: TaskView, b: TaskView) =>
  a.position - b.position || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

export function ProjectBoard({
  tasks,
  projects,
  members,
  projectId,
  today,
  initialBoard,
}: {
  tasks: TaskView[];
  projects: ProjectChoice[];
  members: Member[];
  projectId: string;
  today: string;
  /** Optional server-loaded `getBoardData(projectId)` result; fetched on the client otherwise. */
  initialBoard?: BoardData;
}) {
  const [board, setBoard] = useState<BoardData | null>(initialBoard ?? null);
  const [overrides, setOverrides] = useState<Map<string, Placement>>(new Map());
  const [seenTasks, setSeenTasks] = useState(tasks);
  if (seenTasks !== tasks) {
    // Fresh server data supersedes optimistic placements.
    setSeenTasks(tasks);
    setOverrides(new Map());
  }

  // Columns, labels and card meta (checklists, dependencies) refresh whenever the tasks do.
  useEffect(() => {
    let cancelled = false;
    getBoardData(projectId)
      .then((res) => {
        if (!cancelled && res.ok) setBoard(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [projectId, tasks]);

  const statuses = useMemo(() => board?.statuses ?? [], [board]);
  const columns: Column[] = useMemo(
    () =>
      statuses.length
        ? statuses.map((s) => ({ id: s.id, name: s.name, category: s.category, custom: true }))
        : STATUSES.map((s) => ({ id: s, name: STATUS_LABEL[s], category: s, custom: false })),
    [statuses],
  );

  const byId = useMemo(() => {
    const m = new Map<string, TaskView>();
    for (const t of tasks) {
      if (t.cadence !== "once") continue;
      const o = overrides.get(t.id);
      m.set(t.id, o ? { ...t, ...o } : t);
    }
    return m;
  }, [tasks, overrides]);

  const grouped: Items = useMemo(() => {
    const g: Record<string, TaskView[]> = Object.fromEntries(columns.map((c) => [c.id, []]));
    for (const t of byId.values()) g[columnOf(t, statuses)]?.push(t);
    return Object.fromEntries(Object.entries(g).map(([k, list]) => [k, list.sort(byBoardOrder).map((t) => t.id)]));
  }, [byId, columns, statuses]);

  const labelsById = useMemo(() => new Map((board?.labels ?? []).map((l) => [l.id, l])), [board]);

  /* ─── Drag state ─── */
  const [dragItems, setDragItems] = useState<Items | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const items = dragItems ?? grouped;
  const itemsRef = useRef(items);
  const origin = useRef<{ col: string; index: number } | null>(null);
  const lastOver = useRef<UniqueIdentifier | null>(null);
  useEffect(() => {
    itemsRef.current = items;
  });

  const findCol = useCallback(
    (id: UniqueIdentifier, from: Items = itemsRef.current) =>
      id in from ? String(id) : Object.keys(from).find((k) => from[k].includes(String(id))),
    [],
  );

  const [, startMove] = useTransition();
  const commit = useCallback(
    (taskId: string, colId: string, list: string[]) => {
      const task = byId.get(taskId);
      const col = columns.find((c) => c.id === colId);
      if (!task || !col) return;
      const index = list.indexOf(taskId);
      const beforeId = list[index - 1] ?? null;
      const afterId = list[index + 1] ?? null;

      // Optimistic placement, mirroring the server's fractional positions.
      const next = new Map(overrides);
      const pos = (id: string) => byId.get(id)?.position ?? 0;
      const place = { status: col.category, customStatusId: col.custom ? col.id : null };
      let position: number;
      if (!beforeId && !afterId) position = 0;
      else if (!beforeId) position = pos(afterId!) - GAP;
      else if (!afterId) position = pos(beforeId) + GAP;
      else if (pos(afterId) - pos(beforeId) > 1e-6) position = (pos(beforeId) + pos(afterId)) / 2;
      else {
        list.forEach((id, i) => {
          const t = byId.get(id);
          if (t && id !== taskId) next.set(id, { status: t.status, customStatusId: t.customStatusId, position: i * GAP });
        });
        position = index * GAP;
      }
      next.set(taskId, { ...place, position });
      const previous = overrides;
      setOverrides(next);

      startMove(async () => {
        try {
          const res = await moveTask(taskId, { ...place, beforeId, afterId });
          if (!res.ok) {
            setOverrides(previous);
            toast.error(res.error);
          }
        } catch {
          setOverrides(previous);
          toast.error("Couldn't move the task. Check your connection and try again.");
        }
      });
    },
    [byId, columns, overrides],
  );

  /** Menu fallback: move to the top (or bottom) of a column. */
  const moveVia = useCallback(
    (taskId: string, colId: string, where: "top" | "bottom") => {
      const rest = (grouped[colId] ?? []).filter((id) => id !== taskId);
      const list = where === "top" ? [taskId, ...rest] : [...rest, taskId];
      commit(taskId, colId, list);
      const col = columns.find((c) => c.id === colId);
      const from = findCol(taskId, grouped);
      if (col && from !== colId) toast.success(`Moved to ${col.name}`);
    },
    [grouped, commit, columns, findCol],
  );

  /* ─── Sensors, collisions, announcements ─── */
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const collision: CollisionDetection = useCallback((args) => {
    const pointer = pointerWithin(args);
    const hits = pointer.length ? pointer : rectIntersection(args);
    let overId = getFirstCollision(hits, "id");
    if (overId != null) {
      const cols = itemsRef.current;
      if (overId in cols && cols[overId].length) {
        const inside = args.droppableContainers.filter((c) => cols[overId as string].includes(String(c.id)));
        overId = closestCenter({ ...args, droppableContainers: inside })[0]?.id ?? overId;
      }
      lastOver.current = overId;
      return [{ id: overId }];
    }
    return lastOver.current ? [{ id: lastOver.current }] : [];
  }, []);

  const describe = useCallback(
    (id: UniqueIdentifier) => {
      const t = byId.get(String(id));
      return t ? `${t.key}, ${t.title}` : "Task";
    },
    [byId],
  );
  const where = useCallback(
    (id: UniqueIdentifier) => {
      const colId = findCol(id);
      const col = columns.find((c) => c.id === colId);
      if (!col || !colId) return "";
      const list = itemsRef.current[colId] ?? [];
      const i = list.indexOf(String(id));
      return i >= 0 ? `${col.name}, position ${i + 1} of ${list.length}` : `${col.name}`;
    },
    [columns, findCol],
  );
  const announcements: Announcements = useMemo(
    () => ({
      onDragStart: ({ active }) => `Picked up ${describe(active.id)}. Currently in ${where(active.id)}.`,
      onDragOver: ({ active, over }) =>
        !over
          ? `${describe(active.id)} is not over a column.`
          : over.id === active.id
            ? undefined
            : `${describe(active.id)} moved to ${where(active.id)}.`,
      onDragEnd: ({ active, over }) =>
        over ? `Dropped ${describe(active.id)} in ${where(active.id)}.` : `Dropped ${describe(active.id)}.`,
      onDragCancel: ({ active }) => `Move cancelled. ${describe(active.id)} returned to where it was.`,
    }),
    [describe, where],
  );

  function onDragStart({ active }: DragStartEvent) {
    const snapshot = { ...grouped };
    const col = findCol(active.id, snapshot);
    origin.current = col ? { col, index: snapshot[col].indexOf(String(active.id)) } : null;
    itemsRef.current = snapshot;
    setDragItems(snapshot);
    setActiveId(String(active.id));
  }

  function onDragOver({ active, over }: DragOverEvent) {
    if (!over) return;
    const cur = itemsRef.current;
    const from = findCol(active.id, cur);
    const to = findCol(over.id, cur);
    if (!from || !to || from === to) return;
    const id = String(active.id);
    const target = cur[to].filter((x) => x !== id);
    let index = target.length;
    if (!(over.id in cur)) {
      const overIndex = target.indexOf(String(over.id));
      const translated = active.rect.current.translated;
      const below = translated && translated.top > over.rect.top + over.rect.height / 2;
      index = overIndex >= 0 ? overIndex + (below ? 1 : 0) : target.length;
    }
    target.splice(index, 0, id);
    const next = { ...cur, [from]: cur[from].filter((x) => x !== id), [to]: target };
    itemsRef.current = next;
    setDragItems(next);
  }

  function finish() {
    setDragItems(null);
    setActiveId(null);
    lastOver.current = null;
    origin.current = null;
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const cur = itemsRef.current;
    const col = findCol(active.id, cur);
    const start = origin.current;
    if (!col || !over) {
      finish();
      return;
    }
    const id = String(active.id);
    let list = cur[col];
    const overIndex = list.indexOf(String(over.id));
    const activeIndex = list.indexOf(id);
    if (overIndex >= 0 && overIndex !== activeIndex) list = arrayMove(list, activeIndex, overIndex);
    finish();
    const index = list.indexOf(id);
    if (start && start.col === col && start.index === index) return;
    commit(id, col, list);
  }

  const dndId = useId();
  const active = activeId ? byId.get(activeId) : null;
  const loading = !board && tasks.some((t) => t.customStatusId);
  const wide = columns.length > 5;

  if (loading) {
    return (
      <div className="grid gap-3 lg:grid-cols-4" aria-busy="true" aria-label="Loading board">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-72 rounded-lg" />
        ))}
      </div>
    );
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={finish}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable:
            "To move a task, press Space or Enter on its drag handle. Use the arrow keys to move it up, down, or to another column. Press Space or Enter again to drop it, or Escape to cancel.",
        },
      }}
    >
      <div
        className={cn(
          "relative -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2",
          !wide && "lg:grid lg:snap-none lg:overflow-visible",
        )}
        style={wide ? undefined : { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
      >
        {columns.map((col) => (
          <BoardColumn
            key={col.id}
            column={col}
            wip={board?.wip?.[col.id] ?? null}
            wipControl={
              board?.canManage && col.category !== "done" ? (
                <WipLimitButton projectId={projectId} columnKey={col.id} columnName={col.name} wip={board?.wip?.[col.id] ?? null} onSaved={() => getBoardData(projectId).then((r) => r.ok && setBoard(r))} />
              ) : null
            }
            ids={items[col.id] ?? []}
            wide={wide}
            byId={byId}
            columns={columns}
            labelsById={labelsById}
            meta={board?.meta}
            today={today}
            activeId={activeId}
            onMove={moveVia}
            addTask={
              col.category !== "done" ? (
                <TaskDialog projects={projects} members={members} defaultProjectId={projectId} defaultCadence="once">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-muted-foreground hover:bg-background hover:text-foreground"
                    aria-label={`Add task to ${col.name}`}
                  >
                    <PlusIcon className="size-4" />
                  </Button>
                </TaskDialog>
              ) : null
            }
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {active ? (
          <CardBody
            task={active}
            today={today}
            labels={active.labelIds.map((id) => labelsById.get(id)).filter((l) => l !== undefined)}
            meta={board?.meta[active.id]}
            overlay
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function BoardColumn({
  column,
  wip,
  wipControl,
  ids,
  wide,
  byId,
  columns,
  labelsById,
  meta,
  today,
  activeId,
  onMove,
  addTask,
}: {
  column: Column;
  /** Work-in-progress limit, if set. */
  wip: number | null;
  wipControl: React.ReactNode;
  ids: string[];
  wide: boolean;
  byId: Map<string, TaskView>;
  columns: Column[];
  labelsById: Map<string, LabelChip>;
  meta: Record<string, TaskMeta> | undefined;
  today: string;
  activeId: string | null;
  onMove: (taskId: string, colId: string, where: "top" | "bottom") => void;
  addTask: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const headingId = `col-${column.id}`;
  const draggingHere = isOver || (activeId !== null && ids.includes(activeId));
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex w-[17.5rem] shrink-0 snap-start flex-col rounded-lg bg-muted/70 transition-colors",
        !wide && "lg:w-auto lg:min-w-0",
        activeId && draggingHere && "bg-accent/70 ring-1 ring-primary/20",
      )}
    >
      <header className="flex h-10 items-center justify-between gap-2 pr-1.5 pl-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("size-2 shrink-0 rounded-full", COLUMN_ACCENT[column.category])} aria-hidden />
          <h3 id={headingId} className="truncate text-[13px] font-semibold" title={column.name}>
            {column.name}
          </h3>
          <span
            className={cn(
              "text-xs font-medium tabular-nums",
              wip !== null && ids.length > wip ? "rounded-[4px] bg-destructive/12 px-1.5 text-destructive" : "text-muted-foreground",
            )}
            title={wip !== null ? `Work in progress limit: ${wip}` : undefined}
            data-testid="wip-count"
          >
            <span className="sr-only">(</span>
            {ids.length}
            {wip !== null && <>/{wip}</>}
            <span className="sr-only">
              {" "}
              task{ids.length === 1 ? "" : "s"}
              {wip !== null && `, limit ${wip}${ids.length > wip ? ", over the limit" : ""}`})
            </span>
          </span>
        </div>
        <div className="flex items-center">
          {wipControl}
          {addTask}
        </div>
      </header>
      <SortableContext id={column.id} items={ids} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-28 flex-1 flex-col gap-2 px-2 pb-2">
          {ids.length === 0 && (
            <li
              className={cn(
                "grid flex-1 place-items-center rounded-md border border-dashed border-foreground/10 px-3 py-6 text-center text-xs text-muted-foreground",
                activeId && "border-primary/30 text-primary/80",
              )}
            >
              {activeId ? "Drop here" : "No tasks"}
            </li>
          )}
          {ids.map((id) => {
            const t = byId.get(id);
            if (!t) return null;
            return (
              <SortableCard
                key={id}
                task={t}
                column={column}
                columns={columns}
                count={ids.length}
                index={ids.indexOf(id)}
                labels={t.labelIds.map((l) => labelsById.get(l)).filter((l) => l !== undefined)}
                meta={meta?.[id]}
                today={today}
                onMove={onMove}
              />
            );
          })}
        </ul>
      </SortableContext>
    </section>
  );
}

function SortableCard({
  task,
  column,
  columns,
  count,
  index,
  labels,
  meta,
  today,
  onMove,
}: {
  task: TaskView;
  column: Column;
  columns: Column[];
  count: number;
  index: number;
  labels: LabelChip[];
  meta: TaskMeta | undefined;
  today: string;
  onMove: (taskId: string, colId: string, where: "top" | "bottom") => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });
  const style = { transform: CSS.Translate.toString(transform), transition };
  const [logOpen, setLogOpen] = useState(false);
  const on = listeners as
    | {
        onMouseDown?: React.MouseEventHandler;
        onTouchStart?: React.TouchEventHandler;
        onKeyDown?: React.KeyboardEventHandler;
      }
    | undefined;

  return (
    <>
      <li
        ref={setNodeRef}
        style={style}
        // Mouse/touch drag from anywhere on the card; keyboard drag from the handle only.
        onMouseDown={on?.onMouseDown}
        onTouchStart={on?.onTouchStart}
        className={cn("touch-manipulation", isDragging && "opacity-40")}
      >
        <CardBody
          task={task}
          today={today}
          labels={labels}
          meta={meta}
          handle={
            <button
              type="button"
              ref={setActivatorNodeRef}
              {...attributes}
              onKeyDown={on?.onKeyDown}
              aria-label={`Drag ${task.key}: ${task.title}`}
              className="-ml-1.5 grid h-5 w-4 shrink-0 cursor-grab place-items-center rounded-sm text-muted-foreground/40 transition-colors outline-none group-hover:text-muted-foreground hover:bg-muted focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
            >
              <GripVerticalIcon className="size-3.5" aria-hidden />
            </button>
          }
          menu={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  // Opening the menu must not start a drag.
                  onMouseDown={(e) => e.stopPropagation()}
                  className="-my-1 -mr-1.5 size-6 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                  aria-label={`Move “${task.title}”`}
                >
                  <MoreHorizontalIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {columns
                  .filter((c) => c.id !== column.id)
                  .map((c) => (
                    <DropdownMenuItem key={c.id} onSelect={() => onMove(task.id, c.id, "top")}>
                      <span className={cn("size-2 rounded-full", COLUMN_ACCENT[c.category])} aria-hidden />
                      <span className="truncate">{c.name}</span>
                    </DropdownMenuItem>
                  ))}
                {count > 1 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(task.id, column.id, "top")}>
                      <ArrowUpToLineIcon /> Top of column
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(task.id, column.id, "bottom")}>
                      <ArrowDownToLineIcon /> Bottom of column
                    </DropdownMenuItem>
                  </>
                )}
                {task.cadence === "once" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => setLogOpen(true)}>
                      <ClockIcon /> Log time
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          }
        />
      </li>
      {/* Outside the <li>: events from the (portalled) dialog would otherwise bubble into the drag listeners. */}
      {task.cadence === "once" && (
        <LogTimeDialog taskId={task.id} taskKey={task.key} taskTitle={task.title} open={logOpen} onOpenChange={setLogOpen} />
      )}
    </>
  );
}

function CardBody({
  task,
  today,
  labels,
  meta,
  handle,
  menu,
  overlay = false,
}: {
  task: TaskView;
  today: string;
  labels: LabelChip[];
  meta: TaskMeta | undefined;
  handle?: React.ReactNode;
  menu?: React.ReactNode;
  overlay?: boolean;
}) {
  const { open: openTask } = useOpenTask();
  const overdue = task.dueDate && task.status !== "done" && task.dueDate < today;
  const waiting = meta?.waiting ?? 0;
  return (
    <article
      className={cn(
        "group rounded-md border bg-card px-3 pt-2 pb-2.5 shadow-xs transition-[border-color,box-shadow] hover:border-foreground/15 hover:shadow-sm",
        overlay && "rotate-[1.5deg] cursor-grabbing border-foreground/15 shadow-lg shadow-foreground/10",
      )}
    >
      <div className="flex h-5 items-center gap-1">
        {handle ?? (
          <span className="-ml-1.5 grid h-5 w-4 place-items-center text-muted-foreground" aria-hidden>
            <GripVerticalIcon className="size-3.5" />
          </span>
        )}
        <TaskKey value={task.key} />
        <TaskTypeIcon type={task.type} className="ml-1" />
        {isEstimatedInPoints(task) && <PointsChip points={pointsOf(task)} className="ml-1 h-4 min-w-4 text-[10px]" />}
        <span className="flex-1" />
        {menu}
      </div>
      <button
        type="button"
        onClick={() => openTask(task.key)}
        className={cn(
          "mt-1 block w-full rounded-sm text-left text-sm leading-snug font-medium break-words",
          "hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card focus-visible:outline-none",
          task.status === "done" && "text-muted-foreground line-through decoration-muted-foreground/50",
        )}
      >
        {task.title}
      </button>
      {task.notes && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{task.notes}</p>}
      {labels.length > 0 && <LabelChips labels={labels} className="mt-2" />}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
        <PriorityBadge priority={task.priority} />
        {waiting > 0 && <WaitingBadge count={waiting} />}
        {task.dueDate && (
          <span
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap tabular-nums",
              overdue ? "font-medium text-destructive" : "text-muted-foreground",
            )}
          >
            <CalendarIcon className="size-3" aria-hidden />
            <span className="sr-only">{overdue ? "Overdue, due" : "Due"}</span>
            {shortDay(task.dueDate, today)}
          </span>
        )}
        {meta?.checklist && <ChecklistBadge done={meta.checklist.done} total={meta.checklist.total} />}
        <PersonAvatar name={task.assigneeName} className="ml-auto" />
      </div>
    </article>
  );
}

/** Owner/admin: set or clear a column's work-in-progress limit. */
function WipLimitButton({
  projectId,
  columnKey,
  columnName,
  wip,
  onSaved,
}: {
  projectId: string;
  columnKey: string;
  columnName: string;
  wip: number | null;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(wip ? String(wip) : "");
  const [pending, start] = useTransition();
  function save(next: number | null) {
    start(async () => {
      const res = await setWipLimit(projectId, columnKey, next);
      if (!res.ok) return void toast.error(res.error);
      toast.success(next === null ? `${columnName}: no limit` : `${columnName}: limit ${next}`);
      setOpen(false);
      onSaved();
    });
  }
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setValue(wip ? String(wip) : "");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:bg-background hover:text-foreground"
          aria-label={`Work in progress limit for ${columnName}`}
        >
          <GaugeIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 space-y-2 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save(value.trim() ? Number(value) : null);
          }}
          className="space-y-2"
        >
          <label htmlFor={`wip-${columnKey}`} className="text-xs font-medium">
            Work in progress limit
          </label>
          <Input
            id={`wip-${columnKey}`}
            type="number"
            min={1}
            max={99}
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="No limit"
            className="h-8"
          />
          <p className="text-[11px] text-muted-foreground">The column turns red when it holds more than this.</p>
          <div className="flex justify-end gap-1.5">
            {wip !== null && (
              <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => save(null)}>
                Remove
              </Button>
            )}
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
