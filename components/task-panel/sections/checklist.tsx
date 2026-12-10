"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CornerDownRightIcon,
  GripVerticalIcon,
  ListTreeIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
} from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/tasks/badges";
import {
  addChecklistItem,
  deleteChecklistItem,
  editChecklistItem,
  getChecklist,
  promoteChecklistItem,
  reorderChecklist,
  setChecklistItemDone,
  type ChecklistData,
  type ChecklistItemView,
  type LinkedTask,
} from "@/app/actions/checklist";
import { cn } from "@/lib/utils";
import type { TaskSectionProps } from "../types";
import { announceTaskActivity } from "./activity";
import { TaskSection } from "../task-section";
import { useOpenTask } from "../use-open-task";

type Result = { ok: boolean; error?: string };

export function ChecklistSection({ taskId, canEdit }: TaskSectionProps) {
  const { open } = useOpenTask();
  const [data, setData] = useState<ChecklistData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await getChecklist(taskId);
      if (cancelled) return;
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else setError(res.error);
    })().catch(() => !cancelled && setError("Couldn't load the checklist."));
    return () => {
      cancelled = true;
    };
  }, [taskId, version]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function run(call: () => Promise<Result>, after?: () => void) {
    start(async () => {
      const res = await call();
      if (!res.ok) toast.error(res.error ?? "Something went wrong.");
      else after?.();
      if (res.ok) announceTaskActivity(taskId);
      reload();
    });
  }

  const items = data?.items ?? [];
  const doneCount = items.filter((i) => i.done).length;

  function setItems(next: ChecklistItemView[]) {
    setData((d) => (d ? { ...d, items: next } : d));
  }

  function add() {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    run(() => addChecklistItem(taskId, text));
    addRef.current?.focus();
  }

  function toggle(item: ChecklistItemView, done: boolean) {
    setItems(items.map((i) => (i.id === item.id ? { ...i, done } : i)));
    run(() => setChecklistItemDone(item.id, done));
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const next = arrayMove(items, from, to);
    setItems(next);
    run(() => reorderChecklist(taskId, next.map((i) => i.id)));
  }

  function onDragEnd(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    move(
      items.findIndex((i) => i.id === e.active.id),
      items.findIndex((i) => i.id === e.over!.id),
    );
  }

  function promote(item: ChecklistItemView) {
    start(async () => {
      const res = await promoteChecklistItem(item.id);
      if (!res.ok) toast.error(res.error);
      else {
        const key = res.key;
        toast.success(key ? `Created ${key}` : "Task created", key ? { action: { label: "Open", onClick: () => open(key) } } : undefined);
      }
      reload();
    });
  }

  return (
    <TaskSection
      title="Checklist"
      actions={
        items.length > 0 ? (
          <span className="text-xs text-muted-foreground tabular-nums" aria-label={`${doneCount} of ${items.length} done`}>
            {doneCount}/{items.length}
          </span>
        ) : undefined
      }
    >
      {data?.parent && <ParentLink parent={data.parent} onOpen={open} />}

      {!data && !error && <div className="h-8 animate-pulse rounded-md bg-muted/60" aria-busy="true" aria-label="Loading checklist" />}
      {error && <p className="text-xs text-destructive">{error}</p>}

      {data && (
        <div className={cn("space-y-1.5", pending && "cursor-progress")}>
          {items.length > 0 && (
            <div
              className="h-1 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-label="Checklist progress"
              aria-valuemin={0}
              aria-valuemax={items.length}
              aria-valuenow={doneCount}
            >
              <div
                className={cn("h-full rounded-full transition-all", doneCount === items.length ? "bg-success" : "bg-primary")}
                style={{ width: `${(doneCount / items.length) * 100}%` }}
              />
            </div>
          )}

          {items.length > 0 && (
            <DndContext id={`checklist-${taskId}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
                <ul className="-mx-1.5" aria-label="Checklist items">
                  {items.map((item, index) => (
                    <ChecklistRow
                      key={item.id}
                      item={item}
                      index={index}
                      count={items.length}
                      canEdit={canEdit}
                      disabled={pending}
                      onToggle={(done) => toggle(item, done)}
                      onSave={(text) => {
                        setItems(items.map((i) => (i.id === item.id ? { ...i, text } : i)));
                        run(() => editChecklistItem(item.id, text));
                      }}
                      onMove={(dir) => move(index, index + dir)}
                      onPromote={() => promote(item)}
                      onDelete={() => {
                        setItems(items.filter((i) => i.id !== item.id));
                        run(() => deleteChecklistItem(item.id));
                      }}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}

          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <label htmlFor={`checklist-add-${taskId}`} className="sr-only">
                Add a checklist item
              </label>
              <Input
                id={`checklist-add-${taskId}`}
                ref={addRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setDraft("")}
                placeholder="Add an item, press Enter"
                maxLength={300}
                className="h-8 text-sm"
              />
            </form>
          )}
          {!canEdit && items.length === 0 && <p className="text-xs text-muted-foreground">No checklist.</p>}

          {data.children.length > 0 && <SubTasks tasks={data.children} onOpen={open} />}
        </div>
      )}
    </TaskSection>
  );
}

function ParentLink({ parent, onOpen }: { parent: LinkedTask; onOpen: (key: string) => void }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <CornerDownRightIcon className="size-3.5 shrink-0" aria-hidden />
      Sub-task of
      <button
        type="button"
        onClick={() => onOpen(parent.key)}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-sm text-foreground/80 outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <span className="font-mono font-medium">{parent.key}</span>
        <span className="truncate">{parent.title}</span>
      </button>
    </p>
  );
}

function SubTasks({ tasks, onOpen }: { tasks: LinkedTask[]; onOpen: (key: string) => void }) {
  return (
    <div className="pt-2">
      <h4 className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <ListTreeIcon className="size-3.5" aria-hidden />
        Sub-tasks
        <span className="tabular-nums">
          {tasks.filter((t) => t.status === "done").length}/{tasks.length}
        </span>
      </h4>
      <ul className="-mx-1.5">
        {tasks.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onOpen(t.key)}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <span className="shrink-0 font-mono text-xs text-muted-foreground">{t.key}</span>
              <span className={cn("min-w-0 flex-1 truncate", t.status === "done" && "text-muted-foreground line-through")}>
                {t.title}
              </span>
              <StatusBadge status={t.status} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChecklistRow({
  item,
  index,
  count,
  canEdit,
  disabled,
  onToggle,
  onSave,
  onMove,
  onPromote,
  onDelete,
}: {
  item: ChecklistItemView;
  index: number;
  count: number;
  canEdit: boolean;
  disabled: boolean;
  onToggle: (done: boolean) => void;
  onSave: (text: string) => void;
  onMove: (dir: -1 | 1) => void;
  onPromote: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: !canEdit,
  });
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(item.text);
  // "Edit" from the menu: keep focus in the new input instead of returning it to the trigger.
  const editFromMenu = useRef(false);

  function commit() {
    setEditing(false);
    const next = text.trim();
    if (!next) return setText(item.text);
    if (next !== item.text) onSave(next);
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "group/item flex min-h-8 items-center gap-1.5 rounded-md px-1.5 hover:bg-muted/60 has-focus-visible:bg-muted/60",
        isDragging && "relative z-10 bg-background shadow-md ring-1 ring-border",
      )}
    >
      {canEdit && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Reorder "${item.text}"`}
          className="-ml-1 grid h-6 w-4 shrink-0 cursor-grab touch-none place-items-center rounded-sm text-muted-foreground/60 opacity-0 outline-none group-hover/item:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/60 active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3.5" aria-hidden />
        </button>
      )}
      <Checkbox
        checked={item.done}
        disabled={!canEdit}
        onCheckedChange={(v) => onToggle(v === true)}
        aria-label={`${item.done ? "Mark not done" : "Mark done"}: ${item.text}`}
      />
      {editing ? (
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              setText(item.text);
              setEditing(false);
            }
          }}
          maxLength={300}
          aria-label="Edit checklist item"
          className="h-7 flex-1 text-sm"
        />
      ) : (
        <span
          className={cn(
            "min-w-0 flex-1 py-1 text-sm break-words",
            item.done && "text-muted-foreground line-through",
            canEdit && "cursor-text",
          )}
          onDoubleClick={() => canEdit && setEditing(true)}
          onClick={() => canEdit && setEditing(true)}
        >
          {item.text}
        </span>
      )}
      {canEdit && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={disabled}
              aria-label={`Actions for "${item.text}"`}
              className={cn(
                "shrink-0 text-muted-foreground opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100",
                editing && "hidden",
              )}
            >
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-44"
            onCloseAutoFocus={(e) => {
              if (editFromMenu.current) e.preventDefault();
              editFromMenu.current = false;
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                editFromMenu.current = true;
                setEditing(true);
              }}
            >
              <PencilIcon /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(-1)}>
              <ArrowUpIcon /> Move up
            </DropdownMenuItem>
            <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(1)}>
              <ArrowDownIcon /> Move down
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onPromote}>
              <SquareArrowOutUpRightIcon /> Promote to task
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2Icon /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}
