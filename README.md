# Ghana School of Law — Campus Maps

Interactive maps of the five Ghana School of Law campuses. A student opens the
site, picks their campus, and finds the lecture hall, library, canteen or exam
venue without having to ask anyone.

Static HTML, CSS and JavaScript. The site runs without a build step or an
application backend. It ships its routing libraries in `assets/vendor/`.

## Project documentation

- [Project brief](docs/project-brief.md)
- [Software requirements specification](docs/software-requirements-specification.md)
- [Campus chatbot implementation guide](docs/chatbot-implementation.md)

## Status

The site includes all five campus maps. See the release checks and field
verification notes below before deploying.

| Campus | Location | Classes | Map style | Building artwork |
|---|---|---|---|---|
| Makola | Accra | Pre-Bar, Part II, Post Call | traced footprints | — (uses room lists) |
| KNUST | Kumasi | Pre-Bar, Part II | precinct | 3 of 3 drawn |
| GIMPA | Accra | Pre-Bar, Part II | precinct | 0 of 7 drawn |
| UPSA | Accra | Part II | precinct | none planned |
| ACCE | Accra | Pre-Bar | precinct | none planned |

See [Known gaps](#known-gaps) for what the missing artwork means in practice.

## Requirements

### Browser

The site targets browsers from 2022 onward:

| Browser | Minimum |
|---|---|
| Chrome / Edge | 88 |
| Firefox | 89 |
| Safari (macOS / iOS) | 15.4 |

That floor is set by the CSS the layout depends on — `aspect-ratio`,
`:focus-visible`, `inset`, `clamp()`, custom properties and grid. Below it the
pages still render, but panels and cards will be mis-sized.

**JavaScript must be enabled.** Pins, the search dropdown and the details cards
are all built at runtime from the campus data file; with scripting off a map
page shows its plan image and nothing else.

Three features are progressive enhancements and degrade quietly where they are
missing, so they do not raise the floor:

- `text-wrap: balance` on headings and pin labels (Chrome 114, Firefox 121,
  Safari 17.5) — lines simply break less evenly without it.
- `backdrop-filter` on the sticky header — the header already carries a 90%
  opaque background underneath.
- `IntersectionObserver`, used to stop animations off screen. Guarded with a
  feature check; without it the pointers keep looping.

### Hosting

The public site runs on a static file host. Publish the root HTML pages,
`assets/`, `sw.js` and `manifest.webmanifest`. The Docker image includes
the nginx configuration and public assets.

The map pages also open directly from disk over `file://`. Serve the site
over HTTP or HTTPS to use the bundled voice.

### Development

Editing the site requires a text editor. Browser tests use Node.js and the
Playwright version pinned in `tests/package-lock.json`.

```sh
cd tests
npm ci
npx playwright install chromium
npm test
```

The suite starts a local static server. Set `BASE` to the URL of a running
container or staging site to test the deployed configuration. Use HTTPS or
loopback so the offline tests can register the service worker.

### Campus voice

Ask and spoken directions share the bundled Eleanor voice from KittenTTS 2
Pico, with UK English pronunciation. Voice files load on first use and add
about 9 MB to that visit. The map works while they load. Playback runs in the
browser with WebAssembly and Web Audio. Makola can play the voice offline after
its first successful use when the device retains the cache. Microphone input
still uses the browser's speech recognition service.

Publish `assets/voice/` with the map's other assets on GitHub Pages. See the
[voice component notices](assets/voice/pico-v1/NOTICES.md) for licences and
pinned sources.

### Docker

Build and run the static site with Docker:

```sh
docker build -t gsl-campus-map .
docker run --rm -p 8080:80 gsl-campus-map
```

Open `http://localhost:8080/` in a browser. Stop the container with Ctrl+C.

### OVHcloud VPS

The production Compose setup runs the site behind Caddy, which serves the
configured domain over HTTPS. On the VPS:

1. Point the Cloudflare `A` record for `maps.gslaw.edu.gh` to the VPS's public
   IPv4 address. Set the record to **DNS only** until HTTPS works.
2. Open inbound TCP ports 80 and 443 in the VPS and OVHcloud firewalls. Install
   Docker Engine and the Compose plugin.
3. Clone this repository. `compose.yaml` serves `maps.gslaw.edu.gh` by default;
   to use another hostname, copy `.env.example` to `.env` and change
   `SITE_DOMAIN`.
4. From the repository directory, run `docker compose up -d --build`.
5. Visit `https://maps.gslaw.edu.gh/` and check `docker compose logs proxy` if
   HTTPS is not ready yet. Caddy obtains and renews the certificate.
6. Once HTTPS works directly, enable Cloudflare's proxy for the DNS record and
   use Cloudflare SSL/TLS mode **Full (strict)**.

To deploy later changes, pull the updated branch and rerun
`docker compose up -d --build`.

Before releasing, run the browser suite against the Docker image and verify the
five campus links, HTTPS and a fresh Makola offline visit on staging. Bump the
cache version in `sw.js` whenever a precached file changes. The site no longer
submits unanswered searches or Ask messages. Optional speech features use browser
services. Review access and retention for any historical search log before
reading or exporting it.

## Pages

```
index.html                  landing page — hero, and the link into the directory
campuses.html               the campus directory, built from assets/data/campuses.js
makola-campus-map.html      Makola campus, Accra
gimpa-campus-map.html       GIMPA campus, Accra
knust-campus-map.html       KNUST campus, Kumasi
upsa-campus-map.html        UPSA campus, Accra
acce-campus-map.html        ACCE campus, Accra
```

`index.html` is static markup. `campuses.html` is where a campus without a map
is handled: an entry whose `href` is `null` is listed in the upcoming panel
rather than linked, so it never renders as a dead link.

## Project layout

```
assets/
  css/
    base.css                design tokens, reset, page shell   (every page)
    home.css                the landing page                   (index only)
    campuses.css            the campus directory               (campuses only)
    map.css                 the shared map shell               (all 5 map pages)
    map-makola.css          traced footprints, service layers  (Makola only)
    map-precinct.css        halos, landmark labels             (all but Makola)
    directions.css          the flowing dashed route and the directions card  (all 5 map pages)
    chat.css                the Ask button and the assistant panel           (all 5 map pages)
  js/
    core/                   shared by every page that needs it
      icons.js              inline SVG icon set
      map-core.js           behaviour shared by all map pages
      geo.js                plan pixels to metres, from the campus's plan scale
      offline.js            registers sw.js (Makola)
    features/               the parts a map page switches on
      search.js             finds places, rooms, class venues and services
      route.js              walking directions and the dashed route line
      chat.js               the assistant; builds its own Ask button and panel
      voice.js              shared voice playback and browser speech input
    pages/                  one controller per kind of page
      home.js               pauses the hero animation off screen
      campus-list.js        builds the campus directory
      makola-map.js         the Makola page
      precinct-map.js       KNUST, GIMPA, UPSA and ACCE (one file, 4 pages)
  data/
    campuses.js             the campus list on campuses.html
    <campus>/places.js      that campus's places, plan size and scale, facilities
    <campus>/routes.js      its walking network (draft; UPSA has none: one building)
    makola/geo.js           Makola's calibrated plan-to-GPS model
  vendor/                   ngraph.graph 20.0.1 and ngraph.path 1.5.0, with upstream license notices
  img/
    makola/ gimpa/ knust/   campus plans and building illustrations
    upsa/ acce/
```

**Content lives in `assets/data/`, behaviour lives in `assets/js/`.** Adding a
building or fixing a room name means editing one data file and nothing else.

## Architecture

### The two kinds of map

| | Makola | Every other campus |
|---|---|---|
| Buildings marked by | traced polygon footprints | a soft halo under the pointer |
| Coordinates | pixels in the plan's own space | percentages of the plan image |
| Dropdown | searches buildings **and** rooms | lists venues |
| Extras | clinic and washroom overlay layers | class times, photo, GPS link |
| Directions | dashed route from `makola/routes.js` | dashed route from `<campus>/routes.js`; UPSA in words |
| Assistant | yes | yes, about that campus's own places and facilities |

GIMPA, KNUST, UPSA and ACCE are the same page driven by different data, so they
share `precinct-map.js` and `map-precinct.css`. Makola is different enough to
warrant its own controller, but still uses the shared shell. Directions,
search and the assistant (`features/`) are shared by both: they read only
`GSL.campus`, so a campus gets them by having the data.

The assistant suggests and talks about only what the campus's data has:
`services` (washrooms, clinic), `groups.food` (places to eat), `notices`
(campus-wide facts such as GIMPA's washrooms) and the places themselves. A
campus can set its examples and buttons in `assistant` (Makola does); otherwise
they come from its places. Where a facility isn't in the data the assistant
says so and never guesses.

### Chatbot workflow

The **Ask** assistant uses question patterns and the selected campus's data to
help visitors find places. A follow-up such as “Take me there” can use the last
place discussed.

```mermaid
flowchart TD
    A["Visitor opens a campus map and selects Ask"] --> B["Types, speaks, or selects a suggested question"]
    B --> C["Assistant identifies the request"]
    C --> D["Looks up the place in the campus data or uses the last place discussed"]
    D --> E{"Did the assistant find a match?"}
    E -->|No| F["Ask which place, offer suggestions, or explain what information is unavailable"]
    E -->|Yes| G{"What did the visitor ask for?"}
    G -->|Location| H["Give location details and offer Show on map"]
    G -->|Directions or distance| I["Send the destination and starting point to the route calculator"]
    I -->|Mapped route found| J["Draw the route and show walking steps, distance, and estimated time"]
    I -->|Campus uses written directions| K["Give the recorded floor and corridor directions"]
    I -->|Route unavailable| L["Explain why the route is unavailable"]
```

### The `GSL` global

One global, `window.GSL`, is the whole public surface:

| Key | Set by | Holds |
|---|---|---|
| `GSL.icons` | `icons.js` | the inline SVG icon set |
| `GSL.campuses` | `data/campuses.js` | the campus list, for the directory |
| `GSL.campus` | the one loaded `data/<campus>/places.js` (+ `routes.js`) | that page's places, plan, facilities and network |
| `GSL.map` | `core/map-core.js` | the shared map helpers |
| `GSL.geo` | `data/makola/geo.js` or `core/geo.js` | plan pixels to latitude and longitude, for distances |
| `GSL.search`, `GSL.route`, `GSL.chat`, `GSL.voice` | `features/` | search, directions, the assistant, voice |
| `GSL.app` | the page controller | the page's router, finder and assistant (used by the tests) |

`GSL.map` exposes `esc`, `pinHtml`, `createDropdown`, `createLabelsToggle`,
`placeCard`, `replayEntrance`, `pauseWhenOffscreen`, `delegatePlaceEvents` and
the `SHEET_BREAKPOINT` constant.

### Stylesheet order

Order matters — each page loads them most-general first:

```
base.css  →  map.css  →  map-makola.css | map-precinct.css
base.css  →  home.css
base.css  →  campuses.css
```

The variant stylesheet overrides a small number of shared values (panel width,
chip width, card padding, close button). Keep it that way: put anything used by
more than one map page in `map.css`.

## Conventions

- **No build step.** Map pages use deferred classic scripts. The bundled voice
  loads a separate module worker on demand when served over HTTP or HTTPS.
- **Page scripts.** Use the existing `var` and IIFE conventions for classic
  scripts. The bundled voice worker uses JavaScript modules.
- **One global, `window.GSL`.** Each file adds to it; no other globals are
  created.
- **Every data file sets `GSL.campus`**, so a page loads exactly one of them and
  the controller does not need to know which campus it is on.
- **Values interpolated into HTML go through `GSL.map.esc()`.**
- **Motion respects `prefers-reduced-motion`.** Every stylesheet that animates
  carries a reduce block; keep new animation inside that pattern.

## Adding a campus

1. Drop the plan into `assets/img/<campus>/`.
2. Copy `assets/data/gimpa/places.js` to `assets/data/<campus>/places.js` and
   replace the name, the plan size and the places. `x` and `y` are percentages
   of the plan image; `r` sizes the halo. Set `plan.metresPerPixel` (measure a
   known length on the plan, or compare GPS readings far apart) and list any
   places to eat in `groups.food`.
3. For directions, trace the roads and walkways in `assets/data/<campus>/routes.js`
   (copy `gimpa/routes.js`: coordinates are plan pixels, one door per place,
   `status: 'draft'` until walked). Leave the file out for words-only directions.
4. Copy `gimpa-campus-map.html`, change the title, the `<img class="plan">`
   source, the landmark `viewBox` and the data files it loads.
5. Add the campus to `assets/data/campuses.js` so it appears in the directory.
   Leave `href` and `thumb` as `null` until the map is ready and the card
   renders as a "coming soon" placeholder instead of a dead link.

## Known gaps

- Makola's network is marked draft. Walk the routes flagged for a site check
  and verify the entrance and stair information before marking them checked.
- The walking networks for KNUST, GIMPA and ACCE are drafts traced along the
  roads on the illustrated plans. They end at the place pins and have not been
  walked; the directions card says so. Whether entrances have stairs is not
  recorded there, so **No stairs** says it can't confirm a route.
- Distances there come from a scale per plan: KNUST 0.8 m per pixel (the plan
  lines up with OpenStreetMap, anchored on the Ayeduase Gate), ACCE about
  0.27 m per pixel (from GPS readings far apart), GIMPA about 0.21 m per pixel
  (from parked cars; its GPS readings are too close together to give a scale).
- KNUST's venue pins sit on the buildings their GPS readings point to, and its
  landmark labels are only names confirmed in OpenStreetMap and KNUST's own road
  list. The Ayeduase Gate, the KNUST Library Mall and the Engineering Gate are
  pins too (no classes), so routes can start and end at them; other landmarks
  are text labels, kept few so the map stays readable. The ICIL to New Agric
  route goes round by the west road because no shorter walkway through the
  woods is mapped; check on site.
- On ACCE, some pins sit away from the building their description names (the
  Library pin is in the trees north of the cross-shaped green-roofed building;
  the Car Park pin is west of the visible car park). Routes end at the pins, so
  check the pins on site.

- GIMPA venue cards use text until building illustrations are available. Add a
  venue's `shot` only after its image exists.
- UPSA is one building, not a spread of them, so four of its five venues share
  the building's own `gps`. A coordinate cannot separate two floors; the floor
  and the side of the corridor live in `sub` and `where` instead. Pin positions
  are spread across the roof only to keep them legible.
- Neither UPSA nor ACCE has building illustrations, so no venue there carries a
  `shot`; the card renders without an image until the artwork arrives.
