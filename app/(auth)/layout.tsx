import Link from "next/link";
import { CalendarCheck2Icon, CalendarRangeIcon, FileDownIcon, FolderKanbanIcon, ShieldCheckIcon } from "lucide-react";

const POINTS = [
  { icon: CalendarRangeIcon, title: "Daily & weekly rhythms", text: "Recurring check-ins with streaks, so routines never slip." },
  { icon: FolderKanbanIcon, title: "Many projects at once", text: "Every project, owner and deadline in one calm view." },
  { icon: FileDownIcon, title: "Export anywhere", text: "Excel, PDF, CSV, Markdown, JSON, calendar and HTML." },
  { icon: ShieldCheckIcon, title: "Post-quantum-grade security", text: "AES-256-GCM at rest, Argon2id passwords, ML-KEM TLS." },
];

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r bg-muted/30 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="bg-aurora pointer-events-none absolute inset-0" aria-hidden />
        <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
        <Link href="/" className="relative flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <CalendarCheck2Icon className="size-4.5" />
          </span>
          <span className="font-display text-2xl">Team Tracker</span>
        </Link>

        <div className="relative max-w-lg">
          <h2 className="font-display text-5xl leading-[1.05] tracking-tight xl:text-6xl">
            Quiet clarity for <em className="text-primary">busy</em> teams.
          </h2>
          <ul className="mt-10 space-y-6">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border bg-background/70 text-primary shadow-xs backdrop-blur">
                  <p.icon className="size-4" />
                </span>
                <div>
                  <p className="font-medium">{p.title}</p>
                  <p className="text-sm text-muted-foreground">{p.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-muted-foreground">Your data is encrypted before it reaches the database.</p>
      </aside>

      <main className="flex flex-col px-6 py-10 sm:px-10">
        <Link href="/" className="mb-10 flex items-center gap-2 lg:hidden">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <CalendarCheck2Icon className="size-4" />
          </span>
          <span className="font-display text-xl">Team Tracker</span>
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center">{children}</div>
      </main>
    </div>
  );
}
