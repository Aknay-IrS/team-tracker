"use client";

import { useMemo, useSyncExternalStore } from "react";
import { DEFAULT_CHARACTER, isCharacterId, type CharacterId } from "./characters";

/** Desk buddy preferences, kept per device in localStorage. */

export type BuddyFreq = "off" | "rare" | "sometimes" | "often";

export const FREQS: {
  id: BuddyFreq;
  label: string;
  range: [number, number];
}[] = [
  { id: "off", label: "Off", range: [0, 0] },
  { id: "rare", label: "Now and then", range: [8 * 60_000, 12 * 60_000] },
  { id: "sometimes", label: "Sometimes", range: [3 * 60_000, 5 * 60_000] },
  { id: "often", label: "Often", range: [60_000, 90_000] },
];

const KEY = "tt.buddy";
const CHANGE = "tt:buddy-settings";
/** Window event asking the buddy to appear right away (the Settings "Show me now" button). */
export const SHOW_EVENT = "tt:buddy-show";

type Stored = { freq?: BuddyFreq; character?: CharacterId };

function readRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): Stored {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    return {
      freq: FREQS.some((f) => f.id === v.freq) ? (v.freq as BuddyFreq) : undefined,
      character: isCharacterId(v.character) ? v.character : undefined,
    };
  } catch {
    return {};
  }
}

export function saveBuddy(patch: Stored) {
  const next = { ...parse(readRaw()), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the choice simply won't persist.
  }
  window.dispatchEvent(new Event(CHANGE));
}

function subscribeStore(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGE, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGE, cb);
  };
}

const RM = "(prefers-reduced-motion: reduce)";
function subscribeMotion(cb: () => void) {
  const mq = window.matchMedia(RM);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

export function useBuddySettings() {
  const raw = useSyncExternalStore(subscribeStore, readRaw, () => null);
  const reducedMotion = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(RM).matches,
    () => false,
  );
  return useMemo(() => {
    const s = parse(raw);
    return {
      // With reduced motion the buddy stays off unless the person turned it on themselves.
      freq: s.freq ?? (reducedMotion ? "off" : "rare"),
      character: s.character ?? DEFAULT_CHARACTER,
      reducedMotion,
    } as { freq: BuddyFreq; character: CharacterId; reducedMotion: boolean };
  }, [raw, reducedMotion]);
}
