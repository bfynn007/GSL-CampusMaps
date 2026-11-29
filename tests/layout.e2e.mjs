// Layout: a big map on tablet and desktop, details beside or below it (never on
// top of it), no overlaps, readable non-colliding labels, routes framed in view.
//
//   cd tests && node layout.e2e.mjs        (also part of npm test)
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();

// Everything we compare, in viewport coordinates, clipped to what is on screen.
async function snapshot(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      if (!el || el.hidden) return null;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const header = document.querySelector('header').getBoundingClientRect();
    const tools = document.getElementById('mapTools').getBoundingClientRect();
    const canvas = document.getElementById('canvas').getBoundingClientRect();
    // The part of the map a person can see: inside the map box, below the header and the (sticky) controls.
    const band = { l: canvas.left, r: canvas.right, t: Math.max(canvas.top, header.bottom, tools.bottom), b: Math.min(canvas.bottom, innerHeight) };
    const box = (r) => r && { l: r.left, r: r.right, t: r.top, b: r.bottom };
    const onScreen = (b) => b && b.b > 0 && b.t < innerHeight;
    const named = {
      ask: '#chatLaunch', locate: '#btnLocate', pinsBtn: '#btnLabels', browse: '#browseBtn',
      clinic: '#btnClinic', wc: '#btnWc',
      info: '#info', route: '#routeBar', chat: '#chatPanel', status: '#locStatus'
    };
    const items = {};
    for (const [k, s] of Object.entries(named)) {
      const b = box(vis(document.querySelector(s)));
      if (onScreen(b)) items[k] = b;
    }
    // Pins whose arrow is in the visible band of the map.
    const pins = [...document.querySelectorAll('#pins .pin, #svcpins .pin')].map((p) => {
      const a = vis(p.querySelector('.arrow'));
      if (!a || getComputedStyle(p).display === 'none') return null;
      const b = box(a);
      return b.t >= band.t && b.b <= band.b && b.l >= band.l && b.r <= band.r ? { id: p.dataset.id, ...b } : null;
    }).filter(Boolean);
    const main = document.querySelector('.map-layout').getBoundingClientRect();
    return {
      items, pins, band, canvas: box(canvas), stage: box(document.querySelector('.stage').getBoundingClientRect()),
      column: main.width - (parseFloat(getComputedStyle(document.querySelector('.map-layout')).paddingLeft) || 0),
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth, innerH: innerHeight
    };
  });
}
const overlap = (p, q) => Math.max(0, Math.min(p.r, q.r) - Math.max(p.l, q.l)) * Math.max(0, Math.min(p.b, q.b) - Math.max(p.t, q.t));
const area = (p) => Math.max(0, p.r - p.l) * Math.max(0, p.b - p.t);

