import { Suspense } from "react";
import type { Metadata } from "next";
import { PlugIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { requireAdmin } from "@/lib/auth";

export const metadata: Metadata = { title: "Integrations" };

export default function Page() {
  return (
    <>
      <PageHeader title="Integrations" description="Bring your own database and email provider." />
      <Suspense fallback={null}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  await requireAdmin();
  return <EmptyState icon={PlugIcon} title="Coming soon" description="Connect your own PostgreSQL database or email service." />;
}
