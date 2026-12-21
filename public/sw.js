// Môn Connect service worker: installable shell and a safe offline fallback.
// It never caches account pages or API/database responses, and cached pages are
// only shown when offline, alongside the offline notice (spec §1.3).
const VERSION = "mc-shell-v2";
// The folder this worker was served from ("" at a domain's root, "/monconnect" in a subfolder).
const BASE = new URL("./", self.location.href).pathname.replace(/\/$/, "");
const OFFLINE_PAGES = { en: `${BASE}/en/offline/`, cy: `${BASE}/cy/offline/` };
const PRECACHE = [OFFLINE_PAGES.en, OFFLINE_PAGES.cy, `${BASE}/icon.svg`, `${BASE}/manifest.webmanifest`];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (path.includes("/account/") || path.includes("/admin/")) return;

  if (request.mode === "navigate") {
    const locale = path.startsWith("/cy") ? "cy" : "en";
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_PAGES[locale])));
    return;
  }

  // Build assets are content-hashed, so cache-first is safe for them.
  if (path.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) => hit || fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return res;
        }),
      ),
    );
  }
});
