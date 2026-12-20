// What the app and the relay agree on: where the official feed is, how a point is sent, how far
// one answer reaches and what an answer may hold. The two are deployed separately.
import { isPlausibleTime } from "./model.js";

export const FEED_URL = "https://gtfs.sofiatraffic.bg/api/v1/trip-updates";
// Positions are sent to the relay rounded to 0.01° (about 1 km).
export const ROUND_DIGITS = 2;

export const roundPoint = ({ lat, lon }) => `${lat.toFixed(ROUND_DIGITS)},${lon.toFixed(ROUND_DIGITS)}`;

// Covers the app's widest walk to a stop, the distance it moves before asking again and the
// error of a position rounded to 0.01°; tests/session.test.js holds the sum.
export const AREA_RADIUS_M = 2000;

// "42.70,23.32" -> { lat, lon }, or null when it is not a point near Sofia.
export function parsePoint(text) {
  const match = /^(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(text ?? "");
  if (!match) return null;
  const [lat, lon] = [Number(match[1]), Number(match[2])];
  return Math.abs(lat - 42.7) < 1 && Math.abs(lon - 23.3) < 1 ? { lat, lon } : null;
}

// The relay's answer, checked before use: anything else falls back to the official feed.
const RELAY_MAX_TRIPS = 3000;
const RELAY_MAX_STOPS_PER_TRIP = 200;
const isShortText = (value) => typeof value === "string" && value.length <= 24;

// The official feed leaves `routeId` empty on a trip without one; a stop always has an id.
export function isRelayFeed(body, now) {
  return Number.isFinite(body?.timestamp) && isPlausibleTime(body.timestamp, now)
    && Array.isArray(body.trips) && body.trips.length <= RELAY_MAX_TRIPS
    && body.trips.every((trip) => isShortText(trip?.routeId)
      && Array.isArray(trip.stopTimes) && trip.stopTimes.length <= RELAY_MAX_STOPS_PER_TRIP
      && trip.stopTimes.every((call) => isShortText(call?.stopId) && call.stopId.length > 0 && Number.isFinite(call.time)));
}
