// co-op M5: several real engines live → fight one shared war → live on together, through a fake room (the same rules as src/coop/epi.js).
//   node dev/coop/m5/epi.js [public/index.html] [rooms] [players]
// Checks: nobody gets stuck (every engine dies in the end) · no engine lives past a year the room has not opened ·
// players dead in the war never join the clock, players who die leave it · a mana-kept servant never gets a wedding or a child ·
// only a master who lost the Grail is offered the mana contract · the upkeep fade happens (one player per room is kept at zero mana) · both sides of a meeting get the same result ·
// a snapshot taken at a year gate loads back to the same state.
const path = require('path');
const { load, recorder, core } = require('../simload');
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html');
const ROOMS = +(process.argv[3] || 4), P = +(process.argv[4] || 3);
const { makeSim } = load(file, { ghostP: 0, crisis: false });
const FAM = process.argv.includes('--family');   // every survivor with a servant is set up as married with a newborn: the co-op family scenes must come up as the child grows
const FAM_T = ['A first word', 'The first day of school', 'A legend at bedtime', 'Leaving home', 'A trip together', 'Growing old', 'No longer a child', 'Old comrades', 'An old ally', 'A late apology', 'Dinner at home', 'A room of your own', 'The winter festival', 'A birthday', 'A dream of the war'], famSeen = {};
let famSet = 0; const ALL_E = [];
const fails = [], stat = { rooms: 0, years: [], epi: 0, kept: 0, faded: 0, meets: 0, applied: 0, filled: 0, snaps: 0, capped: 0, warDead: 0, fade: [], mix: [0, 0, 0] };
const fail = (r, m) => fails.push(`room ${r}: ${m}`);
const KINDS = ['rivals', 'allies', 'servants', 'favour'];
const MK_OK = ['sw_grow', 'sw_spring', 'lv_morning', 'lv_anniv', 'lv_night', 'fr_drink', 'fr_field', 'fr_job', 'fr_family', 'fr_god', 'fr_crisis', 'fr_oath', 'st_sick', 'st_quarrel', 'st_ask'];   // MK_REL_OK in the engine

// Seeded random numbers for the fake room's meeting rolls
const rng = s => () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);

