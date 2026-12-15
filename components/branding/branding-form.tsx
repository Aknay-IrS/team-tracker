"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckIcon, ImageIcon, RotateCcwIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { SettingsFooter } from "@/components/settings/settings-section";
import { cn } from "@/lib/utils";
import {
  ACCENT_PRESETS,
  HEX_RE,
  accentForeground,
  accentHex,
  checkAccent,
  contrastRatio,
  isPreset,
} from "@/lib/brand-color";
import type { Brand } from "@/lib/brand";
import { removeBrandImage, resetBranding, saveBrandSettings, uploadBrandImage } from "@/app/actions/branding";
import { BrandPreview } from "./brand-preview";

const MAX_BYTES = 1024 * 1024;
const ACCEPT = "image/png,image/jpeg,image/webp";

type Form = {
  name: string;
  accent: string;
  signInMessage: string;
  emailFooter: string;
  homePage: "product" | "signin";
  showPoweredBy: boolean;
};

const toForm = (b: Brand): Form => ({
  name: b.name,
  accent: b.accent,
  signInMessage: b.signInMessage ?? "",
  emailFooter: b.emailFooter ?? "",
  homePage: b.homePage,
  showPoweredBy: !b.hidePoweredBy,
});

const HOME_OPTIONS = [
  { id: "product", title: "Product page", description: "Visitors see the Team Tracker introduction first." },
  { id: "signin", title: "Sign-in page", description: "Go straight to sign-in. Signed-in people land on Today." },
] as const;

