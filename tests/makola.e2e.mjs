// Browser tests for the Makola map (makola-campus-map.html).
//
//   cd tests && npm install && npm test
//
// Needs the site served locally (default http://127.0.0.1:8088; set BASE to
// change it), e.g. `python -m http.server 8088` from the repo root, or the
// Docker image from the README. Uses Playwright's Chromium.
//
// Plain Node + Playwright, no test runner: each check prints PASS or FAIL and
// the process exits non-zero if anything failed.
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const URL = `${BASE}/makola-campus-map.html`;
const FALLBACK = 'Sorry, I can only help with places on campus';

let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();

async function freshPage(width = 390, height = 844) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  return page;
}

/** Type a question into the assistant (opening it if needed) and return the last reply. */
async function ask(page, text) {
  if (await page.locator('#chatLaunch').isVisible()) await page.click('#chatLaunch');
  if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek');
  await page.fill('#chatPanel input', text);
  await page.press('#chatPanel input', 'Enter');
  return page.evaluate(() => {
    const all = document.querySelectorAll('.chat-msg.bot');
    const last = all[all.length - 1];
    return { text: last.innerText.replace(/\s+/g, ' ').trim(), cls: last.className };
  });
}

// ---------------------------------------------------------------------------
// 1. Assistant: the nine A-level inputs
{
  const page = await freshPage(1280, 900);
  for (const q of ['what is the weather today', 'Mepaakyɛw, ɛhe na mɛtua sika?', 'asdfgh']) {
    const r = await ask(page, q);
    check(`falls back: "${q}"`, r.text.startsWith(FALLBACK) && (await page.locator('.chat-msg.bot:last-child .chat-chips button').count()) > 0, r.text);
  }
  const expect = {
    'wher is the toilet': /washroom/i,
    'where do I pay fees': /Finance Unit/,
    'registrar': /Registry/,
    'bookshop': /Bookshop/,
    'where is the library': /Library/
  };
  for (const [q, re] of Object.entries(expect)) {
    const r = await ask(page, q);
    check(`understands: "${q}"`, !r.text.includes(FALLBACK) && re.test(r.text), r.text);
  }
  check('no page errors (assistant)', !page.errors.length, page.errors);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 2. "from the Dome to the canteen" sets both ends; card and chat show the Dome
{
  const page = await freshPage(390, 844);
  const r = await ask(page, 'from the Dome to the canteen');
  const card = await page.evaluate(() => {
    const bar = document.getElementById('routeBar');
    const sel = bar.querySelector('.r-from-pick');
    return {
      hidden: bar.hidden, from: sel ? sel.options[sel.selectedIndex].text : null,
      flag: !!bar.querySelector('.r-src'), head: bar.querySelector('.r-head') && bar.querySelector('.r-head').innerText,
      drawn: !!GSL.app.router.current()
    };
  });
  check('Dome → canteen: chat names the Dome as the start', /from The Dome/.test(r.text), r.text);
  check('Dome → canteen: card From is The Dome, marked "from your message"', card.from === 'The Dome' && card.flag, card);
  check('Dome → canteen: route to the Canteen is drawn', card.drawn && /Canteen/.test(card.head || ''), card);

  const r2 = await ask(page, 'how do I get to the canteen from the library');
  const from2 = await page.evaluate(() => { const s = document.querySelector('#routeBar .r-from-pick'); return s && s.options[s.selectedIndex].text; });
  check('"to X from Y" sets the library as start', /Library & Academic Block/.test(r2.text) && from2 === 'Library & Academic Block', { reply: r2.text, from: from2 });

  // Clearing the route resets From.
  await page.evaluate(() => GSL.app.router.clear());
  const r3 = await ask(page, 'take me to the dome');
  check('after clearing, From is back to the Main Entrance and the reply says so', /from the Main Entrance/.test(r3.text), r3.text);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 3 + 4. Every pair: totals add up; Step-free is honest
{
  const page = await freshPage(1280, 900);
  const res = await page.evaluate(() => {
    const R = GSL.app.router, C = GSL.campus;
    const dests = [];
    Object.keys(C.places).forEach((id) => {
      dests.push({ place: id });
      (C.places[id].rooms || []).forEach((room) => dests.push({ place: id, room }));
    });
    Object.values(C.services).forEach((s) => s.points.forEach((p) => dests.push({ svc: p.key, parent: p.parent, label: p.name })));
    dests.push({ nearestOf: 'washroom', label: 'Nearest washroom' });
    const out = { pairs: 0, sumBad: [], cardBad: [], sfBad: [], sfOk: 0, sfNo: 0 };
    for (const sf of [false, true]) {
      for (const s of R.startChoices()) {
        for (const d of dests) {
          R.clear(); R.setStepFree(sf);
          const r = R.to(d, { from: s.place });
          const bar = document.getElementById('routeBar');
          if (r.ok && !r.arrived) {
            out.pairs++;
            const sum = r.stepMetres.reduce((a, x) => a + x, 0);
            if (r.stepMetres.length && sum !== r.metres) out.sumBad.push([s.name, JSON.stringify(d), sum, r.metres]);
            const meta = bar.querySelector('.r-meta');
            if (meta && !meta.textContent.startsWith(r.metres + ' m')) out.cardBad.push([s.name, JSON.stringify(d), meta.textContent, r.metres]);
            if (sf) {
              const line = document.querySelector('.route-line');
              const current = R.current();
              const exit = C.routes.nodes[current.ids[0]];
              if (exit.stepFree !== true || !current.stepFree || !/Route with no stairs/.test(bar.textContent) || line.style.display === 'none') out.sfBad.push(['ok-but', s.name, JSON.stringify(d)]);
              else out.sfOk++;
            }
          } else if (sf && ['steps', 'unknown', 'no-exit'].includes(r.kind)) {
            const line = document.querySelector('.route-line');
            if (!/No route (confirmed free of stairs|without stairs)/.test(bar.textContent) || line.style.display !== 'none') out.sfBad.push(['no-but', s.name, JSON.stringify(d), bar.textContent.slice(0, 80)]);
            else out.sfNo++;
          }
        }
      }
    }
    R.clear(); R.setStepFree(false);
    return out;
  });
  check(`step total = sum of steps for every pair (${res.pairs} routes)`, !res.sumBad.length, res.sumBad.slice(0, 5));
  check('card total shows the same number', !res.cardBad.length, res.cardBad.slice(0, 5));
  check(`Step-free: a confirmed route (${res.sfOk}) or an explicit "no confirmed step-free route" with nothing drawn (${res.sfNo})`, !res.sfBad.length && res.sfOk > 0 && res.sfNo > 0, res.sfBad.slice(0, 5));

  const exitCheck = await page.evaluate(() => {
    const router = GSL.app.router;
    const result = router.to({ place: 'the-dome' }, { from: 'services-block', stepFree: true });
    return { ...result, drawn: !!router.current() };
  });
  check('No stairs from the Services Block explains the unconfirmed route and draws nothing',
    exitCheck.kind === 'no-exit' && /from the Services Block/.test(exitCheck.text) && !exitCheck.drawn, exitCheck);
  await page.click('.r-with-steps');
  check('choosing the regular route leaves from the Services Block with No stairs off',
    await page.evaluate(() => {
      const route = GSL.app.router.current();
      return route && route.ids[0] === 'svc-door' && !route.stepFree;
    }));
  await page.evaluate(() => GSL.app.router.clear());

  // Step-free through the assistant: the library is reachable by the ramp; the Main Washroom is not.
  const a = await ask(page, 'wheelchair route from the main entrance to the library');
  check('wheelchair → library: step-free route via the Disability Access Path', /Route with no stairs/.test(a.text) &&
    await page.evaluate(() => /Disability Access Path/.test(document.getElementById('routeBar').textContent)), a.text);
  await page.evaluate(() => GSL.app.router.clear());
  const b = await ask(page, 'I use a wheelchair, take me to the procurement unit');
  check('wheelchair → procurement: says there is no step-free route, draws nothing', /no route (confirmed free of stairs|without stairs)/i.test(b.text) &&
    await page.evaluate(() => document.querySelector('.route-line').style.display === 'none'), b.text);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 5. Speak directions is off on first load
{
  const page = await freshPage(390, 844);
  await page.evaluate(() => GSL.app.router.to({ place: 'canteen' }));
  const v = await page.evaluate(() => {
    const box = document.querySelector('#routeBar .r-voice');
    let stored = null; try { stored = localStorage.getItem('gsl-voice-guide'); } catch (e) { /* none */ }
    return { present: !!box, checked: box ? box.checked : null, stored, canSpeak: !!(GSL.voice && GSL.voice.canSpeak) };
  });
  check('Speak directions is off on first load', v.stored === null && (!v.present || v.checked === false), v);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 6. Layout: no two sheets overlap, the Ask button never sits on a sheet, no sideways scroll
async function boxes(page) {
  return page.evaluate(() => {
    const pick = { chat: '#chatPanel', route: '#routeBar', info: '#info', ask: '#chatLaunch' };
    const out = {};
    for (const [k, sel] of Object.entries(pick)) {
      const el = document.querySelector(sel);
      if (!el || el.hidden) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      // Only what is on screen can cover something.
      const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight);
      if (bottom <= top) continue;
      out[k] = { l: r.left, t: top, r: r.right, b: bottom };
    }
    return { out, scrollW: document.documentElement.scrollWidth, innerW: innerWidth };
  });
}
function overlaps(b) {
  const keys = Object.keys(b), bad = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const p = b[keys[i]], q = b[keys[j]];
    const w = Math.min(p.r, q.r) - Math.max(p.l, q.l), h = Math.min(p.b, q.b) - Math.max(p.t, q.t);
    if (w > 1 && h > 1) bad.push(`${keys[i]}×${keys[j]}`);
  }
  return bad;
}
for (const width of [360, 390, 768, 1280]) {
  const page = await freshPage(width, width < 721 ? 780 : 900);
  const scenes = [];
  const record = async (name) => { const b = await boxes(page); scenes.push({ name, bad: overlaps(b.out), wide: b.scrollW > b.innerW + 1, seen: Object.keys(b.out) }); };
  await record('first load');
  await ask(page, 'from the Dome to the canteen');
  await record('route answer (assistant small)');
  if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek');
  await record('assistant open with a route');
  await page.click('#chatPanel .chat-close');
  await record('assistant closed, route showing');
  await page.locator('.pin[data-id="southern-student-services"]').click({ force: true });
  await page.waitForTimeout(400);
  await record('place card open with a route');
  await page.click('#chatLaunch').catch(() => {});
  await record('assistant opened from place card');
  await page.keyboard.press('Escape');
  for (const s of scenes) {
    check(`${width}px · ${s.name}: no overlap, no sideways scroll`, !s.bad.length && !s.wide, { overlap: s.bad, sideways: s.wide, visible: s.seen });
  }
  await page.context().close();
}

// ---------------------------------------------------------------------------
// 7. Emergency: the Clinic route is drawn at once, and the reply matches it
{
  const page = await freshPage(390, 844);
  const r = await ask(page, 'someone fainted, help');
  const st = await page.evaluate(() => {
    const cur = GSL.app.router.current();
    const steps = [...document.querySelectorAll('#routeBar .r-steps li')].map((li) => li.textContent);
    const chatSteps = [...document.querySelectorAll('.chat-msg.bot:last-child .chat-steps li')].map((li) => li.textContent);
    return { door: cur && cur.door, urgent: document.querySelector('.route-line').classList.contains('urgent'), steps, chatSteps };
  });
  check('emergency: Clinic route drawn immediately', st.door === 'clinic-door' && st.urgent, st);
  check('emergency: get help first, then show the Clinic route if safe to walk',
    /^Get help straight away/.test(r.text) && /If it is safe to walk, follow the route to the Campus Clinic/.test(r.text) && /urgent/.test(r.cls), r);
  check('emergency: written steps are the drawn route\'s steps', st.steps.length > 0 && JSON.stringify(st.steps) === JSON.stringify(st.chatSteps), st);
  const fire = await ask(page, 'there is a fire');
  check('fire: contact emergency services and clear the Clinic route',
    /Contact emergency services/.test(fire.text) && !fire.text.includes('Clinic') && await page.evaluate(() => !GSL.app.router.current()), fire);
  await page.context().close();
}

// ---------------------------------------------------------------------------
// Data hygiene, accessibility and interaction extras
{
  const page = await freshPage(390, 844);
  await page.click('#browseBtn');
  const list = await page.evaluate(() => [...document.querySelectorAll('#list b')].map((b) => b.textContent));
  check('staff-only Restricted Access Building is not in the search list', !list.includes('Restricted Access Building'), list);
  check('"Car Park" is now "Forecourt Car Park"', list.includes('Forecourt Car Park') && !list.includes('Car Park'), list);
  await page.click('#list button[data-id="library-block"]');
  await page.waitForTimeout(500);
  const z = await page.evaluate(() => ({ s: GSL.app.view.state().s, card: !document.getElementById('info').hidden }));
  check('picking from the list zooms onto the place and opens its card', z.s > 1 && z.card, z);
  await page.keyboard.press('Escape');
  check('Escape closes the place card', await page.evaluate(() => document.getElementById('info').hidden));

  await page.evaluate(() => GSL.app.view.reset());
  await page.waitForTimeout(450);
  const hzPin = page.locator('.pin[data-id="refuse-collection"]');
  const hzBox = await hzPin.boundingBox();
  await page.mouse.move(2, 2);          // no hover label left over a neighbouring pin
  await hzPin.click({ force: true, position: { x: hzBox.width / 2, y: 8 } });   // the top of its arrow: the car park pin overlaps the bottom at phone scale
  const hz = await page.evaluate(() => ({ dir: !!document.querySelector('#info .dir-btn'), warn: !!document.querySelector('#info .fact.warn'), name: document.querySelector('#info') && document.querySelector('#info').innerText }));
  check('Refuse Collection Point: no student access, no Directions button', !hz.dir && hz.warn && /Refuse Collection Point/.test(hz.name), hz);
  await page.keyboard.press('Escape');

  const r = await ask(page, 'take me to the restricted access building');
  check('restricted place is refused inside the chat', /students don.t have access/i.test(r.text) && await page.evaluate(() => document.getElementById('routeBar').hidden), r.text);

  const pins = await page.evaluate(() => [...document.querySelectorAll('#pins .pin')].map((p) => {
    const s = getComputedStyle(p, '::before');
    return [p.dataset.id, parseFloat(s.width), parseFloat(s.height)];
  }).filter((x) => x[1] < 44 || x[2] < 44));
  check('every pin has a tap target of at least 44 × 44 px', !pins.length, pins);

  const pinsBtn = await page.evaluate(() => { const b = document.getElementById('btnLabels'); return { title: b.title, pressed: b.getAttribute('aria-pressed'), state: b.querySelector('.state').textContent }; });
  check('Pins button: tooltip matches, on/off is shown', /pins/i.test(pinsBtn.title) && pinsBtn.pressed === 'true' && pinsBtn.state === 'On', pinsBtn);

  const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, input, select, a[href], summary')].filter((el) => {
    if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return false;
    const name = el.getAttribute('aria-label') || (el.labels && el.labels[0] && el.labels[0].textContent) || el.textContent || el.getAttribute('title') || el.placeholder;
    return !String(name || '').trim();
  }).map((el) => el.outerHTML.slice(0, 80)));
  check('every visible control has an accessible name', !unnamed.length, unnamed);

  const small = await page.evaluate(() => [...document.querySelectorAll('button, input, select, a[href], summary')].filter((el) => {
    if (!el.offsetParent) return false;
    if (el.closest('.pin') || el.closest('#list') || el.closest('p, li')) return false;     // pins: own hit area; inline links
    const r = el.getBoundingClientRect();
    return r.width > 0 && (r.width < 24 || r.height < 24);
  }).map((el) => el.outerHTML.slice(0, 60)));
  check('controls are at least 24 × 24 px (WCAG 2.2 AA)', !small.length, small);

  check('chat log announces new messages (aria-live)', await page.evaluate(() => document.querySelector('.chat-log').getAttribute('aria-live') === 'polite'));
  check('no page errors (extras)', !page.errors.length, page.errors);
  await page.context().close();
}

