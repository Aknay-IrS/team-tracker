import { ListOrderedIcon } from "lucide-react";
import { EmptyState } from "@/components/page-header";

/** Stub: cycles + backlog (Planning agent). */
export function BacklogTab({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  void projectId;
  void canManage;
  return (
    <EmptyState
      icon={ListOrderedIcon}
      title="Backlog and cycles"
      description="Plan work in one- or two-week cycles. Coming soon."
    />
  );
}
