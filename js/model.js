import { compassPoint, offsetMeters } from "./geo.js";

// Bus (A), trolleybus (TB) and tram (TM) platforms of one stop share a numeric code.
const STOP_ID_PREFIX = /^[A-Z]+/i;
const ARRIVAL_GRACE_S = 30;
const STALE_FEED_S = 300;
const FALLBACK_STOP_COUNT = 3;
const UNKNOWN_ROUTE = { color: "666666", textColor: "FFFFFF", kind: "" };
// A time further than this from now is broken data and is treated as unknown.
const PLAUSIBLE_S = 24 * 3600;

export const stopCode = (stopId) => stopId.replace(STOP_ID_PREFIX, "");

export const feedIsStale = (ageSeconds) => ageSeconds > STALE_FEED_S;

export function indexNetwork({ asOf, stops, routes }) {
  return { asOf, stops, routes, stopNames: new Map(stops.map((stop) => [stop.code, stop.name])) };
}

const plausible = (time, now) => Math.abs(time - now) <= PLAUSIBLE_S;

export function withStopCodes(trips, now) {
  return trips.map(({ routeId, stopTimes }) => ({
    routeId,
    stops: stopTimes.map(({ stopId, time }) => ({ code: stopCode(stopId), time: plausible(time, now) ? time : 0 })),
  }));
}

// Each returned stop gains `offset` (meters east and north of the position), `distance`
// in meters and `direction` as a compass point.
export function nearbyStops(stops, position, radius) {
  const ranked = stops
    .map((stop) => {
      const offset = offsetMeters(position, stop);
      return { ...stop, offset, distance: Math.hypot(offset.east, offset.north), direction: compassPoint(offset) };
    })
    .sort((a, b) => a.distance - b.distance);
  const inside = ranked.filter((stop) => stop.distance <= radius);
  return inside.length > 0
    ? { stops: inside, widened: false }
    : { stops: ranked.slice(0, FALLBACK_STOP_COUNT), widened: true };
}

export function departures(trips, codes, stopNames, { now, horizon }) {
  const linesByStop = new Map(codes.map((code) => [code, new Map()]));
  for (const { routeId, stops } of trips) {
    // Nobody boards at the terminus, so its arrivals are not departures.
    stops.slice(0, -1).forEach(({ code, time }, index) => {
      const lines = linesByStop.get(code);
      if (!lines || !time || time < now - ARRIVAL_GRACE_S || time > now + horizon) return;
      const destination = destinationName(stops, index, stopNames);
      const key = `${routeId}>${destination}`;
      if (!lines.has(key)) lines.set(key, { routeId, destination, times: [] });
      lines.get(key).times.push(time);
    });
  }
  return new Map([...linesByStop].map(([code, lines]) => [code, byFirstDeparture([...lines.values()])]));
}

// The last stop with a known name other than this one: a loop trip ends where it starts,
// and naming the stop you stand at as the destination says nothing.
export function destinationName(stops, index, stopNames) {
  const here = stopNames.get(stops[index].code);
  for (let i = stops.length - 1; i > index; i--) {
    const name = stopNames.get(stops[i].code);
    if (name && name !== here) return name;
  }
  return "";
}

function byFirstDeparture(lines) {
  return lines
    .map((line) => ({ ...line, times: line.times.toSorted((a, b) => a - b) }))
    .sort((a, b) => a.times[0] - b.times[0]);
}

// Paired platforms on opposite sides of a street usually share a name, so the next stop
// with a different name is what tells them apart.
export function directions(trips, codes, stopNames, limit = 2) {
  const tallies = new Map(codes.map((code) => [code, new Map()]));
  for (const { stops } of trips) {
    stops.forEach(({ code }, index) => {
      const tally = tallies.get(code);
      const next = tally && nextOtherName(stops, index, stopNames);
      if (next) tally.set(next, (tally.get(next) ?? 0) + 1);
    });
  }
  return new Map(
    [...tallies].map(([code, tally]) => [
      code,
      [...tally].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([name]) => name),
    ]),
  );
}

export function nextOtherName(stops, index, stopNames) {
  const here = stopNames.get(stops[index].code);
  for (let i = index + 1; i < stops.length; i++) {
    const name = stopNames.get(stops[i].code);
    if (name && name !== here) return name;
  }
  return undefined;
}

export const resolveRoute = (routes, routeId) => ({ name: routeId, ...UNKNOWN_ROUTE, ...routes[routeId] });

// `trips` is null until a usable feed exists; until then no stop counts as quiet.
export function stopBoard({ network, trips, position, radius, now, horizon }) {
  const { stops, widened } = nearbyStops(network.stops, position, radius);
  const codes = stops.map((stop) => stop.code);
  const linesByStop = departures(trips ?? [], codes, network.stopNames, { now, horizon });
  const towardsByStop = directions(trips ?? [], codes, network.stopNames);

  const cards = [];
  const quiet = [];
  for (const stop of stops) {
    const lines = linesByStop.get(stop.code);
    if (trips && lines.length === 0) {
      quiet.push(stop);
      continue;
    }
    cards.push({
      stop,
      towards: towardsByStop.get(stop.code),
      lines: lines.map((line) => ({ ...line, route: resolveRoute(network.routes, line.routeId) })),
    });
  }
  return { cards, quiet, widened };
}

// The relay's answer, checked before use: anything else falls back to the official feed.
const RELAY_MAX_TRIPS = 3000;
const RELAY_MAX_STOPS_PER_TRIP = 200;
const isShortText = (value) => typeof value === "string" && value.length <= 24;

// The official feed leaves `routeId` empty on a trip without one; a stop always has an id.
export function isRelayFeed(body, now) {
  return Number.isFinite(body?.timestamp) && plausible(body.timestamp, now)
    && Array.isArray(body.trips) && body.trips.length <= RELAY_MAX_TRIPS
    && body.trips.every((trip) => isShortText(trip?.routeId)
      && Array.isArray(trip.stopTimes) && trip.stopTimes.length <= RELAY_MAX_STOPS_PER_TRIP
      && trip.stopTimes.every((call) => isShortText(call?.stopId) && call.stopId.length > 0 && Number.isFinite(call.time)));
}
