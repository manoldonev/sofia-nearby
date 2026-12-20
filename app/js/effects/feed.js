// Downloads live arrivals: from the relay for the area around you and your destination, or the
// whole official feed when the relay fails.
import { FEED_TIMEOUT_MS, RELAY_URL } from "../config.js";
import { parseTripUpdates } from "../core/gtfs-realtime.js";
import { withStopCodes } from "../core/model.js";
import { FEED_URL, isRelayFeed, roundPoint } from "../core/relay-protocol.js";
import { needsNewArea, reaskAfterFetch } from "../state/selectors.js";
import { errorText, fetchOk } from "./http.js";

const nowSeconds = () => Date.now() / 1000;

async function fetchFromRelay(area) {
  const query = new URLSearchParams({ near: area.near, ...(area.to && { to: area.to }) });
  const response = await fetchOk(`${RELAY_URL}/v1/trips?${query}`, { cache: "no-store", signal: AbortSignal.timeout(FEED_TIMEOUT_MS / 2) });
  const body = await response.json();
  // Anything but the expected shape, as from a broken or hijacked relay, falls back to the
  // official feed.
  if (!isRelayFeed(body, nowSeconds())) throw new Error("relay answer malformed");
  return { timestamp: body.timestamp, trips: body.trips, area };
}

async function fetchWholeFeed() {
  const response = await fetchOk(FEED_URL, { cache: "no-store", signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
  return parseTripUpdates(new Uint8Array(await response.arrayBuffer()));
}

export function createFeed({ store, view }) {
  const { state } = store;

  const area = () => (RELAY_URL && state.position
    ? { near: roundPoint(state.position), to: state.destination ? roundPoint(state.destination) : "", position: state.position }
    : null);

  function announceChange(hadError) {
    if (Boolean(state.feedError) === hadError) return;
    view.announce(state.feedError ? "Live data failed. Arrival times may be out of date." : "Live data is back.");
  }

  async function refresh() {
    if (state.fetching) return;
    // With the relay, the first download waits for a position instead of taking the whole city.
    if (RELAY_URL && !state.position) return;
    const hadError = Boolean(state.feedError);
    store.update({ fetching: true, fetchStartedAt: nowSeconds() });
    view.setRefreshing(true);
    try {
      const asked = area();
      const feed = (asked && await fetchFromRelay(asked).catch(() => null)) ?? await fetchWholeFeed();
      store.update({ feedFor: feed.area ?? null, trips: withStopCodes(feed.trips, nowSeconds()), feedTimestamp: feed.timestamp, fetchedAt: nowSeconds(), feedError: null });
    } catch (error) {
      store.update({ feedError: errorText(error) });
    } finally {
      store.update({ fetching: false });
      view.setRefreshing(false);
    }
    announceChange(hadError);
    // A move or a new destination during the download asked for nothing; ask now.
    if (reaskAfterFetch(state)) refresh();
  }

  return {
    refresh,
    refreshIfAreaChanged() {
      if (needsNewArea(state)) refresh();
    },
  };
}
