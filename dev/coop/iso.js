// co-op M1: 한 Node 프로세스(한 vm 문맥) 안에서 makeSim() 인스턴스 둘이 상태를 나누지 않는지.
//   node dev/coop/iso.js <html>
// 확인: (1) 두 인스턴스를 한 걸음씩 번갈아 돌려도 각자 혼자 돌린 결과와 같다(S · 난수 · 대기 결정 · 큐 · 체크포인트)
//       (2) 한쪽의 newLife / load / resolve / snapshot이 다른 쪽 S · pending · war.queue를 바꾸지 않는다
//       (3) 같은 시드면 두 인스턴스가 같은 생을 산다(같은 데이터 · 같은 엔진)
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

// (1) 번갈아 돌리기 vs 혼자 돌리기
const PAIRS = [[101, 202], [303, 303], [404, 505], [606, 707], [808, 909]];
for (const [a, b] of PAIRS) {
  const A = mk(a), B = mk(b);
  let guard = 0;
  // 가끔 한쪽만 여러 걸음 — 걸음 수가 어긋나도 서로 영향이 없어야 한다
  while ((step(A) | (guard % 7 === 0 ? (step(B), step(B)) : step(B))) && guard++ < 800000);
  check(fp(A) === solo(a), `interleaved A seed ${a} differs from solo`);
  check(fp(B) === solo(b), `interleaved B seed ${b} differs from solo`);
  if (a === b) check(fp(A) === fp(B), `same seed ${a} gives different lives`);
}

// (2) 한쪽 조작이 다른 쪽에 새지 않는지 — 전쟁 중 대기 결정이 있는 B를 세워 두고 A를 마구 움직인다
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
  // B를 마저 돌린 결과가, A 없이 같은 자리에서 마저 돌린 결과와 같은지(난수 공유 여부)
  while (step(B) && B.n < 800000);
  const C = mk(4242); while (step(C) && C.n < 800000);
  check(fp(B) === fp(C), 'B continuation differs after A ran (shared RNG?)');
  check(A.sim.S !== B.sim.S, 'A and B share S');
}

// (3) 데이터 표는 인스턴스마다 따로(지금은 복제). 한쪽에서 바꿔도 다른 쪽은 그대로
{ const X = makeSim(), Y = makeSim(); check(X.HEROES !== Y.HEROES, 'HEROES table shared between instances (unexpected for M1)'); }

console.log(fails ? `${fails} isolation check(s) failed` : `isolation OK: ${PAIRS.length} interleaved pairs + leak test + table check`);
process.exit(fails ? 1 : 0);
