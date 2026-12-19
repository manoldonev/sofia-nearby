import { describeLocationError, describeStatus } from "./format.js";
import { distanceMeters } from "./geo.js";
import { parseTripUpdates } from "./gtfs-realtime.js";
import { feedIsStale, indexNetwork, stopBoard, withStopCodes } from "./model.js";
import { createView } from "./view.js";

const FEED_URL = "https://gtfs.sofiatraffic.bg/api/v1/trip-updates";
const NETWORK_URL = "data/network.json";
const RADII = [300, 500, 800];
const DEFAULT_RADIUS = 500;
const RADIUS_STORAGE_KEY = "radius";
const FEED_REFRESH_MS = 30_000;
const FEED_TIMEOUT_MS = 15_000;
const CLOCK_TICK_MS = 10_000;
const HORIZON_S = 3600;
const BOARD_MOVE_THRESHOLD_M = 10;

const state = {
  network: null,
  networkError: null,
  position: null,
  boardPosition: null,
  locationProblem: null,
  trips: null,
  feedTimestamp: 0,
  fetchedAt: 0,
  feedError: null,
  fetching: false,
  radius: savedRadius(),
  selected: null,
};

const view = createView({
  radii: RADII,
  onRadiusChange(radius) {
    state.radius = radius;
    saveRadius(radius);
    view.showRadius(radius);
    render();
  },
  onRefresh: refreshFeed,
  onSelectStop(code) {
    state.selected = code;
    render();
  },
});

const nowSeconds = () => Date.now() / 1000;

// Storage throws when the browser blocks it; the radius then lasts only for this visit.
function savedRadius() {
  try {
    const radius = Number(localStorage.getItem(RADIUS_STORAGE_KEY));
    return RADII.includes(radius) ? radius : DEFAULT_RADIUS;
  } catch {
    return DEFAULT_RADIUS;
  }
}

function saveRadius(radius) {
  try {
    localStorage.setItem(RADIUS_STORAGE_KEY, String(radius));
  } catch {}
}

async function fetchOk(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

async function loadNetwork() {
  const response = await fetchOk(NETWORK_URL);
  return indexNetwork(await response.json());
}

const errorText = (error) => (error.name === "TimeoutError" ? "timed out" : error.message || String(error));

async function refreshFeed() {
  if (state.fetching) return;
  state.fetching = true;
  view.setRefreshing(true);
  try {
    const response = await fetchOk(FEED_URL, { cache: "no-store", signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
    const feed = parseTripUpdates(new Uint8Array(await response.arrayBuffer()));
    state.trips = withStopCodes(feed.trips);
    state.feedTimestamp = feed.timestamp;
    state.fetchedAt = nowSeconds();
    state.feedError = null;
  } catch (error) {
    state.feedError = errorText(error);
  } finally {
    state.fetching = false;
    view.setRefreshing(false);
  }
  render();
}

function watchLocation() {
  if (!navigator.geolocation) {
    state.locationProblem = { code: undefined };
    render();
    return;
  }
  navigator.geolocation.watchPosition(
    ({ coords }) => {
      state.position = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
      state.locationProblem = null;
      const moved = !state.boardPosition || distanceMeters(state.boardPosition, state.position) >= BOARD_MOVE_THRESHOLD_M;
      if (moved) render();
      else renderStatus(nowSeconds());
    },
    ({ code }) => {
      state.locationProblem = { code };
      render();
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
}

function feedAgeSeconds(now) {
  return state.trips ? Math.max(0, Math.round(now - (state.feedTimestamp || state.fetchedAt))) : undefined;
}

function renderStatus(now) {
  const age = feedAgeSeconds(now);
  view.showStatus(describeStatus({
    accuracy: state.position?.accuracy,
    feedError: state.feedError,
    feedAgeSeconds: age,
    stale: age !== undefined && feedIsStale(age),
  }));
}

function liveDataNotice() {
  const attempted = state.trips || state.feedError;
  return attempted ? "Live data unavailable. Showing stops only." : "Loading arrivals…";
}

function render() {
  const now = nowSeconds();
  renderStatus(now);

  if (state.networkError) {
    view.showMessage(`Could not load the stop list (${state.networkError}). Reload to try again.`);
    return;
  }
  if (!state.position) {
    view.showMessage(state.locationProblem ? describeLocationError(state.locationProblem.code) : "Waiting for location…");
    return;
  }
  if (!state.network) {
    view.showMessage("Loading stops…");
    return;
  }

  const age = feedAgeSeconds(now);
  const usable = age !== undefined && !feedIsStale(age);
  const board = stopBoard({
    network: state.network,
    trips: usable ? state.trips : null,
    position: state.position,
    radius: state.radius,
    now,
    horizon: HORIZON_S,
  });
  view.showBoard({
    ...board,
    now,
    radius: state.radius,
    accuracy: state.position.accuracy,
    selected: state.selected,
    notice: usable ? undefined : liveDataNotice(),
  });
  state.boardPosition = state.position;
}

const whileVisible = (update) => () => {
  if (!document.hidden) update();
};

function scheduleUpdates() {
  document.addEventListener("visibilitychange", whileVisible(refreshFeed));
  setInterval(whileVisible(refreshFeed), FEED_REFRESH_MS);
  setInterval(whileVisible(render), CLOCK_TICK_MS);
}

async function start() {
  view.showRadius(state.radius);
  watchLocation();
  refreshFeed();
  scheduleUpdates();
  try {
    state.network = await loadNetwork();
    view.showDataDate(state.network.asOf);
  } catch (error) {
    state.networkError = errorText(error);
  }
  render();
}

start();
