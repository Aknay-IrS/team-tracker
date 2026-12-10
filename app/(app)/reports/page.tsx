import { Suspense } from "react";
import type { Metadata } from "next";
import { FileBarChartIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Reports" };

export default function Page() {
  return (
    <>
      <PageHeader title="Reports" description="Weekly project reports: done, in progress, blocked, hours and goals." />
      <Suspense fallback={null}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  await requireUser();
  return <EmptyState icon={FileBarChartIcon} title="Coming soon" description="Friday reports for your projects will appear here." />;
}
