import assert from "node:assert/strict";
import { test } from "node:test";
import { indexMetro, nextMetroTrip, serviceDays } from "../app/js/core/metro.js";
import { indexNetwork } from "../app/js/core/model.js";
import { towardOptions } from "../app/js/core/toward.js";

// 10:00 in Sofia on a Saturday.
const NOW = Date.UTC(2026, 11, 19, 8) / 1000;
const here = { lat: 42.6977, lon: 23.3219 };
const destination = { lat: 42.6680, lon: 23.3219, label: "South" };
const network = indexNetwork({
  asOf: "2026-12-19",
  stops: [
    { code: "0001", name: "БЛИЗО", lat: 42.6979, lon: 23.3219 },
    { code: "0002", name: "ПО-ДАЛЕЧ", lat: 42.7010, lon: 23.3219 },
    { code: "0003", name: "СРЕДАТА", lat: 42.6800, lon: 23.3219 },
    { code: "0004", name: "ЮГ", lat: 42.6682, lon: 23.3219 },
    { code: "0005", name: "ДО МЕТРОТО", lat: 42.6900, lon: 23.3500 },
  ],
  routes: {
    TM1: { name: "1", color: "F7941D", textColor: "FFFFFF", kind: "Tram" },
    A2: { name: "2", color: "BE1E2D", textColor: "FFFFFF", kind: "Bus" },
    A3: { name: "3", color: "BE1E2D", textColor: "FFFFFF", kind: "Bus" },
  },
});
const trip = (routeId, ...stops) => ({ routeId, stops: stops.map(([code, minutes]) => ({ code, time: NOW + minutes * 60 })) });
const options = (trips, metro = null) => towardOptions({ trips, network, metro, position: here, radius: 500, destination, now: NOW });

test("a trip is boarded at the closest stop still reachable on foot and ranked by arrival", () => {
  const ranked = options([
    trip("TM1", ["0002", 3], ["0001", 5], ["0003", 10], ["0004", 15]),
    trip("A2", ["0002", 1], ["0004", 8]),
    trip("A3", ["0002", 10], ["0004", 20]),
  ]);
  const transit = ranked.filter((option) => option.kind !== "walk");
  assert.deepEqual(transit.map((option) => option.route.name), ["1", "3"], "the bus leaving a 6-minute walk away in a minute cannot be caught");
  assert.equal(transit[0].board.code, "0001");
  assert.equal(transit[0].alight.code, "0004");
  assert.ok(transit[0].arrival < transit[1].arrival);
  assert.equal(ranked.at(-1).kind, "walk");
});

test("a ride slower than walking all the way is left out", () => {
  const ranked = options([trip("TM1", ["0001", 5], ["0004", 90])]);
  assert.deepEqual(ranked.map((option) => option.kind), ["walk"]);
});

const metroData = (date) => ({
  asOf: "2026-12-19",
  routes: { M1: { name: "M1", color: "E30613", textColor: "FFFFFF", kind: "Metro" } },
  platforms: {
    P1: { name: "ИЗТОК", latin: "Iztok", lat: 42.6902, lon: 23.3502, entrances: [] },
    P2: { name: "ЮЖНА", latin: "Yuzhna", lat: 42.6685, lon: 23.3225, entrances: [] },
  },
  patterns: [{ route: "M1", headsign: "ЮЖНА", stops: ["P1", "P2"], offsetVariants: [[0, 240]] }],
  dateSets: [[date]],
  trips: [[0, 0, 10 * 3600 + 20 * 60, 0], [0, 0, 10 * 3600 + 40 * 60, 0]],
});

test("a live ride can change onto the next metro train within a short walk", () => {
  const metro = indexMetro(metroData(serviceDays(NOW)[0].date));
  const ranked = options([trip("A3", ["0001", 6], ["0005", 14])], metro);
  const transfer = ranked.find((option) => option.kind === "transfer");
  assert.ok(transfer, "transfer offered");
  assert.equal(transfer.alight.code, "0005");
  assert.equal(transfer.metro.board.time, NOW + 20 * 60);
  assert.equal(transfer.arrival, NOW + 24 * 60 + transfer.metro.alight.walk);
});

test("metro trips run only on their service dates, and after midnight from yesterday's timetable", () => {
  const [today, yesterday] = serviceDays(NOW);
  assert.equal(today.date, "20261219");
  assert.equal(yesterday.date, "20261218");
  const otherDay = indexMetro(metroData("20261225"));
  assert.equal(nextMetroTrip(otherDay.patterns[0], 0, NOW, serviceDays(NOW)), null);

  const lateNight = indexMetro({ ...metroData("20261218"), trips: [[0, 0, 24 * 3600 + 15 * 60, 0]] });
  const justAfterMidnight = Date.UTC(2026, 11, 18, 22, 5) / 1000;
  assert.equal(nextMetroTrip(lateNight.patterns[0], 0, justAfterMidnight, serviceDays(justAfterMidnight)).boardTime, justAfterMidnight + 10 * 60);
});

test("a train is not boarded at the end of its line", () => {
  const metro = indexMetro(metroData(serviceDays(NOW)[0].date));
  const atTerminus = { lat: 42.6685, lon: 23.3225 };
  assert.doesNotThrow(() => towardOptions({ trips: [], network, metro, position: atTerminus, radius: 500, destination: here, now: NOW }));
});

test("a metro ride can change onto a live trip near the end of the line", () => {
  const metro = indexMetro({
    ...metroData(serviceDays(NOW)[0].date),
    platforms: {
      P1: { name: "ЦЕНТЪР", latin: "Tsentar", lat: 42.6975, lon: 23.3222, entrances: [] },
      P2: { name: "ИЗТОК", latin: "Iztok", lat: 42.6902, lon: 23.3502, entrances: [] },
    },
    patterns: [{ route: "M1", headsign: "ИЗТОК", stops: ["P1", "P2"], offsetVariants: [[0, 240]] }],
  });
  const ranked = options([trip("A3", ["0005", 30], ["0004", 40])], metro);
  const change = ranked.find((option) => option.kind === "metro-transfer");
  assert.ok(change, "metro then bus offered");
  assert.equal(change.board.time, NOW + 20 * 60);
  assert.equal(change.surface.board.code, "0005");
  assert.equal(change.arrival, NOW + 40 * 60 + change.surface.alight.walk);
});
