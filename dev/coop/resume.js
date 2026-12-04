// co-op M1 / M1.1: does the same life continue after save → load.
//   node dev/coop/resume.js <html>            exit 1 if even one exact save point diverges
//   node dev/coop/resume.js <html> --measure  only measures (for comparison, where everything diverging is normal as with the original engine)
// Run life U, snapshot at decision k → U continues to the end. A new instance V loads that save and runs to the end.
// Compare: final state (core) · order of decision titles after loading (V's first decision is the re-shown one, so it is excluded).
// Only exact save points are tested. Rewind points (ckpt: in-war events · battles, things that happened after showing the decision) by design return to
// the previous checkpoint, so only counts are reported.
// A new instance per test: the engine has values that persist across lives (TIP_SEEN), so running several lives in one instance mixes in traces of earlier lives.
const { load, recorder, core, isExact, finish, firstDiff } = require('./simload');
const [file, flag] = process.argv.slice(2);
const N = +(process.env.RESUME_N || 40), measure = flag === '--measure';
const L0 = load(file, { crisis: false, ghostP: 0 });
const fresh = () => (L0.makeSim ? L0.makeSim() : load(file, { crisis: false, ghostP: 0 }).Sim);

const by = {}, fails = [];
let exactTot = 0, exactOk = 0, ckpt = 0;
for (let n = 0; n < N; n++) {
  const seed = 7700 + n * 41;
  for (const want of ['life', 'war', 'epi']) {
    const U = fresh(), V = fresh();
    const r1 = recorder(); U.setHooks(r1.hooks); U.newLife({ seed, len: 20 }); U.start();
    let g = 0, k = 0, sv = null, mark = 0, exact = false, title = '';
    while (U.S && !U.S.dead && g++ < 400000) {
      if (U.S.pending) {
        if (!sv && U.S.phase === want && ++k === (want === 'life' ? 6 : 4)) {
          sv = U.snapshot(); mark = r1.rec.dec.length; title = U.S.pending.title;
          if (sv) { sv = JSON.parse(JSON.stringify(sv)); exact = isExact(sv, U.S); }
        }
        U.resolve(U.autoChoice(U.S.pending), 'x');
      } else U.tick(1);
    }
    if (!sv) continue;
    const decU = r1.rec.dec.slice(mark), endU = core(U.S);
    const r2 = recorder(); V.setHooks(r2.hooks); V.load(sv); finish(V);
    const decV = r2.rec.dec.slice(1);
    const stateOk = core(V.S) === endU, di = firstDiff(decU, decV), ok = stateOk && di < 0;
    const key = want + (exact ? ':exact' : ':ckpt');
    by[key] = by[key] || [0, 0]; by[key][1]++; if (ok) by[key][0]++;
    if (!exact) { ckpt++; continue; }
    exactTot++; if (ok) { exactOk++; continue; }
    fails.push(`seed ${seed} ${want} (saved at "${title}")\n    expected: ${decU.length} later decisions, end age ${U.S.age}, war ${U.S.flags.war || 'none'}\n    actual:   ${decV.length} later decisions, end age ${V.S.age}, war ${V.S.flags.war || 'none'}` +
      `\n    state ${stateOk ? 'same' : 'DIFFERENT'}; decisions ${di < 0 ? 'same' : `diverge at #${di}: expected "${decU[di]}" got "${decV[di]}"`}`);
  }
}
const summary = Object.entries(by).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(' · ');
console.log(`resume: exact save points ${exactOk}/${exactTot} identical · rollback (ckpt) points ${ckpt}, not gated\n  ${summary}`);
if (measure) process.exit(0);
if (!exactTot) { console.log('FAIL: no exact save points were sampled (test did not exercise anything)'); process.exit(1); }
if (fails.length) { console.log(`FAIL: ${fails.length} exact resume(s) diverged:`); fails.slice(0, 10).forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS');
