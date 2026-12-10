import Link from "next/link";
import { CompassIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";

export default function NotFound() {
  return (
    <div className="relative flex min-h-svh flex-col">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-b from-muted/60 to-background" aria-hidden />
      <div className="bg-grid pointer-events-none absolute inset-0 -z-10 opacity-60" aria-hidden />
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-6">
        <Link href="/" aria-label="Team Tracker home" className="rounded-md">
          <Logo />
        </Link>
      </header>
      <main className="grid flex-1 place-items-center px-6 pb-16">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-6 grid size-11 place-items-center rounded-lg border bg-background text-muted-foreground shadow-xs">
            <CompassIcon className="size-5" />
          </div>
          <p className="font-mono text-xs font-medium text-primary tabular-nums">404</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            The page you&apos;re looking for doesn&apos;t exist, or you don&apos;t have access to it.
          </p>
          <div className="mt-8 flex justify-center gap-2">
            <Button asChild>
              <Link href="/dashboard">Back to today</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/">Home</Link>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
