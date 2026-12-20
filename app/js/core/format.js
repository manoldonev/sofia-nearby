const WAITS_SHOWN = 3;
const ROUGH_ACCURACY_M = 100;
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const LocationErrorCode = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };

export const titleCase = (name) =>
  name.toLowerCase()
    .replace(/(^|[\s.\-"(„])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
    .replace(/(^|\s)([IVX][ivx]*)(?=\s|$)/g, (_, before, numeral) => before + numeral.toUpperCase());

export const roundDistance = (meters) => Math.round(meters / 10) * 10;

export const firstCatchable = (times, now, walkSeconds) => times.find((time) => time >= now + walkSeconds) ?? Infinity;

// The next departures you can still walk to, led by the last one you cannot, shown struck out
// so a bus pulling away is not a surprise.
export function formatWaits(times, now, walkSeconds = 0) {
  const missed = times.filter((time) => time < now + walkSeconds);
  const catchable = times.filter((time) => time >= now + walkSeconds).slice(0, WAITS_SHOWN);
  const shown = [...missed.slice(-1).map((time) => ({ time, missed: true })), ...catchable.map((time) => ({ time, missed: false }))];
  const parts = shown.map(({ time, missed: isMissed }, index) => {
    const minutes = Math.max(0, Math.floor((time - now) / 60));
    return { text: index === 0 && minutes === 0 ? "now" : String(minutes), missed: isMissed };
  });
  return { parts, showMinuteUnit: parts.at(-1)?.text !== "now" };
}

export const formatClock = (epochSeconds) => clock.format(new Date(epochSeconds * 1000));

export const formatMinutes = (seconds) => `${Math.max(0, Math.round(seconds / 60))} min`;

const formatAgeSeconds = (seconds) => (seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

// `positionAgeSeconds` is set only when the fix may no longer be where you are.
// `locationBlocked`: location was refused while an earlier fix is on screen.
export function describeStatus({ updateReady, ...status }) {
  const described = describeLiveStatus(status);
  return updateReady ? { ...described, text: `${described.text} · update on next open` } : described;
}

/** @param {Record<string, any>} status */
function describeLiveStatus({ accuracy, positionAgeSeconds, locationBlocked, feedError, feedAgeSeconds, stale, paused }) {
  const rough = accuracy > ROUGH_ACCURACY_M;
  const oldFix = positionAgeSeconds !== undefined || Boolean(locationBlocked);
  const location = accuracy === undefined ? "Locating…"
    : locationBlocked ? "Location blocked, showing the last fix"
      : positionAgeSeconds !== undefined ? `GPS from ${formatAgeSeconds(positionAgeSeconds)} ago, finding you…`
      : `GPS ${rough ? "rough, " : ""}±${Math.round(accuracy)} m`;
  const age = feedAgeSeconds === undefined ? "" : `${formatAgeSeconds(feedAgeSeconds)} old`;
  if (feedError) {
    const lastUpdate = age ? `, last update ${age}` : "";
    return { text: `${location} · Live data failed (${feedError})${lastUpdate}`, problem: true };
  }
  if (!age) return { text: `${location} · loading live data…`, problem: oldFix };
  if (paused) return { text: `${location} · live data ${age}, paused · tap to update`, problem: oldFix };
  return { text: `${location} · live data ${age}`, problem: stale || oldFix };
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
