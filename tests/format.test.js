import assert from "node:assert/strict";
import { test } from "node:test";
import { describeLocationError, describeStatus, formatWaits, titleCase } from "../app/js/core/format.js";

test("stop names in capitals read as title case, after spaces, dots and quotes too", () => {
  assert.equal(titleCase("ПЛ. СВ. НЕДЕЛЯ"), "Пл. Св. Неделя");
  assert.equal(titleCase("Ж.К. КРАСНА ПОЛЯНА"), "Ж.К. Красна Поляна");
  assert.equal(titleCase("КВ. МАНАСТИРСКИ ЛИВАДИ - ЗАПАД"), "Кв. Манастирски Ливади - Запад");
  assert.equal(titleCase("СЕРДИКА II"), "Сердика II");
});

const waitTexts = ({ parts, showMinuteUnit }) => ({ text: parts.map((part) => part.text).join(" · "), showMinuteUnit });

test("waits show whole minutes, the first as now when it is under a minute", () => {
  assert.deepEqual(waitTexts(formatWaits([1030, 1300, 1900, 2500], 1000)), { text: "now · 5 · 15", showMinuteUnit: true });
  assert.deepEqual(waitTexts(formatWaits([1030], 1000)), { text: "now", showMinuteUnit: false });
  assert.deepEqual(waitTexts(formatWaits([970, 1240], 1000)), { text: "now · 4", showMinuteUnit: true });
});

test("a departure that leaves before you can walk to the stop is marked missed", () => {
  const { parts } = formatWaits([1060, 1300], 1000, 120);
  assert.deepEqual(parts.map((part) => part.missed), [true, false]);
});

test("missed departures do not crowd out the ones you can catch: only the last missed one leads", () => {
  const { parts } = formatWaits([1010, 1040, 1100, 1400, 1700, 2000, 2300], 1000, 300);
  assert.deepEqual(parts.map((part) => [part.text, part.missed]), [["1", true], ["6", false], ["11", false], ["16", false]]);
});

test("the status shows the data's age and flags a failed or stale feed", () => {
  assert.deepEqual(describeStatus({ accuracy: 12.4, feedAgeSeconds: 14, stale: false }), { text: "GPS ±12 m · live data 14 s old", problem: false });
  assert.deepEqual(describeStatus({ feedAgeSeconds: 600, stale: true }), { text: "Locating… · live data 10 min old", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 12.4, feedAgeSeconds: 14, stale: false, updateReady: true }), { text: "GPS ±12 m · live data 14 s old · update on next open", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, feedError: "HTTP 503" }), { text: "GPS ±8 m · Live data failed (HTTP 503)", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8, feedError: "timed out", feedAgeSeconds: 900, stale: true }),
    { text: "GPS ±8 m · Live data failed (timed out), last update 15 min old", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8 }), { text: "GPS ±8 m · loading live data…", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 240, feedAgeSeconds: 14, stale: false }), { text: "GPS rough, ±240 m · live data 14 s old", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, positionAgeSeconds: 150, feedAgeSeconds: 14, stale: false }), { text: "GPS from 3 min ago, finding you… · live data 14 s old", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8, feedAgeSeconds: 400, stale: true, paused: true }), { text: "GPS ±8 m · live data 7 min old, paused · tap to update", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, locationBlocked: true, feedAgeSeconds: 14, stale: false }), { text: "Location blocked, showing the last fix · live data 14 s old", problem: true });
});

test("a location timeout is not reported as blocked permission", () => {
  assert.match(describeLocationError(1), /blocked/);
  assert.doesNotMatch(describeLocationError(3), /blocked|settings/);
  assert.match(describeLocationError(undefined), /cannot share/);
});