for (const height of [648, 900]) {
  for (const width of [390, 768, 1024, 1280, 1600]) {
    const tag = `${width}x${height}`;
    const phone = width < 721;
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${BASE}/makola-campus-map.html`);
    await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
    await page.waitForTimeout(300);

    // --- size
    const s0 = await snapshot(page);
    const mapW = s0.canvas.r - s0.canvas.l;
    const stageW = s0.stage.r - s0.stage.l;
    if (width <= 768) check(`${tag}: map card fills at least 90% of the content column`, stageW >= 0.9 * s0.column, { stageW, column: s0.column });
    if (width === 1024) check(`${tag}: map at least 560 px wide`, mapW >= 560, mapW);
    if (width >= 1280) check(`${tag}: map at least 640 px wide`, mapW >= 640, mapW);
    check(`${tag}: map never narrower than 420 px (or 90% of a narrower column)`, mapW >= Math.min(420, 0.9 * s0.column - 22), mapW);
    check(`${tag}: no horizontal scrolling`, s0.scrollW <= s0.innerW, { scrollW: s0.scrollW, innerW: s0.innerW });

    // --- overlaps, in several states
    const scenes = [];
    const record = async (name) => scenes.push({ name, s: await snapshot(page) });
    await record('load');
    // Clicked as a person would, without the test scrolling anything into view first.
    const y0 = await page.evaluate(() => scrollY);
    await page.evaluate(() => document.getElementById('btnWc').click()); await page.waitForTimeout(350); await record('washrooms list');
    scenes[scenes.length - 1].scrolled = (await page.evaluate(() => scrollY)) !== y0;
    scenes[scenes.length - 1].anchor = 'wc-main';
    await page.evaluate(() => document.getElementById('btnWc').click()); await page.waitForTimeout(150);
    await page.evaluate(() => { GSL.app.view.reset(); });
    await page.waitForTimeout(450);
    const y1 = await page.evaluate(() => scrollY);
    await page.evaluate(() => document.querySelector('.pin[data-id="the-dome"]').click()); await page.waitForTimeout(350); await record('place card');
    scenes[scenes.length - 1].scrolled = (await page.evaluate(() => scrollY)) !== y1;
    scenes[scenes.length - 1].anchor = 'the-dome';
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    await page.evaluate(() => GSL.app.router.to({ place: 'canteen' }, { from: 'services-block' }));
    await page.waitForTimeout(800); await record('route card');

    for (const { name, s, scrolled, anchor } of scenes) {
      const keys = Object.keys(s.items), bad = [];
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
        if (overlap(s.items[keys[i]], s.items[keys[j]]) > 1) bad.push(`${keys[i]}×${keys[j]}`);
      }
      // Controls and (on tablet/desktop) the directions card must not sit on a pin. The place card and the
      // Clinic/Washrooms lists are pop-ups over the map by design (bottom sheets on phones): checked below.
      const covering = Object.keys(s.items).filter((k) => k !== 'info' && (!phone || !['route', 'chat', 'status'].includes(k)));
      if (!phone || name === 'load') {
        s.pins.forEach((p) => covering.forEach((k) => { if (overlap(s.items[k], p) > 1) bad.push(`${k}×pin:${p.id}`); }));
      }
      check(`${tag} · ${name}: no overlaps between Ask, toolbar, map controls, sheets and pins`, !bad.length, bad);
      if (!phone && name === 'route card') {
        const cover = ['route', 'chat'].reduce((sum, k) => sum + (s.items[k] ? overlap(s.items[k], s.canvas) : 0), 0) / area(s.canvas);
        check(`${tag} · ${name}: the directions card covers at most 15% of the map (${Math.round(cover * 100)}%)`, cover <= 0.15, cover);
      }
      if (anchor) {
        const card = s.items.info, pin = s.pins.find((p) => p.id === anchor) || null;
        check(`${tag} · ${name}: opens without scrolling the page`, !scrolled);
        if (!phone) {
          const inBand = card && card.t >= s.band.t - 1 && card.b <= s.band.b + 1 && card.l >= s.band.l - 1 && card.r <= s.band.r + 1;
          check(`${tag} · ${name}: pops up beside its pin, inside the visible map, not covering the pin`,
            inBand && (!pin || overlap(card, pin) <= 1), { card, band: s.band, pin });
        } else {
          check(`${tag} · ${name}: phones show a bottom sheet on screen`, card && card.b >= s.innerH - 1 && card.t < s.innerH, card);
        }
      }
    }

    // --- the route is framed inside the visible map
    const fit = await page.evaluate(() => {
      const header = document.querySelector('header').getBoundingClientRect(), tools = document.getElementById('mapTools').getBoundingClientRect();
      const c = document.getElementById('canvas').getBoundingClientRect();
      const band = { l: c.left, r: c.right, t: Math.max(c.top, header.bottom, tools.bottom), b: Math.min(c.bottom, innerHeight) };
      const parts = ['.route-line .start-mark', '.route-line .end-mark', '.route-line .path'].map((s) => document.querySelector(s).getBoundingClientRect());
      const out = parts.filter((r) => r.left < band.l - 1 || r.right > band.r + 1 || r.top < band.t - 1 || r.bottom > band.b + 1)
        .map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]);
      return { out, band: [band.l, band.t, band.r, band.b].map(Math.round) };
    });
    check(`${tag}: Services Block -> Canteen route fits inside the visible map`, !fit.out.length, fit);

    // --- labels: no name over another name or another pin (tablet sizes and up)
    if (width === 1024 || width === 1280) {
      await page.evaluate(() => { GSL.app.router.clear(); GSL.app.view.reset(); });
      await page.waitForTimeout(600);
      const labels = await page.evaluate(() => {
        const canvas = document.getElementById('canvas');
        canvas.classList.add('measuring');
        const pins = [...document.querySelectorAll('#pins .pin')].filter((p) => getComputedStyle(p).display !== 'none');
        const chips = pins.map((p) => {
          const c = p.querySelector('.chip'), cs = getComputedStyle(c);
          if (cs.display === 'none' || cs.visibility === 'hidden') return null;
          const r = c.getBoundingClientRect();
          return { id: p.dataset.id, l: r.left, r: r.right, t: r.top, b: r.bottom, font: parseFloat(cs.fontSize) };
        }).filter(Boolean);
        const arrows = pins.map((p) => { const r = p.querySelector('.arrow').getBoundingClientRect(); return { id: p.dataset.id, l: r.left, r: r.right, t: r.top, b: r.bottom }; });
        canvas.classList.remove('measuring');
        const hit = (a, b) => a.l < b.r - 0.5 && a.r > b.l + 0.5 && a.t < b.b - 0.5 && a.b > b.t + 0.5;
        const bad = [];
        chips.forEach((a, i) => {
          chips.slice(i + 1).forEach((b) => { if (hit(a, b)) bad.push(`${a.id} name × ${b.id} name`); });
          arrows.forEach((b) => { if (b.id !== a.id && hit(a, b)) bad.push(`${a.id} name × ${b.id} pin`); });
        });
        const hidden = pins.filter((p) => p.classList.contains('chip-hidden')).map((p) => p.dataset.id);
        return { bad, shown: chips.length, hidden, font: chips[0] && chips[0].font };
      });
      check(`${tag}: no name overlaps another name or pin (${labels.shown} shown, hidden until hover/tap: ${labels.hidden.join(', ') || 'none'})`, !labels.bad.length, labels.bad);
      check(`${tag}: names grow with the map (${labels.font}px)`, labels.font > 11.5, labels.font);
      const hits = await page.evaluate(() => [...document.querySelectorAll('#pins .pin')].map((p) => {
        const s = getComputedStyle(p, '::before'); return [parseFloat(s.width), parseFloat(s.height)];
      }).filter(([w, h]) => w < 44 || h < 44));
      check(`${tag}: pin tap targets stay at least 44 x 44 px`, !hits.length, hits);
    }

    // --- the controls stay reachable while scrolling, and a double-click resets the view
    if (!phone) {
      await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2));
      await page.waitForTimeout(450);
      await page.evaluate(() => window.scrollTo(0, 400));
      await page.waitForTimeout(150);
      const sticky = await page.evaluate(() => {
        const h = document.querySelector('header').getBoundingClientRect(), w = document.getElementById('btnClinic').getBoundingClientRect();
        return { header: h.top, whole: [w.top, w.bottom], inView: w.top >= h.bottom - 1 && w.bottom <= innerHeight };
      });
      check(`${tag}: header and map controls stay in view while the map scrolls`, sticky.header === 0 && sticky.inView, sticky);
      const c = await page.locator('#canvas').boundingBox();
      await page.mouse.dblclick(c.x + 8, Math.max(c.y + 8, 200));
      await page.waitForTimeout(450);
      check(`${tag}: a double-click on the map restores the full view`, await page.evaluate(() => GSL.app.view.state().s === 1));
    }
    check(`${tag}: no console errors`, !errors.length, errors);
    await page.close();
  }
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
