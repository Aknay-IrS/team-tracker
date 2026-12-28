import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { MenusManager } from "@/components/admin/menus-manager";
import { requireAdmin } from "@/lib/auth";
import { listMembers } from "@/lib/data";
import { getMenuRules, listGroups } from "@/app/actions/access";

export const metadata: Metadata = { title: "Menus" };

export default function MenusPage() {
  return (
    <>
      <PageHeader
        title="Menus"
        description="Choose who sees each sidebar menu: switch it off, show it only to some groups or people, or hide it from some. Admins always see everything. Each project's own sections are set on the project, under Sections."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <MenusContent />
      </Suspense>
    </>
  );
}

async function MenusContent() {
  await requireAdmin();
  const [rules, groups, members] = await Promise.all([getMenuRules(), listGroups(), listMembers()]);
  return <MenusManager rules={rules} groups={groups} people={members.map((m) => ({ id: m.id, name: m.name, email: m.email }))} />;
}
