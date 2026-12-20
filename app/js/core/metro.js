// Metro departures from the static timetable: the live feed carries no metro.

const TIME_ZONE = "Europe/Sofia";
const HALF_DAY_S = 43_200;

const clockParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function localDay(epochSeconds) {
  const parts = Object.fromEntries(clockParts.formatToParts(new Date(epochSeconds * 1000)).map((part) => [part.type, part.value]));
  const secondsIntoDay = Number(parts.hour) * 3600 + Number(parts.minute) * 60 + Number(parts.second);
  return { date: `${parts.year}${parts.month}${parts.day}`, midnight: Math.floor(epochSeconds) - secondsIntoDay };
}

// GTFS times past 24:00 belong to the previous service day, so trips running after
// midnight come from yesterday's timetable.
export function serviceDays(epochSeconds) {
  const today = localDay(epochSeconds);
  return [today, localDay(today.midnight - HALF_DAY_S)];
}

export function indexMetro({ asOf, routes, platforms, patterns, dateSets, trips }) {
  const dates = dateSets.map((set) => new Set(set));
  const indexed = patterns.map((pattern) => ({ ...pattern, trips: [] }));
  for (const [pattern, variant, start, dateSet] of trips) {
    indexed[pattern].trips.push({ offsets: patterns[pattern].offsetVariants[variant], start, dates: dates[dateSet] });
  }
  return { asOf, routes, platforms, patterns: indexed };
}

export function nextMetroTrip(pattern, boardIndex, earliest, days) {
  let best = null;
  for (const { date, midnight } of days) {
    for (const trip of pattern.trips) {
      if (!trip.dates.has(date)) continue;
      const boardTime = midnight + trip.start + trip.offsets[boardIndex];
      if (boardTime >= earliest && (!best || boardTime < best.boardTime)) {
        best = { boardTime, timeAt: (index) => midnight + trip.start + trip.offsets[index] };
      }
    }
  }
  return best;
}
