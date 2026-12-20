import { announce, closestTo, html, present } from "./dom.js";
import { optionList, rememberMoreOptions } from "./options.js";
import { cardId } from "./parts.js";
import { patchText, sameShape } from "./patch.js";
import { sketch } from "./sketch/sketch.js";
import { quietSummary, stopCard } from "./stop-card.js";

const HEADER_GAP_PX = 8;

export function createView({ radii, onRadiusChange, onRefresh, onSelectStop }) {
  const pinned = document.getElementById("pinned");
  const list = document.getElementById("list");
  list.addEventListener("toggle", (event) => {
    const target = /** @type {HTMLDetailsElement} */ (event.target);
    if (target.matches?.(".more-options")) rememberMoreOptions(target.open);
  }, true);
  const status = document.getElementById("status");
  const chips = document.getElementById("chips");
  const refresh = document.getElementById("refresh");
  const asOf = document.getElementById("as-of");

  const radiusButtons = radii.map((radius) => html("button", { type: "button", "data-radius": radius }, `${radius} m`));
  chips.replaceChildren(...radiusButtons);

  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--header-height", `${pinned.offsetHeight + HEADER_GAP_PX}px`);
  }).observe(pinned);

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const scrollToStop = (code) => document.getElementById(cardId(code))?.scrollIntoView({ behavior: reducedMotion.matches ? "auto" : "smooth", block: "start" });

  const select = (target) => {
    const element = target.closest("[data-code]");
    if (!element) return;
    const { code } = element.dataset;
    onSelectStop(code);
    if (element.hasAttribute("data-scroll")) scrollToStop(code);
    // From an option, the reader goes on to that stop's departures.
    if (element.matches(".option, .sketch-stop")) document.getElementById(`${cardId(code)}-name`)?.focus({ preventScroll: true });
  };

  chips.addEventListener("click", (event) => {
    const button = closestTo(event, "button[data-radius]");
    if (button) onRadiusChange(Number(button.dataset.radius));
  });
  refresh.addEventListener("click", onRefresh);
  list.addEventListener("click", (event) => {
    if (closestTo(event, "[data-action=resume]")) onRefresh();
    else select(event.target);
  });
  list.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && closestTo(event, ".sketch-stop")) {
      event.preventDefault();
      select(event.target);
    }
  });

  return {
    showRadius(current) {
      for (const button of radiusButtons) {
        const on = Number(button.dataset.radius) === current;
        button.classList.toggle("on", on);
        button.setAttribute("aria-pressed", String(on));
      }
    },

    showDataDate(date) {
      asOf.textContent = date;
    },

    showStatus({ text, problem }) {
      status.textContent = text;
      status.classList.toggle("problem", problem);
    },

    // aria-disabled rather than disabled, so a focused button keeps focus through each poll.
    setRefreshing(refreshing) {
      refresh.setAttribute("aria-disabled", String(refreshing));
    },

    announce,

    showMessage(text) {
      list.replaceChildren(html("p", { class: "message" }, text));
    },

    // The board is rebuilt from scratch, but only swapped in when it differs from what is
    // shown, so a screen reader's place and keyboard focus survive the 10 s clock ticks.
    showBoard(board) {
      const nodes = present([
        board.paused && html("button", { type: "button", class: "paused-banner", "data-action": "resume" }, "Paused to save data. Tap to update."),
        board.notice && html("p", { class: "message" }, board.notice),
        board.widened && html("p", { class: "message" }, `No stops within ${board.radius} m. Showing the nearest ${board.cards.length + board.quiet.length}.`),
        board.options && optionList(board),
        sketch(board),
        board.cards.map((card) => stopCard(card, board)),
        board.quiet.length > 0 && quietSummary(board.quiet, board.cards.length > 0),
      ]);
      const focused = /** @type {HTMLElement | null} */ (document.activeElement?.closest?.("[data-option], .sketch-stop, [id]"));
      const focusKey = focused && list.contains(focused) && (
        focused.dataset.option !== undefined ? `[data-option="${CSS.escape(focused.dataset.option)}"]`
          : focused.matches(".sketch-stop") ? `.sketch-stop[data-code="${CSS.escape(focused.dataset.code)}"]`
            : `#${CSS.escape(focused.id)}`);
      // Most updates only change countdown text, patched in place; a block whose structure
      // changed (a card gaining a departure) is swapped alone; anything else rebuilds.
      const current = [...list.children];
      const sameBlocks = current.length === nodes.length
        && nodes.every((node, index) => node.nodeName === current[index].nodeName && node.id === current[index].id && node.getAttribute("class")?.split(" ")[0] === current[index].getAttribute("class")?.split(" ")[0]);
      if (sameBlocks) {
        nodes.forEach((node, index) => {
          if (sameShape([current[index]], [node])) patchText(current[index], [node]);
          else current[index].replaceWith(node);
        });
      } else list.replaceChildren(...nodes);
      if (focusKey && !list.contains(document.activeElement)) /** @type {HTMLElement | null} */ (list.querySelector(focusKey))?.focus({ preventScroll: true });
    },

    focusOptions() {
      const title = /** @type {HTMLElement | null} */ (list.querySelector("#options-title"));
      title?.focus();
      return Boolean(title);
    },
  };
}
