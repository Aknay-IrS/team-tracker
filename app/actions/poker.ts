"use server";

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { canAccessTask, getTask } from "@/lib/data";
import { POKER_DECK, pokerSummary, type PokerState } from "@/lib/poker";
import { setTaskPoints } from "./effort";
import type { ActionResult } from "./work";

const fail = (error: string): ActionResult => ({ ok: false, error });
const Id = z.string().uuid();

async function access(taskId: string) {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return null;
  const task = await getTask(user, taskId);
  if (!task?.projectId || task.cadence !== "once") return null;
  return { user, task };
}

/** Current round for a task: who has voted, and (once revealed) the votes. */
export async function getPoker(taskId: string): Promise<{ ok: true; data: PokerState } | { ok: false; error: string }> {
  const a = await access(taskId);
  if (!a) return { ok: false, error: "Task not found." };
  const [round] = await db.select().from(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  if (!round) return { ok: true, data: { open: false, round: 0, revealed: false, votes: [], myVote: null, summary: null } };
  const rows = await db
    .select({ userId: schema.pokerVotes.userId, value: schema.pokerVotes.value, name: schema.users.name })
    .from(schema.pokerVotes)
    .innerJoin(schema.users, eq(schema.pokerVotes.userId, schema.users.id))
    .where(and(eq(schema.pokerVotes.taskId, taskId), eq(schema.pokerVotes.round, round.round)))
    .orderBy(asc(schema.users.name));
  const mine = rows.find((r) => r.userId === a.user.id)?.value ?? null;
  return {
    ok: true,
    data: {
      open: true,
      round: round.round,
      revealed: round.revealed,
      votes: rows.map((r) => ({ userId: r.userId, name: r.name, value: round.revealed ? r.value : null })),
      myVote: mine,
      summary: round.revealed ? pokerSummary(rows.map((r) => r.value)) : null,
    },
  };
}

export async function startPoker(taskId: string): Promise<ActionResult> {
  const a = await access(taskId);
  if (!a) return fail("Task not found.");
  const [round] = await db.select().from(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  if (round && !round.revealed) return { ok: true };
  if (round) {
    await db.update(schema.pokerRounds).set({ round: round.round + 1, revealed: false }).where(eq(schema.pokerRounds.taskId, taskId));
  } else {
    await db.insert(schema.pokerRounds).values({ taskId, startedById: a.user.id }).onConflictDoNothing();
  }
  return { ok: true };
}

export async function castVote(taskId: string, value: string): Promise<ActionResult> {
  const a = await access(taskId);
  if (!a) return fail("Task not found.");
  if (!(POKER_DECK as readonly string[]).includes(value)) return fail("Pick a card from the deck.");
  const [round] = await db.select().from(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  if (!round) return fail("No estimate round is open. Start one first.");
  if (round.revealed) return fail("Votes are already shown. Start a new round to vote again.");
  await db
    .insert(schema.pokerVotes)
    .values({ taskId, userId: a.user.id, round: round.round, value })
    .onConflictDoUpdate({ target: [schema.pokerVotes.taskId, schema.pokerVotes.userId, schema.pokerVotes.round], set: { value, createdAt: new Date() } });
  return { ok: true };
}

export async function revealPoker(taskId: string): Promise<ActionResult> {
  const a = await access(taskId);
  if (!a) return fail("Task not found.");
  const [round] = await db.select().from(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  if (!round) return fail("No estimate round is open.");
  await db.update(schema.pokerRounds).set({ revealed: true }).where(eq(schema.pokerRounds.taskId, taskId));
  return { ok: true };
}

/** Saves the agreed points on the task and closes the round. */
export async function acceptPoker(taskId: string, points: number): Promise<ActionResult> {
  const a = await access(taskId);
  if (!a) return fail("Task not found.");
  const res = await setTaskPoints(taskId, points);
  if (!res.ok) return res;
  await db.delete(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  await db.delete(schema.pokerVotes).where(eq(schema.pokerVotes.taskId, taskId));
  return { ok: true };
}

export async function closePoker(taskId: string): Promise<ActionResult> {
  const a = await access(taskId);
  if (!a) return fail("Task not found.");
  await db.delete(schema.pokerRounds).where(eq(schema.pokerRounds.taskId, taskId));
  await db.delete(schema.pokerVotes).where(eq(schema.pokerVotes.taskId, taskId));
  return { ok: true };
}
