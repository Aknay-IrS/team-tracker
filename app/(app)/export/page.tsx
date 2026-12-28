import { Suspense } from "react";
import { requireMenu } from "@/lib/access";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ExportBuilder } from "@/components/export/export-builder";
import { requireUser } from "@/lib/auth";
import { listProjects } from "@/lib/data";
import { currentPeriods } from "@/lib/periods";

export const metadata: Metadata = { title: "Export" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function ExportPage(props: PageProps<"/export">) {
  return (
    <>
      <PageHeader
        title="Export"
        description="Take your daily, weekly and project tasks anywhere: spreadsheets, reports, calendars or code."
      />
      <Suspense fallback={<BuilderSkeleton />}>
        <Builder searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Builder({ searchParams }: { searchParams: PageProps<"/export">["searchParams"] }) {
  const user = await requireUser();
  await requireMenu(user, "export");
  const [sp, projects] = await Promise.all([searchParams, listProjects(user, { includeArchived: true })]);
  const raw = typeof sp.projects === "string" ? sp.projects : "";
  const visible = new Set(projects.map((p) => p.id));
  // Only preselect ids that are well-formed and that this user can actually see.
  const initial = raw
    .split(",")
    .filter((id) => UUID.test(id) && visible.has(id))
    .slice(0, 200);

  return (
    <ExportBuilder
      projects={projects.map((p) => ({ id: p.id, name: p.name, color: p.color, archived: p.status === "archived" }))}
      initialProjectIds={initial}
      today={currentPeriods(user.timezone).today}
    />
  );
}

function BuilderSkeleton() {
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] xl:gap-12">
      <div className="space-y-6">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-40 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <Skeleton className="h-96 rounded-xl" />
    </div>
  );
}
