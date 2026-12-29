import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeftIcon, Columns3Icon, DownloadIcon, LayoutListIcon, Settings2Icon, WorkflowIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ProjectDialog } from "@/components/projects/project-dialog";
import { ProjectMark } from "@/components/projects/project-bits";
import { SectionsDialog } from "@/components/projects/sections-dialog";
import { StatusesDialog } from "@/components/projects/statuses-dialog";
import { WorkflowDialog } from "@/components/projects/workflow-dialog";
import { MembersTab } from "@/components/projects/members-tab";
import { GoalsTab } from "@/components/planning/goals-tab";
import { requireAdmin } from "@/lib/auth";
import { getProject, listMembers } from "@/lib/data";

export const metadata: Metadata = { title: "Project administration" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Everything that configures a project, in one place. Admins only. */
export default function ProjectAdminPage(props: PageProps<"/projects/[id]/admin">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-lg" />}>
      <ProjectAdmin params={props.params} />
    </Suspense>
  );
}

async function ProjectAdmin({ params }: { params: PageProps<"/projects/[id]/admin">["params"] }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const user = await requireAdmin();
  const [project, members] = await Promise.all([getProject(user, id), listMembers()]);
  if (!project) notFound();

  const settings: { title: string; body: string; icon: React.ReactNode; control: React.ReactNode }[] = [
    {
      title: "Project details",
      body: "Name, key, description, owner, dates and status.",
      icon: <Settings2Icon />,
      control: (
        <ProjectDialog members={members} project={project} currentUserId={user.id}>
          <Button variant="outline" size="sm">Edit</Button>
        </ProjectDialog>
      ),
    },
    {
      title: "Statuses and taskboard",
      body: "Your own statuses (like QA or In review), what each counts as, their order, and which show as columns on the sprint and release taskboard.",
      icon: <Columns3Icon />,
      control: (
        <StatusesDialog projectId={project.id}>
          <Button variant="outline" size="sm">Edit</Button>
        </StatusesDialog>
      ),
    },
    {
      title: "Fields & workflow",
      body: "Extra fields on tasks, and which moves between columns are allowed.",
      icon: <WorkflowIcon />,
      control: (
        <WorkflowDialog projectId={project.id}>
          <Button variant="outline" size="sm">Edit</Button>
        </WorkflowDialog>
      ),
    },
    {
      title: "Menu sections",
      body: "Switch Dashboard, Backlog, User Stories, Bugs and Releases on or off, or show them to some people only.",
      icon: <LayoutListIcon />,
      control: (
        <SectionsDialog projectId={project.id} members={members}>
          <Button variant="outline" size="sm">Edit</Button>
        </SectionsDialog>
      ),
    },
    {
      title: "Export",
      body: "Download this project's tasks as a spreadsheet or CSV.",
      icon: <DownloadIcon />,
      control: (
        <Button variant="outline" size="sm" asChild>
          <Link href={`/export?projects=${project.id}`}>Export</Link>
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2 h-7 px-2 text-xs text-muted-foreground">
          <Link href={`/projects/${project.id}`}>
            <ArrowLeftIcon /> Back to {project.name}
          </Link>
        </Button>
        <div className="flex items-center gap-3">
          <ProjectMark color={project.color} className="size-3.5" />
          <h1 className="font-display text-2xl break-words">{project.name}: Administration</h1>
        </div>
        <p className="text-sm text-muted-foreground">Only admins see this page.</p>
      </div>

      <section aria-labelledby="settings-h" className="space-y-3">
        <h2 id="settings-h" className="text-base font-semibold tracking-tight">
          Settings
        </h2>
        <ul className="divide-y overflow-hidden rounded-lg border bg-card">
          {settings.map((s) => (
            <li key={s.title} className="flex items-center gap-4 px-4 py-3.5">
              <span className="text-muted-foreground [&_svg]:size-4" aria-hidden>
                {s.icon}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{s.title}</p>
                <p className="text-xs text-muted-foreground">{s.body}</p>
              </div>
              {s.control}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="members-h" className="space-y-3">
        <h2 id="members-h" className="text-base font-semibold tracking-tight">
          Members
        </h2>
        <MembersTab projectId={project.id} members={members} />
      </section>

      {/* The goals section brings its own heading. */}
      <GoalsTab projectId={project.id} canManage />
    </div>
  );
}
