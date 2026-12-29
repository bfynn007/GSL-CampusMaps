// The assistant and the flowing dashed routes on the four precinct campuses
// (KNUST, GIMPA, UPSA, ACCE). Makola has its own suites.
//
//   cd tests && node campuses.e2e.mjs      (also part of npm test)
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const CAMPUSES = {
  knust: { name: 'KNUST', routes: true, washroom: /aren’t on this map yet/, clinic: false },
  gimpa: { name: 'GIMPA', routes: true, washroom: /every block and on every floor/, clinic: false },
  upsa: { name: 'UPSA', routes: false, washroom: /aren’t on this map yet/, clinic: false },
  acce: { name: 'ACCE', routes: true, washroom: /aren’t on this map yet/, clinic: false }
};
// Wording that belongs to Makola, or that suggests the map knows where the visitor is.
const MAKOLA_WORDS = /Makola|the Dome|Registry|Help Desk|Main Entrance|Campus Clinic/;
const LOCATION_WORDS = /\b(nearest|closest)\b|where am i\?|you are here|you have arrived/i;

const browser = await chromium.launch();

async function open(campus, width = 1280, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) page.errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(`${BASE}/${campus}-campus-map.html`);
  await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  return page;
}

async function ask(page, text) {
  if (await page.locator('#chatLaunch').isVisible()) await page.click('#chatLaunch');
  if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek');
  await page.fill('#chatPanel input', text);
  await page.press('#chatPanel input', 'Enter');
  await page.waitForTimeout(150);
  return page.locator('#chatPanel .chat-log > :last-child').innerText();
}

