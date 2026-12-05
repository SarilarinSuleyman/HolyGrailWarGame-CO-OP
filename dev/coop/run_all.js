// Run all co-op tests at once.  node dev/coop/run_all.js [html] [--selftest] [--quick]
//   Default: runs every test on public/index.html; exit 1 if any fail.
//   --selftest: plants bugs one at a time in an engine copy (temp folder) and checks the tests that should catch each bug really fail.
//               exit 1 if any bug is not caught (confirms the tests are not running idle).
//   --quick: skips the existing dev/sim.js smoke test.
// The original engine (c604f85) is taken from git into a temp folder. Project files are not touched.
const { spawnSync, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..'), HERE = __dirname;
const args = process.argv.slice(2), html = path.resolve(args.find(a => !a.startsWith('--')) || path.join(ROOT, 'public/index.html'));
const SELF = args.includes('--selftest'), QUICK = args.includes('--quick');
const BASE_COMMIT = 'c604f85';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cupnight-coop-'));

function node(script, argv, env = {}) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(script.startsWith('dev/') ? ROOT : HERE, script), ...argv], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 << 20 });
  return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim(), secs: ((Date.now() - t0) / 1000).toFixed(0) };
}
// dev/sim.js always exits 0, so it is judged by the err count in its output
const simSmoke = (file, n, opt) => { const r = node('dev/sim.js', [file, String(n), ...(opt ? [JSON.stringify(opt)] : [])]); let j = null; try { j = JSON.parse(r.out.split('\n')[0]); } catch (e) {} return { ...r, code: r.code === 0 && j && j.err === 0 && j.lives === n ? 0 : 1 }; };

// The original engine and the save bundle it produced
function prepareBase() {
  const base = path.join(TMP, 'base.html');
  fs.writeFileSync(base, execFileSync('git', ['show', `${BASE_COMMIT}:public/index.html`], { cwd: ROOT, maxBuffer: 64 << 20 }));
  const saves = path.join(TMP, 'saves.json');
  const w = node('saves.js', [base, '--write', saves]);
  if (w.code !== 0) throw new Error('could not build old-save fixtures:\n' + w.out);
  return { base, saves };
}

