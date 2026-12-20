import assert from "node:assert/strict";
import { test } from "node:test";
import { overlaps, placeBoxes, SKETCH_FRAME, sketchFrame } from "../app/js/ui/sketch/layout.js";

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

test("the sketch is centered on the box around you and the stops, not on you", () => {
  const { center, unitsPerMeter } = sketchFrame([{ east: 0, north: 400 }, { east: 100, north: 300 }]);
  assert.deepEqual(center, { east: 50, north: 200 });
  const project = ({ east, north }) => [(east - center.east) * unitsPerMeter, -(north - center.north) * unitsPerMeter];
  for (const point of [{ east: 0, north: 0 }, { east: 0, north: 400 }, { east: 100, north: 300 }]) {
    const [x, y] = project(point);
    assert.ok(Math.abs(x) < SKETCH_FRAME.halfWidth - 15 && Math.abs(y) < SKETCH_FRAME.halfHeight - 7.5, `${point.east},${point.north} fits with its box`);
  }
});

test("a lone stop beside you does not zoom in to a few meters", () => {
  const near = sketchFrame([{ east: 10, north: 5 }]);
  const far = sketchFrame([{ east: 120, north: 0 }]);
  assert.equal(near.unitsPerMeter, far.unitsPerMeter);
});

test("a stop box moves off a rectangle another label has taken", () => {
  const taken = { x1: -20, y1: -10, x2: 60, y2: 5 };
  const [box] = placeBoxes([{ x: 0, y: 0 }], { width: 38, height: 19, frame: { halfWidth: 160, halfHeight: 120 }, avoid: [taken] });
  assert.equal(overlaps(taken, { x1: box.x - 19, y1: box.y - 9.5, x2: box.x + 19, y2: box.y + 9.5 }), false);
});
