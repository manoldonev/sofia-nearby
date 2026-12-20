import { DataUrl } from "../config.js";
import { indexMetro } from "../core/metro.js";
import { indexNetwork } from "../core/model.js";
import { buildPlaceIndex } from "../core/places.js";
import { warmTransferHubs } from "../core/toward.js";
import { errorText, fetchJson } from "./http.js";

// The board needs only the stops and the metro; the place index for search follows after.
export async function loadData(store) {
  const [network, metro] = await Promise.allSettled([DataUrl.NETWORK, DataUrl.METRO].map(fetchJson));
  if (network.status === "rejected") {
    store.update({ networkError: errorText(network.reason) });
    return;
  }
  store.update({ network: indexNetwork(network.value), metro: metro.status === "fulfilled" ? indexMetro(metro.value) : null });
}

// After the first board: the search index, and the metro change lookup for the first destination.
export async function loadExtras(store) {
  const { state } = store;
  if (!state.network) return;
  if (state.metro) setTimeout(() => warmTransferHubs(state.network, state.metro), 0);
  const { places } = await fetchJson(DataUrl.PLACES).catch(() => ({ places: [] }));
  state.placeIndex = buildPlaceIndex({ network: state.network, metro: state.metro, osmPlaces: places });
}
