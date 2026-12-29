"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { IterationCwIcon, PackageIcon, SettingsIcon } from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { ProjectMark } from "@/components/projects/project-bits";
import { cn } from "@/lib/utils";
import { useHydrated } from "./use-hydrated";

export type AgileProject = {
  id: string;
  name: string;
  color: string;
  /** You are a member (admins also see projects they aren't on). */
  mine: boolean;
  sections: { key: string; label: string }[];
  sprints: { id: string; name: string }[];
  /** Current releases (Tuleap: the last five), each with its current sprints. */
  releases: { id: string; name: string; sprints: { id: string; name: string }[] }[];
};

const LAST = "tt:project";

/**
 * The sidebar's project menu: one project at a time. The project you are in (or the last one
 * you opened) shows its sections, current releases and sprints. Admins get a labelled Admin
 * button for the project's Administration. Switching projects is in the header ("Switch to…"),
 * shown while you are inside a project, as in Tuleap.
 */
export function AgileNav({ projects, isAdmin }: { projects: AgileProject[]; isAdmin: boolean }) {
  const hydrated = useHydrated();
  const path = usePathname();
  const params = useSearchParams();
  // Before hydration nothing is active or open, matching the server's shell.
  const pathname = hydrated ? path : "";
  const tab = hydrated ? params.get("tab") : null;
  const inUrl = projects.find((p) => pathname === `/projects/${p.id}` || pathname.startsWith(`/projects/${p.id}/`));
  const stored = hydrated ? readLast() : null;
  const current = inUrl ?? projects.find((p) => p.id === stored) ?? projects[0];

  useEffect(() => {
    if (inUrl) writeLast(inUrl.id);
  }, [inUrl]);

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Project</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {!hydrated && projects.length > 0 ? (
            // Which project to show depends on the address and your last choice: known only in the browser.
            <SidebarMenuSkeleton showIcon />
          ) : !current ? (
            <li className="px-2 py-1 text-xs text-sidebar-foreground/60">You aren&apos;t on any project yet.</li>
          ) : (
            <ProjectItem project={current} pathname={pathname} tab={tab} isAdmin={isAdmin} />
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function readLast() {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

export function writeLast(id: string) {
  try {
    localStorage.setItem(LAST, id);
  } catch {}
}

function ProjectItem({
  project: p,
  pathname,
  tab,
  isAdmin,
}: {
  project: AgileProject;
  pathname: string;
  tab: string | null;
  isAdmin: boolean;
}) {
  const base = `/projects/${p.id}`;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={p.name} className={cn(isAdmin && "pr-[4.5rem]")}>
        <Link href={base} aria-label={`Project: ${p.name}`}>
          <ProjectMark color={p.color} className="size-3" />
          <span className="truncate font-medium">{p.name}</span>
        </Link>
      </SidebarMenuButton>
      {isAdmin && (
        // Tuleap puts the project's administration beside its name; spelled out so it reads as a button.
        <Link
          href={`${base}/admin`}
          title="Project administration: columns, workflow, members, menu sections"
          aria-label={`${p.name}: project administration`}
          data-testid="project-admin-link"
          className={cn(
            "absolute top-1.5 right-1 flex h-5 items-center gap-1 rounded-md border border-sidebar-border bg-sidebar px-1.5 text-[11px] font-medium text-sidebar-foreground/80",
            "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none",
            "group-data-[collapsible=icon]:hidden",
            pathname.startsWith(`${base}/admin`) && "bg-sidebar-accent text-sidebar-accent-foreground",
          )}
        >
          <SettingsIcon className="size-3" />
          Admin
        </Link>
      )}
        <SidebarMenuSub>
          {p.sections.map((s) => (
            <SidebarMenuSubItem key={s.key}>
              <SidebarMenuSubButton asChild size="sm" isActive={pathname === base && (tab ?? p.sections[0]?.key) === s.key}>
                <Link href={`${base}?tab=${s.key}`}>{s.label}</Link>
              </SidebarMenuSubButton>
              {/* Tuleap: the current release and sprint sit under Backlog. */}
              {s.key === "backlog" && (p.releases.length > 0 || p.sprints.length > 0) && (
                <ul className="mt-0.5 ml-3 space-y-0.5 border-l border-sidebar-border pl-2">
                  {p.releases.map((r) => (
                    <li key={r.id}>
                      <SidebarMenuSubButton asChild size="sm" isActive={pathname === `${base}/releases/${r.id}`}>
                        <Link href={`${base}/releases/${r.id}`} title={`Current release: ${r.name}`}>
                          <PackageIcon />
                          <span className="truncate">{r.name}</span>
                        </Link>
                      </SidebarMenuSubButton>
                      {r.sprints.length > 0 && <SprintList sprints={r.sprints} base={base} pathname={pathname} nested />}
                    </li>
                  ))}
                  {p.sprints.length > 0 && <SprintList sprints={p.sprints} base={base} pathname={pathname} />}
                </ul>
              )}
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
    </SidebarMenuItem>
  );
}

function SprintList({ sprints, base, pathname, nested }: { sprints: { id: string; name: string }[]; base: string; pathname: string; nested?: boolean }) {
  return (
    <ul className={cn("space-y-0.5", nested && "mt-0.5 ml-3 border-l border-sidebar-border pl-2")}>
      {sprints.map((s) => (
        <li key={s.id}>
          <SidebarMenuSubButton asChild size="sm" isActive={pathname === `${base}/sprints/${s.id}`}>
            <Link href={`${base}/sprints/${s.id}`} title={`Current sprint: ${s.name}`}>
              <IterationCwIcon />
              <span className="truncate">{s.name}</span>
            </Link>
          </SidebarMenuSubButton>
        </li>
      ))}
    </ul>
  );
}
