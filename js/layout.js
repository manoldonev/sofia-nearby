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

// `points` are the stops' sketch positions, most important first; `frame` is {halfWidth, halfHeight}.
export function placeBoxes(points, { width, height, frame }) {
  const offsets = candidateOffsets(width, height);
  const boxes = [];
  const inside = (x, y) => Math.abs(x) + width / 2 <= frame.halfWidth - GAP && Math.abs(y) + height / 2 <= frame.halfHeight - GAP;
  const hitsBox = (x, y) => boxes.some((box) => Math.abs(box.x - x) < width + GAP && Math.abs(box.y - y) < height + GAP);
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
