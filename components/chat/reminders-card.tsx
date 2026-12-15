"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { BellRingIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { setReminderSettings } from "@/app/actions/chat";
import type { ReminderSettings } from "@/lib/chat/constants";

export function RemindersCard({ initial }: { initial: ReminderSettings }) {
  const id = useId();
  const [standup, setStandup] = useState(initial.standupPrompt);
  const [pending, start] = useTransition();

  function update(v: boolean) {
    setStandup(v);
    start(async () => {
      const r = await setReminderSettings({ standupPrompt: v });
      if (r.ok) toast.success(v ? "Stand-up prompt is on" : "Stand-up prompt is off");
      else {
        setStandup(!v);
        toast.error(r.error);
      }
    });
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6">
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <BellRingIcon className="size-4 text-primary" aria-hidden />
          Personal reminders
        </CardTitle>
        <CardDescription>
          Once a day, at the hour each person picks in Settings → Notifications (in their own time zone), everyone gets one message listing
          their tasks due tomorrow, due today and overdue, plus daily check-ins not done yet (weekly ones on Fridays). It goes by email, phone
          notification and chat, as each person chooses.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 py-6">
        <div className="flex items-center justify-between gap-6">
          <div className="min-w-0">
            <label htmlFor={id} className="text-sm font-medium">
              Stand-up prompt
            </label>
            <p id={`${id}-d`} className="mt-0.5 text-xs text-muted-foreground">
              On weekdays, also remind everyone to post their stand-up, with a link to the Stand-up page.
            </p>
          </div>
          <Switch id={id} checked={standup} disabled={pending} onCheckedChange={update} aria-describedby={`${id}-d`} />
        </div>
        <p className="text-xs text-muted-foreground">
          Reminders are checked every hour by the built-in scheduler. If your hosting only runs scheduled jobs once a day (for example
          Vercel&apos;s free plan, at 03:00 UTC), each person still gets one reminder a day, at that time.
        </p>
      </CardContent>
    </Card>
  );
}
