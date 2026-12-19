// Ranks the ways to reach a rough destination from here: live direct bus, tram and trolley
// trips; scheduled metro trips; a live surface trip with one change onto the metro; and
// walking all the way. It is not a general route planner.

import { distanceMeters, walkSeconds } from "./geo.js";
import { nextMetroTrip, serviceDays } from "./metro.js";
import { destinationName, nextOtherName, resolveRoute } from "./model.js";

const DESTINATION_RADIUS_M = 800;
const METRO_ORIGIN_RADIUS_M = 1200;
const TRANSFER_RADIUS_M = 300;
const METRO_ACCESS_S = 120;
const WALK_ONLY_MAX_M = 4000;
const HURRY_SLACK_S = 120;
const MAX_OPTIONS = 6;

function walksWithin(stops, point, radius) {
  const walks = new Map();
  for (const stop of stops) {
    const meters = distanceMeters(point, stop);
    if (meters <= radius) walks.set(stop.code, walkSeconds(meters));
  }
  return walks;
}

function accessWalk(platform, point) {
  const doors = platform.entrances.length > 0 ? platform.entrances : [[platform.lat, platform.lon]];
  const meters = Math.min(...doors.map(([lat, lon]) => distanceMeters(point, { lat, lon })));
  return { meters, seconds: walkSeconds(meters) + METRO_ACCESS_S };
}

function platformsWithin(metro, point, radius) {
  const walks = new Map();
  for (const [id, platform] of Object.entries(metro.platforms)) {
    const { meters, seconds } = accessWalk(platform, point);
    if (meters <= radius) walks.set(id, seconds);
  }
  return walks;
}

const hubCache = new WeakMap();

// Surface stops a short walk from a metro platform, with that walk. Computed once per data load.
function transferHubs(network, metro) {
  if (!hubCache.has(metro)) {
    const hubs = new Map();
    for (const stop of network.stops) {
      for (const [id, walk] of platformsWithin(metro, stop, TRANSFER_RADIUS_M)) {
        if (!hubs.has(stop.code)) hubs.set(stop.code, []);
        hubs.get(stop.code).push({ platform: id, walk });
      }
    }
    hubCache.set(metro, hubs);
  }
  return hubCache.get(metro);
}

function keepFastest(fastest, key, option) {
  if (!fastest.has(key) || option.arrival < fastest.get(key).arrival) fastest.set(key, option);
}

// Every catchable ride on a live trip: boarding at the nearby stop with the shortest walk
// whose departure can still be reached, then each later stop of that trip.
function* rides(trips, origins, now) {
  for (const trip of trips) {
    let board = null;
    for (const [index, { code, time }] of trip.stops.entries()) {
      if (!time) continue;
      if (board) yield { trip, board, code, time };
      const walk = origins.get(code);
      if (walk !== undefined && time >= now + walk && (!board || walk < board.walk)) board = { index, code, time, walk };
    }
  }
}

function surfaceLeg({ trip, board, code, time }, network) {
  const names = network.stopNames;
  return {
    route: resolveRoute(network.routes, trip.routeId),
    headsign: destinationName(trip.stops, board.index, names),
    board: { code: board.code, name: names.get(board.code), time: board.time, walk: board.walk, toward: nextOtherName(trip.stops, board.index, names) ?? "" },
    alight: { code, name: names.get(code), time },
  };
}

function liveOptions({ network, origins, destination }) {
  const targets = walksWithin(network.stops, destination, DESTINATION_RADIUS_M);
  const fastest = new Map();
  for (const ride of origins.rides) {
    const exitWalk = targets.get(ride.code);
    if (exitWalk === undefined) continue;
    const leg = surfaceLeg(ride, network);
    keepFastest(fastest, `${leg.route.name}>${leg.headsign}`, {
      kind: "live", ...leg, alight: { ...leg.alight, walk: exitWalk }, arrival: ride.time + exitWalk,
    });
  }
  return [...fastest.values()];
}

