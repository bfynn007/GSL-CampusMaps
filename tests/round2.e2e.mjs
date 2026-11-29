// Second-round browser tests for the Makola map (the issues from the second review).
//
//   cd tests && npm test        (runs makola.e2e.mjs, then this file)
//
// Needs the site served locally (BASE, default http://127.0.0.1:8088).
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const URL = `${BASE}/makola-campus-map.html`;
const BAD_WORDS = /\b(undefined|null|NaN)\b/;

let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();

async function freshPage(width = 390, height = 844, extra = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...extra });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  // The unanswered-question log (/_miss) only exists behind nginx; any other failed load is an error.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !/\/_miss\b/.test(r.url())) page.errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(URL);
  await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  return page;
}

async function ask(page, text) {
  if (await page.locator('#chatLaunch').isVisible()) await page.click('#chatLaunch');
  if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek');
  await page.fill('#chatPanel input', text);
  await page.press('#chatPanel input', 'Enter');
  return page.evaluate(() => {
    const all = document.querySelectorAll('.chat-msg.bot');
    const last = all[all.length - 1];
    return { text: last.innerText.replace(/\s+/g, ' ').trim(), html: last.innerHTML };
  });
}
const fromOnCard = (page) => page.evaluate(() => { const s = document.querySelector('#routeBar .r-from-pick'); return s ? s.options[s.selectedIndex].text : null; });

// ---------------------------------------------------------------------------
// 1. The chat opens with its greeting and four chips, and no console errors
{
  const page = await freshPage(390, 844);
  await page.click('#chatLaunch');
  const st = await page.evaluate(() => ({
    greet: (document.querySelector('.chat-msg.bot') || {}).textContent || '',
    chips: document.querySelectorAll('.chat-msg.bot .chat-chips button').length
  }));
  check('chat opens with the greeting and four suggestion chips', /^Hi! I can help/.test(st.greet) && st.chips === 4, st);
  check('no console errors when opening the chat', !page.errors.length, page.errors);

  // Even if the focus helper is missing (an old cached map-core.js), the chat still renders.
  const page2 = await freshPage(390, 844);
  await page2.evaluate(() => { delete GSL.map.trapFocus; });
  await page2.click('#chatLaunch');
  check('chat still renders if GSL.map.trapFocus is missing', await page2.evaluate(() => document.querySelectorAll('.chat-msg.bot .chat-chips button').length === 4) && !page2.errors.length, page2.errors);

  // f. the small bar shows the latest answer
  await ask(page, 'where is the registry');
  await ask(page, 'take me to the dome');
  const peek = await page.evaluate(() => document.querySelector('#chatPanel .chat-peek').textContent);
  check('the small chat bar shows the latest answer', /The Dome/.test(peek) && !/^Hi!/.test(peek), peek);
  await page.context().close(); await page2.context().close();
}

// ---------------------------------------------------------------------------
// 2a. Stated starts
{
  const cases = [
    ['I am at the canteen where is the washroom', /from the Canteen/, 'Canteen'],
    ['closest toilet to the library', /from the Library & Academic Block/, 'Library & Academic Block'],
    ['nearest washroom from the Dome', /from The Dome/, 'The Dome']
  ];
  for (const [q, re, start] of cases) {
    const page = await freshPage(1280, 900);
    const r = await ask(page, q);
    const from = await fromOnCard(page);
    check(`stated start used: "${q}"`, re.test(r.text) && from === start && !/Main Entrance/.test(r.text), { reply: r.text.slice(0, 140), from });
    await page.context().close();
  }
}

// 2b. A named cafeteria goes straight there
{
  const page = await freshPage(1280, 900);
  const r = await ask(page, 'How do I get to the cafeteria from the Dome');
  const head = await page.evaluate(() => (document.querySelector('#routeBar .r-head') || {}).textContent || '');
  check('"cafeteria from the Dome" gives directions to the Cafeteria', /to the Cafeteria/.test(r.text) && /Cafeteria/.test(head) && !/places to eat/.test(r.text), { reply: r.text.slice(0, 160), head });
  check('... with a short "Or the Canteen is closer" link, not the list', /Or the Canteen is closer \(\d+ m\)/.test(r.text), r.text.slice(0, 220));
  const r2 = await ask(page, 'where can I get lunch');
  check('generic food words still list the places to eat', /places to eat/.test(r2.text), r2.text.slice(0, 120));
  await page.context().close();
}

