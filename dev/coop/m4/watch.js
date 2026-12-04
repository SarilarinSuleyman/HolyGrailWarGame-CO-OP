// co-op: news of a battle I am not in (Sim.coopWatch, fed by coop/bridge.js from the room's battle record).
//   node dev/coop/m4/watch.js [public/index.html]
// Checks: the detail follows my intel on the fighters (under 45: no names · 45+: master and class, a Noble Phantasm, a bad wound,
// the winner · 80+: the true name, the Noble Phantasm's name, about how much health is left) · each battle one start, one line per
// turn at most, one end · my own battle, an unknown player and a repeat are refused · a reload (save → load) does not repeat them.
const path = require('path');
const { load, recorder } = require('../simload');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html');
const { makeSim } = load(file, { ghostP: 0, crisis: false });
let n = 0, fails = 0;
const ok = (c, what) => { n++; if (!c) { fails++; console.log('FAIL  ' + what); } };

function toReady(seed, taken) {
  const sim = makeSim(), r = recorder();
  sim.setHooks({ ...r.hooks, coopTaken: () => taken.slice(), coopReady() {} });
  sim.newLife({ seed, len: 20, coop: true }); sim.start();
  for (let g = 0; g < 3000000 && sim.S && !sim.S.dead; g++) {
    const v = sim.coop(); if (v && v.ready) return { sim, r };
    if (sim.S.pending) sim.resolve(sim.autoChoice(sim.S.pending), 'x'); else sim.tick(1);
  }
  return null;
}
// three masters in one war; the checks run on p0's engine
function war(seed) {
  const pids = ['p0', 'p1', 'p2'], E = [], taken = [];
  for (let k = 0; k < 3; k++) { const x = toReady(seed + k * 7, taken); if (!x) return null; const v = x.sim.coop(); taken.push(v.cls); E.push({ pid: pids[k], ...x, cls: v.cls, hero: v.hero, name: x.sim.S.name }); }
  const roster = E[0].sim.coopRoster(taken), e = E[0];
  e.sim.setHooks({ ...e.r.hooks, coopHost: () => true, coopMe: () => 'p0', coopGate: () => false, coopSend() {}, coopWorldFor: () => null, coopReports: () => [] });
  if (!e.sim.coopWarStart({ npcs: roster.npcs, humans: E.slice(1).map(o => ({ pid: o.pid, name: o.name, cls: o.cls, hero: o.hero })) })) return null;
  return E;
}
let E = null;
for (let s = 7100; s < 7400 && !E; s += 37) E = war(s);
if (!E) { console.log('FAIL  could not set up a war'); process.exit(1); }
const sim = E[0].sim, rec = E[0].r.rec, H = sim.H_BY || {};
const kn = o => { sim.S.war.cw.kn = o; };
const lines = f => { const a = rec.log.length; f(); return rec.log.slice(a).map(e => e.t).join(' | '); };
const W = d => sim.coopWatch(d);
const [, A, B] = E, hB = H[B.hero];
const has = (s, x) => !!x && s.includes(x);

// under 45 on both: something happens, no names
kn({ p1: 10, p2: 20 });
let s = lines(() => { ok(W({ key: 'k1', ps: ['p1', 'p2'], stage: 'start' }), 'low: the start is told'); });
ok(s && !has(s, A.name) && !has(s, B.name), 'low: the start names nobody — ' + s);
ok(!W({ key: 'k1', ps: ['p1', 'p2'], stage: 'start' }), 'a second start of the same battle is refused');
s = lines(() => W({ key: 'k1', ps: ['p1', 'p2'], stage: 'turn', t: 1, hp: { p1: 90, p2: 80 }, np: ['p1'], down: [] }));
ok(/Noble Phantasm/.test(s) && !has(s, A.name), 'low: a Noble Phantasm is seen, not whose — ' + s);
ok(!W({ key: 'k1', ps: ['p1', 'p2'], stage: 'turn', t: 1, hp: {}, np: ['p1'], down: [] }), 'the same turn twice is refused');
s = lines(() => W({ key: 'k1', ps: ['p1', 'p2'], stage: 'end', win: 'p1' }));
ok(s && !has(s, A.name), 'low: the end is told without the winner — ' + s);
ok(!W({ key: 'k1', ps: ['p1', 'p2'], stage: 'turn', t: 2, hp: {}, np: ['p2'], down: [] }), 'nothing after the end');

// 45+ on p1: master and class, the wound, the winner — no true name, no numbers
kn({ p1: 60, p2: 10 });
s = lines(() => W({ key: 'k2', ps: ['p1', 'p2'], stage: 'start' }));
ok(has(s, A.name) && !has(s, B.name) && /unknown master/.test(s), 'mid: the master I know is named, the other is not — ' + s);
s = lines(() => W({ key: 'k2', ps: ['p1', 'p2'], stage: 'turn', t: 2, hp: { p1: 30, p2: 70 }, np: ['p1', 'p2'], down: [] }));
ok(has(s, A.name) && /Noble Phantasm/.test(s) && /badly hurt/.test(s) && !/%/.test(s), 'mid: whose Noble Phantasm and a bad wound, no numbers — ' + s);
ok(/other side answers/.test(s), 'mid: the unknown side\'s Noble Phantasm stays anonymous — ' + s);
s = lines(() => W({ key: 'k2', ps: ['p1', 'p2'], stage: 'turn', t: 3, hp: { p1: 20, p2: 70 }, np: [], down: [] }));
ok(s === '', 'mid: the same wound is not told twice');
s = lines(() => W({ key: 'k2', ps: ['p1', 'p2'], stage: 'end', win: 'p1' }));
ok(has(s, A.name) && /still standing/.test(s), 'mid: the winner I know is named — ' + s);

