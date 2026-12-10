import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { FileBarChartIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportControls } from "@/components/reports/report-controls";
import { WeeklyReportView } from "@/components/reports/weekly-report";
import { requireUser } from "@/lib/auth";
import { listProjects } from "@/lib/data";
import { buildWeeklyReport, isDayKey, mondayOf, rangeLabel, weeklyReportText } from "@/lib/reports";
import { dayKey } from "@/lib/periods";

export const metadata: Metadata = { title: "Reports" };

export default function Page(props: PageProps<"/reports">) {
  return (
    <>
      <PageHeader
        title="Reports"
        description="Weekly project reports: done, in progress, blocked, hours and goals."
        className="print:hidden"
      />
      <Suspense fallback={<ReportSkeleton />}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Content({ searchParams }: { searchParams: PageProps<"/reports">["searchParams"] }) {
  const user = await requireUser();
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const projects = (await listProjects(user)).filter((p) => p.status !== "archived");
  if (!projects.length) {
    return (
      <EmptyState
        icon={FileBarChartIcon}
        title="No projects yet"
        description="Weekly reports are built per project. Create or join a project to see one."
        action={
          <Button size="sm" variant="outline" asChild>
            <Link href="/projects">Go to projects</Link>
          </Button>
        }
      />
    );
  }
  const requested = one("project");
  const project =
    projects.find((p) => p.id === requested) ??
    projects.find((p) => p.ownerId === user.id && p.status === "active") ??
    projects.find((p) => p.status === "active") ??
    projects[0];
  const currentWeek = mondayOf(dayKey(new Date(), user.timezone));
  const week = isDayKey(one("week")) ? mondayOf(one("week")) : currentWeek;

  const report = await buildWeeklyReport(user, project.id, week);
  if (!report) return <EmptyState icon={FileBarChartIcon} title="Report unavailable" description="You don't have access to this project." />;

  return (
    <div className="space-y-6">
      <ReportControls
        projects={projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color }))}
        projectId={project.id}
        week={week}
        weekLabel={rangeLabel(report.week.from, report.week.to)}
        currentWeek={currentWeek}
        text={weeklyReportText(report)}
      />
      <WeeklyReportView report={report} />
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-full max-w-2xl" />
      <Skeleton className="h-24 rounded-lg" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Skeleton className="h-96 rounded-lg lg:col-span-2" />
        <Skeleton className="h-96 rounded-lg" />
      </div>
    </div>
  );
}
