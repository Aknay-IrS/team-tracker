import { requireUser } from "@/lib/auth";
import { canAccessProject } from "@/lib/data";
import { loadReleases } from "@/lib/releases";
import { ReleasesView } from "./releases-view";

/** Project "Releases" tab: versions with their epics, stories and bugs, progress, burnup and notes. */
export async function ReleasesTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const user = await requireUser();
  if (!(await canAccessProject(user, projectId))) return null;
  const data = await loadReleases(user, projectId);
  return <ReleasesView projectId={projectId} canManage={canManage} data={data} />;
}
