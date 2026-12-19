// Network first, so a fresh copy wins. Only the page itself falls back to the cache after a
// short wait: modules and data come all from the network or, offline, all from the cache, so
// one load never mixes files from two deploys. The live feed is cross-origin and never touched.
const CACHE = "sofia-nearby";
const PAGE_WAIT_MS = 3000;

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
  const answer = request.mode === "navigate"
    ? Promise.race([network, new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS)).then(cached).then((page) => page ?? network)])
    : network;
  event.respondWith(answer.catch(async () => (await cached()) ?? Response.error()));
});
