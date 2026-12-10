"use client";

/** Renders an ISO timestamp in the viewer's locale and time zone. */
export function LocalTime({ iso }: { iso: string }) {
  const d = new Date(iso);
  return (
    <time dateTime={iso} title={d.toISOString()} suppressHydrationWarning>
      {d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
    </time>
  );
}
