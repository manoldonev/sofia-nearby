import { test } from "node:test";
import assert from "node:assert/strict";
import { createStreetLoader } from "../app/js/effects/streets.js";

test("a tile that failed to load is asked for again, and a missing one counts as empty", async () => {
  const asked = [];
  let failNext = true;
  globalThis.fetch = async (url) => {
    asked.push(url.split("/").at(-1));
    if (url.endsWith("1_1.json") && failNext) {
      failNext = false;
      throw new TypeError("Failed to fetch");
    }
    return url.endsWith("2_2.json") ? new Response("", { status: 404 }) : Response.json({ streets: [[1, "", 2, []]], areas: [] });
  };
  let loaded = 0;
  const loader = createStreetLoader("data/streets", () => loaded++);
  loader.request(["1_1", "2_2"]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(loader.loaded(["1_1", "2_2"]), [{ streets: [], areas: [] }]);
  loader.request(["1_1", "2_2"]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(asked, ["1_1.json", "2_2.json", "1_1.json"]);
  assert.equal(loader.loaded(["1_1", "2_2"]).length, 2);
  assert.equal(loaded, 2);
});
