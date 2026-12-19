// Destinations: named places from OpenStreetMap plus stop and metro station names, matched
// in Latin or Cyrillic, and the #to= link format.

import { distanceMeters } from "./geo.js";

const SAME_PLACE_M = 400;
const MAX_RESULTS = 8;
// Bulgarian adds the definite article as a suffix: "летището", "стадиона", "ректората".
const ARTICLE_SUFFIXES = ["ta", "to", "te", "at", "yat", "a", "ya"];
const MIN_STEM_LENGTH = 4;
const MAX_LABEL_LENGTH = 40;
// Control and invisible formatting characters, bidi overrides included.
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;

export const cleanLabel = (label) => label.replace(HIDDEN_CHARACTERS, "").trim().slice(0, MAX_LABEL_LENGTH);

// Bulgaria's official streamlined romanization, so "Lozenets" and "Лозенец" meet.
const LATIN = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m",
  н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh",
  щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya",
};

export const romanize = (text) =>
  [...text.toLowerCase().normalize("NFC")].map((char) => LATIN[char] ?? char).join("")
    .normalize("NFD").replace(/\p{M}/gu, "").replace(/tch/g, "ch");

function tokenVariants(token) {
  const stems = ARTICLE_SUFFIXES
    .filter((suffix) => token.endsWith(suffix) && token.length - suffix.length >= MIN_STEM_LENGTH)
    .map((suffix) => token.slice(0, -suffix.length));
  return [token, ...stems];
}

export function buildPlaceIndex({ network, metro, osmPlaces = [] }) {
  const candidates = [
    ...osmPlaces.map(([name, english, lat, lon]) => ({ name, english, lat, lon, landmark: true })),
    ...Object.values(metro?.platforms ?? {}).map((p) => ({ name: p.name, english: p.latin, lat: p.lat, lon: p.lon, metro: true })),
    ...network.stops.map((s) => ({ name: s.name, english: s.latin, lat: s.lat, lon: s.lon, code: s.code })),
  ];
  const places = [];
  const keptByName = new Map();
  for (const candidate of candidates) {
    const sameName = keptByName.get(candidate.name) ?? [];
    if (sameName.some((place) => distanceMeters(place, candidate) < SAME_PLACE_M)) continue;
    const place = { ...candidate, key: `${romanize(candidate.name)} ${romanize(candidate.english ?? "")}` };
    keptByName.set(candidate.name, [...sameName, place]);
    places.push(place);
  }
  return places;
}

export function searchPlaces(index, query, near) {
  const tokens = romanize(query).split(/\s+/).filter(Boolean).map(tokenVariants);
  if (tokens.length === 0) return [];
  const words = (place) => place.key.split(/[\s.\-"„“()]+/);
  const matches = (place, test) => tokens.every((variants) => variants.some((variant) => test(place, variant)));
  const startsWord = (place, variant) => words(place).some((word) => word.startsWith(variant));
  const contains = (place, variant) => place.key.includes(variant);
  const rank = (place) => (place.landmark || place.metro ? 0 : 1) + (matches(place, startsWord) ? 0 : 2);
  return index
    .filter((place) => matches(place, contains))
    .map((place) => ({ place, rank: rank(place), distance: near ? distanceMeters(near, place) : 0 }))
    .sort((a, b) => a.rank - b.rank || a.distance - b.distance)
    .slice(0, MAX_RESULTS)
    .map(({ place }) => place);
}

export function destinationLink({ lat, lon, label }) {
  return `#to=${lat.toFixed(5)},${lon.toFixed(5)},${encodeURIComponent(label)}`;
}

export function parseDestinationLink(hash) {
  const match = /^#to=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(.*))?$/.exec(hash);
  if (!match) return null;
  const [lat, lon] = [Number(match[1]), Number(match[2])];
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  let label = "Pinned place";
  try {
    label = (match[3] && cleanLabel(decodeURIComponent(match[3]))) || label;
  } catch {}
  return { lat, lon, label };
}
