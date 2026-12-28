import { Suspense } from "react";
import { requireMenu } from "@/lib/access";
import Link from "next/link";
import type { Metadata } from "next";
import { FileBarChartIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ReportControls } from "@/components/reports/report-controls";
import { WeeklyReportView } from "@/components/reports/weekly-report";
import { EffortReportView } from "@/components/reports/effort-report";
import { buildEffortReport } from "@/lib/effort-report";
import { loadProjectFlow } from "@/lib/scrum";
import { FlowAndForecast } from "@/components/reports/flow-forecast";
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
        description="Weekly project reports, effort against estimates, and burndown charts."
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
  await requireMenu(user, "reports");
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
  const view = one("view") === "effort" ? "effort" : "weekly";
  const options = projects.map((p) => ({ id: p.id, key: p.key, name: p.name, color: p.color }));
  const tabs = <ReportTabs view={view} projectId={project.id} />;

  if (view === "effort") {
    const unit = one("unit");
    const effort = await buildEffortReport(user, project.id, {
      cycleId: one("cycle") || null,
      unit: unit === "hours" || unit === "points" ? unit : null,
    });
    if (!effort) return <EmptyState icon={FileBarChartIcon} title="Report unavailable" description="You don't have access to this project." />;
    const flow = await loadProjectFlow(user, project.id);
    return (
      <div className="space-y-6">
        {tabs}
        <EffortReportView report={effort} projects={options} />
        <section aria-labelledby="flow-h" className="space-y-3">
          <h2 id="flow-h" className="text-base font-semibold tracking-tight">
            Flow and forecast
          </h2>
          <FlowAndForecast data={flow} today={dayKey(new Date(), user.timezone)} />
        </section>
      </div>
    );
  }

  const currentWeek = mondayOf(dayKey(new Date(), user.timezone));
  const week = isDayKey(one("week")) ? mondayOf(one("week")) : currentWeek;

  const report = await buildWeeklyReport(user, project.id, week);
  if (!report) return <EmptyState icon={FileBarChartIcon} title="Report unavailable" description="You don't have access to this project." />;

  return (
    <div className="space-y-6">
      {tabs}
      <ReportControls
        projects={options}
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

function ReportTabs({ view, projectId }: { view: "weekly" | "effort"; projectId: string }) {
  const tab = (id: "weekly" | "effort", label: string) => (
    <Link
      href={id === "weekly" ? `/reports?project=${projectId}` : `/reports?view=effort&project=${projectId}`}
      aria-current={view === id ? "page" : undefined}
      className={
        view === id
          ? "rounded-md bg-background px-3 py-1.5 text-sm font-medium shadow-xs"
          : "rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
      }
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Report type" className="inline-flex rounded-lg bg-muted p-1 print:hidden">
      {tab("weekly", "Weekly report")}
      {tab("effort", "Effort and burndown")}
    </nav>
  );
}
