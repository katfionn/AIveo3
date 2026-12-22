/* AIVeo3 Studio PWA Service Worker v2.3.2 — App Shell Precache, Thumbnail Cache-First LRU & Offline Fallback */

const SW_VERSION = "aiveo3-v2.3.2";
const SHELL_CACHE = `${SW_VERSION}-shell`;
const THUMB_CACHE = `${SW_VERSION}-thumbs`;
const MAX_THUMB_ENTRIES = 160;

const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/styles/glass-theme.css?v=2.3.2",
  "/js/glass-ui.js?v=2.3.2",
  "/js/raytrace.js?v=2.3.2",
  "/js/api.js?v=2.3.2",
  "/js/studio.js?v=2.3.2",
  "/js/admin.js?v=2.3.2",
  "/js/main.js?v=2.3.2",
  "/assets/logo.png",
  "/assets/icons/icon-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => !k.startsWith(SW_VERSION))
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length > maxItems) {
    const excess = keys.slice(0, keys.length - maxItems);
    await Promise.all(excess.map((req) => cache.delete(req)));
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1. Programmatic WebP thumbnails: Cache-First for instant mobile/desktop waterfall rendering
  if (url.pathname.startsWith("/api/media/") && url.pathname.endsWith("/thumb")) {
    event.respondWith(
      caches.open(THUMB_CACHE).then(async (cache) => {
        const cacheKey = new Request(url.origin + url.pathname);
        const cached = await cache.match(cacheKey);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh.ok) {
          cache.put(cacheKey, fresh.clone());
          trimCache(THUMB_CACHE, MAX_THUMB_ENTRIES);
        }
        return fresh;
      })
    );
    return;
  }

  // 2. Dynamic APIs & full video/image streams: Network-Only (never stale)
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // 3. Navigation requests: Network-First with App Shell fallback for offline support
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match("/");
        if (cached) return cached;
        return new Response(
          "<!doctype html><html lang='zh-CN'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>AIVeo3 离线</title><body style='background:#060913;color:#e1e2ec;font-family:sans-serif;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px;'><div><h2>当前处于离线状态</h2><p style='color:#94a3b8;margin-top:8px;'>请检查网络连接后刷新恢复 AIVeo3 Studio。</p></div></body></html>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      })
    );
    return;
  }

  // 4. Static assets (CSS/JS/Icons): Stale-While-Revalidate
  event.respondWith(
    caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      const networkPromise = fetch(req)
        .then((resp) => {
          if (resp.ok) cache.put(req, resp.clone());
          return resp;
        })
        .catch(() => cached);
      return cached || networkPromise;
    })
  );
});
