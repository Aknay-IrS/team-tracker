"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  CornerDownRightIcon,
  ExternalLinkIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { Guide, Role, Term, Workflow } from "@/lib/guide";
import type { HelpArea, HelpPage } from "@/lib/help";
import { Reveal, RoleArt } from "./illustrations";

/* ─── Progress kept on this device ─────────────────────────────────────────── */

const EVENT = "tt-guide-progress";
const keyOf = (id: string) => `tt-guide:${id}`;
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
};
const read = (id: string) => {
  try {
    return window.localStorage.getItem(keyOf(id)) ?? "";
  } catch {
    return "";
  }
};

/** Steps ticked off in one guide, saved in localStorage so they survive a reload on this device. */
export function useGuideProgress(id: string) {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(id),
    () => "",
  );
  const done = new Set(raw ? raw.split(",").map(Number) : []);
  const write = (next: Set<number>) => {
    try {
      if (next.size) window.localStorage.setItem(keyOf(id), [...next].sort((a, b) => a - b).join(","));
      else window.localStorage.removeItem(keyOf(id));
    } catch {
      /* private mode: progress just isn't kept */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return {
    done,
    toggle: (i: number, on: boolean) => {
      const next = new Set(done);
      if (on) next.add(i);
      else next.delete(i);
      write(next);
    },
    reset: () => write(new Set()),
  };
}

/* ─── Stepper ──────────────────────────────────────────────────────────────── */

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
  const finished = done.size === total;

  return (
    <section aria-labelledby={`g-${guide.id}`} className="min-w-0 rounded-xl border bg-card" data-testid="guide-stepper">
      <header className="space-y-3 border-b px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{guide.audience}</Badge>
          <span className="text-xs text-muted-foreground">
            {done.size} of {total} steps done
          </span>
          {done.size > 0 && (
            <Button variant="ghost" size="sm" className="ml-auto h-7 text-xs text-muted-foreground" onClick={reset}>
              <RotateCcwIcon /> Start again
            </Button>
          )}
        </div>
        <div>
          <h2 id={`g-${guide.id}`} className="font-display text-xl leading-tight">
            {guide.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{guide.summary}</p>
        </div>
        <Progress value={(done.size / total) * 100} aria-label={`${guide.title} progress`} className="h-1.5 [&>*]:transition-transform [&>*]:duration-500" />
      </header>

      <div className="grid min-w-0 md:grid-cols-[14rem_minmax(0,1fr)]">
        {/* Step list: a column on wide screens, a row of numbers on phones. */}
        <ol className="flex gap-1.5 overflow-x-auto border-b px-4 py-3 [scrollbar-width:none] md:flex-col md:gap-0.5 md:border-r md:border-b-0 md:px-2">
          {guide.steps.map((s, i) => (
            <li key={s.title} className="shrink-0">
              <button
                type="button"
                onClick={() => setAt(i)}
                aria-current={i === at ? "step" : undefined}
                aria-label={`Step ${i + 1}: ${s.title}${done.has(i) ? " (done)" : ""}`}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring md:px-2 md:py-1.5",
                  i === at ? "md:bg-muted md:font-medium" : "text-muted-foreground hover:text-foreground md:hover:bg-muted/60",
                )}
              >
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums transition-colors duration-300 md:size-6",
                    done.has(i)
                      ? "border-primary bg-primary text-primary-foreground"
                      : i === at
                        ? "border-primary text-primary"
                        : "border-border",
                  )}
                  aria-hidden
                >
                  {done.has(i) ? <CheckIcon className="size-3.5" /> : i + 1}
                </span>
                <span className="hidden min-w-0 md:inline">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>

        <div
          key={at}
          className={cn(
            "flex min-w-0 flex-col px-5 py-5 animate-in fade-in duration-300 fill-mode-both motion-reduce:animate-none",
            dir === 1 ? "slide-in-from-right-3" : "slide-in-from-left-3",
          )}
        >
          <p className="text-xs font-medium text-primary">
            Step {at + 1} of {total}
          </p>
          <h3 className="mt-1 text-lg font-semibold tracking-tight">{step.title}</h3>
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground">
            {step.body && <p>{step.body}</p>}
            {step.points && (
              <ul className="space-y-1.5">
                {step.points.map((p) => (
                  <li key={p} className="relative pl-4 before:absolute before:top-[0.6em] before:left-0.5 before:size-1.5 before:rounded-full before:bg-primary/60">
                    {p}
                  </li>
                ))}
              </ul>
            )}
            {step.code && <CodeBlock code={step.code} />}
          </div>
          {step.link && (
            <div className="mt-4">
              <Button asChild variant="outline" size="sm">
                <Link href={step.link.href}>
                  {step.link.label} <ExternalLinkIcon />
                </Link>
              </Button>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={done.has(at)} onCheckedChange={(v) => toggle(at, v === true)} />
              I&apos;ve done this step
            </label>
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" size="sm" disabled={at === 0} onClick={() => setAt(at - 1)}>
                <ArrowLeftIcon /> Back
              </Button>
              {last ? (
                <Button
                  size="sm"
                  onClick={() => {
                    toggle(at, true);
                    if (!finished) toast.success(`${guide.title}: all done`);
                  }}
                >
                  <CheckIcon /> Finish
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={() => {
                    toggle(at, true);
                    setAt(at + 1);
                  }}
                >
                  Next <ArrowRightIcon />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function CodeBlock({ code }: { code: string }) {
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-lg border bg-muted/50 px-4 py-3 pr-12 font-mono text-xs leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-1.5 right-1.5 size-7 text-muted-foreground"
        aria-label="Copy"
        onClick={() => {
          void navigator.clipboard.writeText(code).then(
            () => toast.success("Copied"),
            () => toast.error("Couldn't copy"),
          );
        }}
      >
        <CopyIcon className="size-3.5" />
      </Button>
    </div>
  );
}

/** A guide in a list: title, who it's for, and how far you've got. */
export function GuideCard({ guide, active, onOpen }: { guide: Guide; active?: boolean; onOpen: () => void }) {
  const { done } = useGuideProgress(guide.id);
  const total = guide.steps.length;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      data-testid="guide-card"
      className={cn(
        "flex w-full flex-col gap-1.5 rounded-lg border px-4 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-primary bg-primary/5" : "bg-card hover:bg-muted/50",
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium">{guide.title}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {done.size === total ? <CheckIcon className="size-4 text-primary" aria-label="Done" /> : `${done.size}/${total}`}
        </span>
      </span>
      <span className="line-clamp-2 text-xs text-muted-foreground">{guide.summary}</span>
      <span className="text-[11px] font-medium text-muted-foreground/80">{guide.audience}</span>
    </button>
  );
}

/* ─── Workflow diagram ─────────────────────────────────────────────────────── */

export function WorkflowDiagram({ flow }: { flow: Workflow }) {
  return (
    <section aria-labelledby={`w-${flow.id}`} className="@container rounded-xl border bg-card p-5" data-testid="workflow">
      <h3 id={`w-${flow.id}`} className="font-semibold tracking-tight">
        {flow.title}
      </h3>
      <p className="mt-1 text-sm text-muted-foreground">{flow.summary}</p>

      <div className="mt-5 grid gap-6 @2xl:grid-cols-[minmax(0,1fr)_16rem]">
        <ol className="relative space-y-0">
          {flow.nodes.map((n, i) => (
            <Reveal as="li" key={n.label} delay={i * 90} className="relative flex gap-3 pb-5 last:pb-0">
              {i < flow.nodes.length - 1 && <span className="absolute top-8 bottom-0 left-[0.9375rem] w-px bg-border" aria-hidden />}
              <span className="relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-background text-xs font-semibold text-primary tabular-nums">
                {i + 1}
              </span>
              <div className="min-w-0 pt-1">
                <p className="text-sm font-medium">{n.label}</p>
                <p className="text-sm text-muted-foreground">{n.detail}</p>
              </div>
            </Reveal>
          ))}
          {flow.loop && (
            <li className="mt-3 flex items-start gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
              <RotateCcwIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              {flow.loop}
            </li>
          )}
        </ol>

        {(flow.branches?.length || flow.notes?.length) && (
          <div className="space-y-4">
            {flow.branches?.length ? (
              <div>
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Other paths</p>
                <ul className="mt-2 space-y-2">
                  {flow.branches.map((b) => (
                    <li key={b.label} className="rounded-lg border border-dashed px-3 py-2">
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        <CornerDownRightIcon className="size-3.5 text-muted-foreground" aria-hidden />
                        {b.label}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{b.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {flow.notes?.length ? (
              <div>
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Good to know</p>
                <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground">
                  {flow.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}

/* ─── Glossary ─────────────────────────────────────────────────────────────── */

export function Glossary({ terms }: { terms: Term[] }) {
  const groups = [...new Set(terms.map((t) => t.group))];
  return (
    <div className="space-y-8">
      {groups.map((g) => (
        <section key={g} aria-labelledby={`t-${g}`}>
          <h3 id={`t-${g}`} className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {g}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {terms
              .filter((t) => t.group === g)
              .map((t) => (
                <Reveal key={t.term} className="rounded-xl border bg-card px-4 py-3 hover:border-primary/40">
                  <div data-testid="term">
                    <p className="text-sm font-medium">{t.term}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t.text}</p>
                  </div>
                </Reveal>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ─── Every screen ─────────────────────────────────────────────────────────── */

export type Screen = { page: HelpPage; href: string | null; area: HelpArea };

const WHERE: Record<string, string> = {
  Project: "Projects → open a project",
  Task: "Click any task's title or ID",
  Release: "A project's Releases → open a release",
  Sprint: "A project's Backlog → open a sprint",
};

export function ScreenList({ screens, openAll }: { screens: Screen[]; openAll?: boolean }) {
  const areas = [...new Set(screens.map((s) => s.area))];
  return (
    <div className="space-y-8">
      {areas.map((a) => (
        <section key={a} aria-labelledby={`s-${a}`}>
          <h3 id={`s-${a}`} className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {a}
          </h3>
          <div className="divide-y rounded-xl border bg-card">
            {screens
              .filter((s) => s.area === a)
              .map((s) => (
                <details key={s.page.title} open={openAll} className="group" data-testid="screen">
                  <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 outline-none select-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{s.page.title}</span>
                      <span className="block text-sm text-muted-foreground">{s.page.summary}</span>
                    </span>
                  </summary>
                  <div className="space-y-4 px-4 pb-4 pl-11">
                    <p className="text-xs text-muted-foreground">
                      Where:{" "}
                      {s.href ? (
                        <Link href={s.href} className="font-medium text-foreground underline-offset-2 hover:underline">
                          {s.href}
                        </Link>
                      ) : (
                        (WHERE[s.page.title] ?? "Inside a project")
                      )}
                    </p>
                    {s.page.topics.map((t) => (
                      <div key={t.title}>
                        <p className="text-sm font-medium">{t.title}</p>
                        <div className="mt-1 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
                          {t.body?.map((b) => <p key={b}>{b}</p>)}
                          {t.points && (
                            <ul className="space-y-1">
                              {t.points.map((p) => (
                                <li key={p} className="relative pl-3.5 before:absolute before:top-[0.6em] before:left-0 before:size-1 before:rounded-full before:bg-muted-foreground/50">
                                  {p}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    ))}
                    {s.page.tips?.length ? (
                      <ul className="space-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                        {s.page.tips.map((t) => (
                          <li key={t}>Tip: {t}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </details>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ─── Who can do what ──────────────────────────────────────────────────────── */

const ANIM = "animate-in fade-in fill-mode-both motion-reduce:animate-none";

export function RolePicker({ roles, current, onPick }: { roles: Role[]; current?: string; onPick: (id: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6" role="group" aria-label="Pick a role">
      {roles.map((r, i) => (
        <button
          key={r.id}
          type="button"
          aria-pressed={r.id === current}
          onClick={() => onPick(r.id)}
          style={{ animationDelay: `${i * 60}ms` }}
          className={cn(
            ANIM,
            "slide-in-from-bottom-2 group flex flex-col items-center gap-2.5 rounded-2xl border bg-card px-3 py-4 text-center outline-none transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0",
            r.id === current && "border-primary shadow-md ring-1 ring-primary",
          )}
        >
          <span className="transition-transform duration-300 group-hover:scale-110 motion-reduce:group-hover:scale-100">
            <RoleArt id={r.id} size="md" />
          </span>
          <span className="text-sm font-medium leading-tight">{r.name}</span>
        </button>
      ))}
    </div>
  );
}

export function RoleCard({ role, onGuide }: { role: Role; onGuide?: (guide: string) => void }) {
  return (
    <section
      aria-labelledby={`r-${role.id}`}
      className={cn(ANIM, "zoom-in-[0.98] slide-in-from-bottom-2 duration-300 rounded-2xl border bg-card")}
      data-testid="role-card"
    >
      <header className="flex items-start gap-4 border-b px-5 py-5">
        <RoleArt id={role.id} size="lg" animate />
        <div className="min-w-0">
          <h2 id={`r-${role.id}`} className="font-display text-2xl leading-tight">
            {role.name}
          </h2>
          <p className="mt-1 text-base text-muted-foreground">{role.who}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">How you become one:</span> {role.how}
          </p>
        </div>
      </header>
      <div className="grid gap-6 px-5 py-5 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <p className="text-sm font-semibold">You can</p>
          <ul className="mt-3 space-y-2.5">
            {role.can.map((c, i) => (
              <li key={c} style={{ animationDelay: `${120 + i * 45}ms` }} className={cn(ANIM, "slide-in-from-left-2 flex gap-3 text-[15px]")}>
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
                  <CheckIcon className="size-3.5" strokeWidth={2.5} aria-hidden />
                </span>
                {c}
              </li>
            ))}
          </ul>
        </div>
        {role.cannot?.length ? (
          <div>
            <p className="text-sm font-semibold">You can&apos;t</p>
            <ul className="mt-3 space-y-2.5">
              {role.cannot.map((c, i) => (
                <li
                  key={c}
                  style={{ animationDelay: `${220 + i * 45}ms` }}
                  className={cn(ANIM, "slide-in-from-left-2 flex gap-3 text-[15px] text-muted-foreground")}
                >
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-muted">
                    <XIcon className="size-3.5" strokeWidth={2.5} aria-hidden />
                  </span>
                  {c}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {role.guide && onGuide && (
        <footer className="border-t px-5 py-3">
          <Button variant="outline" size="sm" onClick={() => onGuide(role.guide!)} className="group">
            Show me how, step by step <ArrowRightIcon className="transition-transform group-hover:translate-x-0.5" />
          </Button>
        </footer>
      )}
    </section>
  );
}

export function RoleTable({ roles, rows, note }: { roles: Role[]; rows: { action: string; who: string[] }[]; note?: string }) {
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border bg-card">
        <table className="w-full min-w-[44rem] text-sm" data-testid="role-table">
          <caption className="sr-only">Who can do what</caption>
          <thead>
            <tr className="border-b text-left">
              <th scope="col" className="sticky left-0 z-10 bg-card px-4 py-3 font-medium">
                What
              </th>
              {roles.map((r) => (
                <th key={r.id} scope="col" className="px-2 py-3 text-center text-xs font-medium">
                  <span className="flex flex-col items-center gap-1.5">
                    <RoleArt id={r.id} size="sm" />
                    {r.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.action} className="border-b transition-colors last:border-0 hover:bg-muted/40">
                <th scope="row" className="sticky left-0 z-10 max-w-44 bg-card px-4 py-2.5 text-left font-normal sm:max-w-none">
                  {row.action}
                </th>
                {roles.map((r) => (
                  <td key={r.id} className="px-2 py-2.5 text-center">
                    {row.who.includes(r.id) ? (
                      <span className="mx-auto flex size-5 items-center justify-center rounded-full bg-primary/12 text-primary" aria-label="Yes">
                        <CheckIcon className="size-3.5" strokeWidth={2.5} />
                      </span>
                    ) : (
                      <span className="text-muted-foreground/40" aria-label="No">
                        –
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
