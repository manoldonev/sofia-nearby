import assert from "node:assert/strict";
import { test } from "node:test";
import { placeBoxes } from "../js/layout.js";

const size = { width: 30, height: 15, frame: { halfWidth: 160, halfHeight: 120 } };
const overlap = (a, b) => Math.abs(a.x - b.x) < size.width && Math.abs(a.y - b.y) < size.height;
const inFrame = (box) => Math.abs(box.x) + 15 <= 160 && Math.abs(box.y) + 7.5 <= 120;

test("a lone stop's box sits on the stop", () => {
  assert.deepEqual(placeBoxes([{ x: 10, y: -20 }], size), [{ x: 10, y: -20 }]);
});

test("stops crowded against the top edge all get their own box inside the frame", () => {
  const spots = [{ x: 0, y: -115 }, { x: 3, y: -113 }, { x: -6, y: -110 }, { x: 8, y: -100 }];
  const boxes = placeBoxes(spots, size);
  assert.ok(boxes.every(inFrame));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `boxes ${i} and ${j} overlap`);
  }
});

test("a moved box does not land on another stop's spot when a free place exists", () => {
  const spots = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 0, y: -17 }];
  const boxes = placeBoxes(spots, size);
  assert.ok(!(Math.abs(boxes[1].x - spots[2].x) < 15 && Math.abs(boxes[1].y - spots[2].y) < 7.5));
});
