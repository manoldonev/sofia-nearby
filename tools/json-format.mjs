// The data files are kept readable in the repo, one record per line, and minified on deploy.
// Usage: node tools/json-format.mjs --pretty|--minify <file-or-dir>...
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const isContainer = (value) => typeof value === "object" && value !== null;

// Top-level keys each get a line; a collection under one is spread one record per line, and
// anything deeper stays on its record's line, so a changed stop or trip is a one-line diff.
export function formatJson(data) {
  if (!isContainer(data) || Array.isArray(data)) return `${JSON.stringify(data)}\n`;
  const collection = (value) => {
    if (!isContainer(value) || !Object.values(value).some(isContainer)) return JSON.stringify(value);
    const lines = Array.isArray(value)
      ? value.map((item) => `    ${JSON.stringify(item)}`)
      : Object.entries(value).map(([key, item]) => `    ${JSON.stringify(key)}: ${JSON.stringify(item)}`);
    const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
    return lines.length === 0 ? `${open}${close}` : `${open}\n${lines.join(",\n")}\n  ${close}`;
  };
  const entries = Object.entries(data).map(([key, value]) => `  ${JSON.stringify(key)}: ${collection(value)}`);
  return `{\n${entries.join(",\n")}\n}\n`;
}

const jsonFiles = (path) => (statSync(path).isDirectory()
  ? readdirSync(path).flatMap((name) => jsonFiles(join(path, name)))
  : path.endsWith(".json") ? [path] : []);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, ...paths] = process.argv.slice(2);
  if (!["--pretty", "--minify"].includes(mode) || paths.length === 0) {
    console.error("Usage: node tools/json-format.mjs --pretty|--minify <file-or-dir>...");
    process.exit(2);
  }
  const files = paths.flatMap(jsonFiles);
  for (const file of files) {
    const data = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, mode === "--pretty" ? formatJson(data) : JSON.stringify(data));
  }
  console.log(`${mode.slice(2)}: ${files.length} files`);
}