export function BrandingForm({ initial, defaultName }: { initial: Brand; defaultName: string }) {
  const router = useRouter();
  const [brand, setBrand] = useState(initial);
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [hexDraft, setHexDraft] = useState(() => (HEX_RE.test(initial.accent) ? initial.accent : ""));
  const [error, setError] = useState<{ field?: string; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(brand));
  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const accentProblem = checkAccent(form.accent);
  const ids = { name: useId(), message: useId(), footer: useId(), hex: useId(), powered: useId() };

  function applied(next: Brand) {
    setBrand(next);
    setForm(toForm(next));
    setHexDraft(HEX_RE.test(next.accent) ? next.accent : "");
    router.refresh();
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await saveBrandSettings(form);
      if (!r.ok) {
        setError({ field: r.field, text: r.error });
        return;
      }
      applied(r.brand);
      toast.success("Branding saved");
    });
  }

  function onHexChange(raw: string) {
    let v = raw.trim().toLowerCase();
    if (v && !v.startsWith("#")) v = "#" + v;
    setHexDraft(v);
    if (HEX_RE.test(v)) set({ accent: v });
  }

  const custom = !isPreset(form.accent);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-5">
      <div className="min-w-0 space-y-6 lg:col-span-3">
        <ImagesCard brand={brand} onChange={applied} />

        <Card className="gap-0 py-0">
          <form onSubmit={save} aria-label="Branding" className="contents">
            <CardHeader className="pt-6">
              <CardTitle className="text-[15px] font-semibold">Name, colour and text</CardTitle>
              <CardDescription>Shown to everyone in your workspace. The product page and “Why Team Tracker” keep Team Tracker’s own look.</CardDescription>
            </CardHeader>
            <CardContent className="py-6">
              <FieldGroup className="gap-7">
                <Field className="gap-2" data-invalid={error?.field === "name" || undefined}>
                  <FieldLabel htmlFor={ids.name}>Workspace name</FieldLabel>
                  <Input
                    id={ids.name}
                    value={form.name}
                    onChange={(e) => set({ name: e.target.value })}
                    maxLength={60}
                    placeholder={defaultName}
                    required
                    aria-invalid={error?.field === "name" || undefined}
                  />
                  <FieldDescription className="text-xs">
                    In the sidebar, browser tab titles (“Tasks · {form.name.trim() || defaultName}”), emails and PDF reports.
                  </FieldDescription>
                </Field>

                <FieldSet>
                  <FieldLegend variant="label">Brand colour</FieldLegend>
                  <FieldDescription className="-mt-1 text-xs">
                    Buttons, links and highlights. It’s everyone’s default; people who picked their own accent in Settings keep it.
                  </FieldDescription>
                  <div className="flex flex-wrap items-center gap-2.5" role="radiogroup" aria-label="Brand colour">
                    {ACCENT_PRESETS.map((p) => {
                      const hex = accentHex(p.id);
                      const on = form.accent === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          aria-label={p.label}
                          title={p.label}
                          onClick={() => set({ accent: p.id })}
                          className={cn(
                            "grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-card transition-transform outline-none",
                            "shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)] hover:scale-110 aria-checked:ring-2 aria-checked:hover:scale-100",
                            "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring",
                          )}
                          style={{ background: hex, ["--tw-ring-color" as string]: hex }}
                        >
                          {on && <CheckIcon className="size-4 text-white" strokeWidth={3} aria-hidden />}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={custom}
                      onClick={() => set({ accent: HEX_RE.test(hexDraft) ? hexDraft : "#0f766e" })}
                      className={cn(
                        "h-8 rounded-full border px-3 text-[13px] font-medium text-muted-foreground transition-colors outline-none",
                        "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                        custom && "border-primary text-foreground ring-1 ring-primary",
                      )}
                    >
                      Custom
                    </button>
                  </div>
                  {custom && (
                    <Field className="mt-1 gap-2" data-invalid={Boolean(accentProblem) || undefined}>
                      <FieldLabel htmlFor={ids.hex} className="text-[13px]">
                        Hex colour
                      </FieldLabel>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          aria-label="Pick a colour"
                          value={HEX_RE.test(form.accent) ? form.accent : "#0f766e"}
                          onChange={(e) => onHexChange(e.target.value)}
                          className="h-9 w-11 shrink-0 cursor-pointer rounded-md border bg-background p-1"
                        />
                        <Input
                          id={ids.hex}
                          value={hexDraft}
                          onChange={(e) => onHexChange(e.target.value)}
                          placeholder="#1d4ed8"
                          maxLength={7}
                          spellCheck={false}
                          autoComplete="off"
                          className="w-32 font-mono"
                          aria-invalid={Boolean(accentProblem) || undefined}
                          aria-describedby={`${ids.hex}-help`}
                        />
                        {HEX_RE.test(form.accent) && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {contrastRatio(form.accent, "#ffffff").toFixed(1)}:1 with white
                          </span>
                        )}
                      </div>
                      <p id={`${ids.hex}-help`} className={cn("text-xs", accentProblem ? "text-destructive" : "text-muted-foreground")}>
                        {accentProblem ?? "Readable: white button text on this colour meets WCAG AA (4.5:1)."}
                      </p>
                    </Field>
                  )}
                </FieldSet>

                <Field className="gap-2" data-invalid={error?.field === "signInMessage" || undefined}>
                  <FieldLabel htmlFor={ids.message}>Sign-in message</FieldLabel>
                  <Input
                    id={ids.message}
                    value={form.signInMessage}
                    onChange={(e) => set({ signInMessage: e.target.value })}
                    maxLength={160}
                    placeholder="Use your Acme email address"
                  />
                  <FieldDescription className="text-xs">A short note on the sign-in, sign-up and password pages. Optional.</FieldDescription>
                </Field>

                <Field className="gap-2" data-invalid={error?.field === "emailFooter" || undefined}>
                  <FieldLabel htmlFor={ids.footer}>Email footer</FieldLabel>
                  <Textarea
                    id={ids.footer}
                    value={form.emailFooter}
                    onChange={(e) => set({ emailFooter: e.target.value })}
                    maxLength={300}
                    rows={3}
                    placeholder={"Acme Ltd · 1 Example Street, Springfield"}
                  />
                  <FieldDescription className="text-xs">Under every email the app sends, for example your company address. Optional.</FieldDescription>
                </Field>

                <FieldSet>
                  <FieldLegend variant="label">Home page</FieldLegend>
                  <div role="radiogroup" aria-label="Home page" className="grid gap-2.5 sm:grid-cols-2">
                    {HOME_OPTIONS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        role="radio"
                        aria-checked={form.homePage === o.id}
                        onClick={() => set({ homePage: o.id })}
                        className={cn(
                          "flex flex-col items-start gap-1 rounded-lg border bg-card p-3.5 text-left transition-colors outline-none",
                          "hover:border-foreground/20 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                          form.homePage === o.id && "border-primary bg-primary/5 ring-1 ring-primary hover:border-primary hover:bg-primary/5",
                        )}
                      >
                        <span className="text-sm font-medium">{o.title}</span>
                        <span className="text-xs leading-snug text-muted-foreground">{o.description}</span>
                      </button>
                    ))}
                  </div>
                </FieldSet>

                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <label htmlFor={ids.powered} className="text-sm font-medium">
                      Show “Powered by Team Tracker”
                    </label>
                    <p className="text-xs text-muted-foreground">A small line under the sign-in form once you’ve set your own name or logo.</p>
                  </div>
                  <Switch id={ids.powered} checked={form.showPoweredBy} onCheckedChange={(v) => set({ showPoweredBy: v })} />
                </div>

                {error && <FieldError>{error.text}</FieldError>}
              </FieldGroup>
            </CardContent>
            <SettingsFooter hint={dirty ? "You have unsaved changes." : "Changes apply for everyone straight away."}>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={!dirty || pending}
                onClick={() => {
                  setForm(toForm(brand));
                  setHexDraft(HEX_RE.test(brand.accent) ? brand.accent : "");
                  setError(null);
                }}
              >
                Discard
              </Button>
              <Button type="submit" size="sm" disabled={!dirty || pending || Boolean(accentProblem)}>
                {pending ? "Saving…" : "Save changes"}
              </Button>
            </SettingsFooter>
          </form>
        </Card>

        <ResetCard onReset={applied} />
      </div>

      <div className="min-w-0 lg:sticky lg:top-20 lg:col-span-2">
        <BrandPreview
          name={form.name.trim() || defaultName}
          logoUrl={brand.logoVersion ? `/api/brand/logo?v=${brand.logoVersion}` : null}
          iconUrl={brand.iconVersion ? `/api/brand/icon?size=192&v=${brand.iconVersion}` : null}
          accent={accentHex(accentProblem ? brand.accent : form.accent)}
          accentText={accentForeground(accentProblem ? brand.accent : form.accent)}
          signInMessage={form.signInMessage.trim()}
          emailFooter={form.emailFooter.trim()}
          poweredBy={form.showPoweredBy && (form.name.trim() !== defaultName || Boolean(brand.logoVersion || brand.iconVersion))}
        />
      </div>
    </div>
  );
}

