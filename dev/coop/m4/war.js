// co-op M4.1: several real engines play one shared Holy Grail War through a fake room (the same rules as src/coop/room.js).
//   node dev/coop/m4/war.js [public/index.html] [rooms] [players] [--npc-rt]
//   --npc-rt (C11/C12): battles against NPC pairs go to the turn combat core (as the battle window would run them); checks they happen and end cleanly.
// Per room: every engine lives to READY with unique classes · the host builds the roster · every engine starts the war ·
// the room opens day N only when every player still in the war reported night N-1 · non-hosts wait for the host's NPC night.
// Checks: nobody gets stuck (every engine leaves the war) · no class is held twice (humans + NPC pairs) ·
// an NPC pair dead in a world stays dead in every engine that applied it · a pair killed in a report is dead in the host's next world ·
// at most one Grail winner · the day clock never runs ahead of a player's engine.
const path = require('path');
const { load, recorder } = require('../simload');
const file = process.argv.slice(2).filter(a => !a.startsWith('--'))[0] || path.join(__dirname, '../../../public/index.html');
const ARGS = process.argv.slice(2).filter(a => !a.startsWith('--')), RT = process.argv.includes('--npc-rt');
const ROOMS = +(ARGS[1] || 6), P = +(ARGS[2] || 3);
const TC = require('../../../public/combat/turn.js');
// C11/C12: what the battle window does with an NPC battle — the turn core plays it out (the player who does not choose: its servant decides each turn)
function coreRun(setup) { if (process.env.DUMP_NPC) require('fs').appendFileSync(process.env.DUMP_NPC, JSON.stringify(setup) + '\n'); const st = TC.create(setup); TC.auto(st); return TC.summary(st); }
const CX = process.argv.some(a => a.startsWith('--crisis'));   // co-op crises: every room gets one (Black Grail or Beast III/R); all engines must share the host's
const CXT = (process.argv.find(a => a.startsWith('--crisis=')) || '').slice(9), CXF = CXT === 'beast' ? 'beast3R' : CXT === 'black' ? 'black' : true;
const BOSS = process.argv.includes('--boss');   // with --crisis: the crisis boss (Kiara / the black Grail) rises on day 4, to check the truce: no raids while it stands
if (BOSS) globalThis.__CX_DESC = 4;
const { makeSim } = load(file, { ghostP: 0, crisis: CX || CXT ? CXF : false });
const fails = [], stat = { rooms: 0, days: [], ends: {}, worlds: 0, reports: 0, fallback: 0, npcBt: 0, npcRes: {} };
const fail = (r, m) => fails.push(`room ${r}: ${m}`);

// The fake room: in-memory, synchronous
function makeRoom(pids) {
  const R = { day: 0, rep: {}, worlds: {}, done: new Set(), host: pids[0], pids, log: [], got: {} };
  R.advance = () => {
    for (let g = 0; g < 40 && R.day > 0; g++) {
      const live = R.pids.filter(p => !R.done.has(p));
      if (live.some(p => !(R.rep[R.day] && R.rep[R.day][p]))) return;
      R.day++;
    }
  };
  R.hooks = pid => ({
    coopHost: () => pid === R.host,
    coopGate: (k, n) => k === 'day' ? n <= R.day : k === 'world' ? (n in R.worlds) || R.done.has(R.host) : k === 'final' ? (('F' + n) in R.worlds) || R.done.has(R.host) : false,
    coopWorldFor: n => { if (!R.worlds[n]) return null; (R.got[pid] = R.got[pid] || []).push(n); return JSON.parse(JSON.stringify(R.worlds[n])); },
    coopReports: n => Object.entries(R.rep[n] || {}).filter(([p]) => p !== pid).map(([p, report]) => ({ pid: p, report: JSON.parse(JSON.stringify(report)) })),
    coopSend: (t, n, x) => {
      x = JSON.parse(JSON.stringify(x));
      if (t === 'report') { stat.reports++; (R.rep[n] = R.rep[n] || {})[pid] = x; if (x.me && x.me.done) R.done.add(pid); R.log.push({ t, n, pid, x }); R.advance(); }
      else if (t === 'world' || t === 'final') { if (pid !== R.host) fail(R.id, 'non-host sent ' + t); stat.worlds++; R.worlds[t === 'final' ? 'F' + n : n] = x; R.log.push({ t, n, pid, x }); }
    },
  });
  return R;
}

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

