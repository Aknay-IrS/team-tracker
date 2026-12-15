import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarRangeIcon,
  CheckIcon,
  FileDownIcon,
  FolderKanbanIcon,
  KeyRoundIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo, LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getBrand } from "@/lib/brand";
import { needsSetup } from "@/app/setup/state";

const FEATURES = [
  {
    icon: CalendarRangeIcon,
    title: "Daily & weekly check-ins",
    text: "Recurring tasks reset each day or week, with a seven-period history so streaks are easy to see.",
  },
  {
    icon: FolderKanbanIcon,
    title: "Many projects at once",
    text: "Run parallel projects with owners, members, colours, target dates and live progress.",
  },
  {
    icon: FileDownIcon,
    title: "Export in seven formats",
    text: "Excel, PDF, CSV, JSON, Markdown, iCalendar and standalone HTML, filtered however you need.",
  },
  {
    icon: UsersIcon,
    title: "Admin control",
    text: "Invite people, set roles, restrict sign-up to your domain, and review a full audit log.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Encrypted at rest",
    text: "Task and project content is sealed with AES-256-GCM before it ever touches the database.",
  },
  {
    icon: KeyRoundIcon,
    title: "Verified sign-in",
    text: "Email codes, Argon2id password hashing, lockouts and hashed sessions by default.",
  },
];

/* Static, decorative preview of the app. Purely illustrative (aria-hidden). */
const PREVIEW_TASKS = [
  { title: "Review weekly metrics", tag: "Weekly", done: true },
  { title: "Stand-up notes", tag: "Daily", done: true },
  { title: "Draft Q3 roadmap", tag: "Roadmap", done: false },
  { title: "Customer interview follow-ups", tag: "Research", done: false },
];
const PREVIEW_PROJECTS = [
  { name: "Website relaunch", pct: 72, color: "bg-chart-1" },
  { name: "Onboarding revamp", pct: 45, color: "bg-chart-2" },
  { name: "Mobile beta", pct: 18, color: "bg-chart-3" },
];

function ProductPreview() {
  return (
    <div aria-hidden className="pointer-events-none overflow-hidden rounded-xl border bg-card shadow-sm select-none">
      <div className="flex items-center gap-1.5 border-b bg-muted/50 px-4 py-2.5">
        <span className="size-2.5 rounded-full bg-border" />
        <span className="size-2.5 rounded-full bg-border" />
        <span className="size-2.5 rounded-full bg-border" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="p-5 sm:p-6">
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-semibold tracking-tight">Today</p>
            <p className="text-xs text-muted-foreground tabular-nums">2 of 4 done</p>
          </div>
          <ul className="mt-4 divide-y rounded-lg border">
            {PREVIEW_TASKS.map((t) => (
              <li key={t.title} className="flex items-center gap-3 px-3.5 py-2.5">
                <span
                  className={cn(
                    "grid size-4 shrink-0 place-items-center rounded-full border",
                    t.done && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {t.done && <CheckIcon className="size-2.5" strokeWidth={3.5} />}
                </span>
                <span className={cn("flex-1 truncate text-sm", t.done && "text-muted-foreground line-through")}>
                  {t.title}
                </span>
                <span className="rounded border bg-muted/60 px-1.5 py-0.5 text-[11px] text-muted-foreground">{t.tag}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="border-t p-5 sm:p-6 md:border-t-0 md:border-l">
          <p className="text-sm font-semibold tracking-tight">Projects</p>
          <ul className="mt-4 space-y-4">
            {PREVIEW_PROJECTS.map((p) => (
              <li key={p.name}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2 rounded-sm", p.color)} />
                    {p.name}
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">{p.pct}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full rounded-full", p.color)} style={{ width: `${p.pct}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export default async function LandingPage() {
  // Brand-new install (no users yet): first-run setup.
  if (await needsSetup()) redirect("/setup");
  // Admin → Branding → Home page: "Sign-in page" skips the product page.
  if ((await getBrand()).homePage === "signin") redirect((await getCurrentUser()) ? "/dashboard" : "/login");
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="Team Tracker home" className="rounded-md">
            <Logo product />
          </Link>
          <nav className="flex items-center gap-2">
            <Button variant="ghost" className="hidden sm:inline-flex" asChild>
              <Link href="/why">Why Team Tracker</Link>
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/signup">Get started</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="relative border-b">
          <div className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-b from-muted/70 to-background" aria-hidden />
          <div className="bg-grid pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] opacity-70" aria-hidden />

          <div className="mx-auto max-w-6xl px-6 pt-20 pb-16 sm:pt-24">
            <div className="mx-auto max-w-3xl text-center">
              <p className="inline-flex items-center gap-2 rounded-full border bg-background px-3 py-1 text-xs font-medium text-muted-foreground shadow-xs">
                <ShieldCheckIcon className="size-3.5 text-primary" />
                Post-quantum-grade encryption, built in
              </p>
              <h1 className="mt-6 text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl">
                Every task, routine and project, in one place.
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-base text-pretty text-muted-foreground sm:text-lg">
                A calm tracker for small teams: daily habits, weekly rituals and many projects at once. Export any slice
                of it in the format your stakeholders want.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button size="lg" className="w-full px-5 sm:w-auto" asChild>
                  <Link href="/signup">
                    Create your account <ArrowRightIcon data-icon="inline-end" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" className="w-full px-5 sm:w-auto" asChild>
                  <Link href="/login">I already have one</Link>
                </Button>
              </div>
            </div>

            <div className="mx-auto mt-16 max-w-4xl">
              <ProductPreview />
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-semibold tracking-tight">Everything a small team needs, nothing it doesn&apos;t</h2>
            <p className="mt-2 text-muted-foreground">Plan the work, keep the routines, and share progress with anyone.</p>
          </div>
          <div className="mt-10 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-card p-6">
                <span className="grid size-9 place-items-center rounded-lg border bg-background text-primary shadow-xs">
                  <f.icon className="size-4" />
                </span>
                <h3 className="mt-4 text-sm font-semibold tracking-tight">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-8 text-xs text-muted-foreground sm:flex-row">
          <span className="flex items-center gap-2">
            <LogoMark product className="size-5" />© Team Tracker
          </span>
          <span>AES-256-GCM at rest · Argon2id · TLS 1.3 with ML-KEM</span>
        </div>
      </footer>
    </div>
  );
}
