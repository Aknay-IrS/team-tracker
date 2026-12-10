import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { DatabaseCard } from "@/components/integrations/database-card";
import { EmailCard } from "@/components/integrations/email-card";
import { requireAdmin } from "@/lib/auth";
import { getDatabaseOverview, getMailSettings } from "@/app/actions/integrations";

export const metadata: Metadata = { title: "Integrations" };

export default function Page() {
  return (
    <>
      <PageHeader title="Integrations" description="Bring your own database and email provider." />
      <Suspense
        fallback={
          <div className="grid max-w-4xl gap-6">
            <Skeleton className="h-[30rem] rounded-xl" />
            <Skeleton className="h-80 rounded-xl" />
          </div>
        }
      >
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const admin = await requireAdmin();
  const [overview, mail] = await Promise.all([getDatabaseOverview(), getMailSettings()]);
  return (
    <div className="grid max-w-4xl gap-6">
      <DatabaseCard overview={overview} />
      <EmailCard view={mail} adminEmail={admin.email} />
    </div>
  );
}
