"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { listMembers, listProjects, listTasks } from "@/lib/data";
import type { TaskStatus } from "@/lib/db/schema";

export type PaletteTask = {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  projectName: string | null;
  projectColor: string | null;
  assigneeName: string | null;
};
export type PaletteProject = { id: string; key: string; name: string; color: string };
export type PalettePerson = { id: string; name: string; email: string };

export type PaletteResult =
  | {
      ok: true;
      isAdmin: boolean;
      /** True when `tasks` are the recently updated ones (empty query). */
      recent: boolean;
      tasks: PaletteTask[];
      projects: PaletteProject[];
      people: PalettePerson[];
    }
  | { ok: false; error: string };

const Query = z.string().max(100);

/** Lower-cased, accent-insensitive text for matching. */
const norm = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Rank of `text` for the query words (lower is better), or null when a word is missing.
 * 0 = whole text starts with the query, 1 = every word starts a word, 2 = substring.
 */
function rank(text: string, q: string, words: string[]): number | null {
  const t = norm(text);
  if (!words.every((w) => t.includes(w))) return null;
  if (t.startsWith(q)) return 0;
  const starts = t.split(/[^\p{L}\p{N}]+/u);
  return words.every((w) => starts.some((s) => s.startsWith(w))) ? 1 : 2;
}

/**
 * Searches tasks (by key or title), projects and people the signed-in user can
 * see. Data is decrypted in memory by the data layer, which applies the user's
 * access scope; nothing is searched in SQL.
 */
export async function searchPalette(query: string): Promise<PaletteResult> {
  const user = await requireUser();
  const parsed = Query.safeParse(query);
  if (!parsed.success) return { ok: false, error: "Search is too long." };
  const q = norm(parsed.data.trim());
  const isAdmin = user.role === "admin";

  const tasks = await listTasks(user, { includePaused: true });
  const toTask = (t: (typeof tasks)[number]): PaletteTask => ({
    id: t.id,
    key: t.key,
    title: t.title,
    status: t.status,
    projectName: t.projectName,
    projectColor: t.projectColor,
    assigneeName: t.assigneeName,
  });

  if (!q) {
    const recent = [...tasks]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 7)
      .map(toTask);
    return { ok: true, isAdmin, recent: true, tasks: recent, projects: [], people: [] };
  }

  const words = q.split(/\s+/).filter(Boolean);
  const compactKey = q.replace(/\s+/g, "");
  const scoredTasks: { t: PaletteTask; score: number; at: number }[] = [];
  for (const t of tasks) {
    const key = t.key.toLowerCase();
    let score: number | null = null;
    if (key === compactKey) score = -3;
    else if (/^\d+$/.test(compactKey) && key.endsWith(`-${compactKey}`)) score = -2;
    else if (compactKey.length >= 2 && key.startsWith(compactKey)) score = -1;
    else score = rank(t.title, q, words);
    if (score !== null) scoredTasks.push({ t: toTask(t), score, at: new Date(t.updatedAt).getTime() });
  }
  scoredTasks.sort((a, b) => a.score - b.score || b.at - a.at);

  const projects = await listProjects(user);
  const scoredProjects = projects
    .map((p) => ({
      p,
      score: p.key.toLowerCase() === compactKey ? -1 : rank(p.name, q, words),
    }))
    .filter((x): x is { p: (typeof projects)[number]; score: number } => x.score !== null)
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map(({ p }) => ({ id: p.id, key: p.key, name: p.name, color: p.color }));

  // People: everyone for admins; otherwise the user and people sharing a project with them.
  const visible = new Set<string>([user.id, ...projects.flatMap((p) => p.memberIds)]);
  const members = (await listMembers()).filter((m) => isAdmin || visible.has(m.id));
  const people = members
    .map((m) => ({ m, score: rank(m.name, q, words) ?? (norm(m.email).includes(q) ? 3 : null) }))
    .filter((x): x is { m: (typeof members)[number]; score: number } => x.score !== null)
    .sort((a, b) => a.score - b.score)
    .slice(0, 5)
    .map(({ m }) => ({ id: m.id, name: m.name, email: m.email }));

  return {
    ok: true,
    isAdmin,
    recent: false,
    tasks: scoredTasks.slice(0, 8).map((x) => x.t),
    projects: scoredProjects,
    people,
  };
}
