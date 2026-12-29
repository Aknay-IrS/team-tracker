"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRightIcon, SearchIcon, XIcon } from "lucide-react";
import { UrlTabs } from "@/components/app/url-tabs";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ROLE_TABLE, ROLE_TABLE_NOTE, ROLES, TERMS, type Guide, type Workflow } from "@/lib/guide";
import { Reveal, RoleArt } from "./illustrations";
import { HeroScene } from "./hero-scene";
import { GuideStepper, GuideToc, ProgressRing } from "./stepper";
import { Glossary, RoleCard, RolePicker, RoleTable, ScreenList, WorkflowDiagram, useGuideProgress, type Screen } from "./guide-parts";

const TABS = ["start", "roles", "how", "install", "flows", "terms", "screens"] as const;
const TAB_CLASS =
  "flex-none rounded-none px-0.5 pb-2 data-active:text-foreground group-data-horizontal/tabs:after:bottom-[-1px] after:bg-primary";

/** Moves to a tab (and guide) by rewriting the URL; UrlTabs and the guide picker read it back. */
function go(tab: (typeof TABS)[number], guide?: string, step?: number, role?: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  if (role) url.searchParams.set("role", role);
  else url.searchParams.delete("role");
  if (guide) url.searchParams.set("guide", guide);
  else url.searchParams.delete("guide");
  if (step) url.searchParams.set("step", String(step + 1));
  else url.searchParams.delete("step");
  window.history.replaceState(null, "", url);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

const norm = (s: string) => s.toLowerCase();
const PANEL = "animate-in fade-in slide-in-from-bottom-2 duration-300 fill-mode-both motion-reduce:animate-none";

/** guides, flows and screens arrive already filtered by the server to what this person may see. */
export function UserGuide({ isAdmin, screens, guides, flows }: { isAdmin: boolean; screens: Screen[]; guides: Guide[]; flows: Workflow[] }) {
  const [q, setQ] = useState("");
  const useGuides = guides.filter((g) => g.kind === "use");
  const installGuides = guides.filter((g) => g.kind === "install");
  const installFlow = flows.find((w) => w.id === "install-flow");
  const tabs = TABS.filter((t) => t !== "install" || installGuides.length > 0);

  return (
    <div className="min-w-0 space-y-6">
      <div className="relative max-w-xl">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search the guide…"
          aria-label="Search the user guide"
          className="pl-9"
        />
        {q && (
          <Button variant="ghost" size="icon" className="absolute top-1/2 right-1 size-7 -translate-y-1/2" aria-label="Clear search" onClick={() => setQ("")}>
            <XIcon />
          </Button>
        )}
      </div>

      {q.trim() ? (
        <SearchResults q={q.trim()} guides={guides} flows={flows} screens={screens} onPick={() => setQ("")} />
      ) : (
        <UrlTabs values={[...tabs]} defaultValue="start" className="min-w-0 gap-6">
          <div className="border-b">
            <TabsList variant="line" className="h-9 max-w-full justify-start gap-5 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]">
              <TabsTrigger value="start" className={TAB_CLASS}>
                Start here
              </TabsTrigger>
              <TabsTrigger value="roles" className={TAB_CLASS}>
                Who can do what
              </TabsTrigger>
              <TabsTrigger value="how" className={TAB_CLASS}>
                How to
              </TabsTrigger>
              {installGuides.length > 0 && (
                <TabsTrigger value="install" className={TAB_CLASS}>
                  Install &amp; deploy
                </TabsTrigger>
              )}
              <TabsTrigger value="flows" className={TAB_CLASS}>
                Workflows
              </TabsTrigger>
              <TabsTrigger value="terms" className={TAB_CLASS}>
                What is…
              </TabsTrigger>
              <TabsTrigger value="screens" className={TAB_CLASS}>
                Every screen
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent className={PANEL} value="start">
            <StartHere isAdmin={isAdmin} guides={useGuides} installTitles={installGuides.map((g) => g.title)} />
          </TabsContent>
          <TabsContent className={PANEL} value="roles">
            <Roles />
          </TabsContent>
          <TabsContent className={PANEL} value="how">
            <GuidePicker guides={useGuides} tab="how" label="Guides" />
          </TabsContent>
          <TabsContent className={PANEL} value="install">
            <div className="mb-5 max-w-3xl space-y-2 text-sm text-muted-foreground">
              <p>
                For the IT team putting Team Tracker on your own servers (on-prem) or your own cloud accounts. The full reference, with every setting, is in the self-hosting and cloud deploy guides that come with the app.
              </p>
            </div>
            <GuidePicker guides={installGuides} tab="install" label="Install & deploy" />
            <div className="mt-8">
              {installFlow && <WorkflowDiagram flow={installFlow} />}
            </div>
          </TabsContent>
          <TabsContent className={PANEL} value="flows">
            <div className="grid gap-5 xl:grid-cols-2">
              {flows.filter((w) => w.id !== "install-flow").map((w) => (
                <WorkflowDiagram key={w.id} flow={w} />
              ))}
            </div>
          </TabsContent>
          <TabsContent className={PANEL} value="terms">
            <Glossary terms={TERMS} />
          </TabsContent>
          <TabsContent className={PANEL} value="screens">
            <p className="mb-5 max-w-3xl text-sm text-muted-foreground">
              What each page is for and what everything on it does. It&apos;s the same text as the Help button on that page.
            </p>
            <ScreenList screens={screens} />
          </TabsContent>
        </UrlTabs>
      )}
    </div>
  );
}

function Roles() {
  const params = useSearchParams();
  const role = ROLES.find((r) => r.id === params.get("role")) ?? ROLES[0];
  return (
    <div className="space-y-12">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <p className="text-[15px] text-muted-foreground">Pick who you are. You can be more than one, like a project owner who is also the Scrum Master.</p>
          <RolePicker roles={ROLES} current={role.id} onPick={(id) => go("roles", undefined, undefined, id)} />
        </div>
        <RoleCard key={role.id} role={role} onGuide={(g) => go(g.startsWith("install") ? "install" : "how", g)} />
      </div>
      <Reveal as="section" className="space-y-4">
        <h2 className="font-display text-xl">All roles side by side</h2>
        <RoleTable roles={ROLES} rows={ROLE_TABLE} note={ROLE_TABLE_NOTE} />
      </Reveal>
    </div>
  );
}

function GuidePicker({ guides, tab, label }: { guides: Guide[]; tab: "how" | "install"; label: string }) {
  const params = useSearchParams();
  const asked = params.get("guide");
  const current = guides.find((g) => g.id === asked) ?? guides[0];
  const n = Number(params.get("step"));
  const start = current.id === asked && Number.isInteger(n) && n >= 1 && n <= current.steps.length ? n - 1 : 0;
  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-14">
      <GuideToc guides={guides} current={current.id} label={label} onOpen={(id) => go(tab, id)} />
      {/* key: a different guide (or step link) starts fresh */}
      <GuideStepper key={`${current.id}:${start}`} guide={current} start={start} />
    </div>
  );
}

