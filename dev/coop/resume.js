// co-op M1: 저장 → 불러오기 뒤에 같은 생이 이어지는가(난수 상태 보존 효과 재기).
//   node dev/coop/resume.js <html>
// 생 U를 돌리다 결정 k에서 snapshot을 뜬다 → U는 그대로 끝까지. 새 인스턴스 V는 그 저장을 불러 끝까지.
// 비교: 끝난 상태(기록 log 제외 — 다시 띄운 결정 문구가 한 번 더 남으므로) · 불러온 뒤 나온 결정 제목 순서.
// 정확한 저장 지점(exact: 저장 = 지금 상태, 전쟁 큐가 비었고 전투 중이 아님)과 앞 체크포인트로 돌아가는 지점(ckpt)을 따로 센다. ckpt는 설계상 되감기므로 어긋나는 게 정상.
// 원래 엔진은 불러올 때 난수를 새로 정하므로 대부분 어긋나는 게 정상이다(비교용 기준).
const crypto = require('crypto');
const { load, recorder } = require('./simload');
// 키 순서를 정렬한 JSON — load()가 칸을 다른 순서로 붙여도 같은 상태면 같은 값
const stable = x => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, kk) => ((o[kk] = v[kk]), o), {}) : v));
const file = process.argv[2], N = +(process.env.RESUME_N || 40);
const sha = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
// 시험마다 새 인스턴스: 엔진 안(클로저)에 생을 넘어 남는 값(TIP_SEEN · pairNoRival · KNOWN_MEET · BX_VS · BX_COMP 등)이 있어
// 한 인스턴스로 여러 생을 돌리면 앞 생의 흔적이 섞인다(싱글 플레이에서도 원래 그렇다 — 고치지 않음)
const L0 = load(file, { crisis: false, ghostP: 0 });
const fresh = () => (L0.makeSim ? L0.makeSim() : load(file, { crisis: false, ghostP: 0 }).Sim);
// load()가 채우는 기본값(relics: [])과 내부 표시(_resume)는 비교에서 뺀다
const core = S => sha(stable({ ...S, log: undefined, _resume: undefined, relics: S.relics && S.relics.length ? S.relics : undefined }));
// 저장이 '지금 이 순간' 그대로인가(정확한 저장 지점) — 아니면 엔진이 일부러 앞 체크포인트(LASTWAR · PRE)를 준 것
const norm = x => stable({ ...x, pending: null, log: undefined, rng: undefined, rngB: undefined, _resume: undefined, relics: x.relics && x.relics.length ? x.relics : undefined, war: x.war ? { ...x.war, queue: [] } : x.war });
const run = (sim, rec, from) => { let g = 0; while (sim.S && !sim.S.dead && g++ < 400000) { if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(1); } };

const by = {}; let tot = 0, same = 0;  // by[phase+':exact'|':ckpt'] = [같음, 전체]
for (let n = 0; n < N; n++) {
  const seed = 7700 + n * 41;
  for (const want of ['life', 'war', 'epi']) {
    const U = fresh(), V = fresh();
    const r1 = recorder(); U.setHooks(r1.hooks); U.newLife({ seed, len: 20 }); U.start();
    let g = 0, k = 0, sv = null, mark = 0, exact = false;
    while (U.S && !U.S.dead && g++ < 400000) {
      if (U.S.pending) {
        if (!sv && U.S.phase === want && ++k === (want === 'life' ? 6 : 4)) { sv = U.snapshot(); mark = r1.rec.dec.length; if (sv) { sv = JSON.parse(JSON.stringify(sv)); exact = norm(sv) === norm(U.S) && !(U.S.war && ((U.S.war.queue && U.S.war.queue.length) || U.S.war.battle)) && !(U.S.phase === 'war' && !U.S.war.resumeAt); } }   // exact: 큐에 남은 함수 · 진행 중 전투는 저장되지 않으므로 빼고 센다
        U.resolve(U.autoChoice(U.S.pending), 'x');
      } else U.tick(1);
    }
    if (!sv) continue;
    const decU = r1.rec.dec.slice(mark), endU = core(U.S);
    const r2 = recorder(); V.setHooks(r2.hooks); V.load(sv); run(V);
    const decV = r2.rec.dec.slice(1);  // 첫 번째는 다시 띄운 그 결정
    const ok = core(V.S) === endU && decV.join('\n') === decU.join('\n');
    if (!ok && exact && process.env.DBG) { const a = U.S, b = V.S; console.log('  keys differing:', Object.keys({ ...a, ...b }).filter(k => k !== 'log' && stable(a[k]) !== stable(b[k])).map(k => k + '=' + String(stable(a[k])).slice(0, 60) + ' / ' + String(stable(b[k])).slice(0, 60))); }
    if (!ok && exact && process.env.DBG) console.log(seed, want, 'state', core(V.S) === endU, 'decs', decV.join('\n') === decU.join('\n'), decU.length, decV.length, decU.slice(0, 3), decV.slice(0, 3));
    const key = want + (exact ? ':exact' : ':ckpt'); by[key] = by[key] || [0, 0]; by[key][1]++; tot++; if (ok) { by[key][0]++; same++; }
  }
}
console.log(`exact resume ${same}/${tot} ${JSON.stringify(by)}`);
