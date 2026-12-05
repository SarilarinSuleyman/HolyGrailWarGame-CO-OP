// co-op M4.2: live battles between players — several real engines play one shared war through a fake room with the night board
// (the same rules as src/coop/room.js: first write wins; values arrive after a small network delay; a slot an absent player never fills
// is filled with 'auto' when someone waited on it longer than the time limit). C2: when both duel cards are in, the fake room runs the
// battle with the combat core as src/coop/room.js does (servants on their own judgement) and puts the result on the board a little later.
//   node dev/coop/m4/pvp.js [public/index.html] [rooms] [players]
// The driver raids other masters on purpose (half of the nights when it can) and makes one player slow in every other room.
// Checks: nobody gets stuck (every engine leaves the war, every duel ends) · both engines of a duel compute the same winner from the board ·
// the loser's engine lost its servant, the winner's did not (unless the Grail war went on to kill it later) · one duel per master per night ·
// on the final night the bracket leaves at most one master standing · at most one Grail winner.
const path = require('path');
const { load, recorder } = require('../simload');
const TC = require('../../../public/combat/turn.js'), Core = TC.CORE;   // C12: battles in the turn core, as the room server runs them
const file = process.argv[2] || path.join(__dirname, '../../../public/index.html');
const ROOMS = +(process.argv[3] || 6), P = +(process.argv[4] || 4);
const BOSS = (process.argv.find(a => a.startsWith('--boss=')) || '').slice(7);   // --boss=black|beast: the room's crisis boss (the black Grail / Kiara) rises on day 4: checks the truce (no raids while it stands)
const { makeSim, ctx } = load(file, { ghostP: 0, crisis: BOSS ? (BOSS === 'beast' ? 'beast3R' : 'black') : false });
if (BOSS) ctx.__CX_DESC = 4;
ctx.CombatHeroes = require('../../../public/combat/heroes.js');   // English servant legends (the page loads combat/heroes.js)
ctx.COOP_ROMANCE = require('../../../public/coop/romance.js');   // the co-op bond scenes' servant lines (the page loads coop/romance.js)
const BOND_T = ['A quiet night', 'Night watch', 'For you', 'Back to back', 'Another servant', 'A worthy rival'];
const fails = [], stat = { accTop: 0, afkNew: 0, saved: 0, aday: { one: 0, both: 0, base: 0 }, org: { city: 0, me: 0 }, life: { cook: 0, scene: 0, pre: 0 }, so: { Dream: 0, Place: 0, Bond: 0 }, ov: { warn: 0, bounty: 0, paid: 0, carried: 0, lost: 0 }, ev: { city: 0, me: 0 }, res: { study: 0, done: 0, cards: 0 }, zone: { set: 0, st: 0, lists: 0 }, dayAct: { train: 0, shop: 0, rumour: 0 }, hist: 0, histWin: 0, pacts: 0, offers: 0, bet: 0, bond: {}, groups: 0, allies: 0, cards: 0, mages: 0, fighters: 0, mdead: 0, trust: 0, secs: [], noKnow: 0, rooms: 0, duels: 0, raids: 0, meets: 0, finals: 0, autos: 0, ko: 0, flee: 0, draw: 0, down: 0, days: [] };
const fail = (r, m) => fails.push(`room ${r}: ${m}`);
let rs = 12345; const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };

function makeRoom(pids) {
  const R = { day: 0, rep: {}, worlds: {}, done: new Set(), host: pids[0], pids, got: {}, board: {}, wire: [], it: 0, firstAt: {} };
  R.advance = () => {
    for (let g = 0; g < 40 && R.day > 0; g++) {
      const live = R.pids.filter(p => !R.done.has(p));
      if (live.some(p => !(R.rep[R.day] && R.rep[R.day][p]))) return;
      R.day++;
    }
  };
  const live = () => R.pids.filter(p => !R.done.has(p));
  // The room stores a board value (first write wins)
  R.store = (n, slot, pid, val) => { const B = R.board[n] || (R.board[n] = {}), S = B[slot] || (B[slot] = {}); if (S[pid] !== undefined) return; S[pid] = JSON.parse(JSON.stringify(val)); R.firstAt[n + '|' + slot + '|' + pid] = R.it; if (val === 'auto') stat.autos++;
    if (slot.startsWith('c:') && Object.keys(S).length >= 2) R.battle(n, slot.slice(2), S); };
  // The server's battle (the same rules as room.js btStart · btTick): sides by sorted player id, heroes from the roster, the cards' state
  R.battle = (n, key, S) => {
    // C4: who is in the meeting comes from the cards' 'with' list; the battle waits for all of them; downed masters stay out
    const wl = Object.values(S).find(v => v && typeof v === 'object' && Array.isArray(v.with)); if (!wl) return; const pids = wl.with.slice().sort();
    if (!pids.every(p => S[p] !== undefined) || R.board[n]['r:' + key]) return;
    const ok = v => v === 'auto' || (v && typeof v === 'object' && !v.down), live = pids.filter(p => ok(S[p]));
    if (live.length < 2) { R.wire.push({ n, slot: 'r:' + key, pid: '_', val: { win: live[0] || null, winners: live.slice(0, 1), t: 0, none: 1, sides: {} }, at: R.it + 2 }); R.board[n]['r:' + key] = {}; return; }
    if (pids.length > 2) stat.groups++;
    const tm = (Object.values(S).find(v => v && typeof v === 'object' && v.team) || {}).team || {};
    const num = (x, lo, hi, d) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);
    const side = (p, id) => { const c = S[p] === 'auto' ? {} : S[p], auto = S[p] === 'auto';
      const ml = {}; for (const [k, v] of Object.entries((c.magic && typeof c.magic === 'object') ? c.magic : {}).slice(0, TC.MAX_SPELLS)) if (TC.SPELLS[k]) ml[k] = num(v, 1, 4, 1);
      if (!auto) { stat.cards++; if (Object.keys(ml).length) stat.mages++; if (c.body) stat.fighters++; if (['snare', 'aegis', 'transfer', 'scry'].some(k => ml[k]) || (c.pas && (c.pas.layered || c.pas.thrift))) stat.res.cards++; }
      return { id, human: false, master: { name: p, seals: num(c.seals, 0, 3, auto ? 1 : 3), circuits: num(c.circ, 0, 100, 50), hpPct: num(c.mhp, 1, 100, 100), ...(auto ? {} : { magic: Object.keys(ml), magicLv: ml, ...(c.pas ? { pas: c.pas } : {}) }), body: num(c.body, 0, 4, 0) },
        servants: [{ hero: R.heroes[p], hpPct: num(c.hp, 1, 100, auto ? 60 : 100), sm: num(c.sm, 0, 100, auto ? 50 : 80), trust: num(c.trust, 0, 100, 50), compat: num(c.fit, 0, 100, 50), ...(c.bond ? { bond: c.bond } : {}) }] }; };
    const ID = 'abcdefg', know = p => Object.fromEntries(live.filter(q => q !== p).map(q => [ID[pids.indexOf(q)], S[p] && typeof S[p] === 'object' && S[p].know && typeof S[p].know[q] === 'number' ? S[p].know[q] : 45]));
    if (live.some(p => S[p] !== 'auto' && !(S[p].know && typeof S[p].know === 'object'))) stat.noKnow++;
    const st = TC.create({ seed: (rnd() * 2147483647) | 1, noEscape: key.startsWith('F'), sides: live.map(p => ({ ...side(p, ID[pids.indexOf(p)]), know: know(p), ...(tm[p] ? { team: tm[p] } : {}) })) });
    TC.auto(st);
    const sm = TC.summary(st), pid = id => pids[ID.indexOf(id)]; let team = sm.team;
    if (team == null && st.noEscape) { const sc = {}; for (const x of Object.values(sm.sides)) sc[x.team] = (sc[x.team] || 0) + (x.alive && !x.gone ? 1000 + x.hp : 0); team = Object.keys(sc).sort((p, q) => sc[q] - sc[p] || (p < q ? -1 : 1))[0]; }
    const winners = Object.entries(sm.sides).filter(([, x]) => team != null && x.team === team).map(([id]) => pid(id)), sides = {};
    for (const [id, x] of Object.entries(sm.sides)) sides[pid(id)] = x;
    const res = { win: winners[0] || null, winners, team, t: sm.t, turns: sm.turns, timeout: sm.timeout, sides };
    R.board[n]['r:' + key] = R.board[n]['r:' + key] || {};
    stat.secs.push(sm.turns);
    R.wire.push({ n, slot: 'r:' + key, pid: '_', val: res, at: R.it + 3 });
  };
  // Network: a value reaches the room a few loop turns later
  R.deliver = () => { const keep = []; for (const m of R.wire) { if (m.at <= R.it) R.store(m.n, m.slot, m.pid, m.val); else keep.push(m); } R.wire = keep; };
  R.hooks = pid => ({
    coopHost: () => pid === R.host,
    coopMe: () => pid,
    coopGate: (k, n) => k === 'day' ? n <= R.day : k === 'world' ? (n in R.worlds) || R.done.has(R.host) : k === 'final' ? (('F' + n) in R.worlds) || R.done.has(R.host)
      : k === 'intents' ? live().every(p => R.board[n] && R.board[n].i && R.board[n].i[p] !== undefined) : false,
    coopWorldFor: n => { if (!R.worlds[n]) return null; (R.got[pid] = R.got[pid] || []).push(n); return JSON.parse(JSON.stringify(R.worlds[n])); },
    coopReports: n => Object.entries(R.rep[n] || {}).filter(([p]) => p !== pid).map(([p, report]) => ({ pid: p, report: JSON.parse(JSON.stringify(report)) })),
    coopSend: (t, n, x) => {
      x = JSON.parse(JSON.stringify(x));
      if (t === 'report') { (R.rep[n] = R.rep[n] || {})[pid] = x; if (x.me && x.me.done) R.done.add(pid); R.advance(); }
      else if (t === 'world' || t === 'final') { if (pid !== R.host) fail(R.id, 'non-host sent ' + t); const k = t === 'final' ? 'F' + n : n; if (!R.worlds[k]) R.worlds[k] = x; }
    },
    coopBoard: (n, slot) => { const S = R.board[n] && R.board[n][slot]; return S ? JSON.parse(JSON.stringify(S)) : null; },
    coopPut: (n, slot, val) => { R.wire.push({ n, slot, pid, val: JSON.parse(JSON.stringify(val)), at: R.it + 1 + (R.slow === pid ? 60 : Math.floor(rnd() * 3)) }); },
  });
  // The bridge's absent-player rule: an engine waiting on a slot it filled long ago asks the room to fill the missing ones with 'auto'
  R.absent = (pid, q) => {
    if (!q || !q.slot) return;
    const S = (R.board[q.n] || {})[q.slot] || {}, at = R.firstAt[q.n + '|' + q.slot + '|' + pid];
    for (const p of q.pids || []) if (p !== pid && S[p] === undefined && R.done.has(p)) R.store(q.n, q.slot, p, 'down');   // out of the war: at once
    if (q.any || S[pid] === undefined || at === undefined || R.it - at < 40) return;
    for (const p of q.k === 'intents' ? live() : (q.pids || [])) if (p !== pid && S[p] === undefined) R.store(q.n, q.slot, p, 'auto');
  };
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

