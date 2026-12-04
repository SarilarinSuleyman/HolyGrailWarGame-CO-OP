// The worth of each magecraft and passive in the TURN core with real masters: 5 spells at life-like levels and a passive or two.
//   node dev/combat/spell_balance.js [games per spell=600] [--max 8]
// For each spell X: master A carries X plus 4 others drawn at random; master B carries 5 drawn without X. Same servants on both
// sides of the field, mirrored seeds. The table shows A's win rate (50 % = X is worth an average spell). --max n: exit 1 when a spell
// is more than n points from 50 % (a check for run_all).
'use strict';
const T = require('../../public/combat/turn.js');
const args = process.argv.slice(2), N = +(args.find(a => /^\d+$/.test(a)) || 600), MAX = (() => { const i = args.indexOf('--max'); return i >= 0 ? +args[i + 1] : null; })();
const IDS = Object.keys(T.HER.HEROES).sort(), SP = Object.keys(T.SPELLS).filter(k => k !== 'bindM'), PAS = Object.keys(T.PASSIVE);
let rs = 1; const rnd = () => { rs = (Math.imul(rs, 1103515245) + 12345) >>> 0; return (rs >>> 1) / 0x7fffffff; };
const draw = (pool, n) => { const p = pool.slice(), o = []; while (o.length < n && p.length) o.push(p.splice(Math.floor(rnd() * p.length), 1)[0]); return o; };
function master(id, spells) {
  const lv = Object.fromEntries(spells.map(k => [k, 1 + Math.floor(rnd() * 3)]));   // levels 1–3, as lives give them
  const pas = rnd() < 0.5 ? { [draw(PAS, 1)[0]]: 1 + Math.floor(rnd() * 2) } : null;
  return { name: id, circuits: 40 + Math.floor(rnd() * 40), seals: 3, magic: spells, magicLv: lv, ...(pas ? { pas } : {}) };
}
function run(X, isPas) {
  let w = 0, n = 0;
  for (let g = 0; g < N; g++) {
    const a = IDS[Math.floor(rnd() * IDS.length)], b = IDS[Math.floor(rnd() * IDS.length)]; if (a === b) { g--; continue; }
    const others = SP.filter(k => k !== X), sa = isPas ? draw(others, 5) : [X, ...draw(others, 4)], sb = draw(others, 5);
    const ma = master('a', sa), mb = master('b', sb);
    if (isPas) { ma.pas = { [X]: 2 }; if (mb.pas && mb.pas[X]) delete mb.pas[X]; }
    for (const flip of [0, 1]) {   // both servants on both sides
      const S = [{ id: 'a', human: false, know: { b: 45 }, master: ma, servants: [{ hero: flip ? b : a }] }, { id: 'b', human: false, know: { a: 45 }, master: mb, servants: [{ hero: flip ? a : b }] }];
      const st = T.create({ seed: 9973 * g + flip + 7, startDist: ['close', 'mid', 'far'][g % 3], sides: S }); T.auto(st);
      const win = st.over && st.over.winner; w += win === 'a' ? 1 : win ? 0 : 0.5; n++;
    }
  }
  return w / n;
}
const rows = [...SP.map(k => ({ k, n: T.SPELLS[k].n, wr: run(k, false) })), ...PAS.map(k => ({ k, n: T.PASSIVE[k].n + ' (passive)', wr: run(k, true) }))].sort((p, q) => q.wr - p.wr);
for (const r of rows) console.log(`${(r.wr * 100).toFixed(1).padStart(5)}%  ${r.k.padEnd(10)} ${r.n}`);
if (MAX != null) { const bad = rows.filter(r => Math.abs(r.wr - 0.5) * 100 > MAX); if (bad.length) { console.log('FAIL: off by more than ' + MAX + ' points: ' + bad.map(r => r.k).join(', ')); process.exit(1); } console.log('PASS spell balance (every spell within ' + MAX + ' points)'); }
