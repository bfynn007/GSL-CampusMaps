// Screenshots at 390 and 1280 px: the chat, the route card, the Washrooms sheet
// and the Whole map state. Usage: node screenshots.mjs <label>  (BASE overrides the URL)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const label = process.argv[2] || 'after';
const dir = fileURLToPath(new URL(`./output/screens-${label}/`, import.meta.url));
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch();
for (const width of [390, 1280]) {
  const page = await browser.newPage({ viewport: { width, height: width < 700 ? 844 : 900 } });
  const shot = (name) => page.screenshot({ path: `${dir}${width}-${name}.png` });
  const quiet = (p) => p.catch(() => {});
  await page.goto(`${BASE}/makola-campus-map.html`);
  await page.waitForFunction(() => window.GSL && document.querySelector('.pin'));

  // 1. the chat as it opens
  await page.click('#chatLaunch');
  await page.waitForTimeout(400);
  await shot('1-chat');

  // 2. a route card
  await page.fill('#chatPanel input', 'from the Dome to the canteen');
  await page.press('#chatPanel input', 'Enter');
  await page.waitForTimeout(800);
  await quiet(page.click('#chatPanel .chat-close', { timeout: 1500 }));
  await page.waitForTimeout(300);
  await shot('2-route-card');

  // 3. the Washrooms button
  await quiet(page.click('#routeBar .route-clear', { timeout: 1500 }));
  await page.click('#btnWc');
  await page.waitForTimeout(600);
  await shot('3-washrooms');

  // 4. zoomed onto a place, then Whole map
  await page.click('#btnWc');
  await page.click('#browseBtn');
  await page.click('#list button[data-id="the-dome"]');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await quiet(page.click('.whole-map', { timeout: 1500 }));
  await page.waitForTimeout(600);
  await shot('4-whole-map');
  await page.close();
}
await browser.close();
console.log('saved to', dir);
