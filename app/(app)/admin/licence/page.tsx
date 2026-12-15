import { Suspense } from "react";
import type { Metadata } from "next";
import { DownloadIcon, LifeBuoyIcon, LockKeyholeIcon, ServerIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LicenceCard } from "@/components/licence/licence-card";
import { UpdatesCard } from "@/components/licence/updates-card";
import { requireAdmin } from "@/lib/auth";
import { builtInKind, usingExternalDb } from "@/lib/db/external";
import { getUpdateSettings, licenceSummary, loadLicenceState, updateUrl } from "@/lib/license";
import { versionInfo } from "@/lib/version";

export const metadata: Metadata = { title: "Licence & support" };

export default function Page() {
  return (
    <>
      <PageHeader title="Licence & support" description="Your licence, this copy's version, updates and support details." />
      <Suspense
        fallback={
          <div className="grid max-w-4xl gap-6">
            <Skeleton className="h-72 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        }
      >
        <Content />
      </Suspense>
    </>
  );
}

const DB_LABEL = { pglite: "Built-in (embedded, for trying out)", neon: "Neon PostgreSQL", postgres: "PostgreSQL" } as const;

async function Content() {
  await requireAdmin();
  const [state, updates] = await Promise.all([loadLicenceState(), getUpdateSettings()]);
  const v = versionInfo();
  const target = updateUrl();
  const about: [string, string][] = [
    ["Version", v.version],
    ...(v.buildSha ? ([["Build", v.buildSha]] as [string, string][]) : []),
    ...(v.buildDate ? ([["Built", v.buildDate]] as [string, string][]) : []),
    ["Database", usingExternalDb() ? "Your own PostgreSQL (Integrations)" : DB_LABEL[builtInKind()]],
    ["Node.js", process.version],
  ];

  return (
    <div className="grid max-w-4xl gap-6">
      <LicenceCard
        state={{
          status: state.status,
          summary: state.licence ? licenceSummary(state.licence) : null,
          error: state.error,
          daysLeft: state.daysLeft,
          seatsUsed: state.seatsUsed,
          host: state.host,
        }}
      />

      <section aria-labelledby="how-licensing-works" className="flex gap-3 rounded-xl border bg-muted/30 px-5 py-4 text-sm">
        <LockKeyholeIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="space-y-1">
          <h2 id="how-licensing-works" className="font-medium">
            How licensing works
          </h2>
          <p className="text-muted-foreground">
            Your licence key is verified locally on your server. Nothing is sent anywhere, and the app never locks you out of your data,
            even if a licence expires. Without a domain lock, moving to another server or web address needs no new key.
          </p>
        </div>
      </section>

      <Card className="gap-0 py-0">
        <CardHeader className="pt-6">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <ServerIcon className="size-4 text-primary" aria-hidden />
            About this copy
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4 pb-6">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)]" data-testid="about-copy">
            {about.map(([k, val]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">{val}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <UpdatesCard
        enabled={updates.enabled}
        last={updates.last}
        current={v.version}
        server={target.ok ? new URL(target.url).host : null}
      />

      <Card className="gap-0 py-0">
        <CardHeader className="pt-6">
          <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <LifeBuoyIcon className="size-4 text-primary" aria-hidden />
            Support
          </CardTitle>
          <CardDescription>
            Need help? Download a diagnostics file and attach it to your support request. It has the version, database type, which
            integrations are switched on, licence status and rough sizes. It has no names, emails, task or project titles, addresses,
            passwords or keys. Open it to check before you send it.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4 pb-6">
          <a
            href="/api/admin/diagnostics"
            download
            className="inline-flex h-8 w-fit items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium shadow-xs transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <DownloadIcon className="size-4" aria-hidden />
            Download diagnostics
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
