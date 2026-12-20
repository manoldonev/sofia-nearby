const SVG_NS = "http://www.w3.org/2000/svg";

const isAbsent = (value) => value === undefined || value === null || value === false;
export const present = (children) => children.flat(Infinity).filter((child) => !isAbsent(child));

function build(node, attributes, children) {
  for (const [name, value] of Object.entries(attributes)) {
    if (isAbsent(value)) continue;
    if (name === "style") Object.assign(node.style, value);
    else node.setAttribute(name, value);
  }
  node.append(...present(children));
  return node;
}

export const html = (tag, attributes = {}, ...children) => build(document.createElement(tag), attributes, children);
export const svg = (tag, attributes = {}, ...children) => build(document.createElementNS(SVG_NS, tag), attributes, children);
export const classes = (...names) => names.filter(Boolean).join(" ");

const CYRILLIC = /\p{Script=Cyrillic}/u;
// Names from the network and OpenStreetMap are mostly Bulgarian; screen readers need to know.
export const localName = (text, attributes = {}) =>
  html("span", { ...attributes, lang: CYRILLIC.test(text) ? "bg" : undefined }, text);

// Screen readers hear this; nobody sees it. A modal dialog makes the page's region inert, so
// the dialog has its own.
export function announce(text, regionId = "announcer") {
  const region = document.getElementById(regionId);
  if (region) region.textContent = text;
}

/** @returns {HTMLElement | null} */
export const closestTo = (event, selector) => /** @type {Element} */ (event.target).closest(selector);
