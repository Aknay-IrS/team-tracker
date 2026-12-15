"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckIcon, CopyIcon, FileKeyIcon, RotateCwIcon, SearchIcon, TriangleAlertIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SettingsFooter } from "@/components/settings/settings-section";
import { usePasswordConfirm } from "@/components/integrations/password-confirm";
import { issueLicence, previewIssue, type IssuePreview } from "@/app/actions/licence-issuer";
import type { RegisterEntry } from "@/lib/license-issuer";
import type { LicenceSummary } from "@/lib/license";
import { formatDay, planLabel, seatsLabel } from "./format";

type Kind = "standard" | "free" | "lifetime";

type Form = { kind: Kind; licensee: string; seats: string; expiresAt: string; domains: string; notes: string };

const KIND_LABEL: Record<Kind, string> = { standard: "Standard (paid)", free: "Free", lifetime: "Lifetime free licence" };

const plusYear = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return `${y + 1}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const empty = (today: string): Form => ({ kind: "standard", licensee: "", seats: "", expiresAt: plusYear(today), domains: "", notes: "" });

function toInput(f: Form) {
  const lifetime = f.kind === "lifetime";
  return {
    licensee: f.licensee,
    plan: f.kind === "standard" ? "standard" : "free",
    seats: lifetime ? 0 : f.seats.trim() === "" ? null : Number(f.seats),
    expiresAt: lifetime ? null : f.expiresAt || null,
    domains: f.domains.split(/[\s,;]+/).filter(Boolean),
    notes: f.notes,
    lifetime,
  };
}

const kindOf = (e: { plan: string; perpetual?: boolean }): Kind => (e.perpetual ? "lifetime" : e.plan === "free" ? "free" : "standard");

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          toast.error("Couldn't copy. Select the key and copy it by hand.");
        }
      }}
    >
      {done ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
      {done ? "Copied" : label}
    </Button>
  );
}

function Summary({ s, notes }: { s: LicenceSummary; notes?: string | null }) {
  const rows: [string, string][] = [
    ["Licensee", s.licensee],
    ["Type", s.perpetual ? "Lifetime free licence" : s.free ? "Free" : planLabel(s.plan)],
    ["Seats", seatsLabel(s.seats)],
    ["Expires", s.expiresAt ? formatDay(s.expiresAt) : "Never"],
    ["Web address", s.domains.length ? s.domains.join(", ") : "Any (no domain lock)"],
    ["Licence ID", s.id],
    ...(notes ? ([["Notes", notes]] as [string, string][]) : []),
  ];
  return (
    <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function IssuerPanel({
  register,
  registerError,
  keyMatches,
  today,
}: {
  register: RegisterEntry[];
  registerError: string | null;
  keyMatches: boolean;
  today: string;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Form>(() => empty(today));
  const [preview, setPreview] = useState<IssuePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ token: string; summary: LicenceSummary } | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "free" | "paid">("all");
  const [pending, start] = useTransition();
  const { confirm, dialog } = usePasswordConfirm();
  const formRef = useRef<HTMLDivElement>(null);

  const set = (patch: Partial<Form>) => {
    setForm((f) => ({ ...f, ...patch }));
    setPreview(null);
    setError(null);
  };

  const doPreview = () =>
    start(async () => {
      setError(null);
      const res = await previewIssue(toInput(form));
      if (res.ok) setPreview(res);
      else setError(res.error);
    });

  const doIssue = () =>
    confirm({
      title: "Issue this licence?",
      description: <>A signed key for {preview?.summary.licensee} will be created and added to your register.</>,
      confirmLabel: "Issue licence",
      run: async (password) => {
        const res = await issueLicence(toInput(form), password);
        if (!res.ok) return { ok: false, error: res.error };
        setIssued({ token: res.token, summary: res.summary });
        setPreview(null);
        setForm(empty(today));
        router.refresh();
        return { ok: true };
      },
    });

  const renew = (e: RegisterEntry) => {
    const base = e.expiresAt && e.expiresAt > today ? e.expiresAt : today;
    setForm({
      kind: kindOf(e),
      licensee: e.licensee,
      seats: String(e.seats),
      expiresAt: e.expiresAt ? plusYear(base) : "",
      domains: e.domains.join(", "),
      notes: e.notes,
    });
    setPreview(null);
    setError(null);
    setIssued(null);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    toast.message(`Form filled from ${e.id}. Check the dates, then preview.`);
  };

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return register.filter((e) => {
      if (filter === "free" && e.plan !== "free") return false;
      if (filter === "paid" && e.plan === "free") return false;
      if (!q) return true;
      return [e.id, e.licensee, e.plan, e.notes, ...e.domains].some((v) => v.toLowerCase().includes(q));
    });
  }, [register, query, filter]);

  const lifetime = form.kind === "lifetime";

  return (
    <div className="grid max-w-5xl gap-6">
      {!keyMatches && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          LICENSE_SIGNING_KEY doesn&apos;t match the public key built into the app (lib/license.ts). Keys issued here won&apos;t be accepted
          by client copies.
        </p>
      )}

      <div ref={formRef} className="scroll-mt-20">
        <Card className="gap-0 py-0">
          <CardHeader className="pt-6">
            <CardTitle className="flex items-center gap-2 text-[15px] font-semibold">
              <FileKeyIcon className="size-4 text-primary" aria-hidden />
              New licence
            </CardTitle>
            <CardDescription>Fill in the terms, preview, then issue. Issuing asks for your password.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5 pb-6">
            <FieldGroup className="grid gap-5 sm:grid-cols-2">
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="iss-licensee">Licensee (company name)</FieldLabel>
                <Input id="iss-licensee" value={form.licensee} onChange={(e) => set({ licensee: e.target.value })} maxLength={200} autoComplete="off" />
              </Field>
              <Field>
                <FieldLabel htmlFor="iss-kind">Type</FieldLabel>
                <Select
                  value={form.kind}
                  onValueChange={(v) => {
                    const kind = v as Kind;
                    set(
                      kind === "lifetime"
                        ? { kind, seats: "0", expiresAt: "", domains: "" }
                        : kind === "free"
                          ? { kind, seats: form.seats || "0" }
                          : { kind, expiresAt: form.expiresAt || plusYear(today) },
                    );
                  }}
                >
                  <SelectTrigger id="iss-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {KIND_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {lifetime && (
                  <FieldDescription className="text-xs">Free, never expires, unlimited seats. It can never be revoked.</FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="iss-seats">Seats</FieldLabel>
                <Input
                  id="iss-seats"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={lifetime ? "0" : form.seats}
                  onChange={(e) => set({ seats: e.target.value })}
                  disabled={lifetime}
                  placeholder={form.kind === "standard" ? "e.g. 50" : "0"}
                />
                <FieldDescription className="text-xs">0 = unlimited. Disabled accounts don&apos;t count.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="iss-expires">Expires on</FieldLabel>
                <Input
                  id="iss-expires"
                  type="date"
                  min={today}
                  value={lifetime ? "" : form.expiresAt}
                  onChange={(e) => set({ expiresAt: e.target.value })}
                  disabled={lifetime}
                />
                <FieldDescription className="text-xs">
                  {form.kind === "standard" ? "Required for paid licences." : "Leave empty for a licence that never expires."}
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="iss-domains">Lock to web address (optional)</FieldLabel>
                <Input
                  id="iss-domains"
                  value={form.domains}
                  onChange={(e) => set({ domains: e.target.value })}
                  placeholder="tracker.acme.com"
                  autoComplete="off"
                  spellCheck={false}
                />
                <FieldDescription className="text-xs">Host names, comma-separated; *.acme.com for any subdomain. Empty = works anywhere.</FieldDescription>
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="iss-notes">Notes (optional, inside the key)</FieldLabel>
                <Textarea id="iss-notes" rows={2} value={form.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={500} placeholder="e.g. NGO partner, PO 1234" />
              </Field>
              {error && <FieldError className="sm:col-span-2">{error}</FieldError>}
              {preview && (
                <div className="grid gap-3 rounded-lg border bg-muted/30 p-4 sm:col-span-2" data-testid="issue-preview">
                  <p className="text-sm font-medium">This is what will be signed:</p>
                  <Summary s={preview.summary} notes={preview.notes} />
                </div>
              )}
            </FieldGroup>
          </CardContent>
          <SettingsFooter>
            {preview ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => setPreview(null)} disabled={pending}>
                  Edit
                </Button>
                <Button size="sm" onClick={doIssue} disabled={pending}>
                  Issue
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={doPreview} disabled={pending || !form.licensee.trim()}>
                {pending ? "Checking…" : "Preview"}
              </Button>
            )}
          </SettingsFooter>
        </Card>
      </div>

      {issued && (
        <Card className="gap-0 border-primary/40 py-0" data-testid="issued">
          <CardHeader className="pt-6">
            <CardTitle className="text-[15px] font-semibold">Licence {issued.summary.id} issued</CardTitle>
            <CardDescription>Send this key to {issued.summary.licensee}. You can copy it again from the register below.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 pt-4 pb-6">
            <Textarea readOnly value={issued.token} rows={4} className="font-mono text-xs break-all" aria-label="Licence key" data-testid="issued-token" onFocus={(e) => e.currentTarget.select()} />
            <div className="flex flex-wrap gap-2">
              <CopyButton text={issued.token} label="Copy key" />
              <Button variant="ghost" size="sm" onClick={() => setIssued(null)}>
                Done
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="gap-0 py-0">
        <CardHeader className="pt-6">
          <CardTitle className="text-[15px] font-semibold">Register</CardTitle>
          <CardDescription>Every licence issued here, stored encrypted. Renew fills the form with the same terms.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 pt-4 pb-6">
          {registerError && <p className="text-sm text-destructive">{registerError}</p>}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search company, ID, notes" className="pl-8" aria-label="Search licences" />
            </div>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={filter}
              onValueChange={(v) => v && setFilter(v as typeof filter)}
              aria-label="Filter licences"
            >
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              <ToggleGroupItem value="paid">Paid</ToggleGroupItem>
              <ToggleGroupItem value="free">Free</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{register.length ? "No licences match." : "No licences issued yet."}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table data-testid="register">
                <TableHeader>
                  <TableRow>
                    <TableHead>Licensee</TableHead>
                    <TableHead>Seats</TableHead>
                    <TableHead>Issued</TableHead>
                    <TableHead>Expires</TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((e) => (
                    <TableRow key={e.id + e.createdAt}>
                      <TableCell className="max-w-64">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">{e.licensee}</span>
                          {e.plan === "free" ? (
                            <Badge variant="secondary">{e.perpetual ? "Free · lifetime" : "Free"}</Badge>
                          ) : (
                            <Badge variant="outline">{planLabel(e.plan)}</Badge>
                          )}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">{e.id}</div>
                      </TableCell>
                      <TableCell>{seatsLabel(e.seats)}</TableCell>
                      <TableCell className="whitespace-nowrap">{formatDay(e.issuedAt)}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {e.expiresAt ? formatDay(e.expiresAt) : "Never"}
                        {e.expiresAt && e.expiresAt < today && <span className="ml-1 text-xs text-muted-foreground">(expired)</span>}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1.5">
                          <CopyButton text={e.token} label="Copy again" />
                          {!e.perpetual && (
                            <Button variant="ghost" size="sm" onClick={() => renew(e)}>
                              <RotateCwIcon aria-hidden />
                              Renew
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      {dialog}
    </div>
  );
}
