import { requireUser } from "@/lib/auth";
import { canAccessProject } from "@/lib/data";
import { loadBacklog } from "@/lib/planning";
import { canRankBacklog, canRunSprints, loadScrumSettings } from "@/lib/scrum";
import { db, schema } from "@/lib/db";
import { and, asc, eq } from "drizzle-orm";
import { BacklogView } from "./backlog-view";

/** Project "Backlog" tab: active cycle (with burndown), planned cycles, backlog. */
export async function BacklogTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const user = await requireUser();
  if (!(await canAccessProject(user, projectId))) return null;
  const [data, settings, canRun, canRank, members] = await Promise.all([
    loadBacklog(user, projectId),
    loadScrumSettings(projectId),
    canRunSprints(user, projectId),
    canRankBacklog(user, projectId),
    db
      .select({ id: schema.users.id, name: schema.users.name })
      .from(schema.projectMembers)
      .innerJoin(schema.users, eq(schema.projectMembers.userId, schema.users.id))
      .where(and(eq(schema.projectMembers.projectId, projectId), eq(schema.users.status, "active")))
      .orderBy(asc(schema.users.name)),
  ]);
  const nameOf = (id: string | null) => (id ? (members.find((m) => m.id === id)?.name ?? null) : null);
  return (
    <BacklogView
      projectId={projectId}
      canManage={canRun}
      data={data}
      scrum={{
        settings,
        members,
        canEditSettings: canManage,
        canRank,
        productOwnerName: nameOf(settings.productOwnerId),
        scrumMasterName: nameOf(settings.scrumMasterId),
      }}
    />
  );
}
