import { test } from "node:test";
import assert from "node:assert/strict";
import { AREA_RADIUS_M, ROUND_DIGITS, roundPoint } from "../app/js/core/relay-protocol.js";
import { offsetMeters } from "../app/js/core/geo.js";
import { fixTime, isIdle, isOldAt, needsNewArea, pickerProps, RADII, reaskAfterFetch, RELAY_REASK_M, samePickerProps, storedFix } from "../app/js/state/selectors.js";

const NOW = 1_800_000_000;
const home = { label: "Home", lat: 42.6977, lon: 23.3219 };
const work = { label: "Work", lat: 42.6500, lon: 23.3800 };
const atHome = (age) => ({ lat: home.lat, lon: home.lon, accuracy: 20, at: NOW - age });
const visit = (overrides) => ({ destination: null, places: [home, work], recents: [], position: null, positionOld: false, locationProblem: null, ...overrides });

test("a fix carried over from the last visit is used, and offers Save and the other slot, until it is a minute old", () => {
  const position = storedFix(atHome(30), NOW);
  assert.deepEqual(pickerProps(visit({ position, positionOld: true }), NOW), { active: null, places: [home, work], recents: [], canSaveHere: true, suggested: "Work" });
  const later = pickerProps(visit({ position, positionOld: true }), NOW + 31);
  assert.equal(later.canSaveHere, false);
  assert.equal(later.suggested, null);
});

test("a stored fix older than 15 minutes, or broken, is not used", () => {
  assert.equal(storedFix(atHome(15 * 60), NOW), null);
  assert.equal(storedFix({ lat: "42.7", lon: 23.3, accuracy: 5, at: NOW }, NOW), null);
  assert.equal(storedFix(null, NOW), null);
});

test("a live fix turns old only while location fails, a minute after it was taken", () => {
  const position = atHome(0);
  assert.equal(pickerProps(visit({ position }), NOW + 300).canSaveHere, true);
  assert.equal(pickerProps(visit({ position, locationProblem: { code: 3 } }), NOW + 30).canSaveHere, true);
  assert.equal(pickerProps(visit({ position, locationProblem: { code: 3 } }), NOW + 61).canSaveHere, false);
});

test("only the quick fix is dated by its own timestamp", () => {
  assert.equal(fixTime((NOW - 90) * 1000, true, NOW), NOW - 90);
  assert.equal(fixTime((NOW - 90) * 1000, false, NOW), NOW);
  assert.equal(isOldAt(NOW - 90, NOW), true);
});

test("walking up to Home suggests Work, and a chosen destination hides it", () => {
  const away = visit({ position: { lat: 42.6700, lon: 23.3500, accuracy: 10, at: NOW } });
  assert.equal(pickerProps(away, NOW).suggested, null);
  const arrived = visit({ position: atHome(0) });
  assert.equal(pickerProps(arrived, NOW).suggested, "Work");
  assert.equal(pickerProps({ ...arrived, destination: work }, NOW).suggested, null);
  assert.equal(samePickerProps(pickerProps(away, NOW), pickerProps(arrived, NOW)), false);
  assert.equal(samePickerProps(pickerProps(arrived, NOW), pickerProps(arrived, NOW + 10)), true);
});

test("the relay is asked again after a new destination or a long enough move, but not right after a failure", () => {
  const position = atHome(0);
  const feedFor = { near: roundPoint(position), to: "", position };
  assert.equal(needsNewArea({ feedFor, position, destination: null }), false);
  assert.equal(needsNewArea({ feedFor, position, destination: work }), true);
  const moved = { ...position, lat: position.lat + (RELAY_REASK_M + 10) / 111_320 };
  assert.equal(needsNewArea({ feedFor, position: moved, destination: null }), true);
  assert.equal(reaskAfterFetch({ feedFor, position: moved, destination: null, feedError: null }), true);
  assert.equal(reaskAfterFetch({ feedFor, position: moved, destination: null, feedError: "Failed to fetch" }), false);
  assert.equal(needsNewArea({ feedFor: null, position, destination: work }), false);
});

test("polling pauses after two minutes untouched, or 45 s with Data Saver", () => {
  assert.equal(isIdle(NOW, NOW + 119, false), false);
  assert.equal(isIdle(NOW, NOW + 121, false), true);
  assert.equal(isIdle(NOW, NOW + 46, true), true);
});

test("the relay's area covers every stop the app reads from one answer", () => {
  // The worst case: asked at the corner of a rounding cell, then moved almost far enough to ask again.
  const cell = 10 ** -ROUND_DIGITS / 2;
  const asked = { lat: 42.705 - 1e-9, lon: 23.325 - 1e-9 };
  const sent = { lat: Number(roundPoint(asked).split(",")[0]), lon: Number(roundPoint(asked).split(",")[1]) };
  const corner = offsetMeters(sent, { lat: sent.lat + cell, lon: sent.lon + cell });
  const reach = Math.hypot(corner.east, corner.north) + RELAY_REASK_M + Math.max(...RADII);
  assert.ok(reach <= AREA_RADIUS_M, `the app reads up to ${Math.round(reach)} m from the point it sends`);
});

test("a link names a place, or a saved Home or Work on this phone", async () => {
  const { destinationFromLink } = await import("../app/js/state/selectors.js");
  assert.deepEqual(destinationFromLink("#to=home", [home, work]), home);
  assert.deepEqual(destinationFromLink("#to=WORK", [home, work]), work);
  assert.equal(destinationFromLink("#to=home", [work]), undefined);
  assert.equal(destinationFromLink("#to=42.68476,23.31896,NDK", []).label, "NDK");
});

test("live data is usable for five minutes and the notice says why it is missing", async () => {
  const { feedUsable, liveDataNotice } = await import("../app/js/state/selectors.js");
  assert.equal(feedUsable({ trips: [], feedTimestamp: NOW - 299 }, NOW), true);
  assert.equal(feedUsable({ trips: [], feedTimestamp: NOW - 301 }, NOW), false);
  assert.equal(feedUsable({ trips: null }, NOW), false);
  assert.equal(liveDataNotice({ fetching: true, trips: [] }, false), "Updating live data…");
  assert.equal(liveDataNotice({ fetching: false, trips: [] }, true), "Paused to save data. Tap anywhere to update.");
  assert.equal(liveDataNotice({ fetching: false, trips: null, feedError: "timed out" }, false), "Live data unavailable. Showing stops only.");
});
