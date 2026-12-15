import { Suspense } from "react";
import Link from "next/link";
import { AlertTriangleIcon, ArrowUpCircleIcon, InfoIcon } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getLicenceNotice } from "@/lib/license";
import { formatDay } from "./format";

/**
 * Admin-only licence / update notice at the top of every app page. Members
 * never see anything. Status is computed server-side and cached for a minute.
 */
export function LicenceNotice() {
  return (
    <Suspense fallback={null}>
      <Notice />
    </Suspense>
  );
}

const manage = (
  <Link href="/admin/licence" className="font-medium underline underline-offset-4 hover:no-underline">
    Licence & support
  </Link>
);

async function Notice() {
  const user = await getCurrentUser();
  if (user?.role !== "admin") return null;
  const data = await getLicenceNotice();
  if (!data) return null;
  const { state, update } = data;
  const l = state.licence;
  const free = l?.plan === "free";

  let message: React.ReactNode = null;
  switch (state.status) {
    case "none":
      break;
    case "expiring":
      message = free ? (
        <>Your free licence ends on {formatDay(l?.expiresAt)} ({dayCount(state.daysLeft)}). Contact your supplier to extend it.</>
      ) : (
        <>Your licence expires on {formatDay(l?.expiresAt)} ({dayCount(state.daysLeft)}). Renew to keep receiving updates and support.</>
      );
      break;
    case "expired":
      message = <>Licence expired on {formatDay(l?.expiresAt)}. Renew to keep receiving updates and support. Everything keeps working.</>;
      break;
    case "over_seats":
      message = (
        <>
          {state.seatsUsed} people have accounts, but your licence covers {l?.seats}. Adding new people is paused until you disable
          accounts or get more seats.
        </>
      );
      break;
    case "invalid":
      message = state.domainMismatch ? (
        <>This licence is for a different web address ({l?.domains?.join(", ")}). Everything keeps working; ask your supplier for a licence for this address.</>
      ) : (
        <>The installed licence key isn&apos;t valid. Everything keeps working; paste a new key.</>
      );
      break;
    default:
      break;
  }

  if (!message && !update && state.status !== "none") return null;

  return (
    <div className="mb-6 grid gap-2" data-testid="licence-notice">
      {message && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100"
        >
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="min-w-0">
            {message} {manage}
          </p>
        </div>
      )}
      {update && (
        <div role="status" className="flex items-start gap-2.5 rounded-lg border bg-card px-4 py-2.5 text-sm">
          <ArrowUpCircleIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p className="min-w-0">
            Team Tracker {update.latest} is available (you have {update.current}).{" "}
            {update.notesUrl ? (
              <a href={update.notesUrl} target="_blank" rel="noreferrer noopener" className="font-medium underline underline-offset-4 hover:no-underline">
                Release notes
              </a>
            ) : (
              manage
            )}
          </p>
        </div>
      )}
      {state.status === "none" && (
        <p className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
          <InfoIcon className="size-3.5" aria-hidden />
          Unlicensed copy — evaluation.{" "}
          <Link href="/admin/licence" className="underline underline-offset-4 hover:text-foreground">
            Add a licence
          </Link>
        </p>
      )}
    </div>
  );
}

const dayCount = (n: number | null) => (n === null ? "" : n <= 0 ? "today" : n === 1 ? "1 day left" : `${n} days left`);
