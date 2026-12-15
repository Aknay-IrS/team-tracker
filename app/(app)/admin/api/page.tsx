import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { WebhooksManager } from "@/components/api/webhooks-manager";
import { AdminTokens } from "@/components/api/admin-tokens";
import { requireAdmin } from "@/lib/auth";
import { getApiAdminData } from "@/app/actions/webhooks";
import { listAllApiTokens } from "@/app/actions/api-tokens";

export const metadata: Metadata = { title: "API & webhooks" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="API & webhooks"
        description="Let your other tools read and update Team Tracker, and get told when things change."
      />
      <Suspense
        fallback={
          <div className="grid max-w-5xl gap-6">
            <Skeleton className="h-64 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        }
      >
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  await requireAdmin();
  const [data, tokens] = await Promise.all([getApiAdminData(), listAllApiTokens()]);
  return (
    <div className="grid max-w-5xl gap-6">
      <WebhooksManager initial={data} />
      <AdminTokens initial={tokens} />
    </div>
  );
}
