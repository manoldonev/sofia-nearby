import { formatWaits, roundDistance, titleCase } from "./format.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const RADAR_RING = 100;
const RADAR_PADDING = 12;
const RADAR_EXTENT = RADAR_RING + RADAR_PADDING;
const BADGE_WIDTH = 26;
const BADGE_HEIGHT = 13;
const BADGE_HIT_PADDING = 4;
const LABEL_SHIFT = 3;
const QUIET_DOT_RADIUS = 2.5;
const YOU_RADIUS = 5;

const isAbsent = (value) => value === undefined || value === null || value === false;
const present = (children) => children.flat().filter((child) => !isAbsent(child));

function build(node, attributes, children) {
  for (const [name, value] of Object.entries(attributes)) {
    if (isAbsent(value)) continue;
    if (name === "style") Object.assign(node.style, value);
    else node.setAttribute(name, value);
  }
  node.append(...present(children));
  return node;
}

const html = (tag, attributes = {}, ...children) => build(document.createElement(tag), attributes, children);
const svg = (tag, attributes = {}, ...children) => build(document.createElementNS(SVG_NS, tag), attributes, children);
const classes = (...names) => names.filter(Boolean).join(" ");
const round1 = (value) => Math.round(value * 10) / 10;
const cardId = (code) => `stop-${code}`;
const where = (stop) => `${roundDistance(stop.distance)} m ${stop.direction}`;

function departureRow({ route, destination, times }, now) {
  const waits = formatWaits(times, now);
  const heading = destination ? titleCase(destination) : "";
  const label = [route.kind, heading && `to ${heading}`].filter(Boolean).join(" ");
  return html("div", { class: "departure" },
    html("span", { class: "route-badge", style: { background: `#${route.color}`, color: `#${route.textColor}` } }, route.name),
    html("span", { class: "destination" }, label.charAt(0).toUpperCase() + label.slice(1)),
    html("span", { class: "waits" }, waits.text, waits.showMinuteUnit && html("small", {}, " min")));
}

function stopCard({ stop, lines, towards }, board) {
  return html("section", {
    class: classes("stop", board.selected === stop.code && "selected"),
    id: cardId(stop.code),
    "data-code": stop.code,
  },
    html("div", { class: "stop-head" },
      html("span", { class: "stop-code" }, stop.code),
      html("span", { class: "stop-name" }, titleCase(stop.name)),
      html("span", { class: "stop-distance" }, where(stop))),
    towards.length > 0 && html("div", { class: "towards" }, `toward ${towards.map(titleCase).join(" · ")}`),
    lines.map((line) => departureRow(line, board.now)));
}

function quietSummary(stops, afterCards) {
  const count = `${stops.length}${afterCards ? " more" : ""} ${stops.length === 1 ? "stop" : "stops"}`;
  return html("section", { class: "stop quiet" },
    html("div", { class: "stop-name" }, `${count} with no live arrivals in the next hour`),
    html("div", { class: "note" },
      stops.map((stop) => `${titleCase(stop.name)} ${stop.code} (${roundDistance(stop.distance)} m)`).join(" · ")));
}

function badgeRect(className, x, y, padding) {
  const width = BADGE_WIDTH + 2 * padding;
  const height = BADGE_HEIGHT + 2 * padding;
  return svg("rect", { class: className, x: round1(x - width / 2), y: round1(y - height / 2), width, height, rx: height / 2 });
}

function radar({ cards, quiet, scale, accuracy, selected }) {
  const toRadar = (meters) => (meters * RADAR_RING) / scale;
  const place = ({ offset }) => ({ x: round1(toRadar(offset.east)), y: round1(-toRadar(offset.north)) });

  const quietDots = quiet.map((stop) => {
    const { x, y } = place(stop);
    return svg("circle", { class: "radar-quiet", cx: x, cy: y, r: QUIET_DOT_RADIUS });
  });
  // Drawn farthest first, so the nearest stop stays on top where dots overlap.
  const stopBadges = cards.toReversed().map(({ stop }) => {
    const { x, y } = place(stop);
    return svg("g", {
      class: classes("radar-stop", selected === stop.code && "selected"),
      "data-code": stop.code,
      role: "button",
      tabindex: 0,
      "aria-label": `Stop ${stop.code}, ${titleCase(stop.name)}, ${where(stop)}`,
    },
      badgeRect("hit-area", x, y, BADGE_HIT_PADDING),
      badgeRect("badge", x, y, 0),
      svg("text", { x, y: y + LABEL_SHIFT, "text-anchor": "middle" }, stop.code));
  });

  const labelOffset = round1(RADAR_RING * Math.SQRT1_2);
  return svg("svg", {
    class: "radar",
    viewBox: `${-RADAR_EXTENT} ${-RADAR_EXTENT} ${2 * RADAR_EXTENT} ${2 * RADAR_EXTENT}`,
    role: "group",
    "aria-label": "Stops around you, north up",
  },
    svg("circle", { class: "ring", r: RADAR_RING }),
    svg("circle", { class: "ring half", r: RADAR_RING / 2 }),
    svg("text", { class: "label", x: 0, y: -(RADAR_RING + LABEL_SHIFT), "text-anchor": "middle" }, "N"),
    svg("text", { class: "label", x: labelOffset, y: labelOffset + 2 * LABEL_SHIFT }, `${Math.round(scale)} m`),
    svg("circle", { class: "accuracy", r: round1(Math.min(RADAR_RING, toRadar(accuracy))) }),
    quietDots,
    stopBadges,
    svg("circle", { class: "you", r: YOU_RADIUS }));
}

export function createView({ radii, onRadiusChange, onRefresh, onSelectStop }) {
  const list = document.getElementById("list");
  const status = document.getElementById("status");
  const chips = document.getElementById("chips");
  const refresh = document.getElementById("refresh");
  const asOf = document.getElementById("as-of");

  const radiusButtons = radii.map((radius) => html("button", { type: "button", "data-radius": radius }, `${radius} m`));
  chips.replaceChildren(...radiusButtons);

  const scrollToStop = (code) => document.getElementById(cardId(code))?.scrollIntoView({ behavior: "smooth", block: "start" });

  const select = (target) => {
    const element = target.closest("[data-code]");
    if (!element) return;
    onSelectStop(element.dataset.code);
    if (element.classList.contains("radar-stop")) scrollToStop(element.dataset.code);
  };

  chips.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-radius]");
    if (button) onRadiusChange(Number(button.dataset.radius));
  });
  refresh.addEventListener("click", onRefresh);
  list.addEventListener("click", (event) => select(event.target));
  list.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target.closest(".radar-stop")) {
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

    setRefreshing(refreshing) {
      refresh.disabled = refreshing;
    },

    showMessage(text) {
      list.replaceChildren(html("p", { class: "message" }, text));
    },

    showBoard(board) {
      // The list is rebuilt on every update; keep keyboard focus on the same radar dot.
      const focused = document.activeElement?.closest?.(".radar-stop")?.dataset.code;
      list.replaceChildren(...present([
        radar(board),
        board.widened && html("p", { class: "message" }, `No stops within ${board.radius} m. Showing the nearest ${board.cards.length + board.quiet.length}.`),
        board.notice && html("p", { class: "message" }, board.notice),
        board.cards.map((card) => stopCard(card, board)),
        board.quiet.length > 0 && quietSummary(board.quiet, board.cards.length > 0),
      ]));
      if (focused) list.querySelector(`.radar-stop[data-code="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    },
  };
}
