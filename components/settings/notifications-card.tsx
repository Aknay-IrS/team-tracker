import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { SettingsSection } from "@/components/settings/settings-section";
import { NotificationPrefsForm } from "@/components/chat/notification-prefs-form";
import { getNotificationPrefs } from "@/app/actions/chat";

/** Settings → Notifications: email, daily reminders, push on this device, chat messages. */
export function NotificationsCard() {
  return (
    <SettingsSection
      title="Notifications"
      description="Everything always lands in your Inbox. Choose what also reaches your email, phone and chat, and when your daily reminder arrives."
    >
      <Suspense fallback={<Skeleton className="h-[26rem] rounded-xl" />}>
        <Prefs />
      </Suspense>
    </SettingsSection>
  );
}

async function Prefs() {
  const prefs = await getNotificationPrefs();
  return <NotificationPrefsForm initial={prefs} />;
}
