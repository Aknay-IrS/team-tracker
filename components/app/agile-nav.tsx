"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronRightIcon, FolderKanbanIcon, IterationCwIcon, PackageIcon } from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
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
  sections: { key: string; label: string }[];
  sprints: { id: string; name: string }[];
  /** Current releases (Tuleap: the last five), each with its current sprints. */
  releases: { id: string; name: string; sprints: { id: string; name: string }[] }[];
};

/**
 * Tuleap-style project navigation: each project you belong to, with its sections, current sprints
 * and current releases. Only projects you can see are listed; sections follow the project's settings.
 */
export function AgileNav({ projects, more }: { projects: AgileProject[]; more: number }) {
  const hydrated = useHydrated();
  const path = usePathname();
  const params = useSearchParams();
  // Before hydration nothing is active or open, matching the server's shell.
  const pathname = hydrated ? path : "";
  const tab = hydrated ? params.get("tab") : null;
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Agile</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {projects.length === 0 && (
            <li className="px-2 py-1 text-xs text-sidebar-foreground/60">You aren&apos;t on any project yet.</li>
          )}
          {projects.map((p) => (
            <ProjectItem key={p.id} project={p} pathname={pathname} tab={tab} />
          ))}
          {more > 0 && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild size="sm" className="text-sidebar-foreground/70">
                <Link href="/projects">
                  <FolderKanbanIcon />
                  <span>{more} more project{more === 1 ? "" : "s"}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function ProjectItem({ project: p, pathname, tab }: { project: AgileProject; pathname: string; tab: string | null }) {
  const base = `/projects/${p.id}`;
  const inside = pathname === base || pathname.startsWith(base + "/");
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? inside;
  const first = p.sections.find((s) => s.key === "backlog") ?? p.sections[0];
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={p.name} isActive={inside && !expanded}>
        <Link href={first ? `${base}?tab=${first.key}` : base}>
          <ProjectMark color={p.color} className="size-3" />
          <span className="truncate">{p.name}</span>
        </Link>
      </SidebarMenuButton>
      <SidebarMenuAction
        onClick={() => setOpen(!expanded)}
        aria-label={expanded ? `Collapse ${p.name}` : `Expand ${p.name}`}
        aria-expanded={expanded}
      >
        <ChevronRightIcon className={cn("transition-transform", expanded && "rotate-90")} />
      </SidebarMenuAction>
      {expanded && (
        <SidebarMenuSub>
          {p.sections.map((s) => (
            <SidebarMenuSubItem key={s.key}>
              <SidebarMenuSubButton asChild size="sm" isActive={pathname === base && (tab ?? "board") === s.key}>
                <Link href={`${base}?tab=${s.key}`}>{s.label}</Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
          {p.releases.map((r) => (
            <SidebarMenuSubItem key={r.id}>
              <SidebarMenuSubButton asChild size="sm" isActive={pathname === `${base}/releases/${r.id}`}>
                <Link href={`${base}/releases/${r.id}`} title={`Current release: ${r.name}`}>
                  <PackageIcon />
                  <span className="truncate">{r.name}</span>
                </Link>
              </SidebarMenuSubButton>
              {r.sprints.length > 0 && (
                <ul className="mt-0.5 ml-4 space-y-0.5 border-l border-sidebar-border pl-2">
                  {r.sprints.map((s) => (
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
              )}
            </SidebarMenuSubItem>
          ))}
          {p.sprints.map((s) => (
            <SidebarMenuSubItem key={s.id}>
              <SidebarMenuSubButton asChild size="sm" isActive={pathname === `${base}/sprints/${s.id}`}>
                <Link href={`${base}/sprints/${s.id}`} title={`Current sprint: ${s.name}`}>
                  <IterationCwIcon />
                  <span className="truncate">{s.name}</span>
                </Link>
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  );
}