// 2c/d. Wheelchair: that route only, then Step-free resets
{
  const page = await freshPage(1280, 900);
  const r = await ask(page, 'from the library to the canteen in a wheelchair');
  const card = await page.evaluate(() => ({ text: document.getElementById('routeBar').innerText, sf: GSL.app.router.stepFree() }));
  check('wheelchair wording: the step-free route only, no food list', /Step-free route/.test(r.text) && !/places to eat/.test(r.text) && card.sf, r.text.slice(0, 160));
  check('card shows "Step-free on (from your message)"', /Step-free on \(from your message\)/.test(card.text), card.text.slice(0, 200));
  await ask(page, 'where is the registry');
  const after = await page.evaluate(() => ({ sf: GSL.app.router.stepFree(), box: (document.querySelector('#routeBar .r-stepfree') || {}).checked }));
  check('Step-free resets after an unrelated question', after.sf === false && after.box !== true, after);
  const r3 = await ask(page, 'nearest washroom');
  check('a later "nearest washroom" is not step-free', !/Step-free on/.test(r3.text), r3.text.slice(0, 120));

  // A ticked box stays.
  await page.evaluate(() => GSL.app.router.setStepFree(true, 'user'));
  await ask(page, 'where is the bookshop');
  check('Step-free ticked by the user stays on', await page.evaluate(() => GSL.app.router.stepFree()));
  await page.context().close();
}

// 2e. With Step-free on, no stairs-only washroom is "Nearest"
{
  const page = await freshPage(1280, 900);
  const res = await page.evaluate(() => {
    const R = GSL.app.router, out = [];
    R.setStepFree(true, 'user');
    for (const s of R.startChoices()) {
      const rank = R.rankService('washroom', { from: s.place });
      const top = rank.items.find((x) => x.point.name === rank.recommended);
      if (rank.recommended && (!top || !top.ok || /stairs inside\.$|steps at this entrance/i.test(top.note || ''))) out.push([s.name, rank.recommended, top && top.note]);
      if (rank.recommended && rank.label !== 'Nearest step-free') out.push([s.name, 'label', rank.label]);
    }
    R.setStepFree(false);
    return out;
  });
  check('Step-free on: the recommended washroom always has a confirmed step-free route', !res.length, res);
  await page.evaluate(() => GSL.app.router.setStepFree(true, 'user'));
  const r = await ask(page, 'nearest washroom');
  const tagged = await page.evaluate(() => { const t = document.querySelector('.chat-msg.bot:last-child .chat-tag'); return t ? t.closest('li').innerText : ''; });
  check('chat: "Nearest step-free" is a step-free washroom, and the card says the same', /Nearest step-free/.test(tagged) && !/no confirmed/i.test(tagged) &&
    await page.evaluate(() => /Step-free route/.test(document.getElementById('routeBar').innerText)), tagged);
  const r2 = await ask(page, 'nearest washroom from the services block');
  check('no step-free washroom from the Services Block: says so and names the nearest overall', /No confirmed step-free washroom/.test(r2.text) && /nearest overall is the/.test(r2.text), r2.text);
  await page.context().close();
}

// Routing from what the walker says: GPS off -> from the stated place, with the path in words;
// GPS on -> from where they are.
{
  const page = await freshPage(1280, 900);
  const r = await ask(page, "I'm at the canteen, how do I get to the registry");
  const steps = await page.evaluate(() => ({
    chat: [...document.querySelectorAll('.chat-msg.bot:last-child .chat-steps li')].map((l) => l.textContent),
    card: [...document.querySelectorAll('#routeBar .r-steps li')].map((l) => l.textContent)
  }));
  check('GPS off: "I am at X, how do I get to Y" routes from X and lists the path in words',
    /from the Canteen/.test(r.text) && steps.chat.length > 0 && JSON.stringify(steps.chat) === JSON.stringify(steps.card), { reply: r.text.slice(0, 120), steps });
  await page.context().close();

  const live = await freshPage(1280, 900, { geolocation: { latitude: 5.5466725, longitude: -0.2057953, accuracy: 5 }, permissions: ['geolocation'] });
  await live.click('#btnLocate');
  await live.waitForFunction(() => GSL.app.locator.position(), null, { timeout: 8000 }).catch(() => {});
  const r2 = await ask(live, 'I am at the Dome, take me to the library');
  check('GPS on: the route starts from where the walker is, and says so', /from where you are/.test(r2.text) && /Your location is on/.test(r2.text), r2.text.slice(0, 200));
  await live.context().close();
}

