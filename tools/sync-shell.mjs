// Writes the service worker's file list and versions and the page's modulepreload list from
// the files in app/, so neither is kept by hand. Run after changing any file of the shell;
// tests/shell.test.js fails while either is out of date.
// Usage: node tools/sync-shell.mjs
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const APP = fileURLToPath(new URL("../app/", import.meta.url));
const ENTRY = "js/main.js";
const STATIC = ["./", "app.css", "manifest.webmanifest", "icon-192.png", "icon-512.png", "data/network.json", "data/metro.json", "data/places.json"];

const walk = (dir) => readdirSync(join(APP, dir), { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
  .sort();

const modules = () => walk("js").filter((path) => path.endsWith(".js"));
const fileOf = (path) => (path === "./" ? "index.html" : path);

function hash(paths) {
  const digest = createHash("sha256");
  for (const path of paths) digest.update(path).update("\0").update(readFileSync(join(APP, fileOf(path))));
  return digest.digest("hex").slice(0, 12);
}

const replaceBetween = (text, start, end, body) => {
  const from = text.indexOf(start), to = text.indexOf(end);
  if (from < 0 || to < from) throw new Error(`markers ${start} … ${end} not found`);
  return text.slice(0, from + start.length) + body + text.slice(to);
};

export function syncedShell() {
  const page = replaceBetween(readFileSync(join(APP, "index.html"), "utf8"), "<!-- modules:start -->\n", "  <!-- modules:end -->",
    modules().filter((path) => path !== ENTRY).map((path) => `  <link rel="modulepreload" href="${path}">\n`).join(""));
  const shell = [...STATIC, ...modules()];
  const pageAt = (path) => (fileOf(path) === "index.html" ? page : readFileSync(join(APP, fileOf(path))));
  const digest = createHash("sha256");
  for (const path of shell) digest.update(path).update("\0").update(pageAt(path));
  const tiles = walk("data/streets");
  const block = `\nconst VERSION = "${digest.digest("hex").slice(0, 12)}";\nconst TILES_VERSION = "${hash(tiles)}";\nconst SHELL = ${JSON.stringify(shell, null, 2)};\n`;
  const worker = replaceBetween(readFileSync(join(APP, "sw.js"), "utf8"), "run it after changing a file of the shell)", "// shell:end", block);
  return { "index.html": page, "sw.js": worker };
}

if (process.argv[1] && relative(process.argv[1], fileURLToPath(import.meta.url)) === "") {
  for (const [file, text] of Object.entries(syncedShell())) writeFileSync(join(APP, file), text);
}
