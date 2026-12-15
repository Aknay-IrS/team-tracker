import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileForm } from "@/components/settings/profile-form";
import { AppearanceCard } from "@/components/settings/appearance-card";
import { SecurityCard } from "@/components/settings/security-card";
import { NotificationsCard } from "@/components/settings/notifications-card";
import { SettingsSection } from "@/components/settings/settings-section";
import { ApiTokensCard } from "@/components/settings/api-tokens-card";
import { BuddySettingsCard } from "@/components/buddy/buddy-settings-card";
import { getBuddyAllowed } from "@/components/buddy/allowed";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, how the app looks, and how you sign in." />
      {/* Left-aligned with the page title; never centred, so the edges line up on wide screens. */}
      <div className="max-w-5xl">
        <SettingsSection title="Profile" description="How you appear to your team, and the time zone your days and weeks follow.">
          <Suspense fallback={<Skeleton className="h-[26rem] rounded-xl" />}>
            <Profile />
          </Suspense>
        </SettingsSection>
        {/* Appearance is purely client-side, so it renders in the static shell. */}
        <SettingsSection title="Appearance" description="Theme and accent colour. Saved on this device only.">
          <AppearanceCard />
        </SettingsSection>
        <SettingsSection
          title="Desk buddy"
          description="A tiny character that strolls along the bottom of the screen now and then, does a little gag, and leaves."
        >
          <Suspense fallback={<Skeleton className="h-[19rem] rounded-xl" />}>
            <DeskBuddy />
          </Suspense>
        </SettingsSection>
        <NotificationsCard />
        <SettingsSection title="Security" description="Your password and the devices you're signed in on.">
          <SecurityCard />
        </SettingsSection>
        <ApiTokensCard />
      </div>
    </>
  );
}

async function Profile() {
  const user = await requireUser();
  return <ProfileForm initial={{ name: user.name, email: user.email, timezone: user.timezone, role: user.role }} />;
}

async function DeskBuddy() {
  return <BuddySettingsCard allowed={await getBuddyAllowed()} />;
}