// ---------------------------------------------------------------------------
// 3b. Every pair: totals, repeated landmarks, "undefined"
{
  const page = await freshPage(1280, 900);
  const res = await page.evaluate(() => {
    const R = GSL.app.router, C = GSL.campus;
    const names = Object.values(C.places).map((p) => p.name)
      .concat(...Object.values(C.services).map((s) => s.points.map((p) => p.name)))
      .sort((a, b) => b.length - a.length);
    const dests = [];
    Object.keys(C.places).forEach((id) => {
      dests.push({ place: id });
      (C.places[id].rooms || []).forEach((room) => dests.push({ place: id, room }));
    });
    Object.values(C.services).forEach((s) => s.points.forEach((p) => dests.push({ svc: p.key, parent: p.parent, label: p.name })));
    const out = { n: 0, sum: [], repeat: [], bad: [] };
    for (const sf of [false, true]) for (const s of R.startChoices()) for (const d of dests) {
      R.clear(); R.setStepFree(sf);
      const r = R.to(d, { from: s.place });
      if (!r.ok) continue;
      out.n++;
      if (r.stepMetres.length && r.stepMetres.reduce((a, x) => a + x, 0) !== r.metres) out.sum.push([s.name, JSON.stringify(d)]);
      r.steps.forEach((t) => {
        if (/\b(undefined|null|NaN)\b/.test(t)) out.bad.push(t);
        // Count each landmark once per mention (longest names first, so "Main Washroom & Stores Block" isn't also "Main Washroom").
        let rest = t; const seen = {};
        names.forEach((nm) => { let i; while ((i = rest.indexOf(nm)) >= 0) { seen[nm] = (seen[nm] || 0) + 1; rest = rest.slice(0, i) + '#' + rest.slice(i + nm.length); } });
        Object.keys(seen).forEach((nm) => { if (seen[nm] > 1) out.repeat.push(`${s.name} -> ${JSON.stringify(d)}: ${t}`); });
      });
    }
    R.clear(); R.setStepFree(false);
    out.repeat = [...new Set(out.repeat)];
    return out;
  });
  check(`every pair (${res.n} routes): total = sum of steps`, !res.sum.length, res.sum.slice(0, 5));
  check('no step names the same landmark twice', !res.repeat.length, res.repeat.slice(0, 6));
  check('no step contains "undefined"/"null"', !res.bad.length, res.bad.slice(0, 5));

  const adm = await page.evaluate(() => { const r = GSL.app.router.to({ svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }, { from: 'administration-block' }); return r.steps[0]; });
  check('Administration Block -> Clinic: first step is not "Face X ... towards X"', !/Face the Library & Academic Block.*towards the Library & Academic Block/.test(adm), adm);
  await page.context().close();
}

// 3c. Clinic text comes from the route
{
  const page = await freshPage(390, 844);
  await page.click('#btnClinic');
  await page.waitForTimeout(300);
  const sheet = await page.evaluate(() => document.getElementById('info').innerText);
  const steps = await page.evaluate(() => GSL.app.router.measure({ svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }).steps);
  check('Clinic sheet: "How to get there" is the route\'s own steps', steps.every((s) => sheet.includes(s)) && !/Take the path that runs behind/.test(sheet), sheet.slice(0, 300));
  await page.keyboard.press('Escape');       // close the sheet (it hides the Ask button on phones)
  const r = await ask(page, 'where is the clinic');
  check('"where is the clinic" has no hand-written directions that could contradict the route', !/Take the path that runs behind/.test(r.text), r.text);
  await page.context().close();
}

