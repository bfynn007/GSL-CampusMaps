# Live location, directions and the campus assistant (Makola pilot)

What students get on `makola-campus-map.html`, how it works, and how to keep it right.
Only the Makola page loads any of this; the other campus pages are unchanged.

## What it does

- **My location**: a blue dot with an accuracy ring. It says "You're in X" only when the whole ring sits inside one building, "Near X" when it touches one, and "You're not on campus" (with a Google Maps link) off the compound.
- **Search** (Locations box): finds buildings, offices, washrooms and the clinic. It also handles students' own words ("pay fees", "toilet", "wifi"), typos and filler words.
- **Directions**: available on every details card and in the assistant. Shows a route line, distance, walking time and plain steps ("Walk 35 m past the Shaded Seating Area, then turn left towards the Canteen"; gradual bends read "bear left"). Wording names only buildings and places from the data, never door or path labels. With no location it starts from a building picked in the bar (default: Main Entrance). It re-routes when the walker leaves the line and tells them when they've arrived. *Step-free* prefers the ramp (Disability Access Path) and says when step access isn't confirmed. *Nearest washroom* picks the closest by walking distance, but counts the upstairs West Wing Washroom as 40 m further and the ground-floor East Wing Washroom (third hexagonal section of the Library & Academic Block) as 25 m further, unless the walker is already inside that building. So people coming from the Main Entrance, the car parks and the Canteen get the Main Washroom. Step-free leaves upstairs ones out.
- **No line through buildings**: the dashed line from the blue dot joins the nearest path it can reach without crossing a building. Someone inside a building is routed out through one of that building's own entrances. Anything in `places` without `open: true` counts as a building.
- **Ask** (bottom right): a campus assistant. Replies are fixed sentences filled in from the campus data only. There is no AI model, so it can't invent a room. It covers: where is X, directions, how far, nearest washroom or clinic, where am I, hello, thanks and help.
- **Voice** (`assets/js/voice.js`, built into the browser, no AI model):
  - *Ask by voice*: the microphone button in the assistant. The answer is read back. In Chrome the speech is turned into text by the browser maker's service, so it needs a connection and the assistant says so; typing always works.
  - *Read answers aloud*: the speaker button in the assistant's header (remembered per phone).
  - *Speak directions*: a tick box in the directions bar. Says the route when it starts, each turn as the walker reaches it (within 12 m), re-routes and arrival. Uses the phone's own voice, so it works offline.
- **Offline**: once visited, the page, data and plan are cached by `sw.js`, and GPS needs no network. Phones are offered an install (Chrome) or told to use Add to Home Screen (iPhone). Safari deletes saved files after 7 days unless the page is added to the Home Screen.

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
| `sw.js`, `manifest.webmanifest`, `assets/js/offline.js` | Offline and install |
| `tools/` | Maintainer tools, **not deployed** |

## Keeping it right

**Edit the paths** (they were drawn from the plan and still need walking on site):
1. Serve the repo locally, for example `python -m http.server 8000`, then open `http://localhost:8000/tools/routes-admin.html`.
2. Drag points, link them, and mark links as *closed* (with a note students will see) or *stairs*. Mark doors that are *staff only*.
3. Keep every link on open ground: a link that cuts a building outline draws a line through it. A door that only leads to certain rooms gets `rooms: ['Finance Unit']`; upstairs service points get `upstairs: true` in `makola.js`, and ground-floor ones inside a teaching block get `indoor: true`. A real walkway through a building (the one with stairs between the library's second and third sections) is a link tagged `{ passage: true, stairs: true, say: '…' }`: the building check allows it and the steps name it. The strip down the library's east side is not walkable, so it has no link.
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

## Not done yet

- Smart matching (embeddings): not built yet.
- Voice has been tested with simulated speech only; it still needs trying on real Android and iPhone handsets.
- The route network and door choices need a walk on site; no door is tagged stairs or staff-only yet.
- No real GPS reading has been taken on site yet, so `offsetMetres` is 0.
