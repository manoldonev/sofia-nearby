import { distanceMeters } from "../app/js/core/geo.js";
import { stopCode } from "../app/js/core/model.js";
import { AREA_RADIUS_M } from "../app/js/core/relay-protocol.js";

const areaCodes = (stops, points, radius) => new Set(stops
  .filter((stop) => points.some((point) => distanceMeters(point, stop) <= radius))
  .map((stop) => stop.code));

// A trip cut to the calls the app reads: those at the `keep` stops, the next stop with another
// name after each (a stop's direction), and the last stop with a name plus the last one named
// otherwise (the trip's destination, seen from any stop). `names` maps stop codes to names.
export function trimTrip(trip, keep, names) {
  const { stopTimes } = trip;
  const codes = stopTimes.map(({ stopId }) => stopCode(stopId));
  const named = codes.map((code) => names.get(code));
  const kept = new Uint8Array(stopTimes.length);
  for (let index = 0; index < codes.length; index++) {
    if (!keep.has(codes[index])) continue;
    kept[index] = 1;
    for (let later = index + 1; later < codes.length; later++) {
      if (named[later] && named[later] !== named[index]) {
        kept[later] = 1;
        break;
      }
    }
  }
  let last = named.length - 1;
  while (last >= 0 && !named[last]) last--;
  if (last >= 0) {
    kept[last] = 1;
    for (let earlier = last - 1; earlier >= 0; earlier--) {
      if (named[earlier] && named[earlier] !== named[last]) {
        kept[earlier] = 1;
        break;
      }
    }
  }
  kept[stopTimes.length - 1] = 1;
  return { ...trip, stopTimes: stopTimes.filter((_, index) => kept[index]) };
}

// The trips that call within the radius of any of the points, each cut to its calls near them or
// at a change to the metro.
export function tripsFor(trips, stops, names, points, transferCodes, radius = AREA_RADIUS_M) {
  const near = areaCodes(stops, points, radius);
  const keep = new Set([...near, ...transferCodes]);
  return trips
    .filter((trip) => trip.stopTimes.some(({ stopId }) => near.has(stopCode(stopId))))
    .map((trip) => trimTrip(trip, keep, names));
}
