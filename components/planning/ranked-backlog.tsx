"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { GripVerticalIcon } from "lucide-react";
import { rankBacklog } from "@/app/actions/scrum";
import type { PlanTask } from "@/lib/planning";
import { cn } from "@/lib/utils";
import { PlanTaskRow, type MoveTarget } from "./plan-task-row";
import { setDragItem } from "./drop-target";

/**
 * The product backlog in priority order. With `canRank`, drag a row by its handle,
 * or focus the handle and press ↑ / ↓ (Home / End for top and bottom).
 * Give it `key={ids}` so it re-reads the order when the server's list changes.
 */
export function RankedBacklog({
  projectId,
  tasks,
  targets,
  canRank,
  empty,
}: {
  projectId: string;
  tasks: PlanTask[];
  targets: MoveTarget[];
  canRank: boolean;
  empty: string;
}) {
  const [order, setOrder] = useState(tasks);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [, start] = useTransition();

  if (!order.length) return <p className="px-4 py-5 text-center text-xs text-muted-foreground">{empty}</p>;

  function save(next: PlanTask[], moved: PlanTask) {
    const prev = order;
    setOrder(next);
    const pos = next.findIndex((t) => t.id === moved.id) + 1;
    setAnnounce(`${moved.key} moved to position ${pos} of ${next.length}.`);
    start(async () => {
      const res = await rankBacklog(projectId, next.map((t) => t.id));
      if (!res.ok) {
        setOrder(prev);
        toast.error(res.error);
      }
    });
  }

  function move(id: string, to: number) {
    const from = order.findIndex((t) => t.id === id);
    if (from < 0) return;
    const clamped = Math.max(0, Math.min(order.length - 1, to));
    if (clamped === from) return;
    const next = [...order];
    const [item] = next.splice(from, 1);
    next.splice(clamped, 0, item);
    save(next, item);
  }

  return (
    <>
      <ol className="divide-y" aria-label="Product backlog, highest priority first">
        {order.map((t, i) => (
          <PlanTaskRow
            key={t.id}
            task={t}
            targets={targets}
            rowProps={
              canRank
                ? {
                    onDragOver: (e) => {
                      if (!dragId) return;
                      e.preventDefault();
                      setOverId(t.id);
                    },
                    onDrop: (e) => {
                      e.preventDefault();
                      if (dragId && dragId !== t.id) move(dragId, i);
                      setDragId(null);
                      setOverId(null);
                    },
                    className: cn(dragId === t.id && "opacity-50", overId === t.id && dragId !== t.id && "shadow-[inset_0_2px_0_var(--primary)]"),
                  }
                : undefined
            }
            handle={
              <span className="flex w-9 shrink-0 items-center gap-0.5">
                {canRank ? (
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      setDragId(t.id);
                      setDragItem(e, { id: t.id, key: t.key, cycleId: null, releaseId: t.releaseId });
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverId(null);
                    }}
                    onKeyDown={(e) => {
                      const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: order.length - 1 }[e.key];
                      if (to === undefined) return;
                      e.preventDefault();
                      move(t.id, to);
                      requestAnimationFrame(() => document.getElementById(`rank-${t.id}`)?.focus());
                    }}
                    id={`rank-${t.id}`}
                    aria-label={`Reorder ${t.key}, position ${i + 1} of ${order.length}. Use arrow keys to move.`}
                    className="-ml-1 grid size-6 cursor-grab place-items-center rounded text-muted-foreground/60 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:cursor-grabbing"
                  >
                    <GripVerticalIcon className="size-3.5" aria-hidden />
                  </button>
                ) : (
                  <span
                    draggable
                    onDragStart={(e) => setDragItem(e, { id: t.id, key: t.key, cycleId: null, releaseId: t.releaseId })}
                    className="-ml-1 grid size-6 cursor-grab place-items-center rounded text-muted-foreground/60 hover:bg-muted"
                    title="Drag onto a release or sprint"
                    aria-hidden
                  >
                    <GripVerticalIcon className="size-3.5" />
                  </span>
                )}
                <span className="w-4 text-right text-[11px] text-muted-foreground tabular-nums" aria-hidden>
                  {i + 1}
                </span>
              </span>
            }
          />
        ))}
      </ol>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </>
  );
}
