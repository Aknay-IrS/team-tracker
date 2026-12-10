"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser, type CurrentUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";
import { decodeActivityData, recordActivity } from "@/lib/activity";
import { parseMentionIds, plainText, stripMentions } from "@/components/mentions/format";
import type { ActionResult } from "./work";

/* Encryption contexts owned by this module. */
const commentCtx = { body: (id: string) => `comment:${id}:body` };

const MAX_BODY = 5000;
const UUID = z.string().uuid();

export type MentionablePerson = { id: string; name: string; email: string };

export type CommentView = {
  id: string;
  authorId: string | null;
  authorName: string;
  /** Stored form, with `@[Name](userId)` mention tokens. */
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  canEdit: boolean;
  canDelete: boolean;
};

export type CommentsResult =
  | {
      ok: true;
      comments: CommentView[];
      /** People who can see the task (the @mention list). */
      people: MentionablePerson[];
      me: { id: string; name: string; isAdmin: boolean };
    }
  | { ok: false; error: string };

export type CommentWriteResult = { ok: true; comment: CommentView } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });

const safeDecrypt = (v: string, c: string) => {
  try {
    return decrypt(v, c);
  } catch {
    return "";
  }
};

/** People who can access the task: project members, or creator + assignee of a personal task. */
async function mentionablePeople(taskId: string): Promise<MentionablePerson[]> {
  const [task] = await db
    .select({ projectId: schema.tasks.projectId, createdById: schema.tasks.createdById, assigneeId: schema.tasks.assigneeId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  if (!task) return [];
  const u = schema.users;
  const cols = { id: u.id, name: u.name, email: u.email };
  if (task.projectId) {
    return db
      .select(cols)
      .from(schema.projectMembers)
      .innerJoin(u, eq(u.id, schema.projectMembers.userId))
      .where(and(eq(schema.projectMembers.projectId, task.projectId), eq(u.status, "active")))
      .orderBy(asc(u.name));
  }
  const ids = [task.createdById, task.assigneeId].filter((x): x is string => Boolean(x));
  if (!ids.length) return [];
  return db
    .select(cols)
    .from(u)
    .where(and(inArray(u.id, ids), eq(u.status, "active")))
    .orderBy(asc(u.name));
}

function toView(
  user: CurrentUser,
  row: { id: string; authorId: string | null; body: string; createdAt: Date; editedAt: Date | null },
  authorName: string | null,
): CommentView {
  const mine = row.authorId === user.id;
  return {
    id: row.id,
    authorId: row.authorId,
    authorName: authorName ?? "Former member",
    body: safeDecrypt(row.body, commentCtx.body(row.id)),
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    canEdit: mine,
    canDelete: mine || user.role === "admin",
  };
}

/**
 * Validates a submitted body; mention tokens for people who can't see the task are
 * turned into plain "@Name" text. Returns the clean body and the mentioned ids.
 */
function cleanBody(raw: string, people: MentionablePerson[]): { body: string; mentions: string[] } | { error: string } {
  const allowed = new Set(people.map((p) => p.id));
  const body = stripMentions(raw.replace(/\r\n/g, "\n"), (id) => allowed.has(id)).trim();
  if (!body) return { error: "Write something first." };
  if (plainText(body).length > MAX_BODY) return { error: `Comments can be up to ${MAX_BODY} characters.` };
  return { body, mentions: parseMentionIds(body) };
}

const BodyInput = z.string().max(MAX_BODY * 3, `Comments can be up to ${MAX_BODY} characters.`);

/* ─── Reads ───────────────────────────────────────────────────────────────── */

export async function listComments(taskId: string): Promise<CommentsResult> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const c = schema.taskComments;
  const [rows, people] = await Promise.all([
    db
      .select({ id: c.id, authorId: c.authorId, body: c.body, createdAt: c.createdAt, editedAt: c.editedAt, authorName: schema.users.name })
      .from(c)
      .leftJoin(schema.users, eq(schema.users.id, c.authorId))
      .where(eq(c.taskId, taskId))
      .orderBy(asc(c.createdAt))
      .limit(500),
    mentionablePeople(taskId),
  ]);
  return {
    ok: true,
    comments: rows.map((r) => toView(user, r, r.authorName)),
    people,
    me: { id: user.id, name: user.name, isAdmin: user.role === "admin" },
  };
}

/* ─── Writes ──────────────────────────────────────────────────────────────── */

export async function addComment(taskId: string, rawBody: string): Promise<CommentWriteResult> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const parsed = BodyInput.safeParse(rawBody);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const clean = cleanBody(parsed.data, await mentionablePeople(taskId));
  if ("error" in clean) return fail(clean.error);

  const id = randomUUID();
  const createdAt = new Date();
  await db.insert(schema.taskComments).values({
    id,
    taskId,
    authorId: user.id,
    body: encrypt(clean.body, commentCtx.body(id)),
    createdAt,
  });
  // No comment text in activity data: only the id and who was mentioned.
  await recordActivity({ taskId, actorId: user.id, kind: "comment", data: { commentId: id, mentions: clean.mentions } });
  changed();
  return {
    ok: true,
    comment: { id, authorId: user.id, authorName: user.name, body: clean.body, createdAt, editedAt: null, canEdit: true, canDelete: true },
  };
}

