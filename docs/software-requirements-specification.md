# Software Requirements Specification: Ghana School of Law Campus Maps

| | |
|---|---|
| Document | GSL Campus Maps, Software Requirements Specification |
| Version | 1.4 (draft for review) |
| Date | 30 November 2026 |
| Prepared by | Bismark Mensah Fynn, Infrastructure Architect / Campus IT Support, Digital Transformation and Innovation (DTI) |
| Product | GSL Campus Maps, live at https://maps.gslaw.edu.gh/ |
| Basis | The repository working tree on 30 November 2026 (53 commits, latest commit 29 November 2026) and its documentation |

## Revision history

| Version | Date | Description |
|---|---|---|
| 1.0 | 30 November 2026 | First specification, written from the delivered product and its project documentation |
| 1.1 | 30 November 2026 | "No stairs" replaces "Step-free" in the interface; Whole map button restored; spoken answers limited to the route summary; library entrances (IT Office door, Disability Access Path used only for routes with no stairs); assistant docking at 1180 px removed |
| 1.2 | 8 December 2026 | Administrator portal, published events and location updates removed |
| 1.3 | 8 December 2026 | GPS live location removed: routes start from the building picked in **From** or named to the assistant; no wording suggests the map knows where the visitor is. Stores and Procurement Units reached by the stairs off the path beside the Canteen |
| 1.4 | 8 December 2026 | The assistant, search, directions with the flowing dashed route, and voice on every campus map. Draft walking networks for KNUST, GIMPA and ACCE; UPSA directions in words. Assistant answers only from each campus's own data. Assets reorganised into `js/core`, `js/features`, `js/pages` and `data/<campus>/` |

---

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements of GSL Campus Maps, the wayfinding platform for the five Ghana School of Law (GSL) campuses. It is written for the DTI team that maintains the platform, for GSL management who approve changes to it, and for anyone who tests or extends it. It describes what the product does and the constraints it works under. Design detail that is already documented elsewhere is referenced rather than repeated.

### 1.2 Scope

GSL Campus Maps lets students, staff and visitors find lecture venues, offices and essential services on any GSL campus before or during a visit. The product has three parts:

1. **The public maps.** A landing page, a campus directory and five interactive campus maps.
2. **The campus assistant and directions.** Walking directions with a flowing dashed route, search, a rule-based chat assistant ("Ask") and voice, on every campus map. Offline use is on the Makola map only.
3. **The deployment.** A container setup that serves the site over HTTPS on the school's domain.

Out of scope: a native Android or iOS app, live room availability or occupancy, GPS or indoor positioning, and any generative AI service. The Makola campus is too small for phone GPS to tell one building from the next, so the map does not use the device's location.

### 1.3 Definitions

| Term | Meaning |
|---|---|
| Campus | One of Makola, KNUST, GIMPA, UPSA and ACCE |
| Place | A mapped destination: a building, venue, open area or service point |
| Precinct map | The map style used by KNUST, GIMPA, UPSA and ACCE: pins on a plan image, positions as percentages |
| Traced map | The map style used by Makola: polygon footprints in the plan's own pixel space |
| Service layer | A set of points of one kind on the Makola map (Clinic, Washrooms) |
| No stairs | The route option (called "Step-free" in earlier versions and in the code, `stepFree`) that uses only doors and links confirmed as free of stairs and steps |
| From | The starting place of a route: a building picked in the directions card or named to the assistant. Each campus sets its default (`routes.start`); on Makola, the Main Entrance |
| Assistant | The Ask panel on every campus map; replies are fixed sentences filled from that campus's data |
| Walking network | A campus's points, links and doors (`data/<campus>/routes.js`) that routes follow |

### 1.4 References

| Document | Location |
|---|---|
| Project brief | `docs/project-brief.md` |
| Campus chatbot implementation guide | `docs/chatbot-implementation.md` |
| Directions and the campus assistant | `docs/live-location.md` |
| Repository README (requirements, deployment, layout) | `README.md` |

### 1.5 Relationship to the project brief

The project brief lists turn-by-turn navigation as out of scope. It now exists in limited form as walking directions on the campus maps. This specification describes the product as delivered, so it supersedes the brief on that point. An administrative content-management system remains out of scope. The brief's goals, users and success criteria still apply.

### 1.6 Document conventions

Requirements are numbered and use "shall" for mandatory behaviour. Each carries a priority: **M** (must), **S** (should) or **P** (proposed, not yet agreed or built). Section 5 lists open items and known limitations.

