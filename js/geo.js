const EARTH_RADIUS_M = 6_371_000;
const RADIANS_PER_DEGREE = Math.PI / 180;
const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

// Equirectangular approximation: the error stays well under 1% at walking distances.
export function offsetMeters(from, to) {
  const meanLatitude = ((from.lat + to.lat) / 2) * RADIANS_PER_DEGREE;
  return {
    east: (to.lon - from.lon) * RADIANS_PER_DEGREE * Math.cos(meanLatitude) * EARTH_RADIUS_M,
    north: (to.lat - from.lat) * RADIANS_PER_DEGREE * EARTH_RADIUS_M,
  };
}

export function distanceMeters(from, to) {
  const { east, north } = offsetMeters(from, to);
  return Math.hypot(east, north);
}

export function compassPoint({ east, north }) {
  const degrees = (Math.atan2(east, north) / RADIANS_PER_DEGREE + 360) % 360;
  return COMPASS_POINTS[Math.round(degrees / 45) % COMPASS_POINTS.length];
}