// Accessibility: focus is trapped in sheets and given back, Escape closes, contrast meets AA
{
  const page = await freshPage(390, 844);
  // Place card: Tab stays inside, Escape closes and focus goes back to the pin.
  await page.focus('.pin[data-id="canteen"]');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const inside = [];
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Tab'); inside.push(await page.evaluate(() => !!document.activeElement.closest('#info'))); }
  check('place card traps Tab focus', inside.every(Boolean), inside);
  await page.keyboard.press('Escape');
  check('Escape closes the place card and focus returns to its pin', await page.evaluate(() =>
    document.getElementById('info').hidden && document.activeElement && document.activeElement.dataset.id === 'canteen'));

  // Assistant: open traps focus (phones), Escape closes and focus returns to the Ask button.
  await page.click('#chatLaunch');
  const trapped = [];
  for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); trapped.push(await page.evaluate(() => !!document.activeElement.closest('#chatPanel'))); }
  check('assistant sheet traps Tab focus on phones', trapped.every(Boolean), trapped);
  await page.keyboard.press('Escape');
  check('Escape closes the assistant and focus returns to the Ask button', await page.evaluate(() =>
    document.getElementById('chatPanel').hidden && document.activeElement.id === 'chatLaunch'));

  // A new route is announced once, briefly.
  await page.evaluate(() => GSL.app.router.to({ place: 'the-dome' }));
  check('a new route is announced in a live region', /Directions to The Dome: \d+ metres/.test(await page.textContent('#routeLive')));

  const { lowContrast } = await import('./contrast.mjs');
  const found = new Set();
  const scan = async () => { await page.waitForTimeout(400); (await lowContrast(page)).forEach((x) => found.add(x)); };
  await scan();
  await ask(page, 'someone fainted'); if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek'); await scan();
  await ask(page, 'nearest washroom'); if (await page.locator('#chatPanel.min').count()) await page.click('#chatPanel .chat-peek'); await scan();
  await page.click('#chatPanel .chat-close'); await scan();
  await page.click('#browseBtn'); await scan(); await page.keyboard.press('Escape');
  await page.evaluate(() => GSL.app.router.setStepFree(true)); await page.evaluate(() => GSL.app.router.to({ place: 'services-block' })); await scan();
  check('text contrast meets WCAG AA in the states checked', !found.size, [...found]);
  await page.context().close();
}

