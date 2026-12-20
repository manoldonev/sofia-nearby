// Serves the Sofia live feed to the app compressed and cut to the trips near the asking phone,
// each kept only at the stops the app reads: the official feed is one uncompressed file for the
// whole city, about 0.5 MB.
import metro from "../app/data/metro.json";
import network from "../app/data/network.json";
import { parseTripUpdates } from "../app/js/core/gtfs-realtime.js";
import { indexNetwork } from "../app/js/core/model.js";
import { FEED_URL, parsePoint } from "../app/js/core/relay-protocol.js";
import { transferStopCodes } from "../app/js/core/toward.js";
import { tripsFor } from "./filter.js";

// The official feed is fetched at most this often per worker instance, whoever asks.
const UPSTREAM_MAX_AGE_MS = 15_000;
// After a failure the official feed is left alone this long, so a burst of requests during its
// outage does not become a burst against it.
const UPSTREAM_RETRY_AFTER_MS = 30_000;
const UPSTREAM_TIMEOUT_MS = 5_000;
// The feed is about 0.5 MB; a body far past that is not the feed.
const UPSTREAM_MAX_BYTES = 5_000_000;
const CORS = { "access-control-allow-origin": "*" };

const { stopNames } = indexNetwork(network);
const transferCodes = transferStopCodes(network, metro);

let latest = null;
let pending = null;
let failedAt = -Infinity;

async function download() {
  const response = await fetch(FEED_URL, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`upstream HTTP ${response.status}`);
  if (Number(response.headers.get("content-length")) > UPSTREAM_MAX_BYTES) throw new Error("upstream too large");
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > UPSTREAM_MAX_BYTES) throw new Error("upstream too large");
  return parseTripUpdates(new Uint8Array(bytes));
}

// The last good feed is served while the official one fails; the app judges its age by its
// timestamp.
async function feed() {
  const now = Date.now();
  if (latest && now - latest.at < UPSTREAM_MAX_AGE_MS) return latest.feed;
  if (now - failedAt < UPSTREAM_RETRY_AFTER_MS) {
    if (latest) return latest.feed;
    throw new Error("upstream unavailable");
  }
  pending ??= download()
    .then((parsed) => {
      latest = { at: Date.now(), feed: parsed };
      return parsed;
    }, (error) => {
      failedAt = Date.now();
      if (latest) return latest.feed;
      throw error;
    })
    .finally(() => { pending = null; });
  return pending;
}

const json = (status, body, request) => {
  const text = JSON.stringify(body);
  const headers = { ...CORS, "content-type": "application/json", "cache-control": "no-store" };
  if (!/\bgzip\b/.test(request.headers.get("accept-encoding") ?? "")) return new Response(text, { status, headers });
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream, { status, headers: { ...headers, "content-encoding": "gzip" }, encodeBody: "manual" });
};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { headers: { ...CORS, "access-control-allow-methods": "GET" } });
    if (request.method !== "GET" || url.pathname !== "/v1/trips") return json(404, { error: "not found" }, request);
    const near = parsePoint(url.searchParams.get("near"));
    if (!near) return json(400, { error: "near=lat,lon near Sofia is required" }, request);
    const to = parsePoint(url.searchParams.get("to"));
    try {
      const { timestamp, trips } = await feed();
      return json(200, { timestamp, trips: tripsFor(trips, network.stops, stopNames, to ? [near, to] : [near], transferCodes) }, request);
    } catch {
      return json(502, { error: "live data unavailable" }, request);
    }
  },
};
