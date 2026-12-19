// Serves the Sofia live feed to the app compressed and cut to the trips near the asking phone:
// the official feed is one uncompressed file for the whole city, about 0.5 MB.
import network from "../data/network.json";
import { parseTripUpdates } from "../js/gtfs-realtime.js";
import { parsePoint, tripsNear } from "./filter.js";

const FEED_URL = "https://gtfs.sofiatraffic.bg/api/v1/trip-updates";
// The official feed is fetched at most this often per worker instance, whoever asks.
const UPSTREAM_MAX_AGE_MS = 15_000;
const CORS = { "access-control-allow-origin": "*" };

let latest = null;
let pending = null;

async function feed() {
  if (latest && Date.now() - latest.at < UPSTREAM_MAX_AGE_MS) return latest.feed;
  pending ??= fetch(FEED_URL)
    .then(async (response) => {
      if (!response.ok) throw new Error(`upstream HTTP ${response.status}`);
      latest = { at: Date.now(), feed: parseTripUpdates(new Uint8Array(await response.arrayBuffer())) };
      return latest.feed;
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
      return json(200, { timestamp, trips: tripsNear(trips, network.stops, to ? [near, to] : [near]) }, request);
    } catch (error) {
      return json(502, { error: String(error.message ?? error) }, request);
    }
  },
};
