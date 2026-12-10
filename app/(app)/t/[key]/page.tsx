import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeftIcon, SearchXIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/page-header";
import { TaskDetail } from "@/components/task-panel/task-detail";
import { getTaskDetail } from "@/app/actions/task-detail";

export const metadata: Metadata = { title: "Task" };

/** Shareable full-page view of one task: `/t/WEB-12`. */
export default function TaskPage(props: PageProps<"/t/[key]">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3 h-7 px-2 text-xs text-muted-foreground">
        <Link href="/tasks">
          <ArrowLeftIcon /> All tasks
        </Link>
      </Button>
      <Suspense fallback={<Skeleton className="h-96 rounded-lg" />}>
        <TaskPageContent params={props.params} />
      </Suspense>
    </div>
  );
}

async function TaskPageContent({ params }: { params: PageProps<"/t/[key]">["params"] }) {
  const { key } = await params;
  const res = await getTaskDetail(decodeURIComponent(key));
  if (!res.ok) {
    return <EmptyState icon={SearchXIcon} title="Task not found" description={res.error} />;
  }
  const t = res.detail.task;
  return (
    <div className="rounded-lg border bg-card p-5 sm:p-7">
      <TaskDetail key={`${t.id}:${String(t.updatedAt)}`} detail={res.detail} />
    </div>
  );
}
