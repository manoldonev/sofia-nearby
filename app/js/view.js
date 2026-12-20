import { announce, classes, html, localName, present, svg } from "./dom.js";
import { firstCatchable, formatClock, formatMinutes, formatWaits, roundDistance, titleCase } from "./core/format.js";
import { offsetMeters, walkSeconds } from "./core/geo.js";
import { placeBoxes, SKETCH_FRAME } from "./layout.js";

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
const HEADER_GAP_PX = 8;
const STREET_LABEL_LIMIT = 12;
const STREET_LABEL_SPACING = 50;
const STREET_LABEL_MARGIN = 6;
const STREET_LABEL_UNITS_PER_CHAR = 4.5;
const STREET_PREFIX = /^(бул\.|ул\.|пл\.)\s*/u;
const MAJOR_LABEL_OVERHANG = 0.6;
const STREET_LABEL_MAX_BEND = (25 * Math.PI) / 180;
const PARK_LABEL_UNITS_PER_CHAR = 6.9;
const SCALE_BAR_STEPS = [50, 100, 200, 500, 1000];
const CULL_MARGIN = 10;
const MIN_TEXT_CONTRAST = 4.5;
const DARK_TEXT = "101820";
const LIGHT_TEXT = "FFFFFF";

const round1 = (value) => Math.round(value * 10) / 10;
const cardId = (code) => `stop-${code}`;
const walkText = (meters) => `${roundDistance(meters)} m walk`;
const where = (stop) => `${walkText(stop.distance)} ${stop.direction}`;
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function luminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

// The operator's colors keep the fill; the text flips to dark where white would be unreadable.
function readableText(background, text) {
  if (contrast(background, text) >= MIN_TEXT_CONTRAST) return text;
  return contrast(background, DARK_TEXT) >= contrast(background, LIGHT_TEXT) ? DARK_TEXT : LIGHT_TEXT;
}

function routeBadge(route) {
  return html("span", { class: "route-badge", style: { background: `#${route.color}`, color: `#${readableText(route.color, route.textColor)}` } }, route.name);
}

function waitsText(times, now, walk) {
  const { parts, showMinuteUnit } = formatWaits(times, now, walk);
  const spans = parts.flatMap((part, index) => [
    index > 0 && " · ",
    html("span", { class: classes(part.missed && "missed") }, part.text, part.missed && html("span", { class: "sr-only" }, " (too soon to catch)")),
  ]);
  return html("span", { class: "waits" }, spans, showMinuteUnit && html("small", {}, " min"));
}

function departureRow({ route, destination, times }, now, walk) {
  return html("div", { class: "departure" },
    routeBadge(route),
    html("span", { class: "destination" }, sentence(route.kind || ""), destination && [" to ", localName(titleCase(destination))]),
    waitsText(times, now, walk));
}

function stopCard({ stop, lines, towards }, board) {
  const walk = walkSeconds(stop.distance);
  const selected = board.selected === stop.code;
  const byFirstCatchable = lines.toSorted((a, b) => firstCatchable(a.times, board.now, walk) - firstCatchable(b.times, board.now, walk));
  return html("section", {
    class: classes("stop", selected && "selected"),
    id: cardId(stop.code),
    "data-code": stop.code,
    "aria-labelledby": `${cardId(stop.code)}-name`,
    "aria-current": selected ? "true" : undefined,
  },
    html("div", { class: "stop-head" },
      html("span", { class: "stop-code" }, stop.code),
      html("h2", { class: "stop-name", id: `${cardId(stop.code)}-name`, tabindex: -1 }, localName(titleCase(stop.name))),
      html("span", { class: "stop-distance" }, where(stop))),
    towards.length > 0 && html("div", { class: "towards" }, "toward ", towards.flatMap((name, index) => [index > 0 && " · ", localName(titleCase(name))])),
    byFirstCatchable.map((line) => departureRow(line, board.now, walk)));
}

function quietSummary(stops, afterCards) {
  const count = `${stops.length}${afterCards ? " more" : ""} ${stops.length === 1 ? "stop" : "stops"}`;
  return html("section", { class: "stop quiet" },
    html("h2", { class: "stop-name" }, `${count} with no live arrivals in the next hour`),
    html("div", { class: "note" },
      stops.flatMap((stop, index) => [index > 0 && " · ", localName(titleCase(stop.name)), ` ${stop.code} (${roundDistance(stop.distance)} m)`])));
}

function stopRef({ code, name }) {
  return [code && html("span", { class: "stop-code small" }, code), code ? " " : "", localName(titleCase(name))];
}

