// co-op M1.1: tick(dt)를 어떻게 잘라 불러도 같은 생이 나오는가(화면은 프레임마다 0.25초 이하 · 배속을 곱한 dt로 부른다).
//   node dev/coop/dt.js <html>
// 같은 시드를 dt=1(기준) · 0.25 · 무작위 프레임(16~250ms) · 2(8배속 프레임)로 돌려 비교한다.
// 시간 누적값(S.clock · S.growWait · S.war.qt · S.war.prog)만 다를 수 있다. 그 밖의 상태 · 결정 순서 · 기록 글이 다르면 exit 1.
const { load, recorder, sstable } = require('./simload');
const file = process.argv[2], N = +(process.env.DT_N || 15);
const { makeSim } = load(file, { ghostP: 0 });   // 위기는 강제하지 않는다(실제 플레이 경로)
if (!makeSim) { console.log('FAIL: makeSim not found'); process.exit(1); }
const TIMING = new Set(['S.clock', 'S.growWait', 'S.war.qt', 'S.war.prog']);

function run(seed, dtOf) {
  const sim = makeSim(), r = recorder(); sim.setHooks(r.hooks); sim.newLife({ seed, len: 20 }); sim.start();
  let g = 0, i = 0;
  while (sim.S && !sim.S.dead && g++ < 3000000) { if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(dtOf(i++)); }
  return { S: JSON.parse(sstable({ ...sim.S, log: undefined })), dec: r.rec.dec, log: r.rec.log.map(e => (e.k || '') + '|' + (e.t || '')) };
}
function diffs(x, y, p, out) {
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === 'object' && typeof y === 'object') { for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) diffs(x[k], y[k], p + '.' + k, out); }
  else if (!TIMING.has(p)) out.push(`${p}: expected ${JSON.stringify(x)?.slice(0, 80)} got ${JSON.stringify(y)?.slice(0, 80)}`);
}
let lcgS = 1; const lcg = () => (lcgS = (lcgS * 1103515245 + 12345) % 2147483648) / 2147483648;
const MODES = { 'dt=0.25': () => 0.25, 'frames 16-250ms': () => 0.016 + lcg() * 0.234, 'dt=2 (8x speed)': () => 2 };
const res = {}, fails = [];
for (let n = 0; n < N; n++) {
  const seed = 300 + n * 7, base = run(seed, () => 1);
  for (const [m, f] of Object.entries(MODES)) {
    lcgS = seed; const r = run(seed, f), out = [];
    diffs(base.S, r.S, 'S', out);
    if (base.dec.join('\n') !== r.dec.join('\n')) out.push(`decision sequence differs (expected ${base.dec.length}, got ${r.dec.length})`);
    if (base.log.join('\n') !== r.log.join('\n')) out.push(`log text differs (expected ${base.log.length} entries, got ${r.log.length})`);
    res[m] = res[m] || [0, 0]; res[m][1]++; if (!out.length) res[m][0]++; else fails.push(`seed ${seed} ${m}: ${out.slice(0, 3).join(' | ')}`);
  }
}
console.log('dt independence (identical to dt=1, ignoring timing accumulators): ' + Object.entries(res).map(([m, [a, b]]) => `${m} ${a}/${b}`).join(' · '));
if (fails.length) { console.log(`FAIL: ${fails.length} run(s) differ:`); fails.slice(0, 10).forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS');
