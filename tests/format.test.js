import assert from "node:assert/strict";
import { test } from "node:test";
import { describeLocationError, describeStatus, formatWaits, titleCase } from "../app/js/core/format.js";

test("stop names in capitals read as title case, after spaces, dots and quotes too", () => {
  assert.equal(titleCase("ПЛ. СВ. НЕДЕЛЯ"), "Пл. Св. Неделя");
  assert.equal(titleCase("Ж.К. КРАСНА ПОЛЯНА"), "Ж.К. Красна Поляна");
  assert.equal(titleCase("КВ. МАНАСТИРСКИ ЛИВАДИ - ЗАПАД"), "Кв. Манастирски Ливади - Запад");
  assert.equal(titleCase("СЕРДИКА II"), "Сердика II");
  assert.equal(titleCase("НДК"), "НДК");
  assert.equal(titleCase("СУ СВ.КЛИМЕНТ ОХРИДСКИ"), "СУ Св.Климент Охридски");
  assert.equal(titleCase("УМБАЛ СВ. АННА"), "УМБАЛ Св. Анна");
  assert.equal(titleCase("БЛ. 52"), "Бл. 52");
});

const waitTexts = ({ parts, showMinuteUnit }) => ({ text: parts.map((part) => part.text).join(" · "), showMinuteUnit });

test("waits show whole minutes, the first as now when it is under a minute", () => {
  assert.deepEqual(waitTexts(formatWaits([1030, 1300, 1900, 2500], 1000)), { text: "now · 5 · 15", showMinuteUnit: true });
  assert.deepEqual(waitTexts(formatWaits([1030], 1000)), { text: "now", showMinuteUnit: false });
  assert.deepEqual(waitTexts(formatWaits([970, 1240], 1000)), { text: "4", showMinuteUnit: true });
});

test("a departure that leaves before you can walk to the stop is not shown", () => {
  assert.deepEqual(waitTexts(formatWaits([1060, 1300, 1700, 2000, 2300], 1000, 120)), { text: "5 · 11 · 16", showMinuteUnit: true });
});

test("the status says how fresh the data is, and mentions location only when it is in doubt", () => {
  assert.deepEqual(describeStatus({ accuracy: 12.4, feedAgeSeconds: 14, stale: false }), { text: "Updated 14 s ago", problem: false });
  assert.deepEqual(describeStatus({ feedAgeSeconds: 600, stale: true }), { text: "Locating… · Updated 10 min ago", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 12.4, feedAgeSeconds: 14, stale: false, updateReady: true }), { text: "Updated 14 s ago · update on next open", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, feedError: "HTTP 503" }), { text: "Live data failed (HTTP 503)", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8, feedError: "timed out", feedAgeSeconds: 900, stale: true }),
    { text: "Live data failed (timed out), last update 15 min ago", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8 }), { text: "Loading live data…", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 240, feedAgeSeconds: 14, stale: false }), { text: "GPS rough (±240 m) · Updated 14 s ago", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, positionAgeSeconds: 150, feedAgeSeconds: 14, stale: false }), { text: "GPS from 3 min ago, finding you… · Updated 14 s ago", problem: true });
  assert.deepEqual(describeStatus({ accuracy: 8, feedAgeSeconds: 400, stale: true, paused: true }), { text: "Updated 7 min ago, paused", problem: false });
  assert.deepEqual(describeStatus({ accuracy: 8, locationBlocked: true, feedAgeSeconds: 14, stale: false }), { text: "Location blocked, showing the last fix · Updated 14 s ago", problem: true });
});

test("a location timeout is not reported as blocked permission", () => {
  assert.match(describeLocationError(1), /blocked/);
  assert.doesNotMatch(describeLocationError(3), /blocked|settings/);
  assert.match(describeLocationError(undefined), /cannot share/);
});
