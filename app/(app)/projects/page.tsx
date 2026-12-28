import { Suspense } from "react";
import { requireMenu } from "@/lib/access";
import Link from "next/link";
import type { Metadata } from "next";
import { ArchiveIcon, FolderKanbanIcon, PlusIcon } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectDialog } from "@/components/projects/project-dialog";
import { prettyDay } from "@/components/projects/dates";
import {
  MemberStack,
  ProjectMark,
  ProjectStatusBadge,
  TONE_CLASS,
  deadlineLabel,
} from "@/components/projects/project-bits";
import { requireUser } from "@/lib/auth";
import { listMembers, listProjects } from "@/lib/data";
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
  await requireMenu(user, "projects");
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
  await requireMenu(user, "projects");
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
    <div className="overflow-hidden rounded-lg border bg-card">
      <div
        aria-hidden
        className={cn(
          ROW_GRID,
          "hidden gap-x-6 border-b bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground lg:grid",
        )}
      >
        <span>Project</span>
        <span>Status</span>
        <span>Progress</span>
        <span>Members</span>
        <span className="text-right">Target date</span>
      </div>
      <ul className="divide-y">
        {projects.map((p) => {
          const pct = p.taskCount ? Math.round((p.doneCount / p.taskCount) * 100) : 0;
          const deadline = deadlineLabel(p.targetDate, today, p.status);
          return (
            <li key={p.id}>
              <Link
                href={`/projects/${p.id}`}
                prefetch={true}
                className={cn(
                  ROW_GRID,
                  "group grid gap-x-6 gap-y-3 px-4 py-3.5 transition-colors hover:bg-muted/50",
                  "focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset",
                  p.status === "archived" && "text-muted-foreground",
                )}
              >
                {/* Name + description */}
                <div className="flex min-w-0 items-start gap-3">
                  <ProjectMark color={p.color} className="mt-1" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold group-hover:text-primary">{p.name}</h2>
                      <ProjectStatusBadge status={p.status} className="lg:hidden" />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {p.description || "No description"}
                    </p>
                  </div>
                </div>

                {/* Status (desktop column) */}
                <div className="hidden items-center lg:flex">
                  <ProjectStatusBadge status={p.status} />
                </div>

                {/* Progress */}
                <div className="flex items-center gap-3">
                  <div
                    className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]"
                    role="progressbar"
                    aria-label={`${p.name} progress`}
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuetext={`${p.doneCount} of ${p.taskCount} tasks done`}
                  >
                    <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                    {p.taskCount ? (
                      <>
                        <span className="font-medium text-foreground">{pct}%</span> · {p.doneCount}/{p.taskCount}
                      </>
                    ) : (
                      "No tasks"
                    )}
                  </span>
                </div>

                {/* Members + target date: one row on mobile, two columns on desktop */}
                <div className="flex items-center justify-between gap-3 lg:contents">
                  <div className="flex items-center">
                    <MemberStack members={p.memberIds.map((id) => byId.get(id)).filter((m) => m !== undefined)} />
                  </div>
                  <div className="flex flex-col items-end justify-center text-right text-xs leading-tight">
                    {p.targetDate ? (
                      <>
                        <span className="text-foreground tabular-nums">{prettyDay(p.targetDate)}</span>
                        {deadline && deadline.tone !== "muted" && (
                          <span className={cn("mt-0.5", TONE_CLASS[deadline.tone])}>{deadline.text}</span>
                        )}
                      </>
                    ) : (
                      <span className="text-muted-foreground">—<span className="sr-only">No target date</span></span>
                    )}
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const ROW_GRID = "lg:grid-cols-[minmax(0,1fr)_96px_180px_112px_120px] lg:items-center";

function GridSkeleton() {
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="h-9 border-b bg-muted/40" />
      <div className="divide-y">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-4">
            <Skeleton className="size-3 rounded-[3px]" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-48" />
              <Skeleton className="h-3 w-72 max-w-full" />
            </div>
            <Skeleton className="hidden h-1 w-48 lg:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
