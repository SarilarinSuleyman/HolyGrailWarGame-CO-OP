// co-op M1: extracts only <script id="sim"> from game.html / public/index.html and runs it inside a Node vm.
// Reads both the original form (const Sim = (()=>{…})()) and the factory form (function makeSim(){…}; const Sim = makeSim()).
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

// Hooks: collect all records · decisions (no screen)
function recorder() {
  const rec = { log: [], dec: [], ach: [], phase: [], ends: [] };
  const hooks = {
    log: e => rec.log.push(e), decide: d => rec.dec.push(d.title || ''), change() {}, end: r => rec.ends.push(r), save() {},
    phase: () => rec.phase.push(1), ach: id => rec.ach.push(id), sfx() {},
  };
  return { rec, hooks };
}

// Stable JSON without functions · cycles
const stable = x => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v));

// JSON with sorted keys — the same state gives the same value even if load() attaches fields in a different order
const sstable = x => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, kk) => ((o[kk] = v[kk]), o), {}) : v));

// For save → load comparisons (resume.js · resume_kinds.js)
// core: final state comparison. Excludes defaults load() fills in (relics: []), internal markers (_resume), and the log (log: the re-shown decision text appears once more)
const core = S => sstable({ ...S, log: undefined, _resume: undefined, relics: S.relics && S.relics.length ? S.relics : undefined });
// norm: compares whether the save is exactly 'this very moment'
const norm = x => sstable({ ...x, pending: null, log: undefined, rng: undefined, rngB: undefined, _resume: undefined, relics: x.relics && x.relics.length ? x.relics : undefined, war: x.war ? { ...x.war, queue: [] } : x.war });
// Exact save point: save = current state, and if in the war, a checkpoint decision (resumeAt) with an empty queue · battle.
// Otherwise the engine gave the previous checkpoint (LASTWAR · PRE) by design = rewind (ckpt)
// Exception: at the first meeting (resumeAt 'meet') the next day (dayStart) remains in the queue, but the engine's resumeAt('meet') re-adds that one entry itself
const queueOk = S => !(S.war && S.war.queue && S.war.queue.length) || (S.war.resumeAt === 'meet' && S.war.queue.length === 1);
const isExact = (sv, S) => norm(sv) === norm(S) && queueOk(S) && !(S.war && S.war.battle) && !(S.phase === 'war' && !S.war.resumeAt);
// Resume-point kinds: 'war:day' · 'life:EV' etc.
const kindOf = S => (S.phase === 'war' && S.war && S.war.resumeAt ? 'war:' + S.war.resumeAt : S.resumeEv ? S.phase + ':' + S.resumeEv.src : S.phase + ':-');
// Auto-play to the end
function finish(sim) { let g = 0; while (sim.S && !sim.S.dead && g++ < 400000) { if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(1); } }
// Where two decision lists first diverge
function firstDiff(a, b) { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i === a.length && i === b.length ? -1 : i; }

module.exports = { load, recorder, stable, sstable, core, norm, isExact, kindOf, finish, firstDiff };
