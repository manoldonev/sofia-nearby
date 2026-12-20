// Says whether a rebuilt stop list or metro timetable differs from the committed one in a way a
// rider would notice. The official feed reorders rows, nudges coordinates by a metre and adds a
// day to the far end of its calendar every night; none of that is worth a commit.
// Usage: node tools/data-changed.mjs   (compares app/data with HEAD; prints true or false)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { distanceMeters } from "../app/js/core/geo.js";

const MOVE_THRESHOLD_M = 10;
// New calendar dates matter only once they come this close; the data test fails at 30 days.
const CALENDAR_WINDOW_DAYS = 60;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortedEntries = (object) => Object.entries(object).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const sameName = (a, b) => a.name.toUpperCase() === b.name.toUpperCase() && a.latin.toUpperCase() === b.latin.toUpperCase();
const moved = (a, b) => distanceMeters(a, b) > MOVE_THRESHOLD_M;

function placesDiffer(before, after) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].some((key) => {
    const a = before[key], b = after[key];
    if (!a || !b) return true;
    if (!sameName(a, b) || moved(a, b)) return true;
    const ea = (a.entrances ?? []).toSorted(), eb = (b.entrances ?? []).toSorted();
    return ea.length !== eb.length || ea.some(([lat, lon], i) => moved({ lat, lon }, { lat: eb[i][0], lon: eb[i][1] }));
  });
}

const byCode = (stops) => Object.fromEntries(stops.map((stop) => [stop.code, stop]));

// Each trip as text, with only its service dates inside the window: what a rider could take.
function tripsInWindow({ patterns, dateSets, trips }, from, until) {
  return trips.map(([pattern, variant, start, dateSet]) => {
    const { route, headsign, stops, offsetVariants } = patterns[pattern];
    const dates = dateSets[dateSet].filter((date) => date >= from && date <= until);
    return dates.length === 0 ? null : [route, headsign, stops.join(","), offsetVariants[variant].join(","), start, dates.join(",")].join("|");
  }).filter(Boolean).sort();
}

const yyyymmdd = (date) => date.toISOString().slice(0, 10).replaceAll("-", "");

export function dataChanged({ network: [oldNetwork, newNetwork], metro: [oldMetro, newMetro] }, today = new Date()) {
  if (placesDiffer(byCode(oldNetwork.stops), byCode(newNetwork.stops))) return true;
  if (!same(sortedEntries(oldNetwork.routes), sortedEntries(newNetwork.routes))) return true;
  if (!same(sortedEntries(oldMetro.routes), sortedEntries(newMetro.routes))) return true;
  if (placesDiffer(oldMetro.platforms, newMetro.platforms)) return true;
  const from = yyyymmdd(today);
  const until = yyyymmdd(new Date(today.getTime() + CALENDAR_WINDOW_DAYS * 24 * 3600 * 1000));
  return !same(tripsInWindow(oldMetro, from, until), tripsInWindow(newMetro, from, until));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pair = (file) => [
    JSON.parse(execFileSync("git", ["show", `HEAD:${file}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })),
    JSON.parse(readFileSync(file, "utf8")),
  ];
  console.log(dataChanged({ network: pair("app/data/network.json"), metro: pair("app/data/metro.json") }));
}