---

## 2. Overall description

### 2.1 Product perspective

The public maps are a static website: HTML, CSS and plain JavaScript, with no build step and no database. A web server sits in front of it.

```
   Browser (phone or desktop)
              |
              | HTTPS
              v
   proxy (Caddy: certificate)
              |
              v
   site (nginx)
   static files
```

| Component | Technology | Role |
|---|---|---|
| Public site | Static HTML, CSS, ES5 JavaScript | All campus maps, search, directions, assistant, offline cache |
| `site` container | nginx on Alpine | Serves the static files |
| `proxy` container | Caddy 2 | HTTPS certificate; passes every request to `site` |
| Hosting | OVHcloud VPS, Cloudflare DNS | Runs the two containers |

### 2.2 Product functions

1. Show a directory of all five campuses and open any campus map.
2. Show each campus as an interactive map with selectable places and a details card.
3. Find places by name, room, service or everyday wording.
4. Give walking directions across a campus from a starting place the visitor chooses, with a **No stairs** option: a dashed route on Makola, KNUST, GIMPA and ACCE, and words on UPSA (one building).
5. Answer common campus questions in the assistant on every campus map, by typing or voice.
6. Keep working with no network connection once visited (Makola).
7. Record which questions the map could not answer, without identifying the asker.

### 2.3 User classes

| User | Needs | Technical skill |
|---|---|---|
| Student | Find the lecture venue, library, canteen, exam venue; do it on a phone, often with weak signal | Low to medium |
| Staff | Find offices and services; direct visitors | Low to medium |
| Visitor or service provider | Reach a named office or the clinic | Low |
| Maintainer (DTI) | Edit campus data and walking paths; deploy | High |

### 2.4 Operating environment

| Item | Requirement |
|---|---|
| Browsers | Chrome and Edge 88, Firefox 89, Safari (macOS and iOS) 15.4, or newer |
| JavaScript | Must be enabled |
| Devices | Phones, tablets and desktops |
| Server | A Linux host with Docker Engine and the Compose plugin; inbound TCP 80 and 443 |
| DNS | An `A` record for `maps.gslaw.edu.gh` (or the configured `SITE_DOMAIN`) |

### 2.5 Design and implementation constraints

- **No build step.** The map uses deferred classic scripts and can open from disk over `file://`. The separately loaded speech worker requires the site to be served over HTTP or HTTPS.
- **Page scripts.** Classic scripts follow the existing `var` and IIFE conventions. Bundled speech runs in a JavaScript module worker.
- **One global.** All public behaviour hangs off `window.GSL`; no other globals.
- **Content in data files, behaviour in scripts.** Adding a building or correcting a room name edits one file in `assets/data/`.
- **Escaping.** Values placed into HTML go through `GSL.map.esc()`.
- **No paid or generative AI.** The assistant uses JavaScript rules and local data. It needs no API key, subscription or per-message fee.
- **Self-hosted libraries.** Routing uses `ngraph.graph` and `ngraph.path`, bundled in `assets/vendor/`.
- **No database.** All campus content lives in the data files in `assets/data/`.
- **Motion.** Every stylesheet that animates includes a `prefers-reduced-motion` block.

### 2.6 Assumptions and dependencies

- Campus names, class venues and coordinates come from the school's verified class-venue list. The map is only as accurate as that list.
- The Makola plan was calibrated to latitude and longitude so that route distances are real metres.
- The Makola walking network is a draft drawn from the plan and still needs to be walked on site. The KNUST, GIMPA and ACCE networks are drafts traced along the roads on the illustrated plans, ending at the place pins.
- Distances on KNUST, GIMPA and ACCE come from a scale per plan (`plan.metresPerPixel`): KNUST 0.5 and ACCE 0.27 from GPS readings far apart, GIMPA 0.21 from parked cars on the plan.
- Links to external locations use Google Maps.
- Voice input uses the browser's speech recognition, which in Chrome sends audio to the browser maker's service.
- HTTPS certificates are obtained and renewed by Caddy. Cloudflare must be in DNS-only mode until the first certificate is issued, then may proxy with SSL mode Full (strict).

---

## 3. Specific requirements

### 3.1 External interface requirements

#### 3.1.1 User interface

