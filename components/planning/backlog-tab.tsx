import { requireUser } from "@/lib/auth";
import { canAccessProject } from "@/lib/data";
import { loadBacklog } from "@/lib/planning";
import { BacklogView } from "./backlog-view";

/** Project "Backlog" tab: active cycle (with burndown), planned cycles, backlog. */
export async function BacklogTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const user = await requireUser();
  if (!(await canAccessProject(user, projectId))) return null;
  const data = await loadBacklog(user, projectId);
  return <BacklogView projectId={projectId} canManage={canManage} data={data} />;
}
