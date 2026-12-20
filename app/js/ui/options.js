import { formatClock, formatMinutes, roundDistance, titleCase } from "../core/format.js";
import { classes, html, localName } from "./dom.js";
import { routeBadge, sentence, stopRef } from "./parts.js";

function transitOption(option, now, hero = false) {
  const { route, headsign, board, metro, surface } = option;
  const next = metro ?? surface;
  const exit = (next ?? option).alight;
  const title = next
    ? [`${sentence(route.kind)} to `, localName(titleCase(next.board.name)), `, then ${next.route.name} to `, localName(titleCase(next.headsign))]
    : [`${sentence(route.kind)} to `, localName(titleCase(headsign))];
  const scheduled = option.kind.startsWith("metro") ? "scheduled " : "";
  const leaveIn = board.time - now - board.walk;
  const key = [option.kind, route.name, headsign, next?.route.name ?? ""].join("|");
  // A live row opens its stop's card; a metro row has no card, so it is not a button.
  const rowClass = classes("option", option.hurry && "hurry", hero && "hero");
  const row = board.code
    ? ["button", { type: "button", class: rowClass, "data-code": board.code, "data-scroll": "", "data-option": key }]
    : ["div", { class: rowClass, "data-option": key }];
  return html(...row,
    html("span", { class: "option-badges" }, routeBadge(route), next && routeBadge(next.route)),
    html("span", { class: "option-body" },
      html("span", { class: "option-title" }, title),
      html("span", { class: "option-detail" },
        stopRef(board), ` · ${formatMinutes(board.walk)} walk`, board.toward && [" · toward ", localName(titleCase(board.toward))]),
      html("span", { class: "option-detail" }, "get off at ", localName(titleCase(exit.name)), ` · ${formatMinutes(exit.walk)} walk`),
      html("span", { class: "option-detail" },
        option.hurry
          ? html("strong", { class: "leave-now" }, "Leave now")
          : html("strong", { class: "leave-in" }, `Leave in ${formatMinutes(leaveIn)}`),
        ` · ${scheduled}departs ${formatClock(board.time)}`, next && ` · change ${formatClock(next.board.time)}`, ` · arrive ~${formatClock(option.arrival)}`)),
    tripTotal(option.arrival - now));
}

function tripTotal(seconds) {
  return html("span", { class: "option-total" }, html("small", {}, "arrive in"), formatMinutes(seconds));
}

function walkOption(option, now, hero = false) {
  const distance = option.meters < 1000 ? `${roundDistance(option.meters)} m` : `${(option.meters / 1000).toFixed(1)} km`;
  return html("div", { class: classes("option", hero && "hero") },
    html("span", { class: "route-badge walk-badge" }, "Walk"),
    html("span", { class: "option-body" },
      html("span", { class: "option-title" }, `Walk all the way · ${distance}`),
      html("span", { class: "option-detail" }, `arrive ~${formatClock(option.arrival)}`)),
    tripTotal(option.arrival - now));
}

const optionRow = (option, now, hero) => (option.kind === "walk" ? walkOption(option, now, hero) : transitOption(option, now, hero));

// The best trip is the answer; the runner-up says what missing it costs; the rest wait behind a tap.
function rankedOptions([best, runnerUp, ...rest], now) {
  const missCost = runnerUp && Math.round((runnerUp.arrival - best.arrival) / 60);
  return [
    optionRow(best, now, true),
    runnerUp && html("p", { class: "note miss-cost" }, missCost > 0 ? `Next best arrives ${missCost} min later:` : "Next best arrives about the same time:"),
    runnerUp && optionRow(runnerUp, now, false),
    rest.length > 0 && html("details", { class: "more-options", open: moreOptionsOpen ? "" : undefined },
      html("summary", { "data-option": "more" }, `Other ways (${rest.length})`),
      rest.map((option) => optionRow(option, now, false))),
  ];
}

// Kept across rebuilds, so an update never folds the list a reader opened.
let moreOptionsOpen = false;

export const rememberMoreOptions = (open) => {
  moreOptionsOpen = open;
};

function emptyOptionsText({ livePending, liveMissing, canWiden }) {
  if (livePending || liveMissing) return "No metro trip or walk fits; buses, trams and trolleys show once live data is in.";
  return canWiden ? "No trip from the stops in range. Try a wider radius." : "No trip with at most one change found from here.";
}

export function optionList({ options, destination, livePending, liveMissing, canWiden, now }) {
  return html("section", { class: "options", "aria-labelledby": "options-title" },
    html("h2", { class: "options-title", id: "options-title", tabindex: -1 }, "To ", localName(destination.label)),
    livePending && html("p", { class: "note" }, "Loading buses, trams and trolleys…"),
    liveMissing && html("p", { class: "note" }, "No live data: buses, trams and trolleys are left out."),
    options.length === 0
      ? html("p", { class: "note" }, emptyOptionsText({ livePending, liveMissing, canWiden }))
      : rankedOptions(options, now),
    html("p", { class: "note fine-print" }, "Direct trips, plus one change to or from the metro. Arrival times are estimates; metro times come from the timetable."));
}
