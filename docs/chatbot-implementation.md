# Campus chatbot implementation guide

The Ghana School of Law campus chatbot is the **Ask** panel on every campus map (Makola, KNUST, GIMPA, UPSA and ACCE). On each campus it talks only about that campus's own places and facilities. It answers campus questions using JavaScript rules and a local directory of places, rooms and services. The same campus data powers map search, place details and directions, so the answers can point to real pins and routes.

## What students can ask

| Example | What the chatbot does |
|---|---|
| “Where do I pay fees?” | Finds the Finance Unit, explains where it is and offers **Show on map** or **Directions**. |
| “From the Dome to the canteen” or “How far is it?” | Resolves a start and destination or uses the previous place in the conversation. The route engine supplies the line, steps, distance and walking time. |
| “Washrooms” or “Where can I eat?” | Compares the options by walking distance from where the route starts. Washroom ranking can account for stairs and layout. Where the campus has no washroom points it gives the campus notice (GIMPA) or says they aren't on the map yet. |
| “Wheelchair route to the library” | Uses doors and paths confirmed as step-free. If there is no confirmed route, it says so. |
| “Someone fainted” | Tells the student to get immediate help and contact emergency services for a serious emergency. Shows the Clinic route where available, for people who can safely walk there. |
| “There is a fire” | Tells the student to contact emergency services and alert people nearby and campus staff. Clears the current route. |
| “Where am I?” or “When does the canteen open?” | Says the map doesn’t use the phone’s location and asks which building the student is at. It gives hours or contact details when available for the place, otherwise it points to the Help Desk (Makola) or the campus's `askAt` sentence. |

The assistant handles greetings and basic follow-ups. For an ambiguous question it can ask which place the student means. It turns down off-topic questions and avoids routing people to hazards or restricted places. Students can type, use the microphone on supported browsers, or turn on spoken answers. On phones the chat shrinks when directions appear so the route stays visible.

## How a question becomes an answer

1. [The Makola page](../makola-campus-map.html) loads the map and chat controls. [map setup](../assets/js/pages/makola-map.js) calls `GSL.chat.init()` with the place finder, the router, where to put the Ask button and panel, and a callback that opens a venue on the map.
2. [chat.js](../assets/js/features/chat.js) cleans up the input, recognises the request type and extracts any start and destination. It keeps the last matched place in memory for follow-ups such as “take me there.”
3. [search.js](../assets/js/features/search.js) ranks place names, room names, service names and aliases. It allows small typos and drops filler words. The chatbot requires a strong match before suggesting a destination.
4. The assistant fills in an answer template from [campus data](../assets/data/makola/places.js). When directions are needed, [route.js](../assets/js/features/route.js) uses the locally bundled ngraph libraries and the [walking network](../assets/data/makola/routes.js). The text and the map line come from the same route result.

## Adding the assistant to a campus

The assistant and directions are shared code (`assets/js/features/`) that read only `GSL.campus`. A campus page gets them by loading the scripts and giving the data:

| Data | Effect |
|---|---|
| `name`, `places` | The greeting, examples and suggestion buttons name this campus and its places |
| `plan.metresPerPixel` | Real walking distances (Makola uses its calibrated `data/makola/geo.js` instead) |
| `routes.js` | The flowing dashed route, steps and **From**. Without it (UPSA), directions are the place's own words |
| `services.washroom`, `services.clinic` | Washroom comparison and the emergency route |
| `groups.food` | “Where to eat” and the list of places to eat |
| `notices` | Campus-wide facts with no map point, such as GIMPA's washrooms |
| `assistant` | Optional: the campus's own example places and buttons (Makola sets them) |

`GSL.chat.init({ finder, router, show, launcherIn, panelIn })` builds the Ask button and panel itself; the page only says where they go. `tests/campuses.e2e.mjs` checks every precinct campus.

## Build the same feature for a new system

1. **Start with verified facts.** Give each place a stable ID, a display name, a description and a map pin. Add rooms, services, access restrictions and verified hours or contacts as needed. Keep unknown details blank.
2. **Collect how people ask.** Add common names and real question phrases to the directory. Makola’s `ask` table maps “pay fees” and “bursar” to the Finance Unit. A useful rule has a list of phrases (`say`), a destination ID (`place`) and an optional `room` that matches the directory.
3. **Connect search to a small chat panel.** Reuse one finder for the chat and the map’s search box. Add rules for the most common requests first. Connect **Show on map** to the existing place selection action and make empty, unclear and out-of-scope questions part of the design.
4. **Add directions once the network is ready.** Map paths, doorways and walkable links, and calibrate plan coordinates to real distances. Walk the routes and verify step-free access before relying on it. Campus-specific wording lives in the data, not the code: the default start and help sentence in `routes.js` (`start`, `askAt`), the clinic and washrooms in `services`, places to eat in `groups.food`, and, optionally, example places and buttons in `assistant`.
5. **Add voice and offline support as needed.** [voice.js](../assets/js/features/voice.js) wraps browser speech input and output. [offline.js](../assets/js/core/offline.js) registers [sw.js](../sw.js), which caches the page, map and scripts after a successful online visit. Update the cache version when changing precached files. Keep typing available when the microphone or speech service is unavailable.
6. **Test and improve using real questions.** Try ordinary wording, typos, ambiguous and unrelated questions, and routes with and without confirmed step-free access. Check phones and desktops. Run `npm test` from `tests/` after installing its dependencies and Playwright Chromium. Test entrances and speech on site before a new rollout.

The Makola implementation uses the campus directory as its source of facts and a single route result for both the line and the written steps. The site does not submit unanswered questions. Use examples volunteered during testing to improve the alias table.

## Subscription and operating costs

The typed chatbot has **no paid AI API, API key, per-message fee or subscription requirement in its design**. It runs on the visitor’s device and works after the page and assets have been cached. A paid AI plan is unnecessary to run it, regardless of which tools were used to help build it.

“Free forever” would go beyond what the implementation can guarantee. Hosting, domain registration and maintenance can still cost money. Optional speech recognition depends on browser support and can send audio to the browser provider for processing. Offline speech output depends on having a local voice. [Web Speech API specification](https://webaudio.github.io/web-speech-api/)
