import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { indexMetro } from "../app/js/core/metro.js";
import { indexNetwork } from "../app/js/core/model.js";
import { buildPlaceIndex, destinationLink, parseDestinationLink, romanize, searchPlaces } from "../app/js/core/places.js";

const read = (file) => JSON.parse(readFileSync(new URL(`../app/data/${file}`, import.meta.url)));
const index = buildPlaceIndex({ network: indexNetwork(read("network.json")), metro: indexMetro(read("metro.json")), osmPlaces: read("places.json").places });
const here = { lat: 42.6977, lon: 23.3219 };
const top = (query) => searchPlaces(index, query, here)[0];
const near = (place, lat, lon) => Math.abs(place.lat - lat) < 0.006 && Math.abs(place.lon - lon) < 0.008;

test("Cyrillic romanizes the way Sofia's Latin signs spell it", () => {
  assert.equal(romanize("Лозенец"), "lozenets");
  assert.equal(romanize("Щастие Юг"), "shtastie yug");
  assert.equal(romanize("Hotel Pliska"), "hotel pliska");
});

test("rough place names typed in Latin find the place, with Bulgarian article endings", () => {
  assert.ok(near(top("Megapark"), 42.6616, 23.3803), "Megapark");
  assert.ok(near(top("NDK"), 42.6848, 23.3190), "NDK");
  assert.ok(near(top("Stadiona"), 42.6866, 23.3324), "Stadiona");
  assert.ok(near(top("Letishteto"), 42.6880, 23.4160), "Letishteto");
  assert.ok(near(top("Lozenets"), 42.6800, 23.3250), "Lozenets");
  assert.ok(near(top("Serdika"), 42.6976, 23.3219), "Serdika");
});

test("nothing matches an empty query", () => {
  assert.deepEqual(searchPlaces(index, "   ", here), []);
});

test("a destination link round-trips, and a malformed one is ignored", () => {
  const destination = { lat: 42.68476, lon: 23.31896, label: "НДК & co" };
  assert.deepEqual(parseDestinationLink(destinationLink(destination)), destination);
  assert.equal(parseDestinationLink("#to=95,23,x"), null);
  assert.equal(parseDestinationLink("#somewhere"), null);
  assert.equal(parseDestinationLink("#to=42.7,23.3").label, "Pinned place");
  assert.equal(parseDestinationLink(`#to=42.7,23.3,${encodeURIComponent("Home\u202E" + "x".repeat(100))}`).label, "Home" + "x".repeat(36));
});
