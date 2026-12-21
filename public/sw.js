// Fuel offline support: keeps a copy of the app on the phone so it opens with no internet.
// The app itself (page, icons) is cached; /api/* (sync, AI, food search, steps) always goes to the network.
const CACHE = "fuel-app-v1";
const SHELL = ["/", "/manifest.json", "/icon-180.png", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fuel-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function timeout(ms) {
  return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/.netlify/")) return;

  const isPage = req.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html";
  if (isPage) {
    // Newest version when online (so updates still arrive), saved copy when offline or very slow.
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await Promise.race([fetch(req), timeout(4000)]);
        if (res && res.ok) cache.put("/", res.clone());
        return res;
      } catch (err) {
        return (await cache.match("/")) || (await cache.match(req)) || new Response("Fuel is offline and has not been saved on this phone yet. Open it once with internet.", { status: 503, headers: { "content-type": "text/plain" } });
      }
    })());
    return;
  }

  // Icons and other files: use the saved copy right away, refresh it in the background.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response("", { status: 504 });
  })());
});
