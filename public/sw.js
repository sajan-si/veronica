const CACHE_NAME = "veronica-shell-v5-1";
const STATIC_ASSETS = ["/offline.html", "/offline-store.mjs", "/offline-reader.mjs", "/manifest.webmanifest", "/veronica-brand.png", "/icon.svg", "/flan-worker.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("veronica-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin === "https://cdn.jsdelivr.net" &&
      url.pathname.startsWith("/npm/@xenova/transformers@2.17.2/dist/")) {
    event.respondWith((async () => {
      const cache = await caches.open("veronica-flan-runtime-v1");
      const saved = await cache.match(event.request);
      if (saved) return saved;
      const response = await fetch(event.request);
      if (response.ok) await cache.put(event.request, response.clone());
      return response;
    })());
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("/offline.html")));
  } else if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request)));
  }
  // No authenticated pages, profile data or analysis requests enter CacheStorage.
});