for (const [campus, want] of Object.entries(CAMPUSES)) {
  const page = await open(campus);
  const tag = want.name;

  // ---- the assistant is there, and speaks about this campus only
  check(`${tag}: Ask button on the page`, await page.locator('#chatLaunch').isVisible());
  await page.click('#chatLaunch');
  const greet = await page.locator('#chatPanel .chat-log').innerText();
  check(`${tag}: greeting names the campus`, greet.includes(`the ${tag} campus`), greet);
  check(`${tag}: no Makola wording in the greeting`, !MAKOLA_WORDS.test(greet), greet);
  check(`${tag}: no location wording in the greeting`, !LOCATION_WORDS.test(greet), greet);
  const chips = await page.locator('#chatPanel .chat-chips button').allInnerTexts();
  const places = await page.evaluate(() => Object.values(GSL.campus.places).map((p) => p.name));
  const known = (chip) => chip === 'Washrooms' || chip === 'Where to eat' ||
    places.some((n) => chip.includes(n));
  check(`${tag}: every suggestion is a facility or a place in the data`, chips.length && chips.every(known), chips);
  check(`${tag}: suggests "Where to eat" only where there is food data`,
    chips.includes('Where to eat') === (await page.evaluate(() => !!(GSL.campus.groups && GSL.campus.groups.food))), chips);

  // ---- facilities: answered from the data, never invented
  const wc = await ask(page, 'where is the washroom');
  check(`${tag}: washroom answer comes from the data`, want.washroom.test(wc), wc);
  const help = await ask(page, 'someone fainted');
  check(`${tag}: emergency with no clinic says so, and to get help`, /no clinic/.test(help) && /Get help straight away/.test(help), help);
  const who = await ask(page, 'who are you');
  check(`${tag}: "who are you" names this campus`, who.includes(tag) && !MAKOLA_WORDS.test(who), who);
  const lost = await ask(page, 'where am i');
  check(`${tag}: "where am I" says the map does not use the phone's location`, /doesn’t use your phone’s location/.test(lost), lost);

  // ---- class venues can be searched
  const classPlace = await page.evaluate(() => Object.entries(GSL.campus.places).find(([, p]) => p.classes && p.classes.some((c) => c.room)));
  if (classPlace) {
    const room = classPlace[1].classes.find((c) => c.room).room;
    const rows = await page.evaluate((q) => GSL.app.finder.query(q).map((r) => r.id), room);
    check(`${tag}: a class room ("${room}") finds its venue`, rows[0] === classPlace[0], rows);
  }

  if (want.routes) {
    // ---- the network: every door is a real place, and every door can be reached
    const net = await page.evaluate(() => {
      const r = GSL.campus.routes;
      const doors = Object.entries(r.nodes).filter(([, n]) => n.kind === 'door');
      const results = doors.map(([id, n]) => {
        const x = GSL.app.router.measure({ place: n.place });
        return { id, place: n.place, real: !!GSL.campus.places[n.place], ok: x.ok, m: x.metres, text: x.text };
      });
      return { start: r.start, startIsDoor: !!(r.nodes[r.start] && r.nodes[r.start].place), status: r.status, results };
    });
    check(`${tag}: network marked draft`, net.status === 'draft', net.status);
    check(`${tag}: default From is a door of a real place`, net.startIsDoor, net.start);
    check(`${tag}: every door belongs to a place in the data`, net.results.every((d) => d.real), net.results.filter((d) => !d.real));
    check(`${tag}: every place with a door can be reached from the default start`, net.results.every((d) => d.ok), net.results.filter((d) => !d.ok));
    check(`${tag}: walking distances are plausible (under 2 km)`, net.results.every((d) => d.m < 2000), net.results.map((d) => d.m));

    // ---- Directions on a card draws the flowing dashed line
    const far = net.results.filter((d) => d.ok).sort((a, b) => b.m - a.m)[0];
    await page.click('#chatPanel .chat-close');
    await page.click(`.pin[data-id="${far.place}"]`);
    await page.waitForTimeout(400);
    check(`${tag}: place card has a Directions button`, await page.locator('#info .dir-btn').isVisible());
    await page.click('#info .dir-btn');
    await page.waitForTimeout(500);
    const drawn = await page.evaluate(() => {
      const svg = document.querySelector('.route-line');
      const path = svg && svg.querySelector('.path');
      return {
        shown: !!svg && getComputedStyle(svg).display !== 'none',
        anim: path ? getComputedStyle(path).animationName : '',
        dash: path ? getComputedStyle(path).strokeDasharray : '',
        points: path ? path.getAttribute('points').trim().split(/\s+/).length : 0,
        bar: document.getElementById('routeBar').innerText
      };
    });
    check(`${tag}: route line is drawn`, drawn.shown && drawn.points >= 2, drawn);
    check(`${tag}: the dashes flow (route-flow animation)`, drawn.anim === 'route-flow' && drawn.dash !== 'none', drawn);
    check(`${tag}: directions card shows From, metres and the draft note before opening Steps`,
      /From/.test(drawn.bar) && /\d+ m/.test(drawn.bar) && /Approximate route/.test(drawn.bar), drawn.bar);
    const steps = await page.evaluate(() => GSL.app.router.current() && document.querySelectorAll('#routeBar li').length);
    check(`${tag}: the route has steps`, steps > 0, steps);
    const stepText = await page.evaluate(() => Array.from(document.querySelectorAll('#routeBar li')).map((li) => li.textContent).join(' '));
    check(`${tag}: steps name places from the data, not "the" before a numbered name`, !/\bthe (Lecture Hall \d|Canteen \d|Parking \d)/.test(stepText), stepText);

    // ---- the assistant draws the same route
    await page.click('.route-clear');
    const name = await page.evaluate((id) => GSL.campus.places[id].name, far.place);
    const reply = await ask(page, `take me to ${name}`);
    const now = await page.evaluate(() => GSL.app.router.current() && GSL.app.router.showing().label);
    check(`${tag}: "take me to ${name}" draws the route`, !!now && /\d+ m/.test(reply), { now, reply });
    check(`${tag}: chat distance matches the card`, reply.includes(`${far.m} m`), { reply, m: far.m });
  } else {
    // ---- UPSA: one building, so directions in words and no line
    await page.click('#chatPanel .chat-close');
    await page.click('.pin[data-id="canteen"]');
    await page.waitForTimeout(400);
    check(`${tag}: no Directions button (one building)`, !(await page.locator('#info .dir-btn').count()));
    const reply = await ask(page, 'how do I get to the canteen');
    const where = await page.evaluate(() => GSL.campus.places.canteen.where);
    check(`${tag}: directions are the place's own words`, reply.includes(where), reply);
    const access = await ask(page, 'wheelchair route to the canteen');
    check(`${tag}: wheelchair requests distinguish the room location from stair-free access`,
      /can’t confirm an indoor route without stairs/.test(access) && access.includes(where), access);
    const accessWithoutDestination = await ask(page, 'I use a wheelchair');
    check(`${tag}: wheelchair requests without a destination explain the access gap`,
      /can’t confirm an indoor route without stairs/.test(accessWithoutDestination), accessWithoutDestination);
    check(`${tag}: no route line drawn`, !(await page.locator('.route-line').count()));
  }

  check(`${tag}: no page errors`, page.errors.length === 0, page.errors);
  await page.close();
}

// ---- phones: the Ask button and the directions card don't cover each other
const phone = await open('acce', 390, 844);
await phone.evaluate(() => GSL.app.router.to({ place: 'canteen' }));
await phone.waitForTimeout(400);
const overlap = await phone.evaluate(() => {
  const a = document.getElementById('chatLaunch').getBoundingClientRect();
  const r = document.getElementById('routeBar').getBoundingClientRect();
  return { ask: [a.top, a.bottom], bar: [r.top, r.bottom], hit: !(a.bottom <= r.top || a.top >= r.bottom || a.right <= r.left || a.left >= r.right) };
});
check('phone: Ask button does not cover the directions card on first view', !overlap.hit || overlap.bar[1] > 844, overlap);
await phone.close();

