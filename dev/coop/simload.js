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

module.exports = { load, recorder, stable };
