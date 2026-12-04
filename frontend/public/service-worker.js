const CACHE_NAME = "tmii-offline-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const manifestResponse = await fetch("/manifest.json");
      if (!manifestResponse.ok) throw new Error("Unable to load the production asset manifest.");
      const manifest = await manifestResponse.json();
      const assets = Object.values(manifest).flatMap((entry) => [
        entry.file,
        ...(entry.css || []),
        ...(entry.assets || []),
      ]);
      await cache.addAll(["/", "/index.html", ...new Set(assets.map((asset) => `/${asset}`))]);
    })(),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("tmii-offline-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          const appShell = await caches.match("/index.html");
          if (appShell) return appShell;
        }
        return new Response("Offline: halaman belum tersimpan di perangkat ini.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
  );
});
