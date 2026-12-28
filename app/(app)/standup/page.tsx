import { Suspense } from "react";
import { requireMenu } from "@/lib/access";
import type { Metadata } from "next";
import { UsersRoundIcon } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockerRadar } from "@/components/reports/blocker-radar";
import { QuietPeople, StandupCard } from "@/components/reports/standup-card";
import { StandupControls } from "@/components/reports/standup-controls";
import { requireUser } from "@/lib/auth";
import { buildStandup, personHasContent, rangeLabel, standupText } from "@/lib/reports";
import { parseDay } from "@/lib/periods";

export const metadata: Metadata = { title: "Stand-up" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function Page(props: PageProps<"/standup">) {
  return (
    <>
      <PageHeader title="Stand-up" description="What everyone did yesterday, is doing today, and what is blocked. Built from activity, no typing needed." />
      <Suspense fallback={<StandupSkeleton />}>
        <Content searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const weekday = (k: string) => parseDay(k).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });

async function Content({ searchParams }: { searchParams: PageProps<"/standup">["searchParams"] }) {
  const user = await requireUser();
  await requireMenu(user, "standup");
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const project = one("project");
  const s = await buildStandup(user, { day: one("day") || undefined, projectId: UUID.test(project) ? project : null });
  const shown = s.people.filter((p) => p.isViewer || personHasContent(p));
  const [from, to] = s.window;

  return (
    <div className="space-y-6">
      <StandupControls day={s.day} today={s.today} projectId={s.projectId} projects={s.projects} text={standupText(s)} />
      <BlockerRadar items={s.radar} />
      <div>
        <p className="mb-3 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{s.day === s.today ? "Today" : weekday(s.day)}</span>, {rangeLabel(s.day, s.day)} ·
          Yesterday covers {from === to ? weekday(from) : `${weekday(from)} to ${weekday(to)}`} ({rangeLabel(from, to)}), in {user.timezone}
        </p>
        {shown.length ? (
          <div className="grid gap-4 xl:grid-cols-2">
            {shown.map((p) => (
              <StandupCard key={p.id} person={p} standup={s} />
            ))}
          </div>
        ) : (
          <EmptyState icon={UsersRoundIcon} title="Nothing to report" description="No activity or open work for this day." />
        )}
      </div>
      <QuietPeople people={s.people} />
    </div>
  );
}

function StandupSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-9 w-full max-w-xl" />
      <Skeleton className="h-28 rounded-lg" />
      <div className="grid gap-4 xl:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-56 rounded-lg" />
        ))}
      </div>
    </div>
  );
}
