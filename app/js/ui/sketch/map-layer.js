import { offsetMeters } from "../../core/geo.js";
import { svg } from "../dom.js";
import { insideFrame, pointList, round1, SKETCH_FRAME } from "./layout.js";

const { halfWidth: SKETCH_HALF_WIDTH, halfHeight: SKETCH_HALF_HEIGHT } = SKETCH_FRAME;
const STREET_LABEL_LIMIT = 12;
const STREET_LABEL_SPACING = 50;
const STREET_LABEL_MARGIN = 6;
const STREET_LABEL_UNITS_PER_CHAR = 4.5;
const STREET_PREFIX = /^(бул\.|ул\.|пл\.)\s*/u;
const MAJOR_LABEL_OVERHANG = 0.6;
const STREET_LABEL_MAX_BEND = (25 * Math.PI) / 180;
const PARK_LABEL_UNITS_PER_CHAR = 6.9;
const CULL_MARGIN = 10;
const angleOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turn = (x, y) => Math.abs(((x - y + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

// The longest stretch of a street, inside the frame, that stays close to one heading.
export function straightestRun(points) {
  let best = null;
  for (let i = 0; i < points.length - 1; i++) {
    if (!insideFrame(points[i], STREET_LABEL_MARGIN)) continue;
    const heading = angleOf(points[i], points[i + 1]);
    for (let j = i + 1; j < points.length; j++) {
      if (!insideFrame(points[j], STREET_LABEL_MARGIN) || turn(angleOf(points[j - 1], points[j]), heading) > STREET_LABEL_MAX_BEND) break;
      const length = Math.hypot(points[j][0] - points[i][0], points[j][1] - points[i][1]);
      if (!best || length > best.length) best = { a: points[i], b: points[j], length };
    }
  }
  return best;
}

function streetLabels(projected) {
  const candidates = projected
    .filter((street) => street.name)
    .map((street) => ({ ...street, name: street.name.replace(STREET_PREFIX, "") }))
    .map((street) => {
      const best = straightestRun(street.points);
      // OSM splits boulevards at every junction, so their names may run past one piece.
      const needed = street.name.length * STREET_LABEL_UNITS_PER_CHAR * (street.kind === 0 ? MAJOR_LABEL_OVERHANG : 1);
      return best && best.length >= needed && { ...best, street };
    })
    .filter(Boolean)
    .sort((x, y) => x.street.kind - y.street.kind || y.length - x.length);

  const labels = [];
  const named = new Set();
  for (const { a, b, street } of candidates) {
    if (labels.length >= STREET_LABEL_LIMIT || named.has(street.name)) continue;
    const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
    if (labels.some((label) => Math.hypot(label.x - x, label.y - y) < STREET_LABEL_SPACING)) continue;
    let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90) angle -= 180;
    if (angle < -90) angle += 180;
    named.add(street.name);
    labels.push({ x, y, angle, name: street.name });
  }
  return labels.map(({ x, y, angle, name }) =>
    svg("text", { class: "street-label", x: round1(x), y: round1(y), transform: `rotate(${round1(angle)} ${round1(x)} ${round1(y)})`, "text-anchor": "middle", dy: 2 }, name));
}

function parkLayer(areas, project) {
  return areas.map(({ name, points }) => {
    const projected = points.map(project);
    const xs = projected.map((p) => p[0]);
    const ys = projected.map((p) => p[1]);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const x = Math.max(left, -SKETCH_HALF_WIDTH) / 2 + Math.min(right, SKETCH_HALF_WIDTH) / 2;
    const y = Math.max(top, -SKETCH_HALF_HEIGHT) / 2 + Math.min(bottom, SKETCH_HALF_HEIGHT) / 2;
    const roomy = Math.min(right, SKETCH_HALF_WIDTH) - Math.max(left, -SKETCH_HALF_WIDTH) >= name.length * PARK_LABEL_UNITS_PER_CHAR;
    return [
      svg("polygon", { class: "park", points: pointList(projected) }),
      name && roomy && insideFrame([x, y]) && svg("text", { class: "park-label", x: round1(x), y: round1(y), "text-anchor": "middle" }, name),
    ];
  });
}

// Drops features that cannot reach the frame, so the browser draws only what shows.
function crossesFrame(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return Math.min(...xs) < SKETCH_HALF_WIDTH + CULL_MARGIN && Math.max(...xs) > -SKETCH_HALF_WIDTH - CULL_MARGIN
    && Math.min(...ys) < SKETCH_HALF_HEIGHT + CULL_MARGIN && Math.max(...ys) > -SKETCH_HALF_HEIGHT - CULL_MARGIN;
}

export function mapLayer({ streets, areas: allAreas }, position, toFrame) {
  const project = (point) => toFrame(offsetMeters(position, point));
  const projected = streets.map((street) => ({ ...street, points: street.points.map(project) })).filter((street) => crossesFrame(street.points));
  const areas = allAreas.filter((area) => crossesFrame(area.points.map(project)));
  const major = projected.filter((street) => street.kind < 2);
  const minor = projected.filter((street) => street.kind === 2);
  return svg("g", { class: "sketch-map", "clip-path": "url(#sketch-clip)", "aria-hidden": "true" },
    svg("g", { filter: "url(#wobble)" },
      parkLayer(areas, project).map((park) => park[0]),
      minor.map(({ points }) => svg("polyline", { class: "street minor", points: pointList(points) })),
      // Streets are drawn twice, a wide ink stroke under a narrower paper stroke, so each reads
      // as a pair of kerbs and crossings open up like a hand-drawn junction.
      major.map(({ kind, points }) => svg("polyline", { class: `street kerb kind-${kind}`, points: pointList(points) })),
      major.map(({ kind, points }) => svg("polyline", { class: `street road kind-${kind}`, points: pointList(points) }))),
    parkLayer(areas, project).map((park) => park[1]),
    streetLabels(projected));
}
