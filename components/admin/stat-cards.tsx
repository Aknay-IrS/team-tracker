import { Card, CardContent } from "@/components/ui/card";

export function StatCards({ items }: { items: { label: string; value: number | string; hint?: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((s) => (
        <Card key={s.label} className="gap-0 py-4">
          <CardContent className="gap-1 px-5">
            <p className="text-[13px] font-medium text-muted-foreground">{s.label}</p>
            <p className="text-2xl font-semibold tracking-tight tabular-nums">{s.value}</p>
            {s.hint && <p className="text-xs text-muted-foreground">{s.hint}</p>}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
