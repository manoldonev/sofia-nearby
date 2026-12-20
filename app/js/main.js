import { CLOCK_TICK_MS, DataUrl, DEFAULT_RADIUS, FEED_MIN_AGE_ON_RETURN_S, FEED_REFRESH_MS, HORIZON_S, MAX_PLACES, MAX_RECENTS, StorageKey } from "./config.js";
import { describeLocationError, describeStatus, LocationErrorCode } from "./core/format.js";
import { moveBy, offsetMeters } from "./core/geo.js";
import { feedIsStale, stopBoard } from "./core/model.js";
import { cleanLabel, destinationLink, searchPlaces } from "./core/places.js";
import { mapFrom, tilesAround } from "./core/tiles.js";
import { towardOptions } from "./core/toward.js";
import { loadData, loadExtras } from "./effects/data.js";
import { createFeed } from "./effects/feed.js";
import { watchLocation } from "./effects/location.js";
import { createStreetLoader } from "./effects/streets.js";
import { watchForUpdates } from "./effects/updates.js";
import { destinationFromLink, feedAgeSeconds, feedUsable, isIdle, isOldAt, liveDataNotice, pickerProps, positionIsOld, RADII, samePickerProps, storedFix } from "./state/selectors.js";
import { readStored, readStoredPlaces, writeStored } from "./state/storage.js";
import { createStore } from "./state/store.js";
import { createView } from "./ui/board.js";
import { offerInstall } from "./ui/install.js";
import { createPicker } from "./ui/picker.js";
import { frameHalfExtentMeters, sketchFrame } from "./ui/sketch/layout.js";

const nowSeconds = () => Date.now() / 1000;
const storedRadius = readStored(StorageKey.RADIUS, DEFAULT_RADIUS);
const storedPlaces = readStoredPlaces(StorageKey.PLACES);
const lastFix = storedFix(readStored(StorageKey.LAST_FIX, null), nowSeconds());

const store = createStore({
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
  lastInteraction: nowSeconds(),
  fetchStartedAt: 0,
  updateReady: false,
  radius: RADII.includes(storedRadius) ? storedRadius : DEFAULT_RADIUS,
  selected: null,
  destination: destinationFromLink(location.hash, storedPlaces),
  places: storedPlaces,
  recents: readStoredPlaces(StorageKey.RECENTS),
}, render);
const { state } = store;

const view = createView({
  radii: RADII,
  onRadiusChange(radius) {
    writeStored(StorageKey.RADIUS, radius);
    view.showRadius(radius);
    store.update({ radius });
  },
  onRefresh: () => feed.refresh(),
  onSelectStop: (code) => store.update({ selected: code }),
});

const feed = createFeed({ store, view });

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

const streetTiles = createStreetLoader(DataUrl.STREETS, () => store.update());

// Drawn at once, so the options exist to take focus.
function setDestination(destination) {
  state.destination = destination;
  if (destination) {
    state.recents = [destination, ...state.recents.filter((r) => r.label !== destination.label)].slice(0, MAX_RECENTS);
    writeStored(StorageKey.RECENTS, state.recents);
  }
  history.replaceState(null, "", destination ? destinationLink(destination) : location.pathname + location.search);
  feed.refreshIfAreaChanged();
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

const feedPaused = (now) => isIdle(state.lastInteraction, now, /** @type {any} */ (navigator).connection?.saveData);

function renderStatus(now) {
  showDestinations();
  const old = positionIsOld(state, now);
  const age = feedAgeSeconds(state, now);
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

  const usable = feedUsable(state, now);
  // Someone watching without touching would not notice a quiet hint that updates stopped.
  const paused = !state.fetching && Boolean(state.trips) && feedPaused(now);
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
    paused,
    notice: usable || paused ? undefined : liveDataNotice(state),
    destination,
    destinationOffset: destination && offsetMeters(state.position, destination),
    options: destination ? towardOptions({ ...common, metro: state.metro, destination }) : null,
    livePending: !usable && (state.fetching || (!state.trips && !state.feedError)),
    liveMissing: !usable && !state.fetching && Boolean(state.trips || state.feedError),
    canWiden: usable && state.radius < Math.max(...RADII),
  });
}

async function loadAll() {
  await loadData(store);
  if (state.network) view.showDataDate(state.network.asOf);
  render();
  await loadExtras(store);
  picker.refresh();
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
    loadAll();
  }
  if (nowSeconds() - state.fetchedAt >= FEED_MIN_AGE_ON_RETURN_S) feed.refresh();
  render();
}

function pollFeed() {
  const now = nowSeconds();
  if (feedPaused(now)) {
    renderStatus(now);
    return;
  }
  feed.refresh();
}

function onInteraction() {
  const now = nowSeconds();
  const wasPaused = feedPaused(now);
  state.lastInteraction = now;
  if (wasPaused && !state.fetching && now - state.fetchStartedAt >= FEED_MIN_AGE_ON_RETURN_S) feed.refresh();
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

view.showRadius(state.radius);
showDestinations();
watchLocation({
  store,
  onFix(first) {
    if (first && !state.trips) feed.refresh();
    else feed.refreshIfAreaChanged();
  },
});
feed.refresh();
scheduleUpdates();
loadAll();
offerInstall();
watchForUpdates((ready) => {
  state.updateReady = ready;
  renderStatus(nowSeconds());
}).catch(() => {});
