// A "Whole map" button, no hint lines, and a view that can never be stranded:
// "Whole map", closing a route, card or sheet returns to the whole campus, and panning keeps
// the campus in view.
//
//   cd tests && node removals.e2e.mjs      (also part of npm test)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();
mkdirSync('output/removals-after', { recursive: true });

async function open(width, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.goto(`${BASE}/makola-campus-map.html`);
  await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  await page.waitForTimeout(300);
  return page;
}
// The view, as the layer's transform plus the zoom state.
const viewOf = (page) => page.evaluate(() => ({ transform: document.querySelector('.layer').style.transform, ...GSL.app.view.state() }));
const settle = (page) => page.waitForTimeout(550);

/**
 * How much of the campus is in view: the share of the campus outline's area
 * inside the visible map, or (zoomed in, when the campus is bigger than the
 * view) the share of the view that is campus, whichever is larger. Measured
 * from the layer's on-screen box, independently of makola-map.js.
 */
const campusShare = (page) => page.evaluate(() => {
  const poly = GSL.geo.outline.map((ll) => GSL.geo.toPlan(ll[0], ll[1]));
  const inside = (p) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c; } return c; };
  const L = document.querySelector('.layer').getBoundingClientRect(), C = document.getElementById('canvas').getBoundingClientRect();
  const toScreen = (p) => [L.left + p[0] / 1512 * L.width, L.top + p[1] / 1036 * L.height];
  const toPlan = (x, y) => [(x - L.left) / L.width * 1512, (y - L.top) / L.height * 1036];
  let all = 0, seen = 0;
  for (let x = 0; x <= 1512; x += 8) for (let y = 0; y <= 1036; y += 8) {
    if (!inside([x, y])) continue;
    all++;
    const [sx, sy] = toScreen([x, y]);
    if (sx >= C.left && sx <= C.right && sy >= C.top && sy <= C.bottom) seen++;
  }
  let fill = 0, n = 0;
  for (let gx = 0.025; gx < 1; gx += 0.05) for (let gy = 0.025; gy < 1; gy += 0.05) { n++; if (inside(toPlan(C.left + gx * C.width, C.top + gy * C.height))) fill++; }
  return { outlineInView: +(seen / all).toFixed(2), viewIsCampus: +(fill / n).toFixed(2), share: Math.max(seen / all, fill / n) };
});

