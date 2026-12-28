import "server-only";
import { randomUUID } from "node:crypto";
import { db, schema } from "./db";
import { decrypt, encrypt } from "./crypto";
import { onActivity } from "./notify";
import { emitActivityWebhooks } from "./webhooks/activity";

export type ActivityKind =
  | "created"
  | "status"
  | "assignee"
  | "priority"
  | "due"
  | "title"
  | "notes"
  | "size"
  | "type"
  | "points"
  | "estimate"
  | "remaining"
  | "parent"
  | "goal"
  | "cycle"
  | "release"
  | "field"
  | "label_added"
  | "label_removed"
  | "comment"
  | "checklist_added"
  | "checklist_done"
  | "dependency_added"
  | "dependency_removed"
  | "time_logged"
  | "attachment_added"
  | "attachment_removed"
  | "moved"
  | "checkin";

export type ActivityData = Record<string, unknown>;

export type ActivityEvent = {
  id: string;
  taskId: string;
  actorId: string | null;
  kind: ActivityKind;
  data: ActivityData;
  createdAt: Date;
};

/** Encryption context for `task_activity.data`. */
export const activityCtx = (id: string) => `activity:${id}:data`;

/** Decrypts a `task_activity` row's `data` column (returns {} if empty or unreadable). */
export function decodeActivityData(id: string, data: string | null): ActivityData {
  if (!data) return {};
  try {
    return JSON.parse(decrypt(data, activityCtx(id))) as ActivityData;
  } catch {
    return {};
  }
}

/**
 * Appends an activity row (data encrypted) and hands the event to `onActivity`.
 * Never throws into the caller: failures are logged and null is returned.
 */
export async function recordActivity(input: {
  taskId: string;
  actorId: string | null;
  kind: ActivityKind;
  data?: ActivityData;
}): Promise<ActivityEvent | null> {
  try {
    const id = randomUUID();
    const createdAt = new Date();
    const data = input.data ?? {};
    await db.insert(schema.taskActivity).values({
      id,
      taskId: input.taskId,
      actorId: input.actorId,
      kind: input.kind,
      data: encrypt(JSON.stringify(data), activityCtx(id)),
      createdAt,
    });
    const event: ActivityEvent = { id, taskId: input.taskId, actorId: input.actorId, kind: input.kind, data, createdAt };
    try {
      await onActivity(event);
    } catch (err) {
      console.error("[activity] onActivity failed", err);
    }
    emitActivityWebhooks(event); // outgoing webhooks (fire-and-forget, after the response)
    return event;
  } catch (err) {
    console.error("[activity] failed to record", input.kind, err);
    return null;
  }
}