// The test driver's pick: raid another master on half of the nights it can, otherwise the auto-pick
function pick(sim) {
  const d = sim.S.pending, cs = d.choices || [];
  const raid = cs.findIndex(c => c.t === 'Raid another master' && !c.off);
  const day = cs.map((c, i) => ['Train together', 'Buy supplies', 'Listen for rumours', 'Study magecraft', 'Study magecraft', 'Walk the city together', 'Cook for your servant', 'Share a base with your ally'].includes(c.t) && !c.off ? i : -1).filter(i => i >= 0);
  if (d.title === 'Where will you make your base?' && rnd() < 0.85) { const k = cs.findIndex(c => /^(City centre|The residential district)/.test(c.t) && !c.off); if (k >= 0) return k; }   // crowded streets: raids there are public (the overseer)
  if (d.title === 'What will you study?') { const k = cs.findIndex(c => !c.off && c.t !== '그만둔다'); if (k >= 0) return k; }   // one project at a time
  const org = cs.findIndex(c => ['A letter from the Clock Tower', 'An executor at your door', 'An Atlas alchemist', 'A mage hunter’s offer'].includes(c.t) && !c.off);
  if (org >= 0) return org;   // secret organisations' offers
  if (['A letter from the Clock Tower', 'An executor at your door', 'An Atlas alchemist', 'A mage hunter’s offer'].includes(d.title)) return 0;
  if (d.title !== 'A day in the city') { const city = cs.findIndex(c => c.t === 'A day in the city' && !c.off); if (city >= 0 && rnd() < 0.7) return city; }   // the co-op day menu
  const walk = cs.findIndex(c => c.t === 'Walk the city together' && !c.off);
  if (walk >= 0 && rnd() < 0.2) return walk;   // Spirit Origin records (the Place; trust for the Bond)
  const study = cs.findIndex(c => c.t === 'Study magecraft' && !c.off);
  if (study >= 0 && rnd() < 0.3) return study;
  if (day.length && rnd() < 0.3) return day[Math.floor(rnd() * day.length)];   // the co-op day activities
  const base = cs.findIndex(c => (c.t === 'Choose a base' && rnd() < 0.6 || c.t === 'Move your base' && rnd() < 0.04) && !c.off);
  if (base >= 0) return base;   // co-op zones
  const acc = cs.findIndex(c => /^Accept .+'s alliance$/.test(c.t) && !c.off);
  if (acc >= 0) { stat.accTop++; return acc; }   // an offer from last night, answered in one step
  const ally = cs.findIndex(c => c.t === 'Propose an alliance' && !c.off);
  if (ally >= 0 && (rnd() < 0.35 || /offered you an alliance/.test(cs[ally].d || ''))) return ally;   // an offer is always answered   // alliances: the drivers all pick the first master listed, so offers often meet
  if (d.title === 'Whom will you meet tonight?') { const k = cs.findIndex(c => /offered you|Already your ally/.test(c.d || '')); return k >= 0 ? k : 0; }
  if (raid >= 0 && rnd() < 0.5) return raid;
  const scout = cs.findIndex(c => c.t === '정찰을 나간다' && !c.off);
  if (raid >= 0 && scout >= 0 && rnd() < 0.5) return scout;   // two scouts may run into each other
  if (d.title === 'Which master will you strike?') { const k = cs.findIndex(c => c.t !== '그만둔다'); if (k >= 0) return k; }
  if (d.title === 'A day in the city') { const ok = cs.map((c, i) => !c.off && c.t !== 'Back' ? i : -1).filter(i => i >= 0); if (ok.length) return ok[Math.floor(rnd() * ok.length)]; }
  const a = sim.autoChoice(d); if (NEW_DAY.includes((cs[a] || {}).t) && cs.some(c => c.auto && !c.off)) stat.afkNew++;   // an absent master (the timer) never spends the day on the new co-op actions
  return a;
}
const NEW_DAY = ['Train together', 'Buy supplies', 'Listen for rumours', 'Choose a base', 'Move your base', 'Walk the city together', 'Cook for your servant', 'Study magecraft', 'Share a base with your ally', 'A day in the city', 'A letter from the Clock Tower', 'An executor at your door', 'An Atlas alchemist', 'A mage hunter’s offer'];

function runRoom(ri) {
  const pids = Array.from({ length: P }, (_, k) => 'p' + k);
  const R = makeRoom(pids); R.id = ri;
  ctx.__CW_OVLIM = ri % 2 ? 1 : 0;   // odd rooms: the overseer's first strike is a bounty (so bounties and their reward come up)
  if (ri % 2 === 1) R.slow = pids[P - 1];
  const E = [], taken = [];
  for (let k = 0; k < P; k++) {
    const x = toReady(7000 + ri * 131 + k * 11, taken);
    if (!x) return fail(ri, `player ${k} never reached READY`);
    const v = x.sim.coop(); taken.push(v.cls);
    E.push({ pid: pids[k], sim: x.sim, r: x.r, maxDay: 0, duels: {}, seen: new Set() });
    stat.life.pre += Object.keys(x.sim.S.once || {}).filter(id => id.startsWith('cx_l_')).length;   // co-op daily life before the war
  }
  const roster = E[0].sim.coopRoster(taken);
  R.heroes = Object.fromEntries(E.map(e => [e.pid, e.sim.coop().hero]));
  for (const e of E) {
    e.sim.setHooks({ ...e.r.hooks, ...R.hooks(e.pid) });
    const ok = e.sim.coopWarStart({ npcs: roster.npcs, humans: E.filter(o => o !== e).map(o => ({ pid: o.pid, name: o.sim.S.name, cls: o.sim.coop().cls, hero: o.sim.coop().hero })) });
    if (!ok) return fail(ri, 'coopWarStart refused for ' + e.pid);
  }
  R.day = 1;
  // drive an engine until it told the room it left the war (the Grail winner's finale sends it after the ending scenes)
  const inWar = e => e.sim.S && !e.sim.S.dead && e.sim.S.phase === 'war' && !R.done.has(e.pid);
  let g = 0;
  for (; g < 600000 && E.some(inWar); g++) {
    R.it = g; R.deliver();
    const e = E[g % P]; if (!inWar(e)) continue;
    if (R.slow === e.pid && Math.floor(g / P) % 7) continue;   // a slow player: acts on one turn in seven
    for (let s = 0; s < 4 && inWar(e); s++) {
      const S = e.sim.S, w = S.war;
      if (w.pv && !e.duels[w.pv.key]) e.duels[w.pv.key] = { v: JSON.parse(JSON.stringify(w.pv)), day: w.day };
      if (S.pending) e.sim.resolve(pick(e.sim), 'x'); else e.sim.tick(1);
      const w2 = e.sim.S.war;
      if (w2 && w2.pv && !e.duels[w2.pv.key]) e.duels[w2.pv.key] = { v: JSON.parse(JSON.stringify(w2.pv)), day: w2.day };
      // a duel just ended on this engine: what it did to my servant
      for (const k of Object.keys((w2 && w2.pvDone) || {})) if (!e.seen.has(k)) { e.seen.add(k); const D = e.duels[k]; if (D) { D.alive = !!(w2.heroAlive && !e.sim.S.dead); D.trust = w2.trust; D.out = e.sim.coopPvpOutcome(D.v); } }
      const v = e.sim.coop(); if (v && v.war) R.absent(e.pid, v.war.wait);
      const d = w2 && w2.day;
      if (d > e.maxDay) { e.maxDay = d; if (d > R.day) fail(ri, `${e.pid} on day ${d} but the room opened only ${R.day}`); }
    }
  }
  const stuck = E.filter(inWar);
  if (stuck.length) {
    for (const e of stuck) { const v = e.sim.coop(); fail(ri, `${e.pid} stuck: day ${v && v.war && v.war.day} tod ${v && v.war && v.war.tod} wait ${JSON.stringify(v && v.war && v.war.wait)} pv ${JSON.stringify(v && v.war && v.war.pv)} room day ${R.day} done ${[...R.done]}`); }
    return;
  }
  for (const e of E) if (!R.done.has(e.pid)) { const S = e.sim.S, w = S.war; fail(ri, `${e.pid} left the war without a final report: dead ${S.dead} phase ${S.phase} ended ${w && w.ended} cw ${w && JSON.stringify({ fin: w.cw.fin, sent: w.cw.sent, wait: w.cw.wait })} day ${w && w.day} flag ${S.flags.war} log ${JSON.stringify((S.log || []).slice(-4).map(x => x.t || x))}`); }
  // One duel per master per night
  for (const [n, W] of Object.entries(R.worlds)) {
    if (!W.pvp) continue; const used = new Set();
    for (const x of W.pvp) { if (x.al && x.al.length) stat.allies++; for (const p of [x.a, x.b, ...(x.al || [])]) { if (used.has(p)) fail(ri, `${p} in two duels on night ${n}`); used.add(p); } if (x.kind === 'raid') stat.raids++; else stat.meets++; }
  }
  // Both engines of a duel: the same winner · the loser lost the servant, the winner kept it
  const keys = new Set(E.flatMap(e => Object.keys(e.duels)));
  for (const k of keys) {
    const ds = E.map(e => ({ e, D: e.duels[k] })).filter(x => x.D && x.D.out !== undefined);
    stat.duels++; if (k.startsWith('F')) stat.finals++;
    if (ds.some(x => !x.D.out)) { fail(ri, `duel ${k}: ended on an engine but the board has no result`); continue; }
    const wins = new Set(ds.map(x => (x.D.out.winners || []).slice().sort().join()));
    if (wins.size > 1) fail(ri, `duel ${k}: engines disagree on the winner ${[...wins]}`);
    const B = R.board[ds[0].D.v.d] || {}, cards = B['c:' + k] || {};
    const fled = ds.some(x => !(x.D.out.winners || []).length), res = (B['r:' + k] || {})._;
    if (Object.values(cards).some(c => c && c.down)) stat.down++; else if (fled) stat.flee++; else stat.ko++;
    for (const { e, D } of ds) {
      if (!(D.out.winners || []).length) continue;
      const won = D.out.winners.includes(e.pid);
      if (won && !D.alive && !e.sim.S.dead && !(res && res.sides[e.pid] && !res.sides[e.pid].alive)) fail(ri, `duel ${k}: ${e.pid} won but lost the servant`);
      if (!won && D.alive && !(cards[e.pid] === 'auto') && !(res && res.sides[e.pid] && res.sides[e.pid].alive)) fail(ri, `duel ${k}: ${e.pid} lost but kept the servant`);
      if (res && res.sides[e.pid] && !res.sides[e.pid].alive && D.alive) fail(ri, `duel ${k}: ${e.pid}'s servant fell in the battle but the engine kept it`);
      if (res && res.sides[e.pid] && res.sides[e.pid].alive && res.sides[e.pid].trust != null) { stat.trust++; if (Math.round(D.trust) !== res.sides[e.pid].trust) fail(ri, `duel ${k}: ${e.pid}'s trust ${Math.round(D.trust)} is not the battle's ${res.sides[e.pid].trust}`); }   // C5
      if (res && res.sides[e.pid] && !res.sides[e.pid].malive) { stat.mdead++; if (!e.sim.S.dead) fail(ri, `duel ${k}: ${e.pid}'s master fell in the battle but lives on`); }   // C3
    }
  }
  // Final night: at most one master still has a servant
  const fin = E.filter(e => e.sim.S.war && e.sim.S.war.final && e.sim.S.war.heroAlive && !e.sim.S.dead);
  if (fin.length > 1) fail(ri, "more than one master standing after the final night: " + fin.map(e => e.pid) + " · duels " + E.map(e => e.pid + "=" + Object.keys(e.duels)).join(" "));
  const win = E.filter(e => ['victor', 'won', 'wish'].includes(e.sim.S.flags && e.sim.S.flags.war));
  if (win.length > 1) fail(ri, 'two Grail winners: ' + win.map(e => e.pid));
  for (const e of E) for (const t of e.r.rec.dec) if (BOND_T.includes(t)) stat.bond[t] = (stat.bond[t] || 0) + 1;
  for (const e of E) for (const l of e.r.rec.log) { const t = l && (l.t || l.text || l.msg || (typeof l === 'string' ? l : '')); if (typeof t !== 'string') continue; if (/^You trained with/.test(t)) stat.dayAct.train++; else if (/^You went to the market/.test(t)) stat.dayAct.shop++; else if (/^Over coffee you heard/.test(t)) stat.dayAct.rumour++; else if (/This is your one warning|has been warned for/.test(t)) stat.ov.warn++; else if (/put a bounty on your head|Notice from the overseer: a bounty on/.test(t)) stat.ov.bounty++; else if (/^The overseer kept his word/.test(t)) stat.ov.paid++; else if (/Spirit Origin record: the (Dream|Place|Bond)/.test(t)) stat.so[t.match(/record: the (Dream|Place|Bond)/)[1]]++; else if (/Clock Tower observer|The Clock Tower is watching you|Burial Agency (came|swept)|Executors of the Burial Agency|alchemist of the Atlas Institute left|[Mm]age hunters (came|struck|were paid)/.test(t)) stat.org.city++; else if (/^(The money came the next morning|She wrote everything down|The calculation (ran|said)|He took the money and the spare room)/.test(t)) stat.org.me++; else if (/^You moved your things into .+ next door to your ally/.test(t)) stat.aday.base++; else if (/^You cooked dinner for/.test(t)) stat.life.cook++; else if (/^(You came home to find your room changed|You found .+ (polishing|practising|fishing|sharpening|carving|watching|reading|tinkering|brewing|folding|learning|building|sitting|praying|mending|playing|dancing|rearranging|writing))|^You walked the festival stalls|^It was your birthday|^You dreamed of an ordinary day/.test(t)) stat.life.scene++; else if (/^City news: /.test(t)) stat.ev.city++; else if (/^(A folded note was pushed|In an antique shop|Someone followed you home|A child dropped|Caught in a cold rain|An old debt of your family)/.test(t)) stat.ev.me++; else if (/^You spent the day (on|reworking)/.test(t)) stat.res.study++; else if (/^Your research bears fruit|^You reworked a spell/.test(t)) stat.res.done++; else if (/^You set up your base in|^You moved your base/.test(t)) stat.zone.set++; else if (/Another master has moved into|share a base|is yours alone tonight|keeps a workshop in/.test(t)) stat.zone.st++; }
  { const ad = e => ((e.sim.S.war && e.sim.S.war.cw && e.sim.S.war.cw.hist) || []).filter(h => h.k === 'aday');   // ally days: the same scene on the same day for both
    for (const e of E) for (const h of ad(e)) { stat.aday.one++; const o = E.find(q => q.pid === h.b); if (o && ad(o).some(q => q.d === h.d && q.b === e.pid && q.n === h.n)) stat.aday.both++; } }
  { const H0 = E.find(e => e.pid === R.host), hn = o => JSON.stringify(Object.fromEntries(Object.entries(o || {}).map(([p, x]) => [p, x.n | 0]).filter(([, n]) => n).sort()));   // the overseer's tally travels with the world (a new host carries it on)
    const want = H0 && hn(H0.sim.S.war && H0.sim.S.war.cw && H0.sim.S.war.cw.ovs);
    if (want && want !== '{}') for (const e of E) if (e !== H0 && e.sim.S.war && !e.sim.S.dead && e.sim.S.war.cw && e.sim.S.war.cw.ovD) { const have = hn(e.sim.S.war.cw.ovs); if (have === want) stat.ov.carried++; else stat.ov.lost++; } }
  for (const e of E) { const s1 = e.sim.snapshot && e.sim.snapshot(), w1 = s1 && (s1.war || (s1.S && s1.S.war)); if (!w1 || !w1.cw) continue;   // the new co-op state survives a save and a load (save point → load → save point)
    const K = w => JSON.stringify([w.cwZ, w.cwRes, w.cwSO, w.cwLife, w.cwOrgP, w.cwEvP, w.cw.zn, w.cw.ovs, w.cw.ev, w.cw.bounty, w.cw.pacts, w.cw.hist && w.cw.hist.length]);
    const d = makeSim(); d.setHooks({ ...e.r.hooks }); d.load(JSON.parse(JSON.stringify(s1))); const s2 = d.snapshot(), w2 = s2 && (s2.war || (s2.S && s2.S.war));
    if (!w2 || K(w2) !== K(w1)) fail(ri, e.pid + ': the co-op war state changed through a load: ' + (w2 ? K(w1).slice(0, 200) + ' → ' + K(w2).slice(0, 200) : 'no war after the load')); else stat.saved++; }
  for (const e of E) { const z = e.sim.cwZones && e.sim.cwZones(); if (z) { stat.zone.lists++; if (z.length !== 7) fails.push('zone list is not 7 zones'); if (z.some(x => typeof x.n !== 'string' || !x.n || typeof x.c !== 'number')) fails.push('a zone has no name or no pair count: ' + JSON.stringify(z[0])); } }   // the co-op bond scenes that came up
  if (BOSS) { const ns = Object.keys(R.worlds).filter(k => !k.startsWith('F')).map(Number).sort((a, b) => a - b), up = W => W && W.cx && (W.cx.units || []).some(u => u.cx === 'boss' && u.alive);
    let seen = 0; for (const n of ns) { const W = R.worlds[n]; if (up(W)) seen = 1; if (up(R.worlds[n - 1]) && up(W)) for (const d of W.pvp || []) if (d.kind === 'raid') fail(ri, 'a raid on night ' + n + ' while the crisis boss stands'); }
    if (seen) { stat.boss = (stat.boss || 0) + 1; const H0 = E.find(e => e.pid === R.host), tr = H0 && H0.sim.S.war && H0.sim.S.war.cwTruce; if (tr) stat.truce = (stat.truce || 0) + 1; } }
  { const ns = Object.keys(R.worlds).filter(k => !k.startsWith('F')).map(Number).sort((a, b) => a - b); let prev = [];   // alliances: a raid between allies is always a betrayal, and breaks the pact
    for (const n of ns) { const W = R.worlds[n], al = W.al || { pacts: [], new: [], off: [], bet: [] }, on = (a, b) => prev.some(p => p.u >= n && ((p.a === a && p.b === b) || (p.a === b && p.b === a)));
      stat.pacts += (al.new || []).length; stat.offers += (al.off || []).length; stat.bet += (al.bet || []).length;
      for (const d of W.pvp || []) if (d.kind === 'raid') { if (on(d.a, d.b) && !d.bet) fail(ri, `night ${n}: ${d.a} raided their ally ${d.b} without it counting as a betrayal`); if (d.bet && !on(d.a, d.b)) fail(ri, `night ${n}: a betrayal between masters who were not allied`); if (d.bet && d.def) fail(ri, `night ${n}: the betrayed master held their ground`); }
      for (const b of al.bet || []) if ((al.pacts || []).some(p => (p.a === b.a && p.b === b.b) || (p.a === b.b && p.b === b.a))) fail(ri, `night ${n}: the pact survived a betrayal`);
      prev = al.pacts || []; }
    for (const e of E) { const S = e.sim.S, got = e.pid === R.host ? ns : (R.got[e.pid] || []); if (!S.war || !S.war.cw || !got.length) continue;   // the war journal (summary): every duel of the worlds it applied, with the result once known
      const hist = S.war.cw.hist || [], wantK = got.flatMap(n => (R.worlds[n] && R.worlds[n].pvp) || []).map(d => d.key); stat.hist += hist.length; stat.histWin += hist.filter(h => h.k === 'duel' && h.win).length;
      for (const k of wantK) if (!hist.some(h => h.k === 'duel' && h.key === k)) fail(ri, `${e.pid}: duel ${k} missing from the war journal`); const gN = got.filter(k => !String(k).startsWith('F')), last = R.worlds[gN[gN.length - 1]], ld = +gN[gN.length - 1] || 0, want = JSON.stringify(((last && last.al && last.al.pacts) || []).filter(p => p.u >= ld).map(p => p.a + p.b + p.u).sort()), have = JSON.stringify((S.war.cw.pacts || []).filter(p => p.u >= ld).map(p => p.a + p.b + p.u).sort()); if (e.pid !== R.host && want !== have) fail(ri, `${e.pid}: pacts ${have} but the last world it applied says ${want}`); } }
  stat.days.push(Math.max(...E.map(e => e.maxDay)));
  stat.rooms++;
}

for (let ri = 0; ri < ROOMS; ri++) {
  try { runRoom(ri); } catch (e) { fail(ri, 'threw ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' / ')); }
}
console.log(`co-op pvp: rooms ${stat.rooms}/${ROOMS} × ${P} · last day ${stat.days.join(',')} · duels ${stat.duels} (raids ${stat.raids} · meets ${stat.meets} · final ${stat.finals}) · ko ${stat.ko} · no winner ${stat.flee} · down ${stat.down} · auto fills ${stat.autos} · group battles ${stat.groups} (raids with allies ${stat.allies}) · cards ${stat.cards} (mages ${stat.mages} · martial ${stat.fighters}) · masters fallen ${stat.mdead} · trust kept ${stat.trust} · battle ${stat.secs.length ? (stat.secs.reduce((a, b) => a + b, 0) / stat.secs.length).toFixed(1) : 0} turns avg`);
if (stat.noKnow) fails.push(`C12: ${stat.noKnow} duel cards carried no intel (know)`);
console.log('bond scenes: ' + JSON.stringify(stat.bond));
if (!BOSS && stat.duels && !stat.histWin) fails.push('the war journals hold no duel result');
if (!BOSS && !(stat.zone.set && stat.zone.st && stat.zone.lists)) fails.push('co-op zones never played out: ' + JSON.stringify(stat.zone));
console.log('zones: ' + JSON.stringify(stat.zone));
if (!BOSS && !(stat.res.study && stat.res.done && stat.res.cards)) fails.push('co-op magic research never reached a battle: ' + JSON.stringify(stat.res));
console.log('research: ' + JSON.stringify(stat.res));
if (!BOSS && !(stat.ev.city && stat.ev.me)) fails.push('co-op world events never came up: ' + JSON.stringify(stat.ev));
console.log('world events: ' + JSON.stringify(stat.ev));
if (!BOSS && !(stat.ov.warn + stat.ov.bounty)) fails.push('the co-op overseer never warned or put a bounty: ' + JSON.stringify(stat.ov));
console.log('overseer: ' + JSON.stringify(stat.ov));
if (stat.afkNew) fails.push(stat.afkNew + ' timer picks fell on the new co-op day actions');
if (!stat.saved) fails.push('no co-op war state went through a save and a load');
console.log('save/load: ' + stat.saved + ' engines · timer picks on new actions: ' + stat.afkNew);
if (!BOSS && !stat.ov.carried) fails.push('no engine but the host held the overseer tally (a new host would forget it): ' + JSON.stringify(stat.ov));
if (!BOSS && !(stat.so.Dream && stat.so.Place && stat.so.Bond)) fails.push('a kind of Spirit Origin record never came up: ' + JSON.stringify(stat.so));
console.log('spirit origin records: ' + JSON.stringify(stat.so));
if (!BOSS && !(stat.life.cook && stat.life.scene && stat.life.pre)) fails.push('co-op daily life never came up: ' + JSON.stringify(stat.life));
console.log('daily life: ' + JSON.stringify(stat.life));
if (!BOSS && !(stat.org.city && stat.org.me)) fails.push('the secret organisations never came up: ' + JSON.stringify(stat.org));
console.log('secret organisations: ' + JSON.stringify(stat.org));
if (!BOSS && stat.aday.one >= 3 && !stat.aday.both) fails.push('no ally day was shared by both allies: ' + JSON.stringify(stat.aday));
console.log('ally days: ' + JSON.stringify(stat.aday) + ' · offers accepted from the top of the night menu: ' + stat.accTop);
if (!BOSS && !stat.accTop) fails.push('an alliance offer never showed as an answer at the top of the night menu');
if (!BOSS && !(stat.dayAct.train + stat.dayAct.shop + stat.dayAct.rumour)) fails.push('no co-op day activity ever played out');
console.log('day activities: ' + JSON.stringify(stat.dayAct));
console.log(`war journals: ${stat.hist} entries · ${stat.histWin} duel results`);
console.log(`alliances: sealed ${stat.pacts} · one-sided offers ${stat.offers} · betrayals ${stat.bet}`);
if (!BOSS && !stat.pacts) fails.push('no alliance was ever sealed (the alliance checks would be idle)');
if (BOSS) { console.log('crisis boss up in', stat.boss | 0, 'rooms · truce called in', stat.truce | 0); if (!stat.boss) fails.push('the crisis boss never rose'); if ((stat.truce | 0) < (stat.boss | 0)) fails.push('a crisis boss rose but the host called no truce'); }
if (fails.length) { console.log('FAIL:'); fails.slice(0, 20).forEach(f => console.log('  ' + f)); process.exit(1); }
if (!stat.duels || (!stat.finals && !BOSS)) {   // with a crisis boss the last fight is often against it, not a final bracket
  console.log('FAIL: the run had no duels or no final bracket (the test would be idle)'); process.exit(1); }
console.log('PASS');
