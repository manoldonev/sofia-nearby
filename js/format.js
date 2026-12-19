const WAITS_SHOWN = 3;
const LocationErrorCode = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };

export const titleCase = (name) =>
  name.toLowerCase().replace(/(^|[\s.\-"(„])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());

export const roundDistance = (meters) => Math.round(meters / 10) * 10;

export function formatWaits(times, now) {
  const minutes = times.slice(0, WAITS_SHOWN).map((time) => Math.max(0, Math.floor((time - now) / 60)));
  const parts = minutes.map((minute, index) => (index === 0 && minute === 0 ? "now" : String(minute)));
  return { text: parts.join(" · "), showMinuteUnit: parts.at(-1) !== "now" };
}

export const formatAgeSeconds = (seconds) => (seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

export function describeStatus({ accuracy, feedError, feedAgeSeconds, stale }) {
  const location = accuracy === undefined ? "Locating…" : `GPS ±${Math.round(accuracy)} m`;
  const age = feedAgeSeconds === undefined ? "" : `${formatAgeSeconds(feedAgeSeconds)} old`;
  if (feedError) {
    const lastUpdate = age ? `, last update ${age}` : "";
    return { text: `${location} · Live data failed (${feedError})${lastUpdate}`, problem: true };
  }
  if (!age) return { text: `${location} · loading live data…`, problem: false };
  return { text: `${location} · live data ${age}`, problem: stale };
}

// `code` is a GeolocationPositionError code, or undefined when the browser has no geolocation.
export function describeLocationError(code) {
  switch (code) {
    case undefined: return "This browser cannot share your location.";
    case LocationErrorCode.PERMISSION_DENIED: return "Location is blocked for this site. Allow it in the browser's site settings, then reload.";
    case LocationErrorCode.TIMEOUT: return "Still looking for your location…";
    default: return "Your location is unavailable right now. Check that location is on for this device.";
  }
}