// 3d/e. Card size, Whole map, campus stays in view
for (const width of [390, 1280]) {
  const page = await freshPage(width, width < 700 ? 844 : 900);
  const whole = await page.evaluate(() => { const b = document.querySelector('.whole-map'); const r = b.getBoundingClientRect(); return { vis: !b.hidden && r.width > 0, w: r.width, h: r.height, text: b.textContent.trim() }; });
  check(`${width}px: "Whole map" is visible, labelled and at least 44 px`, whole.vis && whole.w >= 44 && whole.h >= 44 && /Whole map/.test(whole.text), whole);

  await page.evaluate(() => GSL.app.router.to({ svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }));
  await page.waitForTimeout(500);
  const card = await page.evaluate(() => {
    const b = document.getElementById('routeBar'), h = b.querySelector('.r-head');
    return { h: b.getBoundingClientRect().height, vh: innerHeight, headLines: Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight || 20)), stepsClosed: !b.querySelector('.r-steps').open, key: [...document.querySelectorAll('.route-tag')].filter((t) => !t.hidden).map((t) => parseFloat(getComputedStyle(t).fontSize)) };
  });
  check(`${width}px: route card is compact (≤ 40% of the screen, steps collapsed, one-line header)`, card.h <= card.vh * 0.41 && card.stepsClosed && card.headLines <= 1, card);
  check(`${width}px: Start/Destination labels next to the markers, at least 12 px`, card.key.length === 2 && card.key.every((s) => s >= 12), card.key);

  // Any start for the Clinic route keeps the campus in view.
  const views = await page.evaluate(async () => {
    const R = GSL.app.router, bad = [];
    for (const s of R.startChoices()) {
      R.to({ svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }, { from: s.place });
      await new Promise((r) => setTimeout(r, 30));
      const c = document.getElementById('canvas').getBoundingClientRect();
      const img = document.querySelector('.layer img').getBoundingClientRect();
      // The plan image must cover the whole map box (no empty space panned into view).
      if (img.left > c.left + 1 || img.top > c.top + 1 || img.right < c.right - 1 || img.bottom < c.bottom - 1) bad.push(s.name);
    }
    return bad;
  });
  await page.waitForTimeout(500);
  check(`${width}px: the campus stays in view for every start (Clinic route)`, !views.length, views);

  await page.click('.whole-map');
  await page.waitForTimeout(500);
  check(`${width}px: "Whole map" restores the full campus view`, await page.evaluate(() => GSL.app.view.state().s === 1));
  await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2));
  await page.waitForTimeout(450);
  await page.click('#routeBar .route-clear');
  await page.waitForTimeout(500);
  check(`${width}px: closing the route card goes back to the whole map`, await page.evaluate(() => GSL.app.view.state().s === 1));
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 4a. Pins button
{
  const page = await freshPage(1280, 900);
  const read = () => page.evaluate(() => {
    const b = document.getElementById('btnLabels');
    return { text: b.innerText.replace(/\s+/g, ' ').trim(), pressed: b.getAttribute('aria-pressed'), shown: !document.getElementById('pins').classList.contains('off'), bg: getComputedStyle(b).backgroundColor };
  });
  const on = await read();
  await page.click('#btnLabels');
  await page.waitForTimeout(300);           // the colour change is animated
  const off = await read();
  check('Pins button says "Pins On" with aria-pressed=true while pins show', /Pins On/.test(on.text) && on.pressed === 'true' && on.shown, on);
  check('Pins button says "Pins Off" with aria-pressed=false, styled differently, when hidden', /Pins Off/.test(off.text) && off.pressed === 'false' && !off.shown && off.bg !== on.bg, off);
  await page.context().close();
}