// The fake room: the war part of m4/war.js plus the epilogue clock of src/coop/epi.js
function makeRoom(pids, seed) {
  const R = { day: 0, rep: {}, worlds: {}, done: new Set(), host: pids[0], pids, got: {}, warDead: new Set(), rnd: rng(seed),
    epi: { open: false, year: 0, ready: {}, got: {}, out: new Set(), meets: {}, ch: {}, cht: {} } };
  const X = R.epi;
  R.advance = () => {
    for (let g = 0; g < 40 && R.day > 0; g++) {
      const live = R.pids.filter(p => !R.done.has(p));
      if (live.some(p => !(R.rep[R.day] && R.rep[R.day][p]))) break;
      R.day++;
    }
    R.epiStep();
  };
  R.live = () => R.pids.filter(p => !R.warDead.has(p) && !X.out.has(p));
  R.roll = () => {
    const live = R.live().sort(), pairs = [], used = new Set(), out = [];
    for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) pairs.push([live[i], live[j]]);
    for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(R.rnd() * (i + 1)); [pairs[i], pairs[j]] = [pairs[j], pairs[i]]; }
    for (const [a, b] of pairs) if (!used.has(a) && !used.has(b) && R.rnd() < R.meetP) { used.add(a); used.add(b); out.push([a, b, KINDS[Math.floor(R.rnd() * 4)]]); }
    stat.meets += out.length;
    return out;
  };
  R.meetP = 0.5;
  R.epiStep = () => {
    if (!R.pids.every(p => R.done.has(p))) return;   // the war is still on for someone
    if (!X.open) {
      const live = R.live(); if (!live.length || !live.every(p => X.ready[p])) return;
      X.open = true; X.year = 1; X.meets[1] = R.roll();
    }
    for (let g = 0; g < 100; g++) {
      const live = R.live(); if (!live.length || X.year >= 80 || !live.every(p => (X.got[p] | 0) >= X.year)) return;
      X.year++; X.meets[X.year] = R.roll();
      for (const o of [X.meets, X.ch, X.cht]) for (const y of Object.keys(o)) if (+y < X.year - 2) delete o[y];
    }
  };
  R.choose = (y, k, who, i) => { const C = ((X.ch[y] = X.ch[y] || {})[k] = X.ch[y][k] || {}); if (C[who] === undefined) C[who] = i; };
  R.hooks = pid => ({
    coopHost: () => pid === R.host, coopMe: () => pid,
    coopGate: (k, n) => k === 'day' ? n <= R.day : k === 'world' ? (n in R.worlds) || R.done.has(R.host) : k === 'final' ? (('F' + n) in R.worlds) || R.done.has(R.host)
      : k === 'epi' ? X.open : k === 'year' ? X.open && X.year >= n : false,
    coopWorldFor: n => { if (!R.worlds[n]) return null; (R.got[pid] = R.got[pid] || []).push(n); return JSON.parse(JSON.stringify(R.worlds[n])); },
    coopReports: n => Object.entries(R.rep[n] || {}).filter(([p]) => p !== pid).map(([p, report]) => ({ pid: p, report: JSON.parse(JSON.stringify(report)) })),
    coopEpiMeets: y => (X.open && X.year >= y && Array.isArray(X.meets[y]) ? JSON.parse(JSON.stringify(X.meets[y])) : null),
    coopEpiChoice: (y, k) => JSON.parse(JSON.stringify((X.ch[y] || {})[k] || {})),
    coopSend: (t, n, x) => {
      x = JSON.parse(JSON.stringify(x));
      if (t === 'report') { (R.rep[n] = R.rep[n] || {})[pid] = x; if (x.me && x.me.done) R.done.add(pid); if (x.me && x.me.dead) R.warDead.add(pid); R.advance(); }
      else if (t === 'world' || t === 'final') { if (pid !== R.host) fail(R.id, 'non-host sent ' + t); R.worlds[t === 'final' ? 'F' + n : n] = x; }
      else if (t === 'epi_ready') { if (!R.done.has(pid)) fail(R.id, `${pid} sent epi_ready before its last war report`); X.ready[pid] = x; R.epiStep(); }
      else if (t === 'epi_report') {
        if (!X.open) fail(R.id, `${pid} reported year ${n} before the epilogue opened`);
        if (n > X.year) fail(R.id, `${pid} reported year ${n} but the room opened only ${X.year}`);
        X.got[pid] = Math.max(X.got[pid] | 0, n); if (x.me && x.me.done) X.out.add(pid); R.epiStep();
      }
      else if (t === 'epi_choice') { const L = X.meets[n], m = L && L[x.meet]; if (!m || (m[0] !== pid && m[1] !== pid)) fail(R.id, `${pid} chose in a meeting it is not in (${n}/${x.meet})`); else R.choose(n, x.meet, pid, x.i); }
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
  const R = makeRoom(pids, 777 + ri * 13); R.id = ri;
  const E = [], taken = []; ALL_E.push(E);
  for (let k = 0; k < P; k++) {
    const x = toReady(9100 + ri * 101 + k * 7, taken);
    if (!x) return fail(ri, `player ${k} never reached READY`);
    const v = x.sim.coop(); taken.push(v.cls);
    E.push({ pid: pids[k], sim: x.sim, r: x.r, cls: v.cls, hero: v.hero, name: x.sim.S.name });
  }
  const roster = E[0].sim.coopRoster(taken);
  for (const e of E) {
    e.sim.setHooks({ ...e.r.hooks, ...R.hooks(e.pid) });
    if (!e.sim.coopWarStart({ npcs: roster.npcs, humans: E.filter(o => o !== e).map(o => ({ pid: o.pid, name: o.name, cls: o.cls, hero: o.hero })) })) return fail(ri, 'coopWarStart refused for ' + e.pid);
  }
  R.day = 1;
  // Decisions are auto-picked (the timer), except meetings: both choices vary so the two sides really differ
  let flip = 0;
  const step = e => { const S = e.sim.S, v = S.phase === 'epi' && e.sim.coopEpi && e.sim.coopEpi();
    if (S.pending) e.sim.resolve(v && v.ask === 'meet' ? (flip = (flip * 5 + 3) % 7) % 2 : e.sim.autoChoice(S.pending), 'x'); else e.sim.tick(1); };
  // 1. The war (as m4/war.js). Engines whose war ended hold at the start of the epilogue
  const inWar = e => e.sim.S && !e.sim.S.dead && e.sim.S.phase === 'war' && !(e.sim.S.war && e.sim.S.war.ended);
  const afterWar = e => e.sim.S && !e.sim.S.dead && (e.sim.S.phase === 'epi' || (e.sim.S.phase === 'war' && !!e.sim.S.pending));   // the epilogue hold, or the winner still at the Grail
  for (let g = 0; g < 400000 && E.some(inWar); g++) { const e = E[g % P]; if (!inWar(e)) { if (afterWar(e)) step(e); continue; } for (let s = 0; s < 4 && inWar(e); s++) step(e); }
  for (let g = 0; g < 20000 && E.some(e => e.sim.S && !e.sim.S.dead && e.sim.S.phase === 'war'); g++) { const e = E[g % P]; if (afterWar(e) || (e.sim.S && !e.sim.S.dead && e.sim.S.phase === 'war')) step(e); }   // a winner's wish, then into the epilogue
  if (E.some(inWar)) return fail(ri, 'stuck in the war: ' + E.filter(inWar).map(e => e.pid));
  // Engines that reached the epilogue hold there until every player is out of the war
  for (const e of E) { const v = e.sim.coopEpi(); if (v && !v.hold && !R.epi.open) fail(ri, `${e.pid} left the epilogue hold before the room opened it`); }
  stat.warDead += R.warDead.size;
  const epiE = E.filter(e => e.sim.S && !e.sim.S.dead && e.sim.coopEpi());
  for (const e of E) if (e.sim.S.dead && R.epi.ready[e.pid]) fail(ri, `${e.pid} died in the war but joined the epilogue clock`);
  for (const e of E) if (!e.sim.S.dead && e.sim.S.phase === 'epi' && !e.sim.coopEpi()) fail(ri, `${e.pid} reached the epilogue without the shared clock`);
  if (!epiE.length) { stat.rooms++; return; }
  stat.epi += epiE.length;
  // 2. The epilogue. p1 (if it reached the epilogue) lives with no mana at all: a kept servant must fade
  const poor = epiE.find(e => e.pid === 'p1');
  const alive = e => e.sim.S && !e.sim.S.dead;
  const seenMet = {}, waitSince = {}, snapped = {};
  let g = 0;
  for (; g < 600000 && epiE.some(alive); g++) {
    const e = epiE[g % epiE.length]; if (!alive(e)) continue;
    if (e === poor && e.sim.S.st) e.sim.S.st.mana = 0;
    step(e);
    if (!alive(e)) continue;
    const v = e.sim.coopEpi(), S = e.sim.S; if (!v) { fail(ri, `${e.pid} lost the shared clock`); break; }
    if (FAM && !e.famDone && e !== poor && v.y >= 1 && !S.pending && S.hero && !S.flags.manaKeep && v.keep !== 'mana') { e.famDone = 1;   // set up after the keep-or-part choice
      Object.assign(S.flags, { stay: 1, relWed: 1 }); delete S.flags.stayAway; delete S.flags.stayDied;
      S.fam.kids.push({ name: 'Test', sex: 'f', age: 0, circ: 0, hero: S.hero, bio: true }); S.flags.relKid = S.fam.kids.length - 1; famSet++;
      if (S.war && S.war.cw) { const o = (S.war.cw.humans || []).map(h => h.pid).filter(p => p !== e.pid);   // war memories: an ally, a betrayal, a crisis the room overcame
        const H_ = S.war.cw.hist || (S.war.cw.hist = []); if (o[0]) H_.push({ d: 2, k: 'pact', a: e.pid, b: o[0] }); if (o[1]) H_.push({ d: 4, k: 'duel', key: '4.1', a: o[1], b: e.pid, kind: 'raid', bet: 1 });
        if (!S.war.crisis) S.war.crisis = { type: 'black', done: true, stage: 3, units: [{ i: 1, cx: 'boss', alive: false }] }; } continue; }
    // Year barrier: no engine lives past a year the room has not opened
    const lived = S.age - S.epi.cx.age0;
    if (!v.done && lived > R.epi.year) { fail(ri, `${e.pid} lived ${lived} epilogue years but the room opened only ${R.epi.year}`); break; }
    // Mana contract: no wedding, no child, and only the reviewed bond events (no papers, no name, no living-together scenes)
    if (S.flags.manaKeep) { stat.kept += !e.kept; e.kept = 1;
      if (S.flags.war === 'victor' || S.flags.war === 'shared') { fail(ri, `${e.pid} won the Grail but was offered the mana contract`); break; }
      if (S.flags.relWed && !e.wedBefore || (S.flags.relKid != null && !e.kidBefore)) { fail(ri, `${e.pid}: a mana-kept servant got a wedding or a child`); break; }
      const used = (S.epi.relUsed || []).slice(e.relN | 0).filter(id => !MK_OK.includes(id));
      if (used.length) { fail(ri, `${e.pid}: a mana-kept servant got bond events outside the allow-list: ${used}`); break; } }
    else { e.wedBefore = !!S.flags.relWed; e.kidBefore = S.flags.relKid != null; e.relN = (S.epi.relUsed || []).length; }
    if (S.flags.mkFaded && !e.faded) { e.faded = 1; stat.faded++; stat.fade.push((e === poor ? 'poor@' : '') + lived + '/m' + S.st.mana); }
    if (v.done && !e.capped) { e.capped = 1; stat.capped += S.dead ? 0 : 1; }
    // Meetings: both sides compute the same outcome (my choice and theirs, seen from each side)
    for (const [y, m] of Object.entries(v.met || {})) { const id = y + '|' + m.k; if (seenMet[id + e.pid]) continue; seenMet[id + e.pid] = 1; stat.applied++;
      const o = seenMet[id]; if (o && (o.mine !== m.theirs || o.theirs !== m.mine)) fail(ri, `meeting ${id}: ${e.pid} saw ${m.mine}/${m.theirs}, the other ${o.mine}/${o.theirs}`); else if (!o) { seenMet[id] = m; stat.mix[(m.mine === 1 ? 1 : 0) + (m.theirs === 1 ? 1 : 0)]++; } }
    // An absent partner (dead, off the clock, or skipped the meeting): fill their choice like coop/epi-core.js fill()
    if (v.wait && v.wait.k === 'meet') { const q = v.wait, id = q.y + '|' + q.m;
      waitSince[id] = waitSince[id] || g;
      const gone = R.warDead.has(q.o) || R.epi.out.has(q.o);
      if (gone || g - waitSince[id] > 3000) { const C = (R.epi.ch[q.y] || {})[q.m] || {}; if (C[q.o] === undefined) { R.choose(q.y, q.m, q.o, -1); stat.filled++; } } }
    // A snapshot at a year gate loads back to the same state
    if (v.wait && v.wait.k === 'year' && !S.pending && !snapped[e.pid + v.y] && v.y % 7 === 1) { snapped[e.pid + v.y] = 1;
      const s2 = makeSim(); s2.setHooks({ ...recorder().hooks, ...R.hooks(e.pid) }); s2.load(JSON.parse(JSON.stringify(e.sim.snapshot())));
      if (core(s2.S) !== core(S)) { const a = JSON.parse(core(S)), b = JSON.parse(core(s2.S)); fail(ri, `${e.pid}: snapshot at year gate ${v.y} did not load back the same: ${Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => k + '=' + JSON.stringify(a[k]).slice(0, 150) + ' vs ' + JSON.stringify(b[k]).slice(0, 150)).join(' ; ')}`); }
      else if (JSON.stringify(s2.coopEpi()) !== JSON.stringify(v)) fail(ri, `${e.pid}: clock view differs after loading the year ${v.y} snapshot`);
      stat.snaps++; }
  }
  const stuck = epiE.filter(alive);
  if (stuck.length) { for (const e of stuck) fail(ri, `${e.pid} stuck in the epilogue: ${JSON.stringify(e.sim.coopEpi())} room year ${R.epi.year} pending ${!!e.sim.S.pending}`); return; }
  // Everyone who died left the clock
  for (const e of epiE) if (!R.epi.out.has(e.pid)) fail(ri, `${e.pid} died without leaving the clock`);
  if (poor && poor.kept && !poor.faded) fail(ri, 'p1 kept a servant with no mana but it never faded');
  stat.years.push(R.epi.year);
  stat.rooms++;
}

for (let ri = 0; ri < ROOMS; ri++) {
  try { runRoom(ri); } catch (e) { fail(ri, 'threw ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' / ')); }
}
console.log(`co-op epilogue: rooms ${stat.rooms}/${ROOMS} × ${P} · on the clock ${stat.epi} · war dead ${stat.warDead} · room years ${stat.years.join(',')} · kept ${stat.kept} faded ${stat.faded} · meetings ${stat.meets} applied ${stat.applied} (cold sides 0/1/2: ${stat.mix}) filled ${stat.filled} · past cap ${stat.capped} · snapshots ${stat.snaps} · faded at ${stat.fade.join(',')}`);
if (FAM) { for (const e of ALL_E.flat()) for (const t of e.r.rec.dec) if (FAM_T.includes(t)) famSeen[t] = (famSeen[t] || 0) + 1;
  console.log('family set up for', famSet, 'masters · scenes', JSON.stringify(famSeen));
  const kinds = ['A first word', 'The first day of school', 'A legend at bedtime', 'Leaving home'].filter(t => famSeen[t]).length;
  if (famSet && !['Dinner at home', 'A room of your own', 'The winter festival', 'A birthday', 'A dream of the war'].some(t => famSeen[t])) fails.push('no co-op daily-life scene (dinner, the room, the festival, a birthday, a dream) came up in the epilogue');
  if (famSet && !['Old comrades', 'An old ally', 'A late apology'].some(t => famSeen[t])) fails.push('no war-memory scene (old comrades · an old ally · a late apology) came up');
  if (!famSet) fails.push('no master could be set up with a family (the test would be idle)'); else if (kinds < 2) fails.push('fewer than 2 kinds of family scene came up for married masters with a newborn'); }
if (fails.length) { console.log('FAIL:'); fails.slice(0, 20).forEach(f => console.log('  ' + f)); process.exit(1); }
console.log('PASS');
