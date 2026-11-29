// Screenshots of the chat, the route card and the place sheet at 390 px.
// Usage: node screenshots.mjs <label>   (BASE env overrides the server URL)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const label = process.argv[2] || 'after';
const dir = new URL(`./output/screens-${label}/`, import.meta.url);
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const shot = (name) => page.screenshot({ path: new URL(`${name}.png`, dir).pathname.replace(/^\/([A-Z]:)/, '$1') });

await page.goto(`${BASE}/makola-campus-map.html`);
await page.waitForFunction(() => window.GSL && GSL.route && document.querySelector('.pin'));

// 1. chat with a route answer
await page.click('#chatLaunch');
await page.fill('#chatPanel input', 'from the Dome to the canteen');
await page.press('#chatPanel input', 'Enter');
await page.waitForTimeout(600);
await shot('1-chat');

// 2. route card (close the chat if it is still open)
const closeBtn = page.locator('#chatPanel .chat-close');
if (await closeBtn.isVisible()) await closeBtn.click();
const sum = page.locator('#routeBar .r-steps summary');
if (await sum.count()) await sum.click();
await page.waitForTimeout(300);
await shot('2-route-card');

// 3. place sheet
const clear = page.locator('#routeBar .route-clear');
if (await clear.isVisible()) await clear.click();
await page.locator('.pin[data-id="southern-student-services"]').click({ force: true });
await page.waitForTimeout(700);
await shot('3-place-sheet');

await browser.close();
console.log('saved to', dir.pathname);
