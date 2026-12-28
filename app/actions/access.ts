"use server";

import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { requireAdmin, requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canAccessProject, canManageProject } from "@/lib/data";
import { APP_SCOPE, loadRules, projectsOfGroup, syncGroupProjects, syncProjectMembers } from "@/lib/access";
import { isMenuKey, isSectionKey, type NavRule } from "@/lib/nav-items";
import type { ActionResult } from "./work";

const changed = () => revalidatePath("/", "layout");
const fail = (error: string): ActionResult => ({ ok: false, error });
const id = z.string().uuid();

export type GroupView = { id: string; name: string; description: string | null; memberIds: string[]; projectIds: string[] };

/** Every group with its people and projects. Any signed-in person may read them (to assign groups to projects). */
export async function listGroups(): Promise<GroupView[]> {
  await requireUser();
  const [groups, members, projects] = await Promise.all([
    db.select().from(schema.userGroups).orderBy(asc(schema.userGroups.name)),
    db.select().from(schema.userGroupMembers),
    db.select().from(schema.projectGroups),
  ]);
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    memberIds: members.filter((m) => m.groupId === g.id).map((m) => m.userId),
    projectIds: projects.filter((p) => p.groupId === g.id).map((p) => p.projectId),
  }));
}

const GroupInput = z.object({
  id: id.optional(),
  name: z.string().trim().min(1, "Give the group a name.").max(80, "Keep the name under 80 characters."),
  description: z.string().trim().max(500).optional(),
  memberIds: z.array(id).max(1000),
});

/** Admin: create or edit a group and its people. Projects the group is on follow at once. */
export async function saveGroup(input: z.input<typeof GroupInput>): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = GroupInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const g = parsed.data;
  const clash = await db.select({ id: schema.userGroups.id, name: schema.userGroups.name }).from(schema.userGroups);
  if (clash.some((c) => c.id !== g.id && c.name.toLowerCase() === g.name.toLowerCase())) {
    return fail("There's already a group with that name.");
  }
  let groupId = g.id;
  if (groupId) {
    const res = await db
      .update(schema.userGroups)
      .set({ name: g.name, description: g.description || null })
      .where(eq(schema.userGroups.id, groupId))
      .returning({ id: schema.userGroups.id });
    if (!res.length) return fail("Group not found.");
  } else {
    const [row] = await db
      .insert(schema.userGroups)
      .values({ name: g.name, description: g.description || null })
      .returning({ id: schema.userGroups.id });
    groupId = row.id;
  }
  const valid = g.memberIds.length
    ? await db.select({ id: schema.users.id }).from(schema.users).where(inArray(schema.users.id, g.memberIds))
    : [];
  await db.delete(schema.userGroupMembers).where(eq(schema.userGroupMembers.groupId, groupId));
  if (valid.length) await db.insert(schema.userGroupMembers).values(valid.map((u) => ({ groupId: groupId!, userId: u.id })));
  await syncGroupProjects(groupId);
  await audit(admin.id, g.id ? "group.update" : "group.create", { type: "group", id: groupId }, `${g.name} (${valid.length} people)`);
  changed();
  return { ok: true, id: groupId };
}

export async function deleteGroup(groupId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  if (!id.safeParse(groupId).success) return fail("Invalid group.");
  const projects = await projectsOfGroup(groupId);
  await db.delete(schema.navGrants).where(and(eq(schema.navGrants.subjectKind, "group"), eq(schema.navGrants.subjectId, groupId)));
  const res = await db.delete(schema.userGroups).where(eq(schema.userGroups.id, groupId)).returning({ name: schema.userGroups.name });
  if (!res.length) return fail("Group not found.");
  for (const p of projects) await syncProjectMembers(p); // people who only came through this group leave
  await audit(admin.id, "group.delete", { type: "group", id: groupId }, res[0].name);
  changed();
  return { ok: true };
}

/* ─── Rules (menus and project sections) ───────────────────────────────────── */

const Subject = z.object({ kind: z.enum(["user", "group"]), id });
const RuleInput = z.object({
  item: z.string().max(40),
  enabled: z.boolean(),
  allow: z.array(Subject).max(500),
  deny: z.array(Subject).max(500),
});

async function writeRule(scope: string, rule: z.infer<typeof RuleInput>) {
  await db.delete(schema.navSettings).where(and(eq(schema.navSettings.scope, scope), eq(schema.navSettings.item, rule.item)));
  await db.delete(schema.navGrants).where(and(eq(schema.navGrants.scope, scope), eq(schema.navGrants.item, rule.item)));
  if (!rule.enabled) await db.insert(schema.navSettings).values({ scope, item: rule.item, enabled: false });
  // One entry per person or group; if someone is both allowed and hidden, hidden wins.
  const key = (x: { kind: string; id: string }) => `${x.kind}:${x.id}`;
  const deny = [...new Map(rule.deny.map((x) => [key(x), x])).values()];
  const denied = new Set(deny.map(key));
  const allow = [...new Map(rule.allow.filter((x) => !denied.has(key(x))).map((x) => [key(x), x])).values()];
  const final = [...allow.map((x) => ({ ...x, effect: "allow" })), ...deny.map((x) => ({ ...x, effect: "deny" }))];
  if (final.length) {
    await db
      .insert(schema.navGrants)
      .values(final.map((s) => ({ scope, item: rule.item, subjectKind: s.kind, subjectId: s.id, effect: s.effect })))
      .onConflictDoNothing();
  }
}

