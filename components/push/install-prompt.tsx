"use client";

import { useEffect, useState } from "react";
import { Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBrandMark } from "@/components/brand/brand-context";
import { isIosSafari, isMobile, isStandalone, registerServiceWorker } from "./device";

const DISMISS_KEY = "tt-install-dismissed";
const DISMISS_DAYS = 60;
const SHOW_DELAY_MS = 2500;

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

function dismissedRecently(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Registers the service worker on every app page and, on phones that haven't
 * installed the app yet, offers "Add to Home Screen" once (dismissible).
 * Android/Chrome uses the browser's install prompt; iOS Safari gets the
 * Share → Add to Home Screen steps. Desktop only sees it if the browser itself
 * offers installation (beforeinstallprompt) — never otherwise.
 */
export function InstallPrompt() {
  const [mode, setMode] = useState<null | "native" | "ios">(null);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const brand = useBrandMark();

  useEffect(() => {
    void registerServiceWorker();
    if (isStandalone() || dismissedRecently()) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our own banner instead of the browser's mini-infobar
      setDeferred(e as BeforeInstallPromptEvent);
      clearTimeout(timer);
      timer = setTimeout(() => setMode("native"), SHOW_DELAY_MS);
    };
    const onInstalled = () => {
      clearTimeout(timer);
      setMode(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (isIosSafari() && isMobile()) timer = setTimeout(() => setMode("ios"), SHOW_DELAY_MS);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {}
    setMode(null);
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice.catch(() => null);
    setDeferred(null);
    if (choice?.outcome === "accepted") setMode(null);
    else dismiss();
  }

  if (!mode) return null;
  return (
    <div
      role="region"
      aria-label="Install the app"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-40 mx-auto max-w-md animate-in fade-in slide-in-from-bottom-4 duration-300 motion-reduce:animate-none sm:right-4 sm:left-auto sm:mx-0"
    >
      <div className="flex items-start gap-3 rounded-xl border bg-background p-3 shadow-lg">
        {/* eslint-disable-next-line @next/next/no-img-element -- static 40px icon */}
        <img src={brand.iconUrl ?? "/icons/icon-192.png"} alt="" width={40} height={40} className="size-10 shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Install {brand.name}</p>
          {mode === "ios" ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Tap <Share className="inline size-3.5 align-[-2px] text-foreground" aria-label="Share" /> then{" "}
              <span className="whitespace-nowrap text-foreground">
                <SquarePlus className="inline size-3.5 align-[-2px]" aria-hidden /> Add to Home Screen
              </span>{" "}
              for full-screen use and notifications.
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-muted-foreground">Open it from your home screen like any app, and get notifications.</p>
          )}
          {mode === "native" && (
            <div className="mt-2.5 flex gap-2">
              <Button size="sm" onClick={() => void install()}>
                Install
              </Button>
              <Button size="sm" variant="ghost" onClick={dismiss}>
                Not now
              </Button>
            </div>
          )}
        </div>
        <Button size="icon-sm" variant="ghost" className="-mt-1 -mr-1 shrink-0 text-muted-foreground" onClick={dismiss} aria-label="Dismiss">
          <X />
        </Button>
      </div>
    </div>
  );
}
