import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { CurrentUser } from "@/lib/auth";

/**
 * Request-scoped identity for public API calls (/api/v1). A route handler that
 * authenticated a personal API token runs its work inside `runAsApiUser`, and
 * `getCurrentUser()` (lib/auth.ts) returns that user instead of reading the
 * session cookie. This lets the API call the very same server functions as the
 * UI, so validation, encryption, activity, notifications and webhooks behave
 * identically. The store only exists for the duration of `fn`.
 */
const store = new AsyncLocalStorage<CurrentUser>();

export function runAsApiUser<T>(user: CurrentUser, fn: () => Promise<T>): Promise<T> {
  return store.run(user, fn);
}

/** The API token's user while inside `runAsApiUser`, otherwise null. */
export function apiActor(): CurrentUser | null {
  return store.getStore() ?? null;
}