// ---- the Ask button is where Makola's is, and the assistant behaves the same (user, 2026-12-14)
const where = async (campus, w, h) => {
  const p = await open(campus, w, h);
  const r = await p.evaluate(() => {
    const l = document.getElementById('chatLaunch'), b = l.getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect();
    const c = document.getElementById('canvas').getBoundingClientRect();
    return { inRow: l.parentElement.id === 'mapTools', pos: getComputedStyle(l).position,
      dx: Math.round(s.right - b.right), dy: Math.round(b.top - s.top), aboveMap: b.bottom <= c.top + 1, vx: Math.round(innerWidth - b.right), vy: Math.round(innerHeight - b.bottom) };
  });
  await p.close();
  return r;
};
const ref = { wide: await where('makola', 1280, 900), phone: await where('makola', 390, 844) };
for (const campus of Object.keys(CAMPUSES)) {
  const wide = await where(campus, 1280, 900), ph = await where(campus, 390, 844);
  check(`${campus}: Ask ends the row above the map, in the same spot as on Makola`,
    wide.inRow && wide.aboveMap && wide.pos === ref.wide.pos && Math.abs(wide.dx - ref.wide.dx) <= 1 && Math.abs(wide.dy - ref.wide.dy) <= 2, { wide, makola: ref.wide });
  check(`${campus} (phone): Ask floats at the bottom right, as on Makola`,
    ph.pos === 'fixed' && ph.vx === ref.phone.vx && ph.vy === ref.phone.vy, { ph, makola: ref.phone });
}
{
  const p = await open('gimpa', 1280, 900);
  const inRow = await p.evaluate(() => !!document.querySelector('#mapTools #btnWashrooms') && !document.querySelector('#canvas .svc-bar'));
  check('gimpa: the Washrooms button is in the row above the map, not over it', inRow);
  await p.close();
}
// The assistant features shared with Makola: suggestions read aloud, "A to B" without "from",
// a new tap cuts off the reading, and on a phone it shrinks to its bar after a route.
{
  const p = await open('acce', 390, 844);
  const r = await p.evaluate(() => {
    const said = [];
    GSL.voice.canSpeak = true; GSL.voice.say = (t) => said.push(GSL.voice._forSpeech(t)); GSL.voice.pref('answers', true);
    GSL.app.chat.open(); GSL.app.chat.ask('I want to visit the');
    const chips = said.slice(-1)[0] || '';
    const names = Object.values(GSL.campus.places).filter((x) => !x.restricted).map((x) => x.name);
    GSL.app.chat.ask(names[0] + ' to ' + names[1]);
    const reply = [...document.querySelectorAll('.chat-msg.bot')].pop().innerText;
    GSL.voice.pref('answers', false);
    return { chips, a: names[0], b: names[1], reply, state: GSL.app.chat.state() };
  });
  check('acce: "which place? For example:" reads the examples aloud', /For example: .+, or .+\.$/.test(r.chips), r.chips);
  check('acce: "A to B" (no "from") gives directions from A to B', new RegExp('^Directions from (the )?' + r.a + ' to (the )?' + r.b).test(r.reply), r);
  check('acce (phone): after a route the assistant shrinks to its bar', r.state === 'min', r.state);
  await p.close();
}

// The upgraded KNUST plan (2026-12-17): verified landmarks, venue pins on their GPS
// buildings, and the gates and library as pins that routes can start and end at.
{
  const p = await open('knust', 1280, 900);
  const k = await p.evaluate(() => {
    const labels = [...document.querySelectorAll('#landmarks text')].map((t) => t.textContent);
    const A = GSL.campus.places['new-college-block'], C = GSL.campus.places['new-cabe-building'];
    const roads = [...document.querySelectorAll('#landmarks .road')].map((t) => getComputedStyle(t).fontSize);
    return { labels, roads, mpp: GSL.campus.plan.metresPerPixel, a: [A.x, A.y], c: [C.x, C.y, C.road],
      pins: ['ayeduase-gate', 'library-mall', 'engineering-gate'].filter((id) => document.querySelector('.pin[data-id="' + id + '"]')) };
  });
  check('knust: Ayeduase Gate, Library Mall and Engineering Gate are pins', k.pins.length === 3, k.pins);
  check('knust: every road name is the same size', k.roads.length >= 6 && new Set(k.roads).size === 1, k.roads);
  check('knust: labels not found on the ground are gone', !k.labels.some((l) => /Octopus|Sarfo|Beacon|Nana Kese/.test(l)), k.labels);
  check('knust: scale matches OpenStreetMap (0.8 m per pixel)', k.mpp === 0.8, k.mpp);
  check('knust: New Agric pin on its GPS building', Math.abs(k.a[0] - 45.3) < 1 && Math.abs(k.a[1] - 31.5) < 1, k.a);
  check('knust: New CABE pin on its GPS building, by Duncanson Road', Math.abs(k.c[0] - 49.6) < 1 && Math.abs(k.c[1] - 61.4) < 1 && k.c[2] === 'Duncanson Road', k.c);
  const reply = await ask(p, 'from New Agriculture and Natural Resource Building to New CABE Building');
  const m = +((reply.match(/(\d+) m/) || [])[1] || 0);
  check('knust: New Agric to New CABE goes the direct way (under 700 m)', m > 0 && m < 700, reply);
  const gate = await ask(p, 'from Ayeduase Gate to KNUST Library Mall');
  check('knust: routes start at the Ayeduase Gate', /^Directions from the Ayeduase Gate to the KNUST Library Mall: \d+ m/.test(gate), gate);
  await p.close();
}
await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
