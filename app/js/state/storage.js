import { cleanLabel } from "../core/places.js";

// Storage throws when the browser blocks it; settings then last only for this visit.
export function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const isPlace = (value) => typeof value?.label === "string" && Number.isFinite(value.lat) && Number.isFinite(value.lon);

export function readStoredPlaces(key) {
  const value = readStored(key, []);
  if (!Array.isArray(value)) return [];
  return value.filter(isPlace).map(({ label, lat, lon }) => ({ label: cleanLabel(label), lat, lon })).filter((place) => place.label);
}
