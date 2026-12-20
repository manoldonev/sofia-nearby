import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTripUpdates } from "../app/js/core/gtfs-realtime.js";

const varint = (value) => {
  const bytes = [];
  for (; value >= 128; value = Math.floor(value / 128)) bytes.push((value % 128) | 128);
  bytes.push(value);
  return bytes;
};
const key = (field, wireType) => varint(field * 8 + wireType);
const int = (field, value) => [...key(field, 0), ...varint(value)];
const bytes = (field, content) => [...key(field, 2), ...varint(content.length), ...content];
const text = (field, value) => bytes(field, [...new TextEncoder().encode(value)]);
const fixed64 = (field) => [...key(field, 1), 1, 2, 3, 4, 5, 6, 7, 8];
const fixed32 = (field) => [...key(field, 5), 1, 2, 3, 4];

const CANCELED = 3;
const SKIPPED = 1;

const header = (timestamp) => bytes(1, [...text(1, "2.0"), ...int(3, timestamp)]);
const stopTime = (stopId, { arrival, departure, relationship } = {}) =>
  bytes(2, [
    ...text(4, stopId),
    ...(arrival ? bytes(2, int(2, arrival)) : []),
    ...(departure ? bytes(3, int(2, departure)) : []),
    ...(relationship ? int(5, relationship) : []),
  ]);
const descriptor = (routeId, relationship) => bytes(1, [...text(5, routeId), ...(relationship ? int(4, relationship) : [])]);
const entity = (tripDescriptor, ...stopTimes) => bytes(2, [...text(1, "entity"), ...bytes(3, [...tripDescriptor, ...stopTimes.flat()])]);
const tripUpdate = (routeId, ...stopTimes) => entity(descriptor(routeId), ...stopTimes);
const feed = (...parts) => new Uint8Array(parts.flat());

test("reads the header timestamp, route and stop times", () => {
  const parsed = parseTripUpdates(feed(
    header(1_797_696_957),
    tripUpdate("TM18", stopTime("TM1308", { arrival: 1_797_697_000 }), stopTime("TM2336", { arrival: 1_797_697_300 })),
  ));
  assert.deepEqual(parsed, {
    timestamp: 1_797_696_957,
    trips: [{ routeId: "TM18", stopTimes: [{ stopId: "TM1308", time: 1_797_697_000 }, { stopId: "TM2336", time: 1_797_697_300 }] }],
  });
});

test("a stop's time is its departure, falling back to its arrival", () => {
  const { trips } = parseTripUpdates(feed(tripUpdate("A9",
    stopTime("A0328", { arrival: 600, departure: 1080 }),
    stopTime("A0329", { departure: 1200 }),
    stopTime("A0330", { arrival: 1300 }))));
  assert.deepEqual(trips[0].stopTimes.map((stop) => stop.time), [1080, 1200, 1300]);
});

test("decodes times beyond 32 bits exactly", () => {
  const { trips } = parseTripUpdates(feed(tripUpdate("A9", stopTime("A0328", { arrival: 2 ** 40 + 7 }))));
  assert.equal(trips[0].stopTimes[0].time, 2 ** 40 + 7);
});

test("drops cancelled trips and skipped stops", () => {
  const { trips } = parseTripUpdates(feed(
    entity(descriptor("A9", CANCELED), stopTime("A0328", { arrival: 100 })),
    tripUpdate("A10", stopTime("A0328", { arrival: 100, relationship: SKIPPED }), stopTime("A0329", { arrival: 200 })),
  ));
  assert.deepEqual(trips, [{ routeId: "A10", stopTimes: [{ stopId: "A0329", time: 200 }] }]);
});

test("skips fields it does not read, of every wire type", () => {
  const { trips } = parseTripUpdates(feed(fixed64(9), fixed32(10), int(11, 5), tripUpdate("A9", stopTime("A0328", { arrival: 100 }))));
  assert.equal(trips.length, 1);
});

test("leaves out entities without stop times, such as alerts", () => {
  const alert = bytes(2, [...text(1, "alert"), ...bytes(5, text(1, "x"))]);
  assert.deepEqual(parseTripUpdates(feed(alert, tripUpdate("A9"))).trips, []);
});

test("rejects a truncated message instead of reading past its end", () => {
  const whole = feed(tripUpdate("A9", stopTime("A0328", { arrival: 100 })));
  assert.throws(() => parseTripUpdates(whole.subarray(0, whole.length - 3)), /Truncated/);
});
