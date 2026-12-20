// Places stop-code boxes on the sketch so that none covers another or leaves the frame.

const GAP = 2;
const MAX_RING = 3;

// Spots around a stop, nearest first: the stop itself, then rings of box-sized steps.
function candidateOffsets(width, height) {
  const offsets = [[0, 0]];
  for (let ring = 1; ring <= MAX_RING; ring++) {
    const ringOffsets = [];
    for (let dy = -ring; dy <= ring; dy++) {
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        ringOffsets.push([dx * (width + GAP) / 2 * (dy === 0 ? 2 : 1), dy * (height + GAP)]);
      }
    }
    ringOffsets.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    offsets.push(...ringOffsets);
  }
  return offsets;
}

// `points` are the stops' sketch positions, most important first; `frame` is {halfWidth, halfHeight};
// `avoid` lists rectangles {x1, y1, x2, y2} already taken by other labels.
export function placeBoxes(points, { width, height, frame, avoid = [] }) {
  const offsets = candidateOffsets(width, height);
  const boxes = [];
  const inside = (x, y) => Math.abs(x) + width / 2 <= frame.halfWidth - GAP && Math.abs(y) + height / 2 <= frame.halfHeight - GAP;
  const hitsBox = (x, y) => boxes.some((box) => Math.abs(box.x - x) < width + GAP && Math.abs(box.y - y) < height + GAP)
    || avoid.some((rect) => overlaps(rect, { x1: x - width / 2 - GAP, y1: y - height / 2 - GAP, x2: x + width / 2 + GAP, y2: y + height / 2 + GAP }));
  const coversSpot = (x, y, own) => points.some((point, index) => index !== own && Math.abs(point.x - x) < width / 2 && Math.abs(point.y - y) < height / 2);
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

  for (const [index, point] of points.entries()) {
    const spots = offsets.map(([dx, dy]) => ({ x: point.x + dx, y: point.y + dy })).filter(({ x, y }) => inside(x, y));
    const free = spots.find(({ x, y }) => !hitsBox(x, y) && !coversSpot(x, y, index))
      ?? spots.find(({ x, y }) => !hitsBox(x, y))
      ?? { x: clamp(point.x, frame.halfWidth - width / 2 - GAP), y: clamp(point.y, frame.halfHeight - height / 2 - GAP) };
    boxes.push({ x: Math.round(free.x * 10) / 10, y: Math.round(free.y * 10) / 10 });
  }
  return boxes;
}

export const overlaps = (a, b) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

export const SKETCH_FRAME = { halfWidth: 160, halfHeight: 120 };
// Room at the frame's edge for a stop's box, and a nudge row beside it.
const FIT_PADDING_X = 42;
const FIT_PADDING_Y = 32;
// The tightest view: a lone stop next to you still shows a few blocks around.
const MIN_HALF_SPAN_M = 120;

// The view that fits you and the stops: its center, in meters east and north of you, and its zoom.
export function sketchFrame(offsets) {
  const points = [{ east: 0, north: 0 }, ...offsets];
  const span = (key) => {
    const values = points.map((point) => point[key]);
    const [low, high] = [Math.min(...values), Math.max(...values)];
    return { middle: (low + high) / 2, half: Math.max((high - low) / 2, MIN_HALF_SPAN_M) };
  };
  const east = span("east");
  const north = span("north");
  const unitsPerMeter = Math.min(
    (SKETCH_FRAME.halfWidth - FIT_PADDING_X) / east.half,
    (SKETCH_FRAME.halfHeight - FIT_PADDING_Y) / north.half,
  );
  return { center: { east: east.middle, north: north.middle }, unitsPerMeter };
}

// The frame's half width and half height in meters, for loading the map tiles it shows.
export const frameHalfExtentMeters = ({ unitsPerMeter }) => ({
  east: SKETCH_FRAME.halfWidth / unitsPerMeter,
  north: SKETCH_FRAME.halfHeight / unitsPerMeter,
});

export const round1 = (value) => Math.round(value * 10) / 10;
export const insideFrame = ([x, y], margin = 0) => Math.abs(x) < SKETCH_FRAME.halfWidth - margin && Math.abs(y) < SKETCH_FRAME.halfHeight - margin;
export const pointList = (points) => points.map((p) => p.join(",")).join(" ");
