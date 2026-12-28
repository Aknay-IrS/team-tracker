"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * false on the server and during hydration, true afterwards. The layout's static shell doesn't know the
 * URL of a dynamic page, so anything drawn from the URL (active link, open project) waits for this.
 */
export function useHydrated() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
