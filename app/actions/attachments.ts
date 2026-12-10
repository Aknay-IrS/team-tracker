"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { asc, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt, encryptBytes } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import type { ActionResult } from "./work";

/* Encryption contexts owned by this module (the download route uses the same strings). */
const attachmentCtx = {
  filename: (id: string) => `attachment:${id}:filename`,
  data: (id: string) => `attachment:${id}:data`,
};

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PER_TASK = 50;
const UUID = z.string().uuid();

export type AttachmentView = {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  uploaderId: string | null;
  uploaderName: string;
  createdAt: Date;
  canDelete: boolean;
};

export type AttachmentsResult = { ok: true; items: AttachmentView[] } | { ok: false; error: string };
export type UploadResult = { ok: true; item: AttachmentView } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });

/** Keeps a display-safe file name: no path, no control characters, bounded length. */
function cleanFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, "").replace(/\s+/g, " ").trim();
  if (!clean || clean === "." || clean === "..") return "file";
  if (clean.length <= 200) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 12 ? clean.slice(dot) : "";
  return clean.slice(0, 200 - ext.length) + ext;
}

/** MIME type as declared by the browser, only kept if well-formed (it's informational; downloads are always octet-stream). */
function cleanType(type: string): string {
  const t = type.toLowerCase().split(";")[0].trim();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(t) ? t : "application/octet-stream";
}

const safeDecrypt = (v: string, c: string) => {
  try {
    return decrypt(v, c);
  } catch {
    return "file";
  }
};

export async function listAttachments(taskId: string): Promise<AttachmentsResult> {
  const user = await requireUser();
  if (!UUID.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const a = schema.attachments;
  // Never select `data` here: lists stay small.
  const rows = await db
    .select({
      id: a.id,
      filename: a.filename,
      contentType: a.contentType,
      size: a.size,
      uploaderId: a.uploaderId,
      createdAt: a.createdAt,
      uploaderName: schema.users.name,
    })
    .from(a)
    .leftJoin(schema.users, eq(schema.users.id, a.uploaderId))
    .where(eq(a.taskId, taskId))
    .orderBy(asc(a.createdAt));
  return {
    ok: true,
    items: rows.map((r) => ({
      id: r.id,
      filename: safeDecrypt(r.filename, attachmentCtx.filename(r.id)),
      contentType: r.contentType,
      size: r.size,
      uploaderId: r.uploaderId,
      uploaderName: r.uploaderName ?? "Former member",
      createdAt: r.createdAt,
      canDelete: r.uploaderId === user.id || user.role === "admin",
    })),
  };
}

/** FormData: `taskId`, `file`. Max 4 MB; bytes and name are encrypted at rest. */
export async function uploadAttachment(form: FormData): Promise<UploadResult> {
  const user = await requireUser();
  const taskId = form.get("taskId");
  const file = form.get("file");
  if (typeof taskId !== "string" || !UUID.safeParse(taskId).success) return fail("Task not found.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  if (!(file instanceof File)) return fail("Choose a file to upload.");
  if (file.size === 0) return fail("That file is empty.");
  if (file.size > MAX_BYTES) return fail("Files can be up to 4 MB.");

  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.attachments)
    .where(eq(schema.attachments.taskId, taskId));
  if (Number(n) >= MAX_PER_TASK) return fail(`A task can have up to ${MAX_PER_TASK} attachments.`);

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.length > MAX_BYTES) return fail("Files can be up to 4 MB.");

  const id = randomUUID();
  const filename = cleanFilename(file.name);
  const contentType = cleanType(file.type);
  const createdAt = new Date();
  await db.insert(schema.attachments).values({
    id,
    taskId,
    uploaderId: user.id,
    filename: encrypt(filename, attachmentCtx.filename(id)),
    contentType,
    size: bytes.length,
    data: encryptBytes(bytes, attachmentCtx.data(id)),
    createdAt,
  });
  await recordActivity({ taskId, actorId: user.id, kind: "attachment_added", data: { attachmentId: id, filename } });
  changed();
  return {
    ok: true,
    item: { id, filename, contentType, size: bytes.length, uploaderId: user.id, uploaderName: user.name, createdAt, canDelete: true },
  };
}

export async function deleteAttachment(id: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!UUID.safeParse(id).success) return fail("Attachment not found.");
  const a = schema.attachments;
  const [row] = await db
    .select({ id: a.id, taskId: a.taskId, uploaderId: a.uploaderId, filename: a.filename })
    .from(a)
    .where(eq(a.id, id));
  if (!row || !(await canAccessTask(user, row.taskId))) return fail("Attachment not found.");
  if (row.uploaderId !== user.id && user.role !== "admin") return fail("You can only delete files you uploaded.");
  await db.delete(a).where(eq(a.id, id));
  await recordActivity({
    taskId: row.taskId,
    actorId: user.id,
    kind: "attachment_removed",
    data: { attachmentId: id, filename: safeDecrypt(row.filename, attachmentCtx.filename(id)) },
  });
  changed();
  return { ok: true, id };
}
