import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ProfileForm } from "@/components/settings/profile-form";
import { AppearanceCard } from "@/components/settings/appearance-card";
import { SecurityCard } from "@/components/settings/security-card";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, how the app looks, and how you sign in." />
      <div className="mx-auto max-w-3xl space-y-6">
        <Suspense fallback={<Skeleton className="h-72 rounded-xl" />}>
          <Profile />
        </Suspense>
        {/* Appearance is purely client-side, so it renders in the static shell. */}
        <AppearanceCard />
        <SecurityCard />
      </div>
    </>
  );
}

async function Profile() {
  const user = await requireUser();
  return <ProfileForm initial={{ name: user.name, email: user.email, timezone: user.timezone, role: user.role }} />;
}
