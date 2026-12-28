import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { GroupsManager } from "@/components/admin/groups-manager";
import { requireAdmin } from "@/lib/auth";
import { listMembers, listProjects } from "@/lib/data";
import { listGroups } from "@/app/actions/access";

export const metadata: Metadata = { title: "Groups" };

export default function GroupsPage() {
  return (
    <>
      <PageHeader
        title="Groups"
        description="Build groups of people, then add a group to projects or use it in menu rules. Changing a group updates every project it is on."
      />
      <Suspense fallback={<Skeleton className="h-80 rounded-xl" />}>
        <GroupsContent />
      </Suspense>
    </>
  );
}

async function GroupsContent() {
  const admin = await requireAdmin();
  const [groups, members, projects] = await Promise.all([listGroups(), listMembers(), listProjects(admin, { includeArchived: true })]);
  return (
    <GroupsManager
      groups={groups}
      people={members.map((m) => ({ id: m.id, name: m.name, email: m.email }))}
      projects={projects.map((p) => ({ id: p.id, name: p.name }))}
    />
  );
}
