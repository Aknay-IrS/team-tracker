"use client";

import dynamic from "next/dynamic";

// Loaded after hydration in its own chunk, so the buddy never touches first paint.
const BuddyStage = dynamic(() => import("./buddy-stage"), { ssr: false });

/** Mounted by the signed-in layout only when the workspace allows the desk buddy. */
export function BuddyMount({ allowed }: { allowed: boolean }) {
  return allowed ? <BuddyStage /> : null;
}
