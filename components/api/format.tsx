"use client";

// Display helpers for the API & webhooks UI.

export const scopeLabel = (scopes: string[]) => (scopes.includes("write") ? "Read & write" : "Read only");

/** A date ("12 Mar 2026") or date-time ("12 Mar, 14:05") in the viewer's locale and time zone. */
export function When({ iso, time = false }: { iso: string; time?: boolean }) {
  const d = new Date(iso);
  const text = time
    ? d.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return (
    <time dateTime={iso} title={d.toISOString()} suppressHydrationWarning>
      {text}
    </time>
  );
}
