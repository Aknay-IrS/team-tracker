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
import { PriorityIcon, STATUS_STYLE } from "./badges";
import { listLabelOptions, type LabelOption } from "@/app/actions/board";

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
  showProjects = true,
}: {
  /** My tasks lists personal tasks only: no project filter. */
  showProjects?: boolean;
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
  const [labels, setLabels] = useState<LabelOption[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    listLabelOptions()
      .then((res) => {
        if (!cancelled && res.ok) setLabels(res.labels);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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
  const selLabels = list("label");
  const assignee = params.get("assignee") ?? "";
  const paused = params.get("paused") === "1";
  const active = Boolean(q || selProjects.length || selStatus.length || selPriority.length || selLabels.length || assignee || paused);

  const assigneeLabel =
    assignee === "me"
      ? "Me"
      : assignee === "unassigned"
        ? "Unassigned"
        : (members.find((m) => m.id === assignee)?.name ?? "Anyone");

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-1 border-b" role="tablist" aria-label="Task type">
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
                "relative -mb-px flex h-9 items-center gap-1.5 rounded-t-md border-b-2 border-transparent px-2.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                selected && "border-primary text-foreground",
              )}
            >
              {t.label}
              <span
                className={cn(
                  "min-w-5 rounded-[4px] px-1 text-center text-[11px] leading-4 font-medium tabular-nums",
                  selected ? "bg-accent text-accent-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {counts[t.key]}
              </span>
            </button>
          );
        })}
        {pending && <Loader2Icon className="mb-2.5 ml-auto size-4 animate-spin text-muted-foreground" aria-label="Updating" />}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search titles and notes…"
            className="h-8 pl-8"
            aria-label="Search tasks"
            maxLength={200}
          />
        </div>

        {showProjects && (
        <FilterMenu label="Project" count={selProjects.length}>
          <DropdownMenuCheckboxItem
            checked={selProjects.includes("personal")}
            onCheckedChange={() => toggleIn("project", "personal")}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="size-2 rounded-[3px] border border-muted-foreground/50" /> Personal
          </DropdownMenuCheckboxItem>
          {projects.length > 0 && <DropdownMenuSeparator />}
          {projects.map((p) => (
            <DropdownMenuCheckboxItem
              key={p.id}
              checked={selProjects.includes(p.id)}
              onCheckedChange={() => toggleIn("project", p.id)}
              onSelect={(e) => e.preventDefault()}
            >
              <span className={cn("size-2 rounded-[3px]", (COLOR_CLASSES[p.color] ?? COLOR_CLASSES.slate).dot)} />
              <span className="truncate">{p.name}</span>
              {p.archived && <span className="ml-auto text-[10px] text-muted-foreground">archived</span>}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterMenu>
        )}

        <FilterMenu label="Status" count={selStatus.length}>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">One-off tasks</DropdownMenuLabel>
          {STATUSES.map((s) => (
            <DropdownMenuCheckboxItem
              key={s}
              checked={selStatus.includes(s)}
              onCheckedChange={() => toggleIn("status", s)}
              onSelect={(e) => e.preventDefault()}
            >
              <span className={cn("size-2 rounded-[3px]", STATUS_STYLE[s].dot)} aria-hidden />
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
              <PriorityIcon priority={p} className="[&_svg]:size-3.5" />
              {PRIORITY_LABEL[p]}
            </DropdownMenuCheckboxItem>
          ))}
        </FilterMenu>

        <FilterMenu label="Label" count={selLabels.length}>
          {labels === null ? (
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Loading labels…</DropdownMenuLabel>
          ) : labels.length === 0 ? (
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
              No labels yet. Add them from a task’s panel.
            </DropdownMenuLabel>
          ) : (
            <>
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Tasks with any of</DropdownMenuLabel>
              {labels.map((l) => (
                <DropdownMenuCheckboxItem
                  key={l.id}
                  checked={selLabels.includes(l.id)}
                  onCheckedChange={() => toggleIn("label", l.id)}
                  onSelect={(e) => e.preventDefault()}
                >
                  <span className={cn("size-2 rounded-full", (COLOR_CLASSES[l.color] ?? COLOR_CLASSES.slate).dot)} aria-hidden />
                  <span className="truncate">{l.name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </>
          )}
        </FilterMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className={cn("gap-1.5 font-normal", assignee && "border-primary/40 bg-accent text-accent-foreground hover:bg-accent")}
            >
              <span className={cn("text-muted-foreground", assignee && "text-accent-foreground/70")}>Assignee</span>
              <span className="font-medium">{assigneeLabel}</span>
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

        {active && (
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => {
              setQ("");
              lastPushedQ.current = "";
              update((p) => {
                for (const k of ["q", "project", "status", "priority", "label", "assignee", "paused"]) p.delete(k);
              });
            }}
          >
            <XIcon /> Clear filters
          </Button>
        )}

        <div className="flex items-center gap-2 sm:ml-auto">
          <Switch id="show-paused" size="sm" checked={paused} onCheckedChange={(v) => setOne("paused", v ? "1" : "")} />
          <Label htmlFor="show-paused" className="text-xs font-normal text-muted-foreground">
            Show paused
          </Label>
        </div>
      </div>
    </div>
  );
}

function FilterMenu({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn("gap-1.5 font-normal", count > 0 && "border-primary/40 bg-accent text-accent-foreground hover:bg-accent")}
        >
          {label}
          {count > 0 && (
            <span className="min-w-4 rounded-[4px] bg-primary px-1 text-center text-[11px] leading-4 font-semibold text-primary-foreground tabular-nums">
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

