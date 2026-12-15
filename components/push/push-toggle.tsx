"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { BellRing, Loader2, Share, SquarePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  getPushDeviceStatus,
  getPushPublicKey,
  removePushSubscription,
  savePushSubscription,
  sendTestPush,
} from "@/app/actions/push";
import { base64UrlToBytes, isIos, isStandalone, pushSupported, registerServiceWorker, sameKey } from "./device";

class ServerError extends Error {}

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on";

const DESCRIPTION: Record<State, string> = {
  loading: "Checking this device…",
  unsupported: "This browser can't receive push notifications. Try a current version of Chrome, Edge, Firefox or Safari.",
  "ios-install": "On iPhone and iPad, notifications need iOS 16.4 or later and Team Tracker added to your Home Screen.",
  denied: "Notifications are blocked for this site on this device.",
  off: "Get mentions, assignments and reminders here, even when Team Tracker is closed.",
  on: "On for this device. You'll get mentions, assignments and reminders here.",
};

/**
 * Settings → Notifications: "Notifications on this device". Subscribes this
 * browser to Web Push (no app store, no third-party service) and saves the
 * subscription for the signed-in person.
 */
export function PushToggle({ className }: { className?: string }) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [prefOff, setPrefOff] = useState(false);
  const keyRef = useRef<string | null>(null);
  const labelId = useId();
  const descId = useId();

  const refresh = useCallback(async () => {
    if (!pushSupported()) {
      setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    const reg = await registerServiceWorker();
    if (!reg) {
      setState("unsupported");
      return;
    }
    const sub = await reg.pushManager.getSubscription().catch(() => null);
    const status = await getPushDeviceStatus(sub?.endpoint ?? null).catch(() => null);
    if (status?.ok) setPrefOff(!status.notifyPush);
    setState(sub && Notification.permission === "granted" && status?.ok && status.registered ? "on" : "off");
    // Fetch the key ahead of the click so subscribing stays inside the user gesture.
    if (!keyRef.current) {
      const k = await getPushPublicKey().catch(() => null);
      if (k?.ok) keyRef.current = k.publicKey;
    }
  }, []);

  useEffect(() => {
    // Browser-only checks; runs after hydration.
    const t = setTimeout(() => void refresh(), 0);
    return () => clearTimeout(t);
  }, [refresh]);

  async function turnOn() {
    setBusy(true);
    try {
      // Ask first, straight from the click: Safari only allows it during a user gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        if (permission !== "denied") toast.error("Notifications weren't allowed. Try again and choose Allow.");
        return;
      }
      if (!keyRef.current) {
        const k = await getPushPublicKey();
        if (!k.ok) throw new ServerError(k.error);
        keyRef.current = k.publicKey;
      }
      const key = base64UrlToBytes(keyRef.current);
      const reg = (await registerServiceWorker()) && (await navigator.serviceWorker.ready);
      if (!reg) throw new Error("This browser couldn't set up notifications.");
      let sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe(); // subscribed for another server key (e.g. a reinstalled workspace)
        sub = null;
      }
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const json = sub.toJSON();
      const saved = await savePushSubscription({ endpoint: json.endpoint, keys: json.keys });
      if (!saved.ok) {
        await sub.unsubscribe().catch(() => {});
        throw new ServerError(saved.error);
      }
      setState("on");
      toast.success("Notifications are on for this device.");
    } catch (err) {
      console.warn("Push subscribe failed", err);
      // Our own messages are shown as-is; browser errors (e.g. "Registration failed - push service error") get plain wording.
      toast.error(err instanceof ServerError ? err.message : "Couldn't turn on notifications on this device. Please try again.");
      setState(Notification.permission === "denied" ? "denied" : "off");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const reg = await registerServiceWorker();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => {});
      }
      setState("off");
      toast.success("Notifications are off for this device.");
    } catch {
      toast.error("Couldn't turn off notifications. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      const reg = await registerServiceWorker();
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) {
        setState("off");
        toast.error("Turn on notifications on this device first.");
        return;
      }
      const r = await sendTestPush(sub.endpoint);
      if (r.ok) toast.success("Test notification sent. It should appear in a few seconds.");
      else {
        toast.error(r.error);
        if (/expired|turn on/i.test(r.error)) void refresh();
      }
    } catch {
      toast.error("Couldn't send a test notification. Please try again.");
    } finally {
      setTesting(false);
    }
  }

  const canToggle = state === "on" || state === "off";
  return (
    <div className={cn("flex flex-col gap-3", className)} data-push-state={state}>
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <p id={labelId} className="text-sm font-medium">
            Notifications on this device
          </p>
          <p id={descId} className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
            {DESCRIPTION[state]}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5">
          {busy && <Loader2 className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden />}
          <Switch
            aria-labelledby={labelId}
            aria-describedby={descId}
            checked={state === "on"}
            disabled={!canToggle || busy}
            onCheckedChange={(on) => void (on ? turnOn() : turnOff())}
          />
        </div>
      </div>

      {state === "on" && prefOff && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Push is switched off in your notification preferences, so nothing will be sent until you switch it back on.
        </p>
      )}

      {state === "on" && (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => void test()} disabled={testing}>
            {testing ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> : <BellRing aria-hidden />}
            Send a test notification
          </Button>
        </div>
      )}

      {state === "ios-install" && (
        <ol className="list-decimal space-y-1.5 rounded-lg border bg-muted/40 py-3 pr-3 pl-8 text-xs text-muted-foreground">
          <li>
            Open Team Tracker in Safari and tap <Share className="inline size-3.5 align-[-2px] text-foreground" aria-label="Share" />{" "}
            <span className="text-foreground">Share</span>.
          </li>
          <li>
            Tap <SquarePlus className="inline size-3.5 align-[-2px] text-foreground" aria-hidden />{" "}
            <span className="text-foreground">Add to Home Screen</span>, then Add.
          </li>
          <li>Open Team Tracker from your Home Screen and come back here to turn notifications on.</li>
        </ol>
      )}

      {state === "denied" && (
        <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
          {isIos() ? (
            <>
              To allow them, open the iPhone <span className="text-foreground">Settings</span> app →{" "}
              <span className="text-foreground">Notifications</span> → Team Tracker, turn on Allow Notifications, then come back here.
            </>
          ) : (
            <>
              To allow them, click the icon at the left of the address bar (or open the browser&apos;s site settings), set{" "}
              <span className="text-foreground">Notifications</span> to Allow, then reload this page.
            </>
          )}
        </div>
      )}
    </div>
  );
}