// 4b. Clinic and Washrooms sheets
{
  const page = await freshPage(390, 844);
  await page.click('#btnWc');
  await page.waitForTimeout(300);
  const wc = await page.evaluate(() => ({
    title: document.querySelector('#info h2').textContent, items: document.querySelectorAll('#info .svc-list li').length,
    dirs: document.querySelectorAll('#info .svc-list .dir-btn').length, pressed: document.getElementById('btnWc').getAttribute('aria-pressed')
  }));
  check('Washrooms button opens "Washrooms (3)" with Directions on each', wc.title === 'Washrooms (3)' && wc.items === 3 && wc.dirs === 3 && wc.pressed === 'true', wc);
  await page.click('#btnWc');
  check('pressing Washrooms again clears it', await page.evaluate(() => document.getElementById('info').hidden && document.getElementById('svcpins').hidden && document.getElementById('btnWc').getAttribute('aria-pressed') === 'false'));
  await page.click('#btnClinic');
  await page.waitForTimeout(300);
  const cl = await page.evaluate(() => ({ title: document.querySelector('#info h2').textContent, dir: !!document.querySelector('#info .dir-btn') }));
  check('Clinic button opens "Campus Clinic" with Directions', cl.title === 'Campus Clinic' && cl.dir, cl);
  await page.click('#info .close');
  check('Close dismisses the sheet and the highlight', await page.evaluate(() => document.getElementById('info').hidden && document.getElementById('btnClinic').getAttribute('aria-pressed') === 'false'));
  await page.click('#btnWc');
  await page.click('#info .svc-list .dir-btn');
  check('a washroom\'s Directions draws its route', await page.evaluate(() => !!GSL.app.router.current()));
  await page.context().close();
}

// 4c. Overlaps at 390 / 768 / 1280: Ask button, sheets, toolbar buttons, banner (and pins under the Ask button)
for (const width of [390, 768, 1280]) {
  const page = await freshPage(width, width < 700 ? 844 : 900);
  // Show the install banner (the longest text, iPhone's), as a browser offering install would.
  const before = await page.evaluate(() => document.getElementById('canvas').getBoundingClientRect().top + scrollY);
  await page.evaluate(() => { const h = document.getElementById('installHint'); h.innerHTML = '<span>Keep this map on your phone, working without signal: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span><button type="button" class="hint-x">Not now</button>'; h.hidden = false; });
  const after = await page.evaluate(() => document.getElementById('canvas').getBoundingClientRect().top + scrollY);
  const boxes = () => page.evaluate(() => {
    const sel = { ask: '#chatLaunch', chat: '#chatPanel', route: '#routeBar', info: '#info', banner: '#installHint',
      locate: '#btnLocate', pinsBtn: '#btnLabels', browse: '#browseBtn', whole: '.whole-map', clinic: '#btnClinic', wc: '#btnWc' };
    const out = {};
    for (const [k, s] of Object.entries(sel)) {
      const el = document.querySelector(s);
      if (!el || el.hidden || getComputedStyle(el).display === 'none') continue;
      const r = el.getBoundingClientRect();
      // In-page items that scroll under the sticky header are behind it, not overlapping it.
      const fixedOrHeader = el.closest('header') || getComputedStyle(el).position === 'fixed';
      const top = fixedOrHeader ? 0 : document.querySelector('header').getBoundingClientRect().bottom;
      const t = Math.max(r.top, top), b = Math.min(r.bottom, innerHeight);
      if (r.width < 1 || b <= t) continue;
      out[k] = { l: r.left, t, r: r.right, b };
    }
    const ask = out.ask;
    const pinsUnder = ask ? [...document.querySelectorAll('#pins .pin')].filter((p) => {
      const r = p.querySelector('.arrow').getBoundingClientRect();
      return r.width && r.left < ask.r && r.right > ask.l && r.top < ask.b && r.bottom > ask.t;
    }).map((p) => p.dataset.id) : [];
    return { out, pinsUnder };
  });
  const overlapsOf = (o) => {
    const k = Object.keys(o), bad = [];
    for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
      const p = o[k[i]], q = o[k[j]];
      if (Math.min(p.r, q.r) - Math.max(p.l, q.l) > 1 && Math.min(p.b, q.b) - Math.max(p.t, q.t) > 1) bad.push(`${k[i]}×${k[j]}`);
    }
    return bad;
  };
  const scenes = [];
  const rec = async (name) => { const b = await boxes(); scenes.push({ name, bad: overlapsOf(b.out), pins: b.pinsUnder }); };
  await rec('load, banner showing');
  await page.click('#btnWc'); await page.waitForTimeout(300); await rec('washrooms sheet');
  await page.click('#btnWc');
  await ask(page, 'from the Dome to the canteen'); await page.waitForTimeout(300); await rec('route answer');
  if (await page.locator('#chatPanel').isVisible()) await page.click('#chatPanel .chat-close');
  await page.waitForTimeout(300); await rec('route card');
  for (const s of scenes) check(`${width}px · ${s.name}: no overlaps between Ask, sheets, toolbar and banner`, !s.bad.length, s.bad);
  check(`${width}px: the Ask button covers no pin on first load`, !scenes[0].pins.length, scenes[0].pins);
  check(`${width}px: the banner doesn't push the map down`, Math.abs(after - before) < 1, { before, after });
  await page.context().close();
}

