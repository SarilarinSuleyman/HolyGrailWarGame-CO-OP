// co-op M3: life-core (public/coop/life-core.js) against the real engine, without a server.
//   node dev/coop/m3/life.js [public/index.html] [N]
// 1) dry run = real: at every decision that could summon, the dry run's servant equals what the real resolve gives (same taken list)
// 2) race: 7 players play interleaved against an in-memory claim server (unique classes, random latency).
//    Everyone reaches READY, all 7 classes differ, no claim is ever overwritten.
const path = require('path');
const { load, recorder } = require('../simload');
const { createLife, dryResolve } = require('../../../public/coop/life-core.js');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html'), N = +(process.argv[3] || 40);
const { makeSim } = load(file, { ghostP: 0 });
const fails = [];
const CLASSES = ['sword', 'bow', 'lance', 'rider', 'caster', 'shadow', 'berserk'];

function newSim(seed, extra) {
  const sim = makeSim(), r = recorder();
  sim.setHooks({ ...r.hooks, ...extra });
  sim.newLife({ seed, len: 20, coop: true }); sim.start();
  return sim;
}

// ---- 1) dry run = real
let checks = 0, summons = 0;
for (let n = 0; n < N; n++) {
  const seed = 7100 + n * 11, taken = n % 2 ? [] : CLASSES.filter((_, i) => i !== n % 7 && i !== (n + 3) % 7);
  const sim = newSim(seed, { coopTaken: () => taken.slice(), coopReady() {} });
  let g = 0;
  while (sim.S && !sim.S.dead && g++ < 3000000) {
    const v = sim.coop(); if (v.ready) break;
    const S = sim.S;
    if (S.pending) {
      const i = sim.autoChoice(S.pending);
      if (!v.summoned && S.age >= S.warAge) {
        let dr; try { dr = dryResolve(sim, makeSim, i, 'x', taken); } catch (e) { fails.push(`seed ${seed}: dry run threw ${e.message}`); break; }
        checks++;
        if (dr && dr.unknown) { fails.push(`seed ${seed}: dry run could not reproduce '${S.pending.title}'`); break; }
        sim.resolve(i, 'x');
        const got = sim.S.hero || null, want = dr ? dr.hero : null;
        if (got !== want) { fails.push(`seed ${seed}: dry run ${want} ≠ real ${got} at '${S.pending ? '' : ''}'`); break; }
        if (got) summons++;
      } else sim.resolve(i, 'x');
    } else sim.tick(1);
  }
}
console.log(`dry run = real: ${checks} decisions checked, ${summons} summons matched`);

// ---- 2) race against an in-memory claim server
function fakeServer(rng) {
  const owner = {};   // cls → player
  return {
    owner,
    claim(pid, cls, hero) {
      return new Promise(res => setTimeout(() => {
        const cur = Object.keys(owner).find(c => owner[c] === pid);
        if (owner[cls] && owner[cls] !== pid) return res({ ok: false, code: 'class_taken', taken: Object.keys(owner).filter(c => owner[c] !== pid) });
        if (cur && cur !== cls) delete owner[cur];
        owner[cls] = pid; res({ ok: true });
      }, Math.floor(rng() * 6)));
    },
    takenFor: pid => Object.keys(owner).filter(c => owner[c] !== pid),
  };
}
async function race(seed0) {
  let s = seed0; const rng = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const srv = fakeServer(rng), P = [];
  for (let k = 0; k < 7; k++) {
    const p = { pid: 'p' + k, ready: null };
    p.sim = makeSim(); const r = recorder();
    p.life = createLife({ Sim: p.sim, makeSim, claim: (c, h) => srv.claim(p.pid, c, h), progress() {}, ready: e => { p.ready = e; } });
    p.sim.setHooks({ ...r.hooks, ...p.life.hooks });
    p.sim.newLife({ seed: seed0 * 31 + k * 977, len: 20, coop: true }); p.sim.start();
    P.push(p);
  }
  // Interleave: each step, a random player advances; all are pushed to the summon at roughly the same time
  let guard = 0;
  while (P.some(p => !p.ready) && guard++ < 4000000) {
    const p = P[Math.floor(rng() * 7)];
    if (p.ready || p.life.st.busy) { await new Promise(r => setImmediate(r)); continue; }
    if (seed0 % 2 === 0 && rng() < 0.2) p.life.setTaken(srv.takenFor(p.pid));   // odd rooms: the room view never arrives (stale lists force server-side conflicts)
    const S = p.sim.S;
    if (S.pending) { const pr = p.life.resolve(p.sim.autoChoice(S.pending), 'x'); if (rng() < 0.5) await pr; }
    else p.sim.tick(1);
  }
  const cls = P.map(p => p.ready && p.ready.cls);
  if (P.some(p => !p.ready)) return fails.push(`race ${seed0}: not everyone reached READY`);
  if (new Set(cls).size !== 7) fails.push(`race ${seed0}: duplicate classes ${cls}`);
  for (const p of P) if (srv.owner[p.ready.cls] !== p.pid) fails.push(`race ${seed0}: ${p.pid} has ${p.ready.cls} but the server says ${srv.owner[p.ready.cls]}`);
  return { cls, conflicts: P.reduce((a, p) => a + p.life.st.conflicts, 0), warns: P.map(p => p.life.st.warn).filter(Boolean) };
}
(async () => {
  let conf = 0; const R = +(process.env.RACES || 12), warns = [];
  for (let k = 0; k < R; k++) { const r = await race(500 + k); if (r && r.cls) { conf += r.conflicts; warns.push(...r.warns); } }
  console.log(`race: ${R} rooms × 7 players, ${conf} class conflicts resolved by re-roll${warns.length ? ', warnings ' + warns.join(',') : ''}`);
  if (warns.length) fails.push('warnings: ' + warns.join(','));
  if (fails.length) { console.log('FAIL:'); fails.slice(0, 15).forEach(f => console.log('  ' + f)); process.exit(1); }
  console.log('PASS');
})();
