import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarSyncIcon,
  CheckIcon,
  DatabaseIcon,
  FeatherIcon,
  GaugeIcon,
  MessagesSquareIcon,
  ImportIcon,
  LockKeyholeIcon,
  MinusIcon,
  RocketIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo, LogoMark } from "@/components/brand/logo";
import { getCurrentUser } from "@/lib/auth";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Why Team Tracker",
  description: "How Team Tracker differs from typical enterprise trackers and self-hosted suites.",
};

// Keep every claim here true. Other tools are described generically ("typical
// enterprise trackers", "typical self-hosted suites"), never by name.

const DIFFERENCES = [
  {
    icon: RocketIcon,
    title: "Working in minutes, not weeks",
    text: "No workflow schemes, issue types or permission matrices to design first. Sign up, create a project, start. Every page has its own help.",
  },
  {
    icon: CalendarSyncIcon,
    title: "Routines are first-class",
    text: "Daily and weekly tasks reset on their own, with check-ins and streaks. Most trackers are built for one-off tickets and need rules or plugins for this.",
  },
  {
    icon: LockKeyholeIcon,
    title: "Your content is encrypted, field by field",
    text: "Task titles, notes, comments and files are encrypted with the app's own key before they reach the database. A copy of the database alone is unreadable.",
  },
  {
    icon: DatabaseIcon,
    title: "Your database, your email",
    text: "An admin can move all data to the company's own PostgreSQL and send email through its Outlook or SMTP server, from one settings page. No separate install to run.",
  },
  {
    icon: ImportIcon,
    title: "Move in without risk",
    text: "Bring projects from other trackers or any spreadsheet. Preview first, re-run safely without duplicates, and undo an entire import in one click.",
  },
  {
    icon: GaugeIcon,
    title: "Estimates you can check",
    text: "Give stories points and tasks an hour estimate, log time in one click from the board, and see estimate against actual for every epic, person and type, with burndown, burnup and velocity. No time-tracking add-on needed.",
  },
  {
    icon: MessagesSquareIcon,
    title: "Reminders where your team talks",
    text: "Due-date reminders, daily digests and task updates in Slack, Microsoft Teams or Google Chat, plus email and phone notifications. Built in, not a plugin to buy.",
  },
  {
    icon: FeatherIcon,
    title: "Light and fast",
    text: "Small pages, no add-on maze, nothing to install or maintain. The features teams use every day, and not the hundreds they never touch.",
  },
];

type Mark = "yes" | "part" | "no";
type Row = { label: string; us: [Mark, string?]; ent: [Mark, string?]; self: [Mark, string?] };

const ROWS: Row[] = [
  { label: "Ready to use the same day", us: ["yes"], ent: ["part", "Admin setup expected"], self: ["no", "Install and configure first"] },
  { label: "Daily and weekly recurring tasks with check-ins", us: ["yes", "Built in"], ent: ["part", "Through automation rules"], self: ["no", "Usually not built in"] },
  { label: "Stand-up page and weekly PDF reports", us: ["yes", "Built in"], ent: ["part", "Dashboards or add-ons"], self: ["part", "Varies by setup"] },
  { label: "Help on every page", us: ["yes"], ent: ["part", "Separate help site"], self: ["part", "Separate help site"] },
  { label: "Content encrypted with the app's own key", us: ["yes", "Titles, notes, comments, files"], ent: ["part", "Disk-level encryption"], self: ["part", "Depends on your servers"] },
  { label: "Keep data in your own database", us: ["yes", "From an admin page"], ent: ["part", "Self-managed edition"], self: ["yes", "Self-hosted install"] },
  { label: "Send email through your Outlook or SMTP", us: ["yes"], ent: ["part", "Self-managed edition"], self: ["yes"] },
  { label: "Import with preview and one-click undo", us: ["yes", "Other trackers, CSV or Excel"], ent: ["part", "Importers, no undo"], self: ["part", "Importers, no undo"] },
  { label: "Single sign-on: Google, Microsoft, OpenID Connect or SAML", us: ["yes", "For existing, verified accounts"], ent: ["yes"], self: ["yes"] },
  { label: "Notifications and reminders in Slack, Teams or Google Chat", us: ["yes", "Built in"], ent: ["part", "Apps or add-ons"], self: ["part", "Plugins vary"] },
  { label: "Boards, sprints, goals, comments, files, time", us: ["yes"], ent: ["yes"], self: ["yes"] },
  { label: "Epics, stories, story points, burndown and velocity", us: ["yes"], ent: ["yes"], self: ["yes"] },
  { label: "Estimate vs time spent, by epic, person and type", us: ["yes", "Built in"], ent: ["part", "Often a paid add-on"], self: ["part", "Varies by setup"] },
  { label: "Log time in one click from the board or list", us: ["yes"], ent: ["part", "Open the issue first"], self: ["part", "Open the item first"] },
  { label: "Your own name, logo and colours", us: ["yes", "Admin page, used in emails and reports too"], ent: ["part", "Logo and colours only"], self: ["part", "Varies by setup"] },
];

