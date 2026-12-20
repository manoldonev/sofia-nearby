import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { syncedShell } from "../tools/sync-shell.mjs";

test("the service worker's file list and the page's module list match the files in app/", () => {
  for (const [file, text] of Object.entries(syncedShell())) {
    assert.equal(readFileSync(new URL(`../app/${file}`, import.meta.url), "utf8"), text, `run node tools/sync-shell.mjs (${file} is out of date)`);
  }
});
