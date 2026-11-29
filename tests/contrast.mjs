// Contrast probe: lists UI text below WCAG AA (4.5:1, or 3:1 for large text) in a few states.
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
export async function lowContrast(page) {
  return page.evaluate(() => {
    function rgb(s) { const m = s.match(/[\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 1]; }
    function lum([r, g, b]) { return [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0); }
    function bgOf(el) {
      let layers = [];
      for (let n = el; n; n = n.parentElement) {
        const c = rgb(getComputedStyle(n).backgroundColor);
        const a = c.length > 3 ? c[3] : 1;
        if (a > 0) { layers.push([c[0], c[1], c[2], a]); if (a >= 1) break; }
        if (getComputedStyle(n).backgroundImage !== 'none' && n !== el) return null;   // gradient or image: skip
      }
      let out = [255, 255, 255];
      for (let i = layers.length - 1; i >= 0; i--) { const [r, g, b, a] = layers[i]; out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)]; }
      return out;
    }
    const bad = [];
    document.querySelectorAll('body *').forEach((el) => {
      if (el.closest('.layer, svg, script, style')) return;           // the map itself (labels have a halo)
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own || !el.offsetParent && getComputedStyle(el).position !== 'fixed') return;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || +cs.opacity === 0) return;
      const bg = bgOf(el); if (!bg) return;
      const fg = rgb(cs.color);
      const alpha = (fg.length > 3 ? fg[3] : 1) * +cs.opacity;
      const f = [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
      const L1 = lum(f), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
      const need = size >= 24 || (bold && size >= 18.66) ? 3 : 4.5;
      if (ratio < need) bad.push(`${ratio.toFixed(2)} < ${need}: ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${el.textContent.trim().slice(0, 40)}"`);
    });
    return [...new Set(bad)];
  });
}
if ((process.argv[1] || '').endsWith('contrast.mjs')) {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(`${BASE}/makola-campus-map.html`);
  await p.waitForFunction(() => window.GSL && GSL.app);
  const all = new Set();
  const add = async () => { await p.waitForTimeout(400); (await lowContrast(p)).forEach((x) => all.add(x)); };
  await add();
  await p.click('#chatLaunch'); await p.fill('#chatPanel input', 'someone fainted'); await p.press('#chatPanel input', 'Enter');
  await p.click('#chatPanel .chat-peek').catch(() => {}); await add();
  await p.fill('#chatPanel input', 'nearest washroom'); await p.press('#chatPanel input', 'Enter'); await p.click('#chatPanel .chat-peek').catch(() => {}); await add();
  await p.click('#chatPanel .chat-close'); await add();
  await p.click('#browseBtn'); await add(); await p.keyboard.press('Escape');
  await p.locator('.pin[data-id="entrance-construction"]').click({ force: true }); await add();
  console.log([...all].join('\n') || 'none');
  await b.close();
}
