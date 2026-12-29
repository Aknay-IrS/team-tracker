"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  BellIcon,
  CornerDownLeftIcon,
  DownloadIcon,
  FileBarChartIcon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  ListTodoIcon,
  Loader2Icon,
  PlugIcon,
  ScrollTextIcon,
  SearchIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  UsersIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useOpenTask } from "@/components/task-panel/use-open-task";
import { STATUS_STYLE, TaskKey } from "@/components/tasks/badges";
import { initialsOf } from "@/components/projects/project-bits";
import { COLOR_CLASSES, STATUS_LABEL } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { searchPalette, type PaletteResult } from "./actions";

type Page = { href: string; label: string; icon: LucideIcon; keywords?: string; admin?: boolean };

const PAGES: Page[] = [
  { href: "/dashboard", label: "Today", icon: LayoutDashboardIcon, keywords: "dashboard home" },
  { href: "/tasks", label: "My tasks", icon: ListTodoIcon, keywords: "personal list" },
  { href: "/projects", label: "Projects", icon: FolderKanbanIcon, keywords: "boards" },
  { href: "/inbox", label: "Inbox", icon: BellIcon, keywords: "notifications mentions" },
  { href: "/standup", label: "Stand-up", icon: UsersRoundIcon, keywords: "standup daily yesterday" },
  { href: "/reports", label: "Reports", icon: FileBarChartIcon, keywords: "friday weekly report" },
  { href: "/export", label: "Export", icon: DownloadIcon, keywords: "download csv excel pdf" },
  { href: "/settings", label: "Settings", icon: Settings2Icon, keywords: "account profile password preferences" },
  { href: "/admin", label: "Users", icon: UsersIcon, keywords: "admin people invite", admin: true },
  { href: "/admin/settings", label: "Workspace settings", icon: SlidersHorizontalIcon, keywords: "admin workspace", admin: true },
  { href: "/admin/integrations", label: "Integrations", icon: PlugIcon, keywords: "admin database email smtp", admin: true },
  { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon, keywords: "admin security history", admin: true },
];

const noopSubscribe = () => () => {};
/** "⌘" on Apple platforms, "Ctrl" elsewhere (decided after hydration). */
function useModKey() {
  return useSyncExternalStore(
    noopSubscribe,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "⌘",
  );
}

