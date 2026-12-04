// co-op M1.1: golden master under the same conditions as real play.
//   node dev/coop/golden_prod.js <html> --write <out.json>
//   node dev/coop/golden_prod.js <html> --check <golden.json>   (exit 1 if different · if coverage is insufficient)
// Differences from golden.js:
//   - crises are neither forced nor disabled (no globalThis.__FORCE_CRISIS → crisisRoll's natural occurrence path)
//   - same hooks as the screen: bias (servants not yet contracted in the codex = fresh, pickup on) · scn (Black Grail · Beast: nat/always/off)
//     the codex accumulates servants contracted in earlier lives, like the screen (deterministically within the same batch)
//   - choices: also picks non-auto choices (test RNG — separate from the engine RNG), some via autoChoice like the screen's auto-play
//   - fills text inputs (thoughts · wish · last words) · changes life focus (training · study …)
// The engine is not modified. Fingerprint = final state · log text · decision titles · result record (excluding wall-clock ts).
const crypto = require('crypto'), fs = require('fs');
const { load, recorder, stable } = require('./simload');
const [file, mode, out] = process.argv.slice(2);
const N = +(process.env.GOLDEN_PROD_N || 40);
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
// Test-side RNG (separate from the engine): mulberry32
const prng = a => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const TEXTS = ['', '집에 가고 싶다', 'I want to see the sea again', '모두가 살아남기를', '…', '다음 겨울에도'];
const SCN = [['nat', 'nat'], ['always', 'nat'], ['nat', 'always'], ['off', 'nat'], ['nat', 'off'], ['off', 'off']];
const SETS = [
  { name: 'prod_nat', scn: () => ['nat', 'nat'], life: () => ({}), autoP: 0.35 },
  { name: 'prod_scn', scn: n => SCN[n % SCN.length], life: () => ({}), autoP: 0.35 },
  { name: 'prod_mix', scn: n => SCN[(n * 7) % SCN.length], life: n => ({ len: n % 2 ? 40 : 20, sex: n % 3 ? 'f' : 'm', era: ['past', 'now', 'future'][n % 3] }), autoP: 0.1 },
];

function runSet(set) {
  const { Sim } = load(file, {});                 // No forcing knobs (__FORCE_* · __GHOST_P all at defaults)
  const contracted = new Set();                    // 'Contracted servants' in the screen's codex
  const FOCUS = Object.keys(Sim.FOCUS);
  const res = {}, cov = { lives: 0, wars: 0, crisis: {}, nonAuto: 0, auto: 0, texts: 0, focus: 0, freshAtSummon: 0, ends: {} };
  for (let n = 0; n < N; n++) {
    const seed = 21000 + n * 61, rnd = prng(seed ^ 0x51ab1e);
    const [black, beast] = set.scn(n);
    const { rec, hooks } = recorder();
    Sim.setHooks({
      ...hooks,
      scn: () => ({ black, beast }),
      bias: () => ({ fresh: Sim.HEROES.filter(h => !contracted.has(h.id)).map(h => h.id), pickup: true }),
    });
    let err = null, steps = 0, decs = 0, lastAge = -1, capped = false;
    try {
      Sim.newLife({ seed, len: 20, ...set.life(n) }); Sim.start();
      while (Sim.S && !Sim.S.dead && !capped) {
        if (++steps > 600000 || decs > 30000) { capped = true; break; }
        const S = Sim.S;
        if (S.pending) {
          const d = S.pending, ok = d.choices.map((c, i) => (c && !c.off ? i : -1)).filter(i => i >= 0);
          let i;
          if (!ok.length) i = 0;
          else if (rnd() < set.autoP) { i = Sim.autoChoice(d); cov.auto++; }
          else { i = ok[Math.floor(rnd() * ok.length)]; if (!d.choices[i].auto) cov.nonAuto++; }
          let text = '';
          if (d.input) { text = TEXTS[Math.floor(rnd() * TEXTS.length)]; if (text) cov.texts++; }
          decs++; Sim.resolve(i, text);
          continue;
        }
        if (S.phase === 'life' && S.age !== lastAge) {   // Occasionally change focus when the year turns (the screen's focus button)
          lastAge = S.age;
          if (S.age >= 6 && rnd() < 0.4) { const f = FOCUS[Math.floor(rnd() * FOCUS.length)]; const f0 = S.focus; Sim.setFocus(f); if (S.focus !== f0) cov.focus++; }
        }
        Sim.tick(1);
      }
      // Last words (input shown after death)
      if (Sim.S && Sim.S.dead && Sim.S.pending) Sim.resolve(Sim.autoChoice(Sim.S.pending), 'goodbye');
    } catch (e) { err = String((e && e.message) || e); }
    const S = Sim.S;
    if (S && S.hero) { if (!contracted.has(S.hero)) cov.freshAtSummon++; contracted.add(S.hero); }
    cov.lives++; if (S && S.war) cov.wars++;
    const ct = S && S.war && S.war.crisis && S.war.crisis.type; if (ct) cov.crisis[ct] = (cov.crisis[ct] || 0) + 1;
    const ek = (S && S.flags && S.flags.war) || 'none'; cov.ends[ek] = (cov.ends[ek] || 0) + 1;
    const logTxt = rec.log.map(e => (e.k || '') + '|' + (e.t || '')).join('\n');
    const ends = rec.ends.map(r => { const { ts, ...x } = r || {}; return x; });
    res[seed] = { s: sha(stable(S)), l: sha(logTxt), d: sha(rec.dec.join('\n')), e: sha(stable(ends)), n: rec.log.length, age: S && S.age, war: ek, scn: black + '/' + beast, capped, err };
  }
  return { res, cov };
}

