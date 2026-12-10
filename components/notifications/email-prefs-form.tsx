"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { setEmailPrefs, type EmailPrefs } from "@/app/actions/notifications";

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

/** The two email toggles; saves on change. */
export function EmailPrefsForm({ initial }: { initial: EmailPrefs }) {
  const [prefs, setPrefs] = useState(initial);
  const [pending, start] = useTransition();

  function update(patch: Partial<EmailPrefs>) {
    const prev = prefs;
    setPrefs({ ...prefs, ...patch });
    start(async () => {
      const res = await setEmailPrefs(patch);
      if (res.ok) toast.success("Notification settings saved");
      else {
        setPrefs(prev);
        toast.error(res.error);
      }
    });
  }

  return (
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
    </Card>
  );
}
