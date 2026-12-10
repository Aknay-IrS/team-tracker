"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AccentPicker, ThemeModePicker } from "@/components/theme-controls";

export function AppearanceCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>Saved on this device.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Theme</p>
            <p className="text-xs text-muted-foreground">Follow your system, or pick light or dark.</p>
          </div>
          <ThemeModePicker />
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium">Accent</p>
            <p className="text-xs text-muted-foreground">Colours buttons, highlights and charts.</p>
          </div>
          <AccentPicker />
        </div>
      </CardContent>
    </Card>
  );
}
