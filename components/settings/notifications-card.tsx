import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSection } from "@/components/settings/settings-section";
import { EmailPrefsForm } from "@/components/notifications/email-prefs-form";
import { getEmailPrefs } from "@/app/actions/notifications";

/** Settings → Notifications: email for mentions & assignments, daily digest. */
export function NotificationsCard() {
  return (
    <SettingsSection
      title="Notifications"
      description="Everything always lands in your Inbox. Choose what also reaches your email."
    >
      <Suspense fallback={<Skeleton className="h-[9.5rem] rounded-xl" />}>
        <Prefs />
      </Suspense>
    </SettingsSection>
  );
}

async function Prefs() {
  const prefs = await getEmailPrefs();
  return <EmailPrefsForm initial={prefs} />;
}
