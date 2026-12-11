import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ImportCenter } from "@/components/import/import-center";
import { requireAdmin } from "@/lib/auth";
import { getImportOverview } from "@/app/actions/import";

export const metadata: Metadata = { title: "Import" };

export default function Page(props: PageProps<"/admin/import">) {
  return (
    <>
      <PageHeader title="Import" description="Bring your work over from Jira, Tuleap or a spreadsheet." />
      <Suspense
        fallback={
          <div className="grid max-w-5xl gap-6">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        }
      >
        <Content searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const [overview, sp] = await Promise.all([getImportOverview(), searchParams]);
  const run = typeof sp.run === "string" && /^[0-9a-f-]{36}$/i.test(sp.run) ? sp.run : null;
  return <ImportCenter overview={overview} initialRunId={run} />;
}
