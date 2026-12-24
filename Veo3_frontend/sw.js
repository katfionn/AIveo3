const CACHE_NAME = "aiveo3-shell-v2.6.7";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/styles/obsidian-tokens.css?v=2.6.7",
  "/styles/glass-theme.css?v=2.6.7",
  "/styles/v250-polish.css?v=2.6.7",
  "/js/icons.js?v=2.6.7",
  "/js/glass-ui.js?v=2.6.7",
  "/js/raytrace.js?v=2.6.7",
  "/js/api.js?v=2.6.7",
  "/js/studio.js?v=2.6.7",
  "/js/admin.js?v=2.6.7",
  "/js/main.js?v=2.6.7",
  "/assets/logo.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Never cache API calls or media streams
  if (url.pathname.startsWith("/api/")) return;

  // Network-first for HTML & app shell so updates apply immediately
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("/")))
  );
});
