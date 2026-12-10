import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceSettingsForm } from "@/components/admin/workspace-settings-form";
import { SecurityPosture } from "@/components/admin/security-posture";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { environmentStatus } from "@/lib/admin-data";

export const metadata: Metadata = { title: "Workspace" };

export default function WorkspaceSettingsPage() {
  return (
    <>
      <PageHeader title="Workspace" description="Control who can join, and review how your team's data is protected." />
      <Suspense
        fallback={
          <div className="grid gap-6 lg:grid-cols-5">
            <Skeleton className="h-[28rem] rounded-xl lg:col-span-3" />
            <Skeleton className="h-[28rem] rounded-xl lg:col-span-2" />
          </div>
        }
      >
        <WorkspaceContent />
      </Suspense>
    </>
  );
}

async function WorkspaceContent() {
  await requireAdmin();
  const [settings, env] = await Promise.all([getSettings(), environmentStatus()]);
  return (
    <div className="grid items-start gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3">
        <WorkspaceSettingsForm initial={settings} />
      </div>
      <div className="lg:col-span-2">
        <SecurityPosture env={env} />
      </div>
    </div>
  );
}
