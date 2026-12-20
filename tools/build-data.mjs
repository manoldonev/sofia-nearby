// Builds app/data/network.json and app/data/metro.json from an extracted static GTFS feed.
// Usage: node tools/build-data.mjs <extracted-gtfs-dir> <as-of YYYY-MM-DD>
// Feed: https://gtfs.sofiatraffic.bg/api/v1/static (CC BY 4.0)

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stopCode } from "../app/js/core/model.js";
import { formatJson } from "./json-format.mjs";

const SURFACE_STOP_PREFIX = /^(A|TB|TM)/;
const SURFACE_ROUTE_KINDS = { 0: "Tram", 3: "Bus", 11: "Trolley" };
const METRO_ROUTE_TYPE = "1";
const LocationType = { STOP: "0", STATION: "1", ENTRANCE: "2" };

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += char;
  }
  if (field || row.length) rows.push([...row, field]);
  const [header, ...records] = rows.filter((r) => r.length > 1 || r[0]);
  return records.map((record) => Object.fromEntries(header.map((name, i) => [name.replace(/^﻿/, ""), record[i] ?? ""])));
}

const readTable = (dir, name) => parseCsv(readFileSync(join(dir, `${name}.txt`), "utf8"));
const coordinate = (value) => Math.round(Number(value) * 1e5) / 1e5;
const seconds = (time) => time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
// The feed's rows come in no fixed order; sorting the output keeps an unchanged feed byte-identical.
const byKey = (entries) => Object.fromEntries(entries.toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function latinNames(translations) {
  return new Map(translations
    .filter((t) => t.table_name === "stops" && t.field_name === "stop_name" && t.language === "en")
    .toSorted((a, b) => compareText(a.field_value, b.field_value) || compareText(a.translation, b.translation))
    .map((t) => [t.field_value, t.translation]));
}

function buildNetwork(tables, latin, asOf) {
  const stops = [];
  const seen = new Set();
  // Platforms sharing a code (tram, trolley, bus) can name it differently. The feed's usual style
  // is capitals, and those rows carry the cleaner Latin names; among them tram beats trolley beats
  // bus, whose name is the one marked temporary.
  const styleRank = (stop) => (stop.stop_name === stop.stop_name.toUpperCase() ? 0 : 1);
  const modeRank = (stop) => ["TM", "TB", "A"].findIndex((prefix) => stop.stop_id.startsWith(prefix));
  const preferred = (a, b) => styleRank(a) - styleRank(b) || modeRank(a) - modeRank(b) || compareText(a.stop_id, b.stop_id);
  for (const stop of tables.stops.toSorted(preferred)) {
    if (stop.location_type !== LocationType.STOP || !SURFACE_STOP_PREFIX.test(stop.stop_id) || seen.has(stop.stop_code)) continue;
    // The live feed names platforms by stop_id; the app and the relay match them to stops this way.
    if (stopCode(stop.stop_id) !== stop.stop_code) throw new Error(`stop_id ${stop.stop_id} does not end in stop_code ${stop.stop_code}`);
    seen.add(stop.stop_code);
    stops.push({ code: stop.stop_code, name: stop.stop_name, latin: latin.get(stop.stop_name) ?? "", lat: coordinate(stop.stop_lat), lon: coordinate(stop.stop_lon) });
  }
  const routes = byKey(tables.routes
    .filter((route) => route.route_type in SURFACE_ROUTE_KINDS)
    .map((route) => [route.route_id, { name: route.route_short_name, color: route.route_color, textColor: route.route_text_color, kind: SURFACE_ROUTE_KINDS[route.route_type] }]));
  return { asOf, stops: stops.toSorted((a, b) => compareText(a.code, b.code)), routes };
}

function buildMetro(tables, latin, asOf) {
  const routes = byKey(tables.routes
    .filter((route) => route.route_type === METRO_ROUTE_TYPE)
    .map((route) => [route.route_id, { name: route.route_short_name, color: route.route_color, textColor: route.route_text_color, kind: "Metro" }]));

  const entrancesByStation = new Map();
  for (const stop of tables.stops) {
    if (stop.location_type !== LocationType.ENTRANCE || !stop.parent_station) continue;
    if (!entrancesByStation.has(stop.parent_station)) entrancesByStation.set(stop.parent_station, []);
    entrancesByStation.get(stop.parent_station).push([coordinate(stop.stop_lat), coordinate(stop.stop_lon)]);
  }
  for (const entrances of entrancesByStation.values()) entrances.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const metroTrips = new Map(tables.trips.filter((trip) => trip.route_id in routes).map((trip) => [trip.trip_id, trip]));
  const stopTimesByTrip = new Map();
  for (const stopTime of tables.stop_times) {
    if (!metroTrips.has(stopTime.trip_id)) continue;
    if (!stopTimesByTrip.has(stopTime.trip_id)) stopTimesByTrip.set(stopTime.trip_id, []);
    stopTimesByTrip.get(stopTime.trip_id).push(stopTime);
  }

  const platformIds = new Set([...stopTimesByTrip.values()].flat().map((stopTime) => stopTime.stop_id));
  const platforms = byKey(tables.stops
    .filter((stop) => platformIds.has(stop.stop_id))
    .map((stop) => [stop.stop_id, {
      name: stop.stop_name,
      latin: latin.get(stop.stop_name) ?? "",
      lat: coordinate(stop.stop_lat),
      lon: coordinate(stop.stop_lon),
      entrances: entrancesByStation.get(stop.parent_station) ?? [],
    }]));

  const datesByService = new Map();
  for (const exception of tables.calendar_dates) {
    if (exception.exception_type !== "1") continue;
    if (!datesByService.has(exception.service_id)) datesByService.set(exception.service_id, []);
    datesByService.get(exception.service_id).push(exception.date);
  }

  const dateSets = [], dateSetIndex = new Map();
  const patterns = [], patternIndex = new Map();
  const trips = [];
  for (const [tripId, stopTimes] of stopTimesByTrip) {
    stopTimes.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    const trip = metroTrips.get(tripId);
    const start = seconds(stopTimes[0].departure_time);

    const patternKey = `${trip.route_id}|${stopTimes.map((s) => s.stop_id).join(",")}`;
    if (!patternIndex.has(patternKey)) {
      patternIndex.set(patternKey, patterns.length);
      patterns.push({ route: trip.route_id, headsign: trip.trip_headsign, stops: stopTimes.map((s) => s.stop_id), offsetVariants: [] });
    }
    const pattern = patterns[patternIndex.get(patternKey)];
    const offsets = stopTimes.map((s) => seconds(s.departure_time) - start);
    let variant = pattern.offsetVariants.findIndex((known) => known.join() === offsets.join());
    if (variant === -1) variant = pattern.offsetVariants.push(offsets) - 1;

    const dates = (datesByService.get(trip.service_id) ?? []).toSorted();
    const dateKey = dates.join();
    if (!dateSetIndex.has(dateKey)) dateSetIndex.set(dateKey, dateSets.push(dates) - 1);

    trips.push([patternIndex.get(patternKey), variant, start, dateSetIndex.get(dateKey)]);
  }
  // Patterns, their offset variants and date sets are numbered in the order trips came in; renumber
  // them in sorted order so that the numbering does not depend on the feed's row order.
  const order = (items, key) => items.map((item, index) => ({ item, index, key: key(item) })).toSorted((a, b) => compareText(a.key, b.key));
  const renumber = (sorted) => new Map(sorted.map(({ index }, newIndex) => [index, newIndex]));
  const sortedPatterns = order(patterns, (p) => `${p.route}|${p.headsign}|${p.stops.join(",")}`);
  const patternNumber = renumber(sortedPatterns);
  const variantNumbers = patterns.map((p) => renumber(order(p.offsetVariants, (offsets) => offsets.join(","))));
  const sortedDateSets = order(dateSets, (dates) => dates.join(","));
  const dateSetNumber = renumber(sortedDateSets);
  const outTrips = trips
    .map(([pattern, variant, start, dateSet]) => [patternNumber.get(pattern), variantNumbers[pattern].get(variant), start, dateSetNumber.get(dateSet)])
    .sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1] || a[3] - b[3]);
  const outPatterns = sortedPatterns.map(({ item }) => ({
    ...item,
    offsetVariants: order(item.offsetVariants, (offsets) => offsets.join(",")).map((v) => v.item),
  }));
  return { asOf, routes, platforms, patterns: outPatterns, dateSets: sortedDateSets.map((d) => d.item), trips: outTrips };
}

const [dir, asOf] = process.argv.slice(2);
if (!dir || !/^\d{4}-\d{2}-\d{2}$/.test(asOf ?? "")) {
  console.error("Usage: node tools/build-data.mjs <extracted-gtfs-dir> <as-of YYYY-MM-DD>");
  process.exit(2);
}
const tables = Object.fromEntries(["stops", "routes", "trips", "stop_times", "calendar_dates", "translations"].map((name) => [name, readTable(dir, name)]));
const latin = latinNames(tables.translations);
const network = buildNetwork(tables, latin, asOf);
const metro = buildMetro(tables, latin, asOf);
writeFileSync("app/data/network.json", formatJson(network));
writeFileSync("app/data/metro.json", formatJson(metro));
console.log(`network: ${network.stops.length} stops, ${Object.keys(network.routes).length} routes; metro: ${Object.keys(metro.platforms).length} platforms, ${metro.patterns.length} patterns, ${metro.trips.length} trips, ${metro.dateSets.length} date sets`);
// The relay bundles network.json when it is deployed.
console.log("Run npm test, then relay/deploy.sh, so the relay matches the new stops.");
