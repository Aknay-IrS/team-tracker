import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { InviteUserDialog } from "@/components/admin/invite-user-dialog";
import { UsersTable } from "@/components/admin/users-table";
import { StatCards } from "@/components/admin/stat-cards";
import { requireAdmin } from "@/lib/auth";
import { adminOverview, listUsersForAdmin } from "@/lib/admin-data";

export const metadata: Metadata = { title: "Users" };

export default function AdminUsersPage() {
  return (
    <>
      <PageHeader
        title="People"
        description="Invite teammates, manage roles and access, and keep accounts healthy."
        actions={<InviteUserDialog />}
      />
      <Suspense fallback={<UsersSkeleton />}>
        <UsersContent />
      </Suspense>
    </>
  );
}

async function UsersContent() {
  const me = await requireAdmin();
  const [overview, users] = await Promise.all([adminOverview(), listUsersForAdmin()]);
  return (
    <div className="space-y-8">
      <StatCards
        items={[
          { label: "Members", value: overview.users, hint: `${overview.active} active` },
          { label: "Pending verification", value: overview.pendingVerification, hint: "Haven't confirmed email" },
          { label: "Projects", value: overview.projects, hint: `${overview.tasks} tasks in total` },
          { label: "Check-ins", value: overview.checkinsLast7Days, hint: "Last 7 days" },
        ]}
      />
      <UsersTable users={users} currentUserId={me.id} />
    </div>
  );
}

function UsersSkeleton() {
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-10 w-72 rounded-lg" />
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}
