"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CheckIcon, ChevronsUpDownIcon, FolderKanbanIcon, IterationCwIcon, PackageIcon, SettingsIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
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
 * The sidebar's project menu: one project at a time, with a switcher. The project you are in
 * (or the last one you opened) shows its sections, current releases and sprints.
 * Admins get a gear for the project's Administration.
 */
export function AgileNav({ projects, isAdmin }: { projects: AgileProject[]; isAdmin: boolean }) {
  const hydrated = useHydrated();
  const path = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  // Before hydration nothing is active or open, matching the server's shell.
  const pathname = hydrated ? path : "";
  const tab = hydrated ? params.get("tab") : null;
  const [picked, setPicked] = useState<string | null>(null);
  const inUrl = projects.find((p) => pathname === `/projects/${p.id}` || pathname.startsWith(`/projects/${p.id}/`));
  const stored = hydrated ? (picked ?? readLast()) : null;
  const current = inUrl ?? projects.find((p) => p.id === stored) ?? projects[0];

  useEffect(() => {
    if (inUrl) writeLast(inUrl.id);
  }, [inUrl]);

  function switchTo(p: AgileProject) {
    setPicked(p.id);
    writeLast(p.id);
    const first = p.sections[0];
    router.push(first ? `/projects/${p.id}?tab=${first.key}` : `/projects/${p.id}`);
  }

  const mine = projects.filter((p) => p.mine);
  const others = projects.filter((p) => !p.mine);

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
            <ProjectItem
              project={current}
              pathname={pathname}
              tab={tab}
              isAdmin={isAdmin}
              switcher={
                <DropdownMenuContent align="start" className="max-h-96 w-64 overflow-y-auto">
                  <DropdownMenuLabel className="text-xs text-muted-foreground">Switch project</DropdownMenuLabel>
                  {mine.map((p) => (
                    <SwitchItem key={p.id} p={p} current={p.id === current.id} onSelect={() => switchTo(p)} />
                  ))}
                  {others.length > 0 && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="text-xs text-muted-foreground">Other projects</DropdownMenuLabel>
                      {others.map((p) => (
                        <SwitchItem key={p.id} p={p} current={p.id === current.id} onSelect={() => switchTo(p)} />
                      ))}
                    </>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/projects">
                      <FolderKanbanIcon /> All projects
                    </Link>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              }
            />
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function SwitchItem({ p, current, onSelect }: { p: AgileProject; current: boolean; onSelect: () => void }) {
  return (
    <DropdownMenuItem onSelect={onSelect} aria-current={current || undefined}>
      <ProjectMark color={p.color} className="size-2.5" />
      <span className="min-w-0 flex-1 truncate">{p.name}</span>
      {current && <CheckIcon className="size-3.5 text-muted-foreground" />}
    </DropdownMenuItem>
  );
}

function readLast() {
  try {
    return localStorage.getItem(LAST);
  } catch {
    return null;
  }
}

function writeLast(id: string) {
  try {
    localStorage.setItem(LAST, id);
  } catch {}
}

function ProjectItem({
  project: p,
  pathname,
  tab,
  isAdmin,
  switcher,
}: {
  project: AgileProject;
  pathname: string;
  tab: string | null;
  isAdmin: boolean;
  switcher: React.ReactNode;
}) {
  const base = `/projects/${p.id}`;
  return (
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton tooltip={`${p.name}: switch project`} className={cn(isAdmin && "pr-14")} aria-label={`Project: ${p.name}. Switch project`}>
            <ProjectMark color={p.color} className="size-3" />
            <span className="truncate font-medium">{p.name}</span>
            <ChevronsUpDownIcon className="ml-auto size-3.5 text-sidebar-foreground/60" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        {switcher}
      </DropdownMenu>
      {isAdmin && (
        <SidebarMenuAction asChild className="right-7" title="Project administration">
          <Link href={`${base}/admin`} aria-label={`${p.name}: administration`}>
            <SettingsIcon />
          </Link>
        </SidebarMenuAction>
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