/* ── Logo and app icon ────────────────────────────────────────────────────── */

function ImagesCard({ brand, onChange }: { brand: Brand; onChange: (b: Brand) => void }) {
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="pt-6">
        <CardTitle className="text-[15px] font-semibold">Logo and app icon</CardTitle>
        <CardDescription>PNG, JPEG or WebP up to 1 MB. Images are checked and re-saved as PNG; SVG isn’t accepted.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 py-6">
        <ImageRow
          kind="logo"
          title="Logo"
          hint="Shown on the sign-in page, in emails and PDF reports. A wide logo with your company name works best."
          src={brand.logoVersion ? `/api/brand/logo?v=${brand.logoVersion}` : null}
          wide
          onChange={onChange}
        />
        <ImageRow
          kind="icon"
          title="App icon"
          hint={
            brand.iconVersion && brand.iconFromLogo
              ? "Made from your logo. Upload a square image to use a different one for the sidebar, browser tab and home screen."
              : "Square, for the sidebar, browser tab and home screen. Made from your logo if you don’t upload one."
          }
          src={brand.iconVersion ? `/api/brand/icon?size=192&v=${brand.iconVersion}` : null}
          onChange={onChange}
          removable={Boolean(brand.iconVersion)}
        />
      </CardContent>
    </Card>
  );
}

function ImageRow({
  kind,
  title,
  hint,
  src,
  wide,
  removable = Boolean(src),
  onChange,
}: {
  kind: "logo" | "icon";
  title: string;
  hint: string;
  src: string | null;
  wide?: boolean;
  removable?: boolean;
  onChange: (b: Brand) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const errorId = useId();

  function upload(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) {
      setError("That file is larger than 1 MB. Use a smaller image.");
      return;
    }
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    start(async () => {
      const r = await uploadBrandImage(fd);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onChange(r.brand);
      toast.success(`${title} updated`);
    });
  }

  function remove() {
    setError(null);
    start(async () => {
      const r = await removeBrandImage(kind);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onChange(r.brand);
      toast.success(`${title} removed`);
    });
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center" data-testid={`brand-${kind}-row`}>
      <div
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden rounded-lg border bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:12px_12px]",
          wide ? "h-16 w-40" : "size-16",
        )}
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- our own re-encoded PNG
          <img src={src} alt={`Current ${title.toLowerCase()}`} className="max-h-full max-w-full object-contain p-1.5" />
        ) : (
          <ImageIcon className="size-5 text-muted-foreground" aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
        {error && (
          <p id={errorId} role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-label={`${title} file`}
          data-testid={`brand-${kind}-input`}
          onChange={(e) => upload(e.target.files?.[0])}
        />
        <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => input.current?.click()} aria-describedby={error ? errorId : undefined}>
          <UploadIcon aria-hidden />
          {pending ? "Working…" : src ? "Replace" : "Upload"}
        </Button>
        {removable && (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={remove} aria-label={`Remove ${title.toLowerCase()}`}>
            <Trash2Icon aria-hidden />
            <span className="sm:sr-only">Remove</span>
          </Button>
        )}
      </div>
    </div>
  );
}

/* ── Reset ────────────────────────────────────────────────────────────────── */

function ResetCard({ onReset }: { onReset: (b: Brand) => void }) {
  const [pending, start] = useTransition();
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p className="text-[15px] font-semibold">Reset to defaults</p>
          <p className="text-sm text-muted-foreground">Back to the Team Tracker name, logo, colour and texts. Removes your uploaded images.</p>
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" size="sm" disabled={pending} className="shrink-0">
              <RotateCcwIcon aria-hidden />
              Reset branding
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset branding?</AlertDialogTitle>
              <AlertDialogDescription>
                Your workspace name, logo, app icon, colour, messages and home page go back to Team Tracker’s defaults for everyone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  start(async () => {
                    const r = await resetBranding();
                    if (!r.ok) {
                      toast.error(r.error);
                      return;
                    }
                    onReset(r.brand);
                    toast.success("Branding reset to defaults");
                  })
                }
              >
                Reset
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </Card>
  );
}
