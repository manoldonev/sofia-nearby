import { classes, svg } from "../dom.js";
import { where } from "../parts.js";
import { insideFrame, overlaps, placeBoxes, round1, SKETCH_FRAME } from "./layout.js";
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
// Rough widths of the sketch's label text per character, in SVG units, to keep other labels clear.
const DESTINATION_CHAR_WIDTH = 7;
const NOTE_CHAR_WIDTH = 6;
const TEXT_HEIGHT = 13;

const textRect = (x, y, width, anchor) => {
  const x1 = anchor === "end" ? x - width : anchor === "middle" ? x - width / 2 : x;
  return { x1, y1: y - TEXT_HEIGHT + 3, x2: x1 + width, y2: y + 3 };
};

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

// Returns the marker and the rectangles its label and arrow take, for the other labels to avoid.
function destinationMarker(offset, label, project) {
  const [x, y] = project(offset);
  if (x === 0 && y === 0) return null;
  if (insideFrame([x, y], DESTINATION_INSET)) {
    return {
      node: svg("g", { class: "sketch-destination", "aria-hidden": "true" },
        svg("path", { d: `M${round1(x - 4)},${round1(y - 4)} L${round1(x + 4)},${round1(y + 4)} M${round1(x + 4)},${round1(y - 4)} L${round1(x - 4)},${round1(y + 4)}` }),
        svg("text", { x: round1(x), y: round1(y - 7), "text-anchor": "middle" }, label)),
      taken: [textRect(x, y - 7, label.length * DESTINATION_CHAR_WIDTH, "middle"), { x1: x - 5, y1: y - 5, x2: x + 5, y2: y + 5 }],
    };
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
  const text = `towards ${label}`;
  return {
    node: svg("g", { class: "sketch-destination", "aria-hidden": "true" },
      svg("path", { class: "dashed", d: `M${round1(sx)},${round1(sy)} L${round1(ex)},${round1(ey)}` }),
      svg("path", { d: `M${head(1)} L${round1(ex)},${round1(ey)} L${head(-1)}` }),
      svg("text", { x: round1(textX), y: round1(textY), "text-anchor": leftward ? "end" : "start" }, text)),
    taken: [
      textRect(textX, textY, text.length * DESTINATION_CHAR_WIDTH, leftward ? "end" : "start"),
      { x1: Math.min(sx, ex) - 5, y1: Math.min(sy, ey) - 5, x2: Math.max(sx, ex) + 5, y2: Math.max(sy, ey) + 5 },
    ],
  };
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
  const destinationMark = destinationOffset ? destinationMarker(destinationOffset, destination.label, toFrame) : null;
  const visibleHalfWidthMeters = SKETCH_HALF_WIDTH / unitsPerMeter;
  const scaleMeters = SCALE_BAR_STEPS.findLast((step) => step <= visibleHalfWidthMeters / 3) ?? SCALE_BAR_STEPS[0];
  const scaleLength = round1(scaleMeters * unitsPerMeter);
  const scaleText = `${scaleMeters} m`;
  const barX = -SKETCH_HALF_WIDTH + 8;
  const scaleRect = (barY) => ({ x1: barX, y1: barY - TEXT_HEIGHT, x2: barX + scaleLength + 4 + scaleText.length * NOTE_CHAR_WIDTH, y2: barY + 3 });
  // The scale bar takes the bottom-left corner unless the destination's label is there.
  const barY = [SKETCH_HALF_HEIGHT - 8, -SKETCH_HALF_HEIGHT + 16]
    .find((y) => !destinationMark?.taken.some((rect) => overlaps(rect, scaleRect(y)))) ?? SKETCH_HALF_HEIGHT - 8;
  const spots = cards.map(({ stop }) => place(stop));
  const boxes = placeBoxes(spots, {
    width: BADGE_WIDTH,
    height: BADGE_HEIGHT,
    frame: { halfWidth: SKETCH_HALF_WIDTH, halfHeight: SKETCH_HALF_HEIGHT },
    avoid: [scaleRect(barY), ...(destinationMark?.taken ?? [])],
  });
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
    svg("text", { class: "sketch-note", x: barX + scaleLength + 4, y: barY }, scaleText),
    svg("text", { class: "sketch-note", x: SKETCH_HALF_WIDTH - 8, y: -SKETCH_HALF_HEIGHT + 12, "text-anchor": "end" }, "N ↑"),
    quietMarks,
    stopBoxes,
    destinationMark?.node,
    svg("g", { class: "sketch-you", "aria-hidden": "true" },
      svg("circle", { cx: you.x, cy: you.y, r: YOU_RADIUS }),
      svg("text", { x: you.x, y: you.y - YOU_RADIUS - 4, "text-anchor": "middle" }, "you")));
}
