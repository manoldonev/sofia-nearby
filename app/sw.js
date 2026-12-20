// shell:start (written by tools/sync-shell.mjs; run it after changing a file of the shell)
const VERSION = "c6acfa5f62bd";
const TILES_VERSION = "fc278627e1af";
const SHELL = [
  "./",
  "app.css",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "data/network.json",
  "data/metro.json",
  "data/places.json",
  "js/config.js",
  "js/core/color.js",
  "js/core/format.js",
  "js/core/geo.js",
  "js/core/gtfs-realtime.js",
  "js/core/metro.js",
  "js/core/model.js",
  "js/core/places.js",
  "js/core/relay-protocol.js",
  "js/core/tiles.js",
  "js/core/toward.js",
  "js/effects/data.js",
  "js/effects/feed.js",
  "js/effects/http.js",
  "js/effects/location.js",
  "js/effects/streets.js",
  "js/effects/updates.js",
  "js/main.js",
  "js/state/selectors.js",
  "js/state/storage.js",
  "js/state/store.js",
  "js/ui/board.js",
  "js/ui/dom.js",
  "js/ui/install.js",
  "js/ui/options.js",
  "js/ui/parts.js",
  "js/ui/patch.js",
  "js/ui/picker.js",
  "js/ui/sketch/layout.js",
  "js/ui/sketch/map-layer.js",
  "js/ui/sketch/sketch.js",
  "js/ui/stop-card.js"
];
// shell:end

// The shell (page, styles, modules, stop and place data) is stored at install and served from
// the cache, so the app opens offline and one load never mixes two deploys. A new version
// waits until the page asks for it, which it does once it is hidden. Street tiles are cached as
// they are drawn. The live feed is cross-origin and never touched.
const PREFIX = "sofia-nearby";
const SHELL_CACHE = `${PREFIX}-shell-${VERSION}`;
const TILES_CACHE = `${PREFIX}-tiles-${TILES_VERSION}`;
// The cache of the network-first worker this one replaces.
const LEGACY_CACHE = PREFIX;
const MAX_TILES = 300;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await cache.addAll(SHELL.map((path) => new Request(path, { cache: "reload" })));
    // Pages under the old worker load everything from the network and cannot ask to update.
    if (await caches.has(LEGACY_CACHE)) await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  // The origin is shared with other GitHub Pages sites, so only this app's caches are pruned.
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, TILES_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(PREFIX) && !keep.has(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

const scope = new URL(self.registration.scope);
const shellUrls = new Set(SHELL.map((path) => new URL(path, scope).href));

async function fromShell(request, key = request) {
  return (await caches.match(key, { cacheName: SHELL_CACHE, ignoreSearch: true })) ?? fetch(request);
}

async function fromTiles(request, event) {
  const cache = await caches.open(TILES_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    event.waitUntil((async () => {
      await cache.put(request, copy);
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map((key) => cache.delete(key)));
    })());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== scope.origin) return;
  if (request.mode === "navigate") event.respondWith(fromShell(request, scope.href));
  else if (shellUrls.has(url.origin + url.pathname)) event.respondWith(fromShell(request));
  else if (url.pathname.startsWith(`${scope.pathname}data/streets/`)) event.respondWith(fromTiles(request, event));
});
