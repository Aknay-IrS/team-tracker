"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRightIcon, CircleHelpIcon, LightbulbIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { helpFor } from "@/lib/help";
import { cn } from "@/lib/utils";

/** True when focus is somewhere the user is typing, so "?" should type, not open help. */
function isTyping(el: EventTarget | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest("[role=combobox]") !== null;
}

/**
 * "Help" button + side panel explaining the current page. Content comes from
 * lib/help.ts by pathname. Press "?" anywhere (outside a text field) to open.
 */
export function HelpPanel({ className, compact = false }: { className?: string; compact?: boolean }) {
  const pathname = usePathname();
  const page = helpFor(pathname);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!page) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"]:not([data-help-panel])')) return; // another dialog is open
      e.preventDefault();
      setOpen((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page]);

  if (!page) return null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size={compact ? "icon" : "sm"}
          className={cn("text-muted-foreground hover:text-foreground", className)}
          aria-keyshortcuts="Shift+/"
          title="Help for this page (?)"
        >
          <CircleHelpIcon />
          {compact ? <span className="sr-only">Help</span> : "Help"}
        </Button>
      </SheetTrigger>
      <SheetContent data-help-panel className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b px-6 py-5">
          <p className="text-xs font-medium text-primary">Help</p>
          <SheetTitle className="text-lg font-semibold tracking-tight">{page.title}</SheetTitle>
          <SheetDescription className="text-sm leading-relaxed">{page.summary}</SheetDescription>
        </SheetHeader>

        <div key={pathname} className="flex-1 overflow-y-auto px-3 py-3">
          {page.topics.map((t, i) => (
            <details key={t.title} open={i === 0} className="group rounded-md">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium outline-none select-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <ChevronRightIcon
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                  aria-hidden
                />
                {t.title}
              </summary>
              <div className="space-y-2 pr-3 pb-3 pl-9 text-sm leading-relaxed text-muted-foreground">
                {t.body?.map((b) => <p key={b}>{b}</p>)}
                {t.points && (
                  <ul className="space-y-1.5">
                    {t.points.map((pt) => (
                      <li key={pt} className="relative pl-3.5 before:absolute before:top-[0.6em] before:left-0 before:size-1 before:rounded-full before:bg-muted-foreground/50">
                        {pt}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          ))}

          {page.tips && (
            <div className="mx-3 mt-3 space-y-2 rounded-md border bg-muted/40 p-3.5">
              {page.tips.map((tip) => (
                <p key={tip} className="flex gap-2.5 text-sm leading-relaxed">
                  <LightbulbIcon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                  <span>{tip}</span>
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="border-t px-6 py-3.5 text-xs text-muted-foreground">
          Press{" "}
          <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">?</kbd> on any
          page to open help. Still stuck? Ask your workspace admin.
        </div>
      </SheetContent>
    </Sheet>
  );
}
