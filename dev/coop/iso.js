// co-op M1: two makeSim() instances in one Node process (one vm context) do not share state.
//   node dev/coop/iso.js <html>
// Checks: (1) running two instances alternately step by step gives the same results as running each alone (S · RNG · pending decision · queue · checkpoint)
//       (2) newLife / load / resolve / snapshot on one does not change the other's S · pending · war.queue
//       (3) with the same seed both instances live the same life (same data · same engine)
const crypto = require('crypto');
const { load, recorder, stable } = require('./simload');
const file = process.argv[2];
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const { makeSim } = load(file, { crisis: false, ghostP: 0 });
if (typeof makeSim !== 'function') { console.log('FAIL: makeSim not found'); process.exit(1); }

let fails = 0;
const check = (ok, msg) => { if (!ok) { fails++; console.log('FAIL', msg); } };
const step = I => { const S = I.sim.S; if (!S || S.dead) return false; if (S.pending) I.sim.resolve(I.sim.autoChoice(S.pending), 'x'); else I.sim.tick(1); I.n++; return true; };
const mk = seed => { const sim = makeSim(), r = recorder(); sim.setHooks(r.hooks); sim.newLife({ seed, len: 20 }); sim.start(); return { sim, rec: r.rec, n: 0 }; };
const fp = I => sha(stable(I.sim.S)) + ':' + sha(I.rec.log.map(e => e.t).join('\n'));
const solo = seed => { const I = mk(seed); while (step(I) && I.n < 400000); return fp(I); };

// (1) Alternating vs alone
const PAIRS = [[101, 202], [303, 303], [404, 505], [606, 707], [808, 909]];
for (const [a, b] of PAIRS) {
  const A = mk(a), B = mk(b);
  let guard = 0;
  // Occasionally run several steps on one side only — even with mismatched step counts there must be no cross-effect
  while ((step(A) | (guard % 7 === 0 ? (step(B), step(B)) : step(B))) && guard++ < 800000);
  check(fp(A) === solo(a), `interleaved A seed ${a} differs from solo`);
  check(fp(B) === solo(b), `interleaved B seed ${b} differs from solo`);
  if (a === b) check(fp(A) === fp(B), `same seed ${a} gives different lives`);
}

// (2) Whether operations on one leak to the other — park B with a pending decision during the war and move A around freely
{
  const B = mk(4242);
  let g = 0; while (!(B.sim.S.phase === 'war' && B.sim.S.pending && B.sim.S.war && B.sim.S.war.day >= 2) && step(B) && g++ < 400000);
  check(B.sim.S.phase === 'war' && B.sim.S.pending, 'could not park B at a war decision');
  const before = { s: stable(B.sim.S), p: B.sim.S.pending, q: B.sim.S.war.queue.slice(), snap: stable(B.sim.snapshot()) };
  const A = mk(17);
  for (let i = 0; i < 20000 && step(A); i++) if (i % 997 === 0) { const sv = A.sim.snapshot(); if (sv) A.sim.load(JSON.parse(JSON.stringify(sv))); }
  A.sim.newLife({ seed: 99, len: 20 }); A.sim.start();
  for (let i = 0; i < 5000 && step(A); i++);
  check(B.sim.S.pending === before.p, 'B pending object replaced by A');
  check(stable(B.sim.S) === before.s, 'B state changed by A');
  check(B.sim.S.war.queue.length === before.q.length && B.sim.S.war.queue.every((f, i) => f === before.q[i]), 'B war queue changed by A');
  check(stable(B.sim.snapshot()) === before.snap, 'B checkpoint (snapshot) changed by A');
  // Whether finishing B gives the same result as finishing from the same point without A (RNG sharing check)
  while (step(B) && B.n < 800000);
  const C = mk(4242); while (step(C) && C.n < 800000);
  check(fp(B) === fp(C), 'B continuation differs after A ran (shared RNG?)');
  check(A.sim.S !== B.sim.S, 'A and B share S');
}

// (3) Data tables are per instance (currently cloned). Changing one leaves the other unchanged
{ const X = makeSim(), Y = makeSim(); check(X.HEROES !== Y.HEROES, 'HEROES table shared between instances (unexpected for M1)'); }

console.log(fails ? `${fails} isolation check(s) failed` : `isolation OK: ${PAIRS.length} interleaved pairs + leak test + table check`);
process.exit(fails ? 1 : 0);
