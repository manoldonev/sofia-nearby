// Same elements, attributes and nesting; text may differ.
export function sameShape(current, next) {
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

export function patchText(container, nodes) {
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
