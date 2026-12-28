import { Suspense } from "react";
import { requireMenu } from "@/lib/access";
import type { Metadata } from "next";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { requireUser } from "@/lib/auth";
import { listNotifications } from "@/app/actions/notifications";
import { InboxView } from "./inbox-view";

export const metadata: Metadata = { title: "Inbox" };

export default function Page() {
  return (
    <>
      <PageHeader title="Inbox" description="Mentions, assignments and updates on tasks you watch." />
      <Suspense fallback={<InboxSkeleton />}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const user = await requireUser();
  await requireMenu(user, "inbox");
  const res = await listNotifications({ unreadOnly: true, limit: 30 });
  const initial = res.ok ? { items: res.items, hasMore: res.hasMore } : { items: [], hasMore: false };
  return <InboxView initial={initial} timezone={user.timezone} />;
}

function InboxSkeleton() {
  return (
    <div className="max-w-3xl space-y-3">
      <Skeleton className="h-9 w-48 rounded-lg" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-16 rounded-lg" />
      ))}
    </div>
  );
}
