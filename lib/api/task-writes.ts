import "server-only";
import { z } from "zod";
import type { CurrentUser } from "@/lib/auth";
import { getTask, type TaskView } from "@/lib/data";
// The same server functions the UI calls. Inside an API request, getCurrentUser()
// resolves to the token's user (lib/api/context.ts), so every rule, the activity
// log, notifications and webhooks behave exactly as in the app.
import { deleteTasks, saveTask, type TaskInput } from "@/app/actions/work";
import { setTaskSize } from "@/app/actions/planning-fields";
import { addLabelToTask, listLabels, removeLabelFromTask } from "@/app/actions/labels";
import { badRequest, fromActionError, notFound } from "./errors";
import { resolveAssignee, resolveProject, UUID_RE, zodFail } from "./resources";

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use the format YYYY-MM-DD")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "is not a real date");

const fields = {
  title: z.string().trim().min(1, "can't be empty").max(300, "is at most 300 characters"),
  notes: z.string().max(10_000, "is at most 10,000 characters").nullable(),
  project: z.string().max(64).nullable(),
  status: z.enum(["todo", "in_progress", "blocked", "done"]),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  assignee: z.string().max(320).nullable(),
  due_date: date.nullable(),
  size: z.enum(["s", "m", "l"]).nullable(),
  labels: z.array(z.string().trim().min(1).max(64)).max(50),
};

const CreateBody = z
  .object({
    ...fields,
    cadence: z.enum(["once", "daily", "weekly"]).default("once"),
    status: fields.status.default("todo"),
    priority: fields.priority.default("medium"),
  })
  .partial({ notes: true, project: true, assignee: true, due_date: true, size: true, labels: true })
  .strict();

const UpdateBody = z.object(fields).partial().strict();

async function projectId(user: CurrentUser, value: string | null | undefined) {
  if (!value) return undefined;
  const p = await resolveProject(user, value);
  if (!p) throw notFound("Project");
  return p.id;
}

/** Label ids from ids or (case-insensitive) names of existing workspace labels. */
async function labelIds(values: string[]): Promise<string[]> {
  const all = await listLabels();
  return [
    ...new Set(
      values.map((v) => {
        const hit = UUID_RE.test(v) ? all.find((l) => l.id === v.toLowerCase()) : all.find((l) => l.name.toLowerCase() === v.toLowerCase());
        if (!hit) throw badRequest(`Unknown label "${v}". Create labels in the app first.`);
        return hit.id;
      }),
    ),
  ];
}

async function applyExtras(task: TaskView, size: "s" | "m" | "l" | null | undefined, labels: string[] | undefined) {
  if (size !== undefined && size !== task.size) {
    const res = await setTaskSize(task.id, size);
    if (!res.ok) throw fromActionError(res.error);
  }
  if (labels) {
    const wanted = await labelIds(labels);
    for (const id of wanted.filter((id) => !task.labelIds.includes(id))) {
      const res = await addLabelToTask(task.id, id);
      if (!res.ok) throw fromActionError(res.error);
    }
    for (const id of task.labelIds.filter((id) => !wanted.includes(id))) {
      const res = await removeLabelFromTask(task.id, id);
      if (!res.ok) throw fromActionError(res.error);
    }
  }
}

async function reload(user: CurrentUser, id: string) {
  const t = await getTask(user, id);
  if (!t) throw notFound("Task");
  return t;
}

export async function createTask(user: CurrentUser, body: Record<string, unknown>): Promise<TaskView> {
  const parsed = CreateBody.safeParse(body);
  if (!parsed.success) throw zodFail(parsed.error);
  const b = parsed.data;
  const labels = b.labels ? await labelIds(b.labels) : undefined; // validate before writing anything
  const input: TaskInput = {
    title: b.title,
    notes: b.notes ?? undefined,
    projectId: await projectId(user, b.project),
    cadence: b.cadence,
    status: b.status,
    priority: b.priority,
    assigneeId: b.assignee ? await resolveAssignee(user, b.assignee) : undefined,
    dueDate: b.due_date ?? undefined,
  };
  const res = await saveTask(input);
  if (!res.ok) throw fromActionError(res.error);
  const task = await reload(user, res.id!);
  if (b.size !== undefined || labels) await applyExtras(task, b.size, labels ? (b.labels ?? []) : undefined);
  return reload(user, task.id);
}

export async function updateTask(user: CurrentUser, task: TaskView, body: Record<string, unknown>): Promise<TaskView> {
  const parsed = UpdateBody.safeParse(body);
  if (!parsed.success) throw zodFail(parsed.error);
  const b = parsed.data;
  if (b.labels) await labelIds(b.labels); // validate before writing anything

  const core = ["title", "notes", "project", "status", "priority", "assignee", "due_date"] as const;
  if (core.some((k) => b[k] !== undefined)) {
    const input: TaskInput = {
      id: task.id,
      title: b.title ?? task.title,
      notes: b.notes === undefined ? (task.notes ?? undefined) : (b.notes ?? undefined),
      projectId:
        b.project === undefined ? (task.projectId ?? undefined) : b.project === null ? undefined : await projectId(user, b.project),
      cadence: task.cadence,
      status: b.status ?? task.status,
      priority: b.priority ?? task.priority,
      assigneeId:
        b.assignee === undefined
          ? (task.assigneeId ?? undefined)
          : b.assignee === null
            ? undefined
            : await resolveAssignee(user, b.assignee),
      dueDate: b.due_date === undefined ? (task.dueDate ?? undefined) : (b.due_date ?? undefined),
    };
    const res = await saveTask(input);
    if (!res.ok) throw fromActionError(res.error);
  }
  if (b.size !== undefined || b.labels) await applyExtras(await reload(user, task.id), b.size, b.labels);
  return reload(user, task.id);
}

export async function removeTask(task: TaskView): Promise<void> {
  const res = await deleteTasks([task.id]);
  if (!res.ok) throw fromActionError(res.error);
}