function PathRow({ n, guide, who }: { n: number; guide: Guide; who: string }) {
  const { done } = useGuideProgress(guide.id);
  return (
    <li>
      <button
        type="button"
        onClick={() => go("how", guide.id)}
        className="group grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left outline-none transition-colors duration-200 hover:bg-muted/40 focus-visible:bg-muted/40 sm:grid-cols-[3rem_minmax(0,1fr)_9rem_auto]"
      >
        <span className="font-mono text-sm text-muted-foreground tabular-nums">{String(n).padStart(2, "0")}</span>
        <span className="min-w-0">
          <span className="block font-medium">{guide.title}</span>
          <span className="block truncate text-sm text-muted-foreground">{guide.summary}</span>
        </span>
        <span className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
          <ProgressRing done={done.size} total={guide.steps.length} size={16} />
          {done.size ? `${done.size} of ${guide.steps.length} done` : `${guide.steps.length} steps · ${who}`}
        </span>
        <ArrowRightIcon className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-foreground motion-reduce:group-hover:translate-x-0" />
      </button>
    </li>
  );
}

function StartHere({ isAdmin, guides, installTitles }: { isAdmin: boolean; guides: Guide[]; installTitles: string[] }) {
  // Install guides reach only admins (filtered on the server); their titles make this card's text.
  const canInstall = installTitles.length > 0;
  const pick = (id: string) => guides.find((g) => g.id === id)!;
  const path: { guide: Guide; who: string }[] = [
    { guide: pick("getting-started"), who: "everyone" },
    { guide: pick("run-sprint"), who: "your team" },
    { guide: pick("plan-scrum"), who: "team leads" },
    { guide: pick("set-up-project"), who: "owners" },
    ...(isAdmin ? [{ guide: pick("admin"), who: "admins" }] : []),
  ];
  return (
    <div className="space-y-16">
      {/* hero */}
      <section aria-labelledby="hello" className="grid items-center gap-12 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="animate-in fade-in slide-in-from-bottom-2 duration-700 fill-mode-both motion-reduce:animate-none">
          <p className="text-sm font-medium text-primary">The ten-minute tour</p>
          <h2 id="hello" className="mt-3 font-display text-4xl leading-[1.05] tracking-tight text-balance sm:text-5xl">
            Plan it. Move it.
            <br />
            Finish it.
          </h2>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-muted-foreground">
            Every piece of work is a card. You move cards from To do to Done, your team picks which cards come next, and the app keeps score, so nobody has to
            ask how it&apos;s going.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button size="lg" className="group" onClick={() => go("how", "getting-started")}>
              Take the tour <ArrowRightIcon className="transition-transform duration-200 group-hover:translate-x-0.5" />
            </Button>
            <Button size="lg" variant="ghost" onClick={() => go("roles")}>
              Who can do what
            </Button>
          </div>
          <p className="mt-8 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span>
              <b className="font-semibold text-foreground tabular-nums">{guides.length}</b> guides
            </span>
            <span>
              <b className="font-semibold text-foreground tabular-nums">{ROLES.length}</b> roles
            </span>
            <span>
              <b className="font-semibold text-foreground tabular-nums">{TERMS.length}</b> words explained
            </span>
          </p>
        </div>
        <div className="pb-6 animate-in fade-in slide-in-from-bottom-4 duration-1000 fill-mode-both [animation-delay:150ms] motion-reduce:animate-none">
          <HeroScene />
        </div>
      </section>

      {/* the path */}
      <Reveal as="section" className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl">Start here, in this order</h2>
            <p className="mt-1 text-[15px] text-muted-foreground">Each one is a few short steps, with a button that takes you to the right screen.</p>
          </div>
          <button type="button" onClick={() => go("how")} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            All {guides.length} guides
          </button>
        </div>
        <ol className="divide-y overflow-hidden rounded-2xl border bg-card">
          {path.map((p, i) => (
            <PathRow key={p.guide.id} n={i + 1} guide={p.guide} who={p.who} />
          ))}
        </ol>
      </Reveal>

      {/* roles */}
      <Reveal as="section" className="space-y-5">
        <div>
          <h2 className="font-display text-2xl">Who are you?</h2>
          <p className="mt-1 text-[15px] text-muted-foreground">See what you can do, in plain words.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Pick a role">
          {ROLES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => go("roles", undefined, undefined, r.id)}
              className="group flex items-center gap-2.5 rounded-full border bg-card py-1.5 pr-4 pl-1.5 text-sm font-medium outline-none transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-foreground/20 hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0"
            >
              <RoleArt id={r.id} size="sm" />
              {r.name}
            </button>
          ))}
        </div>
      </Reveal>

      {/* more */}
      <Reveal as="section" className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3">
        {(
          [
            { tab: "flows", title: "Workflows", text: "How work moves, drawn step by step." },
            { tab: "terms", title: "What is…", text: `${TERMS.length} words the app uses, explained simply.` },
            canInstall
              ? ({ tab: "install", title: "Install & deploy", text: `${installTitles.join(", ")}.` } as const)
              : ({ tab: "screens", title: "Every screen", text: "What each page does and what everything on it means." } as const),
          ] satisfies { tab: (typeof TABS)[number]; title: string; text: string }[]
        ).map((m) => (
          <button
            key={m.tab}
            type="button"
            onClick={() => go(m.tab)}
            className="group bg-card p-5 text-left outline-none transition-colors duration-200 hover:bg-muted/40 focus-visible:bg-muted/40"
          >
            <span className="flex items-center justify-between font-medium">
              {m.title}
              <ArrowRightIcon className="size-4 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-foreground" />
            </span>
            <span className="mt-1 block text-sm text-muted-foreground">{m.text}</span>
          </button>
        ))}
      </Reveal>

      <p className="text-sm text-muted-foreground">
        On any screen, press <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">?</kbd> or click Help in the top bar for help with that
        screen.
      </p>
    </div>
  );
}

