import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePoint } from "../app/js/core/relay-protocol.js";
import { trimTrip, tripsFor } from "../relay/filter.js";

const stops = [
  { code: "0001", lat: 42.6977, lon: 23.3219 },
  { code: "0002", lat: 42.6500, lon: 23.3800 },
  { code: "0003", lat: 42.7300, lon: 23.2500 },
];
const trip = (routeId, ...ids) => ({ routeId, stopTimes: ids.map((stopId, i) => ({ stopId, time: 1000 + i })) });

test("keeps the trips that call near any point, matching platform prefixes", () => {
  const tripsNear = (all, at, points) => tripsFor(all, at, new Map(), points, new Set());
  const trips = [trip("A1", "A0001", "A0002"), trip("TM5", "TM0002"), trip("TB9", "TB0003")];
  assert.deepEqual(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }]).map((t) => t.routeId), ["A1"]);
  assert.deepEqual(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }, { lat: 42.65, lon: 23.38 }]).map((t) => t.routeId), ["A1", "TM5"]);
  assert.equal(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }])[0].stopTimes.length, 2);
});

test("a relayed trip keeps the stops the app reads: nearby ones, the next differently named stop after each, and where it ends", () => {
  const names = new Map([["0001", "A"], ["0002", "A"], ["0003", "B"], ["0004", "C"], ["0005", "D"], ["0006", "D"]]);
  const long = trip("A1", "A0001", "A0002", "A0003", "A0004", "A0005", "A0006");
  const kept = (keep) => trimTrip(long, new Set(keep), names).stopTimes.map(({ stopId }) => stopId);
  assert.deepEqual(kept(["0001"]), ["A0001", "A0003", "A0004", "A0006"]);
  assert.deepEqual(kept(["0004"]), ["A0004", "A0005", "A0006"]);
  assert.deepEqual(kept([]), ["A0004", "A0006"]);
});

test("accepts only points near Sofia", () => {
  assert.deepEqual(parsePoint("42.70,23.32"), { lat: 42.7, lon: 23.32 });
  assert.equal(parsePoint("51.50,-0.12"), null);
  assert.equal(parsePoint("42.70"), null);
  assert.equal(parsePoint(null), null);
});

test("the app accepts only a relay answer of the expected shape, size and time", async () => {
  const { isRelayFeed } = await import("../app/js/core/relay-protocol.js");
  const now = 1797700000;
  const good = { timestamp: now - 20, trips: [trip("A1", "A0001", "A0002")] };
  assert.equal(isRelayFeed(good, now), true);
  assert.equal(isRelayFeed({ ...good, trips: [trip("", "A0001")] }, now), true);
  assert.equal(isRelayFeed({ ...good, timestamp: "now" }, now), false);
  assert.equal(isRelayFeed({ ...good, timestamp: now + 3 * 24 * 3600 }, now), false);
  assert.equal(isRelayFeed({ ...good, trips: [{ routeId: "<img src=x>".repeat(5), stopTimes: [] }] }, now), false);
  assert.equal(isRelayFeed({ ...good, trips: [{ routeId: "A1", stopTimes: [{ stopId: "", time: now }] }] }, now), false);
  assert.equal(isRelayFeed({ ...good, trips: [{ routeId: "A1", stopTimes: [{ stopId: "A1", time: "soon" }] }] }, now), false);
  assert.equal(isRelayFeed({ ...good, trips: Array.from({ length: 3001 }, () => trip("A1", "A0001")) }, now), false);
  assert.equal(isRelayFeed(null, now), false);
});

test("a broken time in the feed is treated as unknown instead of reaching the board", async () => {
  const { withStopCodes } = await import("../app/js/core/model.js");
  const now = 1797700000;
  const [{ stops }] = withStopCodes([{ routeId: "A1", stopTimes: [{ stopId: "A1", time: -1e300 }, { stopId: "A2", time: 2 ** 64 }, { stopId: "A3", time: now + 60 }] }], now);
  assert.deepEqual(stops.map((stop) => stop.time), [0, 0, now + 60]);
});
