// Hello Anglesey service worker: installable app shell and a safe offline fallback (spec §1.3).
// - Public pages without a query string are saved as they're visited (newest 25) and shown only
//   when the network fails, with a "saved earlier" marker the page turns into a visible notice.
// - The defibrillator map asks to be kept with its files, so it opens with no signal, and is not
//   dropped to make room for newer pages.
// - Account, admin, Puffin Pass check/scanner pages, query-string pages and every database or
//   API response are never cached, so nothing personal or live is ever shown from memory.
const VERSION = "mc-shell-v3";
const PAGES = "mc-pages-v1";
const MAX_PAGES = 25;
// The folder this worker was served from ("" at a domain's root, "/crm/MonConnect" in a subfolder).
const BASE = new URL("./", self.location.href).pathname.replace(/\/$/, "");
const OFFLINE_PAGES = { en: `${BASE}/en/offline/`, cy: `${BASE}/cy/offline/` };
const PRECACHE = [
  OFFLINE_PAGES.en,
  OFFLINE_PAGES.cy,
  `${BASE}/icon.svg`,
  `${BASE}/icons/icon-192.png`,
  `${BASE}/manifest.webmanifest`,
];
const KEEP = /\/(en|cy)\/defibrillators\/$/;
const PRIVATE = /\/(account|admin|pass)\//;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Keeps a copy of a public page, stamped with when it was saved. */
async function savePage(request, response) {
  const html = await response.text();
  const headers = new Headers(response.headers);
  headers.set("x-mc-saved", new Date().toISOString());
  const cache = await caches.open(PAGES);
  await cache.put(request, new Response(html, { status: 200, headers }));
  const keys = (await cache.keys()).filter((k) => !KEEP.test(new URL(k.url).pathname));
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_PAGES))) await cache.delete(old);
}

/** A saved page, marked so the page shows it was saved earlier (OfflineNotice reads the marker). */
async function savedPage(request) {
  const hit = await caches.match(request, { cacheName: PAGES });
  if (!hit) return undefined;
  const saved = hit.headers.get("x-mc-saved") || "";
  const html = (await hit.text()).replace(
    "<head>",
    `<head><meta name="mc-saved" content="${saved.replace(/[^0-9TZ:.-]/g, "")}">`,
  );
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}

/** Saves the defibrillator page and the build files it loaded before this worker was in charge. */
async function keepPage(page, assets) {
  const cache = await caches.open(VERSION);
  await Promise.all(assets.map(async (url) => (await cache.match(url)) || cache.add(url)));
  const response = await fetch(page);
  if (response.ok && response.type === "basic") await savePage(page, response);
}

self.addEventListener("message", (event) => {
  const { type, page, assets } = event.data || {};
  if (type !== "keep-page" || !Array.isArray(assets)) return;
  const here = self.location.origin + BASE;
  if (!String(page).startsWith(`${here}/`) || !KEEP.test(new URL(page).pathname)) return;
  const files = assets.filter((url) => String(url).startsWith(`${here}/_next/static/`));
  event.waitUntil(keepPage(page, files).catch(() => undefined));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;

  if (request.mode === "navigate") {
    const locale = path.startsWith("/cy") ? "cy" : "en";
    const cacheable = !PRIVATE.test(path) && !url.search && /^\/(en|cy)\//.test(path) && !path.includes("/offline/");
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (cacheable && response.ok && response.type === "basic") {
            event.waitUntil(savePage(request, response.clone()).catch(() => undefined));
          }
          return response;
        })
        .catch(async () => (cacheable && (await savedPage(request))) || caches.match(OFFLINE_PAGES[locale])),
    );
    return;
  }

  if (PRIVATE.test(path)) return;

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
