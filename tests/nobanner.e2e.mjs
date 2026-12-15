// No install prompt anywhere, no space kept for one, and offline still works.
//
//   cd tests && node nobanner.e2e.mjs      (also part of npm test)
//
// Uses http://localhost:8088 by default. BASE can point to HTTPS or loopback.
import { chromium } from 'playwright';
import { URL as WebURL } from 'node:url';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:8088';
const URL = `${BASE}/makola-campus-map.html`;
let failures = 0, passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`PASS  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`); }
}

// Where the map sat before the banner was removed, with no banner showing (its
// slot was still reserved): it now sits directly under the hint line instead.
const BEFORE = { 390: 192, 768: 154, 1280: 154 };

const browser = await chromium.launch();
mkdirSync('output/banner-after', { recursive: true });

for (const width of [390, 768, 1280]) {
  const context = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 900 } });   // empty localStorage
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`pageerror: ${e}`));
  await page.goto(URL);
  await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));

  const boxes = () => page.evaluate(() => ['header', '.hint', '.stage', '.map-tools', '#canvas'].map((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return [s, Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)].join(' ');
  }));
  const atLoad = await boxes();

  const text = await page.evaluate(() => document.body.innerText);
  const found = ['install', 'home screen', 'not now'].filter((w) => text.toLowerCase().includes(w));
  check(`${width}px: no "Install", "home screen" or "Not now" on the page`, !found.length, found);
  const els = await page.evaluate(() => [...document.querySelectorAll('[id*="install" i], [class*="install" i]')].map((e) => e.outerHTML.slice(0, 80)));
  check(`${width}px: no element with "install" in its id or class`, !els.length, els);

  // The assistant's greeting and chips don't offer it either.
  await page.click('#chatLaunch');
  const chat = await page.evaluate(() => document.getElementById('chatPanel').innerText.toLowerCase());
  check(`${width}px: the assistant mentions no install or home screen`, !/install|home screen|add to home/.test(chat));
  await page.click('#chatPanel .chat-close');

  // No space kept: the map's row sits right under the hint line (its usual 11 px margin).
  const pos = await page.evaluate(() => {
    const hint = document.querySelector('.hint').getBoundingClientRect(), stage = document.querySelector('.stage').getBoundingClientRect();
    return { gap: Math.round(stage.top - hint.bottom), stageTop: Math.round(stage.top + scrollY) };
  });
  check(`${width}px: no gap kept above the map (it sits under the hint line; was at y ${BEFORE[width]}, now ${pos.stageTop})`,
    pos.gap === 11 && pos.stageTop <= BEFORE[width], pos);

  await page.waitForTimeout(2000);
  const later = await boxes();
  check(`${width}px: nothing moves between load and 2 seconds later`, JSON.stringify(atLoad) === JSON.stringify(later), { atLoad, later });
  check(`${width}px: no console errors or warnings on load`, !logs.length, logs);
  if (width !== 768) await page.screenshot({ path: `output/banner-after/${width}.png` });
  await context.close();
}

// The offline set-up is untouched: service worker, manifest, and a reload with no network.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(new WebURL('index.html', URL).href);
  await page.evaluate(() => caches.open('unrelated-test-cache'));
  await page.goto(URL);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 });
  const sw = await page.evaluate(() => navigator.serviceWorker.controller.scriptURL);
  check('the service worker registers sw.js', /\/sw\.js$/.test(sw || ''), sw);
  check('the service worker preserves other caches on the same origin',
    await page.evaluate(() => caches.has('unrelated-test-cache')));
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const r = await fetch(link.href, { cache: 'no-store' });
    return { href: link.getAttribute('href'), status: r.status };
  });
  check('the manifest link is there and resolves with 200', manifest.href === 'manifest.webmanifest' && manifest.status === 200, manifest);
  const kept = await page.evaluate(() => ({
    apple: !!document.querySelector('link[rel="apple-touch-icon"]'), theme: !!document.querySelector('meta[name="theme-color"]')
  }));
  check('apple-touch-icon and theme-color are kept', kept.apple && kept.theme, kept);

  await context.setOffline(true);
  let offlineOk = false, detail = '';
  try {
    await page.goto(URL + '?offline-check=1');
    await page.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'), null, { timeout: 10000 });
    offlineOk = await page.evaluate(() => document.querySelectorAll('.pin').length > 10 && document.querySelector('.layer img').naturalWidth > 0);
  } catch (e) { detail = String(e).slice(0, 200); }
  check('the page still loads offline after the first visit', offlineOk, detail);
  const other = await context.newPage();
  const otherCampus = await other.goto(new WebURL('gimpa-campus-map.html', URL).href).catch(() => null);
  check('GIMPA never shows the Makola page offline', !otherCampus || !otherCampus.ok());
  await context.close();
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
