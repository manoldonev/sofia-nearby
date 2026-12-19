import { distanceMeters } from "../app/js/geo.js";
import { stopCode } from "../app/js/model.js";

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

// The trips that call at any stop within the radius of any of the points, whole, so a ride
// from near you can still be followed to the destination.
export function tripsNear(trips, stops, points, radius = AREA_RADIUS_M) {
  const codes = new Set(stops
    .filter((stop) => points.some((point) => distanceMeters(point, stop) <= radius))
    .map((stop) => stop.code));
  return trips.filter((trip) => trip.stopTimes.some(({ stopId }) => codes.has(stopCode(stopId))));
}
