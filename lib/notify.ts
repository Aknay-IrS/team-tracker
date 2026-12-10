import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";
import type { ActivityEvent } from "./activity";

// Owned by the Notifications agent: Foundation ships the contract only.

export type NotificationKind = "mention" | "assigned" | "comment" | "status" | "blocker" | "report";

/** Called by `recordActivity` after every activity row is written. Must not throw. */
export async function onActivity(event: ActivityEvent): Promise<void> {
  void event;
}

/** Subscribes a user to a task's updates (idempotent). */
export async function watch(taskId: string, userId: string): Promise<void> {
  await db.insert(schema.taskWatchers).values({ taskId, userId }).onConflictDoNothing();
}

export async function unwatch(taskId: string, userId: string): Promise<void> {
  await db
    .delete(schema.taskWatchers)
    .where(and(eq(schema.taskWatchers.taskId, taskId), eq(schema.taskWatchers.userId, userId)));
}
