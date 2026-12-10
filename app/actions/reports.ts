"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { buildStandup, buildWeeklyReport, standupText, weeklyReportText, type Standup, type WeeklyReport } from "@/lib/reports";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional();

const StandupInput = z.object({ day: Day, projectId: z.string().uuid().optional() });

/** Stand-up data for the signed-in user (scoped to tasks they can access). */
export async function getStandup(input: z.input<typeof StandupInput>): Promise<Result<{ standup: Standup; text: string }>> {
  const user = await requireUser();
  const parsed = StandupInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input." };
  const standup = await buildStandup(user, parsed.data);
  return { ok: true, data: { standup, text: standupText(standup) } };
}

const ReportInput = z.object({ projectId: z.string().uuid(), week: Day });

/** Weekly report for a project the signed-in user can access. */
export async function getWeeklyReport(
  input: z.input<typeof ReportInput>,
): Promise<Result<{ report: WeeklyReport; text: string }>> {
  const user = await requireUser();
  const parsed = ReportInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid input." };
  const report = await buildWeeklyReport(user, parsed.data.projectId, parsed.data.week);
  if (!report) return { ok: false, error: "Project not found." };
  return { ok: true, data: { report, text: weeklyReportText(report) } };
}
