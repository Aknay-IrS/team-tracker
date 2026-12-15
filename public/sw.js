/*
 * Team Tracker service worker (scope "/").
 *
 * - Push: shows the notification sent by lib/push/send.ts ({ title, body, url, tag }).
 * - Notification click: focuses an open Team Tracker window or opens the link
 *   (same-origin paths only).
 * - Offline: when a page navigation fails because the device is offline, shows
 *   /offline.html. Nothing else is cached: no pages, no API responses, no user data.
 *
 * Bump VERSION when this file or the precached files change.
 */
const VERSION = "v1";
const CACHE = `tt-static-${VERSION}`;
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/icons/icon-192.png", "/icons/badge-96.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("tt-static-") && k !== CACHE).map((k) => caches.delete(k)));
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {}
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate" || req.method !== "GET") return; // everything else goes straight to the network
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        if (preloaded) return preloaded;
        return await fetch(req);
      } catch {
        const cached = await caches.match(OFFLINE_URL, { cacheName: CACHE });
        return cached || new Response("You're offline.", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
    })(),
  );
});

/** Only paths on this site; anything else falls back to the inbox. */
function safeUrl(raw) {
  try {
    const url = new URL(typeof raw === "string" && raw ? raw : "/inbox", self.location.origin);
    if (url.origin !== self.location.origin) return new URL("/inbox", self.location.origin).href;
    return url.href;
  } catch {
    return new URL("/inbox", self.location.origin).href;
  }
}

self.addEventListener("push", (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof msg.title === "string" && msg.title ? msg.title.slice(0, 120) : "Team Tracker";
  const options = {
    body: typeof msg.body === "string" ? msg.body.slice(0, 400) : "",
    // Workspace app icon (Admin → Branding) when the payload names one; same-origin path only.
    icon: typeof msg.icon === "string" && /^\/api\/brand\/icon\?[a-z0-9=&]+$/.test(msg.icon) ? msg.icon : "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    data: { url: safeUrl(msg.url) },
  };
  if (typeof msg.tag === "string" && msg.tag) {
    options.tag = msg.tag.slice(0, 64);
    options.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = windows.filter((c) => new URL(c.url).origin === self.location.origin);
      const exact = same.find((c) => c.url === target);
      if (exact) return exact.focus();
      const client = same.find((c) => c.focused) || same[0];
      if (client) {
        try {
          const navigated = await client.navigate(target);
          if (navigated) return navigated.focus();
        } catch {}
      }
      return self.clients.openWindow(target);
    })(),
  );
});
