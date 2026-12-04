// co-op M1: save compatibility test. Checks the new engine continues saves (snapshots) made by the original engine unchanged.
//   node dev/coop/saves.js <base.html> --write <fixtures.json>   with the original engine, make a save bundle + fingerprints of the continued results
//   node dev/coop/saves.js <new.html>  --check <fixtures.json>   whether the new engine loads the same saves and ends with the same results
// Save points: life · war (day/night decisions, first meeting) · epilogue (epi). These saves have no rng field = saves from before the update.
const crypto = require('crypto'), fs = require('fs');
const { load, recorder, stable } = require('./simload');
const [file, mode, out] = process.argv.slice(2);
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const N = +(process.env.SAVES_N || 30);

function finish(Sim) {
  let steps = 0;
  while (Sim.S && !Sim.S.dead && steps++ < 400000) {
    if (Sim.S.pending) Sim.resolve(Sim.autoChoice(Sim.S.pending), 'x'); else Sim.tick(1);
  }
}
function fpOf(Sim, rec) {
  const S = Sim.S;
  return { s: sha(stable(S)), l: sha(rec.log.map(e => (e.k || '') + '|' + (e.t || '')).join('\n')), age: S.age, war: S.flags.war || null };
}
// Load one save fresh and run to the end
function continueFrom(Sim, save) {
  const { rec, hooks } = recorder(); Sim.setHooks(hooks);
  Sim.load(JSON.parse(JSON.stringify(save))); finish(Sim);
  return fpOf(Sim, rec);
}

if (mode === '--write') {
  const { Sim } = load(file, { crisis: false, ghostP: 0 });
  const saves = [];
  for (let n = 0; n < N; n++) {
    const seed = 5100 + n * 53, got = { life: 0, war: 0, epi: 0 };
    Sim.setHooks(recorder().hooks);
    Sim.newLife({ seed, len: 20 }); Sim.start();
    let steps = 0, k = 0;
    while (Sim.S && !Sim.S.dead && steps++ < 400000) {
      const S = Sim.S;
      if (S.pending) {
        k++;
        const ph = S.phase;
        if (got[ph] < 2 && k % (ph === 'life' ? 5 : 3) === 0) {
          const sv = Sim.snapshot();
          if (sv) { got[ph]++; saves.push({ seed, ph, k, day: S.war ? S.war.day : null, tod: S.war ? S.war.tod : null, save: sv }); }
        }
        Sim.resolve(Sim.autoChoice(S.pending), 'x');
      } else Sim.tick(1);
    }
  }
  // Result continued with the original engine
  const { Sim: S2 } = load(file, { crisis: false, ghostP: 0 });
  for (const f of saves) f.fp = continueFrom(S2, f.save);
  fs.writeFileSync(out, JSON.stringify(saves));
  const by = saves.reduce((m, f) => ((m[f.ph] = (m[f.ph] || 0) + 1), m), {});
  console.log(`wrote ${saves.length} saves ${JSON.stringify(by)} → ${out}`);
} else if (mode === '--check') {
  const saves = JSON.parse(fs.readFileSync(out, 'utf8'));
  const { Sim } = load(file, { crisis: false, ghostP: 0 });
  let bad = 0; const by = {};
  for (const f of saves) {
    let fp, err = null;
    try { fp = continueFrom(Sim, f.save); } catch (e) { err = String(e && e.message || e); }
    const ok = !err && fp.s === f.fp.s && fp.l === f.fp.l;
    by[f.ph] = by[f.ph] || [0, 0]; by[f.ph][1]++; if (ok) by[f.ph][0]++;
    if (!ok) { bad++; if (bad <= 8) console.log(`DIFF seed ${f.seed} ${f.ph} k${f.k}: ${err || JSON.stringify(f.fp) + ' → ' + JSON.stringify(fp)}`); }
  }
  console.log(`${saves.length - bad}/${saves.length} old saves continue identically ${JSON.stringify(by)}`);
  process.exit(bad ? 1 : 0);
} else { console.log('usage: saves.js <html> --write|--check <json>'); process.exit(2); }
