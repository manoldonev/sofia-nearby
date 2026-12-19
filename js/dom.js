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
