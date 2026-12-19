// Network first, so a fresh copy wins. The page falls back to the cache after a short wait,
// and a page served from the cache takes its modules and data from the cache too: one load
// never mixes files from two deploys. The live feed is cross-origin and never touched.
const CACHE = "sofia-nearby";
const PAGE_WAIT_MS = 3000;
// Lost when the worker stops; the load then goes network-first, which is still consistent.
const cacheServedClients = new Set();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  let copy = null;
  const network = fetch(request).then((response) => {
    if (response.ok) copy = response.clone();
    return response;
  });
  // Registered now, so a response that arrives after the cached page was served still refreshes the cache.
  event.waitUntil(network.then(() => copy && caches.open(CACHE).then((cache) => cache.put(request, copy))).catch(() => {}));
  const cached = () => caches.match(request, { ignoreSearch: true });
  let answer = network;
  if (request.mode === "navigate") {
    const fromCache = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS)).then(cached).then((page) => {
      if (!page) return network;
      cacheServedClients.add(event.resultingClientId);
      return page;
    });
    answer = Promise.race([network, fromCache]);
  } else if (cacheServedClients.has(event.clientId)) {
    answer = cached().then((copy) => copy ?? network);
  }
  event.respondWith(answer.catch(async () => (await cached()) ?? Response.error()));
});