// 80+ on p2: true name, Noble Phantasm name, about how much is left
kn({ p1: 10, p2: 90 });
s = lines(() => W({ key: 'k3', ps: ['p1', 'p2'], stage: 'start' }));
ok(has(s, B.name) && hB && !s.includes(`${B.name}'s ${hB.cls}`), 'high: the master and the true name — ' + s);
s = lines(() => W({ key: 'k3', ps: ['p1', 'p2'], stage: 'turn', t: 1, hp: { p1: 100, p2: 33 }, np: ['p2'], down: [] }));
ok(/releases its Noble Phantasm, /.test(s) && /about 35%/.test(s), 'high: the Noble Phantasm\'s name and about how much is left — ' + s);
s = lines(() => W({ key: 'k3', ps: ['p1', 'p2'], stage: 'turn', t: 2, hp: { p1: 100, p2: 0 }, np: [], down: ['p2'] }));
ok(/has fallen/.test(s), 'high: a fall is told — ' + s);
s = lines(() => W({ key: 'k3', ps: ['p1', 'p2'], stage: 'end', win: 'p1' }));
ok(/side you know little about/.test(s), 'high on the loser only: the winner stays unnamed — ' + s);

// an NPC-pair battle seen from the players panel
kn({ p1: 50 });
s = lines(() => W({ key: 'npc:p1:1:1', ps: ['p1'], stage: 'start', npc: 1 }));
ok(has(s, A.name) && /other pairs/.test(s), 'npc: who is fighting one of the other pairs — ' + s);
s = lines(() => W({ key: 'npc:p1:1:1', ps: ['p1'], stage: 'end', npc: 1 }));
ok(has(s, A.name) && /over/.test(s), 'npc: the end — ' + s);

// refused: my own battle · a player not in the war · junk
ok(!W({ key: 'k4', ps: ['p0', 'p1'], stage: 'start' }), 'my own battle is not news');
ok(!W({ key: 'k5', ps: ['p1', 'zz'], stage: 'start' }), 'a player not in the war is refused');
ok(!W(null) && !W({ key: 3, ps: ['p1'] }) && !W({ key: 'k6', ps: 'p1', stage: 'start' }), 'junk is refused');
ok(!W({ key: 'k7', ps: ['p1'], stage: 'turn', t: 1 }), 'a turn of a battle never started is refused');

// a reload keeps what was told
kn({ p1: 60, p2: 60 });
W({ key: 'k8', ps: ['p1', 'p2'], stage: 'start' }); W({ key: 'k8', ps: ['p1', 'p2'], stage: 'turn', t: 4, hp: {}, np: [], down: [] });
const saved = sim.save ? sim.save() : null;
if (saved && sim.load) {
  sim.load(saved);
  ok(!W({ key: 'k8', ps: ['p1', 'p2'], stage: 'start' }) && !W({ key: 'k8', ps: ['p1', 'p2'], stage: 'turn', t: 4, hp: {}, np: ['p1'], down: [] }), 'after a reload the start and the told turns are not repeated');
} else ok(!!sim.S.war.cw.watch.k8, 'the told battles are kept in the war state (saved with it)');

// watching a battle: a familiar learns a little about both servants, once a battle; without one, nothing
{ const A = sim.S.arts || (sim.S.arts = {}); delete A.familiar; if (sim.S.flags) delete sim.S.flags.familiar;
  ok(sim.coopFamiliar() === 0 && sim.coopScout('w1', ['p1', 'p2']) === null, 'no familiar magecraft: no scouting');
  A.familiar = { lv: 2, q: 1, xp: 0 }; kn({ p1: 10, p2: 50 });
  ok(sim.coopFamiliar() === 2, 'the familiar level is read from the life');
  let r; s = lines(() => { r = sim.coopScout('w1', ['p1', 'p2']); });
  ok(r && r.p1 === 19 && r.p2 === 59 && sim.S.war.cw.kn.p1 === 19, 'a level-2 familiar: +9 on both servants — ' + JSON.stringify(r));
  ok(/familiar watched/.test(s) && has(s, A.name || E[1].name), 'the life record says so — ' + s);
  ok(sim.coopScout('w1', ['p1', 'p2']) === null, 'once a battle');
  ok(sim.coopScout('w2', ['p0', 'p1']) === null && sim.coopScout('w3', ['p1', 'zz']) === null, 'not my own battle, not a stranger'); }

console.log(`${fails ? 'FAIL' : 'PASS'}  co-op battle news: ${n - fails}/${n} checks`);
process.exit(fails ? 1 : 0);
