// Clicking a pin and the Washrooms button at 390/768/1024/1280, height 800. Usage: node popshots.mjs <label>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const dir = fileURLToPath(new URL(`./output/popup-${process.argv[2] || 'after'}/`, import.meta.url));
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
for (const width of [390, 768, 1024, 1280]) {
  const p = await b.newPage({ viewport: { width, height: 800 } });
  await p.goto(`${BASE}/makola-campus-map.html`);
  await p.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  await p.waitForTimeout(300);
  await p.locator('.pin[data-id="administration-block"]').click();
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${dir}${width}-1-pin.png` });
  await p.keyboard.press('Escape');
  await p.waitForTimeout(400);
  await p.click('#btnWc');
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${dir}${width}-2-washrooms.png` });
  await p.close();
}
await b.close();
console.log('saved to', dir);
