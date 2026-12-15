// Routing checks: no route line through a building or the ramp structure, and
// no route behind the Management Car Park.
//
//   cd tests && node routing.e2e.mjs       (also part of npm test)
//
// Needs the site served locally (BASE, default http://127.0.0.1:8088).
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`${BASE}/makola-campus-map.html`);
await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));

// ---------------------------------------------------------------------------
// 1. No edge crosses a building outline unless it is flagged.
//    Obstacles: every place that isn't open ground, plus the Disability Access
//    Path, a raised ramp you walk along but never across. Ignored per edge: the
//    building of a door at either end (and any outline containing that door),
//    and edges flagged `indoor` or `passage`. Checked independently of route.js.
const crossings = await page.evaluate(() => {
  const R = GSL.campus.routes, P = GSL.campus.places;
  const poly = (s) => s.trim().split(/\s+/).map((p) => p.split(',').map(Number));
  function inside(p, pl) {
    let c = false;
    for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) {
      const [xi, yi] = pl[i], [xj, yj] = pl[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function depth(p, pl) {
    if (!inside(p, pl)) return 0;
    let best = Infinity;
    for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) {
      const a = pl[j], b = pl[i], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
    }
    return best;
  }
  const obstacles = Object.keys(P).filter((id) => !P[id].open || P[id].structure || id === 'disability-path')
    .map((id) => ({ id, pl: poly(P[id].shape) }));
  const out = [];
  R.edges.forEach((e) => {
    const tag = e[2] || {};
    if (tag.indoor || tag.passage) return;
    const ends = [R.nodes[e[0]], R.nodes[e[1]]];
    obstacles.forEach((o) => {
      const own = ends.some((n) => (n.kind === 'door' || n.kind === 'gate') && (n.place === o.id || inside(n.xy, o.pl)));
      if (own) return;
      let hits = 0;
      const N = 200;
      for (let i = 1; i < N; i++) {
        const p = [ends[0].xy[0] + (ends[1].xy[0] - ends[0].xy[0]) * i / N, ends[0].xy[1] + (ends[1].xy[1] - ends[0].xy[1]) * i / N];
        if (depth(p, o.pl) > 0.5) hits++;
      }
      if (hits) out.push(`${e[0]} > ${e[1]} crosses ${o.id} (${Math.round(hits / (N - 1) * 100)}% of its length)`);
    });
  });
  return out;
});
check('no unflagged edge crosses a building or the ramp structure', !crossings.length, crossings);

const structure = await page.evaluate(() => !!GSL.campus.places['disability-path'].structure);
check('the Disability Access Path is marked as a structure in the data', structure);

// The repaired GSL.route.crossesBuilding agrees, and still catches the old rear-path line.
const fn = await page.evaluate(() => ({
  list: typeof GSL.route.edgeCrossings === 'function' ? GSL.route.edgeCrossings() : 'missing',
  old: GSL.route.crossesBuilding([800, 380], [880, 380])
}));
check('GSL.route.edgeCrossings() reports no crossings', Array.isArray(fn.list) && !fn.list.length, fn.list);
check('GSL.route.crossesBuilding catches the old rear-path line through the ramp', fn.old === 'disability-path', fn.old);

// ---------------------------------------------------------------------------
// 2. Services Block routes use the front path (east of the Management Car Park)
const targets = [
  ['Main Washroom', { svc: 'wc-main', parent: 'washroom-stores-block', label: 'Main Washroom' }],
  ['Canteen', { place: 'canteen' }],
  ['Clinic', { svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }],
  ['Library', { place: 'library-block' }]
];
for (const from of ['services-block', 'southern-student-services']) {
  for (const sf of [false, true]) {
    for (const [name, req] of targets) {
      const r = await page.evaluate(([req, from, sf]) => {
        const R = GSL.app.router;
        R.clear(); R.setStepFree(sf);
        const res = R.to(req, { from });
        const cur = R.current();
        return { ok: res.ok, kind: res.kind, ids: cur ? cur.ids : [], path: cur ? cur.path : [], steps: res.steps || [] };
      }, [req, from, sf]);
      const label = `${from === 'services-block' ? 'Services Block' : 'Southern Student Services'} -> ${name}${sf ? ' (step-free)' : ''}`;
      if (!r.ok) { check(`${label}: has a route`, sf && /steps|unknown|no-exit/.test(r.kind), r.kind); continue; }
      // Until the walk is north of the car park (y < 500), every point beside the car park
      // (north of the Services Block's own door, y < 775) must be on the front path (x > 740).
      const bad = [];
      for (const [x, y] of r.path) { if (y < 500) break; if (y < 775 && x <= 740) bad.push([Math.round(x), Math.round(y)]); }
      check(`${label}: front path only (no walk-n, x > 740 beside the car park)`, r.ids.indexOf('walk-n') < 0 && !bad.length, { ids: r.ids, bad });
    }
  }
}
await page.evaluate(() => { GSL.app.router.clear(); GSL.app.router.setStepFree(false); });

// "With the Management Car Park on your left/right" must match the direction of travel.
const sides = await page.evaluate(() => {
  const R = GSL.app.router, C = GSL.campus, out = [];
  const poly = C.places['management-car-park'].shape.trim().split(/\s+/).map((p) => p.split(',').map(Number));
  const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
  const dests = Object.keys(C.places).map((id) => ({ place: id }));
  for (const s of R.startChoices()) for (const d of dests) {
    R.clear();
    const r = R.to(d, { from: s.place });
    if (!r.ok || !r.steps.length) continue;
    const m = r.steps[0].match(/^With the Management Car Park on your (left|right)/);
    if (!m) continue;
    const p = R.current().path, dx = p[1][0] - p[0][0], dy = p[1][1] - p[0][1];
    const side = dx * (c[1] - p[0][1]) - dy * (c[0] - p[0][0]) > 0 ? 'right' : 'left';
    if (side !== m[1]) out.push(`${s.name} -> ${C.places[d.place].name}: says ${m[1]}, is ${side}`);
  }
  R.clear();
  return out;
});
check('"With the Management Car Park on your left/right" matches the direction of travel', !sides.length, sides);

// On the front path the car park is on the walker's left going north, on the right going south.
const dirs = await page.evaluate(() => {
  const R = GSL.app.router, bad = [];
  const north = ['canteen', 'library-block', 'washroom-stores-block', 'main-entrance'];
  for (const from of ['services-block', 'southern-student-services']) {
    for (const to of north) {
      R.clear();
      const up = R.to({ place: to }, { from });
      (up.steps || []).forEach((t) => { const m = t.match(/Management Car Park on your (left|right)/); if (m && m[1] !== 'left') bad.push('north: ' + t); });
      R.clear();
      const down = R.to({ place: from }, { from: to });
      (down.steps || []).forEach((t) => { const m = t.match(/Management Car Park on your (left|right)/); if (m && m[1] !== 'right') bad.push('south: ' + t); });
    }
  }
  R.clear();
  return bad;
});
check('front path: car park on the left going north, on the right going south', !dirs.length, dirs);

// ---------------------------------------------------------------------------
// 3. The assistant's words for these routes are the drawn route's steps
for (const [q, name] of [
  ['how do I get to the main washroom from the services block', 'Main Washroom'],
  ['how do I get to the canteen from the services block', 'Canteen'],
  ['how do I get to the clinic from the services block', 'Clinic'],
  ['how do I get to the library from the services block', 'Library']
]) {
  const r = await page.evaluate((q) => {
    GSL.app.router.clear();
    GSL.app.chat.ask(q);
    const last = [...document.querySelectorAll('.chat-msg.bot')].pop();
    const cur = GSL.app.router.current();
    return {
      text: last.innerText.replace(/\s+/g, ' '),
      chat: [...last.querySelectorAll('.chat-steps li')].map((l) => l.textContent),
      card: [...document.querySelectorAll('#routeBar .r-steps li')].map((l) => l.textContent),
      ids: cur ? cur.ids : []
    };
  }, q);
  check(`chat matches the drawn route: Services Block -> ${name}`,
    /from the Services Block/.test(r.text) && r.chat.length > 0 && JSON.stringify(r.chat) === JSON.stringify(r.card) &&
    r.ids.indexOf('walk-n') < 0 && !/Management Car Park on your right/.test(r.chat.join(' ')), r);
}

// ---------------------------------------------------------------------------
// 4. Small UI: the access note sits inside the card
const note = await page.evaluate(() => {
  GSL.app.router.clear();
  GSL.app.router.to({ svc: 'wc-main', parent: 'washroom-stores-block', label: 'Main Washroom' }, { from: 'services-block' });
  const bar = document.getElementById('routeBar'), n = bar.querySelector('.r-access'), h = bar.querySelector('.r-head');
  const nr = n.getBoundingClientRect(), hr = h.getBoundingClientRect(), br = bar.getBoundingClientRect();
  const cs = getComputedStyle(n);
  return { text: n.textContent, pos: cs.position, insideCard: nr.top >= br.top - 1 && nr.bottom <= br.bottom + 1 && nr.left >= br.left - 1 && nr.right <= br.right + 1,
    overHeader: nr.bottom > hr.top + 1 && nr.top < hr.bottom - 1 };
});
check('"There are steps at this entrance." is a note line inside the card, not over its header',
  /steps at this entrance/.test(note.text) && note.pos === 'static' && note.insideCard && !note.overHeader, note);

// 5. Library rooms: the IT Office (DTI) is on the first floor of the third hexagonal
// section, its door on the walkway between the second and third; ordinary routes don't send people in by the Disability Access Path, and
// there is no way up without stairs.
const lib = await page.evaluate(() => {
  const R = GSL.app.router, go = (room, sf) => {
    R.clear();
    const r = R.to({ place: 'library-block', room }, { from: 'main-entrance', stepFree: !!sf });
    const out = { ok: !!(r && r.ok), door: R.current() && R.current().door, text: r && r.text };
    R.setStepFree(false); return out;
  };
  return {
    dti: go('IT Office (DTI), first floor of the third hexagonal section (third from the left on the map), up the stairs from the walkway between the second and third sections'),
    dtiSf: go('IT Office (DTI), first floor of the third hexagonal section (third from the left on the map)', true),
    glc: go('General Legal Council (GLC), second floor'),
    libSf: go('Main Library, third floor', true)
  };
});
check('IT Office (DTI): routed to its door on the walkway between the second and third sections', lib.dti.ok && lib.dti.door === 'dti-door', lib.dti);
check('IT Office (DTI) with No stairs: says it is up the stairs with no lift or ramp, draws nothing', !lib.dtiSf.ok && /no lift or ramp/.test(lib.dtiSf.text || ''), lib.dtiSf);
check('other library rooms: in by the plaza entrance, not the Disability Access Path', lib.glc.ok && lib.glc.door !== 'lib-ramp', lib.glc);
check('library with No stairs: still in by the Disability Access Path', lib.libSf.ok && lib.libSf.door === 'lib-ramp', lib.libSf);

// 6. Front only (school, 2026-12-07): every route into the Library & Academic Block goes in
// from the front (the plaza side), even from behind it (the Canteen, the Main Washroom). The only
// way in from the back is the no-stairs one: the ramp, entered from its side facing the Canteen.
const front = await page.evaluate(() => {
  const R = GSL.app.router, C = GSL.campus, bad = [];
  const rooms = [undefined].concat(C.places['library-block'].rooms);
  const froms = R.startChoices().map((s) => s.place);
  for (const from of froms) for (const room of rooms) {
    if (from === 'library-block') continue;
    R.clear();
    const r = R.to({ place: 'library-block', room }, { from });
    const cur = R.current();
    if (!r.ok || !cur) continue;
    // gap-n is also the junction outside the Main Washroom; only its link up the rear walkway counts.
    const i = cur.ids.indexOf('dti-door');
    if ((i >= 0 && (cur.ids[i - 1] === 'gap-n' || cur.ids[i + 1] === 'gap-n')) || cur.door === 'lib-ramp') bad.push(`${from} -> ${room || 'library'}: ${cur.ids.join(' > ')}`);
  }
  // No stairs: into the ramp from its back, never across the forecourt (ramp-s) into it.
  const sf = [];
  for (const from of froms) {
    if (from === 'library-block') continue;
    R.clear(); R.setStepFree(true);
    const r = R.to({ place: 'library-block', room: 'Main Library, third floor' }, { from });
    const cur = R.current();
    if (r.ok && cur) { const i = cur.ids.indexOf('lib-ramp'), prev = cur.ids[i - 1]; if (i > 0 && prev === 'ramp-s') sf.push(`${from}: ${cur.ids.join(' > ')}`); }
    R.setStepFree(false);
  }
  R.clear();
  return { bad, sf, rampLinks: C.routes.edges.filter((e) => (e[0] === 'lib-ramp' || e[1] === 'lib-ramp') && !(e[2] || {}).indoor).map((e) => e[0] === 'lib-ramp' ? e[1] : e[0]).sort() };
});
check('library and DTI routes go in from the front, never by the rear walkway or the ramp', !front.bad.length, front.bad);
check('no-stairs routes enter the ramp from its back (facing the Canteen), not the forecourt', !front.sf.length && JSON.stringify(front.rampLinks) === JSON.stringify(['rear-ramp-e', 'rear-w']), front);

check('no page errors', !errors.length, errors);
// 6. Stores and Procurement (school, 2026-12-07): upper floor at the back of the Main Washroom &
// Stores Block. Routes go along the small path between the Canteen and the block, end at the foot
// of its stairs and say to climb them; upstairs the two units face each other.
const stores = await page.evaluate(() => {
  const R = GSL.app.router, P = GSL.campus.places['washroom-stores-block'];
  const room = (name) => P.rooms.filter((r) => r.indexOf(name + ',') === 0)[0];
  const go = (name, from, sf) => {
    R.clear();
    const r = R.to({ place: 'washroom-stores-block', room: room(name) }, { from, stepFree: !!sf });
    const c = R.current();
    return { ok: !!(r && r.ok), text: r && r.text, door: c && c.door, ids: c && c.ids, steps: r && r.steps, note: r && r.note };
  };
  const doorFor = (req) => { R.clear(); R.to(req, { from: 'main-entrance', stepFree: false }); return R.current() && R.current().door; };
  const out = {
    proc: go('Procurement Unit', 'main-entrance'), stor: go('Stores Unit', 'the-dome'), sf: go('Procurement Unit', 'main-entrance', true),
    wc: doorFor({ svc: 'wc-main', parent: 'washroom-stores-block', label: 'Main Washroom' }), block: doorFor({ place: 'washroom-stores-block' })
  };
  R.clear();
  return out;
});
for (const [k, r] of [['Procurement Unit (from the Main Entrance)', stores.proc], ['Stores Unit (from The Dome)', stores.stor]]) {
  const all = (r.steps || []).join(' | ');
  check(`${k}: ends at the stairs off the path between the Canteen and the block`,
    r.ok && r.door === 'stores-stairs' && r.ids[r.ids.length - 2] === 'stores-path', r);
  check(`${k}: steps turn into the small path, walk along it to the stairs, then climb them`,
    /into the small path between the Canteen and the Main Washroom & Stores Block/.test(all) &&
    /along the path to the foot of the stairs/.test(all) &&
    /^Climb the stairs to the upper floor\. The Stores Unit and the Procurement Unit face each other/.test(r.steps[r.steps.length - 1]), r.steps);
  check(`${k}: the card says it is upstairs, off the path`, /^Upper floor: up the stairs off the path/.test(r.note || ''), r.note);
}
check('Procurement with No stairs: no route, says why', !stores.sf.ok && /upper floor, reached by the stairs/.test(stores.sf.text || ''), stores.sf.text);
check('the Main Washroom and the block itself still use the washroom door', stores.wc === 'wcmain-door' && stores.block === 'wcmain-door', { wc: stores.wc, block: stores.block });

// School, 2026-12-14: the library's main entrance is the front of the first hexagonal section
// (beside the Disability Access Path); the Finance Unit has no stairs; the floor line stands out.
{
  const r = await page.evaluate(() => {
    const R = GSL.app.router;
    R.setStepFree(false);
    const lib = R.to({ place: 'library-block', room: 'Main Library, third floor' }, { from: 'main-entrance' });
    const libDoor = R.current().door;
    const inLine = document.querySelector('#routeBar .r-in');
    const cs = inLine ? getComputedStyle(inLine) : null;
    const style = cs ? { fontWeight: cs.fontWeight, backgroundColor: cs.backgroundColor } : null;
    const inText = inLine && inLine.innerText;
    const hod = R.to({ place: 'library-block', room: 'HOD Offices, ground floor' }, { from: 'main-entrance' }) && R.current().door;
    const libSF = R.to({ place: 'library-block', room: 'Main Library, third floor' }, { from: 'main-entrance', stepFree: true });
    const libSFDoor = R.current() && R.current().door;
    const fin = R.to({ place: 'administration-block', room: 'Finance Unit, ground floor, in the long rectangular wing' }, { from: 'main-entrance', stepFree: true });
    R.setStepFree(false);
    return { libDoor, last: lib.steps[lib.steps.length - 1], inText, weight: style && style.fontWeight,
      bg: style && style.backgroundColor, hod, libSFDoor, libSFok: libSF.ok, fin: { ok: fin.ok, note: fin.note } };
  });
  check('Main Library: ends at the library main entrance (first hexagon), last step names the third floor',
    r.libDoor === 'lib-main' && /third floor/.test(r.last), r);
  check('Main Library: the floor line is bold and highlighted', /Main Library: on the third floor/.test(r.inText) && Number(r.weight) >= 600 && r.bg !== 'rgba(0, 0, 0, 0)', r);
  check('HOD Offices also use the library main entrance', r.hod === 'lib-main', r.hod);
  check('Main Library with No stairs: in by the Disability Access Path', r.libSFok && r.libSFDoor === 'lib-ramp', r);
  check('Finance Unit with No stairs: a route (its door has no stairs)', r.fin.ok && /Route with no stairs/.test(r.fin.note), r.fin);
}

// School, 2026-12-14: every library room goes in by the main entrance, except the Reading Room
// (stairs in the walkway between the second and third sections); the Librarian is on the third
// floor; and No stairs goes off when a route is closed.
{
  const r = await page.evaluate(() => {
    const R = GSL.app.router, C = GSL.campus.places['library-block'];
    R.setStepFree(false);
    const doorFor = (room) => { const res = R.to({ place: 'library-block', room }, { from: 'main-entrance' }); return { door: res.ok && R.current().door, steps: res.steps || [] }; };
    const rooms = Object.fromEntries(C.rooms.map((room) => [room.split(',')[0], doorFor(room)]));
    const whole = R.to({ place: 'library-block' }, { from: 'the-dome' }) && R.current().door;
    const rrSF = R.to({ place: 'library-block', room: C.rooms.find((x) => /^Reading Room/.test(x)) }, { from: 'main-entrance', stepFree: true });
    const rrSFDoor = R.current() && R.current().door;
    R.clear();
    const afterClose = R.stepFree();
    const box = (R.to({ place: 'canteen' }, { from: 'main-entrance' }), document.querySelector('#routeBar .r-stepfree'));
    return { rooms, whole, rrSFok: rrSF.ok, rrSFDoor, afterClose, boxTicked: box && box.checked };
  });
  const main = ['Main Library', "Librarian's Office", 'HOD Offices', 'Part One Classroom', 'General Legal Council (GLC)'];
  check('library rooms all go in by the main entrance', main.every((k) => r.rooms[k] && r.rooms[k].door === 'lib-main'),
    Object.fromEntries(main.map((k) => [k, r.rooms[k] && r.rooms[k].door])));
  check('the building as a whole also goes to the main entrance', r.whole === 'lib-main', r.whole);
  check("Librarian's Office: third floor, said in the last step", /third floor/.test(r.rooms["Librarian's Office"].steps.slice(-1)[0] || ''), r.rooms["Librarian's Office"]);
  check('Reading Room: the stairs in the walkway between the second and third sections, up to the third floor',
    r.rooms['Reading Room'].door === 'reading-stairs' && /between the second and third sections/.test(r.rooms['Reading Room'].steps.join(' ')) &&
    /third floor/.test(r.rooms['Reading Room'].steps.slice(-1)[0]), r.rooms['Reading Room']);
  check('IT Office (DTI) and East Wing Washroom keep their own doors', r.rooms['IT Office (DTI)'].door === 'dti-door' && r.rooms['East Wing Washroom'].door === 'wc-east-door',
    [r.rooms['IT Office (DTI)'].door, r.rooms['East Wing Washroom'].door]);
  check('Reading Room with No stairs: in by the Disability Access Path', r.rrSFok && r.rrSFDoor === 'lib-ramp', r);
  check('closing a route switches No stairs off, and the next card shows it unticked', r.afterClose === false && r.boxTicked === false, r);
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
