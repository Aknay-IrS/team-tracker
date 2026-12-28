"use client";

import { useSyncExternalStore } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  CornerDownRightIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Role, Term, Workflow } from "@/lib/guide";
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

/** Where each screen is, in words a person can follow. No addresses or routes. */
const WHERE: Record<string, string> = {
  Today: "Sidebar → Today",
  Tasks: "Sidebar → Tasks",
  Task: "Click any task's title or ID",
  Inbox: "Sidebar → Inbox, or the bell in the top bar",
  Projects: "Sidebar → Projects",
  Project: "Sidebar → Projects → open a project",
  Release: "A project's Releases → open a release",
  Sprint: "A project's Backlog → open a sprint",
  "Stand-up": "Sidebar → Stand-up",
  Reports: "Sidebar → Reports",
  Timeline: "Reports → Timeline of all projects",
  Export: "Sidebar → Export",
  "Why Team Tracker": "Sidebar → Why Team Tracker",
  Settings: "Sidebar → Settings",
  "User guide": "Sidebar → User guide",
  Users: "Sidebar → Administration → Users",
  Groups: "Sidebar → Administration → Groups",
  Menus: "Sidebar → Administration → Menus",
  Workspace: "Sidebar → Administration → Workspace",
  Branding: "Sidebar → Administration → Branding",
  Integrations: "Sidebar → Administration → Integrations",
  "Chat & reminders": "Sidebar → Administration → Chat & reminders",
  "API & webhooks": "Sidebar → Administration → API & webhooks",
  Import: "Sidebar → Administration → Import",
  "Audit log": "Sidebar → Administration → Audit log",
  "Licence & support": "Sidebar → Administration → Licence & support",
  "Signing in": "The sign-in page, when you're signed out",
  "Creating an account": "Create account, on the sign-in page",
  "Confirming your email": "Right after you create an account",
  "Resetting your password": "Forgot password? on the sign-in page",
  "First-run setup": "Shown once, on a brand-new install",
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
                    {WHERE[s.page.title] && (
                      <p className="text-xs text-muted-foreground">
                        Where: <span className="font-medium text-foreground">{WHERE[s.page.title]}</span>
                      </p>
                    )}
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
    <div className="space-y-1" role="group" aria-label="Pick a role">
      {roles.map((r) => {
        const on = r.id === current;
        return (
          <button
            key={r.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(r.id)}
            className={cn(
              "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring",
              on ? "bg-card shadow-sm ring-1 ring-border" : "hover:bg-muted/60",
            )}
          >
            <RoleArt id={r.id} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{r.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{r.who}</span>
            </span>
            <ArrowRightIcon
              className={cn("size-4 shrink-0 text-muted-foreground transition-[opacity,transform] duration-200", on ? "opacity-100" : "-translate-x-1 opacity-0 group-hover:translate-x-0 group-hover:opacity-60")}
              aria-hidden
            />
          </button>
        );
      })}
    </div>
  );
}

export function RoleCard({ role, onGuide }: { role: Role; onGuide?: (guide: string) => void }) {
  return (
    <section
      aria-labelledby={`r-${role.id}`}
      className={cn(ANIM, "slide-in-from-bottom-1 duration-400 rounded-2xl border bg-card")}
      data-testid="role-card"
    >
      <header className="flex items-start gap-4 border-b px-5 py-5">
        <RoleArt id={role.id} size="lg" />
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