async function loadOwnComment(user: CurrentUser, id: string, purpose: "edit" | "delete") {
  if (!UUID.safeParse(id).success) return null;
  const [row] = await db.select().from(schema.taskComments).where(eq(schema.taskComments.id, id));
  if (!row || !(await canAccessTask(user, row.taskId))) return null;
  const allowed = row.authorId === user.id || (purpose === "delete" && user.role === "admin");
  return allowed ? row : null;
}

export async function editComment(id: string, rawBody: string): Promise<CommentWriteResult> {
  const user = await requireUser();
  const row = await loadOwnComment(user, id, "edit");
  if (!row) return fail("You can only edit your own comments.");
  const parsed = BodyInput.safeParse(rawBody);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const clean = cleanBody(parsed.data, await mentionablePeople(row.taskId));
  if ("error" in clean) return fail(clean.error);

  const before = parseMentionIds(safeDecrypt(row.body, commentCtx.body(id)));
  const editedAt = new Date();
  const body = encrypt(clean.body, commentCtx.body(id));
  await db.update(schema.taskComments).set({ body, editedAt }).where(eq(schema.taskComments.id, id));

  // People newly mentioned by the edit still get notified (same event shape as a new comment).
  const added = clean.mentions.filter((m) => !before.includes(m));
  if (added.length) {
    await recordActivity({
      taskId: row.taskId,
      actorId: user.id,
      kind: "comment",
      data: { commentId: id, mentions: added, action: "edit" },
    });
  }
  changed();
  return { ok: true, comment: { ...toView(user, row, user.name), body: clean.body, editedAt } };
}

export async function deleteComment(id: string): Promise<ActionResult> {
  const user = await requireUser();
  const row = await loadOwnComment(user, id, "delete");
  if (!row) return fail("You can only delete your own comments.");
  await db.delete(schema.taskComments).where(eq(schema.taskComments.id, id));
  changed();
  return { ok: true, id };
}

/* ─── Activity timeline ───────────────────────────────────────────────────── */

export type ActivityItem = {
  id: string;
  kind: string;
  actorId: string | null;
  actorName: string;
  data: Record<string, unknown>;
  createdAt: Date;
};

export type ActivityResult =
  | {
      ok: true;
      items: ActivityItem[];
      /** Names for user ids referenced in `data` (e.g. assignee from / to). */
      names: Record<string, string>;
      total: number;
    }
  | { ok: false; error: string };

const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.safeParse(v).success;

/**
 * Latest activity for a task, newest first (decrypted, user ids resolved to names).
 * `comment` events are left out: the comments themselves are shown above the timeline.
 */
export async function listActivity(taskId: string, limit = 50): Promise<ActivityResult> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const take = Math.min(Math.max(Math.trunc(Number(limit)) || 50, 1), 500);
  const a = schema.taskActivity;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({ id: a.id, kind: a.kind, actorId: a.actorId, data: a.data, createdAt: a.createdAt, actorName: schema.users.name })
      .from(a)
      .leftJoin(schema.users, eq(schema.users.id, a.actorId))
      .where(and(eq(a.taskId, taskId), ne(a.kind, "comment")))
      .orderBy(desc(a.createdAt), desc(a.id))
      .limit(take),
    db.select({ total: count() }).from(a).where(and(eq(a.taskId, taskId), ne(a.kind, "comment"))),
  ]);

  const items: ActivityItem[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    actorId: r.actorId,
    actorName: r.actorName ?? "Someone",
    data: decodeActivityData(r.id, r.data),
    createdAt: r.createdAt,
  }));

  // Resolve user ids that appear in data (assignee changes).
  const ids = new Set<string>();
  for (const it of items) {
    for (const key of ["from", "to", "userId"]) if (it.kind === "assignee" && isUuid(it.data[key])) ids.add(it.data[key]);
  }
  const names: Record<string, string> = {};
  if (ids.size) {
    const people = await db
      .select({ id: schema.users.id, name: schema.users.name })
      .from(schema.users)
      .where(inArray(schema.users.id, [...ids]));
    for (const p of people) names[p.id] = p.name;
  }
  return { ok: true, items, names, total: Number(total) };
}
