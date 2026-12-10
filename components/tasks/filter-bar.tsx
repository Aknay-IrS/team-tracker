"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDownIcon, Loader2Icon, SearchIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { COLOR_CLASSES, PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from "@/lib/constants";

type Counts = { all: number; once: number; daily: number; weekly: number };

const TYPES = [
  { id: "", label: "All", key: "all" },
  { id: "once", label: "One-off", key: "once" },
  { id: "daily", label: "Daily", key: "daily" },
  { id: "weekly", label: "Weekly", key: "weekly" },
] as const;

export function TaskFilterBar({
  projects,
  members,
  counts,
}: {
  projects: { id: string; name: string; color: string; archived: boolean }[];
  members: { id: string; name: string }[];
  counts: Counts;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const lastPushedQ = useRef(params.get("q") ?? "");

  const list = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);

  const update = (mutate: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(params.toString());
    mutate(next);
    const qs = next.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  const setList = (k: string, values: string[]) =>
    update((p) => (values.length ? p.set(k, values.join(",")) : p.delete(k)));
  const toggleIn = (k: string, v: string) => {
    const cur = list(k);
    setList(k, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
  };
  const setOne = (k: string, v: string) => update((p) => (v ? p.set(k, v) : p.delete(k)));

  // Debounced search → URL.
  useEffect(() => {
    if (q === lastPushedQ.current) return;
    const id = setTimeout(() => {
      lastPushedQ.current = q;
      setOne("q", q.trim());
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // Keep the input in sync when the URL changes elsewhere (e.g. "Clear").
  useEffect(() => {
    const urlQ = params.get("q") ?? "";
    if (urlQ !== lastPushedQ.current) {
      lastPushedQ.current = urlQ;
      setQ(urlQ);
    }
  }, [params]);

  const type = params.get("type") ?? "";
  const selProjects = list("project");
  const selStatus = list("status");
  const selPriority = list("priority");
  const assignee = params.get("assignee") ?? "";
  const paused = params.get("paused") === "1";
  const active = Boolean(q || selProjects.length || selStatus.length || selPriority.length || assignee || paused);

  const assigneeLabel =
    assignee === "me"
      ? "Me"
      : assignee === "unassigned"
        ? "Unassigned"
        : (members.find((m) => m.id === assignee)?.name ?? "Anyone");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search titles and notes…"
            className="pl-9"
            aria-label="Search tasks"
            maxLength={200}
          />
        </div>

        <FilterMenu label="Project" count={selProjects.length}>
          <DropdownMenuCheckboxItem
            checked={selProjects.includes("personal")}
            onCheckedChange={() => toggleIn("project", "personal")}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="size-2 rounded-full border border-muted-foreground/50" /> Personal
          </DropdownMenuCheckboxItem>
          {projects.length > 0 && <DropdownMenuSeparator />}
          {projects.map((p) => (
            <DropdownMenuCheckboxItem
              key={p.id}
              checked={selProjects.includes(p.id)}
              onCheckedChange={() => toggleIn("project", p.id)}
              onSelect={(e) => e.preventDefault()}
            >
              <span className={cn("size-2 rounded-full", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} />
              <span className="truncate">{p.name}</span>
              {p.archived && <span className="ml-auto text-[10px] text-muted-foreground">archived</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterMenu>

        <FilterMenu label="Status" count={selStatus.length}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">One-off tasks</DropdownMenuLabel>
          {STATUSES.map((s) => (
            <DropdownMenuCheckboxItem
              key={s}
              checked={selStatus.includes(s)}
              onCheckedChange={() => toggleIn("status", s)}
              onSelect={(e) => e.preventDefault()}
            >
              {STATUS_LABEL[s]}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterMenu>

        <FilterMenu label="Priority" count={selPriority.length}>
          {PRIORITIES.map((p) => (
            <DropdownMenuCheckboxItem
              key={p}
              checked={selPriority.includes(p)}
              onCheckedChange={() => toggleIn("priority", p)}
              onSelect={(e) => e.preventDefault()}
            >
              {PRIORITY_LABEL[p]}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className={cn("gap-1.5", assignee && "border-primary/40 bg-accent/50")}>
              <span className="text-muted-foreground">Assignee:</span> {assigneeLabel}
              <ChevronDownIcon className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuRadioGroup value={assignee} onValueChange={(v) => setOne("assignee", v)}>
              <DropdownMenuRadioItem value="">Anyone</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="me">Me</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="unassigned">Unassigned</DropdownMenuRadioItem>
              {members.length > 0 && <DropdownMenuSeparator />}
              {members.map((m) => (
                <DropdownMenuRadioItem key={m.id} value={m.id}>
                  {m.name}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex items-center gap-2 rounded-md px-2">
          <Switch id="show-paused" checked={paused} onCheckedChange={(v) => setOne("paused", v ? "1" : "")} />
          <Label htmlFor="show-paused" className="text-sm font-normal text-muted-foreground">
            Show paused
          </Label>
        </div>

        {active && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ("");
              lastPushedQ.current = "";
              update((p) => {
                for (const k of ["q", "project", "status", "priority", "assignee", "paused"]) p.delete(k);
              });
            }}
          >
            <XIcon /> Clear
          </Button>
        )}
        {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Updating" />}
      </div>

      <div className="inline-flex rounded-lg border bg-muted/40 p-1" role="tablist" aria-label="Task type">
        {TYPES.map((t) => {
          const selected = type === t.id;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setOne("type", t.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-muted-foreground transition",
                selected && "bg-background text-foreground shadow-sm",
              )}
            >
              {t.label}
              <span className={cn("rounded-full px-1.5 text-[11px] tabular-nums", selected ? "bg-accent text-accent-foreground" : "bg-muted")}>
                {counts[t.key]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FilterMenu({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className={cn("gap-1.5", count > 0 && "border-primary/40 bg-accent/50")}>
          {label}
          {count > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums">
              {count}
            </span>
          )}
          <ChevronDownIcon className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-60 overflow-y-auto">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

