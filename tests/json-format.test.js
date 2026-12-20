import { test } from "node:test";
import assert from "node:assert/strict";
import { formatJson } from "../tools/json-format.mjs";

test("data is formatted one record per line and parses back to the same value", () => {
  const data = { asOf: "2026-12-20", stops: [{ code: "1", lat: 1 }, { code: "2", lat: 2 }], routes: { a: { name: "A" } }, tags: ["x", "y"], empty: [] };
  const text = formatJson(data);
  assert.deepEqual(JSON.parse(text), data);
  assert.equal(text, `{
  "asOf": "2026-12-20",
  "stops": [
    {"code":"1","lat":1},
    {"code":"2","lat":2}
  ],
  "routes": {
    "a": {"name":"A"}
  },
  "tags": ["x","y"],
  "empty": []
}
`);
});
