import { test } from "node:test";
import assert from "node:assert/strict";
import { contrast, readableText } from "../app/js/core/color.js";

test("contrast follows the WCAG formula", () => {
  assert.equal(Math.round(contrast("FFFFFF", "000000")), 21);
  assert.equal(contrast("777777", "777777"), 1);
});

test("a line's own text color is kept when readable and flipped when not", () => {
  assert.equal(readableText("0B3D91", "FFFFFF"), "FFFFFF");
  assert.equal(readableText("FFD500", "FFFFFF"), "101820");
  assert.equal(readableText("1A1A1A", "333333"), "FFFFFF");
});
