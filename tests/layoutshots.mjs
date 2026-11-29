// Screenshots at 390/768/1024/1280/1600 x 648/900: the map at load, and with a route (Services Block -> Canteen).
// Usage: node layoutshots.mjs <label>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const dir = fileURLToPath(new URL(`./output/layout-${process.argv[2] || 'after'}/`, import.meta.url));
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
for (const height of [648, 900]) for (const width of [390, 768, 1024, 1280, 1600]) {
  const p = await b.newPage({ viewport: { width, height } });
  await p.goto(`${BASE}/makola-campus-map.html`);
  await p.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${dir}${width}x${height}-1-map.png` });
  await p.evaluate(() => GSL.app.router.to({ place: 'canteen' }, { from: 'services-block' }));
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${dir}${width}x${height}-2-route.png` });
  await p.close();
}
await b.close();
console.log('saved to', dir);
