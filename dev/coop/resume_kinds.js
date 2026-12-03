// co-op M1.1: 재개 지점 종류마다 저장 → 불러오기가 정확한가.
//   node dev/coop/resume_kinds.js <html>
// 생마다 나오는 재개 지점 종류(war:day · war:night · war:outnight · war:meet · life:EV · life:GROW · life:FOCUS · life:ART ·
// life:GIFT · life:WAR · epi:EP2 …)의 첫 자리에서 저장하고, 새 인스턴스로 불러 끝까지 간 결과를 그대로 간 생과 비교한다.
// 정확한 저장 지점(isExact)이 어긋나면 실패(exit 1). 되감기 지점(ckpt)은 종류별 숫자만 보고한다
// (알려진 것: life:EV에서 advanceYear가 결정을 띄운 뒤 growNext를 정하는 경우 — M3/M4 과제).
// 꼭 나와야 하는 종류(REQUIRED)가 한 번도 정확하게 시험되지 않으면 그것도 실패.
const { load, recorder, core, isExact, kindOf, finish, firstDiff } = require('./simload');
const file = process.argv[2], N = +(process.env.KINDS_N || 40);
const REQUIRED = ['war:day', 'war:night', 'war:meet', 'war:outnight', 'life:EV', 'life:GROW', 'life:FOCUS', 'life:WAR', 'epi:EP2'];
const L = load(file, { crisis: false, ghostP: 0 });
if (!L.makeSim) { console.log('FAIL: makeSim not found'); process.exit(1); }

const by = {}, fails = [];
for (let n = 0; n < N; n++) {
  const seed = 1100 + n;
  // 1) 이 생에 나오는 재개 지점 종류마다 첫 자리(k번째 결정)를 찾는다
  const P = L.makeSim(); P.setHooks(recorder().hooks); P.newLife({ seed, len: 20 }); P.start();
  const pts = []; let g = 0, k = 0;
  while (P.S && !P.S.dead && g++ < 400000) {
    if (P.S.pending) { k++; const kd = kindOf(P.S); if (!kd.endsWith(':-') && !pts.some(p => p.kd === kd)) pts.push({ kd, k }); P.resolve(P.autoChoice(P.S.pending), 'x'); }
    else P.tick(1);
  }
  // 2) 그 자리에서 저장 · 불러오기
  for (const pt of pts) {
    const U = L.makeSim(), V = L.makeSim(), r1 = recorder(); U.setHooks(r1.hooks); U.newLife({ seed, len: 20 }); U.start();
    let kk = 0, sv = null, mark = 0, exact = false, title = ''; g = 0;
    while (U.S && !U.S.dead && g++ < 400000) {
      if (U.S.pending) {
        if (!sv && ++kk === pt.k) { const s = U.snapshot(); if (s) { sv = JSON.parse(JSON.stringify(s)); exact = isExact(sv, U.S); } mark = r1.rec.dec.length; title = U.S.pending.title; }
        U.resolve(U.autoChoice(U.S.pending), 'x');
      } else U.tick(1);
    }
    if (!sv) continue;
    const r2 = recorder(); V.setHooks(r2.hooks); V.load(sv); finish(V);
    const decU = r1.rec.dec.slice(mark), decV = r2.rec.dec.slice(1), stateOk = core(U.S) === core(V.S), di = firstDiff(decU, decV), ok = stateOk && di < 0;
    const b = by[pt.kd] = by[pt.kd] || { exact: 0, exactOk: 0, ckpt: 0, ckptOk: 0 };
    if (exact) { b.exact++; if (ok) b.exactOk++; else fails.push(`${pt.kd} seed ${seed} (saved at "${title}"): expected ${decU.length} later decisions / war ${U.S.flags.war || 'none'}, got ${decV.length} / ${V.S.flags.war || 'none'}; state ${stateOk ? 'same' : 'DIFFERENT'}; ${di < 0 ? 'decisions same' : `diverge at #${di}: "${decU[di]}" vs "${decV[di]}"`}`); }
    else { b.ckpt++; if (ok) b.ckptOk++; }
  }
}
console.log('resume by kind (exact identical/exact · rollback ckpt points):');
for (const [kd, b] of Object.entries(by).sort()) console.log(`  ${kd.padEnd(12)} exact ${b.exactOk}/${b.exact}${b.ckpt ? ` · ckpt ${b.ckpt} (identical anyway ${b.ckptOk})` : ''}`);
const missing = REQUIRED.filter(kd => !by[kd] || !by[kd].exact);
let bad = false;
if (missing.length) { console.log(`FAIL: required kinds never tested at an exact point: ${missing.join(', ')}`); bad = true; }
if (fails.length) { console.log(`FAIL: ${fails.length} exact resume(s) diverged:`); fails.slice(0, 10).forEach(f => console.log('  ' + f)); bad = true; }
if (!bad) console.log('PASS');
process.exit(bad ? 1 : 0);
