import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePoint, tripsNear } from "../relay/filter.js";

const stops = [
  { code: "0001", lat: 42.6977, lon: 23.3219 },
  { code: "0002", lat: 42.6500, lon: 23.3800 },
  { code: "0003", lat: 42.7300, lon: 23.2500 },
];
const trip = (routeId, ...ids) => ({ routeId, stopTimes: ids.map((stopId, i) => ({ stopId, time: 1000 + i })) });

test("keeps whole trips that call near any point, matching platform prefixes", () => {
  const trips = [trip("A1", "A0001", "A0002"), trip("TM5", "TM0002"), trip("TB9", "TB0003")];
  assert.deepEqual(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }]).map((t) => t.routeId), ["A1"]);
  assert.deepEqual(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }, { lat: 42.65, lon: 23.38 }]).map((t) => t.routeId), ["A1", "TM5"]);
  assert.equal(tripsNear(trips, stops, [{ lat: 42.6977, lon: 23.3219 }])[0].stopTimes.length, 2);
});

test("accepts only points near Sofia", () => {
  assert.deepEqual(parsePoint("42.70,23.32"), { lat: 42.7, lon: 23.32 });
  assert.equal(parsePoint("51.50,-0.12"), null);
  assert.equal(parsePoint("42.70"), null);
  assert.equal(parsePoint(null), null);
});

test("the app accepts only a relay answer of the expected shape and size", async () => {
  const { isRelayFeed } = await import("../js/model.js");
  const good = { timestamp: 1797700000, trips: [trip("A1", "A0001", "A0002")] };
  assert.equal(isRelayFeed(good), true);
  assert.equal(isRelayFeed({ ...good, timestamp: "now" }), false);
  assert.equal(isRelayFeed({ timestamp: 1, trips: [{ routeId: "<img src=x>".repeat(5), stopTimes: [] }] }), false);
  assert.equal(isRelayFeed({ timestamp: 1, trips: [{ routeId: "A1", stopTimes: [{ stopId: "A1", time: "soon" }] }] }), false);
  assert.equal(isRelayFeed({ timestamp: 1, trips: Array.from({ length: 3001 }, () => trip("A1", "A0001")) }), false);
  assert.equal(isRelayFeed(null), false);
});
