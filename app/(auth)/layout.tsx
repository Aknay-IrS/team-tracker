import Link from "next/link";
import { CalendarRangeIcon, FileDownIcon, FolderKanbanIcon, InfoIcon, ShieldCheckIcon } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { HelpPanel } from "@/components/help/help-panel";
import { brandMark, getBrand } from "@/lib/brand";

const POINTS = [
  { icon: CalendarRangeIcon, title: "Daily & weekly rhythms", text: "Recurring check-ins with streaks, so routines never slip." },
  { icon: FolderKanbanIcon, title: "Many projects at once", text: "Every project, owner and deadline in one calm view." },
  { icon: FileDownIcon, title: "Export anywhere", text: "Excel, PDF, CSV, Markdown, JSON, calendar and HTML." },
  { icon: ShieldCheckIcon, title: "Post-quantum-grade security", text: "AES-256-GCM at rest, Argon2id passwords, ML-KEM TLS." },
];

export default async function AuthLayout({ children }: LayoutProps<"/">) {
  // Workspace branding (Admin → Branding): logo/name via <Logo/>, plus the sign-in message and footer.
  const brand = await getBrand();
  const branded = brandMark(brand).custom;
  return (
    <div className="grid min-h-svh lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden border-r bg-muted/50 lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-14">
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <Link href="/" aria-label={`${brand.name} home`} className="relative w-fit rounded-md">
          <Logo />
        </Link>

        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight text-balance xl:text-4xl">
            Quiet clarity for busy teams.
          </h2>
          <p className="mt-3 text-muted-foreground">Routines, projects and deadlines, kept in one calm place.</p>
          <ul className="mt-10 space-y-5">
            {POINTS.map((p) => (
              <li key={p.title} className="flex gap-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-background text-primary shadow-xs">
                  <p.icon className="size-4" />
                </span>
                <div className="pt-0.5">
                  <p className="text-sm font-medium">{p.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{p.text}</p>
                </div>
              </li>
            ))}
          </ul>
          <Link href="/why" className="mt-8 inline-block rounded-sm text-sm font-medium text-primary hover:underline">
            Why teams switch to Team Tracker →
          </Link>
        </div>

        <p className="relative flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheckIcon className="size-3.5" />
          Your data is encrypted before it reaches the database.
        </p>
      </aside>

      <main className="flex flex-col px-6 py-8 sm:px-10">
        <div className="mb-12 flex items-center justify-between lg:mb-0">
          <Link href="/" aria-label={`${brand.name} home`} className="w-fit rounded-md lg:invisible">
            <Logo />
          </Link>
          <HelpPanel />
        </div>
        <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col sm:justify-center sm:pb-12">
          {brand.signInMessage && (
            <p
              data-testid="sign-in-message"
              className="mb-6 flex gap-2 rounded-lg border bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground"
            >
              <InfoIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 break-words">{brand.signInMessage}</span>
            </p>
          )}
          {children}
        </div>
        {branded && !brand.hidePoweredBy && (
          <p className="mt-8 text-center text-xs text-muted-foreground">
            Powered by{" "}
            <Link href="/why" className="rounded-sm font-medium hover:text-foreground hover:underline">
              Team Tracker
            </Link>
          </p>
        )}
      </main>
    </div>
  );
}
