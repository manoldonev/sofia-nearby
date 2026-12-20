import assert from "node:assert/strict";
import { test } from "node:test";
import { mapFrom, tilesAround } from "../app/js/core/tiles.js";

test("the tiles around a point cover the reach in every direction", () => {
  assert.deepEqual(tilesAround({ lat: 42.6955, lon: 23.3255 }, 400).sort(), ["2332_4269", "2333_4269"]);
  assert.deepEqual(tilesAround({ lat: 42.7001, lon: 23.3001 }, 100).sort(), ["2329_4269", "2329_4270", "2330_4269", "2330_4270"]);
  assert.equal(tilesAround({ lat: 42.6955, lon: 23.3255 }, 10).length, 1);
});

test("a street shared by two tiles is drawn once", () => {
  const street = [7, "Витоша", 0, [4269550, 2332550, 4270050, 2333050]];
  const map = mapFrom([{ streets: [street], areas: [] }, { streets: [street], areas: [[9, "Парк", "park", [1, 2, 3, 4]]] }]);
  assert.equal(map.streets.length, 1);
  assert.deepEqual(map.streets[0].points, [{ lat: 42.6955, lon: 23.3255 }, { lat: 42.7005, lon: 23.3305 }]);
  assert.equal(map.areas.length, 1);
});
