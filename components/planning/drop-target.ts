"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { placeItem } from "@/app/actions/cycles";
import type { Place } from "@/lib/planning";

/** Drag payload for a backlog / sprint row (Tuleap: drag'n drop between backlogs). */
export const ITEM_MIME = "application/x-tt-item";
export type DragItem = { id: string; key: string; cycleId: string | null; releaseId: string | null };

export function setDragItem(e: React.DragEvent, item: DragItem) {
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData(ITEM_MIME, JSON.stringify(item));
  e.dataTransfer.setData("text/plain", item.key);
}

/**
 * Moves an item. Adding to a running sprint asks first (Scrum: scope changes are agreed, not slipped in):
 * the toast offers "Add anyway".
 */
export async function runPlace(input: { taskId: string; key: string } & Place, label: string): Promise<boolean> {
  const { key, ...place } = input;
  const res = await placeItem(place);
  if (res.ok) {
    toast.success(`Moved ${key} to ${label}`);
    return true;
  }
  if ("needsConfirm" in res) {
    toast.warning(res.error, {
      duration: 12000,
      action: {
        label: "Add anyway",
        onClick: async () => {
          const again = await placeItem({ ...place, confirmed: true });
          if (again.ok) toast.success(`Moved ${key} to ${label}`);
          else toast.error(again.error);
        },
      },
    });
    return false;
  }
  toast.error(res.error);
  return false;
}

/** Props that make an element accept dropped rows and move them to `place`. */
export function useDropTarget(place: Place, label: string) {
  const [over, setOver] = useState(false);
  const [pending, start] = useTransition();
  const accepts = (e: React.DragEvent) => e.dataTransfer.types.includes(ITEM_MIME);
  return {
    over,
    pending,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!accepts(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (!over) setOver(true);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        if (!accepts(e)) return;
        let item: DragItem;
        try {
          item = JSON.parse(e.dataTransfer.getData(ITEM_MIME));
        } catch {
          return;
        }
        if (item.cycleId === place.cycleId && (place.cycleId || item.releaseId === place.releaseId)) return; // already here
        e.preventDefault();
        start(async () => {
          await runPlace({ taskId: item.id, key: item.key, ...place }, label);
        });
      },
    },
  };
}
