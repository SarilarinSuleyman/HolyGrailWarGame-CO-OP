// co-op M3: engine checks for the co-op life phase (S.coop). Single-player behavior is covered by run_all (golden etc.).
//   node dev/coop/m3/engine.js [public/index.html] [N]
// Per seed: invitation age 16–30 · never dies before the summon (half the lives are forced to −40 health at age 8) · no refusal choice · the summoned class is not in the taken list ·
// stops at READY (coopHold) with an entry · ticking at READY does nothing · the READY snapshot loads back to the same state.
const path = require('path');
const { load, recorder, sstable } = require('../simload');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html'), N = +(process.argv[3] || 60);
const { makeSim } = load(file, { ghostP: 0 });
const CLASSES = ['sword', 'bow', 'lance', 'rider', 'caster', 'shadow', 'berserk'];
const REFUSE = ['성당교회에 령주를 넘긴다', '숨기고 지켜본다', '령주를 넘긴다'];
const fails = [], stat = { ages: {}, cls: {}, ready: 0 };
const fail = (seed, m) => fails.push(`seed ${seed}: ${m}`);

function run(seed, taken) {
  const sim = makeSim(), r = recorder(); let entry = null, readyCalls = 0, seenTaken = null;
  sim.setHooks({ ...r.hooks, coopTaken: () => (seenTaken = taken.slice()), coopReady: e => { entry = e; readyCalls++; } });
  sim.newLife({ seed, len: 20, coop: true }); sim.start();
  const S0 = sim.S;
  if (!S0.coop) fail(seed, 'S.coop not set');
  if (S0.warAge < 16 || S0.warAge > 30) fail(seed, 'warAge ' + S0.warAge + ' outside 16–30');
  stat.ages[S0.warAge] = (stat.ages[S0.warAge] || 0) + 1;
  let g = 0, hurt = seed % 2 === 0;   // every other life: health drops to −40 at age 8 — it must still reach the war
  while (sim.S && !sim.S.dead && g++ < 3000000) {
    const v = sim.coop(); if (v && v.ready) break;
    if (hurt && sim.S.age >= 8 && !sim.S.pending) { sim.S.st.health = -40; hurt = false; }
    const p = sim.S.pending;
    if (p) {
      const titles = (p.choices || []).map(c => c && c.t);
      for (const t of titles) if (REFUSE.includes(t)) fail(seed, 'refusal choice offered: ' + t);
      sim.resolve(sim.autoChoice(p), 'x');
    } else sim.tick(1);
  }
  const S = sim.S;
  if (S.dead) { fail(seed, 'died before READY (age ' + S.age + ')'); return; }
  const v = sim.coop();
  if (!v || !v.ready) { fail(seed, 'never reached READY'); return; }
  stat.ready++;
  if (readyCalls !== 1) fail(seed, 'coopReady called ' + readyCalls + 'x');
  if (!entry || entry.hero !== S.hero || !entry.cls) fail(seed, 'bad entry');
  if (taken.includes(v.cls)) fail(seed, `summoned taken class ${v.cls} (taken ${taken})`);
  if (seenTaken === null) fail(seed, 'coopTaken never asked');
  stat.cls[v.cls] = (stat.cls[v.cls] || 0) + 1;
  // READY = time stops
  const before = sstable({ ...S, log: undefined }); for (let i = 0; i < 50; i++) sim.tick(1);
  if (sstable({ ...sim.S, log: undefined }) !== before) fail(seed, 'state changed while READY');
  // READY is an exact save point
  const snap = sim.snapshot(), sim2 = makeSim(); sim2.setHooks({ ...recorder().hooks, coopTaken: () => taken.slice(), coopReady() {} });
  sim2.load(JSON.parse(JSON.stringify(snap)));
  for (let i = 0; i < 5; i++) if (!sim2.S.pending) sim2.tick(1);
  const v2 = sim2.coop();
  if (!v2 || !v2.ready || v2.hero !== v.hero) fail(seed, 'READY snapshot did not load back to READY');
}

for (let n = 0; n < N; n++) {
  const seed = 9000 + n * 13;
  // taken lists: none · 3 classes · 6 of 7 normal classes (forces the last one or a special class)
  const k = n % 3, taken = k === 0 ? [] : k === 1 ? ['sword', 'bow', 'lance'] : CLASSES.filter((_, i) => i !== n % 7);
  try { run(seed, taken); } catch (e) { fail(seed, 'threw ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join(' / ')); }
}
console.log(`co-op engine: READY ${stat.ready}/${N} · warAge ${Object.keys(stat.ages).sort((a, b) => a - b).join(',')} · classes ${JSON.stringify(stat.cls)}`);
if (fails.length) { console.log('FAIL:'); fails.slice(0, 15).forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS');
