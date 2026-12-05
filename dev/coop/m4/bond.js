// co-op: the bond scenes of the shared war (public/index.html cwBondDawn · lines in public/coop/romance.js).
// One engine goes into a co-op war; its servant's bond is set by hand, and the morning scenes must come up with that servant's own lines:
// the morning after the bond held in battle ("For you" / "Back to back"), after a battle against another servant, and a quiet night.
// Also checks the line table itself: every servant of the game, affection lines only where the game has an affection route, English only.
//   node dev/coop/m4/bond.js [public/index.html]
const path = require('path'), fs = require('fs');
const { load, recorder } = require('../simload');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html');
const ROM = require('../../../public/coop/romance.js');
const { makeSim, ctx } = load(file, { ghostP: 0, crisis: false });
ctx.COOP_ROMANCE = ROM;
const fails = []; let n = 0;
const ok = (c, m) => { n++; if (!c) fails.push(m); };

// 1. the table
const src = fs.readFileSync(file, 'utf8'), i = src.indexOf('const RLU='), RLU = JSON.parse(src.slice(i + 10, src.indexOf('\n', i)).replace(/;\s*$/, ''));
const miss = Object.keys(RLU).filter(id => !ROM[id]), wrong = Object.keys(RLU).filter(id => ROM[id] && !!RLU[id].love !== !!ROM[id].l);
let bad = 0; for (const id in ROM) for (const k of ['l', 'f']) if (ROM[id][k]) { if (ROM[id][k].length !== 3) bad++; for (const l of ROM[id][k]) if (typeof l !== 'string' || !l.trim() || /[가-힣]/.test(l) || (l.match(/\(/g) || []).length > 1) bad++; }
ok(!miss.length, 'servants without co-op bond lines: ' + miss.join(','));
ok(!wrong.length, 'affection lines where the game has no affection route (or the other way): ' + wrong.join(','));
ok(!bad, `${bad} malformed lines (three per route, English, one narration at most)`);

// 2. the scenes in a war
function toWar(seed) {
  const sim = makeSim(), r = recorder();
  sim.setHooks({ ...r.hooks, coopTaken: () => [], coopReady() {} });
  sim.newLife({ seed, len: 20, coop: true }); sim.start();
  for (let g = 0; g < 3000000 && sim.S && !sim.S.dead; g++) {
    const v = sim.coop(); if (v && v.ready) break;
    if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(1);
  }
  const v = sim.coop(); if (!v || !v.ready) return null;
  const roster = sim.coopRoster([v.cls]);
  // a one-master room: this engine is the host and computes the world itself
  const Wd = {};
  sim.setHooks({ ...r.hooks, coopHost: () => true, coopMe: () => 'p0', coopGate: (k, n) => k === 'world' ? n in Wd : k === 'final' ? ('F' + n) in Wd : true,
    coopWorldFor: n => Wd[n] ? JSON.parse(JSON.stringify(Wd[n])) : null, coopReports: () => [], coopSend: (t, n, v) => { if (t === 'world') Wd[n] = v; if (t === 'final') Wd['F' + n] = v; },
    coopBoard: () => null, coopPut() {} });
  if (!sim.coopWarStart({ npcs: roster.npcs, humans: [] })) return null;
  return { sim, r };
}
const seen = {};
// play until a scene with this title is up (then answer it), at most `days` war days
function until(x, title, days = 4) {
  const S = x.sim.S, d0 = S.war.day;
  for (let g = 0; g < 200000 && S.war && !S.dead && S.phase === 'war' && S.war.day <= d0 + days; g++) {   // stop when the war is over (the one-master room has no epilogue clock)
    if (S.pending) { const d = S.pending; if (/^(A quiet night|Night watch|Tending wounds|A warm meal|When it is over|Night guard|A lesson)$/.test(d.title)) seen[d.title] = 1; if (d.title === title && !d.res && (d.choices || []).length > 1) return d; x.sim.resolve(x.sim.autoChoice(d), 'x'); } else x.sim.tick(1);
  }
  return null;
}
const need4 = () => ['For you', 'Back to back', 'A worthy rival', 'Another servant'].every(t => seen[t]);   // the morning scenes (Tending wounds …) also land in seen: count only these four
for (let k = 0; k < 6 && !need4(); k++) {
  const x = toWar(4100 + k * 37); if (!x) { fails.push('engine never reached the war, seed ' + (4100 + k * 37)); continue; }
  const S = x.sim.S, w = S.war, h = S.hero, love = !!RLU[h].love, tr = love && k % 2 === 0 ? 'love' : 'friend';
  w.trust = 90; w.rel = { h, track: tr, stage: 3, pt: 100, open: 1, pick: 0 };
  // the morning after the bond held
  w.cwSaved = tr === 'love' ? 'forYou' : 'backToBack';
  const t1 = tr === 'love' ? 'For you' : 'Back to back', d1 = until(x, t1);
  ok(d1, `${h} (${tr}): no "${t1}" scene the morning after`);
  if (d1) { seen[t1] = 1; const raw = ROM[h][tr === 'love' ? 'l' : 'f'][1], bit = raw.replace(/\{M\}/g, '').replace(/[()]/g, '').split(/[.,!?…]/).map(t => t.trim()).filter(t => t.length > 6)[0] || '';
    ok(!bit || JSON.stringify(d1.body).includes(bit), `${h}: the scene does not carry the servant's own line ("${bit}")`); x.sim.resolve(0, 'x'); }
  // after a battle against another servant
  if (!S.dead && S.war && S.war.heroAlive) {
    const foe = S.war.pairs.find(p => p.hero && p.hero !== h); w.cwRival = { hero: foe.hero, ei: foe.i };
    const t2 = tr === 'love' ? 'Another servant' : 'A worthy rival', d2 = until(x, t2);
    ok(d2 || S.dead || !(S.war && S.war.heroAlive), `${h} (${tr}): no "${t2}" scene after a battle with another servant`);   // a master who died that night never sees the morning
    if (d2) { seen[t2] = 1; const i0 = foe.intel | 0; x.sim.resolve(1, 'x'); if (tr === 'friend') ok((foe.intel | 0) > i0 || (foe.intel | 0) >= 100, `${h}: studying the fight taught nothing about the other servant`); }
    // only once a war
    w.cwRival = { hero: foe.hero, ei: foe.i }; ok(!until(x, t2, 2), `${h}: the rival scene came twice`);
  }
  // a quiet night (by chance, once a war): play on a few more dawns; until() notes it whenever it comes up
  if (!S.dead && S.war && S.war.heroAlive) until(x, '-', 8);
  if (!S.dead && S.war && S.war.heroAlive) { const t3 = tr === "love" ? "A quiet night" : "Night watch", d3 = until(x, t3, 8); if (process.env.DBG) console.log(h, tr, "day", S.war.day, "ev", JSON.stringify(S.war.rel.ev), "dead", S.dead, "alive", S.war.heroAlive, "ended", S.war.ended); if (d3) { seen[t3] = 1; x.sim.resolve(0, 'x'); } }
}
ok(seen['For you'] && seen['Back to back'], 'both "saved" scenes were seen: ' + JSON.stringify(seen));
ok(seen['A worthy rival'] && seen['Another servant'], 'both rival scenes were seen: ' + JSON.stringify(seen));
// the quiet night is by chance: if the lives above lost their servant before it came, play a few more friendship lives just for it
for (let s = 6100; s < 6112 && !(seen['A quiet night'] || seen['Night watch']); s++) { const x = toWar(s); if (!x) continue; const S = x.sim.S; S.war.rel = { h: S.hero, track: 'friend', why: 'test', stage: 2, pt: 60, open: 1, pick: 0 }; S.war.trust = 80; if (until(x, 'Night watch', 10)) seen['Night watch'] = 1; }
ok(seen['A quiet night'] || seen['Night watch'], 'a quiet-night scene was seen: ' + JSON.stringify(seen));
ok(seen['Tending wounds'] || seen['A warm meal'] || seen['When it is over'], 'one of the co-op war-morning scenes was seen: ' + JSON.stringify(seen));
// a master under 18 at the contract: guardian scenes only, never the affection route
{ const x = toWar(5300); if (x) { const S = x.sim.S, w = S.war; w.rel = { h: S.hero, track: 'friend', why: 'minor', stage: 2, pt: 60, open: 1, pick: 0 };
  delete seen['Night guard']; delete seen['A lesson']; delete seen['When it is over'];
  until(x, '-', 10); ok(seen['Night guard'] || seen['A lesson'], 'a guardian scene comes up for a master under 18');
  ok(!seen['When it is over'], 'no talk of a life together with a master under 18'); } }
if (fails.length) { console.log('FAIL co-op bond scenes:'); fails.forEach(f => console.log('  ' + f)); process.exit(1); }
console.log(`PASS co-op bond scenes: ${n}/${n} checks · seen ${Object.keys(seen).join(', ')}`);
