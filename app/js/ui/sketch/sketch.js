import { classes, svg } from "../dom.js";
import { where } from "../parts.js";
import { insideFrame, placeBoxes, round1, SKETCH_FRAME } from "./layout.js";
import { mapLayer } from "./map-layer.js";

// The sketch is a north-up frame in SVG units, fitted around you and the stops.
const SKETCH_HALF_WIDTH = SKETCH_FRAME.halfWidth;

const SKETCH_HALF_HEIGHT = SKETCH_FRAME.halfHeight;
const BADGE_WIDTH = 38;
const BADGE_HEIGHT = 19;
const BADGE_HIT_PADDING = 4;
const LABEL_SHIFT = 4.5;
const QUIET_DOT_RADIUS = 2.5;
const YOU_RADIUS = 4;
const DESTINATION_INSET = 14;
const ARROW_LENGTH = 34;
const WOBBLE = 2.2;
const SCALE_BAR_STEPS = [50, 100, 200, 500, 1000];

function badgeRect(className, x, y, padding) {
  const width = BADGE_WIDTH + 2 * padding;
  const height = BADGE_HEIGHT + 2 * padding;
  return svg("rect", { class: className, x: round1(x - width / 2), y: round1(y - height / 2), width, height });
}

// Where the ray from the center toward (dx, dy) leaves the frame, pulled in by `inset`.
function frameEdge(dx, dy, inset) {
  const t = Math.min((SKETCH_HALF_WIDTH - inset) / Math.abs(dx || 1e-9), (SKETCH_HALF_HEIGHT - inset) / Math.abs(dy || 1e-9));
  return [dx * t, dy * t];
}

function destinationMarker(offset, label, project) {
  const [x, y] = project(offset);
  if (x === 0 && y === 0) return null;
  if (insideFrame([x, y], DESTINATION_INSET)) {
    return svg("g", { class: "sketch-destination", "aria-hidden": "true" },
      svg("path", { d: `M${round1(x - 4)},${round1(y - 4)} L${round1(x + 4)},${round1(y + 4)} M${round1(x + 4)},${round1(y - 4)} L${round1(x - 4)},${round1(y + 4)}` }),
      svg("text", { x: round1(x), y: round1(y - 7), "text-anchor": "middle" }, label));
  }
  const length = Math.hypot(x, y);
  const [ex, ey] = frameEdge(x, y, DESTINATION_INSET);
  const [ux, uy] = [x / length, y / length];
  const [sx, sy] = [ex - ux * ARROW_LENGTH, ey - uy * ARROW_LENGTH];
  const head = (side) => `${round1(ex - ux * 6 + side * uy * 4)},${round1(ey - uy * 6 - side * ux * 4)}`;
  // The label sits beside the arrowhead, on the side facing the middle of the frame.
  const leftward = ex > 0;
  const textX = ex + (leftward ? -8 : 8);
  const textY = ey + (uy < 0 ? 10 : -2);
  return svg("g", { class: "sketch-destination", "aria-hidden": "true" },
    svg("path", { class: "dashed", d: `M${round1(sx)},${round1(sy)} L${round1(ex)},${round1(ey)}` }),
    svg("path", { d: `M${head(1)} L${round1(ex)},${round1(ey)} L${head(-1)}` }),
    svg("text", { x: round1(textX), y: round1(textY), "text-anchor": leftward ? "end" : "start" }, `towards ${label}`));
}

