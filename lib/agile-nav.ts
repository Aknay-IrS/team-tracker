import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db";
import type { CurrentUser } from "./auth";
import { listProjects } from "./data";
import { visibleSections } from "./access";
import { PROJECT_SECTIONS } from "./nav-items";
import { planCtx, safeDecrypt } from "./planning";
import type { AgileProject } from "@/components/app/agile-nav";

const MAX = 10;

/** Sidebar "Agile" group: projects this person is on, their visible sections, current sprints and releases. */
export async function loadAgileNav(user: CurrentUser): Promise<{ projects: AgileProject[]; more: number }> {
  const all = (await listProjects(user)).filter((p) => p.status !== "archived");
  // Admins can see every project: in the sidebar show the ones they are on, unless they are on none.
  const mine = user.role === "admin" ? all.filter((p) => p.memberIds.includes(user.id)) : all;
  const list = (mine.length ? mine : all).slice(0, MAX);
  const more = all.length - list.length; // admins: the projects they aren't on are one click away
  if (!list.length) return { projects: [], more: 0 };
  const ids = list.map((p) => p.id);
  const [sections, sprints, releases] = await Promise.all([
    visibleSections(user, list),
    db
      .select({ id: schema.cycles.id, name: schema.cycles.name, projectId: schema.cycles.projectId })
      .from(schema.cycles)
      .where(and(inArray(schema.cycles.projectId, ids), eq(schema.cycles.status, "active"))),
    db
      .select({ id: schema.releases.id, name: schema.releases.name, projectId: schema.releases.projectId })
      .from(schema.releases)
      .where(and(inArray(schema.releases.projectId, ids), eq(schema.releases.status, "in_progress"))),
  ]);
  return {
    more,
    projects: list.map((p) => {
      const s = sections.get(p.id) ?? new Set();
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        sections: PROJECT_SECTIONS.filter((x) => s.has(x.key)).map((x) => ({ key: x.key, label: x.label })),
        sprints: s.has("backlog")
          ? sprints.filter((c) => c.projectId === p.id).map((c) => ({ id: c.id, name: safeDecrypt(c.name, planCtx.cycleName(c.id)) }))
          : [],
        releases: s.has("releases")
          ? releases
              .filter((r) => r.projectId === p.id)
              .map((r) => ({ id: r.id, name: safeDecrypt(r.name, planCtx.releaseName(r.id)) }))
          : [],
      };
    }),
  };
}
