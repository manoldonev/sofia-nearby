import { test } from "node:test";
import assert from "node:assert/strict";
import { dataChanged } from "../tools/data-changed.mjs";

const stop = (code, name, lat = 42.7, lon = 23.3) => ({ code, name, latin: name, lat, lon });
const network = (stops) => ({ asOf: "2026-12-19", stops, routes: { b1: { name: "1", kind: "Bus" } } });
const metro = (dates) => ({
  asOf: "2026-12-19",
  routes: { M1: { name: "M1" } },
  platforms: { p1: { name: "P", latin: "P", lat: 42.7, lon: 23.3, entrances: [] } },
  patterns: [{ route: "M1", headsign: "X", stops: ["p1"], offsetVariants: [[0]] }],
  dateSets: [dates],
  trips: [[0, 0, 3600, 0]],
});
const today = new Date("2026-12-20T00:00:00Z");
const base = { network: network([stop("1", "A"), stop("2", "B")]), metro: metro(["20261221", "20261222"]) };
const changed = (after) => dataChanged({ network: [base.network, after.network ?? base.network], metro: [base.metro, after.metro ?? base.metro] }, today);

test("the nightly refresh ignores reordering, metre-level nudges, letter case and far-off calendar days", () => {
  assert.equal(changed({ network: network([stop("2", "B"), stop("1", "a", 42.70001, 23.30001)]) }), false);
  assert.equal(changed({ metro: metro(["20261221", "20261222", "20271220"]) }), false);
});

test("the nightly refresh ships a new, renamed or moved stop, and a change to upcoming metro trips", () => {
  assert.equal(changed({ network: network([stop("1", "A"), stop("2", "B"), stop("3", "C")]) }), true);
  assert.equal(changed({ network: network([stop("1", "A"), stop("2", "Other")]) }), true);
  assert.equal(changed({ network: network([stop("1", "A"), stop("2", "B", 42.701, 23.3)]) }), true);
  assert.equal(changed({ metro: metro(["20261221", "20261222", "20261223"]) }), true);
});
