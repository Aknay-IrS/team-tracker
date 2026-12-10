import { TargetIcon } from "lucide-react";
import { EmptyState } from "@/components/page-header";

/** Stub: project goals (Planning agent). */
export function GoalsTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  void projectId;
  void canManage;
  return <EmptyState icon={TargetIcon} title="Goals" description="Track outcomes and link tasks to them. Coming soon." />;
}
