// co-op M1 golden master: runs N lives with fixed seeds to the end with automatic choices and records the result as a fingerprint (sha256).
// Even after the engine is changed, the same seed → the same life must come out (single-player preservation check).
//   node dev/coop/golden.js <html> --write <out.json>     create the baseline
//   node dev/coop/golden.js <html> --check <golden.json>  compare with the baseline (exit 1 if different)
// Scenarios: normal · forced Black Grail · forced Beast · other era/gender/length. Ghost pairs (pairs from other devices) are off (server-dependent).
const crypto = require('crypto'), fs = require('fs');
const { load, recorder, stable } = require('./simload');

const [file, mode, out] = process.argv.slice(2);
const N = +(process.env.GOLDEN_N || 60);
const SETS = [
  { name: 'plain', crisis: false, life: {} },
  { name: 'black', crisis: 'black', life: {} },
  { name: 'beast', crisis: 'beast3R', life: {} },
  { name: 'past40f', crisis: false, life: { era: 'past', sex: 'f', len: 40 } },
  { name: 'future_m', crisis: false, life: { era: 'future', sex: 'm' } },
];
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

function runSet(set) {
  const { Sim } = load(file, { crisis: set.crisis, ghostP: 0 });
  const res = {};
  for (let n = 0; n < N; n++) {
    const seed = 9000 + n * 37;
    const { rec, hooks } = recorder();
    Sim.setHooks(hooks);
    let err = null, steps = 0;
    try {
      Sim.newLife({ seed, len: 20, ...set.life }); Sim.start();
      while (Sim.S && !Sim.S.dead && steps++ < 400000) {
        if (Sim.S.pending) Sim.resolve(Sim.autoChoice(Sim.S.pending), 'x');
        else Sim.tick(1);
      }
    } catch (e) { err = String(e && e.message || e); }
    const S = Sim.S;
    const logTxt = rec.log.map(e => (e.k || '') + '|' + (e.t || '')).join('\n');
    // ts (Date.now) in record() is wall-clock time, so it is excluded
    const ends = rec.ends.map(r => { const { ts, ...x } = r || {}; return x; });
    res[seed] = {
      s: sha(stable(S)), l: sha(logTxt), d: sha(rec.dec.join('\n')), e: sha(stable(ends)),
      n: rec.log.length, age: S && S.age, war: S && S.flags && S.flags.war || null, err,
    };
  }
  return res;
}

const t0 = Date.now(), all = {};
for (const set of SETS) all[set.name] = runSet(set);
const secs = ((Date.now() - t0) / 1000).toFixed(1);

if (mode === '--write') {
  fs.writeFileSync(out, JSON.stringify({ n: N, sets: all }, null, 1));
  const errs = Object.values(all).flatMap(s => Object.values(s)).filter(r => r.err).length;
  console.log(`wrote ${out}: ${SETS.length}×${N} lives in ${secs}s, errors ${errs}`);
} else if (mode === '--check') {
  const g = JSON.parse(fs.readFileSync(out, 'utf8')).sets;
  let bad = 0, tot = 0;
  for (const k in g) for (const seed in g[k]) {
    tot++; const a = g[k][seed], b = all[k] && all[k][seed];
    const diff = !b ? ['missing'] : ['s', 'l', 'd', 'e', 'err'].filter(f => a[f] !== b[f]);
    if (diff.length) { bad++; if (bad <= 10) console.log(`DIFF ${k}/${seed}: ${diff.join(',')}  base n=${a.n} age=${a.age} war=${a.war}  now n=${b && b.n} age=${b && b.age} war=${b && b.war} ${b && b.err || ''}`); }
  }
  console.log(`${tot - bad}/${tot} identical (${secs}s)`);
  process.exit(bad ? 1 : 0);
} else {
  console.log('usage: golden.js <html> --write|--check <json>'); process.exit(2);
}
