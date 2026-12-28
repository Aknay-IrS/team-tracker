import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A small working copy of a board: WEB-12 is picked up, carried to In progress, then to Done; the Done count
 * ticks up, the sprint bar grows and a notice slides in. One 9 s loop of CSS keyframes (globals.css: tt-hero-*),
 * frozen on the finished state for people who ask for less motion. Decorative: the text beside it says the same.
 */
export function HeroScene({ className }: { className?: string }) {
  return (
    <div className={cn("relative select-none", className)} aria-hidden>
      <div className="rounded-2xl border bg-card p-4 shadow-[0_1px_0_0_rgb(0_0_0/0.02),0_24px_48px_-24px_rgb(0_0_0/0.18)]">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-[3px] bg-primary" />
            <span className="text-[13px] font-semibold tracking-tight">Website</span>
            <span className="text-[13px] text-muted-foreground">· Sprint 4</span>
          </div>
          <div className="flex -space-x-1.5">
            {["bg-sky-500", "bg-amber-500", "bg-emerald-500"].map((c, i) => (
              <span key={c} className={cn("size-5 rounded-full ring-2 ring-card", c)} style={{ zIndex: 3 - i }} />
            ))}
          </div>
        </div>

        {/* columns */}
        <div className="relative grid grid-cols-3 gap-3">
          <Column title="To do" count="2">
            <Card k="WEB-15" title="Write the sign-up email" who="bg-amber-500" pts="2" />
            <Slot />
          </Column>
          <Column title="In progress" count="1">
            <Card k="WEB-9" title="Pricing page copy" who="bg-sky-500" pts="5" />
            <Slot />
          </Column>
          <Column title="Done" count={<DoneCount />}>
            <Card k="WEB-7" title="Set up the domain" who="bg-emerald-500" pts="1" done />
            <Slot />
          </Column>

          {/* the travelling card: same size as one column, sitting in each column's second slot */}
          <div className="tt-hero-card absolute top-[calc(0.375rem+1.75rem+4.5rem+0.5rem)] left-0 w-[calc((100%-1.5rem)/3)] px-1.5">
            <div className="tt-hero-lift h-[4.5rem] rounded-lg border bg-card p-2.5">
              <p className="font-mono text-[10px] text-muted-foreground">WEB-12</p>
              <p className="mt-0.5 truncate text-[12px] leading-snug font-medium">Fix the login redirect</p>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="size-4 rounded-full bg-sky-500" />
                <span className="flex items-center gap-1">
                  <span className="tt-hero-check flex size-4 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <CheckIcon className="size-2.5" strokeWidth={3.5} />
                  </span>
                  <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">3</span>
                </span>
              </div>
            </div>
            {/* the pointer carrying it */}
            <svg viewBox="0 0 16 20" className="tt-hero-cursor absolute right-0.5 -bottom-3 h-5 w-4 drop-shadow">
              <path d="M1 1 L1 15 L4.6 11.6 L7.2 17.6 L9.6 16.6 L7 10.8 L12 10.8 Z" className="fill-foreground stroke-background" strokeWidth="1.2" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        {/* sprint progress */}
        <div className="mt-4 flex items-center gap-3">
          <span className="text-[11px] whitespace-nowrap text-muted-foreground">
            Sprint 4 · <Swap a="7" b="10" /> of 16 points
          </span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <span className="tt-hero-bar block h-full w-full origin-left rounded-full bg-primary" />
          </span>
        </div>
      </div>

      {/* the notice */}
      <div className="tt-hero-toast absolute -bottom-5 left-1/2 flex items-center gap-2 rounded-full border bg-popover px-3.5 py-1.5 text-[12px] whitespace-nowrap shadow-lg">
        <span className="flex size-4 items-center justify-center rounded-full bg-emerald-500 text-white">
          <CheckIcon className="size-2.5" strokeWidth={3.5} />
        </span>
        <span>
          <span className="font-medium">WEB-12</span> is done
        </span>
      </div>
    </div>
  );
}

function Column({ title, count, children }: { title: string; count: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-muted/60 p-1.5">
      <div className="flex h-7 items-center justify-between px-1.5">
        <span className="text-[11px] font-medium text-muted-foreground">{title}</span>
        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">{count}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

function Card({ k, title, who, pts, done }: { k: string; title: string; who: string; pts: string; done?: boolean }) {
  return (
    <div className="h-[4.5rem] rounded-lg border bg-card p-2.5">
      <p className="font-mono text-[10px] text-muted-foreground">{k}</p>
      <p className={cn("mt-0.5 truncate text-[12px] leading-snug font-medium", done && "text-muted-foreground line-through decoration-muted-foreground/40")}>
        {title}
      </p>
      <div className="mt-1.5 flex items-center justify-between">
        <span className={cn("size-4 rounded-full", who)} />
        <span className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">{pts}</span>
      </div>
    </div>
  );
}

/** An empty space the size of a card, where the travelling card lands. */
function Slot() {
  return <div className="h-[4.5rem] rounded-lg border border-dashed border-transparent" />;
}

function DoneCount() {
  return <Swap a="1" b="2" />;
}

/** Two numbers in one grid cell; the keyframes swap them when the card lands in Done. */
function Swap({ a, b }: { a: string; b: string }) {
  return (
    <span className="inline-grid justify-items-end tabular-nums">
      <span className="tt-hero-count-a [grid-area:1/1]">{a}</span>
      <span className="tt-hero-count-b [grid-area:1/1]">{b}</span>
    </span>
  );
}
