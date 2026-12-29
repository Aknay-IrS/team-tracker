"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { CheckIcon, ChevronDownIcon, FolderKanbanIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ProjectMark } from "@/components/projects/project-bits";
import { writeLast } from "./agile-nav";

export type SwitchProject = { id: string; name: string; color: string; mine: boolean; firstSection: string | null };

/**
 * Tuleap's "Switch to…": at the top right of the header, shown only while you are inside a
 * project. Lists the projects you are on first; admins also see the others.
 */
export function ProjectSwitcher({ projects }: { projects: SwitchProject[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const current = projects.find((p) => pathname === `/projects/${p.id}` || pathname.startsWith(`/projects/${p.id}/`));
  if (!current) return null;

  const mine = projects.filter((p) => p.mine);
  const others = projects.filter((p) => !p.mine);

  function go(p: SwitchProject) {
    writeLast(p.id);
    router.push(p.firstSection ? `/projects/${p.id}?tab=${p.firstSection}` : `/projects/${p.id}`);
  }

  const item = (p: SwitchProject) => (
    <DropdownMenuItem key={p.id} onSelect={() => go(p)} aria-current={p.id === current.id || undefined}>
      <ProjectMark color={p.color} className="size-2.5" />
      <span className="min-w-0 flex-1 truncate">{p.name}</span>
      {p.id === current.id && <CheckIcon className="size-3.5 text-muted-foreground" />}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 max-w-56 gap-1.5" data-testid="project-switcher" aria-label={`Switch project. Current project: ${current.name}`}>
          <span className="hidden text-muted-foreground sm:inline">Switch to…</span>
          <ProjectMark color={current.color} className="size-2.5 sm:hidden" />
          <ChevronDownIcon className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-96 w-64 overflow-y-auto">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Your projects</DropdownMenuLabel>
        {mine.length ? mine.map(item) : <p className="px-2 py-1.5 text-xs text-muted-foreground">You aren&apos;t on any project.</p>}
        {others.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Other projects</DropdownMenuLabel>
            {others.map(item)}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/projects">
            <FolderKanbanIcon /> All projects
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
