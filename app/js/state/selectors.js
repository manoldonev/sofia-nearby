// The rules of one visit, kept free of the page so they can be tested: how old a fix is, what
// the picker offers, when the feed must be asked again and when polling pauses.
import { distanceMeters } from "../core/geo.js";
import { feedIsStale } from "../core/model.js";
import { parseDestinationLink } from "../core/places.js";
import { roundPoint } from "../core/relay-protocol.js";

export const RADII = [300, 500, 800];
// Moving this far from where the relay was asked fetches again.
export const RELAY_REASK_M = 500;
export const SLOTS = ["Home", "Work"];
// A fix this recent is drawn at once on launch, marked as old, while GPS settles.
export const LAST_FIX_MAX_AGE_S = 15 * 60;
// Location is paused while the page is hidden: an older fix may be somewhere else by now.
export const POSITION_OLD_S = 60;
// Standing near one slot suggests the other as the destination.
const SLOT_NEAR_M = 400;
// With the screen left on and untouched, polling stops; Data Saver stops it sooner.
const IDLE_AFTER_S = 120;
const IDLE_AFTER_SAVE_DATA_S = 45;

export function storedFix(fix, now) {
  const valid = ["lat", "lon", "accuracy", "at"].every((key) => Number.isFinite(fix?.[key]));
  return valid && now - fix.at < LAST_FIX_MAX_AGE_S ? { lat: fix.lat, lon: fix.lon, accuracy: fix.accuracy, at: fix.at } : null;
}

// A live fix is taken as now; only the quick fix, which may come from the system's cache, is
// dated by its own timestamp.
export const fixTime = (timestampMs, cached, now) => (cached ? Math.min(now, timestampMs / 1000) : now);

export const isOldAt = (at, now) => now - at >= POSITION_OLD_S;

// A short gap between fixes is normal for someone standing still; only a fix this old, after a
// return or while location fails, may be somewhere else.
export function positionIsOld({ position, positionOld, locationProblem }, now) {
  return Boolean(position) && Boolean(positionOld || locationProblem) && isOldAt(position.at, now);
}

export const slotPlace = (places, slot) => places.find((place) => place.label.toLowerCase() === slot.toLowerCase());

function suggestedSlot({ destination, position, places }, old) {
  if (destination || !position || old) return null;
  const [home, work] = SLOTS.map((slot) => slotPlace(places, slot));
  if (!home || !work) return null;
  if (distanceMeters(position, home) <= SLOT_NEAR_M) return work.label;
  if (distanceMeters(position, work) <= SLOT_NEAR_M) return home.label;
  return null;
}

// "Save where I am" and the Home/Work suggestion follow the same notion of an old fix.
export function pickerProps(state, now) {
  const old = positionIsOld(state, now);
  return {
    active: state.destination,
    places: state.places,
    recents: state.recents,
    canSaveHere: Boolean(state.position) && !old,
    suggested: suggestedSlot(state, old),
  };
}

export const samePickerProps = (a, b) => Boolean(a && b) && Object.keys(a).every((key) => a[key] === b[key]);

// A relay answer covers one area and one destination; leaving either asks again.
export function needsNewArea({ feedFor, position, destination }) {
  if (!feedFor || !position) return false;
  const to = destination ? roundPoint(destination) : "";
  return to !== feedFor.to || distanceMeters(feedFor.position, position) > RELAY_REASK_M;
}

// After a failed download the next poll retries; asking again at once would loop while offline.
export const reaskAfterFetch = (state) => !state.feedError && needsNewArea(state);

export const isIdle = (lastInteraction, now, saveData) => now - lastInteraction > (saveData ? IDLE_AFTER_SAVE_DATA_S : IDLE_AFTER_S);

// `#to=home` and `#to=work` (the app shortcuts) name a saved slot.
export function destinationFromLink(hash, places) {
  const slot = /^#to=(home|work)$/i.exec(hash);
  if (!slot) return parseDestinationLink(hash);
  const place = slotPlace(places, slot[1]);
  return place && { label: place.label, lat: place.lat, lon: place.lon };
}

export function feedAgeSeconds({ trips, feedTimestamp, fetchedAt }, now) {
  return trips ? Math.max(0, Math.round(now - (feedTimestamp || fetchedAt))) : undefined;
}

export function feedUsable(state, now) {
  const age = feedAgeSeconds(state, now);
  return age !== undefined && !feedIsStale(age);
}

export function liveDataNotice({ fetching, trips, feedError }, paused) {
  if (fetching) return trips ? "Updating live data…" : "Loading arrivals…";
  if (trips && paused) return "Paused to save data. Tap anywhere to update.";
  return trips || feedError ? "Live data unavailable. Showing stops only." : "Loading arrivals…";
}
