import { Card, CardContent } from "@/components/ui/card";

export function StatCards({ items }: { items: { label: string; value: number | string; hint?: string }[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((s) => (
        <Card key={s.label} className="gap-0 py-5">
          <CardContent className="space-y-1">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{s.label}</p>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{s.value}</p>
            {s.hint && <p className="text-xs text-muted-foreground">{s.hint}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
