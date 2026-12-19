# Sofia Nearby

Live public-transport arrivals for every stop near your phone's position in Sofia, Bulgaria.
A static PWA with no dependencies and no build step: <https://manoldonev.github.io/sofia-nearby/>

## How it works

- `js/app.js` owns the state: it watches the GPS position, polls the live feed every 30 s while
  the page is visible, and re-renders.
- `js/gtfs-realtime.js` decodes the GTFS-realtime TripUpdates feed (protobuf).
- `js/model.js` holds the pure logic: nearby stops, departures per stop, and each stop's
  direction (the next stop with a different name).
- `js/view.js` builds the DOM: the radar and one card per stop.
- `data/network.json` holds the stops and routes from the static GTFS, as of 2026-12-19.

## Data

Both sources are official and published under CC BY 4.0 by the Sofia Urban Mobility Center:

- Live: <https://gtfs.sofiatraffic.bg/api/v1/trip-updates> (bus, tram and trolleybus; no metro)
- Static: <https://gtfs.sofiatraffic.bg/api/v1/static>. `network.json` comes from `stops.txt`
  (location_type 0, ids prefixed A, TB or TM) and `routes.txt`.

## Develop

Serve the folder over HTTP (`python3 -m http.server`) and open <http://localhost:8000>.
Run the tests with `npm test` (Node 22 or later, nothing to install).
