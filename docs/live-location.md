# Directions and the campus assistant

What students get on `makola-campus-map.html`, how it works, and how to keep it right.
This page describes Makola in detail. KNUST, GIMPA, UPSA and ACCE use the same assistant, search and directions (`assets/js/features/`) with their own data: see the README and the chatbot guide. Offline use is on Makola only.

For the chatbot design and steps to reuse it on another campus, see the
[campus chatbot implementation guide](chatbot-implementation.md).

## What it does

- **No GPS**: the live location (the blue dot and the My location button) was removed on 2026-12-07. The campus is too small for phone GPS to tell one building from the next, so the map never asks for a position. Routes start from the building picked in **From**, or the one the walker names to the assistant ("I'm at the Canteen"). Asked "where am I?", the assistant says so and asks where they are.
- **Search** (Locations box): finds buildings, offices, washrooms and the clinic. It also handles students' own words ("pay fees", "toilet", "wifi"), typos and filler words.
- **Directions**: available on every details card and in the assistant. Shows a route line, distance, walking time and plain steps ("Walk 35 m past the Shaded Seating Area, then turn left towards the Canteen"; gradual bends read "bear left"). Wording names only buildings and places from the data, never door or path labels. It starts from the building picked in **From** (default: Main Entrance; it goes back to the Main Entrance when the route is closed, and shows "from your message" when the assistant set it). The line is drawn in short dashes that flow toward the destination. The first step gives a frame of reference ("With the Shaded Seating Area on your left…", "Face the Administration Block…"). Each step is rounded to 5 m and the total is the sum of the steps. A green dot marks the start and a larger disc the destination (red for an emergency).
- **Step-free** uses only doors and links marked `stepFree: true` in `makola/routes.js`. If there is no such route, or a door's access is unknown, no line is drawn and the card says "No confirmed step-free route to X. Please ask at the Main Entrance" (or "there are steps at the entrance"), with a button for the route with steps. A normal route is never drawn while Step-free is on. A washroom request compares all three from the **From** place and draws the shortest walk, but counts the upstairs West Wing Washroom as 40 m further and the ground-floor East Wing Washroom (third hexagonal section of the Library & Academic Block) as 25 m further, unless the route starts in that building. So routes starting from the Main Entrance, the car parks and the Canteen get the Main Washroom. Step-free leaves upstairs ones out.
- **No line through buildings**: route links never cut a building outline (walkways through a building are tagged `passage`). A start picked by building leaves by whichever general entrance gives the shortest walk. For example, "From: Administration Block" starts at its main door. With **No stairs** on, the routing engine also requires a confirmed stair-free exit. Anything in `places` without `open: true` counts as a building.
- **Library main entrance** (school, 2026-12-14): the front of the first of the three hexagonal sections, beside the Disability Access Path (door `lib-main`, drawn at the hexagon's front face). It is the way in for the whole block by default: Main Library and Librarian's Office (third floor), HOD Offices (ground floor), Part One Classroom, GLC; the last step names the floor. Exceptions: the **Reading Room** (third floor) is reached by the stairs in the walkway between the second and third sections (door `reading-stairs`, spot not surveyed), the IT Office (DTI) and the East Wing Washroom have their own doors, and No stairs goes in by the Disability Access Path. On the card, the line saying where the room is ("Main Library: on the third floor") is bold and highlighted.
- **No stairs** goes off when a route is closed; tick it again for the next one.
- **Finance Unit**: its door (`admin-wing`) has no stairs (school, 2026-12-14), so No stairs routes reach it.
- **Administration Block walkway** (school, 2026-12-14): a level walkway runs through the block between its many-sided front part and its long rectangular wing, from the side facing the Dome (`admin-e`) to the western path by the Management Car Park (`w-walk`). Registry/Dome to the Southern Student Services, the Services Block or the Finance Unit use it. Stairs off it (door `admin-stairs`, drawn half-way, not surveyed) lead to the first floor: the Hall above the Finance Unit on one side, the Part Two Classroom on the other; routes to those two end there with a last "Climb the stairs..." step (No stairs still uses the first-floor walkway from the library). The Finance Unit door stays on the long wing facing the Dome; the strip from there down to the southern edge is **not a path** (`avoid`).
- **Stores and Procurement Units**: upper floor, at the back of the Main Washroom & Stores Block (from above it shares one roof with the washrooms). Routes go along the rear path, turn into the small path between the Canteen and the block, and end at the foot of the stairs there (door `stores-stairs`, kept for those two rooms only), with a last step: "Climb the stairs to the upper floor. The Stores Unit and the Procurement Unit face each other at the top." The Main Washroom keeps its own door. Where along the path the stairs start has not been surveyed (the link is `needsSiteCheck`).
- **Ask** (bottom right): a campus assistant. Replies are fixed sentences filled in from the campus data only. There is no AI model, so it can't invent a room. It covers: where is X, directions ("from the Dome to the canteen" sets both ends), how far, where the washrooms are (all three compared from **From**), places to eat (both listed, shortest walk first, from `groups.food`), step-free requests (switch Step-free on), emergencies (Clinic route drawn at once, steps taken from that route), opening times and contacts (says they're missing and offers the Help Desk), where am I (the map doesn't use GPS: it asks where they are), hello, thanks and help. Matches must be confident; off-topic, non-English or garbled questions get "Sorry, I can only help with places on campus". On narrow screens it shrinks to a one-line bar when it draws a route; at 1180 px and wider it docks on the right.
- **Voice** (`assets/js/features/voice.js`, built into the browser, no AI model):
  - *Ask by voice*: the microphone button in the assistant. The answer is read back. In Chrome the speech is turned into text by the browser maker's service, so it needs a connection and the assistant says so; typing always works.
  - *Read answers aloud*: the speaker button in the assistant's header (remembered per phone).
  - *Speak directions*: a tick box in the directions bar. Says the route and its first step when it starts. The steps stay on screen as the walker moves. Ask and directions share the bundled campus voice. Makola can use it offline after the first successful use if the browser retains the voice files.
- **Offline**: once visited, the page, data and plan are cached by `sw.js`. Safari deletes a site's saved files after 7 days without a visit.

## Files

| File | Role |
|---|---|
| `assets/data/makola/geo.js` | Plan ↔ lat/lon: real distances in metres for routes, and the campus outline for the pan limit |
| `assets/css/directions.css` | The route line (flowing dashes), its markers and the directions card |
| `assets/js/features/search.js` | Matching and ranking |
| `assets/data/makola/places.js` → `ask` | Student phrasing → place. Add real questions here |
| `assets/data/makola/routes.js` | The walkable network (**draft**) |
| `assets/js/features/route.js` | Routing (ngraph.path in `assets/vendor/`) |
| `assets/js/features/chat.js` | The assistant |
| `assets/js/features/voice.js` | Speaking and listening (browser built-ins) |
| `sw.js`, `manifest.webmanifest`, `assets/js/core/offline.js` | Offline (offline.js registers sw.js) |
| `tools/` | Maintainer tools, **not deployed** |

## Keeping it right

**Edit the paths** (they were drawn from the plan and still need walking on site):
1. Serve the repo locally, for example `python -m http.server 8000`, then open `http://localhost:8000/tools/routes-admin.html`.
2. Drag points, link them, and mark links as *closed* (with a note students will see) or *stairs*. Mark doors that are *staff only*. Set each door's **Step-free entrance** (confirmed / steps / unknown) and, where needed, a link's **Step-free** value; links without one follow `edgeStepFree` at the top of the file (true: the school confirmed all outdoor paving is level). Only enter what has been confirmed: unknown stays unknown and the map says so.
3. Keep every link on open ground: a link that cuts a building outline draws a line through it. `GSL.route.edgeCrossings()` (in the browser console, or `node routing.e2e.mjs`) lists any that do; the ramp (`structure: true` in `makola/places.js`) counts as a building for this. A link the school says is not for walking stays in the file tagged `{ avoid: true, why: '…' }` (routes never use it; the back of the Management Car Park is one). A link drawn where the plan is too tight to be sure is tagged `{ needsSiteCheck: true, site: '…' }` (the rear path past the top of the ramp is one). A door that only leads to certain rooms gets `rooms: ['Finance Unit']` (and `floor`, `endAt`, `arrive` and `access` when the way in is a stairs, as for the Stores and Procurement Units); upstairs service points get `upstairs: true` in `makola/places.js`, and ground-floor ones inside a teaching block get `indoor: true`. A real walkway through a building (the one with stairs between the library's second and third sections) is a link tagged `{ passage: true, stairs: true, say: '…' }`: the building check allows it and the steps name it. The strip down the library's east side is not walkable, so it has no link.
4. Copy the export over `assets/data/makola/routes.js`. Once the paths have been walked, change `status: 'draft'` to `'checked'` to remove the "still being checked" line.

The site does not submit unanswered questions. Add examples volunteered during testing
to the `ask` table.

**Releasing**: bump `VERSION` in `sw.js` whenever any file it lists changes. Otherwise phones keep the old copy until a later visit.

## Testing a build locally

```
docker build -t gsl-map-test .
docker run -d --name gsl-map-test -p 8088:80 gsl-map-test
```
Then open `http://localhost:8088/makola-campus-map.html`.

## Layout

The Makola map uses the same page width and map size as the other campus maps: the shared 900 px column and a
square map (the plan is cropped to a square around the campus). Clicking a pin (or Clinic / Washrooms) opens a
pop-up card right beside the pin, inside the part of the map that is on screen; the page never scrolls for it.
Phones keep the bottom sheet instead. Directions appear below the map, and that area is
hidden while nothing is in it. The assistant floats: while open it replaces the directions card, and as a small
bar it sits to the right of it. The control row (Clinic, Washrooms, Ask) sticks under the header on tablet and
desktop. A route is framed inside the visible part of the map, scrolling the page and zooming out a little on
short windows if needed.

There is no reset button. Closing the route card, a place card or the Clinic/Washrooms sheet returns to the
whole campus, as does a double-click on the map. Zoom stays between 0.7x and 2.6x, and the view can't be
panned off campus: at least 60% of the campus outline stays in view (or, zoomed in, at least 60% of the view
is campus).

## Caching

`sw.js` fetches Makola's page and assets from the network first and uses a versioned
Makola snapshot when the network is unavailable. Other campuses require a connection.

## Left and right

Positions in the data are given as seen on the map (north is up): "west end (left on the map)". Which side
something is on as you walk in has not been checked on site.

## Browser tests

```
cd tests
npm ci
npx playwright install chromium
npm test               # starts a local server unless BASE points to a running site
node routeshots.mjs after  # Services Block -> Main Washroom and Main Entrance -> Clinic at 390 and 1280 px
npm run screens -- after   # 390 and 1280 px screenshots (chat, route card, Washrooms sheet, view after closing a card) into tests/output/
node audit.mjs         # every start x every destination: totals, building crossings, sample steps
```
The standalone screenshot and audit commands use a separately running site on port 8088 by default.

## Not done yet

- Smart matching (embeddings): not built yet.
- Voice has been tested with simulated speech only; it still needs trying on real Android and iPhone handsets.
- The route network and door choices need a walk on site; no door is tagged staff-only yet.
- Step-free access is unknown (null) for the East Wing Washroom door, the library's plaza entrance and the Finance wing door. Step-free directions to those say so.
- Opening times (`hours: null`) and contact details are not in the data. There is no emergency number on the map; the school asked for it to be left out.