export function sketch({ cards, quiet, frame, selected, destination, destinationOffset, map, position }) {
  const { center, unitsPerMeter } = frame;
  const toFrame = ({ east, north }) => [round1((east - center.east) * unitsPerMeter), round1(-(north - center.north) * unitsPerMeter)];
  const place = ({ offset }) => {
    const [x, y] = toFrame(offset);
    return { x, y };
  };
  const you = place({ offset: { east: 0, north: 0 } });

  const quietMarks = quiet.map((stop) => {
    const { x, y } = place(stop);
    return svg("circle", { class: "sketch-quiet", cx: x, cy: y, r: QUIET_DOT_RADIUS });
  });
  // Paired stops across a street sit metres apart: a box that would cover another moves to a
  // free spot nearby, with a tick back to where the stop really is.
  const spots = cards.map(({ stop }) => place(stop));
  const boxes = placeBoxes(spots, { width: BADGE_WIDTH, height: BADGE_HEIGHT, frame: { halfWidth: SKETCH_HALF_WIDTH, halfHeight: SKETCH_HALF_HEIGHT } });
  const placed = cards.map(({ stop }, index) => ({ stop, at: spots[index], ...boxes[index] }));
  const edgeToward = (at, x, y) => [
    Math.max(x - BADGE_WIDTH / 2, Math.min(x + BADGE_WIDTH / 2, at.x)),
    Math.max(y - BADGE_HEIGHT / 2, Math.min(y + BADGE_HEIGHT / 2, at.y)),
  ];
  // Drawn farthest first, so the nearest stop stays on top if a crowded frame forces an overlap.
  const stopBoxes = placed.toReversed().map(({ stop, at, x, y }) => {
    return svg("g", {
      class: classes("sketch-stop", selected === stop.code && "selected"),
      "aria-current": selected === stop.code ? "true" : undefined,
      "data-code": stop.code,
      "data-scroll": "",
      role: "button",
      tabindex: 0,
      // The name stays out: a flat label cannot carry lang="bg"; the code leads to the card.
      "aria-label": `Stop ${stop.code}, ${where(stop)}`,
    },
      (x !== at.x || y !== at.y) && svg("line", { class: "tick", x1: at.x, y1: at.y, x2: edgeToward(at, x, y)[0], y2: edgeToward(at, x, y)[1] }),
      svg("circle", { class: "spot", cx: at.x, cy: at.y, r: 1.6 }),
      badgeRect("hit-area", x, y, BADGE_HIT_PADDING),
      svg("g", { filter: "url(#wobble)" }, badgeRect("badge", x, y, 0)),
      svg("text", { x, y: y + LABEL_SHIFT, "text-anchor": "middle" }, stop.code));
  });

  const visibleHalfWidthMeters = SKETCH_HALF_WIDTH / unitsPerMeter;
  const scaleMeters = SCALE_BAR_STEPS.findLast((step) => step <= visibleHalfWidthMeters / 3) ?? SCALE_BAR_STEPS[0];
  const scaleLength = round1(scaleMeters * unitsPerMeter);
  const [barX, barY] = [-SKETCH_HALF_WIDTH + 8, SKETCH_HALF_HEIGHT - 8];
  return svg("svg", {
    class: "sketch",
    viewBox: `${-SKETCH_HALF_WIDTH} ${-SKETCH_HALF_HEIGHT} ${2 * SKETCH_HALF_WIDTH} ${2 * SKETCH_HALF_HEIGHT}`,
    role: "group",
    "aria-label": "Sketch of the stops around you, north up",
  },
    svg("defs", {},
      svg("clipPath", { id: "sketch-clip" }, svg("rect", { x: -SKETCH_HALF_WIDTH, y: -SKETCH_HALF_HEIGHT, width: 2 * SKETCH_HALF_WIDTH, height: 2 * SKETCH_HALF_HEIGHT })),
      svg("filter", { id: "wobble", x: "-5%", y: "-5%", width: "110%", height: "110%" },
        svg("feTurbulence", { type: "fractalNoise", baseFrequency: 0.05, numOctaves: 2, seed: 7 }),
        svg("feDisplacementMap", { in: "SourceGraphic", scale: WOBBLE })),
    ),
    map && mapLayer(map, position, toFrame),
    svg("path", { class: "sketch-scale", d: `M${barX},${barY - 3} L${barX},${barY} L${barX + scaleLength},${barY} L${barX + scaleLength},${barY - 3}` }),
    svg("text", { class: "sketch-note", x: barX + scaleLength + 4, y: barY }, `${scaleMeters} m`),
    svg("text", { class: "sketch-note", x: SKETCH_HALF_WIDTH - 8, y: -SKETCH_HALF_HEIGHT + 12, "text-anchor": "end" }, "N ↑"),
    quietMarks,
    stopBoxes,
    destinationOffset && destinationMarker(destinationOffset, destination.label, toFrame),
    svg("g", { class: "sketch-you", "aria-hidden": "true" },
      svg("circle", { cx: you.x, cy: you.y, r: YOU_RADIUS }),
      svg("text", { x: you.x, y: you.y - YOU_RADIUS - 4, "text-anchor": "middle" }, "you")));
}
