import { classes, html, present } from "./dom.js";
import { roundDistance, titleCase } from "./format.js";
import { compassPoint, offsetMeters } from "./geo.js";

function whereFrom(near, place) {
  const offset = offsetMeters(near, place);
  const meters = Math.hypot(offset.east, offset.north);
  const distance = meters < 1000 ? `${roundDistance(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
  return `${distance} ${compassPoint(offset)}`;
}

const placeLabel = (place) => (place.landmark ? place.name : `${titleCase(place.name)}${place.metro ? " (metro)" : ""}`);

export function createPicker({ onPick, onClear, onSearch, onSavePlace, onRemovePlace }) {
  const bar = document.getElementById("destination");
  const dialog = document.getElementById("picker");
  const search = document.getElementById("place-search");
  const results = document.getElementById("place-results");
  const saved = document.getElementById("saved-places");
  const saveForm = document.getElementById("save-here");
  const saveLabel = document.getElementById("save-label");

  let shownResults = [];
  let shownChips = [];
  let shownPlaces = [];

  const pick = (destination) => {
    dialog.close();
    onPick(destination);
  };

  bar.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.action === "open") {
      search.value = "";
      results.replaceChildren();
      dialog.showModal();
      search.focus();
    } else if (button.dataset.action === "clear") onClear();
    else if (button.dataset.chip !== undefined) {
      const { label, lat, lon } = shownChips[Number(button.dataset.chip)];
      onPick({ label, lat, lon });
    }
  });

  search.addEventListener("input", () => onSearch(search.value));

  results.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-result]");
    if (!button) return;
    const place = shownResults[Number(button.dataset.result)];
    pick({ label: placeLabel(place), lat: place.lat, lon: place.lon });
  });

  saved.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const index = Number(button.dataset.index);
    if (button.dataset.action === "remove") onRemovePlace(index);
    else pick(shownPlaces[index]);
  });

  saveForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const label = saveLabel.value.trim();
    if (!label) return;
    onSavePlace(label);
    saveLabel.value = "";
  });

  return {
    showDestinations({ active, places, recents, canSaveHere }) {
      shownPlaces = places;
      const seen = new Set(active ? [active.label] : []);
      const once = (chip) => !seen.has(chip.label) && seen.add(chip.label);
      shownChips = [
        ...places.map((place) => ({ ...place, kind: "saved" })),
        ...recents.map((recent) => ({ ...recent, kind: "recent" })),
      ].filter(once);
      bar.replaceChildren(...present([
        active && html("span", { class: "destination-active" },
          html("span", { class: "destination-label" }, `To ${active.label}`),
          html("button", { type: "button", "data-action": "clear", "aria-label": `Clear destination ${active.label}` }, "✕")),
        ...shownChips
          .map((chip, index) => [chip, index])
          .filter(([chip]) => !active || chip.label !== active.label)
          .map(([chip, index]) => html("button", { type: "button", class: classes("chip", chip.kind), "data-chip": index }, chip.label)),
        html("button", { type: "button", class: "chip where-to", "data-action": "open" }, active ? "Elsewhere…" : "Where to?"),
      ]));
      saved.replaceChildren(...places.map((place, index) =>
        html("li", {},
          html("button", { type: "button", class: "place", "data-index": index }, place.label),
          html("button", { type: "button", class: "remove", "data-action": "remove", "data-index": index, "aria-label": `Remove ${place.label}` }, "✕"))));
      if (places.length === 0) saved.replaceChildren(html("li", { class: "note" }, "None yet. Save a spot below while you are there."));
      saveForm.querySelector("button").disabled = !canSaveHere;
    },

    showResults(places, near) {
      shownResults = places;
      results.replaceChildren(...places.map((place, index) =>
        html("li", {},
          html("button", { type: "button", class: "place", "data-result": index },
            html("span", { class: "place-name" }, placeLabel(place)),
            place.code && html("span", { class: "stop-code small" }, place.code),
            near && html("span", { class: "place-where" }, whereFrom(near, place))))));
    },
  };
}
