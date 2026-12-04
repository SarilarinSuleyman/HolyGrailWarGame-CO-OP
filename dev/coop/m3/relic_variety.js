// co-op: the catalyst event before the war differs between players (not always the same auction), and never offers a catalyst for a
// class another player already holds.   node dev/coop/m3/relic_variety.js [public/index.html] [N]
const path = require('path');
const { load, recorder } = require('../simload');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html'), N = +(process.argv[3] || 40);
const { makeSim } = load(file, { ghostP: 0 });
const seen = {}, rels = {}; let bad = 0, lives = 0;
for (let seed = 1; seed <= N; seed++) {
  const sim = makeSim(), r = recorder(), taken = ['sword', 'bow'];
  sim.setHooks({ ...r.hooks, coopTaken: () => taken.slice(), coopReady: () => {} });
  sim.newLife({ seed: seed * 7919, len: 20, coop: true }); sim.start(); lives++;
  let g = 0;
  while (sim.S && !sim.S.dead && g++ < 3000000) {
    const v = sim.coop(); if (v && v.ready) break;
    const p = sim.S.pending;
    if (p) {
      const ev = sim.S.resumeEv;
      if (ev && ev.src === 'EV' && /^relic/.test(ev.id) && sim.S.age === sim.S.warAge - 1 && !seen[seed]) {
        seen[seed] = ev.id; const rel = ev.rel; if (rel) { rels[rel] = (rels[rel] || 0) + 1; const h = sim.H_BY ? sim.H_BY[rel] : null; if (h && taken.includes(h.cls)) bad++; } }
      sim.resolve(sim.autoChoice(p), 'x');
    } else sim.tick(1);
  }
}
const kinds = {}; for (const k of Object.values(seen)) kinds[k] = (kinds[k] || 0) + 1;
const n = Object.keys(seen).length, top = Math.max(0, ...Object.values(kinds));
console.log(`lives ${lives} · pre-war catalyst events ${n} · scenes ${JSON.stringify(kinds)} · distinct catalysts ${Object.keys(rels).length} · for a taken class ${bad}`);
const ok = n >= 5 && Object.keys(kinds).length >= 3 && top / n <= 0.6 && bad === 0;
console.log(ok ? 'PASS  co-op pre-war catalyst varies per player' : 'FAIL  co-op pre-war catalyst varies per player');
process.exit(ok ? 0 : 1);
