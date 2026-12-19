// Map tiles for the sketch: data/streets/<x>_<y>.json, streets and parks, built by tools/build-osm.mjs.

export const TILE_DEGREES = 0.01;
export const COORDINATE_SCALE = 1e5;
const METERS_PER_DEGREE_LAT = 110_540;
const METERS_PER_DEGREE_LON_AT_EQUATOR = 111_320;

export function tilesAround({ lat, lon }, halfEast, halfNorth = halfEast) {
  const dLat = halfNorth / METERS_PER_DEGREE_LAT;
  const dLon = halfEast / (METERS_PER_DEGREE_LON_AT_EQUATOR * Math.cos((lat * Math.PI) / 180));
  const keys = [];
  for (let x = Math.floor((lon - dLon) / TILE_DEGREES); x <= Math.floor((lon + dLon) / TILE_DEGREES); x++) {
    for (let y = Math.floor((lat - dLat) / TILE_DEGREES); y <= Math.floor((lat + dLat) / TILE_DEGREES); y++) keys.push(`${x}_${y}`);
  }
  return keys;
}

// A feature appears in every tile it touches; one copy per OSM id is kept.
function unique(lists) {
  const byId = new Map();
  for (const list of lists) {
    for (const [id, name, kind, flat] of list) {
      if (byId.has(id)) continue;
      const points = [];
      for (let i = 0; i < flat.length; i += 2) points.push({ lat: flat[i] / COORDINATE_SCALE, lon: flat[i + 1] / COORDINATE_SCALE });
      byId.set(id, { name, kind, points });
    }
  }
  return [...byId.values()];
}

export const mapFrom = (tiles) => ({
  streets: unique(tiles.map((tile) => tile.streets)),
  areas: unique(tiles.map((tile) => tile.areas)),
});

export function createStreetLoader(baseUrl, onLoaded) {
  const tiles = new Map();
  return {
    request(keys) {
      for (const key of keys) {
        if (tiles.has(key)) continue;
        tiles.set(key, null);
        // A missing tile has no streets; a network failure is retried on the next request.
        fetch(`${baseUrl}/${key}.json`)
          .then((response) => (response.ok ? response.json() : { streets: [], areas: [] }))
          .then((streets) => {
            tiles.set(key, streets);
            onLoaded();
          }, () => tiles.delete(key));
      }
    },
    loaded: (keys) => keys.map((key) => tiles.get(key)).filter(Boolean),
  };
}
