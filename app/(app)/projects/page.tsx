import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ArchiveIcon, CalendarClockIcon, FolderKanbanIcon, PlusIcon } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectDialog } from "@/components/projects/project-dialog";
import {
  ColorDot,
  MemberStack,
  ProjectStatusBadge,
  TONE_CLASS,
  deadlineLabel,
} from "@/components/projects/project-bits";
import { requireUser } from "@/lib/auth";
import { listMembers, listProjects } from "@/lib/data";
import { COLOR_CLASSES } from "@/lib/constants";
import { currentPeriods } from "@/lib/periods";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage(props: PageProps<"/projects">) {
  return (
    <>
      <PageHeader
        title="Projects"
        description="Everything your team is working on, side by side."
        actions={
          <Suspense fallback={<Skeleton className="h-9 w-32" />}>
            <HeaderActions searchParams={props.searchParams} />
          </Suspense>
        }
      />
      <Suspense fallback={<GridSkeleton />}>
        <ProjectGrid searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

type SP = PageProps<"/projects">["searchParams"];

async function HeaderActions({ searchParams }: { searchParams: SP }) {
  const [user, sp, members] = await Promise.all([requireUser(), searchParams, listMembers()]);
  const archived = sp.archived === "1";
  return (
    <>
      <Button variant="ghost" size="sm" asChild>
        <Link href={archived ? "/projects" : "/projects?archived=1"}>
          <ArchiveIcon />
          {archived ? "Hide archived" : "Show archived"}
        </Link>
      </Button>
      <ProjectDialog members={members} currentUserId={user.id}>
        <Button>
          <PlusIcon /> New project
        </Button>
      </ProjectDialog>
    </>
  );
}

async function ProjectGrid({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const sp = await searchParams;
  const [projects, members] = await Promise.all([
    listProjects(user, { includeArchived: sp.archived === "1" }),
    listMembers(),
  ]);
  const { today } = currentPeriods(user.timezone);
  const byId = new Map(members.map((m) => [m.id, m]));

  if (!projects.length) {
    return (
      <EmptyState
        icon={FolderKanbanIcon}
        title="No projects yet"
        description="Create a project to group tasks, invite teammates and track progress together."
        action={
          <ProjectDialog members={members} currentUserId={user.id}>
            <Button>
              <PlusIcon /> Create your first project
            </Button>
          </ProjectDialog>
        }
      />
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map((p) => {
        const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
        const deadline = deadlineLabel(p.targetDate, today, p.status);
        const color = COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate;
        return (
          <Link
            key={p.id}
            href={`/projects/${p.id}`}
            prefetch={true}
            className={cn(
              "group relative flex flex-col overflow-hidden rounded-xl border bg-card p-5 transition",
              "hover:-translate-y-0.5 hover:border-foreground/15 hover:shadow-lg hover:shadow-black/[0.03] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              p.status === "archived" && "opacity-70",
            )}
          >
            <span className={cn("absolute inset-x-0 top-0 h-1", color.bar)} aria-hidden />
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", color.soft)}>
                  <ColorDot color={p.color} className="size-3" />
                </span>
                <h2 className="truncate text-base font-semibold tracking-tight">{p.name}</h2>
              </div>
              <ProjectStatusBadge status={p.status} />
            </div>

            <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted-foreground">
              {p.description || <span className="italic opacity-70">No description</span>}
            </p>

            <div className="mt-5 space-y-2">
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-muted-foreground">
                  {p.doneCount} of {p.taskCount} task{p.taskCount === 1 ? "" : "s"} done
                </span>
                <span className="font-medium tabular-nums">{pct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div className={cn("h-full rounded-full transition-all", color.bar)} style={{ width: `${pct}%` }} />
              </div>
            </div>

            <div className="mt-5 flex items-center justify-between border-t pt-4">
              <MemberStack members={p.memberIds.map((id) => byId.get(id)).filter((m) => m !== undefined)} />
              {deadline ? (
                <span className={cn("flex items-center gap-1.5 text-xs", TONE_CLASS[deadline.tone])}>
                  <CalendarClockIcon className="size-3.5" />
                  {deadline.text}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">No target date</span>
              )}
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-56 rounded-xl" />
      ))}
    </div>
  );
}
