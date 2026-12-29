import "server-only";
import { cache } from "react";
import { and, inArray, ne } from "drizzle-orm";
import { currentPeriods } from "./periods";
import { db, schema } from "./db";
import type { CurrentUser } from "./auth";
import { listProjects } from "./data";
import { visibleSections } from "./access";
import { PROJECT_SECTIONS } from "./nav-items";
import { planCtx, safeDecrypt } from "./planning";
import type { AgileProject } from "@/components/app/agile-nav";

/** The sidebar shows one project at a time; its switcher lists up to this many. */
const MAX = 100;

/** Sidebar "Agile" group: projects this person is on, their visible sections, current sprints and releases. */
/** Per request, so the sidebar and the header's "Switch to…" share one load. */
export const loadAgileNav = cache(loadAgileNavUncached);

async function loadAgileNavUncached(user: CurrentUser): Promise<{ projects: AgileProject[]; more: number }> {
  const all = (await listProjects(user)).filter((p) => p.status !== "archived");
  // Projects you are on first; admins can switch to any project.
  const mine = all.filter((p) => p.memberIds.includes(user.id));
  const list = [...mine, ...all.filter((p) => !p.memberIds.includes(user.id))].slice(0, MAX);
  const more = all.length - list.length; // admins: the projects they aren't on are one click away
  if (!list.length) return { projects: [], more: 0 };
  const ids = list.map((p) => p.id);
  const [sections, sprints, releases] = await Promise.all([
    visibleSections(user, list),
    db
      .select({
        id: schema.cycles.id,
        name: schema.cycles.name,
        projectId: schema.cycles.projectId,
        releaseId: schema.cycles.releaseId,
        status: schema.cycles.status,
        startDate: schema.cycles.startDate,
        endDate: schema.cycles.endDate,
      })
      .from(schema.cycles)
      .where(and(inArray(schema.cycles.projectId, ids), ne(schema.cycles.status, "completed"))),
    db
      .select({
        id: schema.releases.id,
        name: schema.releases.name,
        projectId: schema.releases.projectId,
        status: schema.releases.status,
        startDate: schema.releases.startDate,
        releaseDate: schema.releases.releaseDate,
      })
      .from(schema.releases)
      .where(and(inArray(schema.releases.projectId, ids), ne(schema.releases.status, "released"))),
  ]);
  const { today } = currentPeriods(user.timezone);
  // Tuleap: open milestones whose timeframe includes today (a release in progress counts too).
  const currentSprint = (c: (typeof sprints)[number]) => c.status === "active" || (c.startDate <= today && today <= c.endDate);
  const currentRelease = (r: (typeof releases)[number]) =>
    r.status === "in_progress" || ((!r.startDate || r.startDate <= today) && (!r.releaseDate || today <= r.releaseDate) && !!(r.startDate || r.releaseDate));
  const sprintView = (c: (typeof sprints)[number]) => ({ id: c.id, name: safeDecrypt(c.name, planCtx.cycleName(c.id)) });
  return {
    more,
    projects: list.map((p) => {
      const s = sections.get(p.id) ?? new Set();
      const mine = sprints.filter((c) => c.projectId === p.id && currentSprint(c));
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        mine: p.memberIds.includes(user.id),
        sections: PROJECT_SECTIONS.filter((x) => s.has(x.key)).map((x) => ({ key: x.key, label: x.label })),
        releases: s.has("backlog") || s.has("releases")
          ? releases
              .filter((r) => r.projectId === p.id && currentRelease(r))
              .slice(0, 5)
              .map((r) => ({
                id: r.id,
                name: safeDecrypt(r.name, planCtx.releaseName(r.id)),
                sprints: mine.filter((c) => c.releaseId === r.id).map(sprintView),
              }))
          : [],
        // Current sprints outside any release.
        sprints: s.has("backlog") ? mine.filter((c) => !c.releaseId).map(sprintView) : [],
      };
    }),
  };
}
