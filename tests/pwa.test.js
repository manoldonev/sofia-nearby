import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const site = (path) => new URL(`../app/${path}`, import.meta.url);
const manifest = JSON.parse(readFileSync(site("manifest.webmanifest")));
const page = readFileSync(site("index.html"), "utf8");
const sources = ["js/config.js", "js/core/relay-protocol.js"].map((path) => readFileSync(site(path), "utf8")).join("\n");

test("the manifest keeps the installed app's identity and has the icons and shortcuts it needs", () => {
  // Changing the id would make installed copies a different app.
  assert.equal(manifest.id, "/sofia-nearby/");
  assert.equal(manifest.start_url, "./");
  for (const purpose of ["any", "maskable"]) {
    assert.deepEqual(manifest.icons.filter((icon) => icon.purpose === purpose).map((icon) => icon.sizes), ["192x192", "512x512"]);
  }
  for (const { src } of [...manifest.icons, ...(manifest.screenshots ?? [])]) assert.ok(existsSync(site(src)), src);
  assert.deepEqual(manifest.shortcuts.map((shortcut) => shortcut.url), ["./#to=home", "./#to=work"]);
});

test("the page's CSP lets the app reach the relay and the official feed it uses", () => {
  const connect = /connect-src ([^;"]+)/.exec(page)[1].split(" ");
  const origins = [...sources.matchAll(/const (?:RELAY|FEED)_URL = "(https:\/\/[^/"]+)/g)].map((match) => match[1]);
  assert.equal(origins.length, 2);
  for (const origin of origins) assert.ok(connect.includes(origin), origin);
});
