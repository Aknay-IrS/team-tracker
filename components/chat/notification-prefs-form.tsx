"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { PushToggle } from "@/components/push/push-toggle";
import { setNotificationPrefs, type NotificationPrefs } from "@/app/actions/chat";

type Editable = Omit<NotificationPrefs, "timezone" | "chatApps">;

function Row({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-6 px-6 py-5">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <p id={`${id}-d`} className="mt-0.5 text-xs text-muted-foreground">
          {description}
        </p>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-d`} />
    </div>
  );
}

const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`);

/** Settings → Notifications: email, reminders, push on this device, chat messages. Saves on change. */
export function NotificationPrefsForm({ initial }: { initial: NotificationPrefs }) {
  const [prefs, setPrefs] = useState<Editable>({
    emailMentions: initial.emailMentions,
    emailDigest: initial.emailDigest,
    emailReminders: initial.emailReminders,
    notifyPush: initial.notifyPush,
    notifyChat: initial.notifyChat,
    reminderHour: initial.reminderHour,
  });
  const [pending, start] = useTransition();
  const hourId = useId();

  function update(patch: Partial<Editable>) {
    const undo = Object.fromEntries(Object.keys(patch).map((k) => [k, prefs[k as keyof Editable]])) as Partial<Editable>;
    setPrefs((cur) => ({ ...cur, ...patch }));
    start(async () => {
      const res = await setNotificationPrefs(patch);
      if (res.ok) toast.success("Notification settings saved");
      else {
        setPrefs((cur) => ({ ...cur, ...undo }));
        toast.error(res.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <Card className="gap-0 divide-y py-0">
        <Row
          label="Email me about mentions and assignments"
          description="Sent right away when someone @mentions you or assigns you a task. Only the task title is included."
          checked={prefs.emailMentions}
          disabled={pending}
          onChange={(v) => update({ emailMentions: v })}
        />
        <Row
          label="Daily digest"
          description="One morning email with your unread updates from the last 24 hours, grouped by task."
          checked={prefs.emailDigest}
          disabled={pending}
          onChange={(v) => update({ emailDigest: v })}
        />
        <Row
          label="Reminders by email"
          description="One email a day listing your tasks due tomorrow, due today and overdue, and check-ins you haven't done."
          checked={prefs.emailReminders}
          disabled={pending}
          onChange={(v) => update({ emailReminders: v })}
        />
        <div className="flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="min-w-0">
            <label htmlFor={hourId} className="text-sm font-medium">
              Reminder time
            </label>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Your daily reminder arrives around this hour, in your time zone ({initial.timezone}). Change your time zone in Profile.
            </p>
          </div>
          <Select value={String(prefs.reminderHour)} onValueChange={(v) => update({ reminderHour: Number(v) })} disabled={pending}>
            <SelectTrigger id={hourId} className="w-full shrink-0 sm:w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 24 }, (_, h) => (
                <SelectItem key={h} value={String(h)}>
                  {hourLabel(h)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Card className="gap-0 divide-y py-0">
        <Row
          label="Phone and browser notifications"
          description="Mentions, assignments, comments on tasks you follow, and your daily reminder, on devices where you've turned them on below."
          checked={prefs.notifyPush}
          disabled={pending}
          onChange={(v) => update({ notifyPush: v })}
        />
        <div className="px-6 py-5">
          <PushToggle />
        </div>
        {initial.chatApps.length > 0 && (
          <Row
            label={`Messages in ${list(initial.chatApps)}`}
            description={`The same updates and your daily reminder as a personal message in ${list(initial.chatApps)}, matched by your email address.`}
            checked={prefs.notifyChat}
            disabled={pending}
            onChange={(v) => update({ notifyChat: v })}
          />
        )}
      </Card>
    </div>
  );
}