function suite(file, fx) {
  return [
    ['golden (forced scenarios, 300 lives)', () => node('golden.js', [file, '--check', path.join(HERE, 'golden.base.json')])],
    ['golden_prod (production defaults, 120 lives)', () => node('golden_prod.js', [file, '--check', path.join(HERE, 'golden.prod.base.json')])],
    ['old saves (160 saves from c604f85)', () => node('saves.js', [file, '--check', fx.saves])],
    ['isolation (two instances)', () => node('iso.js', [file])],
    ['resume (exact save points)', () => node('resume.js', [file])],
    ['resume by kind', () => node('resume_kinds.js', [file])],
    ['dt chunking independence', () => node('dt.js', [file])],
    ['co-op M3 engine (life phase)', () => node('m3/engine.js', [file, QUICK ? '24' : '60'])],
    ['co-op M3 life-core (dry run, class races)', () => node('m3/life.js', [file, QUICK ? '12' : '30'])],
    ['co-op M4.1 shared war (engines on one room clock)', () => node('m4/war.js', [file, QUICK ? '6' : '10', '3'])],
    ['co-op crises shared by the room (Black Grail, Beast III/R)', () => { const a = node('m4/war.js', [file, '3', '3', '--crisis=black']), b = node('m4/war.js', [file, '3', '3', '--crisis=beast']); return { code: a.code || b.code, out: a.out + ' · ' + b.out, secs: String(+a.secs + +b.secs) }; }],
    ['co-op crisis boss: all masters stand together (truce: no raids while Kiara or the black Grail stands)', () => { const a = node('m4/pvp.js', [file, '3', '3', '--boss=beast']), b = node('m4/pvp.js', [file, '3', '3', '--boss=black']); return { code: a.code || b.code, out: a.out + ' · ' + b.out, secs: String(+a.secs + +b.secs) }; }],
    ['co-op M4.2 · C2 live battles (server battles on the night board, final bracket)', () => node('m4/pvp.js', [file, QUICK ? '6' : '8', '4'])],
    ['co-op M5 shared post-war life (engines on one year clock)', () => node('m5/epi.js', [file, QUICK ? '3' : '6', '3'])],
    ['combat core (dev/combat/core_test.js)', () => node('dev/combat/core_test.js', [])],
    ['combat server bundle up to date (src/coop/combat.gen.js)', () => node('dev/combat/build_server.js', ['--check'])],
    ['combat balance (C9: win-rate spread of all servants ≤ 14 points)', () => node('dev/combat/balance.js', ['24', '--max-sd', '14'])],
    ['co-op C2 battle server (lockstep · results · restart)', () => node('m4/battle.js', [])],
    // new checks go here, after the gated ones (GATE indexes the list above)
    ['turn combat core (C12: dev/combat/turn_test.js)', () => node('dev/combat/turn_test.js', [])],
    ['co-op C12 turn battle server (hidden choices · deadlines · reaction windows · replay · restart)', () => node('m4/tbattle.js', [])],
    ['turn combat balance (C12: win-rate spread of all servants ≤ 10 points)', () => node('dev/combat/turn_balance.js', ['24', '--max-sd', '10'])],
    ['co-op pre-war catalyst varies per player', () => node('m3/relic_variety.js', [file, QUICK ? '24' : '40'])],
    ['co-op C11/C12 NPC battles through the turn combat core (as the battle window runs them)', () => node('m4/war.js', [file, QUICK ? '3' : '4', '3', '--npc-rt'])],
    ['co-op epilogue family scenes (a married master with a newborn: first word, school, bedtime legend, leaving home)', () => node('m5/epi.js', [file, '4', '3', '--family'])],
    ['co-op M5 epilogue server (year clock · meetings · restart)', () => node('m5/server.js', [])],
    ['co-op battle news for the players not in a battle (detail by intel)', () => node('m4/watch.js', [file])],
    ['co-op bond scenes (every servant with its own lines · the morning after the bond held · rivals · a quiet night)', () => node('m4/bond.js', [file])],
    ['magecraft balance with real masters (5 spells at levels 1–3, passives: every spell within 6 points of 50 %)', () => node('dev/combat/spell_balance.js', ['800', '--max', '6'])],
    ...(QUICK ? [] : [
      ['dev/sim.js smoke (30 lives)', () => simSmoke(file, 30)],
      ['dev/sim.js smoke beast (15)', () => simSmoke(file, 15, { crisis: 'beast3R' })],
      ['dev/sim.js smoke black (15)', () => simSmoke(file, 15, { crisis: 'black' })],
    ]),
  ];
}

