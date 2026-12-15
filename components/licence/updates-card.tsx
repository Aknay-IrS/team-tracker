"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { SettingsFooter } from "@/components/settings/settings-section";
import { checkForUpdatesNow, setUpdateCheck } from "@/app/actions/licence";
import type { UpdateInfo } from "@/lib/license";
import { formatDay } from "./format";

export function UpdatesCard({
  enabled: initialEnabled,
  last: initialLast,
  current,
  server,
}: {
  enabled: boolean;
  last: UpdateInfo | null;
  current: string;
  /** Host of the update server (shown so admins know where the request goes). */
  server: string | null;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [last, setLast] = useState(initialLast);
  const [pending, start] = useTransition();

  const toggle = (on: boolean) =>
    start(async () => {
      const res = await setUpdateCheck(on);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setEnabled(on);
      if (!on) setLast(null);
      toast.success(on ? "Daily update check turned on." : "Update check turned off.");
      router.refresh();
    });

  const checkNow = () =>
    start(async () => {
      const res = await checkForUpdatesNow();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setLast(res.info);
      router.refresh();
    });

  return (
    <Card className="gap-0 py-0" data-testid="updates-card">
      <CardHeader className="pt-6">
        <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
          <RefreshCwIcon className="size-4 text-primary" aria-hidden />
          Updates
        </CardTitle>
        <CardDescription>
          Off by default. When on, this server asks the update server once a day which version is the latest. It sends a plain request
          with nothing about you, your people or your data, and it never affects your licence.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5 pt-5 pb-6">
        <Field orientation="horizontal">
          <Switch id="update-check" checked={enabled} onCheckedChange={toggle} disabled={pending} />
          <FieldContent>
            <FieldLabel htmlFor="update-check">Check for updates</FieldLabel>
            <FieldDescription className="text-xs">
              Admins see a notice when a newer version is available.{server ? ` Update server: ${server}.` : ""}
            </FieldDescription>
          </FieldContent>
        </Field>
        <div className="text-sm" aria-live="polite" data-testid="update-result">
          {!last ? (
            <p className="text-muted-foreground">You&apos;re running version {current}.</p>
          ) : last.error ? (
            <p className="text-muted-foreground">
              Last check {formatDay(last.checkedAt)}: {last.error}
            </p>
          ) : last.newer ? (
            <p>
              <span className="font-medium">Version {last.latest} is available</span> (you have {current}
              {last.releasedAt ? `; released ${formatDay(last.releasedAt)}` : ""}).{" "}
              {last.notesUrl && (
                <a href={last.notesUrl} target="_blank" rel="noreferrer noopener" className="text-primary underline underline-offset-4 hover:no-underline">
                  Release notes
                </a>
              )}
            </p>
          ) : (
            <p className="text-muted-foreground">
              You&apos;re up to date (version {current}). Checked {formatDay(last.checkedAt)}.
            </p>
          )}
        </div>
      </CardContent>
      <SettingsFooter hint="Check now works even when the daily check is off.">
        <Button variant="outline" size="sm" onClick={checkNow} disabled={pending}>
          {pending ? "Checking…" : "Check now"}
        </Button>
      </SettingsFooter>
    </Card>
  );
}
