import { test } from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../app/js/state/store.js";

test("changes are applied at once and drawn once per frame", () => {
  const frames = [];
  let draws = 0;
  const store = createStore({ radius: 500 }, () => draws++, (callback) => frames.push(callback));
  store.update({ radius: 800 });
  store.update({ selected: "0328" });
  assert.deepEqual(store.state, { radius: 800, selected: "0328" });
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(draws, 1);
  store.update();
  assert.equal(frames.length, 1);
});
