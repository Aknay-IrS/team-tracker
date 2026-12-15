"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { BuddyFigure } from "./figure";
import { GAG_IDS, GAGS, type GagId } from "./gags";
import { isCharacterId, type CharacterId } from "./characters";
import { FREQS, SHOW_EVENT, useBuddySettings } from "./store";

/**
 * The desk buddy controller. Lives in the signed-in layout, loaded lazily (see buddy-mount.tsx).
 * It schedules appearances, checks it won't be in the way, and plays one walk-gag-walk, then unmounts.
 * The stage is fixed to the bottom edge, click-through, hidden from assistive tech, and below dialogs and toasts.
 */

const QUIET_AFTER_LOAD = 60_000;
const OPEN_LAYERS =
  '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-slot="popover-content"],[data-slot="sheet-content"]';
const NON_TEXT_INPUTS = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

/** True when the buddy should not be on screen right now. */
function inTheWay() {
  if (document.hidden || window.innerWidth < 320) return true;
  for (const el of document.querySelectorAll(OPEN_LAYERS)) if (el.getClientRects().length > 0) return true;
  const a = document.activeElement;
  if (a instanceof HTMLElement) {
    if (a.isContentEditable || a.tagName === "TEXTAREA" || a.tagName === "SELECT") return true;
    if (a instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(a.type)) return true;
  }
  return false;
}

type Run = {
  id: number;
  path: string;
  character: CharacterId;
  gag: GagId;
  fromLeft: boolean;
  /** Walk back out the way it came instead of carrying on. */
  back: boolean;
  /** 0..1: where along the entry side it stops for the gag. */
  spot: number;
};

let nextId = 1;
function makeRun(path: string, character: CharacterId, gag?: GagId): Run {
  return {
    id: nextId++,
    path,
    character,
    gag: gag ?? GAG_IDS[Math.floor(Math.random() * GAG_IDS.length)],
    fromLeft: Math.random() < 0.5,
    back: Math.random() < 0.35,
    spot: 0.15 + Math.random() * 0.85,
  };
}

export default function BuddyStage() {
  const { freq, character } = useBuddySettings();
  const pathname = usePathname();
  const [run, setRun] = useState<Run | null>(null);
  // A route change drops the current appearance (its Walker unmounts and cancels).
  const active = run && run.path === pathname ? run : null;
  const busy = active !== null;

  const latest = useRef({ pathname, character, busy });
  useEffect(() => {
    latest.current = { pathname, character, busy };
  }, [pathname, character, busy]);

  // Scheduled appearances.
  useEffect(() => {
    if (busy || freq === "off") return;
    const [lo, hi] = FREQS.find((f) => f.id === freq)!.range;
    let timer = 0;
    const attempt = () => {
      const early = QUIET_AFTER_LOAD - performance.now();
      if (early > 0) timer = window.setTimeout(attempt, early + 1000);
      else if (inTheWay()) timer = window.setTimeout(attempt, 20_000 + Math.random() * 10_000);
      else setRun(makeRun(latest.current.pathname, latest.current.character));
    };
    timer = window.setTimeout(attempt, lo + Math.random() * (hi - lo));
    return () => window.clearTimeout(timer);
  }, [busy, freq]);

  // "Show me now" (Settings). Skips the schedule and the quiet first minute, but still never interrupts.
  useEffect(() => {
    const onShow = (e: Event) => {
      const { pathname: path, character: saved, busy: running } = latest.current;
      if (running || inTheWay()) return;
      const d = (e as CustomEvent<{ character?: string; gag?: string } | undefined>).detail;
      const gag = d?.gag && d.gag in GAGS ? (d.gag as GagId) : undefined;
      setRun(makeRun(path, isCharacterId(d?.character) ? d.character : saved, gag));
    };
    window.addEventListener(SHOW_EVENT, onShow);
    return () => window.removeEventListener(SHOW_EVENT, onShow);
  }, []);

  if (!active) return null;
  return <Walker key={active.id} run={active} onDone={(id) => setRun((r) => (r?.id === id ? null : r))} />;
}

function plan(run: Run) {
  const vw = window.innerWidth;
  const h = window.matchMedia("(min-width: 640px)").matches ? 32 : 24;
  const w = h * 0.8;
  const contentLeft = Math.max(0, document.getElementById("content")?.getBoundingClientRect().left ?? 0);
  const lo = Math.max(8, contentLeft + 8);
  const hi = vw - w - 8;
  const reach = (hi - lo) * 0.55;
  const spot = hi <= lo ? (vw - w) / 2 : run.fromLeft ? lo + run.spot * reach : hi - run.spot * reach;
  const left = -w - 16;
  const right = vw + 16;
  const exitRight = run.fromLeft !== run.back;
  return {
    start: run.fromLeft ? left : right,
    spot: Math.round(spot),
    end: exitRight ? right : left,
    exitRight,
    speed: Math.min(80, Math.max(48, vw / 20)), // px per second
  };
}

function Walker({ run, onDone }: { run: Run; onDone: (id: number) => void }) {
  const gag = GAGS[run.gag];
  const ref = useRef<HTMLDivElement>(null);
  const [p] = useState(() => plan(run));
  const [mode, setMode] = useState<"walk" | "gag">(gag.noWalk ? "gag" : "walk");
  const [flip, setFlip] = useState(!run.fromLeft);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ac = new AbortController();
    const anims: Animation[] = [];
    const finish = () => onDone(run.id);

    const move = (from: number, to: number) => {
      const a = el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], {
        duration: (Math.abs(to - from) / p.speed) * 1000,
        easing: "linear",
        fill: "forwards",
      });
      anims.push(a);
      return a.finished;
    };
    const wait = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const t = window.setTimeout(resolve, ms);
        ac.signal.addEventListener("abort", () => (window.clearTimeout(t), reject(new Error("cancelled"))), { once: true });
      });
    const go = () => {
      if (ac.signal.aborted) throw new Error("cancelled");
    };

    // If a dialog opens, typing starts or the tab hides mid-appearance, fade out and leave.
    const watch = window.setInterval(() => {
      if (ac.signal.aborted || !inTheWay()) return;
      ac.abort();
      anims.forEach((a) => a.pause());
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 250,
        fill: "forwards",
      }).finished.then(finish, finish);
    }, 400);

    (async () => {
      if (!gag.noWalk) {
        await move(p.start, p.spot);
        go();
      }
      setMode("gag");
      await wait(gag.ms);
      go();
      if (!gag.noWalk) {
        setFlip(!p.exitRight);
        setMode("walk");
        await move(p.spot, p.end);
        go();
      }
      finish();
    })().catch(() => {
      // Cancelled: the fade-out (or unmount) handles the rest.
    });

    return () => {
      ac.abort();
      window.clearInterval(watch);
      anims.forEach((a) => a.cancel());
    };
    // Runs once per appearance; the Walker is keyed by run id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      data-desk-buddy=""
      aria-hidden
      inert
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-24 overflow-hidden select-none print:hidden [--bd-h:24px] sm:[--bd-h:32px]"
    >
      <div
        ref={ref}
        className="absolute bottom-[env(safe-area-inset-bottom)] left-0 text-foreground/75 will-change-transform"
        style={{ transform: `translateX(${gag.noWalk ? p.spot : p.start}px)` }}
      >
        <BuddyFigure character={run.character} mode={mode} gag={run.gag} flip={mode === "walk" && flip} />
      </div>
    </div>
  );
}
