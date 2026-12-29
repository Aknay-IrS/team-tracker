"use client";

import { useSearchParams } from "next/navigation";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReleaseDialog } from "@/components/planning/release-dialog";
import { TaskDialog, type ProjectOption } from "@/components/tasks/task-dialog";
import type { Member } from "@/lib/data";
import type { TaskType } from "@/lib/db/schema";

const BY_TAB: Record<string, { label: string; type?: TaskType }> = {
  dashboard: { label: "New task" },
  backlog: { label: "New story", type: "story" },
  stories: { label: "New story", type: "story" },
  bugs: { label: "New bug", type: "bug" },
};

/** The project header's create button follows the open tab: New story on User Stories, New bug on Bugs, New release on Releases. */
export function ProjectCreateButton({
  projectId,
  projects,
  members,
  defaultTab,
  tabs,
  canManageReleases,
  suggestedRelease,
}: {
  projectId: string;
  projects: ProjectOption[];
  members: Member[];
  defaultTab: string;
  tabs: string[];
  canManageReleases: boolean;
  suggestedRelease: string;
}) {
  const asked = useSearchParams().get("tab");
  const tab = asked && tabs.includes(asked) ? asked : defaultTab;

  if (tab === "releases" && canManageReleases) {
    return (
      <ReleaseDialog projectId={projectId} suggestedName={suggestedRelease}>
        <Button size="sm">
          <PlusIcon /> New release
        </Button>
      </ReleaseDialog>
    );
  }
  const what = BY_TAB[tab] ?? { label: "New story", type: "story" as TaskType };
  return (
    // key: reopen with the right type when the tab changes
    <TaskDialog key={tab} projects={projects} members={members} defaultProjectId={projectId} defaultWorkType={what.type}>
      <Button size="sm">
        <PlusIcon /> {what.label}
      </Button>
    </TaskDialog>
  );
}
