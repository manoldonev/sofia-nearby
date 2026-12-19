import { describeLocationError, describeStatus } from "./format.js";
import { distanceMeters, offsetMeters } from "./geo.js";
import { parseTripUpdates } from "./gtfs-realtime.js";
import { indexMetro } from "./metro.js";
import { feedIsStale, indexNetwork, stopBoard, withStopCodes } from "./model.js";
import { createPicker } from "./picker.js";
import { buildPlaceIndex, destinationLink, parseDestinationLink, searchPlaces } from "./places.js";
import { frameReachMeters, sketchFrame } from "./layout.js";
import { createStreetLoader, mapFrom, tilesAround } from "./streets.js";
import { towardOptions } from "./toward.js";
import { createView } from "./view.js";

const FEED_URL = "https://gtfs.sofiatraffic.bg/api/v1/trip-updates";
const DataUrl = { NETWORK: "data/network.json", METRO: "data/metro.json", PLACES: "data/places.json", STREETS: "data/streets" };
const RADII = [300, 500, 800];
const DEFAULT_RADIUS = 500;
const StorageKey = { RADIUS: "radius", PLACES: "places", RECENTS: "recentDestinations" };
const MAX_PLACES = 6;
const MAX_RECENTS = 3;
const FEED_REFRESH_MS = 30_000;
const FEED_TIMEOUT_MS = 15_000;
const CLOCK_TICK_MS = 10_000;
const HORIZON_S = 3600;
const BOARD_MOVE_THRESHOLD_M = 10;

// Storage throws when the browser blocks it; settings then last only for this visit.
function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const storedRadius = readStored(StorageKey.RADIUS, DEFAULT_RADIUS);

const state = {
  network: null,
  networkError: null,
  metro: null,
  placeIndex: [],
  position: null,
  boardPosition: null,
  locationProblem: null,
  trips: null,
  feedTimestamp: 0,
  fetchedAt: 0,
  feedError: null,
  fetching: false,
  radius: RADII.includes(storedRadius) ? storedRadius : DEFAULT_RADIUS,
  selected: null,
  destination: parseDestinationLink(location.hash),
  places: readStored(StorageKey.PLACES, []),
  recents: readStored(StorageKey.RECENTS, []),
};

const view = createView({
  radii: RADII,
  onRadiusChange(radius) {
    state.radius = radius;
    writeStored(StorageKey.RADIUS, radius);
    view.showRadius(radius);
    render();
  },
  onRefresh: refreshFeed,
  onSelectStop(code) {
    state.selected = code;
    render();
  },
});

const picker = createPicker({
  onPick: setDestination,
  onClear: () => setDestination(null),
  onSearch(query) {
    picker.showResults(searchPlaces(state.placeIndex, query, state.position), state.position);
  },
  onSavePlace(label) {
    if (!state.position) return;
    const place = { label, lat: state.position.lat, lon: state.position.lon };
    state.places = [...state.places.filter((p) => p.label !== label), place].slice(-MAX_PLACES);
    writeStored(StorageKey.PLACES, state.places);
    showDestinations();
  },
  onRemovePlace(index) {
    state.places = state.places.filter((_, i) => i !== index);
    writeStored(StorageKey.PLACES, state.places);
    showDestinations();
  },
});

const streetTiles = createStreetLoader(DataUrl.STREETS, () => render());

const nowSeconds = () => Date.now() / 1000;

function setDestination(destination) {
  state.destination = destination;
  if (destination) {
    state.recents = [destination, ...state.recents.filter((r) => r.label !== destination.label)].slice(0, MAX_RECENTS);
    writeStored(StorageKey.RECENTS, state.recents);
  }
  history.replaceState(null, "", destination ? destinationLink(destination) : location.pathname + location.search);
  showDestinations();
  render();
}

function showDestinations() {
  picker.showDestinations({
    active: state.destination,
    places: state.places,
    recents: state.recents,
    canSaveHere: Boolean(state.position),
  });
}

async function fetchOk(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

const fetchJson = async (url) => (await fetchOk(url)).json();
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
      const first = !state.position;
      state.position = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
      state.locationProblem = null;
      if (first) showDestinations();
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
  const common = { network: state.network, trips: usable ? state.trips : null, position: state.position, radius: state.radius, now };
  const { destination } = state;
  const board = stopBoard({ ...common, horizon: HORIZON_S });
  const framed = board.cards.length > 0 ? board.cards.map((card) => card.stop) : board.quiet;
  const frame = sketchFrame(framed.map((stop) => stop.offset));
  const tiles = tilesAround(state.position, frameReachMeters(frame));
  streetTiles.request(tiles);
  view.showBoard({
    ...board,
    position: state.position,
    frame,
    map: mapFrom(streetTiles.loaded(tiles)),
    now,
    radius: state.radius,
    accuracy: state.position.accuracy,
    selected: state.selected,
    notice: usable ? undefined : liveDataNotice(),
    destination,
    destinationOffset: destination && offsetMeters(state.position, destination),
    options: destination ? towardOptions({ ...common, metro: state.metro, destination }) : null,
    liveMissing: !usable && Boolean(state.trips || state.feedError),
  });
  state.boardPosition = state.position;
}

const whileVisible = (update) => () => {
  if (!document.hidden) update();
};

function scheduleUpdates() {
  document.addEventListener("visibilitychange", whileVisible(refreshFeed));
  window.addEventListener("hashchange", () => {
    const destination = parseDestinationLink(location.hash);
    if (destination) setDestination(destination);
  });
  setInterval(whileVisible(refreshFeed), FEED_REFRESH_MS);
  setInterval(whileVisible(render), CLOCK_TICK_MS);
}

async function loadData() {
  const [network, metro, places] = await Promise.allSettled([DataUrl.NETWORK, DataUrl.METRO, DataUrl.PLACES].map(fetchJson));
  if (network.status === "rejected") {
    state.networkError = errorText(network.reason);
    return;
  }
  state.network = indexNetwork(network.value);
  view.showDataDate(state.network.asOf);
  if (metro.status === "fulfilled") state.metro = indexMetro(metro.value);
  const osmPlaces = places.status === "fulfilled" ? places.value.places : [];
  state.placeIndex = buildPlaceIndex({ network: state.network, metro: state.metro, osmPlaces });
}

async function start() {
  view.showRadius(state.radius);
  showDestinations();
  watchLocation();
  refreshFeed();
  scheduleUpdates();
  await loadData();
  showDestinations();
  render();
}

start();
