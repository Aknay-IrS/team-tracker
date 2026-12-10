import { Suspense } from "react";
import type { Metadata } from "next";
import { BellIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Inbox" };

export default function Page() {
  return (
    <>
      <PageHeader title="Inbox" description="Mentions, assignments and updates on tasks you watch." />
      <Suspense fallback={null}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  await requireUser();
  return <EmptyState icon={BellIcon} title="Coming soon" description="Notifications about your tasks will appear here." />;
}