| ID | Requirement | Pri |
|---|---|---|
| UI-1 | The site shall have a landing page (`index.html`), a campus directory (`campuses.html`) and one map page per campus (`makola`, `gimpa`, `knust`, `upsa`, `acce` + `-campus-map.html`). | M |
| UI-2 | Every page shall be usable on a phone-width screen and a desktop screen. On narrow screens, place details shall appear as a bottom sheet; on larger screens as a pop-up beside the pin. | M |
| UI-3 | The assistant shall open as a floating panel and shrink to a one-line bar when it draws a route on a narrow screen. It shall not cover the place pop-up. | S |
| UI-6 | The Makola map shall be the same size and shape (square, in the shared 900 px column) as the other campus maps. Directions shall sit below the map, and that area shall be hidden while it is empty. | S |
| UI-4 | Animations shall stop when off screen and shall respect the visitor's reduced-motion setting. | M |

#### 3.1.2 Hardware interfaces

| ID | Requirement | Pri |
|---|---|---|
| HW-1 | The product shall not use the device's location service and shall never ask for location permission. | M |
| HW-2 | Voice features shall use the device's microphone and speaker only through the browser's built-in speech interfaces. | M |

#### 3.1.3 Software interfaces

| Interface | Use |
|---|---|
| Service Worker and Cache APIs | Offline operation (`sw.js`) |
| Web Speech API (recognition and synthesis) | Voice input and spoken answers |
| Google Maps (link only) | "Open in Google Maps" for places with coordinates, and for visitors off campus |

#### 3.1.4 Communications interfaces

| Endpoint | Served by | Purpose |
|---|---|---|
| `GET /sw.js` | site | Always revalidated |

All traffic shall use HTTPS in production.

### 3.2 Functional requirements

#### 3.2.1 Campus directory (DIR)

| ID | Requirement | Pri |
|---|---|---|
| DIR-1 | The directory shall list the five campuses with name, town, a one-line note, the kinds of class held (Pre-Bar, Part II, Post Call) and a plan thumbnail. | M |
| DIR-2 | A campus entry with no map yet (`href` is null) shall be listed as upcoming and shall not be rendered as a link. | M |
| DIR-3 | The directory shall be built from one data file, `assets/data/campuses.js`. | M |

#### 3.2.2 Interactive maps (MAP)

| ID | Requirement | Pri |
|---|---|---|
| MAP-1 | Each campus map shall show its plan and a pin for every place in that campus's data file. | M |
| MAP-2 | Selecting a pin shall open a details card showing the place name and, where the data has them: description, rooms or classes with times, directions in words, a photo, opening hours, contact details, and a Google Maps link from the place's coordinates. | M |
| MAP-3 | If a place's photo file is missing, the card shall hide the image and remain correct. | M |
| MAP-4 | Precinct maps shall mark a selected place with a halo and offer a dropdown listing the venues. | M |
| MAP-5 | The Makola map shall highlight a selected place by its traced footprint and shall offer service layers for the Clinic and Washrooms, each with its own colour and a pointer on every place that provides the service. | M |
| MAP-6 | A pin labels toggle shall let the visitor show or hide pin labels. | S |
| MAP-7 | The Makola map shall limit zoom to between 0.7x and 2.6x and shall not allow panning off campus: at least 60% of the campus outline stays in view, or, when zoomed in, at least 60% of the view is campus. | M |
| MAP-8 | A **Whole map** button, first in the row of map controls and at least 44 x 44 px, shall return the Makola map to the whole campus after zooming or panning. Closing a card, route card or service sheet, or double-clicking the map, shall do the same. | S |
| MAP-9 | Places marked `restricted` or `hazard` shall be shown as warnings with no directions. Staff-only places shall be left out of student search and chat results. | M |
| MAP-10 | A page shall load exactly one campus data file; the controller shall not need to know which campus it is on. | M |

#### 3.2.3 Search (SRCH)

| ID | Requirement | Pri |
|---|---|---|
| SRCH-1 | The Locations box shall find buildings, offices, rooms and services by name. | M |
| SRCH-2 | It shall also match the visitor's own wording (for example "pay fees", "toilet", "wifi") through the campus `ask` table and `also` aliases. | M |
| SRCH-3 | Ranking shall be: a student phrase, then a name or listing, then an everyday-name alias. | M |
| SRCH-4 | It shall tolerate typos (one slip in a 4 to 6 letter word, two in a longer word), ignore filler words and accept a half-typed last word. | M |
| SRCH-5 | Every result shall come from campus data. Search shall never return free text or a place that does not exist. | M |
| SRCH-6 | With an empty box the dropdown shall list every building. | S |
| SRCH-7 | A query with no match shall show suggestions in the browser (see FB-1). | M |

