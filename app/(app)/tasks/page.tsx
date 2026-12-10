import { Suspense } from "react";
import type { Metadata } from "next";
import { ListTodoIcon, PlusIcon } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskDialog } from "@/components/tasks/task-dialog";
import { TaskList } from "@/components/tasks/task-list";
import { TaskFilterBar } from "@/components/tasks/filter-bar";
import { requireUser } from "@/lib/auth";
import { listMembers, listProjects, listTasks, type TaskFilters } from "@/lib/data";
import { CADENCES, PRIORITIES, STATUSES } from "@/lib/constants";
import { currentPeriods } from "@/lib/periods";
import type { Cadence, Priority, TaskStatus } from "@/lib/db/schema";

export const metadata: Metadata = { title: "Tasks" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SP = Record<string, string | string[] | undefined>;

/** Parses and whitelists every search param; anything unexpected is dropped. */
function parseFilters(sp: SP) {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const list = (k: string) =>
    one(k)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);
  const pick = <T extends string>(k: string, allowed: readonly T[]) =>
    list(k).filter((v): v is T => (allowed as readonly string[]).includes(v));

  const projectTokens = list("project");
  const assignee = one("assignee");
  const type = one("type");
  return {
    q: one("q").slice(0, 200),
    projectIds: projectTokens.filter((p) => UUID.test(p)),
    personal: projectTokens.includes("personal"),
    type: (CADENCES as readonly string[]).includes(type) ? (type as Cadence) : undefined,
    status: pick<TaskStatus>("status", STATUSES),
    priority: pick<Priority>("priority", PRIORITIES),
    assignee:
      assignee === "me" || assignee === "unassigned" ? assignee : UUID.test(assignee) ? assignee : undefined,
    paused: one("paused") === "1",
  };
}


export default function TasksPage(props: PageProps<"/tasks">) {
  return (
    <>
      <PageHeader
        title="Tasks"
        description="Every task you can see, one-off and recurring, across all your projects."
        actions={
          <Suspense fallback={<Button disabled><PlusIcon /> New task</Button>}>
            <NewTask />
          </Suspense>
        }
      />
      <Suspense fallback={<TasksSkeleton />}>
        <TasksContent searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function NewTask() {
  const user = await requireUser();
  const [projects, members] = await Promise.all([listProjects(user), listMembers()]);
  return (
    <TaskDialog projects={projects.map(toOption)} members={members}>
      <Button>
        <PlusIcon /> New task
      </Button>
    </TaskDialog>
  );
}

const toOption = (p: { id: string; name: string; color: string; memberIds: string[] }) => ({
  id: p.id,
  name: p.name,
  color: p.color,
  memberIds: p.memberIds,
});

async function TasksContent({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const f = parseFilters(await searchParams);

  const base: TaskFilters = {
    q: f.q || undefined,
    status: f.status.length ? f.status : undefined,
    priority: f.priority.length ? f.priority : undefined,
    assigneeId: f.assignee,
    includePaused: f.paused,
  };

  const [projects, members] = await Promise.all([listProjects(user, { includeArchived: true }), listMembers()]);
  // Only ever query projects the user can access (listProjects is already scoped).
  const allowedIds = f.projectIds.filter((id) => projects.some((p) => p.id === id));

  let tasks;
  if (allowedIds.length || f.personal) {
    const [inProjects, personal] = await Promise.all([
      allowedIds.length ? listTasks(user, { ...base, projectIds: allowedIds }) : Promise.resolve([]),
      f.personal ? listTasks(user, { ...base, personalOnly: true }) : Promise.resolve([]),
    ]);
    tasks = [...inProjects, ...personal].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  } else {
    tasks = await listTasks(user, base);
  }

  const counts = {
    all: tasks.length,
    once: tasks.filter((t) => t.cadence === "once").length,
    daily: tasks.filter((t) => t.cadence === "daily").length,
    weekly: tasks.filter((t) => t.cadence === "weekly").length,
  };
  const shown = f.type ? tasks.filter((t) => t.cadence === f.type) : tasks;
  const options = projects.filter((p) => p.status !== "archived").map(toOption);
  const filterProjects = projects.map((p) => ({ id: p.id, name: p.name, color: p.color, archived: p.status === "archived" }));
  const filtering = Boolean(f.q || f.projectIds.length || f.personal || f.status.length || f.priority.length || f.assignee || f.paused);

  return (
    <div className="space-y-5">
      <TaskFilterBar
        projects={filterProjects}
        members={members.map((m) => ({ id: m.id, name: m.name }))}
        counts={counts}
      />
      {shown.length === 0 && !filtering && !f.type ? (
        <EmptyState
          icon={ListTodoIcon}
          title="No tasks yet"
          description="Create your first task: a one-off to-do, a daily habit, or a weekly check-in."
          action={
            <TaskDialog projects={options} members={members}>
              <Button>
                <PlusIcon /> New task
              </Button>
            </TaskDialog>
          }
        />
      ) : (
        <TaskList
          tasks={shown}
          projects={options}
          members={members}
          selectable
          today={currentPeriods(user.timezone).today}
          emptyMessage="No tasks match these filters."
        />
      )}
    </div>
  );
}

function TasksSkeleton() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-28" />
      </div>
      <Skeleton className="h-9 w-80" />
      <div className="divide-y rounded-xl border">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 p-4">
            <Skeleton className="size-5 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
            <Skeleton className="size-7 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
