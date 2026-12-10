"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decrypt, encrypt } from "@/lib/crypto";
import { canAccessTask } from "@/lib/data";
import { recordActivity } from "@/lib/activity";
import { addDays, dayKey } from "@/lib/periods";

export type TimeEntryView = {
  id: string;
  minutes: number;
  day: string;
  note: string | null;
  userId: string | null;
  userName: string;
  mine: boolean;
};
export type TimeData = {
  entries: TimeEntryView[];
  totalMinutes: number;
  /** Today in the viewer's time zone (YYYY-MM-DD), the default day for new entries. */
  today: string;
};
export type TimeResult = { ok: true; data: TimeData } | { ok: false; error: string };
export type TimeActionResult = { ok: true; id?: string } | { ok: false; error: string };

const changed = () => revalidatePath("/", "layout");
const fail = (error: string) => ({ ok: false as const, error });
const Id = z.string().uuid();
/** Encryption context for `time_entries.note`. */
const noteCtx = (id: string) => `time:${id}:note`;
const MAX_MINUTES = 24 * 60;

/**
 * Parses "1h 30m", "1h30", "45m", "2h", "1.5h", "1:30" or a bare number of
 * minutes ("90"). Returns whole minutes, or null if unreadable.
 */
function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  let m = /^(\d{1,2}):([0-5]\d)$/.exec(s);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d+)$/.exec(s);
  if (m) return Number(m[1]);
  m = /^(?:(\d+(?:[.,]\d+)?) ?(?:h|hr|hrs|hour|hours))? ?(?:(\d+) ?(?:m|min|mins|minute|minutes)?)?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return null;
  const hours = m[1] ? Number(m[1].replace(",", ".")) : 0;
  const mins = m[2] ? Number(m[2]) : 0;
  // A bare trailing number after hours ("1h 30") means minutes; without hours it was handled above.
  return Math.round(hours * 60 + mins);
}

export async function getTimeEntries(taskId: string): Promise<TimeResult> {
  const user = await requireUser();
  if (!Id.safeParse(taskId).success || !(await canAccessTask(user, taskId))) return fail("Task not found.");
  const rows = await db
    .select({ entry: schema.timeEntries, userName: schema.users.name })
    .from(schema.timeEntries)
    .leftJoin(schema.users, eq(schema.timeEntries.userId, schema.users.id))
    .where(eq(schema.timeEntries.taskId, taskId))
    .orderBy(desc(schema.timeEntries.day), asc(schema.timeEntries.createdAt));
  const entries = rows.map(({ entry: e, userName }) => {
    let note: string | null = null;
    if (e.note) {
      try {
        note = decrypt(e.note, noteCtx(e.id));
      } catch {
        note = null;
      }
    }
    return {
      id: e.id,
      minutes: e.minutes,
      day: e.day,
      note,
      userId: e.userId,
      userName: userName ?? "Former member",
      mine: e.userId === user.id,
    };
  });
  return {
    ok: true,
    data: { entries, totalMinutes: entries.reduce((n, e) => n + e.minutes, 0), today: dayKey(new Date(), user.timezone) },
  };
}

const LogInput = z.object({
  taskId: Id,
  duration: z.string().max(40),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a day."),
  note: z.string().trim().max(500, "Notes are at most 500 characters.").optional(),
});

export async function logTime(input: z.input<typeof LogInput>): Promise<TimeActionResult> {
  const user = await requireUser();
  const parsed = LogInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const { taskId, duration, day, note } = parsed.data;
  if (!(await canAccessTask(user, taskId))) return fail("Task not found.");
  const minutes = parseDuration(duration);
  if (minutes === null) return fail('Write the time like "1h 30m", "45m" or "2h".');
  if (minutes < 1) return fail("Log at least one minute.");
  if (minutes > MAX_MINUTES) return fail("One entry can be at most 24 hours.");
  if (Number.isNaN(new Date(`${day}T00:00:00Z`).getTime())) return fail("Pick a valid day.");
  // Allow a day of slack for people ahead of the server's idea of "today".
  if (day > addDays(dayKey(new Date(), user.timezone), 1)) return fail("You can't log time in the future.");

  const id = randomUUID();
  await db.insert(schema.timeEntries).values({
    id,
    taskId,
    userId: user.id,
    minutes,
    day,
    note: note ? encrypt(note, noteCtx(id)) : null,
  });
  await recordActivity({ taskId, actorId: user.id, kind: "time_logged", data: { entryId: id, minutes, day } });
  changed();
  return { ok: true, id };
}

/** Deletes one of the viewer's own entries. */
export async function deleteTimeEntry(entryId: string): Promise<TimeActionResult> {
  const user = await requireUser();
  if (!Id.safeParse(entryId).success) return fail("Entry not found.");
  const [entry] = await db.select().from(schema.timeEntries).where(eq(schema.timeEntries.id, entryId));
  if (!entry || !(await canAccessTask(user, entry.taskId))) return fail("Entry not found.");
  if (entry.userId !== user.id) return fail("You can only delete your own time entries.");
  await db.delete(schema.timeEntries).where(eq(schema.timeEntries.id, entry.id));
  changed();
  return { ok: true };
}