function metroLegs(metro, platform, earliest, targets, days) {
  const legs = [];
  for (const pattern of metro.patterns) {
    const boardIndex = pattern.stops.indexOf(platform);
    if (boardIndex === -1) continue;
    const trip = nextMetroTrip(pattern, boardIndex, earliest, days);
    if (!trip) continue;
    for (let index = boardIndex + 1; index < pattern.stops.length; index++) {
      const exitWalk = targets.get(pattern.stops[index]);
      if (exitWalk === undefined) continue;
      legs.push({
        route: metro.routes[pattern.route],
        headsign: pattern.headsign,
        board: { name: metro.platforms[platform].name, time: trip.boardTime, toward: metro.platforms[pattern.stops[boardIndex + 1]].name },
        alight: { name: metro.platforms[pattern.stops[index]].name, time: trip.timeAt(index), walk: exitWalk },
        arrival: trip.timeAt(index) + exitWalk,
      });
    }
  }
  return legs;
}

function metroOptions({ metro, position, destination, now, targets, days }) {
  const fastest = new Map();
  for (const [platform, walk] of platformsWithin(metro, position, METRO_ORIGIN_RADIUS_M)) {
    for (const leg of metroLegs(metro, platform, now + walk, targets, days)) {
      keepFastest(fastest, `${leg.route.name}>${leg.headsign}`, {
        kind: "metro", ...leg, board: { ...leg.board, code: null, walk }, arrival: leg.arrival,
      });
    }
  }
  return [...fastest.values()];
}

function transferOptions({ network, metro, origins, targets, days }) {
  const hubs = transferHubs(network, metro);
  const fastest = new Map();
  for (const ride of origins.rides) {
    for (const { platform, walk } of hubs.get(ride.code) ?? []) {
      for (const metroLeg of metroLegs(metro, platform, ride.time + walk, targets, days)) {
        const leg = surfaceLeg(ride, network);
        keepFastest(fastest, `${leg.route.name}>${leg.headsign}+${metroLeg.route.name}>${metroLeg.headsign}`, {
          kind: "transfer", ...leg, alight: { ...leg.alight, walk }, metro: metroLeg, arrival: metroLeg.arrival,
        });
      }
    }
  }
  return [...fastest.values()];
}

function walkingOption(position, destination, now) {
  const meters = distanceMeters(position, destination);
  if (meters > WALK_ONLY_MAX_M) return null;
  const seconds = walkSeconds(meters);
  return { kind: "walk", meters, walk: seconds, arrival: now + seconds };
}

// `trips` is null when there is no usable live feed; the live options are then left out.
export function towardOptions({ trips, network, metro, position, radius, destination, now }) {
  const origins = { rides: trips ? [...rides(trips, walksWithin(network.stops, position, radius), now)] : [] };
  const days = serviceDays(now);
  const targets = metro ? platformsWithin(metro, destination, DESTINATION_RADIUS_M) : new Map();
  const metroDirect = metro ? metroOptions({ metro, position, destination, now, targets, days }) : [];
  const fastestMetro = Math.min(...metroDirect.map((option) => option.arrival));
  // A ride to the metro only earns a row when it catches an earlier train than walking there.
  const transfers = metro && targets.size > 0
    ? transferOptions({ network, metro, origins, targets, days }).filter((option) => option.arrival < fastestMetro)
    : [];
  const transit = [...liveOptions({ network, origins, destination }), ...metroDirect, ...transfers];
  const walking = walkingOption(position, destination, now);
  const worthRiding = walking ? transit.filter((option) => option.arrival < walking.arrival) : transit;
  const ranked = worthRiding
    .map((option) => ({ ...option, hurry: option.board.time - now - option.board.walk < HURRY_SLACK_S }))
    .sort((a, b) => a.arrival - b.arrival)
    .slice(0, MAX_OPTIONS - (walking ? 1 : 0));
  return [...ranked, ...(walking ? [walking] : [])].sort((a, b) => a.arrival - b.arrival);
}
