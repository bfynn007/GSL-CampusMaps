# Live location, directions and the campus assistant (Makola pilot)

What students get on `makola-campus-map.html`, how it works, and how to keep it right.
Only the Makola page loads any of this; the other campus pages are unchanged.

## What it does

- **My location**: a blue dot with an accuracy ring. It says "You're in X" only when the whole ring sits inside one building, "Near X" when it touches one, and "You're not on campus" (with a Google Maps link) off the compound.
- **Search** (Locations box): finds buildings, offices, washrooms and the clinic. It also handles students' own words ("pay fees", "toilet", "wifi"), typos and filler words.
- **Directions**: available on every details card and in the assistant. Shows a route line, distance, walking time and plain steps ("Walk 35 m past the Shaded Seating Area, then turn left towards the Canteen"; gradual bends read "bear left"). Wording names only buildings and places from the data, never door or path labels. With no location it starts from the building picked in **From** (default: Main Entrance; it goes back to the Main Entrance when the route is closed, and shows "from your message" when the assistant set it). It re-routes when the walker leaves the line and tells them when they've arrived. The first step gives a frame of reference ("With the Shaded Seating Area on your left…", "Face the Administration Block…"). Each step is rounded to 5 m and the total is the sum of the steps. A green dot marks the start and a larger disc the destination (red for an emergency).
- **Step-free** uses only doors and links marked `stepFree: true` in `makola-routes.js`. If there is no such route, or a door's access is unknown, no line is drawn and the card says "No confirmed step-free route to X. Please ask at the Main Entrance" (or "there are steps at the entrance"), with a button for the route with steps. A normal route is never drawn while Step-free is on. *Nearest washroom* picks the closest by walking distance, but counts the upstairs West Wing Washroom as 40 m further and the ground-floor East Wing Washroom (third hexagonal section of the Library & Academic Block) as 25 m further, unless the walker is already inside that building. So people coming from the Main Entrance, the car parks and the Canteen get the Main Washroom. Step-free leaves upstairs ones out.
- **No line through buildings**: the dashed line from the blue dot joins the nearest path it can reach without crossing a building. Someone inside a building is routed out through one of that building's own entrances. Anything in `places` without `open: true` counts as a building.
- **Ask** (bottom right): a campus assistant. Replies are fixed sentences filled in from the campus data only. There is no AI model, so it can't invent a room. It covers: where is X, directions ("from the Dome to the canteen" sets both ends), how far, nearest washroom (all three compared), places to eat (both listed, nearest first, from `groups.food`), step-free requests (switch Step-free on), emergencies (Clinic route drawn at once, steps taken from that route), opening times and contacts (says they're missing and offers the Help Desk), where am I, hello, thanks and help. Matches must be confident; off-topic, non-English or garbled questions get "Sorry, I can only help with places on campus". On narrow screens it shrinks to a one-line bar when it draws a route; at 1180 px and wider it docks on the right.
- **Voice** (`assets/js/voice.js`, built into the browser, no AI model):
  - *Ask by voice*: the microphone button in the assistant. The answer is read back. In Chrome the speech is turned into text by the browser maker's service, so it needs a connection and the assistant says so; typing always works.
  - *Read answers aloud*: the speaker button in the assistant's header (remembered per phone).
  - *Speak directions*: a tick box in the directions bar. Says the route when it starts, each turn as the walker reaches it (within 12 m), re-routes and arrival. Uses the phone's own voice, so it works offline.
- **Offline**: once visited, the page, data and plan are cached by `sw.js`, and GPS needs no network. Safari deletes a site's saved files after 7 days without a visit.

## Files

| File | Role |
|---|---|
| `assets/js/makola.geo.js` | Plan ↔ lat/lon (calibrated; `offsetMetres` for a measured GPS shift) |
| `assets/js/locate.js` | Blue dot, ring and status line |
| `assets/js/search.js` | Matching and ranking |
| `assets/data/makola.js` → `ask` | Student phrasing → place. Add real questions here |
| `assets/data/makola-routes.js` | The walkable network (**draft**) |
| `assets/js/route.js` | Routing (ngraph.path in `assets/vendor/`) |
| `assets/js/chat.js` | The assistant |
| `assets/js/voice.js` | Speaking and listening (browser built-ins) |
| `assets/js/feedback.js` + `nginx/default.conf` | Logs unanswered questions |
| `sw.js`, `manifest.webmanifest`, `assets/js/offline.js` | Offline (offline.js registers sw.js) |
| `tools/` | Maintainer tools, **not deployed** |

## Keeping it right

