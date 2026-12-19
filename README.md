# Sofia Nearby

Live public-transport arrivals for every stop near your phone's position in Sofia, Bulgaria, and
the quickest ways to a rough destination ("Lozenets", "НДК", "Megapark").
A static PWA with no dependencies and no build step: <https://manoldonev.github.io/sofia-nearby/>

## How it works

- `js/app.js` owns the state: it watches the GPS position, polls the live feed every 30 s while
  the page is visible and in use (polling stops after two minutes without a touch, 45 s with
  Data Saver), and re-renders. The rules it follows (when a fix is too old, what the
  destination bar offers, when to ask the relay again, when to pause) live in `js/session.js`.
- `relay/` is a Cloudflare Worker that serves the live feed gzipped and cut to the trips passing
  near the phone and its destination, a few KB instead of the official ~0.5 MB file. The app
  sends positions rounded to 0.01° and falls back to the official feed when the relay fails.
  Deploy it with `relay/deploy.sh`, which takes a narrow API token from the macOS Keychain
  (service `sofia-nearby-cloudflare`), runs the tests and then a pinned Wrangler. The relay's
  address is in `RELAY_URL` (`js/app.js`) and in the page's CSP (`index.html`); change both.
- `js/gtfs-realtime.js` decodes the GTFS-realtime TripUpdates feed (protobuf).
- `js/model.js` holds the pure logic: nearby stops, departures per stop, and each stop's
  direction (the next stop with a different name).
- `js/toward.js` ranks the ways to a destination: live direct bus, tram and trolley trips you can
  still catch on foot, scheduled metro trips (`js/metro.js`), a live ride with one change to or
  from the metro, and walking. It is not a general route planner.
- `js/places.js` matches a typed place in Latin or Cyrillic against OpenStreetMap places, metro
  stations and stops; `js/picker.js` is the destination bar and search dialog. A destination is
  kept in the URL (`#to=lat,lon,label`), so it can be bookmarked. Places saved as Home and Work
  are also reached by `#to=home` and `#to=work`, which the installed app offers as long-press
  shortcuts.
- `js/view.js` builds the DOM: the destination options, a hand-drawn-style sketch of the streets,
  parks and stops around you, and one card per stop. `js/streets.js` loads the sketch's tiles.

## Data

- Transit, from the Sofia Urban Mobility Center, CC BY 4.0. Live:
  <https://gtfs.sofiatraffic.bg/api/v1/trip-updates> (bus, tram and trolleybus; no metro).
  Static: <https://gtfs.sofiatraffic.bg/api/v1/static>, turned into `data/network.json` and
  `data/metro.json` by `node tools/build-data.mjs <unzipped-gtfs-dir> <as-of YYYY-MM-DD>`.
- Places and streets, © OpenStreetMap contributors, ODbL. `data/places.json` and
  `data/streets/` come from Geofabrik's Bulgaria extract, cut to Sofia with osmium-tool, by
  `node tools/build-osm.mjs <sofia.osm.pbf>` (the script's header has the commands).

To refresh the data: run both builders, then `npm test` (it fails a month before the metro
timetable runs out), then `relay/deploy.sh`, since the relay bundles `data/network.json`.

## Develop

Serve the folder over HTTP (`python3 -m http.server`) and open <http://localhost:8000>.
Run the tests with `npm test` (Node 22 or later, nothing to install).
