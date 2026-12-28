"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt, encryptOpt } from "@/lib/crypto";
import { canAccessProject, canAccessTask, canManageProject } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { planCtx } from "@/lib/planning";
import { loadReleases } from "@/lib/releases";
import type { ReleaseStatus } from "@/lib/db/schema";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });
const id = z.string().uuid();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal("").transform(() => undefined));

const ReleaseInput = z
  .object({
    id: id.optional(),
    projectId: id,
    name: z.string().trim().min(1, "Give the release a name, like v1.4.").max(80, "Keep the name under 80 characters."),
    description: z.string().trim().max(2000).optional(),
    startDate: day,
    releaseDate: day,
  })
  .refine((r) => !r.startDate || !r.releaseDate || r.startDate <= r.releaseDate, {
    message: "The release date can't be before the start date.",
  });
export type ReleaseInput = z.input<typeof ReleaseInput>;

const MANAGE = "Only the project owner or an admin can manage releases.";

async function loadRelease(releaseId: string) {
  if (!id.safeParse(releaseId).success) return null;
  const [r] = await db.select().from(schema.releases).where(eq(schema.releases.id, releaseId));
  return r ?? null;
}

const nameOf = (r: { id: string; name: string }) => {
  try {
    return decrypt(r.name, planCtx.releaseName(r.id));
  } catch {
    return "(unreadable)";
  }
};

export async function saveRelease(input: ReleaseInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = ReleaseInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const r = parsed.data;
  if (!(await canManageProject(user, r.projectId))) return fail(MANAGE);

  if (r.id) {
    const prev = await loadRelease(r.id);
    if (!prev || prev.projectId !== r.projectId) return fail("Release not found.");
    await db
      .update(schema.releases)
      .set({
        name: encrypt(r.name, planCtx.releaseName(r.id)),
        description: encryptOpt(r.description, planCtx.releaseDesc(r.id)),
        startDate: r.startDate ?? null,
        releaseDate: r.releaseDate ?? null,
      })
      .where(eq(schema.releases.id, r.id));
    changed();
    return { ok: true, id: r.id };
  }

  const newId = randomUUID();
  await db.insert(schema.releases).values({
    id: newId,
    projectId: r.projectId,
    name: encrypt(r.name, planCtx.releaseName(newId)),
    description: encryptOpt(r.description, planCtx.releaseDesc(newId)),
    startDate: r.startDate ?? null,
    releaseDate: r.releaseDate ?? null,
  });
  changed();
  return { ok: true, id: newId };
}

