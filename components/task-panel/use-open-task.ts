"use client";

import { useCallback, useMemo } from "react";

export const TASK_PARAM = "task";

/**
 * Opens / closes the task side panel by setting `?task=<KEY>` on the current URL.
 * Uses the native History API (Next.js syncs it with useSearchParams), so the
 * page itself is not re-fetched.
 */
export function useOpenTask() {
  const open = useCallback((key: string) => {
    const url = new URL(window.location.href);
    if (url.searchParams.get(TASK_PARAM) === key) return;
    url.searchParams.set(TASK_PARAM, key);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  const close = useCallback(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(TASK_PARAM)) return;
    url.searchParams.delete(TASK_PARAM);
    window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }, []);
  return useMemo(() => ({ open, close }), [open, close]);
}
