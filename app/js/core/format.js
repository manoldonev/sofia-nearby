const WAITS_SHOWN = 3;
const ROUGH_ACCURACY_M = 100;
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Sofia", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const LocationErrorCode = { PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 };

// Abbreviations stay in capitals: any word with no vowel and no closing period (НДК, ДКЦ), and
// these, which have one.
const ACRONYMS = new Set(["СУ", "ОУ", "СОУ", "УМБАЛ", "МБАЛ", "БАН", "НСА", "ВМА", "УНСС", "НБУ", "ЛТУ", "УАСГ", "МГУ", "ВТУ", "ТЕЦ", "ОДЗ", "АГ"]);
const isAcronym = (word) => ACRONYMS.has(word) || (word.length >= 2 && /^[БВГДЖЗЙКЛМНПРСТФХЦЧШЩЬ]+$/.test(word));

export const titleCase = (name) =>
  name.toLowerCase()
    .replace(/(^|[\s.\-"(„])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())
    .replace(/(^|\s)([IVX][ivx]*)(?=\s|$)/g, (_, before, numeral) => before + numeral.toUpperCase())
    .replace(/(?<![А-Яа-я])[А-Яа-я]+(?![А-Яа-я.])/g, (word) => (isAcronym(word.toUpperCase()) ? word.toUpperCase() : word));

export const roundDistance = (meters) => Math.round(meters / 10) * 10;

export const firstCatchable = (times, now, walkSeconds) => times.find((time) => time >= now + walkSeconds) ?? Infinity;

// The next departures you can still walk to. One you cannot reach is left out: shown beside
// the others, even struck out, it reads as the next one to weak eyes.
export function formatWaits(times, now, walkSeconds = 0) {
  const catchable = times.filter((time) => time >= now + walkSeconds).slice(0, WAITS_SHOWN);
  const parts = catchable.map((time, index) => {
    const minutes = Math.max(0, Math.floor((time - now) / 60));
    return { text: index === 0 && minutes === 0 ? "now" : String(minutes) };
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
  // A good fix goes unsaid; only a location worth doubting takes room in the line.
  const location = accuracy === undefined ? "Locating…"
    : locationBlocked ? "Location blocked, showing the last fix"
      : positionAgeSeconds !== undefined ? `GPS from ${formatAgeSeconds(positionAgeSeconds)} ago, finding you…`
      : rough ? `GPS rough (±${Math.round(accuracy)} m)` : "";
  const lead = location ? `${location} · ` : "";
  const age = feedAgeSeconds === undefined ? "" : `${formatAgeSeconds(feedAgeSeconds)} ago`;
  if (feedError) {
    const lastUpdate = age ? `, last update ${age}` : "";
    return { text: `${lead}Live data failed (${feedError})${lastUpdate}`, problem: true };
  }
  if (!age) return { text: `${lead}Loading live data…`, problem: oldFix };
  if (paused) return { text: `${lead}Updated ${age}, paused`, problem: oldFix };
  return { text: `${lead}Updated ${age}`, problem: stale || oldFix };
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
