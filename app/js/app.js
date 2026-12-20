import { describeLocationError, describeStatus, LocationErrorCode } from "./format.js";
import { moveBy, offsetMeters } from "./geo.js";
import { parseTripUpdates } from "./gtfs-realtime.js";
import { indexMetro } from "./metro.js";
import { feedIsStale, indexNetwork, isRelayFeed, stopBoard, withStopCodes } from "./model.js";
import { createPicker } from "./picker.js";
import { buildPlaceIndex, cleanLabel, destinationLink, parseDestinationLink, searchPlaces } from "./places.js";
import { frameHalfExtentMeters, sketchFrame } from "./layout.js";
import { fixTime, isIdle, isOldAt, needsNewArea, pickerProps, positionIsOld, RADII, reaskAfterFetch, roundPoint, samePickerProps, slotPlace, storedFix } from "./session.js";
import { createStreetLoader, mapFrom, tilesAround } from "./streets.js";
import { towardOptions, warmTransferHubs } from "./toward.js";
import { createView } from "./view.js";

const FEED_URL = "https://gtfs.sofiatraffic.bg/api/v1/trip-updates";
// Compressed and cut to the trips near you and your destination; the official feed above is
// the fallback. Positions are sent rounded to 0.01° (about 1 km).
const RELAY_URL = "https://sofia-nearby-feed.manol-donev.workers.dev";
const DataUrl = { NETWORK: "data/network.json", METRO: "data/metro.json", PLACES: "data/places.json", STREETS: "data/streets" };
const DEFAULT_RADIUS = 500;
// The origin is shared with every other GitHub Pages site of the account, so keys are prefixed.
const StorageKey = { RADIUS: "sofia-nearby:radius", PLACES: "sofia-nearby:places", RECENTS: "sofia-nearby:recentDestinations", LAST_FIX: "sofia-nearby:lastFix" };
const MAX_PLACES = 6;
const MAX_RECENTS = 3;
const FEED_REFRESH_MS = 30_000;
const FEED_TIMEOUT_MS = 15_000;
const CLOCK_TICK_MS = 10_000;
const HORIZON_S = 3600;
const FEED_MIN_AGE_ON_RETURN_S = 20;

// Storage throws when the browser blocks it; settings then last only for this visit.
function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

const isPlace = (value) => typeof value?.label === "string" && Number.isFinite(value.lat) && Number.isFinite(value.lon);

function readStoredPlaces(key) {
  const value = readStored(key, []);
  if (!Array.isArray(value)) return [];
  return value.filter(isPlace).map(({ label, lat, lon }) => ({ label: cleanLabel(label), lat, lon })).filter((place) => place.label);
}

function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const storedRadius = readStored(StorageKey.RADIUS, DEFAULT_RADIUS);
const storedPlaces = readStoredPlaces(StorageKey.PLACES);

// `#to=home` and `#to=work` (the app shortcuts) name a saved slot.
function destinationFromLink(hash, places) {
  const slot = /^#to=(home|work)$/i.exec(hash);
  if (!slot) return parseDestinationLink(hash);
  const place = slotPlace(places, slot[1]);
  return place && { label: place.label, lat: place.lat, lon: place.lon };
}

const lastFix = storedFix(readStored(StorageKey.LAST_FIX, null), Date.now() / 1000);

const state = {
  network: null,
  networkError: null,
  metro: null,
  placeIndex: [],
  position: lastFix,
  // A fix carried over from the last visit is old until GPS answers.
  positionOld: Boolean(lastFix),
  locationProblem: null,
  trips: null,
  feedTimestamp: 0,
  feedFor: null,
  fetchedAt: 0,
  feedError: null,
  fetching: false,
  lastInteraction: Date.now() / 1000,
  fetchStartedAt: 0,
  updateReady: false,
  radius: RADII.includes(storedRadius) ? storedRadius : DEFAULT_RADIUS,
  selected: null,
  destination: destinationFromLink(location.hash, storedPlaces),
  places: storedPlaces,
  recents: readStoredPlaces(StorageKey.RECENTS),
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
    picker.showResults(searchPlaces(state.placeIndex, query, state.position), state.position, { query, loading: state.placeIndex.length === 0 });
  },
  onSavePlace(label) {
    if (!state.position) return;
    const place = { label: cleanLabel(label), lat: state.position.lat, lon: state.position.lon };
    state.places = [...state.places.filter((p) => p.label.toLowerCase() !== place.label.toLowerCase()), place].slice(-MAX_PLACES);
    writeStored(StorageKey.PLACES, state.places);
    showDestinations();
    view.announce(`Saved ${place.label}`, "picker-announcer");
  },
  onRemovePlace(index) {
    state.places = state.places.filter((_, i) => i !== index);
    writeStored(StorageKey.PLACES, state.places);
    showDestinations();
  },
});

