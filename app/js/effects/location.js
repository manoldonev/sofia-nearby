import { StorageKey } from "../config.js";
import { fixTime, isOldAt } from "../state/selectors.js";
import { writeStored } from "../state/storage.js";

const nowSeconds = () => Date.now() / 1000;

// `onFix(first)` follows every fix; `first` is true for the first one of the visit.
export function watchLocation({ store, onFix }) {
  const { state } = store;
  if (!navigator.geolocation) {
    store.update({ locationProblem: { code: undefined } });
    return;
  }
  const take = ({ coords, timestamp }, cached = false) => {
    const first = !state.position;
    const at = fixTime(timestamp, cached, nowSeconds());
    const position = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, at };
    store.update({ position, locationProblem: null, positionOld: isOldAt(at, nowSeconds()) });
    writeStored(StorageKey.LAST_FIX, position);
    onFix(first);
  };
  // A quick network-based fix answers in a second or two while the precise one settles.
  navigator.geolocation.getCurrentPosition(
    (fix) => { if (!state.position || state.positionOld) take(fix, true); },
    () => {},
    { enableHighAccuracy: false, maximumAge: 120_000, timeout: 8_000 },
  );
  navigator.geolocation.watchPosition(
    (fix) => take(fix),
    ({ code }) => store.update({ locationProblem: { code } }),
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
  );
}
