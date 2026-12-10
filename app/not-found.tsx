import Link from "next/link";
import { CompassIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="relative grid min-h-svh place-items-center overflow-hidden px-6">
      <div className="bg-aurora pointer-events-none absolute inset-0" aria-hidden />
      <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative max-w-md text-center">
        <div className="mx-auto mb-6 grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
          <CompassIcon className="size-5" />
        </div>
        <p className="font-mono text-xs tracking-[0.3em] text-muted-foreground uppercase">Error 404</p>
        <h1 className="mt-3 font-display text-5xl tracking-tight">Nothing here</h1>
        <p className="mt-4 text-muted-foreground">
          The page you&apos;re looking for doesn&apos;t exist, or you don&apos;t have access to it.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Button asChild>
            <Link href="/dashboard">Back to today</Link>
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/">Home</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