// Tiles arrive one by one; their redraws are folded into one per frame.
let renderQueued = false;
function renderSoon() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    render();
  });
}

const streetTiles = createStreetLoader(DataUrl.STREETS, renderSoon);

const nowSeconds = () => Date.now() / 1000;

function setDestination(destination) {
  state.destination = destination;
  if (destination) {
    state.recents = [destination, ...state.recents.filter((r) => r.label !== destination.label)].slice(0, MAX_RECENTS);
    writeStored(StorageKey.RECENTS, state.recents);
  }
  history.replaceState(null, "", destination ? destinationLink(destination) : location.pathname + location.search);
  refreshFeedIfAreaChanged();
  render();
  if (destination && !view.focusOptions()) picker.focusBar();
}

// Called on every status update; the chips are rebuilt only when what they show changes, so
// keyboard focus in the bar survives the clock ticks.
let shownPicker = null;
function showDestinations() {
  const props = pickerProps(state, nowSeconds());
  if (samePickerProps(props, shownPicker)) return;
  shownPicker = props;
  picker.showDestinations(props);
}

async function fetchOk(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

const fetchJson = async (url) => (await fetchOk(url)).json();
const errorText = (error) => (error.name === "TimeoutError" ? "timed out" : error.message || String(error));

function announceFeedChange(hadError) {
  if (Boolean(state.feedError) === hadError) return;
  view.announce(state.feedError ? "Live data failed. Arrival times may be out of date." : "Live data is back.");
}

function feedArea() {
  if (!RELAY_URL || !state.position) return null;
  return { near: roundPoint(state.position), to: state.destination ? roundPoint(state.destination) : "", position: state.position };
}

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

function refreshFeedIfAreaChanged() {
  if (needsNewArea(state)) refreshFeed();
}

async function refreshFeed() {
  if (state.fetching) return;
  // With the relay, the first download waits for a position instead of taking the whole city.
  if (RELAY_URL && !state.position) return;
  const hadError = Boolean(state.feedError);
  state.fetching = true;
  state.fetchStartedAt = nowSeconds();
  view.setRefreshing(true);
  try {
    const area = feedArea();
    const feed = (area && await fetchFromRelay(area).catch(() => null)) ?? await fetchWholeFeed();
    state.feedFor = feed.area ?? null;
    state.trips = withStopCodes(feed.trips, nowSeconds());
    state.feedTimestamp = feed.timestamp;
    state.fetchedAt = nowSeconds();
    state.feedError = null;
  } catch (error) {
    state.feedError = errorText(error);
  } finally {
    state.fetching = false;
    view.setRefreshing(false);
  }
  announceFeedChange(hadError);
  render();
  // A move or a new destination during the download asked for nothing; ask now.
  if (reaskAfterFetch(state)) refreshFeed();
}

function watchLocation() {
  if (!navigator.geolocation) {
    state.locationProblem = { code: undefined };
    render();
    return;
  }
  const onFix = ({ coords, timestamp }, cached = false) => {
    const first = !state.position;
    const at = fixTime(timestamp, cached, nowSeconds());
    state.position = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, at };
    state.locationProblem = null;
    state.positionOld = isOldAt(at, nowSeconds());
    writeStored(StorageKey.LAST_FIX, state.position);
    if (first && RELAY_URL && !state.trips) refreshFeed();
    else refreshFeedIfAreaChanged();
    render();
  };
  // A quick network-based fix answers in a second or two while the precise one settles.
  navigator.geolocation.getCurrentPosition(
    (fix) => { if (!state.position || state.positionOld) onFix(fix, true); },
    () => {},
    { enableHighAccuracy: false, maximumAge: 120_000, timeout: 8_000 },
  );
  navigator.geolocation.watchPosition(
    (fix) => onFix(fix),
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
  showDestinations();
  const old = positionIsOld(state, now);
  const age = feedAgeSeconds(now);
  view.showStatus(describeStatus({
    accuracy: state.position?.accuracy,
    positionAgeSeconds: old ? Math.round(now - state.position.at) : undefined,
    locationBlocked: Boolean(state.position) && state.locationProblem?.code === LocationErrorCode.PERMISSION_DENIED,
    feedError: state.feedError,
    feedAgeSeconds: age,
    stale: age !== undefined && feedIsStale(age),
    paused: !state.fetching && feedPaused(now),
    updateReady: state.updateReady,
  }));
}

function liveDataNotice() {
  if (state.fetching) return state.trips ? "Updating live data…" : "Loading arrivals…";
  if (state.trips && feedPaused(nowSeconds())) return "Paused to save data. Tap anywhere to update.";
  return state.trips || state.feedError ? "Live data unavailable. Showing stops only." : "Loading arrivals…";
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
  const extent = frameHalfExtentMeters(frame);
  const tiles = tilesAround(moveBy(state.position, frame.center), extent.east, extent.north);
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
    livePending: !usable && (state.fetching || (!state.trips && !state.feedError)),
    liveMissing: !usable && !state.fetching && Boolean(state.trips || state.feedError),
    canWiden: usable && state.radius < Math.max(...RADII),
  });
}

