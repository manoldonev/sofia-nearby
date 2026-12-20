import { firstCatchable, formatWaits, roundDistance, titleCase } from "../core/format.js";
import { walkSeconds } from "../core/geo.js";
import { classes, html, localName } from "./dom.js";
import { cardId, routeBadge, sentence, where } from "./parts.js";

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

export function stopCard({ stop, lines, towards }, board) {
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

export function quietSummary(stops, afterCards) {
  const count = `${stops.length}${afterCards ? " more" : ""} ${stops.length === 1 ? "stop" : "stops"}`;
  return html("section", { class: "stop quiet" },
    html("h2", { class: "stop-name" }, `${count} with no live arrivals in the next hour`),
    html("div", { class: "note" },
      stops.flatMap((stop, index) => [index > 0 && " · ", localName(titleCase(stop.name)), ` ${stop.code} (${roundDistance(stop.distance)} m)`])));
}
