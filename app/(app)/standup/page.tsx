import { Suspense } from "react";
import type { Metadata } from "next";
import { UsersRoundIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Stand-up" };

export default function Page() {
  return (
    <>
      <PageHeader title="Stand-up" description="What everyone did yesterday, is doing today, and what is blocked." />
      <Suspense fallback={null}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  await requireUser();
  return <EmptyState icon={UsersRoundIcon} title="Coming soon" description="An automatic stand-up built from your team's activity." />;
}
