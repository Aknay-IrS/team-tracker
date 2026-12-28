import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeftIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PortfolioTimeline } from "@/components/reports/portfolio-timeline";
import { requireUser } from "@/lib/auth";
import { requireMenu } from "@/lib/access";
import { loadPortfolio } from "@/lib/releases";

export const metadata: Metadata = { title: "Timeline" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Timeline"
        description="Every project, its releases and sprints on one time line, with a forecast against each date."
        actions={
          <Button size="sm" variant="outline" asChild>
            <Link href="/reports">
              <ChevronLeftIcon /> Reports
            </Link>
          </Button>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-lg" />}>
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const user = await requireUser();
  await requireMenu(user, "reports");
  const { today, rows } = await loadPortfolio(user);
  return <PortfolioTimeline rows={rows} today={today} />;
}
