"use server";

import { requireUser } from "@/lib/auth";
import { getProject, getTask, getTaskByKey, listMembers, listProjects, type Member, type TaskView } from "@/lib/data";
import type { ProjectOption } from "@/components/tasks/task-dialog";

export type TaskDetailData = {
  task: TaskView;
  /** Project the task belongs to (null for personal tasks). */
  project: { id: string; key: string; name: string; color: string } | null;
  /** People the task can be assigned to (project members; everyone for admins / personal tasks). */
  assignees: Member[];
  /** For the full edit dialog (TaskDialog): the viewer's projects and all active people. */
  projects: ProjectOption[];
  members: Member[];
  /** Whether the viewer may edit fields (anyone who can see the task, like saveTask). */
  canEdit: boolean;
};

export type TaskDetailResult = { ok: true; detail: TaskDetailData } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Loads one task for the task panel and `/t/<KEY>`; enforces access.
 * Accepts a key (`WEB-12`, `T-7`) or a task id (used to follow a task whose key changed).
 */
export async function getTaskDetail(key: string): Promise<TaskDetailResult> {
  const user = await requireUser();
  if (typeof key !== "string" || key.length > 40) return { ok: false, error: "Task not found." };
  const task = UUID.test(key) ? await getTask(user, key) : await getTaskByKey(user, key);
  if (!task) return { ok: false, error: "Task not found, or you don't have access to it." };

  const [members, project, projects] = await Promise.all([
    listMembers(),
    task.projectId ? getProject(user, task.projectId) : Promise.resolve(null),
    listProjects(user),
  ]);
  const assignees =
    project && user.role !== "admin" ? members.filter((m) => project.memberIds.includes(m.id)) : members;

  return {
    ok: true,
    detail: {
      task,
      project: project ? { id: project.id, key: project.key, name: project.name, color: project.color } : null,
      assignees,
      projects: projects.map((p) => ({ id: p.id, name: p.name, color: p.color, memberIds: p.memberIds })),
      members,
      canEdit: true,
    },
  };
}
