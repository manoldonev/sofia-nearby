// Builds app/data/places.json (named places, so a rough destination like "Мегапарк" resolves
// offline) and app/data/streets/<x>_<y>.json (simplified streets and parks for the sketch map)
// from an OpenStreetMap extract. Data © OpenStreetMap contributors, ODbL.
//
// Usage: node tools/build-osm.mjs <sofia.osm.pbf>
// Get the input with osmium-tool from https://download.geofabrik.de/europe/bulgaria/bulgaria-latest.osm.pbf:
//   osmium extract -b 23.10,42.55,23.60,42.85 bulgaria-latest.osm.pbf -o sofia.osm.pbf

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// The app loads the tiles that overlap its sketch, so the tiling is the app's own.
import { COORDINATE_SCALE, TILE_DEGREES } from "../app/js/core/tiles.js";
import { formatJson } from "./json-format.mjs";

const PLACE_FILTERS = [
  "nwr/place=suburb,quarter,neighbourhood,village,locality,square",
  "nwr/landuse=residential",
  "nwr/amenity=university,college,hospital,clinic,theatre,cinema,townhall,library,marketplace,bus_station,arts_centre,courthouse",
  "nwr/shop=mall,department_store",
  "nwr/leisure=stadium,park,sports_centre,water_park,garden",
  "nwr/tourism=attraction,museum,hotel,zoo,viewpoint,gallery",
  "nwr/railway=station,halt",
  "nwr/building=office,commercial,university,hospital,retail,train_station,stadium,public,civic,government",
  "nwr/historic=monument,memorial,castle,building",
];
const STREET_KINDS = {
  motorway: 0, trunk: 0, primary: 0,
  secondary: 1, tertiary: 1,
  unclassified: 2, residential: 2, living_street: 2, pedestrian: 2,
};
const SAME_PLACE_M = 300;
const SIMPLIFY_TOLERANCE_M = 6;
const AREA_SIMPLIFY_TOLERANCE_M = 12;
const AREA_FILTER = "a/leisure=park,garden";

function osmiumGeoJson(input, filters, workDir, name) {
  const filtered = join(workDir, `${name}.osm.pbf`);
  const exported = join(workDir, `${name}.geojsonseq`);
  execFileSync("osmium", ["tags-filter", input, ...filters, "-o", filtered, "--overwrite"]);
  execFileSync("osmium", ["export", filtered, "-f", "geojsonseq", "-x", "print_record_separator=false", "-a", "id", "-o", exported, "--overwrite"]);
  return readFileSync(exported, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

const toMeters = ([lon, lat], origin) => [
  (lon - origin[0]) * 111_320 * Math.cos((origin[1] * Math.PI) / 180),
  (lat - origin[1]) * 110_540,
];

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const origin = points[0];
  const projected = points.map((p) => toMeters(p, origin));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    const [ax, ay] = projected[first];
    const [bx, by] = projected[last];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    let farthest = -1, farthestDistance = tolerance;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = projected[i];
      const distance = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / length;
      if (distance > farthestDistance) { farthest = i; farthestDistance = distance; }
    }
    if (farthest !== -1) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function lines(geometry) {
  if (geometry.type === "LineString") return [geometry.coordinates];
  if (geometry.type === "MultiLineString" || geometry.type === "Polygon") return geometry.coordinates;
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flat();
  return [];
}

function center(geometry) {
  const points = geometry.type === "Point" ? [geometry.coordinates] : lines(geometry).flat();
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
}

const round = (value) => Math.round(value * COORDINATE_SCALE) / COORDINATE_SCALE;

function distanceMeters(a, b) {
  const [x, y] = toMeters([b.lon, b.lat], [a.lon, a.lat]);
  return Math.hypot(x, y);
}

function buildPlaces(features) {
  const places = [];
  const keptByName = new Map();
  for (const { properties, geometry } of features) {
    const name = properties.name?.trim();
    if (!name) continue;
    const point = center(geometry);
    const sameName = keptByName.get(name) ?? [];
    if (sameName.some((kept) => distanceMeters(kept, point) < SAME_PLACE_M)) continue;
    keptByName.set(name, [...sameName, point]);
    places.push([name, properties["name:en"] ?? "", round(point.lat), round(point.lon)]);
  }
  return places;
}

const tileOf = ([lon, lat]) => `${Math.floor(lon / TILE_DEGREES)}_${Math.floor(lat / TILE_DEGREES)}`;

const flatten = (points) => points.flatMap(([lon, lat]) => [Math.round(lat * COORDINATE_SCALE), Math.round(lon * COORDINATE_SCALE)]);

function tileFor(tiles, key) {
  if (!tiles.has(key)) tiles.set(key, { streets: [], areas: [] });
  return tiles.get(key);
}

function addAreas(tiles, features) {
  for (const { properties, geometry } of features) {
    const rings = geometry.type === "Polygon" ? [geometry.coordinates[0]] : geometry.type === "MultiPolygon" ? geometry.coordinates.map((polygon) => polygon[0]) : [];
    for (const ring of rings) {
      // A closed ring starts and ends on the same point, which the line simplifier cannot use as a baseline.
      const middle = Math.floor(ring.length / 2);
      const points = [...simplify(ring.slice(0, middle + 1), AREA_SIMPLIFY_TOLERANCE_M).slice(0, -1), ...simplify(ring.slice(middle), AREA_SIMPLIFY_TOLERANCE_M)];
      if (points.length < 4) continue;
      const area = [Number(String(properties["@id"]).replace(/\D/g, "")), properties.name ?? "", "park", flatten(points)];
      for (const tile of new Set(points.map(tileOf))) tileFor(tiles, tile).areas.push(area);
    }
  }
}

function buildStreetTiles(features) {
  const tiles = new Map();
  for (const { properties, geometry } of features) {
    const kind = STREET_KINDS[properties.highway];
    if (kind === undefined || (!properties.name && kind > 0)) continue;
    for (const line of lines(geometry)) {
      const points = simplify(line, SIMPLIFY_TOLERANCE_M);
      const street = [Number(String(properties["@id"]).replace(/\D/g, "")), properties.name ?? "", kind, flatten(points)];
      for (const tile of new Set(points.map(tileOf))) tileFor(tiles, tile).streets.push(street);
    }
  }
  return tiles;
}

const [input] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node tools/build-osm.mjs <sofia.osm.pbf>");
  process.exit(2);
}
const workDir = mkdtempSync(join(tmpdir(), "sofia-osm-"));
try {
  const places = buildPlaces(osmiumGeoJson(input, PLACE_FILTERS, workDir, "places"));
  writeFileSync("app/data/places.json", formatJson({ source: "© OpenStreetMap contributors, ODbL", places }));

  const tiles = buildStreetTiles(osmiumGeoJson(input, [`w/highway=${Object.keys(STREET_KINDS).join(",")}`], workDir, "streets"));
  addAreas(tiles, osmiumGeoJson(input, [AREA_FILTER], workDir, "areas"));
  rmSync("app/data/streets", { recursive: true, force: true });
  mkdirSync("app/data/streets");
  for (const [tile, content] of tiles) writeFileSync(`app/data/streets/${tile}.json`, formatJson(content));
  console.log(`places: ${places.length}; street tiles: ${tiles.size}`);
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