// 4d. Left/right wording uses one stated viewpoint
{
  const page = await freshPage(1280, 900);
  const odd = await page.evaluate(() => {
    const texts = [];
    Object.values(GSL.campus.places).forEach((p) => { texts.push(p.desc); (p.rooms || []).forEach((r) => texts.push(r)); });
    Object.values(GSL.campus.services).forEach((s) => s.points.forEach((p) => texts.push(p.where)));
    ((GSL.campus.groups.food || {}).members || []).forEach((m) => texts.push(m.about));
    return texts.filter((t) => /\b(left|right|top|bottom)\b/i.test(t) && !/on the map/i.test(t));
  });
  check('every left/right/top/bottom in the data says it is as seen on the map', !odd.length, odd);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// No "undefined" / "null" anywhere after exercising every control
{
  const page = await freshPage(390, 844);
  const seen = [];
  const scan = async (where) => {
    const t = await page.evaluate(() => document.body.innerText);
    const m = t.match(/.{0,40}\b(undefined|null|NaN)\b.{0,40}/);
    if (m) seen.push(`${where}: …${m[0]}…`);
  };
  const quiet = (p) => p.catch(() => {});
  await scan('load');
  for (const id of ['#btnLabels', '#btnLabels', '#btnClinic', '#btnClinic', '#btnWc', '#btnWc']) { await quiet(page.click(id, { timeout: 2000 })); await scan(id); }
  await page.click('#browseBtn'); await scan('list');
  const n = await page.locator('#list button[data-id]').count();
  for (let i = 0; i < n; i++) {
    if (!(await page.locator('#browsePanel').isVisible())) await page.click('#browseBtn');
    await page.locator('#list button[data-id]').nth(i).click();
    await page.waitForTimeout(150); await scan(`list item ${i}`);
    if (await page.locator('#info .dir-btn').count()) { await page.click('#info .dir-btn'); await page.waitForTimeout(150); await scan(`directions ${i}`); }
    await page.keyboard.press('Escape');
  }
  await quiet(page.click('#routeBar .r-steps summary', { timeout: 2000 })); await scan('steps open');
  await quiet(page.click('#routeBar .r-stepfree', { timeout: 2000 })); await scan('step-free');
  const opts = await page.locator('#routeBar .r-from-pick option').count();
  for (let i = 0; i < opts; i++) {
    if (!(await page.locator('#routeBar .r-from-pick').count())) break;
    await page.selectOption('#routeBar .r-from-pick', { index: i }); await scan(`from ${i}`);
  }
  await quiet(page.click('.whole-map', { timeout: 2000 })); await scan('whole map');
  await quiet(page.click('#routeBar .route-clear', { timeout: 2000 }));
  for (const q of ['hi', 'help', 'where am i', 'nearest washroom', 'I use a wheelchair', 'the library', 'someone fainted', 'when does the canteen open',
    'phone number of the registry', 'lunch', 'restricted building', 'asdf qwerty', 'from the dome', 'how far is it', 'thanks']) {
    await ask(page, q); await scan(`chat: ${q}`);
  }
  for (let i = 0; i < 8; i++) {
    const btn = page.locator('.chat-msg.bot .chat-act').nth(i);
    if (!(await btn.count())) break;
    if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek');
    await quiet(btn.click({ timeout: 2000 })); await scan(`chat button ${i}`);
  }
  await quiet(page.click('#btnLocate', { timeout: 2000 })); await page.waitForTimeout(400); await scan('my location');
  check('no visible "undefined", "null" or "NaN" after exercising every control', !seen.length, seen.slice(0, 6));
  check('no page errors while exercising every control', !page.errors.filter((e) => !/geolocation|Permission/i.test(e)).length, page.errors);
  await page.context().close();
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