/** Planned → in progress → released (and back). Releasing saves drafted notes if none were written. */
export async function setReleaseStatus(releaseId: string, status: ReleaseStatus): Promise<ActionResult> {
  const user = await requireUser();
  if (!z.enum(["planned", "in_progress", "released"]).safeParse(status).success) return fail("Invalid status.");
  const r = await loadRelease(releaseId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Release not found.");
  if (!(await canManageProject(user, r.projectId))) return fail(MANAGE);
  if (r.status === status) return { ok: true };

  const patch: Partial<typeof schema.releases.$inferInsert> = { status };
  if (status === "released") {
    patch.releasedAt = new Date();
    if (!r.notes) {
      const data = await loadReleases(user, r.projectId);
      const view = data.releases.find((x) => x.id === r.id);
      if (view) patch.notes = encrypt(view.draftNotes, planCtx.releaseNotes(r.id));
    }
  } else patch.releasedAt = null;
  await db.update(schema.releases).set(patch).where(eq(schema.releases.id, r.id));
  changed();
  return { ok: true };
}

export async function saveReleaseNotes(releaseId: string, notes: string): Promise<ActionResult> {
  const user = await requireUser();
  const text = z.string().max(20000, "Release notes are too long.").safeParse(notes);
  if (!text.success) return fail(text.error.issues[0].message);
  const r = await loadRelease(releaseId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Release not found.");
  if (!(await canManageProject(user, r.projectId))) return fail(MANAGE);
  const value = text.data.trim();
  await db
    .update(schema.releases)
    .set({ notes: value ? encrypt(value, planCtx.releaseNotes(r.id)) : null })
    .where(eq(schema.releases.id, r.id));
  changed();
  return { ok: true };
}

/** Deletes a release; its items stay in the project. */
export async function deleteRelease(releaseId: string): Promise<ActionResult> {
  const user = await requireUser();
  const r = await loadRelease(releaseId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Release not found.");
  if (!(await canManageProject(user, r.projectId))) return fail(MANAGE);
  await db.delete(schema.releases).where(eq(schema.releases.id, r.id));
  changed();
  return { ok: true };
}

/** Puts project items into a release (any project member may). Children come along. */
export async function addToRelease(releaseId: string, taskIds: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(id).min(1).max(200).safeParse(taskIds);
  if (!list.success) return fail("Pick at least one item.");
  const r = await loadRelease(releaseId);
  if (!r || !(await canAccessProject(user, r.projectId))) return fail("Release not found.");
  if (r.status === "released") return fail("That release has shipped. Reopen it to change what's in it.");
  const rows = await db
    .select({ id: schema.tasks.id, releaseId: schema.tasks.releaseId, cadence: schema.tasks.cadence })
    .from(schema.tasks)
    .where(and(inArray(schema.tasks.id, list.data), eq(schema.tasks.projectId, r.projectId)));
  const toLink = rows.filter((t) => t.cadence === "once" && t.releaseId !== r.id);
  if (!toLink.length) return { ok: true, id: r.id };
  await db
    .update(schema.tasks)
    .set({ releaseId: r.id, updatedAt: new Date() })
    .where(inArray(schema.tasks.id, toLink.map((t) => t.id)));
  const toName = nameOf(r);
  for (const t of toLink) {
    await recordActivity({ taskId: t.id, actorId: user.id, kind: "release", data: { from: t.releaseId, to: r.id, toName } });
  }
  changed();
  return { ok: true, id: r.id };
}

/** Sets or clears one task's release (task panel and "Remove"). */
export async function setTaskRelease(taskId: string, releaseId: string | null): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(taskId).success || (releaseId !== null && !id.safeParse(releaseId).success)) return fail("Invalid request.");
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const [t] = await db
    .select({ id: schema.tasks.id, releaseId: schema.tasks.releaseId, projectId: schema.tasks.projectId, cadence: schema.tasks.cadence })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  if (!t?.projectId) return fail("Personal tasks can't be in a release.");
  if (t.releaseId === releaseId) return { ok: true };
  if (releaseId && t.cadence !== "once") return fail("Only one-off work can go in a release.");

  const prev = t.releaseId ? await loadRelease(t.releaseId) : null;
  const next = releaseId ? await loadRelease(releaseId) : null;
  if (releaseId && (!next || next.projectId !== t.projectId)) return fail("That release belongs to another project.");
  if (next?.status === "released") return fail("That release has shipped. Reopen it to change what's in it.");
  if (prev?.status === "released") return fail("This is in a shipped release. Reopen the release to move it.");

  await db.update(schema.tasks).set({ releaseId, updatedAt: new Date() }).where(eq(schema.tasks.id, t.id));
  await recordActivity({
    taskId: t.id,
    actorId: user.id,
    kind: "release",
    data: { from: t.releaseId, to: releaseId, fromName: prev ? nameOf(prev) : null, toName: next ? nameOf(next) : null },
  });
  changed();
  return { ok: true };
}

export type ReleaseOption = { id: string; name: string; status: ReleaseStatus; releaseDate: string | null };

/** Releases for the task panel: open ones, plus the task's current one. */
export async function getReleaseOptions(taskId: string): Promise<
  { ok: true; data: { releaseId: string | null; inherited: string | null; options: ReleaseOption[] } } | { ok: false; error: string }
> {
  const user = await requireUser();
  if (!id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return { ok: false, error: "Task not found." };
  const [t] = await db
    .select({ projectId: schema.tasks.projectId, releaseId: schema.tasks.releaseId, parentId: schema.tasks.parentId })
    .from(schema.tasks)
    .where(eq(schema.tasks.id, taskId));
  if (!t?.projectId) return { ok: true, data: { releaseId: null, inherited: null, options: [] } };
  const rows = await db.select().from(schema.releases).where(eq(schema.releases.projectId, t.projectId));
  const options = rows
    .filter((r) => r.status !== "released" || r.id === t.releaseId)
    .map((r) => ({ id: r.id, name: nameOf(r), status: r.status, releaseDate: r.releaseDate }))
    .sort((a, b) => (a.releaseDate ?? "9999").localeCompare(b.releaseDate ?? "9999"));

  // Without its own release, a task ships with its parent's.
  let inherited: string | null = null;
  if (!t.releaseId && t.parentId) {
    const all = await db
      .select({ id: schema.tasks.id, parentId: schema.tasks.parentId, releaseId: schema.tasks.releaseId })
      .from(schema.tasks)
      .where(eq(schema.tasks.projectId, t.projectId));
    const byId = new Map(all.map((x) => [x.id, x]));
    const seen = new Set<string>();
    for (let p = byId.get(t.parentId); p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      seen.add(p.id);
      if (p.releaseId) {
        const r = rows.find((x) => x.id === p!.releaseId);
        inherited = r ? nameOf(r) : null;
        break;
      }
    }
  }
  return { ok: true, data: { releaseId: t.releaseId, inherited, options } };
}
