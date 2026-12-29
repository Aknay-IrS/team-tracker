"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BadgeCheckIcon,
  BellIcon,
  BookOpenIcon,
  CheckIcon,
  DownloadIcon,
  FileBarChartIcon,
  FolderKanbanIcon,
  GroupIcon,
  ImportIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  ListTodoIcon,
  PaletteIcon,
  PlugIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  Settings2Icon,
  SlidersHorizontalIcon,
  UsersIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import type { Guide } from "@/lib/guide";
import { CodeBlock, useGuideProgress } from "./guide-parts";

/* ─── Progress ring ────────────────────────────────────────────────────────── */

export function ProgressRing({ done, total, size = 18 }: { done: number; total: number; size?: number }) {
  const r = size / 2 - 2;
  const c = 2 * Math.PI * r;
  const full = done >= total && total > 0;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} className="fill-none stroke-border" strokeWidth="2" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          className="fill-none stroke-primary transition-[stroke-dashoffset] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - (total ? done / total : 0))}
        />
      </svg>
      {full && (
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-primary text-primary-foreground animate-in zoom-in-50 duration-300 motion-reduce:animate-none">
          <CheckIcon className="size-2.5" strokeWidth={3.5} />
        </span>
      )}
    </span>
  );
}

/* ─── Table of contents ────────────────────────────────────────────────────── */

function TocItem({ guide, active, onOpen }: { guide: Guide; active: boolean; onOpen: () => void }) {
  const { done } = useGuideProgress(guide.id);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "page" : undefined}
      data-testid="guide-card"
      className={cn(
        "group relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "absolute top-1.5 bottom-1.5 -left-px w-0.5 rounded-full bg-primary transition-opacity duration-200",
          active ? "opacity-100" : "opacity-0",
        )}
        aria-hidden
      />
      <ProgressRing done={done.size} total={guide.steps.length} />
      <span className="min-w-0 flex-1 truncate">{guide.title}</span>
    </button>
  );
}

function TocChip({ guide, active, onOpen }: { guide: Guide; active: boolean; onOpen: () => void }) {
  const { done } = useGuideProgress(guide.id);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-foreground/80 bg-foreground text-background" : "bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      <ProgressRing done={done.size} total={guide.steps.length} size={14} />
      {guide.title}
    </button>
  );
}

/** Guides as a slim list (wide screens) or a row of chips (phones). */
export function GuideToc({ guides, current, onOpen, label }: { guides: Guide[]; current: string; onOpen: (id: string) => void; label: string }) {
  return (
    <>
      <nav aria-label={label} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] lg:hidden">
        {guides.map((g) => (
          <TocChip key={g.id} guide={g} active={g.id === current} onOpen={() => onOpen(g.id)} />
        ))}
      </nav>
      <nav aria-label={label} className="sticky top-20 hidden self-start lg:block">
        <p className="mb-2 px-2.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{label}</p>
        <div className="space-y-0.5 border-l">
          {guides.map((g) => (
            <TocItem key={g.id} guide={g} active={g.id === current} onOpen={() => onOpen(g.id)} />
          ))}
        </div>
      </nav>
    </>
  );
}

/* ─── Where to click: a small copy of the sidebar ──────────────────────────── */

type Item = { href: string; label: string; icon: LucideIcon };
// Mirrors components/app/app-sidebar.tsx NAV; keep the two in step.
const MAIN: Item[] = [
  { href: "/dashboard", label: "Today", icon: LayoutDashboardIcon },
  { href: "/inbox", label: "Inbox", icon: BellIcon },
  { href: "/tasks", label: "My tasks", icon: ListTodoIcon },
  { href: "/projects", label: "Projects", icon: FolderKanbanIcon },
  { href: "/standup", label: "Stand-up", icon: UsersRoundIcon },
  { href: "/reports", label: "Reports", icon: FileBarChartIcon },
  { href: "/export", label: "Export", icon: DownloadIcon },
];
const ACCOUNT: Item[] = [
  { href: "/settings", label: "Settings", icon: Settings2Icon },
  { href: "/guide", label: "User guide", icon: BookOpenIcon },
];
const ADMIN: Item[] = [
  { href: "/admin", label: "Users", icon: UsersIcon },
  { href: "/admin/groups", label: "Groups", icon: GroupIcon },
  { href: "/admin/menus", label: "Menus", icon: ListChecksIcon },
  { href: "/admin/settings", label: "Workspace", icon: SlidersHorizontalIcon },
  { href: "/admin/branding", label: "Branding", icon: PaletteIcon },
  { href: "/admin/integrations", label: "Integrations", icon: PlugIcon },
  { href: "/admin/import", label: "Import", icon: ImportIcon },
  { href: "/admin/audit", label: "Audit log", icon: ScrollTextIcon },
  { href: "/admin/licence", label: "Licence & support", icon: BadgeCheckIcon },
];