/**
 * Global ⌘K / Ctrl+K palette plus its "Search" trigger for the top bar.
 * Searches tasks (key or title), projects, people and pages within the user's access.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const mod = useModKey();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label="Search"
        aria-keyshortcuts="Meta+K Control+K"
        className="h-8 gap-2 px-2 font-normal text-muted-foreground shadow-none sm:w-44 sm:justify-start sm:px-2.5"
      >
        <SearchIcon className="size-4" />
        <span className="hidden sm:inline">Search</span>
        <kbd className="pointer-events-none ml-auto hidden h-5 items-center gap-0.5 rounded-[4px] border bg-muted px-1.5 font-sans text-[11px] font-medium text-muted-foreground sm:inline-flex">
          {mod === "⌘" ? <span className="text-xs">⌘</span> : "Ctrl"}K
        </kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Search tasks, projects, people and pages"
        className="top-[12vh] sm:max-w-xl"
      >
        {open && <Palette onClose={() => setOpen(false)} />}
      </CommandDialog>
    </>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { open: openTask } = useOpenTask();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Extract<PaletteResult, { ok: true }> | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  // Debounced server search (immediate for the empty query → recent tasks).
  useEffect(() => {
    const id = ++seq.current;
    const timer = setTimeout(
      () => {
        setLoading(true);
        searchPalette(query)
          .then((res) => {
            if (id !== seq.current) return;
            if (res.ok) setResult(res);
          })
          .catch(() => {})
          .finally(() => {
            if (id === seq.current) setLoading(false);
          });
      },
      query.trim() ? 180 : 0,
    );
    return () => clearTimeout(timer);
  }, [query]);

  const q = query.trim().toLowerCase();
  const pages = useMemo(
    () =>
      PAGES.filter((p) => !p.admin || result?.isAdmin).filter(
        (p) => !q || `${p.label} ${p.keywords ?? ""}`.toLowerCase().includes(q),
      ),
    [q, result?.isAdmin],
  );

  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  const tasks = result?.tasks ?? [];
  const projects = result?.projects ?? [];
  const people = result?.people ?? [];
  const nothing = !loading && !tasks.length && !projects.length && !people.length && !pages.length;

  // Results arrive asynchronously, so keep the highlighted item valid (first result by default).
  const values = [
    ...tasks.map((t) => `task:${t.id}`),
    ...projects.map((p) => `project:${p.id}`),
    ...people.map((m) => `person:${m.id}`),
    ...pages.map((p) => `page:${p.href}`),
  ];
  const [highlighted, setHighlighted] = useState("");
  const value = values.includes(highlighted) ? highlighted : (values[0] ?? "");

  return (
    <Command shouldFilter={false} loop value={value} onValueChange={setHighlighted} className="**:data-[slot=command-input-wrapper]:p-2 **:data-[slot=command-input-wrapper]:pb-1">
      <div className="relative">
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search tasks by key or title, projects, people…"
          maxLength={100}
          aria-label="Search"
        />
        {loading && (
          <Loader2Icon
            className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
            aria-label="Searching"
          />
        )}
      </div>
      <CommandList className="max-h-[min(60vh,28rem)] px-1 pb-1">
        {nothing && <CommandEmpty>No matches for “{query.trim()}”.</CommandEmpty>}

        {tasks.length > 0 && (
          <CommandGroup heading={result?.recent ? "Recently updated" : "Tasks"}>
            {tasks.map((t) => (
              <CommandItem
                key={t.id}
                value={`task:${t.id}`}
                onSelect={() => {
                  onClose();
                  openTask(t.key);
                }}
                className="gap-2.5"
              >
                <span className={cn("size-2 shrink-0 rounded-[3px]", STATUS_STYLE[t.status].dot)} title={STATUS_LABEL[t.status]} />
                <TaskKey value={t.key} className="w-16 truncate" />
                <span className={cn("min-w-0 flex-1 truncate", t.status === "done" && "text-muted-foreground line-through")}>
                  {t.title}
                </span>
                <span className="sr-only">, {STATUS_LABEL[t.status]}</span>
                {t.projectName && (
                  <span className="hidden max-w-36 shrink-0 items-center gap-1.5 text-xs text-muted-foreground sm:flex">
                    <span className={cn("size-2 shrink-0 rounded-[3px]", (COLOR_CLASSES[t.projectColor ?? "slate"] ?? COLOR_CLASSES.slate).dot)} />
                    <span className="truncate">{t.projectName}</span>
                  </span>
                )}
                <ReturnHint />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {projects.length > 0 && (
          <CommandGroup heading="Projects">
            {projects.map((p) => (
              <CommandItem key={p.id} value={`project:${p.id}`} onSelect={() => go(`/projects/${p.id}`)} className="gap-2.5">
                <span className={cn("size-2.5 shrink-0 rounded-[3px]", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <TaskKey value={p.key} />
                <ReturnHint />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {people.length > 0 && (
          <CommandGroup heading="People">
            {people.map((m) => (
              <CommandItem key={m.id} value={`person:${m.id}`} onSelect={() => go(`/tasks?assignee=${m.id}`)} className="gap-2.5">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[9px] font-semibold text-accent-foreground">
                  {initialsOf(m.name)}
                </span>
                <span className="min-w-0 truncate">{m.name}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{m.email}</span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">Their tasks</span>
                <ReturnHint />
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {pages.length > 0 && (
          <>
            {(tasks.length > 0 || projects.length > 0 || people.length > 0) && <CommandSeparator className="my-1" />}
            <CommandGroup heading="Go to">
              {pages.map((p) => (
                <CommandItem key={p.href} value={`page:${p.href}`} onSelect={() => go(p.href)} className="gap-2.5">
                  <p.icon className="text-muted-foreground" />
                  <span className="flex-1">{p.label}</span>
                  {p.admin && <span className="text-[11px] text-muted-foreground">Admin</span>}
                  <ReturnHint />
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
      <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground" aria-hidden>
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> to open
        </span>
        <span className="flex items-center gap-1">
          <Kbd>esc</Kbd> to close
        </span>
      </div>
    </Command>
  );
}

function ReturnHint() {
  return (
    // data-slot hides CommandItem's built-in check icon.
    <span data-slot="command-shortcut" className="ml-1 flex shrink-0" aria-hidden>
      <CornerDownLeftIcon className="size-3.5! text-muted-foreground opacity-0 group-data-selected/command-item:opacity-100" />
    </span>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] border bg-muted px-1 font-sans text-[10px] font-medium">
      {children}
    </kbd>
  );
}
