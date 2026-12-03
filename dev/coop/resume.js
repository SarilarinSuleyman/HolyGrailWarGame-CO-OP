// co-op M1 / M1.1: 저장 → 불러오기 뒤에 같은 생이 이어지는가.
//   node dev/coop/resume.js <html>            정확한 저장 지점이 하나라도 어긋나면 exit 1
//   node dev/coop/resume.js <html> --measure  재기만 한다(원래 엔진처럼 다 어긋나는 게 정상인 비교용)
// 생 U를 돌리다 결정 k에서 snapshot → U는 그대로 끝까지. 새 인스턴스 V는 그 저장을 불러 끝까지.
// 비교: 끝난 상태(core) · 불러온 뒤 나온 결정 제목 순서(V의 첫 결정은 다시 띄운 그 결정이라 뺀다).
// 정확한 저장 지점(exact)만 시험한다. 되감기 지점(ckpt: 전쟁 중 사건 · 전투, 결정을 띄운 뒤 생긴 일)은 설계상 앞 체크포인트로
// 돌아가므로 숫자만 보고한다.
// 시험마다 새 인스턴스: 엔진 안에 생을 넘어 남는 값(TIP_SEEN)이 있어 한 인스턴스로 여러 생을 돌리면 앞 생의 흔적이 섞인다.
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