/** The most specific sidebar item for a link (so /reports/timeline lights up Reports). */
function targetOf(href: string) {
  const all = [...MAIN, ...ACCOUNT, ...ADMIN];
  return all.filter((i) => href === i.href || href.startsWith(i.href + "/")).sort((a, b) => b.href.length - a.href.length)[0];
}

const ROW = 1.875; // rem, one sidebar row in the picture
const SHOWN = 5; // rows visible in the window

function WhereToClick({ href }: { href: string }) {
  const target = targetOf(href);
  if (!target) return null;
  const admin = target.href.startsWith("/admin");
  // One flat list, group titles included, so the window can glide to any row.
  const rows: ({ kind: "title"; label: string } | ({ kind: "item" } & Item))[] = [
    ...MAIN.map((i) => ({ kind: "item" as const, ...i })),
    { kind: "title", label: "Account" },
    ...ACCOUNT.map((i) => ({ kind: "item" as const, ...i })),
    { kind: "title", label: "Administration" },
    ...ADMIN.map((i) => ({ kind: "item" as const, ...i })),
  ];
  const at = rows.findIndex((r) => r.kind === "item" && r.href === target.href);
  const offset = Math.max(0, Math.min(at - Math.floor(SHOWN / 2), rows.length - SHOWN));
  return (
    <figure className="rounded-xl border bg-muted/30 p-3" data-testid="where-to-click">
      <figcaption className="mb-2.5 px-1 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Where to click</figcaption>
      <div
        className="relative overflow-hidden rounded-lg border bg-sidebar [mask-image:linear-gradient(to_bottom,transparent,black_22%,black_78%,transparent)]"
        style={{ height: `${ROW * SHOWN}rem` }}
        aria-hidden
      >
        <ul
          className="px-2 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ transform: `translateY(-${offset * ROW}rem)` }}
        >
          {rows.map((r, i) =>
            r.kind === "title" ? (
              <li key={r.label} className="flex items-end px-2 pb-1 text-[10px] font-medium text-muted-foreground" style={{ height: `${ROW}rem` }}>
                {r.label}
              </li>
            ) : (
              <li key={r.href} className="flex items-center" style={{ height: `${ROW}rem` }}>
                <span
                  className={cn(
                    "relative flex w-full items-center gap-2 rounded-md px-2 py-1 text-[12px] transition-[background-color,color] duration-500",
                    i === at ? "tt-ping bg-primary font-medium text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  <r.icon className="size-3.5 shrink-0" />
                  {r.label}
                  {i === at && (
                    <svg viewBox="0 0 16 20" className="absolute top-3 right-3 h-4 w-3.5 drop-shadow animate-in fade-in slide-in-from-bottom-2 slide-in-from-right-2 duration-500 fill-mode-both [animation-delay:500ms] motion-reduce:animate-none">
                      <path d="M1 1 L1 15 L4.6 11.6 L7.2 17.6 L9.6 16.6 L7 10.8 L12 10.8 Z" className="fill-foreground stroke-background" strokeWidth="1.2" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
              </li>
            ),
          )}
        </ul>
      </div>
      <p className="mt-2.5 px-1 text-xs text-muted-foreground">
        In the sidebar, choose <span className="font-medium text-foreground">{target.label}</span>
        {admin ? " under Administration." : "."}
      </p>
    </figure>
  );
}

/* ─── The stepper ──────────────────────────────────────────────────────────── */

export function GuideStepper({ guide, start = 0 }: { guide: Guide; start?: number }) {
  const [at, setAtRaw] = useState(start);
  const [dir, setDir] = useState<1 | -1>(1);
  const setAt = (i: number) => {
    setDir(i >= at ? 1 : -1);
    setAtRaw(i);
  };
  const { done, toggle, reset } = useGuideProgress(guide.id);
  const step = guide.steps[at];
  const total = guide.steps.length;
  const last = at === total - 1;
  const where = step.link?.href ?? guide.home;
  const fill = total > 1 ? (at / (total - 1)) * 100 : 100;

  return (
    <section aria-labelledby={`g-${guide.id}`} className="min-w-0" data-testid="guide-stepper">
      <header key={guide.id} className="animate-in fade-in slide-in-from-bottom-1 duration-500 fill-mode-both motion-reduce:animate-none">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="font-medium text-primary">{guide.audience}</span>
          <span aria-hidden>·</span>
          <span>
            {done.size} of {total} steps done
          </span>
          {done.size > 0 && (
            <button type="button" onClick={reset} className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline">
              <RotateCcwIcon className="size-3" /> Start again
            </button>
          )}
        </div>
        <h2 id={`g-${guide.id}`} className="mt-2 font-display text-3xl leading-tight text-balance">
          {guide.title}
        </h2>
        <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">{guide.summary}</p>
      </header>

      {/* progress track */}
      <ol className="relative mt-7 flex items-center justify-between" aria-label="Steps">
        <span className="absolute top-1/2 right-3.5 left-3.5 h-px -translate-y-1/2 bg-border" aria-hidden />
        <span
          className="absolute top-1/2 left-3.5 h-px -translate-y-1/2 bg-primary transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ width: `calc((100% - 1.75rem) * ${fill / 100})` }}
          aria-hidden
        />
        {guide.steps.map((s, i) => (
          <li key={s.title} className="relative">
            <button
              type="button"
              onClick={() => setAt(i)}
              aria-current={i === at ? "step" : undefined}
              aria-label={`Step ${i + 1}: ${s.title}${done.has(i) ? " (done)" : ""}`}
              title={s.title}
              className={cn(
                "flex size-7 items-center justify-center rounded-full border bg-background text-xs font-medium tabular-nums outline-none transition-[background-color,border-color,color,transform] duration-300 focus-visible:ring-2 focus-visible:ring-ring",
                i === at && "scale-110 border-primary text-primary shadow-[0_0_0_4px] shadow-primary/12",
                done.has(i) && i !== at && "border-primary bg-primary text-primary-foreground",
                !done.has(i) && i !== at && "text-muted-foreground hover:border-foreground/40 hover:text-foreground",
              )}
            >
              {done.has(i) && i !== at ? <CheckIcon className="size-3.5" strokeWidth={3} /> : i + 1}
            </button>
          </li>
        ))}
      </ol>

      {/* the step */}
      <div className={cn("mt-8 grid gap-8", where && guide.kind === "use" && "md:grid-cols-[minmax(0,1fr)_15rem]")}>
        <div
          key={`${guide.id}:${at}`}
          className={cn(
            "min-w-0 animate-in fade-in duration-400 ease-out fill-mode-both motion-reduce:animate-none",
            dir === 1 ? "slide-in-from-right-4" : "slide-in-from-left-4",
          )}
        >
          <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
            Step {at + 1} of {total}
          </p>
          <h3 className="mt-1.5 text-2xl font-semibold tracking-tight text-balance">{step.title}</h3>
          <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-muted-foreground">
            {step.body && <p className="max-w-prose">{step.body}</p>}
            {step.points && (
              <ul className="max-w-prose space-y-2.5">
                {step.points.map((p, i) => (
                  <li
                    key={p}
                    style={{ animationDelay: `${80 + i * 50}ms` }}
                    className="flex gap-3 animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both motion-reduce:animate-none"
                  >
                    <span className="mt-[0.6rem] size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                    <span className="text-foreground/85">{p}</span>
                  </li>
                ))}
              </ul>
            )}
            {step.code && <CodeBlock code={step.code} />}
          </div>
          {step.link && (
            <Button asChild variant="outline" className="group mt-6">
              <Link href={step.link.href}>
                {step.link.label}
                <ArrowUpRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
            </Button>
          )}
        </div>
        {where && guide.kind === "use" && (
          <div className="hidden md:block">
            <WhereToClick href={where} />
          </div>
        )}
      </div>

      {/* footer */}
      <div className="mt-8 flex flex-wrap items-center gap-3 border-t pt-5">
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox checked={done.has(at)} onCheckedChange={(v) => toggle(at, v === true)} />
          I&apos;ve done this step
        </label>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>
            <ArrowLeftIcon /> Back
          </Button>
          {last ? (
            <Button
              onClick={() => {
                const wasDone = done.size === total;
                toggle(at, true);
                if (!wasDone) toast.success(`${guide.title}: all done`);
              }}
            >
              <CheckIcon /> Finish
            </Button>
          ) : (
            <Button
              className="group"
              onClick={() => {
                toggle(at, true);
                setAt(at + 1);
              }}
            >
              Next <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5" />
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