const t0 = Date.now(), all = {}, covAll = {};
for (const set of SETS) { const r = runSet(set); all[set.name] = r.res; covAll[set.name] = r.cov; }
const secs = ((Date.now() - t0) / 1000).toFixed(1);

// Coverage: whether the paths this test targets were actually passed (if not, the test is running idle)
function coverageProblems() {
  const p = [], sum = k => Object.values(covAll).reduce((a, c) => a + c[k], 0);
  const nat = covAll.prod_nat.crisis;
  if (!Object.keys(nat).length) p.push('prod_nat: no natural crisis occurred (crisisRoll natural path not exercised)');
  if (!covAll.prod_scn.crisis.black || !covAll.prod_scn.crisis.beast3R) p.push('prod_scn: scenario "always" did not produce both crisis types');
  if (sum('nonAuto') < 1000) p.push(`non-auto choices too few (${sum('nonAuto')})`);
  if (sum('texts') < 20) p.push(`text inputs too few (${sum('texts')})`);
  if (sum('focus') < 100) p.push(`focus changes too few (${sum('focus')})`);
  if (sum('freshAtSummon') < 10) p.push(`bias: too few summons of uncontracted servants (${sum('freshAtSummon')})`);
  const errs = Object.values(all).flatMap(s => Object.values(s)).filter(r => r.err);
  if (errs.length) p.push(`${errs.length} lives threw: ${errs.slice(0, 3).map(r => r.err).join(' | ')}`);
  return p;
}
const covLine = () => Object.entries(covAll).map(([k, c]) => `${k}: lives ${c.lives} wars ${c.wars} crisis ${JSON.stringify(c.crisis)} nonAuto ${c.nonAuto} auto ${c.auto} texts ${c.texts} focus ${c.focus} freshSummon ${c.freshAtSummon} ends ${JSON.stringify(c.ends)}`).join('\n');

if (mode === '--write') {
  const probs = coverageProblems();
  fs.writeFileSync(out, JSON.stringify({ n: N, sets: all }, null, 1));
  console.log(`wrote ${out}: ${SETS.length}×${N} lives in ${secs}s\n${covLine()}`);
  if (probs.length) { console.log('COVERAGE PROBLEMS:\n  ' + probs.join('\n  ')); process.exit(1); }
} else if (mode === '--check') {
  const g = JSON.parse(fs.readFileSync(out, 'utf8')).sets;
  let bad = 0, tot = 0;
  for (const k in g) for (const seed in g[k]) {
    tot++; const a = g[k][seed], b = all[k] && all[k][seed];
    const diff = !b ? ['missing'] : ['s', 'l', 'd', 'e', 'err', 'capped'].filter(f => a[f] !== b[f]);
    if (diff.length) { bad++; if (bad <= 10) console.log(`FAIL ${k}/${seed}: differs in ${diff.join(',')}\n  expected n=${a.n} age=${a.age} war=${a.war} scn=${a.scn} err=${a.err}\n  actual   n=${b && b.n} age=${b && b.age} war=${b && b.war} scn=${b && b.scn} err=${b && b.err}`); }
  }
  const probs = coverageProblems();
  console.log(covLine());
  if (probs.length) console.log('FAIL coverage:\n  ' + probs.join('\n  '));
  console.log(`golden_prod: ${tot - bad}/${tot} identical (${secs}s)`);
  process.exit(bad || probs.length ? 1 : 0);
} else { console.log('usage: golden_prod.js <html> --write|--check <json>'); process.exit(2); }