const whileVisible = (update) => () => {
  if (!document.hidden) update();
};

// Back from a locked screen: start the fetch if the data is old, then redraw at once from the
// absolute times, so the board says it is updating rather than that live data is gone.
function onReturn() {
  state.lastInteraction = nowSeconds();
  if (state.position && isOldAt(state.position.at, nowSeconds())) state.positionOld = true;
  if (state.networkError) {
    state.networkError = null;
    loadData().then(() => {
      render();
      loadExtras();
    });
  }
  if (nowSeconds() - state.fetchedAt >= FEED_MIN_AGE_ON_RETURN_S) refreshFeed();
  render();
}

const feedPaused = (now) => isIdle(state.lastInteraction, now, navigator.connection?.saveData);

function pollFeed() {
  const now = nowSeconds();
  if (feedPaused(now)) {
    renderStatus(now);
    return;
  }
  refreshFeed();
}

function onInteraction() {
  const now = nowSeconds();
  const wasPaused = feedPaused(now);
  state.lastInteraction = now;
  if (wasPaused && !state.fetching && now - state.fetchStartedAt >= FEED_MIN_AGE_ON_RETURN_S) refreshFeed();
}

function scheduleUpdates() {
  document.addEventListener("visibilitychange", whileVisible(onReturn));
  window.addEventListener("hashchange", () => {
    const destination = destinationFromLink(location.hash, state.places);
    if (destination) setDestination(destination);
  });
  for (const type of ["pointerdown", "keydown"]) document.addEventListener(type, onInteraction, { passive: true });
  setInterval(whileVisible(pollFeed), FEED_REFRESH_MS);
  setInterval(whileVisible(render), CLOCK_TICK_MS);
}

// The board needs only the stops and the metro; the place index for search follows after.
async function loadData() {
  const [network, metro] = await Promise.allSettled([DataUrl.NETWORK, DataUrl.METRO].map(fetchJson));
  if (network.status === "rejected") {
    state.networkError = errorText(network.reason);
    return;
  }
  state.network = indexNetwork(network.value);
  view.showDataDate(state.network.asOf);
  if (metro.status === "fulfilled") state.metro = indexMetro(metro.value);
}

// After the first board: the search index, and the metro change lookup for the first destination.
async function loadExtras() {
  if (!state.network) return;
  if (state.metro) setTimeout(() => warmTransferHubs(state.network, state.metro), 0);
  const { places } = await fetchJson(DataUrl.PLACES).catch(() => ({ places: [] }));
  state.placeIndex = buildPlaceIndex({ network: state.network, metro: state.metro, osmPlaces: places });
  picker.refresh();
}

async function start() {
  view.showRadius(state.radius);
  showDestinations();
  watchLocation();
  refreshFeed();
  scheduleUpdates();
  await loadData();
  render();
  loadExtras();
}

// A new version installs in the background and waits; it takes over while the page is hidden,
// and the page reloads unseen into it.
async function watchForUpdates() {
  if (!navigator.serviceWorker) return;
  let controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (controlled && document.hidden) location.reload();
    controlled = true;
  });
  const registration = await navigator.serviceWorker.register("sw.js");
  const noteWaiting = () => {
    state.updateReady = Boolean(registration.waiting && navigator.serviceWorker.controller);
    renderStatus(nowSeconds());
  };
  registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", noteWaiting));
  noteWaiting();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) registration.waiting?.postMessage("skip-waiting");
    else registration.update().catch(() => {});
  });
}

start();
watchForUpdates().catch(() => {});
