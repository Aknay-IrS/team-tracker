"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { CheckIcon, ChevronsUpDownIcon, LocateFixedIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { updateProfile } from "@/app/actions/account";
import { cn } from "@/lib/utils";
import { SettingsFooter } from "@/components/settings/settings-section";

function allTimezones(): string[] {
  try {
    const list = Intl.supportedValuesOf("timeZone");
    return list.includes("UTC") ? list : ["UTC", ...list];
  } catch {
    return ["UTC"];
  }
}

function offsetLabel(tz: string) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName");
    return part?.value ?? "";
  } catch {
    return "";
  }
}

export function ProfileForm({
  initial,
}: {
  initial: { name: string; email: string; timezone: string; role: "admin" | "member" };
}) {
  const [name, setName] = useState(initial.name);
  const [timezone, setTimezone] = useState(initial.timezone);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const zones = useMemo(() => allTimezones(), []);
  const dirty = name.trim() !== initial.name || timezone !== initial.timezone;

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await updateProfile({ name, timezone });
      if (res.ok) toast.success("Profile updated");
      else setError(res.error);
    });
  }

  const detect = () => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {}
  };

  return (
    <Card className="gap-0 py-0">
      <form onSubmit={save} aria-label="Profile" className="contents">
        <CardContent className="py-6">
          <FieldGroup className="gap-6">
            <Field className="gap-2">
              <FieldLabel htmlFor="profile-email">Email</FieldLabel>
              <div className="flex items-center gap-2">
                <Input id="profile-email" value={initial.email} readOnly disabled className="flex-1" />
                <Badge variant="secondary" className="h-6 shrink-0 capitalize">
                  {initial.role}
                </Badge>
              </div>
              <FieldDescription className="text-xs">Ask an administrator if your email address needs to change.</FieldDescription>
            </Field>
            <Field className="gap-2">
              <FieldLabel htmlFor="profile-name">Name</FieldLabel>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={80}
                autoComplete="name"
              />
            </Field>
            <Field className="gap-2">
              <FieldLabel htmlFor="profile-tz">Time zone</FieldLabel>
              <div className="flex gap-2">
                <Popover open={open} onOpenChange={setOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      id="profile-tz"
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={open}
                      className="flex-1 justify-between font-normal"
                    >
                      <span className="truncate">{timezone.replace(/_/g, " ")}</span>
                      <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                        {offsetLabel(timezone)}
                        <ChevronsUpDownIcon className="size-4 opacity-60" />
                      </span>
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Search time zones…" />
                      <CommandList>
                        <CommandEmpty>No time zone found.</CommandEmpty>
                        <CommandGroup>
                          {zones.map((z) => (
                            <CommandItem
                              key={z}
                              value={z}
                              onSelect={() => {
                                setTimezone(z);
                                setOpen(false);
                              }}
                            >
                              <CheckIcon className={cn("size-4", z === timezone ? "opacity-100" : "opacity-0")} />
                              <span className="truncate">{z.replace(/_/g, " ")}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
                <Button type="button" variant="outline" size="icon" onClick={detect} aria-label="Use this device's time zone" title="Use this device's time zone">
                  <LocateFixedIcon />
                </Button>
              </div>
              <FieldDescription className="text-xs">Decides when your day and week roll over for daily and weekly tasks.</FieldDescription>
            </Field>
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
        </CardContent>
        <SettingsFooter hint={dirty ? "You have unsaved changes." : "Your name is shown on tasks and projects."}>
          <Button type="submit" size="sm" disabled={!dirty || pending}>
            {pending ? "Saving…" : "Save profile"}
          </Button>
        </SettingsFooter>
      </form>
    </Card>
  );
}