function runRoom(ri) {
  const pids = Array.from({ length: P }, (_, k) => 'p' + k);
  const R = makeRoom(pids); R.id = ri;
  const E = [], taken = [];
  for (let k = 0; k < P; k++) {
    const x = toReady(5000 + ri * 101 + k * 7, taken);
    if (!x) return fail(ri, `player ${k} never reached READY`);
    const v = x.sim.coop(); taken.push(v.cls);
    E.push({ pid: pids[k], sim: x.sim, r: x.r, cls: v.cls, hero: v.hero, name: x.sim.S.name, maxDay: 0 });
  }
  if (new Set(taken).size !== taken.length) fail(ri, 'class held twice by players: ' + taken);
  // Host's roster minus every human class (the host's own class is not among its NPC pairs anyway)
  const roster = E[0].sim.coopRoster(taken);
  const npcCls = roster.npcs.map(p => p.cls);
  for (const c of npcCls) if (taken.includes(c)) fail(ri, 'NPC pair holds a player class ' + c);
  if (new Set(npcCls).size !== npcCls.length) fail(ri, 'NPC classes repeat');
  for (const e of E) {
    e.sim.setHooks({ ...e.r.hooks, ...R.hooks(e.pid), ...(RT ? { coopNpcBattle: true } : {}) });
    const ok = e.sim.coopWarStart({ npcs: roster.npcs, humans: E.filter(o => o !== e).map(o => ({ pid: o.pid, name: o.name, cls: o.cls, hero: o.hero })) });
    if (!ok) return fail(ri, 'coopWarStart refused for ' + e.pid);
  }
  R.day = 1;
  // Round robin: each engine takes a few steps, decisions are auto-picked (the 15 s timer)
  const inWar = e => e.sim.S && !e.sim.S.dead && e.sim.S.phase === 'war' && !(e.sim.S.war && e.sim.S.war.ended);
  let g = 0;
  for (; g < 400000 && E.some(inWar); g++) {
    const e = E[g % P]; if (!inWar(e)) continue;
    for (let s = 0; s < 4 && inWar(e); s++) {
      const S = e.sim.S, nb = RT && S.war && S.war.npcBt;
      if (nb && !S.war.npcRes) { if (!nb.setup.sides.every(x => x.know && Object.keys(x.know).length)) fail(ri, 'C12: the NPC battle setup carries no intel ' + nb.key);
        const sum = coreRun(nb.setup); stat.npcBt++; const k = sum.winner || (sum.timeout ? 'timeout' : 'none'); stat.npcRes[k] = (stat.npcRes[k] || 0) + 1;
        if (!e.sim.coopNpcResult(nb.key, sum)) fail(ri, 'coopNpcResult refused ' + nb.key); }
      if (S.pending) e.sim.resolve(e.sim.autoChoice(S.pending), 'x'); else e.sim.tick(1);
      const d = e.sim.S.war && e.sim.S.war.day;
      if (d > e.maxDay) { e.maxDay = d; if (d > R.day) fail(ri, `${e.pid} on day ${d} but the room opened only ${R.day}`); }
    }
  }
  const stuck = E.filter(inWar);
  if (stuck.length) {
    for (const e of stuck) { const v = e.sim.coop(); fail(ri, `${e.pid} stuck: day ${v && v.war && v.war.day} tod ${v && v.war && v.war.tod} wait ${JSON.stringify(v && v.war && v.war.wait)} room day ${R.day} done ${[...R.done]}`); }
    return;
  }
  // Every engine that left the war told the room
  for (const e of E) if (!R.done.has(e.pid)) fail(ri, `${e.pid} left the war without a final report`);
  if (R.done.has(R.host) && E.some(e => e.pid !== R.host && e.maxDay > E[0].maxDay)) stat.fallback++;
  // Deaths stick: a pair dead in world n is dead in every later world; a pair a player killed (report n) is dead in world n+1
  const worlds = Object.keys(R.worlds).filter(k => !k.startsWith('F')).map(Number).sort((a, b) => a - b);
  const dead = new Set();
  for (const n of worlds) {
    const W = R.worlds[n];
    for (const i of dead) { const p = W.pairs.find(q => q.i === i); if (p && p.alive) fail(ri, `pair ${i} dead earlier but alive in world ${n}`); }
    for (const p of W.pairs) if (!p.alive) dead.add(p.i);
    for (const [pid, rep] of Object.entries(R.rep[n - 1] || {})) {
      if (pid === R.host) continue;
      for (const [i, d] of Object.entries(rep.pairs || {})) if (d.alive === false) { const p = W.pairs.find(q => q.i === +i); if (p && p.alive) fail(ri, `pair ${i} killed by ${pid} on night ${n - 1} is alive in world ${n}`); }
    }
  }
  // Each non-host engine: a pair dead in the last world it applied is dead there too
  for (const e of E) { const got = e.pid === R.host ? [] : (R.got[e.pid] || []), last = got.length ? R.worlds[got[got.length - 1]] : null;
    if (last) for (const p of last.pairs) if (!p.alive) { const q = e.sim.S.war.pairs.find(x => x.i === p.i); if (q && q.alive) fail(ri, `${e.pid}: pair ${p.i} alive but dead in the host world`); } }
  // At most one winner (a human who won the Grail)
  const win = E.filter(e => ['victor', 'won', 'wish'].includes(e.sim.S.flags && e.sim.S.flags.war));
  if (win.length > 1) fail(ri, 'two Grail winners: ' + win.map(e => e.pid));
  for (const e of E) { const k = e.sim.S.dead ? 'dead' : (e.sim.S.flags && e.sim.S.flags.war) || '?'; stat.ends[k] = (stat.ends[k] || 0) + 1; }
  if (CX) { const H0 = E.find(e => e.pid === R.host), hc = H0 && H0.sim.S.war && H0.sim.S.war.crisis;
    if (!hc) fail(ri, 'the host rolled no crisis');
    else { (stat.cx = stat.cx || {})[hc.type] = ((stat.cx || {})[hc.type] || 0) + 1; stat.cxStage = Math.max(stat.cxStage || 0, hc.stage | 0);
      for (const e of E) { if (e === H0 || !(R.got[e.pid] || []).length) continue; const c = e.sim.S.war && e.sim.S.war.crisis; if (!c || c.type !== hc.type) fail(ri, `${e.pid}: crisis ${c && c.type} but the host has ${hc.type}`); }
      for (const n of Object.keys(R.worlds)) { const W = R.worlds[n]; if (!W.cx || W.cx.type !== hc.type) fail(ri, `world ${n} carries no crisis`); if (JSON.stringify(W).length > 16000) fail(ri, `world ${n} too big for the room (${JSON.stringify(W).length})`); } } }
  if (BOSS) { const ns = Object.keys(R.worlds).filter(k => !k.startsWith('F')).map(Number).sort((a, b) => a - b), up = W => W && W.cx && (W.cx.units || []).some(u => u.cx === 'boss' && u.alive);
    let seen = 0; for (const n of ns) { const W = R.worlds[n]; if (up(W)) seen = 1; if (up(R.worlds[n - 1]) && up(W)) for (const d of W.pvp || []) if (d.kind === 'raid') fail(ri, 'a raid on night ' + n + ' while the crisis boss stands'); }
    if (seen) { stat.boss = (stat.boss || 0) + 1; const H0 = E.find(e => e.pid === R.host); if (H0 && H0.sim.S.war && H0.sim.S.war.cwTruce) stat.truce = (stat.truce || 0) + 1; } }
  stat.days.push(Math.max(...E.map(e => e.maxDay)));
  stat.rooms++;
}

for (let ri = 0; ri < ROOMS; ri++) {
  try { runRoom(ri); } catch (e) { fail(ri, 'threw ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' / ')); }
}
if (CX) console.log('crises', JSON.stringify(stat.cx), 'highest stage', stat.cxStage);
if (BOSS) { console.log('crisis boss up in', stat.boss | 0, 'rooms · truce called in', stat.truce | 0); if (!stat.boss) fail('-', 'the crisis boss never rose'); if ((stat.truce | 0) < (stat.boss | 0)) fail('-', 'a boss rose but the host called no truce'); }
console.log(`co-op war${RT ? ' (C11/C12: NPC battles in the turn core: ' + stat.npcBt + ' ' + JSON.stringify(stat.npcRes) + ')' : ''}: rooms ${stat.rooms}/${ROOMS} × ${P} players · last day ${stat.days.join(',')} · worlds ${stat.worlds} · reports ${stat.reports} · ends ${JSON.stringify(stat.ends)}`);
if (RT && stat.npcBt < ROOMS) fail('-', `only ${stat.npcBt} NPC battles went to the combat core`);
if (fails.length) { console.log('FAIL:'); fails.slice(0, 20).forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS');
