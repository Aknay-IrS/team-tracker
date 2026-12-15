"use client";

import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { setBuddyAllowed } from "@/app/actions/buddy";

/** Admin → Workspace: may people turn on the desk buddy in their own Settings? */
export function BuddyAllowedCard({ initial }: { initial: boolean }) {
  const id = useId();
  const [allowed, setAllowed] = useState(initial);
  const [pending, start] = useTransition();

  function update(v: boolean) {
    setAllowed(v);
    start(async () => {
      const r = await setBuddyAllowed(v);
      if (r.ok) toast.success(v ? "Desk buddy is allowed" : "Desk buddy is turned off for everyone");
      else {
        setAllowed(!v);
        toast.error(r.error);
      }
    });
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6">
        <CardTitle className="text-[15px] font-semibold">Desk buddy</CardTitle>
        <CardDescription>
          A tiny character that strolls along the bottom of the screen now and then. Each person can pick a character or turn it off in
          their own Settings.
        </CardDescription>
      </CardHeader>
      <CardContent className="py-6">
        <div className="flex items-center justify-between gap-6">
          <div className="min-w-0">
            <label htmlFor={id} className="text-sm font-medium">
              Allow desk buddy
            </label>
            <p id={`${id}-d`} className="mt-0.5 text-xs text-muted-foreground">
              When off, it never appears for anyone and the Settings option is locked.
            </p>
          </div>
          <Switch id={id} checked={allowed} disabled={pending} onCheckedChange={update} aria-describedby={`${id}-d`} />
        </div>
      </CardContent>
    </Card>
  );
}