function SearchResults({ q, guides, flows, screens, onPick }: { q: string; guides: Guide[]; flows: Workflow[]; screens: Screen[]; onPick: () => void }) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  const hit = (...texts: (string | undefined)[]) => {
    const hay = norm(texts.filter(Boolean).join(" "));
    return words.every((w) => hay.includes(w));
  };

  const guideHits = guides.flatMap((g) =>
    g.steps
      .map((s, i) => ({ g, s, i }))
      .filter(({ g, s }) => hit(g.title, s.title, s.body, s.code, ...(s.points ?? []))),
  );
  const termHits = TERMS.filter((t) => hit(t.term, t.text));
  const flowHits = flows.filter((w) => hit(w.title, w.summary, ...w.nodes.flatMap((n) => [n.label, n.detail]), ...(w.notes ?? [])));
  const screenHits = screens.filter((s) =>
    hit(s.page.title, s.page.summary, ...s.page.topics.flatMap((t) => [t.title, ...(t.body ?? []), ...(t.points ?? [])])),
  );
  const count = guideHits.length + termHits.length + flowHits.length + screenHits.length;

  if (!count) {
    return (
      <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground" data-testid="guide-no-results">
        Nothing matches &ldquo;{q}&rdquo;. Try another word, like sprint, release, import or install.
      </p>
    );
  }

  return (
    <div className="space-y-8" data-testid="guide-results">
      <p className="text-sm text-muted-foreground">
        {count} {count === 1 ? "result" : "results"} for &ldquo;{q}&rdquo;
      </p>
      {termHits.length > 0 && (
        <section>
          <h2 className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">What is…</h2>
          <Glossary terms={termHits} />
        </section>
      )}
      {guideHits.length > 0 && (
        <section>
          <h2 className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">Steps in guides</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {guideHits.slice(0, 30).map(({ g, s, i }) => (
              <li key={`${g.id}-${i}`}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 px-4 py-3 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    onPick();
                    go(g.kind === "install" ? "install" : "how", g.id, i);
                  }}
                >
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {s.title}
                    <Badge variant="outline" className="font-normal">
                      {g.title} · step {i + 1}
                    </Badge>
                  </span>
                  {(s.body ?? s.points?.[0]) && <span className="line-clamp-2 text-sm text-muted-foreground">{s.body ?? s.points?.[0]}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {flowHits.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Workflows</h2>
          {flowHits.map((w) => (
            <WorkflowDiagram key={w.id} flow={w} />
          ))}
        </section>
      )}
      {screenHits.length > 0 && (
        <section>
          <h2 className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">Screens</h2>
          <ScreenList screens={screenHits} />
        </section>
      )}
    </div>
  );
}
