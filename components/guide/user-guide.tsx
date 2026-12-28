"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BookOpenIcon,
  GitBranchIcon,
  LayoutGridIcon,
  RocketIcon,
  SearchIcon,
  ServerIcon,
  ShieldCheckIcon,
  UsersRoundIcon,
  XIcon,
} from "lucide-react";
import { UrlTabs } from "@/components/app/url-tabs";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { GUIDES, ROLE_TABLE, ROLE_TABLE_NOTE, ROLES, TERMS, WORKFLOWS, type Guide } from "@/lib/guide";
import { BoardScene, Reveal } from "./illustrations";
import { Glossary, GuideCard, GuideStepper, RoleCard, RolePicker, RoleTable, ScreenList, WorkflowDiagram, type Screen } from "./guide-parts";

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

export function UserGuide({ isAdmin, screens }: { isAdmin: boolean; screens: Screen[] }) {
  const [q, setQ] = useState("");
  const guides = useMemo(() => GUIDES.filter((g) => isAdmin || !g.adminOnly), [isAdmin]);
  const useGuides = guides.filter((g) => g.kind === "use");
  const installGuides = guides.filter((g) => g.kind === "install");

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
        <SearchResults q={q.trim()} guides={guides} screens={screens} onPick={() => setQ("")} />
      ) : (
        <UrlTabs values={[...TABS]} defaultValue="start" className="min-w-0 gap-6">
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
              <TabsTrigger value="install" className={TAB_CLASS}>
                Install &amp; deploy
              </TabsTrigger>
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
            <StartHere isAdmin={isAdmin} guides={useGuides} />
          </TabsContent>
          <TabsContent className={PANEL} value="roles">
            <Roles />
          </TabsContent>
          <TabsContent className={PANEL} value="how">
            <GuidePicker guides={useGuides} tab="how" />
          </TabsContent>
          <TabsContent className={PANEL} value="install">
            <div className="mb-5 max-w-3xl space-y-2 text-sm text-muted-foreground">
              <p>
                For the IT team putting Team Tracker on your own servers (on-prem) or your own cloud accounts. The full reference, with every setting, is in
                the repository: <code className="rounded bg-muted px-1 py-0.5 text-xs">docs/self-hosting.md</code> and{" "}
                <code className="rounded bg-muted px-1 py-0.5 text-xs">docs/deploy-own-cloud.md</code>.
              </p>
            </div>
            <GuidePicker guides={installGuides} tab="install" />
            <div className="mt-8">
              <WorkflowDiagram flow={WORKFLOWS.find((w) => w.id === "install-flow")!} />
            </div>
          </TabsContent>
          <TabsContent className={PANEL} value="flows">
            <div className="grid gap-5 xl:grid-cols-2">
              {WORKFLOWS.filter((w) => w.id !== "install-flow").map((w) => (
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
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-base text-muted-foreground">Tap who you are to see what you can do. You can be more than one, like a project owner who is also the Scrum Master.</p>
        <RolePicker roles={ROLES} current={role.id} onPick={(id) => go("roles", undefined, undefined, id)} />
      </div>
      <RoleCard key={role.id} role={role} onGuide={(g) => go(g.startsWith("install") ? "install" : "how", g)} />
      <section aria-labelledby="compare" className="space-y-3">
        <h2 id="compare" className="text-sm font-medium">
          All roles side by side
        </h2>
        <RoleTable roles={ROLES} rows={ROLE_TABLE} note={ROLE_TABLE_NOTE} />
      </section>
    </div>
  );
}

function GuidePicker({ guides, tab }: { guides: Guide[]; tab: "how" | "install" }) {
  const params = useSearchParams();
  const asked = params.get("guide");
  const current = guides.find((g) => g.id === asked) ?? guides[0];
  const n = Number(params.get("step"));
  const start = current.id === asked && Number.isInteger(n) && n >= 1 && n <= current.steps.length ? n - 1 : 0;
  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <nav aria-label="Guides" className="order-last space-y-2 lg:order-none">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase lg:hidden">All guides</p>
        {guides.map((g) => (
          <GuideCard key={g.id} guide={g} active={g.id === current.id} onOpen={() => go(tab, g.id)} />
        ))}
      </nav>
      {/* key: a different guide starts at its first step */}
      <GuideStepper key={`${current.id}:${start}`} guide={current} start={start} />
    </div>
  );
}

function StartHere({ isAdmin, guides }: { isAdmin: boolean; guides: Guide[] }) {
  const paths: { icon: typeof BookOpenIcon; title: string; text: string; tab: (typeof TABS)[number]; guide?: string }[] = [
    { icon: RocketIcon, title: "New here?", text: "Find your way around and work your first task.", tab: "how", guide: "getting-started" },
    { icon: UsersRoundIcon, title: "Leading a team?", text: "Plan releases and sprints, then run and finish them.", tab: "how", guide: "plan-scrum" },
    ...(isAdmin
      ? [{ icon: ShieldCheckIcon, title: "Running the workspace?", text: "People, groups, menus, import and integrations.", tab: "how" as const, guide: "admin" }]
      : []),
    { icon: ServerIcon, title: "Installing it?", text: "On your own servers, your own cloud, or a separate demo site.", tab: "install", guide: "install-onprem" },
  ];
  const more: { icon: typeof BookOpenIcon; title: string; text: string; tab: (typeof TABS)[number] }[] = [
    { icon: GitBranchIcon, title: "Workflows", text: "How work moves: backlog to release to sprint, a task's statuses, the Scrum cycle, importing.", tab: "flows" },
    { icon: BookOpenIcon, title: "What is…", text: `${TERMS.length} words the app uses, in plain language.`, tab: "terms" },
    { icon: LayoutGridIcon, title: "Every screen", text: "What each page does and what everything on it means.", tab: "screens" },
  ];
  return (
    <div className="space-y-8">
      <section aria-labelledby="hello" className="relative overflow-hidden rounded-3xl border bg-gradient-to-br from-primary/10 via-card to-card">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative grid items-center gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="animate-in fade-in slide-in-from-bottom-3 duration-500 fill-mode-both motion-reduce:animate-none">
            <p className="text-sm font-medium text-primary">Welcome 👋</p>
            <h2 id="hello" className="mt-1 font-display text-3xl leading-tight sm:text-4xl">
              Team Tracker in one picture
            </h2>
            <p className="mt-3 max-w-md text-base text-muted-foreground">
              Every piece of work is a card. Cards move from <b className="font-medium text-foreground">To do</b> to{" "}
              <b className="font-medium text-foreground">Doing</b> to <b className="font-medium text-foreground">Done</b>. Your team plans which
              cards to do next, and the app keeps score.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button onClick={() => go("how", "getting-started")} className="group">
                Show me around <RocketIcon className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </Button>
              <Button variant="outline" onClick={() => go("roles")}>
                What can I do?
              </Button>
            </div>
          </div>
          <div className="animate-in fade-in zoom-in-95 duration-700 fill-mode-both [animation-delay:150ms] motion-reduce:animate-none">
            <div className="rounded-2xl border bg-background/80 p-3 shadow-xl shadow-primary/5 backdrop-blur">
              <BoardScene />
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="who">
        <h2 id="who" className="text-base font-semibold">
          Who are you?
        </h2>
        <p className="mt-1 mb-4 text-sm text-muted-foreground">Tap one to see what you can do, in plain words.</p>
        <RolePicker roles={ROLES} onPick={(id) => go("roles", undefined, undefined, id)} />
      </section>

      <Reveal as="section">
        <h2 id="paths" className="mb-3 text-sm font-medium">
          Where do you want to start?
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {paths.map((p) => (
            <button
              key={p.title}
              type="button"
              onClick={() => go(p.tab, p.guide)}
              className="group flex flex-col gap-2 rounded-2xl border bg-card p-4 text-left outline-none transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:translate-y-0"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 motion-reduce:group-hover:transform-none">
                <p.icon className="size-4.5" aria-hidden />
              </span>
              <span className="text-sm font-medium">{p.title}</span>
              <span className="text-sm text-muted-foreground">{p.text}</span>
            </button>
          ))}
        </div>
      </Reveal>

      <Reveal as="section">
        <h2 id="all-guides" className="mb-3 text-sm font-medium">
          Step-by-step guides
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {guides.map((g) => (
            <GuideCard key={g.id} guide={g} onOpen={() => go("how", g.id)} />
          ))}
        </div>
      </Reveal>

      <Reveal as="section">
        <h2 id="more" className="mb-3 text-sm font-medium">
          Also in this guide
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {more.map((m) => (
            <button
              key={m.title}
              type="button"
              onClick={() => go(m.tab)}
              className="flex items-start gap-3 rounded-xl border bg-card p-4 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <m.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span>
                <span className="block text-sm font-medium">{m.title}</span>
                <span className="block text-sm text-muted-foreground">{m.text}</span>
              </span>
            </button>
          ))}
        </div>
      </Reveal>

      <p className="text-sm text-muted-foreground">
        Tip: on any screen, press <kbd className="rounded border bg-muted px-1.5 py-0.5 text-xs">?</kbd> or click Help in the top bar for help with that screen.
      </p>
    </div>
  );
}

function SearchResults({ q, guides, screens, onPick }: { q: string; guides: Guide[]; screens: Screen[]; onPick: () => void }) {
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
  const flowHits = WORKFLOWS.filter((w) => hit(w.title, w.summary, ...w.nodes.flatMap((n) => [n.label, n.detail]), ...(w.notes ?? [])));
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
