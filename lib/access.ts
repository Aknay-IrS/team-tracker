import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "./db";
import type { CurrentUser } from "./auth";
import { MENU_ITEMS, PROJECT_SECTIONS, passes, type MenuKey, type NavRule, type SectionKey } from "./nav-items";

export const APP_SCOPE = "app";

export async function groupIdsOf(userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: schema.userGroupMembers.groupId })
    .from(schema.userGroupMembers)
    .where(eq(schema.userGroupMembers.userId, userId));
  return rows.map((r) => r.id);
}

/** Rules for several scopes at once: scope → item → rule. Items with no rows are absent (= on, everyone). */
export async function loadRules(scopes: string[]): Promise<Map<string, Map<string, NavRule>>> {
  const out = new Map<string, Map<string, NavRule>>();
  if (!scopes.length) return out;
  const [settings, grants] = await Promise.all([
    db.select().from(schema.navSettings).where(inArray(schema.navSettings.scope, scopes)),
    db.select().from(schema.navGrants).where(inArray(schema.navGrants.scope, scopes)),
  ]);
  const rule = (scope: string, item: string) => {
    let m = out.get(scope);
    if (!m) out.set(scope, (m = new Map()));
    let r = m.get(item);
    if (!r) m.set(item, (r = { item, enabled: true, allow: [], deny: [] }));
    return r;
  };
  for (const s of settings) rule(s.scope, s.item).enabled = s.enabled;
  for (const g of grants) {
    const kind = g.subjectKind === "group" ? "group" : "user";
    (g.effect === "deny" ? rule(g.scope, g.item).deny : rule(g.scope, g.item).allow).push({ kind, id: g.subjectId });
  }
  return out;
}

/** Sidebar menus this person sees. Admins always see every menu, so nobody can lock the workspace. */
export const visibleMenus = cache(async (user: CurrentUser): Promise<Set<MenuKey>> => {
  const all = MENU_ITEMS.map((m) => m.key);
  if (user.role === "admin") return new Set(all);
  const [rules, groups] = await Promise.all([loadRules([APP_SCOPE]), groupIdsOf(user.id)]);
  const g = new Set(groups);
  const r = rules.get(APP_SCOPE);
  return new Set(all.filter((k) => passes(r?.get(k), user.id, g)));
});

/** Sends a person whose menu is switched off back to Today. */
export async function requireMenu(user: CurrentUser, key: MenuKey) {
  if (!(await visibleMenus(user)).has(key)) redirect("/dashboard");
}

/**
 * Project sections this person sees, per project. A section switched off is hidden from everyone;
 * people who manage the project ignore the allow / deny lists so they can always fix them.
 */
export async function visibleSections(
  user: CurrentUser,
  projects: { id: string; canManage: boolean }[],
): Promise<Map<string, Set<SectionKey>>> {
  const [rules, groups] = await Promise.all([loadRules(projects.map((p) => p.id)), groupIdsOf(user.id)]);
  const g = new Set(groups);
  const out = new Map<string, Set<SectionKey>>();
  for (const p of projects) {
    const r = rules.get(p.id);
    out.set(
      p.id,
      new Set(
        PROJECT_SECTIONS.map((s) => s.key).filter((k) => {
          const rule = r?.get(k);
          if (p.canManage) return rule?.enabled !== false;
          return passes(rule, user.id, g);
        }),
      ),
    );
  }
  return out;
}

/* ─── Group membership of projects ─────────────────────────────────────────── */

/**
 * Makes project_members match: everyone added by hand (direct), plus everyone in a group assigned to
 * the project (direct = false). Every "is this person a member?" check keeps reading project_members.
 */
export async function syncProjectMembers(projectId: string) {
  const [groupRows, current] = await Promise.all([
    db
      .selectDistinct({ userId: schema.userGroupMembers.userId })
      .from(schema.projectGroups)
      .innerJoin(schema.userGroupMembers, eq(schema.userGroupMembers.groupId, schema.projectGroups.groupId))
      .where(eq(schema.projectGroups.projectId, projectId)),
    db.select().from(schema.projectMembers).where(eq(schema.projectMembers.projectId, projectId)),
  ]);
  const viaGroup = new Set(groupRows.map((r) => r.userId));
  const have = new Map(current.map((m) => [m.userId, m]));
  const stale = current.filter((m) => !m.direct && !viaGroup.has(m.userId)).map((m) => m.userId);
  if (stale.length) {
    await db
      .delete(schema.projectMembers)
      .where(and(eq(schema.projectMembers.projectId, projectId), inArray(schema.projectMembers.userId, stale)));
  }
  const add = [...viaGroup].filter((u) => !have.has(u));
  if (add.length) {
    await db
      .insert(schema.projectMembers)
      .values(add.map((userId) => ({ projectId, userId, direct: false })))
      .onConflictDoNothing();
  }
}

/** After a group's people change: re-sync every project the group is assigned to. */
export async function syncGroupProjects(groupId: string) {
  const rows = await db
    .select({ projectId: schema.projectGroups.projectId })
    .from(schema.projectGroups)
    .where(eq(schema.projectGroups.groupId, groupId));
  for (const r of rows) await syncProjectMembers(r.projectId);
}

export async function projectsOfGroup(groupId: string): Promise<string[]> {
  const rows = await db
    .select({ projectId: schema.projectGroups.projectId })
    .from(schema.projectGroups)
    .where(eq(schema.projectGroups.groupId, groupId));
  return rows.map((r) => r.projectId);
}
