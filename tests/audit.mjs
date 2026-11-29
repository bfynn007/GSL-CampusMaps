// Route audit: every From x every destination, normal and step-free.
import { chromium } from 'playwright';
const BASE = process.env.BASE || 'http://127.0.0.1:8088';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.goto(`${BASE}/makola-campus-map.html`);
await p.waitForFunction(() => window.GSL && GSL.app);
const res = await p.evaluate(() => {
  const R = GSL.app.router, C = GSL.campus;
  const dests = [];
  Object.keys(C.places).forEach(id => {
    dests.push({ req: { place: id }, name: C.places[id].name });
    (C.places[id].rooms || []).forEach(room => dests.push({ req: { place: id, room }, name: room.split(',')[0] }));
  });
  Object.values(C.services).forEach(s => s.points.forEach(pt => dests.push({ req: { svc: pt.key, parent: pt.parent, label: pt.name }, name: pt.name })));
  dests.push({ req: { nearestOf: 'washroom', label: 'Nearest washroom' }, name: 'Nearest washroom' });
  const out = { mismatch: [], crossing: [], sfDrawnNotSF: [], counts: {}, sample: [], sfFail: {}, dupSteps: [] };
  for (const sf of [false, true]) {
    for (const s of R.startChoices()) {
      for (const d of dests) {
        R.clear(); R.setStepFree(sf);
        const r = R.to(d.req, { from: s.place });
        const key = (sf ? 'sf:' : 'n:') + (r.ok ? 'ok' : r.kind);
        out.counts[key] = (out.counts[key] || 0) + 1;
        if (!r.ok) { if (sf) out.sfFail[d.name] = r.text; continue; }
        const sum = r.stepMetres.reduce((a, x) => a + x, 0);
        if (r.stepMetres.length && sum !== r.metres) out.mismatch.push([s.name, d.name, sum, r.metres]);
        const cur = R.current();
        if (sf && !cur.stepFree) out.sfDrawnNotSF.push([s.name, d.name]);
        // Network links only (the lead from a live dot isn't one): the same rules as GSL.route.edgeCrossings.
        for (let i = 1; i < cur.ids.length; i++) {
          const x = GSL.route.edgeCrosses(cur.ids[i - 1], cur.ids[i]);
          if (x) { out.crossing.push([s.name, d.name, cur.ids[i - 1] + '>' + cur.ids[i], x]); break; }
        }
        for (let i = 1; i < r.steps.length; i++) if (r.steps[i] === r.steps[i - 1]) out.dupSteps.push([s.name, d.name, r.steps[i]]);
        if (['Main Entrance', 'The Dome', 'Library & Academic Block'].includes(s.name) && ['Canteen', 'Campus Clinic', 'Registry', 'Main Library', 'Nearest washroom', 'Southern Student Services', 'Part Two Classroom'].includes(d.name))
          out.sample.push(`${sf ? '[SF] ' : ''}${s.name} -> ${d.name} (${r.metres} m): ${r.steps.join(' | ')}`);
      }
    }
  }
  R.clear(); R.setStepFree(false);
  return out;
});
console.log(JSON.stringify(res, null, 1));
if (errs.length) console.log('ERRORS', errs);
await b.close();