function runTests(list) {
  const rows = [];
  for (const [name, fn] of list) {
    process.stdout.write(`… ${name}\r`);
    let r; try { r = fn(); } catch (e) { r = { code: 1, out: String(e.stack || e), secs: '0' }; }
    const ok = r.code === 0;
    rows.push({ name, ok, r });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${r.secs}s)`);
    const tail = r.out.split('\n').filter(Boolean);
    (ok ? tail.slice(-1) : tail.slice(-12)).forEach(l => console.log('      ' + l));
  }
  return rows;
}

// Deliberately planted bugs: [name, text to change, changed text, tests that must catch this bug]
const MUTANTS = [
  ['extra RNG draw at day start', 'function dayStart(){', 'function dayStart(){ rnd();', ['golden', 'golden_prod']],
  // (No bug that removes the RNG_AFTER restore: at the current resume points, rebuilding the decision either draws the same with rngB (war) or uses no RNG (life · epilogue),
  //  so the state is the same before and after the restore — a safeguard no test can expose)
  ['saves no longer carry RNG state', 'if(R&&R.get) c.rng=R.get(); if(RNG_B', 'if(RNG_B', ['resume', 'resume_kinds']],
  ['war checkpoint rebuilt without rngB', 'if(RNG_B!=null) R=mulberry(RNG_B); }', '}', ['resume', 'resume_kinds']],
  ['old-save reseed changed', 'R=mulberry((data.seed+data.age*7919', 'R=mulberry((data.seed+data.age*7917', ['saves']],
  ['RNG drawn per small tick', 'const sp=dt*S.speed;', 'const sp=dt*S.speed; if(dt<1) rnd();', ['dt']],
  ['RNG shared between instances', 'R = mulberry(seed);', 'R = globalThis.__SHARED_R = (globalThis.__SHARED_R || mulberry(seed));', ['iso']],
  // co-op M3 (single-player suites must stay green: these only break the co-op path)
  ['co-op class gate removed', 'cok=x=>!ctk||!ctk.includes(x.cls)', 'cok=x=>true', ['m3engine', 'm3life']],
  ['co-op death before the war', 'if(S.coop&&!S.hero){ S.st.health=Math.max(1,S.st.health); return; }', '', ['m3engine']],
  // co-op M4.1
  ['co-op day gate removed', 'if(w.cw&&cwDayGate()) return;', '', ['m4war']],
  ['co-op host ignores reports', 'if(cwHost()) for(const r of (H.coopReports', 'if(false) for(const r of (H.coopReports', ['m4war']],
  ['co-op death leaves no final report', 'if(S.coop&&S.war&&S.war.cw) cwReport();', '', ['m4war']],
  // co-op M4.2
  ['co-op battle result never read (C2)', 'const r=pvpRes(v); if(r){ pvpEnd(v,r); return; }', '', ['m4pvp']],
  ['co-op battle loser keeps the servant (C2)', 'myHeroDown({hero:bx?bx.hero', '(x=>x)({hero:bx?bx.hero', ['m4pvp']],
  ['co-op final battle skipped (C4)', 'if(br&&w.heroAlive&&!S.dead){ w.queue.push(()=>pvpFinal()); return; }', '', ['m4pvp']],
  ['co-op raid on an ally is not a betrayal', '{ const p=pk(a,t); if(p){', '{ const p=null; if(p){', ['m4pvp']],
  ['co-op master in two duels a night', "if(used.has(t)){ const o=out.find(", "if(false){ const o=out.find(", ['m4pvp']],
  // co-op M5
  ['co-op epilogue year gate removed', 'room=Math.max(0,cxOpen()-cxYrs())', 'room=1e9', ['m5epi']],
  ['co-op mana upkeep not charged', 'if(mkHome()&&!S.dead) mkYear();', '', ['m5epi']],
  ['co-op mana-kept servant lives like one who stayed', 'const stayHome=()=>!!S.flags.stay&&', 'const stayHome=()=>(!!S.flags.stay||!!S.flags.manaKeep)&&', ['m5epi']],
];
const GATE = { golden: 0, golden_prod: 1, saves: 2, iso: 3, resume: 4, resume_kinds: 5, dt: 6, m3engine: 7, m3life: 8, m4war: 9, m4pvp: 10, m5epi: 11 };

function main() {
  console.log(`engine: ${path.relative(ROOT, html) || html}\ntemp:   ${TMP}`);
  const fx = prepareBase();
  if (!SELF) {
    const rows = runTests(suite(html, fx));
    const bad = rows.filter(r => !r.ok);
    console.log(`\n${rows.length - bad.length}/${rows.length} passed${bad.length ? ' — FAILED: ' + bad.map(r => r.name).join(', ') : ''}`);
    return bad.length ? 1 : 0;
  }
  // selftest
  const src = fs.readFileSync(html, 'utf8');
  let missed = 0;
  for (const [name, from, to, gates] of MUTANTS) {
    if (!src.includes(from)) { console.log(`SELFTEST ERROR: mutation "${name}" target text not found`); missed++; continue; }
    const file = path.join(TMP, 'mutant.html');
    fs.writeFileSync(file, src.replace(from, to));
    console.log(`\n== mutant: ${name}`);
    const all = suite(file, fx);
    const rows = runTests(gates.map(g => all[GATE[g]]));
    const caught = rows.filter(r => !r.ok).length;
    console.log(`   ${caught === rows.length ? 'CAUGHT' : 'MISSED'}: ${caught}/${rows.length} expected gates failed`);
    if (caught !== rows.length) missed++;
  }
  console.log(`\nselftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught by their gates`);
  return missed ? 1 : 0;
}

let code = 1;
try { code = main(); } catch (e) { console.log('RUNNER ERROR: ' + (e.stack || e)); code = 1; }
finally { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} }
process.exit(code);
