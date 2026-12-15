"use client";

import { InfoIcon } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

/** Live preview of unsaved branding: sidebar header, sign-in card and email header. */
export function BrandPreview({
  name,
  logoUrl,
  iconUrl,
  accent,
  accentText,
  signInMessage,
  emailFooter,
  poweredBy,
}: {
  name: string;
  logoUrl: string | null;
  iconUrl: string | null;
  accent: string;
  accentText: string;
  signInMessage: string;
  emailFooter: string;
  poweredBy: boolean;
}) {
  const mark = iconUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- our own re-encoded PNG
    <img src={iconUrl} alt="" className="size-7 shrink-0 rounded-lg object-contain" />
  ) : (
    <LogoMark product className="size-7" />
  );
  const logo = logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- our own re-encoded PNG
    <img src={logoUrl} alt={name} className="h-7 w-auto max-w-[160px] object-contain" />
  ) : (
    <span className="flex items-center gap-2">
      {mark}
      <span className="truncate text-sm font-semibold tracking-tight">{name}</span>
    </span>
  );

  return (
    <Card className="gap-0 py-0" aria-label="Preview" data-testid="brand-preview">
      <CardHeader className="pt-6">
        <CardTitle className="text-[15px] font-semibold">Preview</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5 py-6">
        <figure className="space-y-2">
          <figcaption className="text-xs font-medium text-muted-foreground">Sidebar</figcaption>
          <div className="flex items-center gap-2.5 rounded-lg border bg-sidebar px-3 py-2.5">
            {mark}
            <div className="grid min-w-0 leading-tight">
              <span className="truncate text-[14px] font-semibold tracking-tight">{name}</span>
              <span className="text-[11px] text-muted-foreground">Workspace</span>
            </div>
          </div>
        </figure>

        <figure className="space-y-2">
          <figcaption className="text-xs font-medium text-muted-foreground">Sign-in page</figcaption>
          <div className="space-y-3 rounded-lg border bg-background p-4">
            {logo}
            {signInMessage && (
              <p className="flex gap-1.5 rounded-md border bg-muted/50 px-2.5 py-2 text-xs text-muted-foreground">
                <InfoIcon className="mt-px size-3.5 shrink-0" style={{ color: accent }} aria-hidden />
                <span className="min-w-0 break-words">{signInMessage}</span>
              </p>
            )}
            <p className="text-base font-semibold">Sign in</p>
            <div className="h-8 rounded-md border bg-background" aria-hidden />
            <div
              className="grid h-8 place-items-center rounded-md text-xs font-medium"
              style={{ background: accent, color: accentText }}
              data-testid="preview-button"
            >
              Continue
            </div>
            {poweredBy && <p className="text-center text-[11px] text-muted-foreground">Powered by Team Tracker</p>}
          </div>
        </figure>

        <figure className="space-y-2">
          <figcaption className="text-xs font-medium text-muted-foreground">Email</figcaption>
          <div className="rounded-lg border bg-[#f6f6f8] p-3">
            <div className="space-y-2 rounded-md border bg-white p-3.5 text-[#1c1c24]">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- our own re-encoded PNG
                <img src={logoUrl} alt={name} className="h-6 w-auto max-w-[140px] object-contain" />
              ) : (
                <p className="truncate text-[10px] font-semibold tracking-[.08em] text-[#6b6b80] uppercase">{name}</p>
              )}
              <p className="text-sm font-semibold">Reset your password</p>
              <div className="h-2 w-4/5 rounded bg-[#ececf2]" aria-hidden />
              <div className="h-2 w-3/5 rounded bg-[#ececf2]" aria-hidden />
            </div>
            {emailFooter && (
              <p className="mt-2 text-center text-[10px] leading-relaxed whitespace-pre-line text-[#8a8a9c]">{emailFooter}</p>
            )}
          </div>
        </figure>
      </CardContent>
    </Card>
  );
}