**Edit the paths** (they were drawn from the plan and still need walking on site):
1. Serve the repo locally, for example `python -m http.server 8000`, then open `http://localhost:8000/tools/routes-admin.html`.
2. Drag points, link them, and mark links as *closed* (with a note students will see) or *stairs*. Mark doors that are *staff only*. Set each door's **Step-free entrance** (confirmed / steps / unknown) and, where needed, a link's **Step-free** value; links without one follow `edgeStepFree` at the top of the file (true: the school confirmed all outdoor paving is level). Only enter what has been confirmed: unknown stays unknown and the map says so.
3. Keep every link on open ground: a link that cuts a building outline draws a line through it. `GSL.route.edgeCrossings()` (in the browser console, or `node routing.e2e.mjs`) lists any that do; the ramp (`structure: true` in `makola.js`) counts as a building for this. A link the school says is not for walking stays in the file tagged `{ avoid: true, why: '…' }` (routes never use it; the back of the Management Car Park is one). A link drawn where the plan is too tight to be sure is tagged `{ needsSiteCheck: true, site: '…' }` (the rear path past the top of the ramp is one). A door that only leads to certain rooms gets `rooms: ['Finance Unit']`; upstairs service points get `upstairs: true` in `makola.js`, and ground-floor ones inside a teaching block get `indoor: true`. A real walkway through a building (the one with stairs between the library's second and third sections) is a link tagged `{ passage: true, stairs: true, say: '…' }`: the building check allows it and the steps name it. The strip down the library's east side is not walkable, so it has no link.
4. Copy the export over `assets/data/makola-routes.js`. Once the paths have been walked, change `status: 'draft'` to `'checked'` to remove the "still being checked" line.

**GPS offset**: stand at the Justice Fountain or the main gate with a phone and note the reading. If the dot is consistently off by a few metres, put the shift in `offsetMetres` in `makola.geo.js`.

**Unanswered questions**: the server writes them to `/var/log/gsl/search-misses.log` (the `search_logs` volume) with no IP or device details. Rejected floods are not written.
```
docker compose exec site cat /var/log/gsl/search-misses.log > misses.log
python tools/read-search-misses.py misses.log
```
Add the common ones to the `ask` table.

**Releasing**: bump `VERSION` in `sw.js` whenever any file it lists changes. Otherwise phones keep the old copy until a later visit.

## Testing a build locally

```
docker build -t gsl-map-test .
docker run -d --name gsl-map-test -p 8088:80 gsl-map-test
```
Then open `http://localhost:8088/makola-campus-map.html`. Add `?fake=5.5465785,-0.2053573,4` (lat, lon, accuracy in metres) and press **My location** to pretend you're in the Canteen.

## Layout

The map takes the full width it is given and the page scrolls (it is not squeezed to fit one screen height).
Clicking a pin (or Clinic / Washrooms) opens a pop-up card right beside the pin, inside the part of the map that
is on screen; the page never scrolls for it. Phones keep the bottom sheet instead. Directions, the location
status and the assistant go below the map at 721-1179 px (one column up to 960 px) and in a sticky side panel
(340-420 px) from 1180 px, beside the map (up to about 1000 px). The side area is hidden while nothing is open,
so the map is centred with no blank column. The control row (Clinic,
Washrooms, Ask) sticks under the header on tablet and desktop. A route is framed inside the visible part of
the map, scrolling the page and zooming out a little on short windows if needed.

There is no reset button. Closing the route card, a place card or the Clinic/Washrooms sheet returns to the
whole campus, as does a double-click on the map. Zoom stays between 0.7x and 2.6x, and the view can't be
panned off campus: at least 60% of the campus outline stays in view (or, zoomed in, at least 60% of the view
is campus).

## Caching

`sw.js` fetches code, styles and data from the network first (the cache is only used offline), so a phone
never runs files from two releases together. An earlier cache-first setup once paired a new `chat.js` with
an old `map-core.js`, which left the assistant blank. Images are still cache-first.

## Left and right

Positions in the data are given as seen on the map (north is up): "west end (left on the map)". Which side
something is on as you walk in has not been checked on site.

## Browser tests

```
cd tests
npm install            # Playwright 1.58.2, matching the Chromium already installed
npm test               # makola.e2e.mjs, round2.e2e.mjs, routing.e2e.mjs; needs the site on http://127.0.0.1:8088 (BASE=... to change)
node routeshots.mjs after  # Services Block -> Main Washroom and Main Entrance -> Clinic at 390 and 1280 px
npm run screens -- after   # 390 and 1280 px screenshots (chat, route card, Washrooms sheet, view after closing a card) into tests/output/
node audit.mjs         # every start x every destination: totals, building crossings, sample steps
```
Serve the site first, for example `python -m http.server 8088` from the repo root, or the Docker image above. `tests/` is not copied into the Docker image.

## Not done yet

- Smart matching (embeddings): not built yet.
- Voice has been tested with simulated speech only; it still needs trying on real Android and iPhone handsets.
- The route network and door choices need a walk on site; no door is tagged staff-only yet.
- Step-free access is unknown (null) for the East Wing Washroom door, the library's plaza entrance and the Finance wing door. Step-free directions to those say so.
- Opening times (`hours: null`) and contact details are not in the data. There is no emergency number on the map; the school asked for it to be left out.
- No real GPS reading has been taken on site yet, so `offsetMetres` is 0.