#### 3.2.4 Directions (RT)

| ID | Requirement | Pri |
|---|---|---|
| RT-1 | Every details card and the assistant shall offer **Directions**. | M |
| RT-2 | A route shall show a line on the map, the total distance, the walking time and plain-language steps. The walking time assumes 78 m per minute. | M |
| RT-3 | Each step shall be rounded to 5 m and the total shall equal the sum of the steps. | M |
| RT-4 | A route shall start at the building chosen in **From**, defaulting to the Main Entrance, or at the place the visitor names to the assistant ("I'm at the Canteen", "from the Dome to the library"). **From** shall always be shown and shall return to the Main Entrance when the route is closed. | M |
| RT-5 | No wording shall suggest that the map knows where the visitor is: no "nearest to you", "you are here" or "you have arrived". Distances shall be given from the **From** place, which shall be named. When the destination is the **From** building, the card shall say "Your route starts at X". | M |
| RT-6 | A route line shall never cross a building. A route that starts at a building shall leave through whichever of that building's own entrances gives the shortest walk. | M |
| RT-7 | Step wording shall name only buildings and places from campus data, never working door or path labels. The first step shall give a frame of reference (for example, a landmark on the left). | M |
| RT-8 | **No stairs** requires a confirmed stair-free exit at the chosen start, a confirmed stair-free entrance at the destination and walking links marked step-free. If either end or the path cannot be confirmed, the map shall explain why and offer the regular route as an explicit choice. The assistant shall understand "step free", "stair free", "stress free", "no stairs", "wheelchair" and "ramp". | M |
| RT-9 | A washroom request shall compare every washroom from the **From** place and draw the shortest walk, counting the upstairs West Wing Washroom as 40 m further and the ground-floor East Wing Washroom as 25 m further unless the route starts in that building. No stairs shall leave out upstairs points. Lists shall label the choice **Shortest walk**, **Shortest walk with no stairs** or **Suggested**. | S |
| RT-10 | Links tagged `avoid` shall never be used. Links tagged `needsSiteCheck` (drawn where the plan is too tight to be sure where people walk) shall be used in all routes, including No stairs routes because all outdoor paving is level, and shall be listed for checking on site. | M |
| RT-14 | A door marked `accessOnly` (the Disability Access Path into the Library & Academic Block) shall be used only for No stairs routes and for the places it serves (the West Wing Washroom and the path itself). Ordinary routes to the rest of the building shall use its other entrances. | M |
| RT-15 | A room with a door of its own (`rooms` on the door) shall be reached only through that door. The IT Office (DTI), on the first floor of the third hexagonal section of the Library & Academic Block, shall be reached by its one door on the walkway between the second and third sections, from the plaza, the rear path or the fountain side, whichever is shorter. | M |
| RT-16 | The Stores Unit and the Procurement Unit, on the upper floor at the back of the Main Washroom & Stores Block, facing each other, shall be reached along the small path between the Canteen and the block, ending at the foot of the stairs there. The last step shall say to climb the stairs, and the card shall say the units are upstairs. **No stairs** shall say there is no route without stairs. The Main Washroom shall keep its own door. | M |
| RT-11 | While the network is marked `status: 'draft'`, the route card shall say that paths are still being checked. | M |
| RT-12 | A **Speak directions** option shall read the route summary and its first step when the route is drawn, using the device's own voice. There shall be no turn-by-turn speech as the visitor walks. While it is on, the assistant shall not also read the route. | S |
| RT-13 | Medical emergency messages shall advise getting immediate help and show the mapped Clinic route for people who can safely walk. Fire messages shall advise contacting emergency services and clear the current route. | M |

#### 3.2.5 Campus assistant (CHAT)

