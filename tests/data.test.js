import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { indexMetro, serviceDays } from "../app/js/core/metro.js";
import { indexNetwork } from "../app/js/core/model.js";
import { mapFrom, tilesAround } from "../app/js/core/tiles.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../app/${path}`, import.meta.url)));
const network = read("data/network.json");
const metro = read("data/metro.json");

test("the committed stop list is well formed and still has the stops the app is known by", () => {
  const { stops, stopNames } = indexNetwork(network);
  assert.ok(stops.length > 3000);
  assert.ok(stops.every((stop) => /^\d+$/.test(stop.code) && Number.isFinite(stop.lat) && Number.isFinite(stop.lon) && stop.name));
  assert.equal(stopNames.get("0328"), "БУЛ. К. ВЕЛИЧКОВ");
});

// Fails a month before the metro timetable in the repo runs out: rebuild the data then.
test("the committed metro timetable covers the next 30 days", () => {
  indexMetro(metro);
  const last = metro.dateSets.flat().sort().at(-1);
  const inAMonth = serviceDays(Date.now() / 1000 + 30 * 24 * 3600)[0].date;
  assert.ok(last >= inAMonth, `the metro timetable ends on ${last}`);
});

test("the street tile the app asks for at the city center decodes", () => {
  const [key] = tilesAround({ lat: 42.6977, lon: 23.3219 }, 1, 1);
  const map = mapFrom([read(`data/streets/${key}.json`)]);
  assert.ok(map.streets.length > 0);
  assert.ok(map.streets.every((street) => street.points.every((point) => Math.abs(point.lat - 42.69) < 0.02)));
});
