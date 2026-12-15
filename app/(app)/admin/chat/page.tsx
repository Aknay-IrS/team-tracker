import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ChannelsCard } from "@/components/chat/channels-card";
import { SlackAppCard } from "@/components/chat/slack-app-card";
import { RemindersCard } from "@/components/chat/reminders-card";
import { TeamsBotCard } from "@/components/chat/teams-bot-card";
import { GchatAppCard } from "@/components/chat/gchat-app-card";
import { getChatAdminData } from "@/app/actions/chat";

export const metadata: Metadata = { title: "Chat & reminders" };

export default function Page() {
  return (
    <>
      <PageHeader
        title="Chat & reminders"
        description="Post updates to your team's Slack, Microsoft Teams or Google Chat channels, message people directly, and set up daily reminders."
      />
      <Suspense
        fallback={
          <div className="grid max-w-4xl gap-6">
            <Skeleton className="h-72 rounded-xl" />
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-56 rounded-xl" />
          </div>
        }
      >
        <Content />
      </Suspense>
    </>
  );
}

async function Content() {
  const data = await getChatAdminData(); // admin only (redirects others)
  return (
    <div className="grid max-w-4xl gap-6">
      <ChannelsCard channels={data.channels} projects={data.projects} />
      <section aria-labelledby="dm-heading" className="grid gap-6">
        <h2 id="dm-heading" className="pt-2 text-[15px] font-semibold tracking-tight">
          Personal messages
        </h2>
        <SlackAppCard view={data.slack} />
        <TeamsBotCard />
        <GchatAppCard />
      </section>
      <RemindersCard initial={data.reminders} />
    </div>
  );
}
