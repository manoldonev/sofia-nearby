import { readableText } from "../core/color.js";
import { roundDistance, titleCase } from "../core/format.js";
import { html, localName } from "./dom.js";

export const cardId = (code) => `stop-${code}`;
const walkText = (meters) => `${roundDistance(meters)} m walk`;
export const where = (stop) => `${walkText(stop.distance)} ${stop.direction}`;
export const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

export function routeBadge(route) {
  return html("span", { class: "route-badge", style: { background: `#${route.color}`, color: `#${readableText(route.color, route.textColor)}` } }, route.name);
}

export function stopRef({ code, name }) {
  return [code && html("span", { class: "stop-code small" }, code), code ? " " : "", localName(titleCase(name))];
}
