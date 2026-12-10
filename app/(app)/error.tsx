"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

// Production builds replace server error messages with a generic one; we
// never render `error.message` or a stack, only the opaque digest that maps
// to the server log entry.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="grid min-h-[60vh] place-items-center px-4">
      <div className="max-w-md text-center">
        <div className="mx-auto mb-6 grid size-11 place-items-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive">
          <TriangleAlertIcon className="size-5" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          We couldn&apos;t load this page. Your data is safe, so try again. If it keeps happening, share the reference
          below with your administrator.
        </p>
        {error.digest && (
          <p className="mt-4 inline-block rounded-md border bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
            Ref: {error.digest}
          </p>
        )}
        <div className="mt-8 flex justify-center gap-2">
          <Button onClick={reset}>
            <RotateCcwIcon data-icon="inline-start" />
            Try again
          </Button>
          <Button variant="outline" asChild>
            <Link href="/dashboard">Go to today</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
