import { Skeleton } from "@/components/ui/skeleton";

export function AuthHeading({ eyebrow, title, description }: { eyebrow?: string; title: string; description?: React.ReactNode }) {
  return (
    <div className="mb-8 space-y-2">
      {eyebrow && <p className="text-xs font-semibold tracking-[0.14em] text-primary uppercase">{eyebrow}</p>}
      <h1 className="font-display text-4xl tracking-tight">{title}</h1>
      {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </div>
  );
}

export function FormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <div className="space-y-5" aria-hidden>
      {Array.from({ length: fields }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
      <Skeleton className="h-10 w-full" />
    </div>
  );
}

/** Reads a single string search param defensively (arrays / missing → ""). */
export function firstParam(v: string | string[] | undefined, max = 320): string {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s.slice(0, max) : "";
}
