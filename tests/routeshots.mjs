// Screenshots of two routes at 390 and 1280 px: Services Block -> Main Washroom, Main Entrance -> Clinic.
// Usage: node routeshots.mjs <label>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const dir = fileURLToPath(new URL(`./output/routes-${process.argv[2] || 'after'}/`, import.meta.url));
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
for (const width of [390, 1280]) {
  for (const [name, req, from] of [
    ['services-to-main-washroom', { svc: 'wc-main', parent: 'washroom-stores-block', label: 'Main Washroom' }, 'services-block'],
    ['main-entrance-to-clinic', { svc: 'clinic', parent: 'canteen', label: 'Campus Clinic' }, 'main-entrance']
  ]) {
    const p = await b.newPage({ viewport: { width, height: width < 700 ? 844 : 900 } });
    await p.goto(`${BASE}/makola-campus-map.html`);
    await p.waitForFunction(() => window.GSL && GSL.app && document.querySelector('.pin'));
    await p.evaluate(([req, from]) => GSL.app.router.to(req, { from }), [req, from]);
    await p.waitForTimeout(700);
    await p.evaluate(() => { const d = document.querySelector('#routeBar .r-steps'); if (d) d.open = true; });
    await p.waitForTimeout(200);
    await p.screenshot({ path: `${dir}${width}-${name}.png` });
    await p.close();
  }
}
await b.close();
console.log('saved to', dir);