for (const width of [390, 768, 1280]) {
  const page = await open(width);
  const initial = await viewOf(page);

  // --- the Whole map button is back; the hints stay gone
  const gone = await page.evaluate(() => {
    const b = document.querySelector('#mapTools .whole-map'), r = b && b.getBoundingClientRect();
    return {
    whole: b ? { name: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), first: b === document.getElementById('mapTools').firstElementChild } : null,
    tap: document.body.innerText.includes('Tap a pin or ask a question'),
    arrow: document.body.innerText.includes('Click an arrow to see details'),
    sideHint: !!document.querySelector('.side-hint')
  }; });
  check(`${width}px: "Whole map" button is there, first in the row, named, at least 44 x 44 px`,
    !!gone.whole && gone.whole.name === 'Whole map' && gone.whole.first && gone.whole.w >= 44 && gone.whole.h >= 44, gone.whole);
  check(`${width}px: no "Tap a pin or ask a question" / "Click an arrow to see details" text`, !gone.tap && !gone.arrow && !gone.sideHint, gone);

  // --- the side area takes no room while empty
  const side = await page.evaluate(() => ({ display: getComputedStyle(document.getElementById('side')).display, mapW: document.getElementById('canvas').clientWidth }));
  check(`${width}px: the empty side area is collapsed`, side.display === 'none', side);

  // --- route, then close it: back to the default view
  await page.evaluate(() => GSL.app.router.to({ place: 'canteen' }, { from: 'services-block' }));
  await settle(page);
  const routed = await viewOf(page);
  await page.click('#routeBar .route-clear');
  await settle(page);
  const afterRoute = await viewOf(page);
  check(`${width}px: closing the route card returns to the default view`, routed.transform !== initial.transform && afterRoute.transform === initial.transform && afterRoute.s === 1, { initial, routed, afterRoute });

  // --- place card (zoomed from the list), Clinic sheet, Washrooms sheet: open, close, default view
  await page.click('#browseBtn');
  await page.click('#list button[data-id="the-dome"]');
  await settle(page);
  const zoomed = await viewOf(page);
  await page.click('#info .close');
  await settle(page);
  check(`${width}px: closing a place card returns to the default view`, zoomed.s > 1 && (await viewOf(page)).transform === initial.transform, { zoomed, after: await viewOf(page) });

  for (const [btn, name] of [['#btnClinic', 'Clinic'], ['#btnWc', 'Washrooms']]) {
    await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2));       // not at the default view when the sheet opens
    await settle(page);
    await page.click(btn);
    await settle(page);
    const opened = await page.evaluate(() => !document.getElementById('info').hidden);
    await page.click('#info .close');
    await settle(page);
    check(`${width}px: opening and closing the ${name} sheet leaves the default view`, opened && (await viewOf(page)).transform === initial.transform, await viewOf(page));
  }

  // --- drag far off campus: the campus stays in view
  await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2.2));
  await settle(page);
  const c = await page.locator('#canvas').boundingBox();
  await page.evaluate(() => window.scrollTo(0, 0));
  const box = await page.locator('#canvas').boundingBox();
  const sx = box.x + box.width / 2, sy = Math.max(box.y + 40, Math.min(box.y + box.height / 2, 600));
  for (const [dx, dy] of [[3000, 3000], [-3000, -3000], [3000, -3000], [-3000, 3000]]) {
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    for (let k = 1; k <= 10; k++) await page.mouse.move(sx + dx * k / 10, sy + dy * k / 10);
    await page.mouse.up();
    await page.waitForTimeout(100);
    const share = await campusShare(page);
    check(`${width}px: dragged far (${dx}, ${dy}): at least 60% of the campus stays in view`, share.share >= 0.6, share);
  }
  // "Whole map" after zooming in
  await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2.2));
  await settle(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#mapTools .whole-map');
  await settle(page);
  check(`${width}px: "Whole map" zooms back out to the whole campus`, (await viewOf(page)).transform === initial.transform);
  // Zoom limits
  const limits = await page.evaluate(() => {
    GSL.app.view.zoomTo([900, 500], 50); const hi = GSL.app.view.state().s;
    GSL.app.view.zoomTo([900, 500], 0.01); const lo = GSL.app.view.state().s;
    return { hi, lo };
  });
  check(`${width}px: zoom stays within sensible limits`, limits.hi <= 2.6 && limits.lo >= 0.7, limits);
  // Double-click on the map resets.
  await page.evaluate(() => GSL.app.view.zoomTo([900, 500], 2));
  await settle(page);
  // An empty spot of map (no pin) that is on screen right now.
  const spot = await page.evaluate(() => {
    const c = document.getElementById('canvas').getBoundingClientRect();
    for (let gy = 0.1; gy < 0.95; gy += 0.1) for (let gx = 0.1; gx < 0.95; gx += 0.1) {
      const x = c.left + gx * c.width, y = c.top + gy * c.height;
      if (y < 0 || y > innerHeight) continue;
      const el = document.elementFromPoint(x, y);
      if (el && el.closest('#canvas') && !el.closest('.pin')) return [x, y];
    }
    return null;
  });
  if (spot) await page.mouse.dblclick(spot[0], spot[1]);
  await settle(page);
  check(`${width}px: a double-click on the map resets the view`, !!spot && (await viewOf(page)).transform === initial.transform, spot);

  // --- the control row: no gaps where the button was, no overlaps
  const row = await page.evaluate(() => {
    const tools = document.getElementById('mapTools');
    const kids = [...tools.querySelectorAll(':scope > .whole-map, .svc-btn, :scope > .chat-launch')].filter((b) => getComputedStyle(b).display !== 'none' && getComputedStyle(b).position !== 'fixed');
    const t = tools.getBoundingClientRect();
    const r = kids.map((b) => b.getBoundingClientRect()).sort((a, b) => a.left - b.left);
    const overl = r.some((a, i) => r.slice(i + 1).some((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
    const pad = parseFloat(getComputedStyle(tools).paddingLeft) || 0;
    return { n: r.length, leftGap: Math.round(r[0].left - t.left - pad), between: Math.round(r[1].left - r[0].right), overlap: overl,
      sameRow: r.every((b) => Math.abs(b.top - r[0].top) < 2), within: r.every((b) => b.right <= t.right + 1) };
  });
  check(`${width}px: control row starts at its edge, evenly spaced, no overlaps`, row.leftGap <= 1 && row.between <= 10 && !row.overlap && row.sameRow && row.within, row);
  check(`${width}px: no console errors`, !page.errors.length, page.errors);

  if (width !== 768) {
    await page.evaluate(() => { GSL.app.router.clear(); window.scrollTo(0, 0); });
    await settle(page);
    await page.screenshot({ path: `output/removals-after/${width}.png` });
  }
  await page.close();
}

// Wide screens: the side panel opens for directions and collapses again when they close.
// (A place card or the Clinic/Washrooms list is a pop-up beside its pin: no panel.)
{
  const page = await open(1280);
  const before = await page.evaluate(() => document.getElementById('canvas').clientWidth);
  await page.evaluate(() => document.getElementById('btnWc').click());
  await settle(page);
  const popup = await page.evaluate(() => ({ side: getComputedStyle(document.getElementById('side')).display, inMap: !!document.querySelector('#canvas #info:not([hidden])') }));
  check('1280px: the Washrooms list pops up in the map without opening the side panel', popup.side === 'none' && popup.inMap, popup);
  await page.click('#info .close');
  await settle(page);
  await page.evaluate(() => GSL.app.router.to({ place: 'canteen' }, { from: 'services-block' }));
  await settle(page);
  const opened = await page.evaluate(() => ({ side: getComputedStyle(document.getElementById('side')).display, mapW: document.getElementById('canvas').clientWidth }));
  await page.click('#routeBar .route-clear');
  await settle(page);
  const closed = await page.evaluate(() => ({ side: getComputedStyle(document.getElementById('side')).display, mapW: document.getElementById('canvas').clientWidth }));
  check('1280px: the area below the map opens for directions and collapses again; the map keeps its size',
    opened.side !== 'none' && closed.side === 'none' && closed.mapW === before && opened.mapW === before, { before, opened, closed });
  await page.close();
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