| ID | Requirement | Pri |
|---|---|---|
| CHAT-1 | The **Ask** panel shall answer: where is X; directions between two places ("from the Dome to the canteen"); how far; where the washrooms are; where to eat; requests for a route with no stairs; emergencies; opening hours and contacts; where am I (the map does not use the phone's location, so it asks which building the visitor is at); greetings, thanks and help. Suggested buttons shall not include "Nearest washroom" or "Where am I?". | M |
| CHAT-2 | Replies shall be fixed sentences filled in from campus data. The assistant shall not use a generative model and shall not invent a place or room. | M |
| CHAT-3 | A destination shall be suggested only after a confident match. For an ambiguous request the assistant shall ask which place is meant. | M |
| CHAT-4 | It shall keep the last matched place for follow-ups such as "take me there". | S |
| CHAT-5 | Off-topic, non-English or garbled questions shall receive "Sorry, I can only help with places on campus". | M |
| CHAT-6 | It shall not route people to hazards or restricted places. For a staff-only place it shall say students do not have access. | M |
| CHAT-7 | When opening hours or contacts are not in the data, it shall say so and point to the Help Desk. | M |
| CHAT-8 | Each answer shall offer **Show on map** or **Directions** where a place is involved. | S |
| CHAT-9 | The text of a route and the line on the map shall come from the same route result. | M |
| CHAT-10 | Typing shall always be available, whether or not voice works. | M |

#### 3.2.6 Voice (VOI)

| ID | Requirement | Pri |
|---|---|---|
| VOI-1 | The assistant shall offer a microphone button for asking by voice, where the browser supports speech recognition. | S |
| VOI-2 | A speaker button shall turn on reading answers aloud; the choice shall be remembered on the device. | S |
| VOI-3 | Where recognition needs a connection (Chrome), the assistant shall say so. | M |
| VOI-4 | Text shall be prepared for speech so that units are spoken in words ("115 metres", "2 minutes", "1.2 kilometres", never "m") and symbols are not read out. | S |
| VOI-5 | For any route, a spoken answer shall read only its one-line summary (for example, "Directions from the Main Entrance to the Cafeteria in the Southern Student Services: 115 metres, about a minute's walk."). The steps shall stay on screen and shall not be read aloud unless Speak directions is on. | M |

#### 3.2.7 Offline operation (OFF)

| ID | Requirement | Pri |
|---|---|---|
| OFF-1 | After one online visit, the Makola page, its data, scripts, styles, plan image and icons shall work with no network, including search and directions. | M |
| OFF-2 | The Makola page and its assets shall use the network first and fall back to a versioned Makola cache. Other campus URLs shall never fall back to Makola. | M |
| OFF-3 | A release that changes any precached file shall change `VERSION` in `sw.js`, which removes the old cache. | M |
| OFF-4 | `sw.js` shall always be revalidated by the server. | M |
| OFF-5 | A web app manifest shall let the Makola map be installed to a phone's home screen in standalone mode. | S |

#### 3.2.8 Unanswered-question feedback (FB)

| ID | Requirement | Pri |
|---|---|---|
| FB-1 | Search and assistant questions shall remain in the browser. Use examples volunteered during user testing to improve aliases. | M |

#### 3.2.9 Maintenance (MNT)

| ID | Requirement | Pri |
|---|---|---|
| MNT-1 | A maintainer shall be able to add or correct a place by editing its campus data file only. | M |
| MNT-2 | A maintainer shall be able to add a campus by adding a plan image, a data file, a page and a directory entry, as set out in the README. | M |
| MNT-3 | `tools/routes-admin.html` shall let a maintainer drag path points, link them, mark links closed or with stairs, mark staff-only doors, set each door's No stairs status (confirmed, stairs, unknown) and export the network. This tool shall not be deployed. | S |
| MNT-4 | The route network shall be checkable for links that cut a building outline. | S |
| MNT-5 | Only confirmed facts shall be entered. Unknown values stay unknown, and the maps say so. | M |

### 3.3 Non-functional requirements

#### 3.3.1 Performance

| ID | Requirement | Pri |
|---|---|---|
| PERF-1 | The public pages shall need no build or server-side rendering. A static host shall be sufficient to serve the maps. | M |
| PERF-2 | Page load, search response and route calculation targets, measured on a mid-range phone on a typical Ghanaian mobile connection, shall be agreed with the tech lead. | P |

#### 3.3.2 Usability and accessibility

| ID | Requirement | Pri |
|---|---|---|
| USE-1 | A visitor shall find a common destination from the directory without outside help (project brief, success criterion). | M |
| USE-2 | All controls shall be reachable by keyboard, show a visible focus indicator and carry accessible names. Map pins and cards shall expose labels to assistive technology. | S |
| USE-3 | Text and controls shall meet a colour-contrast standard agreed with the tech lead; `tests/contrast.mjs` shall be run before release. | S |
| USE-4 | Task-completion rate, completion time and satisfaction targets for usability testing shall be agreed with the tech lead before formal testing. | P |

#### 3.3.3 Compatibility

| ID | Requirement | Pri |
|---|---|---|
| COMP-1 | The site shall work in the browser versions in section 2.4. Below them pages shall still render, though panels may be mis-sized. | M |
| COMP-2 | `text-wrap: balance`, `backdrop-filter` and `IntersectionObserver` shall be progressive enhancements that degrade quietly where missing. | M |
| COMP-3 | The static pages shall open directly from disk over `file://`. | S |

#### 3.3.4 Security and privacy

| ID | Requirement | Pri |
|---|---|---|
| SEC-1 | `.env` shall not be committed. | M |
| SEC-2 | The product shall not read the visitor's position (HW-1). Voice shall not be recorded by the product; where the browser's own service processes speech, the assistant shall say so. | M |
| SEC-3 | The production site shall discard requests from old clients to the retired feedback endpoint without writing them to its access log. Historical logs shall be treated as potentially sensitive. | M |

#### 3.3.5 Reliability and availability

| ID | Requirement | Pri |
|---|---|---|
| REL-1 | Caddy certificate data shall live on a named volume that survives normal updates. | M |
| REL-2 | Containers shall restart automatically unless stopped. | M |
| REL-3 | An availability target for the public maps shall be agreed with the tech lead. | P |

#### 3.3.6 Maintainability and portability

| ID | Requirement | Pri |
|---|---|---|
| MAINT-1 | Content and behaviour shall stay separate (section 2.5). | M |
| MAINT-2 | Shared map behaviour shall live in `map-core.js` and `map.css`; a stylesheet for one variant shall override only a few shared values. | S |
| MAINT-3 | Stylesheets shall load most-general first: `base.css`, then `map.css`, then the Makola or precinct stylesheet. | M |
| MAINT-4 | Deployment shall be repeatable with `docker compose up -d --build`. | M |
| MAINT-5 | Browser tests under `tests/` shall cover the Makola page, routing, voice, layout, removals and the four precinct campuses (section 4). | S |

### 3.4 Data requirements

**Campus data files** (`assets/data/<campus>.js`) each set `GSL.campus`.

| Field | Makola | Precinct campuses |
|---|---|---|
| Position | `pin` and polygon `shape`, in the plan's 1512 x 1036 space | `x`, `y` and halo size `r`, as percentages of the plan |
| Description | `desc`, `rooms`, `also` (extra search terms) | `sub`, `where`, `classes` (what and room), `gps` ("lat,lon"), `shot` (photo) |
| Flags | `open` (walkable open ground), `structure`, `restricted`, `hazard`, `audience` (public, student, staff), `hours` (null when unknown) | none beyond display fields |
| Extras | `services` (clinic, washroom), `groups` (for example food), `ask` (student phrase to place table), `assistant` (its example places and buttons) | `landmarks` (roads that orient the visitor, no card), `groups.food`, `notices` (campus-wide facts) |
| Campus | `name`, `plan` (width and height) | `name`, `plan` (width, height and `metresPerPixel`) |

**Walking network** (`assets/data/<campus>/routes.js`; none for UPSA), with `start` (the default From door) and `askAt` (where to send someone the map can't help): points, links and doors, with per-link and per-door stairs values (`stepFree`: true, false or unknown), `avoid`, `needsSiteCheck`, `passage`, `along`, `rooms`, `floor`, `accessOnly`, `noStairsFree`, `endAt`, `arrive` and `access` tags, and a `status` of `draft` or `checked`.

### 3.5 Current content

| Campus | Style | Places | Notes |
|---|---|---|---|
| Makola | Traced | 16 | Two service layers (Clinic, Washrooms), 30 student phrases in `ask`, 2 restricted or hazard places, directions, assistant, offline |
| GIMPA | Precinct | 8 | Draft walking network, two places to eat, washroom notice, directions, assistant. Building illustrations not yet drawn |
| KNUST | Precinct | 3 | Draft walking network, directions, assistant. Three building illustrations drawn |
| UPSA | Precinct | 5 | One building; four venues share its coordinate. Directions in words, assistant |
| ACCE | Precinct | 6 | Draft walking network, directions, assistant. No building illustrations planned |

---

## 4. Verification

| Area | How it is checked |
|---|---|
| Makola page, search, cards, chat | `tests/makola.e2e.mjs`, `tests/round2.e2e.mjs`, `tests/nobanner.e2e.mjs` (Playwright, site on port 8088) |
| KNUST, GIMPA, UPSA, ACCE: assistant wording, facilities, networks, dashed route, words-only UPSA | `tests/campuses.e2e.mjs` |
| Routing, No stairs, library entrances, building crossings | `tests/routing.e2e.mjs`; `tests/audit.mjs` (every start against every destination: totals, crossings, sample steps) |
| Voice | `tests/voice.e2e.mjs` (simulated speech only: summary-only replies, metres spoken in words) |
| Whole map, view limits, hint lines removed | `tests/removals.e2e.mjs` |
| Layout at phone and desktop widths | `tests/layout.e2e.mjs`, `tests/screenshots.mjs`, `tests/routeshots.mjs`, `tests/popshots.mjs` |
| Colour contrast | `tests/contrast.mjs` |
| Real-device checks | On site: entrances, doors without stairs, voice on real handsets, still to do (section 5) |

Run the tests from `tests/` after `npm install`, with the site served locally (for example `docker run -p 8088:80 gsl-map-test`). `tests/` is not copied into the Docker image.

**Acceptance criteria** follow the project brief: users reach all five maps from one directory; they find common destinations and read the details unaided; map controls behave consistently on the supported browsers and screens; campus information can be updated without redesigning the platform; usability testing shows common tasks are completed accurately and efficiently.

---

## 5. Open items and known limitations

| # | Item | Effect |
|---|---|---|
| 1 | Walking network is a draft and has not been walked on site | Route card says paths are still being checked |
| 2 | Whether there are stairs is unknown for the East Wing Washroom door, the library plaza entrance and the Finance wing door | No stairs directions to those places say so |
| 2a | The rear path between the top of the Disability Access Path and the Canteen corner is narrow on the plan and has not been walked | No stairs routes to the Canteen and Clinic depend on it; confirm a wheelchair can pass |
| 2b | The exact position of the IT Office (DTI) door along the walkway between the second and third library sections is not surveyed | Drawn half-way along; distances may differ by a few metres |
| 3 | Opening hours and contact details are not yet in the data; no emergency number is shown, at the school's request | Assistant points to the Help Desk |
| 4 | Where along the path beside the Canteen the stairs to the Stores and Procurement Units start has not been surveyed | The route ends at a drawn point; distances may differ by a few metres |
| 5 | Voice has been tested with simulated speech only | Needs trying on real Android and iPhone handsets |
| 6 | No door is tagged staff-only yet | |
| 7 | Left and right in descriptions are given as seen on the map, not checked on site | |
| 8 | GIMPA illustrations are missing; UPSA and ACCE have none | Cards show without an image |
| 9 | UPSA is one building, so a coordinate cannot separate its floors | Floor and side are given in text |
| 10 | Offline use runs on the Makola page only | The other four campuses need a connection |
| 10a | The KNUST, GIMPA and ACCE walking networks are traced from illustrated plans, not walked, and stairs at their entrances are not recorded | Route cards say so; No stairs says it can't confirm a route |
| 10b | Some ACCE pins sit away from the building their description names (Library, Car Park) | Routes end at the pins; check the pins on site |
| 11 | Smart matching (embeddings) for search is not built | Matching is rule-based |
| 12 | Page header padding on the shared shell makes the header sit flush on phones | Inherited, left as is |
| 13 | Performance, accessibility conformance, usability and availability targets are not yet set | Marked **P** in section 3.3 |
| 14 | Safari removes a site's saved files after 7 days without a visit | Offline copy rebuilds on the next online visit |

---

## Appendix A. Deployment summary

1. Point the DNS record for `maps.gslaw.edu.gh` at the VPS (DNS only until HTTPS works).
2. Open TCP 80 and 443 in the VPS and provider firewalls; install Docker Engine and Compose.
3. Clone the repository; copy `.env.example` to `.env` to change `SITE_DOMAIN`.
4. Run `docker compose up -d --build`; check `docker compose logs proxy` if HTTPS is not ready.
5. Once HTTPS works, enable the Cloudflare proxy and set SSL mode to Full (strict).
6. To release changes: bump `VERSION` in `sw.js` if any precached file changed, pull, and rerun `docker compose up -d --build`.

## Appendix B. Document maintenance

Update this specification when a requirement is added, changed or dropped, or when an open item in section 5 is closed. Record the change in the revision history and keep the project brief's scope statement consistent with section 1.5.
