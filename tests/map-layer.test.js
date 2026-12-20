import { test } from "node:test";
import assert from "node:assert/strict";
import { straightestRun } from "../app/js/ui/sketch/map-layer.js";

test("a street label takes the longest nearly straight stretch inside the sketch", () => {
  assert.deepEqual(straightestRun([[-100, 0], [0, 0], [100, 0]]), { a: [-100, 0], b: [100, 0], length: 200 });
  // A 45° bend ends the stretch; the longer of the two straight pieces wins.
  assert.deepEqual(straightestRun([[-120, 0], [0, 0], [40, 40]]), { a: [-120, 0], b: [0, 0], length: 120 });
  // Points outside the frame never carry a label.
  assert.equal(straightestRun([[500, 0], [600, 0]]), null);
});
