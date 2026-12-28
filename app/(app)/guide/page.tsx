import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { UserGuide } from "@/components/guide/user-guide";
import { requireUser } from "@/lib/auth";
import { helpScreens } from "@/lib/help";
import { GUIDES, WORKFLOWS } from "@/lib/guide-content";

export const metadata: Metadata = { title: "User guide" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="User guide"
        description="Team Tracker, explained simply: who can do what, step-by-step guides, pictures of how work flows, every screen, and how to install it."
      />
      <Suspense fallback={<GuideSkeleton />}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  // Admin screens are only described to admins; everyone else never sees those pages.
  // Only what this person may see leaves the server: admin screens, admin guides and install guides go to admins only.
  const screens = helpScreens().filter((s) => isAdmin || s.area !== "Admin");
  const guides = GUIDES.filter((g) => isAdmin || !g.adminOnly);
  const flows = WORKFLOWS.filter((w) => isAdmin || !w.adminOnly);
  return <UserGuide isAdmin={isAdmin} screens={screens} guides={guides} flows={flows} />;
}

function GuideSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 max-w-xl" />
      <Skeleton className="h-9 w-full" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-32" />
        ))}
      </div>
    </div>
  );
}
