// Network first, so a fresh copy wins; when the network is slow or gone, the cached copy
// opens the app. The live feed is cross-origin and never touched.
const CACHE = "sofia-nearby";
const NETWORK_WAIT_MS = 3000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const network = fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
    }
    return response;
  });
  const cached = () => caches.match(request, { ignoreSearch: true });
  const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS)).then(cached);
  event.respondWith(
    Promise.race([network, slow.then((copy) => copy ?? network)])
      .catch(async () => (await cached()) ?? Response.error()),
  );
});