const ICON = { yes: CheckIcon, part: MinusIcon, no: XIcon } as const;
const WORD = { yes: "Yes", part: "Partly", no: "No" } as const;
const TONE = {
  yes: "text-emerald-700 dark:text-emerald-400",
  part: "text-amber-700 dark:text-amber-400",
  no: "text-rose-700 dark:text-rose-400",
} as const;

function Cell({ v, us }: { v: [Mark, string?]; us?: boolean }) {
  const Icon = ICON[v[0]];
  return (
    <td className={cn("px-4 py-3 align-top", us && "bg-primary/5")}>
      <span className={cn("inline-flex items-center gap-1.5 text-sm font-medium", TONE[v[0]])}>
        <Icon className="size-4" strokeWidth={2.5} aria-hidden />
        {WORD[v[0]]}
      </span>
      {v[1] && <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{v[1]}</span>}
    </td>
  );
}

export default async function WhyPage() {
  const user = await getCurrentUser();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="Team Tracker home" className="rounded-md">
            <Logo product />
          </Link>
          <nav className="flex items-center gap-2">
            {user ? (
              <Button asChild>
                <Link href="/dashboard">Open Team Tracker</Link>
              </Button>
            ) : (
              <>
                <Button variant="ghost" asChild>
                  <Link href="/login">Sign in</Link>
                </Button>
                <Button asChild>
                  <Link href="/signup">Get started</Link>
                </Button>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="border-b bg-linear-to-b from-muted/70 to-background">
          <div className="mx-auto max-w-6xl px-6 pt-16 pb-14 sm:pt-20">
            <h1 className="max-w-3xl text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl">
              Everything your team uses every day, without the weight.
            </h1>
            <p className="mt-5 max-w-2xl text-base text-pretty text-muted-foreground sm:text-lg">
              Big enterprise trackers do a great many things, and ask for training, admins and per-seat fees in return.
              Self-hosted suites keep data in-house, and ask you to install and run them. Team Tracker keeps the parts
              teams rely on, and makes them simple, private and quick.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 py-16">
          <h2 className="text-2xl font-semibold tracking-tight">Eight things that set it apart</h2>
          <div className="mt-8 grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {DIFFERENCES.map((d) => (
              <div key={d.title} className="bg-card p-6">
                <span className="grid size-9 place-items-center rounded-lg border bg-background text-primary shadow-xs">
                  <d.icon className="size-4" />
                </span>
                <h3 className="mt-4 text-base font-semibold tracking-tight">{d.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{d.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-6 pb-16">
          <h2 className="text-2xl font-semibold tracking-tight">Side by side</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Compared with what you typically get from large enterprise trackers and from self-hosted project suites.
          </p>
          <div className="mt-6 overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead className="bg-muted/50 text-sm">
                <tr>
                  <th scope="col" className="w-[34%] px-4 py-3 font-medium text-muted-foreground">
                    What you get
                  </th>
                  <th scope="col" className="bg-primary/5 px-4 py-3 font-semibold text-primary">
                    Team Tracker
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
                    Typical enterprise trackers
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium text-muted-foreground">
                    Typical self-hosted suites
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ROWS.map((r) => (
                  <tr key={r.label}>
                    <th scope="row" className="px-4 py-3 align-top text-sm font-medium">
                      {r.label}
                    </th>
                    <Cell v={r.us} us />
                    <Cell v={r.ent} />
                    <Cell v={r.self} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
            In fairness: larger tools still lead on add-on marketplaces, native phone apps and very large organisations.
          </p>
        </section>

        <section className="border-t bg-muted/40">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-12 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Coming from another tracker?</h2>
              <p className="mt-1 text-muted-foreground">
                An admin can bring your projects across from Admin → Import, and undo it if anything looks off.
              </p>
            </div>
            <Button size="lg" asChild>
              <Link href={user ? "/dashboard" : "/signup"}>
                {user ? "Back to work" : "Create your account"} <ArrowRightIcon data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-6 py-8 text-xs text-muted-foreground">
          <LogoMark product className="size-5" />© Team Tracker
        </div>
      </footer>
    </div>
  );
}
