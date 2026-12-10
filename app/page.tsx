import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarCheck2Icon,
  CalendarRangeIcon,
  FileDownIcon,
  FolderKanbanIcon,
  KeyRoundIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";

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

export default function LandingPage() {
  return (
    <div className="relative min-h-svh overflow-hidden">
      <div className="bg-aurora pointer-events-none absolute inset-0 -z-10" aria-hidden />
      <div className="bg-grid pointer-events-none absolute inset-x-0 top-0 -z-10 h-[720px]" aria-hidden />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <CalendarCheck2Icon className="size-4.5" />
          </span>
          <span className="font-display text-2xl">Team Tracker</span>
        </Link>
        <nav className="flex items-center gap-2">
          <Button variant="ghost" asChild>
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/signup">Get started</Link>
          </Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-6 pt-20 pb-24 text-center sm:pt-28">
          <p className="mx-auto inline-flex items-center gap-2 rounded-full border bg-background/70 px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-xs backdrop-blur">
            <ShieldCheckIcon className="size-3.5 text-primary" />
            Post-quantum-grade encryption, built in
          </p>
          <h1 className="font-display mt-8 text-5xl leading-[1.02] tracking-tight text-balance sm:text-7xl">
            Every task, routine and project, <em className="text-primary">beautifully</em> in one place.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
            A calm tracker for small teams: daily habits, weekly rituals and many projects at once. Export any slice of
            it in the format your stakeholders want.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button size="lg" className="h-11 px-6" asChild>
              <Link href="/signup">
                Create your account <ArrowRightIcon />
              </Link>
            </Button>
            <Button size="lg" variant="outline" className="h-11 bg-background/70 px-6 backdrop-blur" asChild>
              <Link href="/login">I already have one</Link>
            </Button>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-28">
          <div className="grid gap-px overflow-hidden rounded-2xl border bg-border shadow-sm sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="bg-card p-7 transition-colors hover:bg-accent/40">
                <span className="grid size-10 place-items-center rounded-lg bg-accent text-accent-foreground">
                  <f.icon className="size-5" />
                </span>
                <h3 className="mt-5 font-medium">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-6 py-8 text-xs text-muted-foreground sm:flex-row">
          <span>© Team Tracker</span>
          <span>AES-256-GCM at rest · Argon2id · TLS 1.3 with ML-KEM</span>
        </div>
      </footer>
    </div>
  );
}
