"use client";

import { Card } from "@/components/ui/card";
import { ACCENTS, AccentPicker, ThemeModePicker, useAccent } from "@/components/theme-controls";

function Row({ label, description, children }: { label: React.ReactNode; description: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function AppearanceCard() {
  const { accent } = useAccent();
  const current = ACCENTS.find((a) => a.id === accent)?.label;
  return (
    <Card className="gap-0 divide-y py-0">
      <Row label="Theme" description="Follow your system, or pick light or dark.">
        <ThemeModePicker />
      </Row>
      <Row
        label={
          <>
            Accent
            {current && <span className="ml-2 font-normal text-muted-foreground">{current}</span>}
          </>
        }
        description="Colours buttons, highlights and charts."
      >
        <AccentPicker />
      </Row>
    </Card>
  );
}
