import { distanceMeters } from "../app/js/core/geo.js";
import { stopCode } from "../app/js/core/model.js";
import { AREA_RADIUS_M } from "../app/js/core/relay-protocol.js";

// The trips that call at any stop within the radius of any of the points, whole, so a ride
// from near you can still be followed to the destination.
export function tripsNear(trips, stops, points, radius = AREA_RADIUS_M) {
  const codes = new Set(stops
    .filter((stop) => points.some((point) => distanceMeters(point, stop) <= radius))
    .map((stop) => stop.code));
  return trips.filter((trip) => trip.stopTimes.some(({ stopId }) => codes.has(stopCode(stopId))));
}
