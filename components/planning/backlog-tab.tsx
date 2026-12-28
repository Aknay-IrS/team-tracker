import { requireUser } from "@/lib/auth";
import { canAccessProject } from "@/lib/data";
import { loadBacklog } from "@/lib/planning";
import { canCancelSprints, canRankBacklog, canRunSprints, loadScrumSettings } from "@/lib/scrum";
import { db, schema } from "@/lib/db";
import { and, asc, eq } from "drizzle-orm";
import { BacklogView } from "./backlog-view";

/** Tuleap-style Backlog: the top backlog with releases, or one release's planning (its backlog and sprints). */
export async function BacklogTab({
  projectId,
  canManage,
  releaseId,
}: {
  projectId: string;
  canManage: boolean;
  /** Plan one release (its backlog and sprints) instead of the top backlog. */
  releaseId?: string;
}) {
  const user = await requireUser();
  if (!(await canAccessProject(user, projectId))) return null;
  const [data, settings, canRun, canRank, canCancel, members] = await Promise.all([
    loadBacklog(user, projectId, releaseId ? { kind: "release", releaseId } : { kind: "top" }),
    loadScrumSettings(projectId),
    canRunSprints(user, projectId),
    canRankBacklog(user, projectId),
    canCancelSprints(user, projectId),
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
      canManageReleases={canManage}
      data={data}
      scrum={{
        settings,
        members,
        canEditSettings: canManage,
        canRank,
        canCancel,
        productOwnerName: nameOf(settings.productOwnerId),
        scrumMasterName: nameOf(settings.scrumMasterId),
      }}
    />
  );
}
