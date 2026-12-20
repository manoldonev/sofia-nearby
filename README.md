# Sofia Nearby

Open it anywhere in Sofia and see every stop around you with its next departures. Tell it roughly
where you are going and it tells you which line to take, from which stop, and when to leave.

**<https://manoldonev.github.io/sofia-nearby/>**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<p>
  <img src="docs/screenshot-map.png" alt="Sofia Nearby on a phone: a hand-drawn map of the streets and stops around you, an arrow towards Lozenets, and the nearest stop's live departures." width="300">
  <img src="docs/screenshot-directions.png" alt="The best way to Lozenets: bus 94 from a stop two minutes away, leave in 4 minutes, arrive in 17; the runner-up, trolley 6, arrives 2 minutes later." width="300">
</p>

## Use it

1. Open the link on your phone and allow location.
2. Tap the destination bar and type a place in Latin or Cyrillic: "Lozenets", "НДК", "Мегапарк",
   a stop name. Search works offline.
3. Read the top row. That is the answer.

To keep it handy, add it to your home screen ("Install app" or "Add to Home Screen"). In the
search dialog, save where you stand as Home or Work. The installed app then offers **To Home** and
**To Work** on a long press of its icon, and standing near one suggests the other.

The chosen destination lives in the URL (`#to=42.68579,23.32142,Lozenets`), so you can bookmark
it or send it to someone. `#to=home` and `#to=work` resolve to the places saved on that phone.

## What you see

- **The verdict.** One row with the line, the stop to board at and the walk there, when to leave,
  where to get off, and when you arrive. Under it, the runner-up and what missing the first costs.
  Other ways wait behind a tap. Options cover direct bus, tram and trolleybus trips, the metro,
  one change to or from the metro, and walking all the way.
- **The sketch.** A hand-drawn-style map of the streets, parks and stops around you, with stop
  codes placed so none overlap.
- **Stop cards.** One per stop within 300, 500 or 800 m, with live departures and which way each
  line is heading.

It works on weak signal, uses little data, follows the phone's light or dark theme, and announces
updates to screen readers.

## How it works

A static PWA: plain ES modules, no runtime dependencies, no build step. GitHub Pages publishes
only `app/`.

| Path | Role |
| --- | --- |
| `app/js/main.js` | Wires it together: starts location, the feed, the data loads and the view. |
| `app/js/config.js` | Settings in one place: the relay address, timeouts, poll intervals. |
| `app/js/core/` | Pure logic, no DOM: the GTFS-realtime decoder, nearby stops and departures (`model.js`), ranking the ways to a destination (`toward.js`, `metro.js`), place search and `#to=` links, the app–relay agreement (`relay-protocol.js`), text formatting. |
| `app/js/state/` | One store that redraws once per frame, the rules derived from state (`selectors.js`), saved places. |
| `app/js/effects/` | Everything that talks to the outside: GPS, the live feed, data and tile loads, service-worker updates. |
| `app/js/ui/` | The DOM: the board, stop cards, trip options, the destination picker, and the sketch map with its label layout. |
| `app/sw.js` | Service worker: precaches a versioned app shell so the app opens offline, and applies an update while the app is hidden. |
| `relay/` | The Cloudflare Worker described below. |
| `tools/` | Data builders; `sync-shell.mjs` regenerates the service worker's file list and the page's module preloads. |

**Data use.** The official live feed is one uncompressed file for the whole city, about 0.5 MB.
The app asks a small Cloudflare Worker (`relay/`) instead. It returns only the trips calling near
you and your destination, each cut to the stops the app reads, gzipped: by day about 10 KB at the
edge of the city and 20–30 KB in the center, a few KB at night. Polling stops after two minutes without a touch
(45 s with Data Saver on); a touch or a return to the app fetches again at once.

**Privacy.** The relay receives your position and destination rounded to 0.01° (about 1 km). It
runs on the owner's own Cloudflare account, and its code keeps no record of requests. If it fails or answers oddly, the
app falls back to the official feed directly. Saved places stay in the browser.

## Develop

Needs Node 22 or later.

```sh
npm start            # serves app/ at http://localhost:8000
npm test             # node --test
npm ci && npm run check   # type-check the JavaScript (TypeScript via JSDoc; CI runs it too)
```

After adding, removing or renaming a file under `app/`, run `node tools/sync-shell.mjs`; a test
fails until you do.

### Data refresh

A nightly workflow (`data.yml`) downloads the static GTFS feed, rebuilds `app/data/network.json`
and `app/data/metro.json`, and, when something a rider would notice changed, runs the tests,
commits, and redeploys the site and the relay. By hand:

```sh
# Transit: unzip https://gtfs.sofiatraffic.bg/api/v1/static first
node tools/build-data.mjs <unzipped-gtfs-dir> <as-of YYYY-MM-DD>

# Places and streets: Geofabrik's Bulgaria extract cut to Sofia with osmium-tool
# (the script's header has the commands)
node tools/build-osm.mjs <sofia.osm.pbf>
```

The tests fail a month before the metro timetable runs out.

The data files are kept formatted in the repo, one stop, trip or street per line, so a change
reads as a small diff; the Pages deploy minifies them (`node tools/json-format.mjs`). The nightly
job commits only when a stop, a line or an upcoming metro trip changed (`tools/data-changed.mjs`),
not when the feed merely reorders rows or nudges a coordinate.

### Deploy

- Site: every push to `main` runs the tests and deploys `app/` to GitHub Pages (`pages.yml`).
  CI (`ci.yml`) also runs the tests and the type check on every push and weekly.
- Relay: `relay.yml` deploys it when `relay/` or the code it shares changes, with the
  `CLOUDFLARE_API_TOKEN` repository secret. From a Mac, `npm run deploy:relay` does the same with
  a narrow token from the Keychain (service `sofia-nearby-cloudflare`) and the locked Wrangler.
- The relay's address is in `app/js/config.js` and in the page's CSP (`app/index.html`); change
  both.

## Data and license

- Transit data: Sofia Urban Mobility Center, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Live: <https://gtfs.sofiatraffic.bg/api/v1/trip-updates> (bus, tram and trolleybus; the feed has
  no metro, so metro times come from the timetable). Static: <https://gtfs.sofiatraffic.bg/api/v1/static>.
- Places and streets: © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/).
- Code: [MIT](LICENSE).

Arrival times are estimates. Check the stop when it matters.
