// co-op 시험 한 번에 돌리기.  node dev/coop/run_all.js [html] [--selftest] [--quick]
//   기본: public/index.html에 모든 시험을 돌리고, 하나라도 실패하면 exit 1.
//   --selftest: 엔진 사본(임시 폴더)에 일부러 버그를 하나씩 심고, 그 버그를 잡아야 할 시험이 정말 실패하는지 본다.
//               잡지 못한 버그가 있으면 exit 1 (시험이 헛돌지 않는다는 확인).
//   --quick: 기존 dev/sim.js 연기 시험을 뺀다.
// 원래 엔진(c604f85)은 git에서 꺼내 임시 폴더에 둔다. 프로젝트 파일은 건드리지 않는다.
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
// dev/sim.js는 늘 exit 0이라 출력의 err 수로 판정한다
const simSmoke = (file, n, opt) => { const r = node('dev/sim.js', [file, String(n), ...(opt ? [JSON.stringify(opt)] : [])]); let j = null; try { j = JSON.parse(r.out.split('\n')[0]); } catch (e) {} return { ...r, code: r.code === 0 && j && j.err === 0 && j.lives === n ? 0 : 1 }; };

// 원래 엔진과 그 엔진이 만든 저장 묶음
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

// 일부러 심는 버그: [이름, 바꿀 글, 바꾼 글, 이 버그를 잡아야 하는 시험들]
const MUTANTS = [
  ['extra RNG draw at day start', 'function dayStart(){', 'function dayStart(){ rnd();', ['golden', 'golden_prod']],
  // (RNG_AFTER 되돌리기를 빼는 버그는 넣지 않는다: 지금 재개 지점에서는 결정을 다시 만들 때 rngB로 똑같이 뽑거나(전쟁) 난수를 안 써서(삶 · 에필로그)
  //  되돌리기 전과 후의 상태가 같다 — 어떤 시험으로도 드러나지 않는 안전장치)
  ['saves no longer carry RNG state', 'if(R&&R.get) c.rng=R.get(); if(RNG_B', 'if(RNG_B', ['resume', 'resume_kinds']],
  ['war checkpoint rebuilt without rngB', 'if(RNG_B!=null) R=mulberry(RNG_B); }', '}', ['resume', 'resume_kinds']],
  ['old-save reseed changed', 'R=mulberry((data.seed+data.age*7919', 'R=mulberry((data.seed+data.age*7917', ['saves']],
  ['RNG drawn per small tick', 'const sp=dt*S.speed;', 'const sp=dt*S.speed; if(dt<1) rnd();', ['dt']],
  ['RNG shared between instances', 'R = mulberry(seed);', 'R = globalThis.__SHARED_R = (globalThis.__SHARED_R || mulberry(seed));', ['iso']],
];
const GATE = { golden: 0, golden_prod: 1, saves: 2, iso: 3, resume: 4, resume_kinds: 5, dt: 6 };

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
