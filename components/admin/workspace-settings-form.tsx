"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { AtSignIcon, GlobeIcon, MailCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { updateAppSettings } from "@/app/actions/admin";
import { cn } from "@/lib/utils";
import { SettingsFooter } from "@/components/settings/settings-section";

type Mode = "open" | "domain" | "invite";

const MODES: { id: Mode; title: string; description: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "open", title: "Open", description: "Anyone with the link can create an account.", icon: GlobeIcon },
  { id: "domain", title: "Domain only", description: "Only addresses on your company domain.", icon: AtSignIcon },
  { id: "invite", title: "Invite only", description: "Admins add every account by hand.", icon: MailCheckIcon },
];

export function WorkspaceSettingsForm({
  initial,
}: {
  initial: { signupMode: Mode; allowedDomain: string; teamName: string };
}) {
  const [mode, setMode] = useState<Mode>(initial.signupMode);
  const [domain, setDomain] = useState(initial.allowedDomain);
  const [teamName, setTeamName] = useState(initial.teamName);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const dirty = mode !== initial.signupMode || domain !== initial.allowedDomain || teamName !== initial.teamName;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await updateAppSettings({ signupMode: mode, allowedDomain: domain, teamName });
      if (res.ok) toast.success("Workspace settings saved");
      else setError(res.error);
    });
  }

  return (
    <Card className="gap-0 py-0">
      <form onSubmit={save} aria-label="Workspace access" className="contents">
        <CardHeader className="pt-6">
          <CardTitle className="text-[15px] font-semibold">Access</CardTitle>
          <CardDescription>The first account is always an admin. These rules apply to everyone after that.</CardDescription>
        </CardHeader>
        <CardContent className="py-6">
          <FieldGroup className="gap-6">
            <Field className="gap-2">
              <FieldLabel htmlFor="team-name">Team name</FieldLabel>
              <Input
                id="team-name"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                maxLength={60}
                placeholder="Acme Engineering"
              />
              <FieldDescription className="text-xs">Shown to teammates around the app.</FieldDescription>
            </Field>

            <FieldSet>
              <FieldLegend variant="label">Who can sign up</FieldLegend>
              <div role="radiogroup" aria-label="Who can sign up" className="grid gap-2.5 sm:grid-cols-3">
                {MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={mode === m.id}
                    onClick={() => setMode(m.id)}
                    className={cn(
                      "flex flex-col items-start gap-1.5 rounded-lg border bg-card p-3.5 text-left transition-colors outline-none",
                      "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      mode === m.id && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
                    )}
                  >
                    <m.icon className={cn("mb-1 size-4 text-muted-foreground", mode === m.id && "text-primary")} aria-hidden />
                    <span className="text-sm font-medium">{m.title}</span>
                    <span className="text-xs leading-snug text-muted-foreground">{m.description}</span>
                  </button>
                ))}
              </div>
            </FieldSet>

            {mode === "domain" && (
              <Field className="gap-2">
                <FieldLabel htmlFor="allowed-domain">Allowed domain</FieldLabel>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                    @
                  </span>
                  <Input
                    id="allowed-domain"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="company.com"
                    className="pl-7"
                    autoComplete="off"
                    spellCheck={false}
                    required
                  />
                </div>
                <FieldDescription className="text-xs">Existing accounts on other domains keep their access.</FieldDescription>
              </Field>
            )}
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
        </CardContent>
        <SettingsFooter hint={dirty ? "You have unsaved changes." : "Changes apply to new sign-ups straight away."}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!dirty || pending}
            onClick={() => {
              setMode(initial.signupMode);
              setDomain(initial.allowedDomain);
              setTeamName(initial.teamName);
              setError(null);
            }}
          >
            Reset
          </Button>
          <Button type="submit" size="sm" disabled={!dirty || pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        </SettingsFooter>
      </form>
    </Card>
  );
}
