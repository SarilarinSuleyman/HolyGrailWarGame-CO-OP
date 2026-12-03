// co-op M1: game.html / public/index.html 에서 <script id="sim"> 만 떼어 Node vm 안에서 돌린다.
// 원래 형태(const Sim = (()=>{…})())와 공장 형태(function makeSim(){…}; const Sim = makeSim()) 둘 다 읽는다.
//   const { load } = require('./simload'); const { Sim, makeSim, ctx } = load('public/index.html', { crisis: false });
const fs = require('fs'), vm = require('vm');

function load(file, opt = {}) {
  const src = fs.readFileSync(file, 'utf8');
  const a = src.indexOf('<script id="sim">');
  if (a < 0) throw new Error('no <script id="sim"> in ' + file);
  const b = src.indexOf('</script>', a);
  const code = src.slice(a + '<script id="sim">'.length, b);
  const ctx = { console, setTimeout, clearTimeout };
  ctx.globalThis = ctx; ctx.window = ctx;
  if (opt.hero) ctx.__FORCE_HERO = opt.hero;
  if (opt.crisis !== undefined) ctx.__FORCE_CRISIS = opt.crisis;
  if (opt.ghostP !== undefined) ctx.__GHOST_P = opt.ghostP;
  vm.createContext(ctx);
  vm.runInContext(code + "\n;globalThis.Sim=Sim;globalThis.makeSim=typeof makeSim!=='undefined'?makeSim:undefined;", ctx, { filename: 'sim' });
  return { Sim: ctx.Sim, makeSim: ctx.makeSim, ctx };
}

// 훅: 모든 기록 · 결정을 모아 둔다(화면 없이)
function recorder() {
  const rec = { log: [], dec: [], ach: [], phase: [], ends: [] };
  const hooks = {
    log: e => rec.log.push(e), decide: d => rec.dec.push(d.title || ''), change() {}, end: r => rec.ends.push(r), save() {},
    phase: () => rec.phase.push(1), ach: id => rec.ach.push(id), sfx() {},
  };
  return { rec, hooks };
}

// 함수 · 순환을 빼고 안정된 JSON
const stable = x => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v));

// 키를 정렬한 JSON — load()가 칸을 다른 순서로 붙여도 같은 상태면 같은 값
const sstable = x => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, kk) => ((o[kk] = v[kk]), o), {}) : v));

// 저장 → 불러오기 비교용 (resume.js · resume_kinds.js)
// core: 끝난 상태 비교. load()가 채우는 기본값(relics: [])과 내부 표시(_resume), 기록(log: 다시 띄운 결정 문구가 한 번 더 남음)은 뺀다
const core = S => sstable({ ...S, log: undefined, _resume: undefined, relics: S.relics && S.relics.length ? S.relics : undefined });
// norm: 저장이 '지금 이 순간' 그대로인지 비교
const norm = x => sstable({ ...x, pending: null, log: undefined, rng: undefined, rngB: undefined, _resume: undefined, relics: x.relics && x.relics.length ? x.relics : undefined, war: x.war ? { ...x.war, queue: [] } : x.war });
// 정확한 저장 지점: 저장 = 지금 상태이고, 전쟁이면 체크포인트 결정(resumeAt)이며 큐 · 전투가 비어 있음.
// 아니면 엔진이 설계대로 앞 체크포인트(LASTWAR · PRE)를 준 것 = 되감기(ckpt)
// 예외: 첫 만남(resumeAt 'meet')은 큐에 다음 날(dayStart)이 남아 있지만, 엔진의 resumeAt('meet')이 그 한 칸을 스스로 다시 넣는다
const queueOk = S => !(S.war && S.war.queue && S.war.queue.length) || (S.war.resumeAt === 'meet' && S.war.queue.length === 1);
const isExact = (sv, S) => norm(sv) === norm(S) && queueOk(S) && !(S.war && S.war.battle) && !(S.phase === 'war' && !S.war.resumeAt);
// 재개 지점 종류: 'war:day' · 'life:EV' 등
const kindOf = S => (S.phase === 'war' && S.war && S.war.resumeAt ? 'war:' + S.war.resumeAt : S.resumeEv ? S.phase + ':' + S.resumeEv.src : S.phase + ':-');
// 끝까지 자동 진행
function finish(sim) { let g = 0; while (sim.S && !sim.S.dead && g++ < 400000) { if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(1); } }
// 두 결정 목록이 처음 갈라지는 곳
function firstDiff(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i === a.length && i === b.length ? -1 : i; }

module.exports = { load, recorder, stable, sstable, core, norm, isExact, kindOf, finish, firstDiff };