function transitOption(option, now, hero = false) {
  const { route, headsign, board, metro, surface } = option;
  const next = metro ?? surface;
  const exit = (next ?? option).alight;
  const title = next
    ? [`${sentence(route.kind)} to `, localName(titleCase(next.board.name)), `, then ${next.route.name} to `, localName(titleCase(next.headsign))]
    : [`${sentence(route.kind)} to `, localName(titleCase(headsign))];
  const scheduled = option.kind.startsWith("metro") ? "scheduled " : "";
  const leaveIn = board.time - now - board.walk;
  const key = [option.kind, route.name, headsign, next?.route.name ?? ""].join("|");
  // A live row opens its stop's card; a metro row has no card, so it is not a button.
  const rowClass = classes("option", option.hurry && "hurry", hero && "hero");
  const row = board.code
    ? ["button", { type: "button", class: rowClass, "data-code": board.code, "data-scroll": "", "data-option": key }]
    : ["div", { class: rowClass, "data-option": key }];
  return html(...row,
    html("span", { class: "option-badges" }, routeBadge(route), next && routeBadge(next.route)),
    html("span", { class: "option-body" },
      html("span", { class: "option-title" }, title),
      html("span", { class: "option-detail" },
        stopRef(board), ` · ${formatMinutes(board.walk)} walk`, board.toward && [" · toward ", localName(titleCase(board.toward))]),
      html("span", { class: "option-detail" }, "get off at ", localName(titleCase(exit.name)), ` · ${formatMinutes(exit.walk)} walk`),
      html("span", { class: "option-detail" },
        option.hurry
          ? html("strong", { class: "leave-now" }, "Leave now")
          : html("strong", { class: "leave-in" }, `Leave in ${formatMinutes(leaveIn)}`),
        ` · ${scheduled}departs ${formatClock(board.time)}`, next && ` · change ${formatClock(next.board.time)}`, ` · arrive ~${formatClock(option.arrival)}`)),
    tripTotal(option.arrival - now));
}

function tripTotal(seconds) {
  return html("span", { class: "option-total" }, html("small", {}, "arrive in"), formatMinutes(seconds));
}

function walkOption(option, now, hero = false) {
  const distance = option.meters < 1000 ? `${roundDistance(option.meters)} m` : `${(option.meters / 1000).toFixed(1)} km`;
  return html("div", { class: classes("option", hero && "hero") },
    html("span", { class: "route-badge walk-badge" }, "Walk"),
    html("span", { class: "option-body" },
      html("span", { class: "option-title" }, `Walk all the way · ${distance}`),
      html("span", { class: "option-detail" }, `arrive ~${formatClock(option.arrival)}`)),
    tripTotal(option.arrival - now));
}

const optionRow = (option, now, hero) => (option.kind === "walk" ? walkOption(option, now, hero) : transitOption(option, now, hero));

// The best trip is the answer; the runner-up says what missing it costs; the rest wait behind a tap.
function rankedOptions([best, runnerUp, ...rest], now) {
  const missCost = runnerUp && Math.round((runnerUp.arrival - best.arrival) / 60);
  return [
    optionRow(best, now, true),
    runnerUp && html("p", { class: "note miss-cost" }, missCost > 0 ? `Next best arrives ${missCost} min later:` : "Next best arrives about the same time:"),
    runnerUp && optionRow(runnerUp, now, false),
    rest.length > 0 && html("details", { class: "more-options", open: moreOptionsOpen ? "" : undefined },
      html("summary", { "data-option": "more" }, `Other ways (${rest.length})`),
      rest.map((option) => optionRow(option, now, false))),
  ];
}

// Kept across rebuilds, so an update never folds the list a reader opened.
let moreOptionsOpen = false;

function emptyOptionsText({ livePending, liveMissing, canWiden }) {
  if (livePending || liveMissing) return "No metro trip or walk fits; buses, trams and trolleys show once live data is in.";
  return canWiden ? "No trip from the stops in range. Try a wider radius." : "No trip with at most one change found from here.";
}

function optionList({ options, destination, livePending, liveMissing, canWiden, now }) {
  return html("section", { class: "options", "aria-labelledby": "options-title" },
    html("h2", { class: "options-title", id: "options-title", tabindex: -1 }, "To ", localName(destination.label)),
    livePending && html("p", { class: "note" }, "Loading buses, trams and trolleys…"),
    liveMissing && html("p", { class: "note" }, "No live data: buses, trams and trolleys are left out."),
    options.length === 0
      ? html("p", { class: "note" }, emptyOptionsText({ livePending, liveMissing, canWiden }))
      : rankedOptions(options, now),
    html("p", { class: "note fine-print" }, "Direct trips, plus one change to or from the metro. Arrival times are estimates; metro times come from the timetable."));
}

function badgeRect(className, x, y, padding) {
  const width = BADGE_WIDTH + 2 * padding;
  const height = BADGE_HEIGHT + 2 * padding;
  return svg("rect", { class: className, x: round1(x - width / 2), y: round1(y - height / 2), width, height });
}

const insideFrame = ([x, y], margin = 0) => Math.abs(x) < SKETCH_HALF_WIDTH - margin && Math.abs(y) < SKETCH_HALF_HEIGHT - margin;
const pointList = (points) => points.map((p) => p.join(",")).join(" ");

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

const angleOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turn = (x, y) => Math.abs(((x - y + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

// The longest stretch of a street, inside the frame, that stays close to one heading.
function straightestRun(points) {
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

function mapLayer({ streets, areas: allAreas }, position, toFrame) {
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

function sketch({ cards, quiet, frame, selected, destination, destinationOffset, map, position }) {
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

// Same elements, attributes and nesting; text may differ.
function sameShape(current, next) {
  if (current.length !== next.length) return false;
  return [...next].every((node, index) => {
    const old = current[index];
    if (old.nodeType !== node.nodeType) return false;
    if (node.nodeType === Node.TEXT_NODE) return true;
    if (old.nodeName !== node.nodeName || old.attributes.length !== node.attributes.length) return false;
    for (const { name, value } of node.attributes) if (old.getAttribute(name) !== value) return false;
    return sameShape(old.childNodes, node.childNodes);
  });
}

function patchText(container, nodes) {
  const texts = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) found.push(walker.currentNode);
    return found;
  };
  const fresh = nodes.flatMap((node) => (node.nodeType === Node.TEXT_NODE ? [node] : texts(node)));
  texts(container).forEach((text, index) => {
    if (text.nodeValue !== fresh[index].nodeValue) text.nodeValue = fresh[index].nodeValue;
  });
}

export function createView({ radii, onRadiusChange, onRefresh, onSelectStop }) {
  const pinned = document.getElementById("pinned");
  const list = document.getElementById("list");
  list.addEventListener("toggle", (event) => {
    if (event.target.matches?.(".more-options")) moreOptionsOpen = event.target.open;
  }, true);
  const status = document.getElementById("status");
  const chips = document.getElementById("chips");
  const refresh = document.getElementById("refresh");
  const asOf = document.getElementById("as-of");

  const radiusButtons = radii.map((radius) => html("button", { type: "button", "data-radius": radius }, `${radius} m`));
  chips.replaceChildren(...radiusButtons);

  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--header-height", `${pinned.offsetHeight + HEADER_GAP_PX}px`);
  }).observe(pinned);

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const scrollToStop = (code) => document.getElementById(cardId(code))?.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });

  const select = (target) => {
    const element = target.closest("[data-code]");
    if (!element) return;
    const { code } = element.dataset;
    onSelectStop(code);
    if (element.hasAttribute("data-scroll")) scrollToStop(code);
    // From an option, the reader goes on to that stop's departures.
    if (element.matches(".option, .sketch-stop")) document.getElementById(`${cardId(code)}-name`)?.focus({ preventScroll: true });
  };

  chips.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-radius]");
    if (button) onRadiusChange(Number(button.dataset.radius));
  });
  refresh.addEventListener("click", onRefresh);
  list.addEventListener("click", (event) => select(event.target));
  list.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.closest(".sketch-stop")) {
      event.preventDefault();
      select(event.target);
    }
  });

  return {
    showRadius(current) {
      for (const button of radiusButtons) {
        const on = Number(button.dataset.radius) === current;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      }
    },

    showDataDate(date) {
      asOf.textContent = date;
    },

    showStatus({ text, problem }) {
      status.textContent = text;
      status.classList.toggle("problem", problem);
    },

    // aria-disabled rather than disabled, so a focused button keeps focus through each poll.
    setRefreshing(refreshing) {
      refresh.setAttribute("aria-disabled", String(refreshing));
    },

    announce,

    showMessage(text) {
      list.replaceChildren(html("p", { class: "message" }, text));
    },

    // The board is rebuilt from scratch, but only swapped in when it differs from what is
    // shown, so a screen reader's place and keyboard focus survive the 10 s clock ticks.
    showBoard(board) {
      const nodes = present([
        board.notice && html("p", { class: "message" }, board.notice),
        board.widened && html("p", { class: "message" }, `No stops within ${board.radius} m. Showing the nearest ${board.cards.length + board.quiet.length}.`),
        board.options && optionList(board),
        sketch(board),
        board.cards.map((card) => stopCard(card, board)),
        board.quiet.length > 0 && quietSummary(board.quiet, board.cards.length > 0),
      ]);
      const focused = document.activeElement?.closest?.("[data-option], .sketch-stop, [id]");
      const focusKey = focused && list.contains(focused) && (
        focused.dataset.option !== undefined ? `[data-option="${CSS.escape(focused.dataset.option)}"]`
          : focused.matches(".sketch-stop") ? `.sketch-stop[data-code="${CSS.escape(focused.dataset.code)}"]`
            : `#${CSS.escape(focused.id)}`);
      // Most updates only change countdown text, patched in place; a block whose structure
      // changed (a card gaining a departure) is swapped alone; anything else rebuilds.
      const current = [...list.children];
      const sameBlocks = current.length === nodes.length
        && nodes.every((node, index) => node.nodeName === current[index].nodeName && node.id === current[index].id && node.getAttribute("class")?.split(" ")[0] === current[index].getAttribute("class")?.split(" ")[0]);
      if (sameBlocks) {
        nodes.forEach((node, index) => {
          if (sameShape([current[index]], [node])) patchText(current[index], [node]);
          else current[index].replaceWith(node);
        });
      } else list.replaceChildren(...nodes);
      if (focusKey && !list.contains(document.activeElement)) list.querySelector(focusKey)?.focus({ preventScroll: true });
    },

    focusOptions() {
      const title = list.querySelector("#options-title");
      title?.focus();
      return Boolean(title);
    },
  };
}
