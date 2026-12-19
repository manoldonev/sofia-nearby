import assert from "node:assert/strict";
import { test } from "node:test";
import { compassPoint, distanceMeters, offsetMeters } from "../js/geo.js";
import { departures, directions, feedIsStale, indexNetwork, nearbyStops, stopBoard, stopCode, withStopCodes } from "../js/model.js";

const NOW = 1_000_000;
const HORIZON = 3600;
const here = { lat: 42.6977, lon: 23.3219, accuracy: 12 };
const network = indexNetwork({
  asOf: "2026-12-19",
  stops: [
    { code: "1308", name: "ПЛ. СВ. НЕДЕЛЯ", lat: 42.6969, lon: 23.3211 },
    { code: "1307", name: "ПЛ. СВ. НЕДЕЛЯ", lat: 42.6966, lon: 23.3205 },
    { code: "2336", name: "ЦЕНТРАЛНИ ХАЛИ", lat: 42.7000, lon: 23.3220 },
    { code: "9999", name: "ДАЛЕЧ", lat: 42.75, lon: 23.40 },
  ],
  routes: { TM18: { name: "18", color: "F7941D", textColor: "FFFFFF", kind: "Tram" } },
});

const trip = (routeId, ...stops) => ({ routeId, stops: stops.map(([code, time]) => ({ code, time })) });
const lineSummary = (lines) => lines.map(({ routeId, destination, times }) => [routeId, destination, times]);

test("an equirectangular offset matches a degree of latitude and longitude in Sofia", () => {
  const { north } = offsetMeters({ lat: 42.7, lon: 23.3 }, { lat: 43.7, lon: 23.3 });
  const { east } = offsetMeters({ lat: 42.7, lon: 23.3 }, { lat: 42.7, lon: 24.3 });
  assert.ok(Math.abs(north - 111_195) < 10);
  assert.ok(Math.abs(east - 81_717) < 10);
  assert.ok(Math.abs(distanceMeters({ lat: 42.7, lon: 23.3 }, { lat: 42.7009, lon: 23.3 }) - 100) < 1);
});

test("compass points round to the nearest of eight", () => {
  assert.equal(compassPoint({ east: -70, north: -70 }), "SW");
  assert.equal(compassPoint({ east: 1, north: 100 }), "N");
  assert.equal(compassPoint({ east: 100, north: 30 }), "E");
});

test("platform ids of every mode map to the shared stop code", () => {
  assert.deepEqual(["A1308", "TB1308", "TM1308", "1308"].map(stopCode), ["1308", "1308", "1308", "1308"]);
  assert.deepEqual(withStopCodes([{ routeId: "TM18", stopTimes: [{ stopId: "TM1308", time: 5 }] }]), [trip("TM18", ["1308", 5])]);
});

test("nearby stops are sorted by distance and limited to the radius", () => {
  const { stops, widened } = nearbyStops(network.stops, here, 500);
  assert.equal(widened, false);
  assert.deepEqual(stops.map((stop) => stop.code), ["1308", "1307", "2336"]);
  assert.equal(stops[0].direction, "SW");
});

test("with nothing inside the radius, the three nearest stops are shown instead", () => {
  const { stops, widened } = nearbyStops(network.stops, here, 10);
  assert.equal(widened, true);
  assert.deepEqual(stops.map((stop) => stop.code), ["1308", "1307", "2336"]);
});

test("departures group by route and destination, skip the terminus and keep a short grace", () => {
  const trips = [
    trip("TM18", ["1308", NOW + 600], ["2336", NOW + 900]),
    trip("TM18", ["1308", NOW + 120], ["2336", NOW + 420]),
    trip("TM18", ["1308", NOW - 20], ["2336", NOW + 280]),
    trip("TM18", ["1308", NOW - 120], ["2336", NOW + 180]),
    trip("TM18", ["1308", NOW + HORIZON + 60], ["2336", NOW + HORIZON + 360]),
    trip("TM27", ["1308", NOW + 60], ["9999", NOW + 300]),
  ];
  const lines = departures(trips, ["1308", "2336"], network.stopNames, { now: NOW, horizon: HORIZON });
  assert.deepEqual(lineSummary(lines.get("1308")), [
    ["TM18", "ЦЕНТРАЛНИ ХАЛИ", [NOW - 20, NOW + 120, NOW + 600]],
    ["TM27", "ДАЛЕЧ", [NOW + 60]],
  ]);
  assert.deepEqual(lines.get("2336"), []);
});

test("a loop trip is headed for its last stop with another name, not back to where you stand", () => {
  const loop = trip("A9", ["1308", NOW + 60], ["2336", NOW + 300], ["9999", NOW + 600], ["1307", NOW + 900]);
  const lines = departures([loop], ["1308"], network.stopNames, { now: NOW, horizon: HORIZON });
  assert.deepEqual(lineSummary(lines.get("1308")), [["A9", "ДАЛЕЧ", [NOW + 60]]]);
});

test("a stop's direction is the next stop with a different name, most frequent first", () => {
  const trips = [
    trip("TM18", ["1308", 1], ["1307", 2], ["2336", 3]),
    trip("TM18", ["1308", 1], ["2336", 2]),
    trip("TM27", ["1308", 1], ["9999", 2]),
    trip("TM20", ["1308", 1], ["9999", 2]),
    trip("TM22", ["1308", 1], ["9999", 2]),
  ];
  const towards = directions(trips, ["1308", "2336"], network.stopNames);
  assert.deepEqual(towards.get("1308"), ["ДАЛЕЧ", "ЦЕНТРАЛНИ ХАЛИ"]);
  assert.deepEqual(towards.get("2336"), []);
});

test("the board numbers stops with departures and sets aside the ones without", () => {
  const trips = [trip("TM18", ["2336", NOW + 60], ["9999", NOW + 600]), trip("X1", ["1307", NOW + 30], ["9999", NOW + 900])];
  const board = stopBoard({ network, trips, position: here, radius: 500, now: NOW, horizon: HORIZON });
  assert.deepEqual(board.cards.map(({ stop, number }) => [stop.code, number]), [["1307", 1], ["2336", 2]]);
  assert.deepEqual(board.quiet.map((stop) => stop.code), ["1308"]);
  assert.deepEqual(board.cards[1].lines[0].route, network.routes.TM18);
  assert.deepEqual(board.cards[0].lines[0].route, { name: "X1", color: "666666", textColor: "FFFFFF", kind: "" });
  assert.equal(board.scale, 500);
});

test("without usable live data every nearby stop gets a card", () => {
  const board = stopBoard({ network, trips: null, position: here, radius: 500, now: NOW, horizon: HORIZON });
  assert.equal(board.cards.length, 3);
  assert.deepEqual(board.quiet, []);
});

test("live data older than five minutes is stale", () => {
  assert.equal(feedIsStale(300), false);
  assert.equal(feedIsStale(301), true);
});
