import { announce, classes, closestTo, html, localName, present } from "./dom.js";
import { roundDistance, titleCase } from "../core/format.js";
import { compassPoint, offsetMeters } from "../core/geo.js";

function whereFrom(near, place) {
  const offset = offsetMeters(near, place);
  const meters = Math.hypot(offset.east, offset.north);
  const distance = meters < 1000 ? `${roundDistance(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
  return `${distance} ${compassPoint(offset)}`;
}

const placeLabel = (place) => (place.landmark ? place.name : `${titleCase(place.name)}${place.metro ? " (metro)" : ""}`);

// Home and Work lead the saved chips, in that order.
const SLOT_ORDER = ["home", "work"];
const slotRank = (place) => {
  const rank = SLOT_ORDER.indexOf(place.label.toLowerCase());
  return rank === -1 ? SLOT_ORDER.length : rank;
};

export function createPicker({ onPick, onClear, onSearch, onSavePlace, onRemovePlace }) {
  const bar = document.getElementById("destination");
  const dialog = /** @type {HTMLDialogElement} */ (document.getElementById("picker"));
  const search = /** @type {HTMLInputElement} */ (document.getElementById("place-search"));
  const results = document.getElementById("place-results");
  const saved = document.getElementById("saved-places");
  const saveForm = document.getElementById("save-here");
  const saveLabel = /** @type {HTMLInputElement} */ (document.getElementById("save-label"));

  let shownResults = [];
  let shownChips = [];
  let shownPlaces = [];

  // Picking rebuilds the bar under the focused button; focus goes on to the answer.
  const pick = (destination) => {
    dialog.close();
    onPick(destination);
  };
  const focusBar = () => /** @type {HTMLElement | null} */ (bar.querySelector(".where-to"))?.focus();
  // Saving or removing rebuilt the bar while the dialog was open, so its opener is gone.
  // The close event is queued, so it runs after a pick has already moved focus to the trips.
  dialog.addEventListener("close", () => {
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected || dialog.contains(active)) focusBar();
  });

  bar.addEventListener("click", (event) => {
    const button = closestTo(event, "button");
    if (!button) return;
    if (button.dataset.action === "open") {
      search.value = "";
      results.replaceChildren();
      dialog.showModal();
      search.focus();
    } else if (button.dataset.action === "clear") {
      onClear();
      focusBar();
    } else if (button.dataset.chip !== undefined) {
      const { label, lat, lon } = shownChips[Number(button.dataset.chip)];
      onPick({ label, lat, lon });
    }
  });

  search.addEventListener("input", () => onSearch(search.value));
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || shownResults.length === 0) return;
    event.preventDefault();
    const [place] = shownResults;
    pick({ label: placeLabel(place), lat: place.lat, lon: place.lon });
  });

  results.addEventListener("click", (event) => {
    const button = closestTo(event, "button[data-result]");
    if (!button) return;
    const place = shownResults[Number(button.dataset.result)];
    pick({ label: placeLabel(place), lat: place.lat, lon: place.lon });
  });

  saved.addEventListener("click", (event) => {
    const button = closestTo(event, "button");
    if (!button) return;
    const index = Number(button.dataset.index);
    if (button.dataset.action === "remove") {
      onRemovePlace(index);
      /** @type {HTMLElement} */ (saved.querySelector(`[data-index="${index}"]`) ?? saved.querySelector("button") ?? search).focus();
    } else pick(shownPlaces[index]);
  });

  saveForm.addEventListener("click", (event) => {
    const slot = closestTo(event, "button[data-slot]")?.dataset.slot;
    if (slot) onSavePlace(slot);
  });

  saveForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const label = saveLabel.value.trim();
    if (!label) return;
    onSavePlace(label);
    saveLabel.value = "";
  });

  return {
    showDestinations({ active, places, recents, canSaveHere, suggested }) {
      shownPlaces = places;
      const seen = new Set(active ? [active.label] : []);
      const once = (chip) => !seen.has(chip.label) && seen.add(chip.label);
      shownChips = [
        ...places.filter((place) => place.label === suggested).map((place) => ({ ...place, kind: "suggested" })),
        ...[...places].sort((a, b) => slotRank(a) - slotRank(b)).map((place) => ({ ...place, kind: "saved" })),
        ...recents.map((recent) => ({ ...recent, kind: "recent" })),
      ].filter(once);
      bar.replaceChildren(...present([
        active && html("span", { class: "destination-active" },
          html("span", { class: "destination-label" }, "To ", localName(active.label)),
          html("button", { type: "button", "data-action": "clear", "aria-label": "Clear destination" }, "✕")),
        // Search comes before the chips, so a long row never scrolls it out of view.
        html("button", { type: "button", class: "chip where-to", "data-action": "open" }, active ? "Elsewhere…" : "Where to?"),
        ...shownChips
          .map((chip, index) => [chip, index])
          .filter(([chip]) => !active || chip.label !== active.label)
          .map(([chip, index]) => html("button", { type: "button", class: classes("chip", chip.kind), "data-chip": index },
            chip.kind === "suggested" ? ["To ", localName(chip.label), "?"] : localName(chip.label))),
      ]));
      saved.replaceChildren(...places.map((place, index) =>
        html("li", {},
          html("button", { type: "button", class: "place", "data-index": index }, localName(place.label)),
          html("button", { type: "button", class: "remove", "data-action": "remove", "data-index": index },
            html("span", { "aria-hidden": "true" }, "✕"), html("span", { class: "sr-only" }, "Remove "), localName(place.label, { class: "sr-only" })))));
      if (places.length === 0) saved.replaceChildren(html("li", { class: "note" }, "None yet. Save a spot below while you are there."));
      for (const button of saveForm.querySelectorAll("button")) button.disabled = !canSaveHere;
    },

    // The place index may arrive while the dialog is open with a query typed.
    refresh() {
      if (dialog.open && search.value.trim()) onSearch(search.value);
    },

    focusBar,

    showResults(places, near, { query = "", loading = false } = {}) {
      shownResults = places;
      if (places.length === 0) {
        const text = loading ? "Loading places…" : query.trim() ? "No match. Try a neighborhood, landmark or stop name." : "";
        results.replaceChildren(...present([text && html("li", { class: "note" }, text)]));
        announce(text, "picker-announcer");
        return;
      }
      announce(`${places.length} ${places.length === 1 ? "place" : "places"} found`, "picker-announcer");
      results.replaceChildren(...places.map((place, index) =>
        html("li", {},
          html("button", { type: "button", class: "place", "data-result": index },
            localName(placeLabel(place), { class: "place-name" }),
            place.code && html("span", { class: "stop-code small" }, place.code),
            near && html("span", { class: "place-where" }, whereFrom(near, place))))));
    },
  };
}
