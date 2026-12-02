const CACHE_NAME = "cassacafe-v1.3.6-pwa4";

const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./owner.html",
  "./worker.html",
  "./super-admin.html",
  "./manifest.json",
  "./manifest-owner.json?v=1.3.6",
  "./manifest-worker.json?v=1.3.6",
  "./icon.svg",
  "./icon-180.png",
  "./icon-192.png",
  "./icon-512.png",
  "./core/pwa.js?v=1.3.6",
  "./core/styles.css?v=1.3.6",
  "./core/supabase.js?v=1.3.6",
  "./core/finance.js?v=1.3.6",
  "./core/cafe-setup.js?v=1.3.6",
  "./core/shift-board.js?v=1.3.6",
  "./core/owner-app.js?v=1.3.6",
  "./core/worker-app.js?v=1.3.6",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.allSettled(
          STATIC_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: "reload" }))
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached =
          (await caches.match(req)) ||
          (await caches.match(req, { ignoreSearch: true }));
        if (cached) return cached;
        return new Response("Offline", { status: 503, statusText: "Offline" });
      })
  );
});
