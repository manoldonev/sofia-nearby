// Addresses, storage keys and timings of the app.

// Compressed and cut to the trips near you and your destination; the official feed is the
// fallback. Its address is also in the page's CSP.
export const RELAY_URL = "https://sofia-nearby-feed.manol-donev.workers.dev";
export const DataUrl = { NETWORK: "data/network.json", METRO: "data/metro.json", PLACES: "data/places.json", STREETS: "data/streets" };
export const DEFAULT_RADIUS = 500;
// The origin is shared with every other GitHub Pages site of the account, so keys are prefixed.
export const StorageKey = { RADIUS: "sofia-nearby:radius", PLACES: "sofia-nearby:places", RECENTS: "sofia-nearby:recentDestinations", LAST_FIX: "sofia-nearby:lastFix", INSTALL_HINT_DISMISSED: "sofia-nearby:installHintDismissed" };
export const MAX_PLACES = 6;
export const MAX_RECENTS = 3;
export const FEED_REFRESH_MS = 30_000;
export const FEED_TIMEOUT_MS = 15_000;
export const CLOCK_TICK_MS = 10_000;
export const HORIZON_S = 3600;
export const FEED_MIN_AGE_ON_RETURN_S = 20;