/** Admin: who sees each sidebar menu. */
export async function getMenuRules(): Promise<NavRule[]> {
  await requireAdmin();
  return [...((await loadRules([APP_SCOPE])).get(APP_SCOPE)?.values() ?? [])];
}

export async function saveMenuRule(input: z.input<typeof RuleInput>): Promise<ActionResult> {
  const admin = await requireAdmin();
  const parsed = RuleInput.safeParse(input);
  if (!parsed.success || !isMenuKey(parsed.data.item)) return fail("Invalid menu.");
  await writeRule(APP_SCOPE, parsed.data);
  const r = parsed.data;
  await audit(admin.id, "menu.rule", undefined, `${r.item}: ${r.enabled ? "on" : "off"}, ${r.allow.length} allowed, ${r.deny.length} hidden`);
  changed();
  return { ok: true };
}

/** Project managers: which sections the project has and who sees each. */
export async function getSectionRules(projectId: string): Promise<NavRule[] | null> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success || !(await canManageProject(user, projectId))) return null;
  return [...((await loadRules([projectId])).get(projectId)?.values() ?? [])];
}

export async function saveSectionRule(projectId: string, input: z.input<typeof RuleInput>): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success) return fail("Invalid project.");
  if (!(await canManageProject(user, projectId))) return fail("Only the project owner or an admin can change sections.");
  const parsed = RuleInput.safeParse(input);
  if (!parsed.success || !isSectionKey(parsed.data.item)) return fail("Invalid section.");
  await writeRule(projectId, parsed.data);
  await audit(user.id, "project.section", { type: "project", id: projectId }, `${parsed.data.item}: ${parsed.data.enabled ? "on" : "off"}`);
  changed();
  return { ok: true };
}

/* ─── Project members and groups ───────────────────────────────────────────── */

const MANAGE = "Only the project owner or an admin can change who is on the project.";

export async function addProjectPeople(projectId: string, userIds: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const list = z.array(id).min(1).max(500).safeParse(userIds);
  if (!id.safeParse(projectId).success || !list.success) return fail("Pick at least one person.");
  if (!(await canManageProject(user, projectId))) return fail(MANAGE);
  const valid = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(and(inArray(schema.users.id, list.data), eq(schema.users.status, "active")));
  if (!valid.length) return fail("Those people aren't active.");
  await db
    .insert(schema.projectMembers)
    .values(valid.map((u) => ({ projectId, userId: u.id, direct: true })))
    .onConflictDoUpdate({ target: [schema.projectMembers.projectId, schema.projectMembers.userId], set: { direct: true } });
  await audit(user.id, "project.members_add", { type: "project", id: projectId }, `${valid.length} people`);
  changed();
  return { ok: true };
}

/** Removes someone added by hand. If a group on the project includes them they stay, through the group. */
export async function removeProjectPerson(projectId: string, userId: string): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success || !id.safeParse(userId).success) return fail("Invalid request.");
  if (!(await canManageProject(user, projectId))) return fail(MANAGE);
  const [p] = await db.select({ ownerId: schema.projects.ownerId }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (p?.ownerId === userId) return fail("The project owner always stays on the project.");
  await db
    .delete(schema.projectMembers)
    .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.projectMembers.userId, userId)));
  await syncProjectMembers(projectId);
  await audit(user.id, "project.members_remove", { type: "project", id: projectId });
  changed();
  return { ok: true };
}

export async function setProjectGroup(projectId: string, groupId: string, on: boolean): Promise<ActionResult> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success || !id.safeParse(groupId).success) return fail("Invalid request.");
  if (!(await canManageProject(user, projectId))) return fail(MANAGE);
  const [g] = await db.select({ name: schema.userGroups.name }).from(schema.userGroups).where(eq(schema.userGroups.id, groupId));
  if (!g) return fail("Group not found.");
  if (on) await db.insert(schema.projectGroups).values({ projectId, groupId }).onConflictDoNothing();
  else
    await db
      .delete(schema.projectGroups)
      .where(and(eq(schema.projectGroups.projectId, projectId), eq(schema.projectGroups.groupId, groupId)));
  await syncProjectMembers(projectId);
  await audit(user.id, on ? "project.group_add" : "project.group_remove", { type: "project", id: projectId }, g.name);
  changed();
  return { ok: true };
}

/** For the Members tab: who is on the project and how. */
export async function getProjectPeople(projectId: string): Promise<
  | {
      ok: true;
      canManage: boolean;
      ownerId: string | null;
      people: { userId: string; direct: boolean; groups: string[] }[];
      groupIds: string[];
    }
  | { ok: false; error: string }
> {
  const user = await requireUser();
  if (!id.safeParse(projectId).success || !(await canAccessProject(user, projectId))) return { ok: false, error: "Project not found." };
  const [proj, members, pg, gm] = await Promise.all([
    db.select({ ownerId: schema.projects.ownerId }).from(schema.projects).where(eq(schema.projects.id, projectId)),
    db.select().from(schema.projectMembers).where(eq(schema.projectMembers.projectId, projectId)),
    db.select().from(schema.projectGroups).where(eq(schema.projectGroups.projectId, projectId)),
    db.select().from(schema.userGroupMembers),
  ]);
  const groupIds = pg.map((g) => g.groupId);
  const groupSet = new Set(groupIds);
  return {
    ok: true,
    canManage: await canManageProject(user, projectId),
    ownerId: proj[0]?.ownerId ?? null,
    groupIds,
    people: members.map((m) => ({
      userId: m.userId,
      direct: m.direct,
      groups: gm.filter((x) => x.userId === m.userId && groupSet.has(x.groupId)).map((x) => x.groupId),
    })),
  };
}
