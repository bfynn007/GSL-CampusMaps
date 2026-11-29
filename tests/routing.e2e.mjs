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
// 4. Small UI: the access note sits inside the card; the banner has no scrollbar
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

for (const width of [320, 360, 390, 768, 1024, 1280]) {
  const p2 = await browser.newPage({ viewport: { width, height: 844 } });
  await p2.goto(`${BASE}/makola-campus-map.html`);
  await p2.waitForFunction(() => window.GSL && GSL.app);
  const sb = await p2.evaluate(() => {
    const h = document.getElementById('installHint');
    const texts = ['<span>Keep this map on your phone, working without signal: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span>',
      '<span>Install this map on your phone to use it without signal.</span><button type="button" class="hint-go">Install</button>'];
    return texts.map((t) => {
      h.innerHTML = t + '<button type="button" class="hint-x">Not now</button>';
      h.hidden = false;
      return { overflow: getComputedStyle(h).overflowY, scroll: h.scrollHeight > h.clientHeight + 1, sh: h.scrollHeight, ch: h.clientHeight };
    });
  });
  check(`${width}px: the install banner has no scrollbar and its text fits`, sb.every((x) => x.overflow !== 'auto' && x.overflow !== 'scroll' && !x.scroll), sb);
  await p2.close();
}

check('no page errors', !errors.length, errors);
await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