// No GPS (school, 2026-12-07): the campus is too small for phone GPS, so the map never asks for it.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude: 5.5466725, longitude: -0.2057953, accuracy: 5 }, permissions: ['geolocation'] });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__geoCalls = 0;
    const g = navigator.geolocation;
    for (const k of ['getCurrentPosition', 'watchPosition']) { const f = g[k].bind(g); g[k] = (...a) => { window.__geoCalls++; return f(...a); }; }
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.GSL && GSL.app);
  await page.evaluate(() => GSL.app.router.to({ place: 'canteen' }));
  const st = await page.evaluate(() => ({
    button: !!document.getElementById('btnLocate'), status: !!document.getElementById('locStatus'), locate: !!GSL.locate,
    calls: window.__geoCalls, from: !!document.querySelector('#routeBar .r-from-pick'),
    dashes: getComputedStyle(document.querySelector('.route-line .path')).animationName
  }));
  check('no My location button, no location status line, no locate module', !st.button && !st.status && !st.locate, st);
  check('the page never asks the browser for a position', st.calls === 0, st);
  check('directions still start from the From picker, with the flowing dashed line', st.from && st.dashes === 'route-flow', st);
  const r = await ask(page, 'where am i');
  check('"where am I" explains the map does not use GPS and how to set the start', /doesn.t use your phone.s location/i.test(r.text) && /I.m at the Canteen/.test(r.text), r.text.slice(0, 200));
  // Nothing suggests the map knows where the student is: no "nearest", "closest to you" or "Where am I?" prompts.
  const words = await page.evaluate(() => {
    const chat = document.getElementById('chatPanel').innerText;
    const rows = GSL.app.finder.query('toilet');
    return { chat, rows: rows && rows.slice(0, 3).map((x) => x.label + ' / ' + (x.sub || '')) };
  });
  check('assistant greeting and chips never say "nearest", "closest" or "Where am I?"', !/nearest|closest|where am i\?/i.test(words.chat), words.chat.slice(0, 400));
  check('search "toilet": "All washrooms", not "closest to where you are"', words.rows.some((x) => /^All washrooms/.test(x)) && !words.rows.some((x) => /closest|nearest/i.test(x)), words.rows);
  await context.close();
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
