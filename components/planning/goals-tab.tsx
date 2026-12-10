import { requireUser } from "@/lib/auth";
import { canAccessProject } from "@/lib/data";
import { loadGoals } from "@/lib/planning";
import { GoalsView } from "./goals-view";

/** Project "Goals" tab: goal cards with progress and linked tasks. */
export async function GoalsTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const user = await requireUser();
  if (!(await canAccessProject(user, projectId))) return null;
  const data = await loadGoals(user, projectId);
  return <GoalsView projectId={projectId} canManage={canManage} data={data} />;
}
