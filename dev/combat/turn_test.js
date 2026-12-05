// Turn-based combat core (C12) checks.   node dev/combat/turn_test.js
'use strict';
const T = require('../../public/combat/turn.js');
const IDS = Object.keys(T.HER.HEROES);
let n = 0, fails = 0;
function ok(cond, what) { n++; if (!cond) { fails++; console.log('FAIL  ' + what); } }
const side = (id, hero, o = {}) => ({ id, human: !!o.human, know: o.know, master: { name: id.toUpperCase(), circuits: 50, magic: ['heal', 'gandr', 'reinforce'], seals: 3, ...(o.m || {}) }, servants: [{ hero, ...(o.sv || {}) }] });
const duel = (seed, a, b, o = {}) => T.create({ seed, ...(o.setup || {}), sides: [side('a', a, o.a || {}), side('b', b, o.b || {})] });
const U = (st, uid) => st.units.find(u => u.uid === uid);
// one turn with these choices (sides without one: the AI); a window is answered with `re` per side, or left to the AI
function turn(st, ca, cb, re = {}) {
  if (ca) T.choose(st, 'a', ca); if (cb) T.choose(st, 'b', cb);
  let r = T.resolve(st);
  for (let g = 0; r === 'window' && g < 5; g++) { for (const s of st.win.sides) if (re[s]) T.react(st, s, re[s]); r = T.resolve(st); }
  return r;
}
const evs = (st, e) => st.log.filter(x => x.e === e);

// 1) Determinism and replay
{
  const run = seed => { const st = duel(seed, 'siegfried', 'cuchulainn', { a: { human: 1 } }); for (let i = 0; i < 6 && !st.over; i++) turn(st, { cmd: ['quick', 'arts', 'buster'][i % 3], tgt: 'b' }); return JSON.stringify(st.log); };
  ok(run(7) === run(7), 'determinism: the same seed and choices give the same battle');
  ok(run(7) !== run(8), 'a different seed gives a different battle');
  const setup = { seed: 5, sides: [side('a', 'artoria', { human: 1 }), side('b', 'medusa', { human: 1 })] };
  const st = T.create(setup), inputs = [];
  for (let i = 0; i < 5 && !st.over; i++) { const ca = { cmd: 'arts', tgt: 'b' }, cb = { cmd: 'quick', tgt: 'a' }; T.choose(st, 'a', ca); T.choose(st, 'b', cb); inputs.push([st.t, 'c', 'a', ca], [st.t, 'c', 'b', cb], [st.t, 'done']); T.resolve(st); }
  const rp = T.replay(setup, inputs);
  ok(JSON.stringify(rp.log) === JSON.stringify(st.log), 'a battle replays from its setup and inputs (the server log)');
}

// 2) Every servant: battles end cleanly
{
  let bad = [], turns = 0, cnt = 0, to = 0;
  IDS.forEach((a, i) => { for (let k = 1; k <= 2; k++) { const b = IDS[(i * 7 + k * 13) % IDS.length]; if (a === b) continue;
    try { const st = duel(i * 31 + k, a, b); T.auto(st); cnt++; turns += st.t; if (!st.over) bad.push(a + '/' + b + ' never ended'); else if (st.over.timeout) to++;
      if (st.units.some(u => !Number.isFinite(u.hp) || !Number.isFinite(u.gauge == null ? 0 : u.gauge))) bad.push(a + '/' + b + ' NaN'); } catch (e) { bad.push(a + '/' + b + ' ' + e.message); } } });
  ok(!bad.length, 'every servant fights a whole battle cleanly' + (bad.length ? ': ' + bad.slice(0, 5).join(' · ') : ''));
  ok(turns / cnt >= 6 && turns / cnt <= 12, 'battles last 6–12 turns on average (' + (turns / cnt).toFixed(1) + ')');
  // full damage (the half-damage trial made battles too long): most battles are decided before the turn limit
  ok(to / cnt <= 0.2, 'most battles are decided: ' + Math.round(to / cnt * 100) + '% reach the 12-turn limit');
}

// 3) Rock-paper-scissors: Quick > Arts > Buster > Quick — the winner strikes first (whatever the speed) and harder; a draw goes by speed
{
  let first = 0, fastFirst = 0, cycle = 0, harder = 0;
  for (let s = 1; s <= 20; s++) {
    // a slow Rider (Medb, Agility E) against a fast one (Georgios, Agility A+), face to face (no clash ability of their own)
    for (const [ca, cb] of [['quick', 'arts'], ['arts', 'buster'], ['buster', 'quick']]) {
      const st = duel(s + 40, 'medb', 'georgios', { setup: { startDist: 'close' } });
      turn(st, { cmd: ca, tgt: 'b' }, { cmd: cb, tgt: 'a' });
      const r = evs(st, 'rps').find(e => e.unit === 'a:0'), h = evs(st, 'hit');
      if (r && r.res === 'win') cycle++;
      if (h[0] && h[0].unit === 'a:0') first++;
      if (h.find(e => e.unit === 'a:0' && e.rps === 'win') && h.find(e => e.unit === 'b:0' && e.rps === 'lose')) harder++;
    }
    const st2 = duel(s, 'nero', 'sigurd', { setup: { startDist: 'close' } });
    turn(st2, { cmd: 'arts', tgt: 'b' }, { cmd: 'arts', tgt: 'a' });
    const h2 = evs(st2, 'hit'); if (h2[0] && h2[0].unit === 'b:0') fastFirst++;
  }
  ok(cycle === 60, 'Quick beats Arts, Arts beats Buster, Buster beats Quick (' + cycle + '/60)');
  ok(first >= 58, 'the winner of the clash strikes first, even when slower (' + first + '/60)');
  ok(harder >= 30, 'the winner is marked as winning, the loser as losing, in the hits (' + harder + '/60)');
  ok(fastFirst >= 16, 'with the same card on both sides the faster servant strikes first (' + fastFirst + '/20)');
}

// 4) Cards: Arts fills the NP gauge; Buster hits hardest and sometimes leaks; Guard softens
{
  const st = duel(3, 'artoria', 'mordred', { setup: { startDist: 'close' } });
  turn(st, { cmd: 'arts', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(U(st, 'a:0').gauge >= 15, 'a card that lands fills the NP gauge (+15)');
  const dmg = card => { let v = 0; for (let s = 1; s <= 30; s++) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: card, tgt: 'b' }, { cmd: 'advance', tgt: 'a' }); v += evs(x, 'hit').filter(e => e.unit === 'a:0').reduce((a, e) => a + e.v, 0); } return v / 30; };
  const q = dmg('quick'), a = dmg('arts'), b = dmg('buster'), hi = Math.max(q, a, b), lo = Math.min(q, a, b);
  ok(hi / lo < 1.15, `the three cards are equally strong without a clash (${q.toFixed(0)} · ${a.toFixed(0)} · ${b.toFixed(0)})`);
  ok(a >= 35 && a <= 90, `a card hit does full damage (${a.toFixed(0)})`);
  let leaks = 0;
  for (let s = 1; s <= 40; s++) for (const c of ['quick', 'arts', 'buster']) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: c, tgt: 'b' }, { cmd: 'advance', tgt: 'a' }); if (evs(x, 'leak').some(e => e.unit === 'a:0')) leaks++; }
  ok(leaks >= 2 && leaks <= 30, `any card now and then shows the enemy who your servant is (${leaks}/120)`);
  const lk = duel(9, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); let g = 0;
  while (!evs(lk, 'leak').length && g++ < 10 && !lk.over) turn(lk, { cmd: 'buster', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(evs(lk, 'leak').length && lk.sides[1].know.a >= 15, 'a leak raises what the other side knows');
  const guard = card => { let v = 0; for (let s = 1; s <= 30; s++) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: card, tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); v += evs(x, 'hit').filter(e => e.unit === 'a:0').reduce((a2, e) => a2 + e.v, 0); } return v / 30; };
  ok(guard('buster') < b * 0.56, 'Guard holds a Buster (' + guard('buster').toFixed(0) + ' vs ' + b.toFixed(0) + ')');
  ok(guard('arts') > guard('buster') * 0.8 || guard('arts') / a > guard('buster') / b, 'Arts partly pierces Guard');
}

// 5) Distance: a melee servant cannot reach from mid; Advance closes in; Archers shoot from afar
{
  const st = duel(2, 'artoria', 'emiya');
  turn(st, { cmd: 'arts', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(evs(st, 'miss').some(e => e.unit === 'a:0' && e.why === 'reach'), 'a melee servant at mid range cannot reach');
  turn(st, { cmd: 'advance', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(st.dist['a|b'] === 'close', 'Advance closes the distance');
  const s2 = duel(2, 'emiya', 'artoria', { setup: { startDist: 'far' } });
  turn(s2, { cmd: 'arts', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(evs(s2, 'hit').some(e => e.unit === 'a:0'), 'an Archer hits from far away');
  const s3 = duel(2, 'artoria', 'emiya');
  ok(!T.options(s3, 'a').cmds.find(c => c.k === 'escape').ok, 'Escape only from far away');
}

// 6) Noble Phantasm: needs a full gauge, reveals the servant; the reaction window depends on intel
{
  const st = duel(4, 'artoria', 'medusa');
  ok(!T.options(st, 'a').cmds.find(c => c.k === 'np').ok, 'no Noble Phantasm with an empty gauge');
  U(st, 'a:0').gauge = 100;
  turn(st, { cmd: 'np', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(evs(st, 'np').some(e => e.unit === 'a:0') && st.sides[1].know.a === 100, 'a released Noble Phantasm reveals the servant to the other side');
  ok(!evs(st, 'window').length, 'nothing known about the attacker: no reaction window');
  // class known (45): Block / Dodge (+ Command Seal)
  const w1 = duel(4, 'artoria', 'medusa', { b: { human: 1, know: { a: 50 } } }); U(w1, 'a:0').gauge = 100;
  T.choose(w1, 'a', { cmd: 'np', tgt: 'b' }); T.choose(w1, 'b', { cmd: 'arts', tgt: 'a' });
  ok(T.resolve(w1) === 'window' && w1.win.opts.b.join() === 'block,dodge,seal', 'class known: a window with Block · Dodge · Command Seal');
  ok(!T.react(w1, 'b', 'np'), 'class known: no Noble Phantasm answer');
  T.react(w1, 'b', 'block'); T.resolve(w1);
  ok(evs(w1, 'np_hit').some(e => e.re === 'block'), 'the chosen Block is used');
  // identity known (80) and a full gauge: the Noble Phantasm answer → a clash
  const w2 = duel(4, 'artoria', 'gilgamesh', { b: { human: 1, know: { a: 90 } } }); U(w2, 'a:0').gauge = 100; U(w2, 'b:0').gauge = 100;
  T.choose(w2, 'a', { cmd: 'np', tgt: 'b' }); T.choose(w2, 'b', { cmd: 'guard', tgt: 'a' });
  ok(T.resolve(w2) === 'window' && w2.win.opts.b.includes('np'), 'identity known: the window offers a Noble Phantasm answer');
  T.react(w2, 'b', 'np'); T.resolve(w2);
  const c = evs(w2, 'clash')[0];
  ok(c && c.lore === 1 && c.unit === 'b:0', 'the answer collides with the Noble Phantasm (Excalibur against Enuma Elish: lore)');
  // a window nobody answers: the side's AI decides
  const w3 = duel(4, 'artoria', 'medusa', { b: { human: 1, know: { a: 50 } } }); U(w3, 'a:0').gauge = 100;
  T.choose(w3, 'a', { cmd: 'np', tgt: 'b' }); T.choose(w3, 'b', { cmd: 'arts', tgt: 'a' }); T.resolve(w3); T.resolve(w3);
  ok(evs(w3, 'react_res').some(e => e.auto === 1), 'an unanswered window: the servant reacts on its own');
  // scale: Anti-World answering Anti-Unit wins most clashes
  let big = 0; for (let s = 1; s <= 20; s++) { const x = duel(s, 'siegfried', 'sigurd', { b: { human: 1, know: { a: 100 } } }); const A = U(x, 'a:0'), B = U(x, 'b:0'); A.gauge = 100; B.gauge = 100; A.np = { ...A.np, k: 'unit' }; B.np = { ...B.np, k: 'world' };
    T.choose(x, 'a', { cmd: 'np', tgt: 'b' }); T.choose(x, 'b', { cmd: 'guard', tgt: 'a' }); T.resolve(x); T.react(x, 'b', 'np'); T.resolve(x); const cc = evs(x, 'clash')[0]; if (cc && cc.res === 'answer') big++; }
  ok(big >= 15, 'the larger scale wins the clash (' + big + '/20)');
}

// 7) A turn: one command, one skill, one master action; cooldowns and mana
{
  const st = duel(6, 'artoria', 'medusa', { a: { human: 1 } });
  const sk = U(st, 'a:0').sk[0];
  turn(st, { cmd: 'guard', tgt: 'b', skill: sk, master: { k: 'spell', spell: 'reinforce' } }, { cmd: 'guard', tgt: 'a' });
  ok(evs(st, 'skill').some(e => e.unit === 'a:0' && e.skill === sk) && evs(st, 'spell').some(e => e.unit === 'a:m'), 'a skill and a master action in the same turn as the command');
  ok(!T.options(st, 'a').skills.find(s => s.k === sk).ok && !T.options(st, 'a').magic.find(s => s.k === 'reinforce').ok, 'a used skill and spell wait for their cooldown');
  U(st, 'a:0').sm = 0; ok(!T.options(st, 'a').skills.some(s => s.ok), 'no skill without servant mana');
  const s2 = duel(6, 'artoria', 'medusa'); const before = U(s2, 'a:m').seals;
  turn(s2, { cmd: 'np', tgt: 'b', master: { k: 'seal', seal: 'np' } }, { cmd: 'guard', tgt: 'a' });
  ok(U(s2, 'a:m').seals === before - 1 && evs(s2, 'np').some(e => e.unit === 'a:0'), 'a Command Seal lets the Noble Phantasm out this turn');
}

// 8) The 12-turn limit and the summary
{
  const st = duel(1, 'leonidas', 'leonidas', { a: { human: 1 }, b: { human: 1 } });
  for (let i = 0; i < 20 && !st.over; i++) turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(st.over && st.over.timeout && st.t === 12, 'after 12 turns both sides withdraw');
  const rd = duel(1, 'leonidas', 'leonidas', { a: { human: 1 }, b: { human: 1 }, setup: { maxTurns: T.RAID_TURNS } });
  for (let i = 0; i < 25 && !rd.over; i++) turn(rd, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(T.RAID_TURNS === 15 && rd.over && rd.over.timeout && rd.t === 15, 'a raid lasts 15 turns');
  const sm = T.summary(st);
  ok(['hp', 'sm', 'alive', 'malive', 'mhp', 'seals', 'gone', 'trust', 'breach', 'know'].every(k => k in sm.sides.a), 'the summary carries what the engines read');
}

// 9) Events keep their names (the screen shows them) and a hit is told before the fall it causes
{
  let named = 0, all = 0, order = true;
  for (let seed = 1; seed <= 30; seed++) {
    const st = T.create({ seed, sides: [{ id: 'a', master: { magic: ['reinforce', 'heal', 'gandr'] }, servants: [{ hero: 'artoria' }] }, { id: 'b', master: { magic: ['gandr'] }, servants: [{ hero: 'gilgamesh' }] }] });
    T.auto(st);
    for (const e of st.log) if (['np', 'np_start', 'skill', 'spell'].includes(e.e)) { all++; if (typeof e.n === 'string' && e.n.length > 1) named++; }
    st.log.forEach((e, i) => { if (e.e === 'down' && e.by) { const prev = st.log.slice(Math.max(0, i - 3), i); if (!prev.some(x => (x.e === 'hit' || x.e === 'np_hit') && x.tgt === e.unit)) order = false; } });
  }
  ok(all > 0 && named === all, 'Noble Phantasm, skill and spell events carry their names (' + named + '/' + all + ')');
  ok(order, 'a fall comes after the hit that caused it');
}

// 10) news(): what an onlooker learns from the room's record (setup + inputs, as the server logs them) matches the battle itself
{
  let same = true, mid = true, nps = 0, falls = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const setup = { seed, sides: [side('a', IDS[seed % IDS.length], { human: 1 }), side('b', IDS[(seed * 7 + 3) % IDS.length], { human: 1 })] };
    const st = T.create(setup), ins = [];
    for (let g = 0; g < 200 && !st.over; g++) {
      const t = st.t;
      // the players' choices come from the AI on a copy (the AI draws from the battle's dice; a real player does not)
      if (st.phase === 'choose') { for (const s of ['a', 'b']) { const c = T.ai(T.replay(setup, ins), s); ins.push([t, 'c', s, c]); T.choose(st, s, c); } ins.push([t, 'done', 0]); }
      else if (st.phase === 'window' && st.win) { const id = st.win.id; for (const s of st.win.sides) { const c = T.aiReact(T.replay(setup, ins), s); ins.push([t, 'r', s, c, id]); T.react(st, s, c); } ins.push([t, 'done', id]); }
      T.resolve(st);
      // halfway: the turns told so far are finished turns only
      if (g === 3 && !st.over) { const h = T.news(setup, ins, 0); if (h.t !== st.t - 1 || h.over) mid = false; }
    }
    const nw = T.news(setup, ins, 0), sum = T.summary(st), side0 = {}; for (const u of st.units) side0[u.uid] = u.side;
    const np = [...new Set(st.log.filter(e => e.e === 'np').map(e => side0[e.unit]))].sort();
    nps += np.length; falls += nw.down.length;
    if (nw.over !== !!st.over || nw.winner !== sum.winner || nw.hp.a !== sum.sides.a.hp || nw.hp.b !== sum.sides.b.hp || nw.np.slice().sort().join() !== np.join()
      || nw.down.slice().sort().join() !== ['a', 'b'].filter(s => !sum.sides[s].alive).join()) same = false;
    if (T.news(setup, ins, nw.t).np.length) same = false;   // nothing after the last turn
  }
  ok(same, 'news() from the room record matches the battle (turn · winner · health · Noble Phantasms · falls)');
  ok(mid, 'news() mid-battle tells only finished turns');
  ok(nps > 0 && falls > 0, 'news() saw Noble Phantasms (' + nps + ') and falls (' + falls + ')');
}

// 11) Class abilities · attacks on a master (the co-op combat redesign)
{
  const Ch = (st, id) => T.options(st, id);
  const one = (seed, a, b, ca, cb, o = {}) => { const st = duel(seed, a, b, o); turn(st, ca, cb); return st; };
  // the chance to reach a master: equal agility and luck → 50 %; a servant that senses danger notices more; always 20–80 %
  const ch = (a, b) => Ch(duel(1, a, b, { setup: { startDist: 'close' } }), 'a').ab.chance.b;
  ok(ch('jack', 'cuchulainn') === 0.5, 'Strike the master: equal agility and luck → 50% (' + ch('jack', 'cuchulainn') + ')');
  ok(ch('jack', 'diarmuid') === 0.4, 'a servant with Mind\'s Eye notices more → 40% (' + ch('jack', 'diarmuid') + ')');
  { const sh = IDS.filter(id => T.HER.HEROES[id].cls === 'shadow'), all = []; for (const a of sh) for (const b of IDS.filter((x, i) => i % 5 === 0)) if (a !== b) all.push(ch(a, b));
    ok(Math.min(...all) === 0.2 && Math.max(...all) === 0.8, 'the chance stays within 20–80% (' + Math.min(...all) + ' – ' + Math.max(...all) + ')'); }
  // only an Assassin's ability or a master art reaches a master; one blow takes at most 10
  { const st = duel(2, 'artoria', 'medb', { setup: { startDist: 'close' } }); T.choose(st, 'a', { cmd: 'arts', tgt: 'b', at: 'm' }); ok(!st.pick.a.at, 'a Saber cannot aim at the master'); }
  let through = 0, covered = 0, cap = true; const pKH = ch('kinghassan', 'medb');
  for (let s = 1; s <= 40; s++) { const st = one(s, 'kinghassan', 'medb', { cmd: 'arts', tgt: 'b', ab: 1 }, { cmd: 'guard', tgt: 'a' }, { setup: { startDist: 'close' } });
    const m = evs(st, 'hit').find(e => e.tgt === 'b:m'); if (m) { through++; if (m.v > 10) cap = false; } if (evs(st, 'cover').length) covered++; }
  ok(Math.abs(through - pKH * 40) <= 8 && through + covered === 40, `King Hassan reaches Medb's master about as often as its chance says (${through}/40 through at ${pKH} · ${covered} covered)`);
  ok(cap, 'a blow at a master takes at most 10');
  { const st = duel(3, 'cuchulainn', 'medb', { a: { m: { kill: { k: 'gun', lv: 2 } } }, setup: { startDist: 'close' } }), o = Ch(st, 'a');
    ok(o.kill && o.kill.ok && o.kill.chance.b >= 0.2 && o.kill.chance.b <= 0.8, 'a master with a gun can fire at the enemy master (' + (o.kill && o.kill.chance.b) + ')');
    let shots = 0, big = false; for (let i = 0; i < 6 && !st.over; i++) { const k = Ch(st, 'a').kill; turn(st, { cmd: 'guard', tgt: 'b', ...(k.ok ? { master: { k: 'kill' } } : {}) }, { cmd: 'guard', tgt: 'a' }); }
    for (const e of evs(st, 'kill')) { shots++; if (e.ok && e.v > 10) big = true; }
    ok(shots === 2 && !big, `the gun fires twice a battle at most, 10 a shot at most (${shots})`);
    ok(!Ch(duel(3, 'cuchulainn', 'medb'), 'a').kill, 'a master without such an art has no way at the enemy master'); }
  // Rider · Charge: advance and strike in one turn, then two turns to recharge
  { const st = one(4, 'medb', 'cuchulainn', { cmd: 'arts', tgt: 'b', ab: 1 }, { cmd: 'guard', tgt: 'a' }, { setup: { startDist: 'far' } });
    ok(evs(st, 'move').some(e => e.unit === 'a:0') && evs(st, 'hit').some(e => e.unit === 'a:0'), 'Charge: a Rider advances and strikes in the same turn');
    ok(!Ch(st, 'a').ab.ok && /Ready in/.test(Ch(st, 'a').ab.why), 'Charge recharges (' + Ch(st, 'a').ab.why + ')'); }
  // Archer · Parting shot: strike, then step back
  { const st = one(5, 'arjuna', 'cuchulainn', { cmd: 'arts', tgt: 'b', ab: 1 }, { cmd: 'guard', tgt: 'a' }, { setup: { startDist: 'close' } });
    const h = st.log.findIndex(e => e.e === 'hit' && e.unit === 'a:0'), m = st.log.findIndex(e => e.e === 'move' && e.unit === 'a:0' && e.how === 'retreat');
    ok(h >= 0 && m > h, 'Parting shot: an Archer strikes, then steps back in the same turn'); }
  // Caster · Barrier: guards while it strikes
  { const st = one(6, 'medea', 'cuchulainn', { cmd: 'arts', tgt: 'b', ab: 1 }, { cmd: 'buster', tgt: 'a' }, { setup: { startDist: 'close' } });
    ok(evs(st, 'hit').some(e => e.unit === 'a:0') && evs(st, 'hit').filter(e => e.tgt === 'a:0').every(e => e.guard), 'Barrier: a Caster strikes and its hits taken are guarded'); }
  // Lancer · Hold the line: strikes before an enemy's step
  { const st = one(7, 'cuchulainn', 'medb', { cmd: 'arts', tgt: 'b' }, { cmd: 'advance', tgt: 'a' }, { setup: { startDist: 'mid' } });
    const h = st.log.findIndex(e => (e.e === 'hit' && e.unit === 'a:0') || (e.e === 'dodge' && e.by === 'a:0')), m = st.log.findIndex(e => e.e === 'move' && e.unit === 'b:0');
    ok(h >= 0 && h < m && evs(st, 'ability').some(e => e.n === 'Hold the line'), 'Hold the line: a Lancer strikes from mid range before the enemy steps in'); }
  // Saber · Riposte · Alter Ego · Split self · Berserker · Frenzy · Ruler · True Name Discernment
  { const st = one(8, 'artoria', 'cuchulainn', { cmd: 'quick', tgt: 'b' }, { cmd: 'buster', tgt: 'a' }, { setup: { startDist: 'close' } });
    ok(evs(st, 'rps').find(e => e.unit === 'a:0').res === 'even' && evs(st, 'ability').some(e => e.n === 'Riposte'), 'Riposte: a Saber\'s lost clash becomes a draw'); }
  { const st = one(9, 'meltryllis', 'cuchulainn', { cmd: 'quick', tgt: 'b', ab: 1, alt: 'arts' }, { cmd: 'buster', tgt: 'a' }, { setup: { startDist: 'close' } });
    const r = evs(st, 'rps').find(e => e.unit === 'a:0'); ok(r && r.card === 'arts' && r.res === 'win', 'Split self: the second card is played when it fares better'); }
  { const o = Ch(duel(10, 'heracles', 'medb'), 'a'); ok(!o.cmds.find(c => c.k === 'guard').ok && !o.cmds.find(c => c.k === 'retreat').ok, 'a Berserker cannot guard or step back');
    const st = one(10, 'heracles', 'cuchulainn', { cmd: 'arts', tgt: 'b' }, { cmd: 'arts', tgt: 'a' }, { setup: { startDist: 'close' } });
    ok(evs(st, 'rps').find(e => e.unit === 'a:0').res === 'win', 'Frenzy: a Berserker wins a drawn clash'); }
  { const st = duel(11, 'cuchulainn', 'jeanne', { setup: { startDist: 'close' } }); U(st, 'a:0').gauge = 100; turn(st, { cmd: 'np', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
    ok(evs(st, 'ability').some(e => e.n === 'True Name Discernment'), 'a Ruler reads the first Noble Phantasm (half damage)'); }
  // every class has its ability; the active ones need a card
  ok(['sword', 'bow', 'lance', 'rider', 'caster', 'shadow', 'berserk', 'avenger', 'judge', 'moon', 'ego'].every(c => T.ABIL[c]), 'all eleven classes have a class ability');
  { const st = duel(12, 'medb', 'cuchulainn', { setup: { startDist: 'far' } }); T.choose(st, 'a', { cmd: 'guard', tgt: 'b', ab: 1 }); ok(!st.pick.a.ab, 'an ability that rides on a card needs Quick, Arts or Buster'); }
}

// 12) Magecraft: every art its own spell, up to five, cast at once (one a turn); the arts that work by themselves
{
  const mkS = (seed, magic, o = {}) => ({ seed, startDist: o.dist || 'mid', sides: [side('a', 'medb', { human: 1, m: { magic, magicLv: o.lv || {}, pas: o.pas, circuits: 90 } }), side('b', 'cuchulainn', { human: 1, m: o.bm || {} })] });
  const mk = (seed, magic, o = {}) => T.create(mkS(seed, magic, o));
  const hasB = (u, k) => u.buffs.some(b => b.k === k);
  ok(T.MAX_SPELLS === 5 && Object.keys(T.SPELLS).length >= 18, 'five spells a master, eighteen kinds');
  { const st = mk(1, ['gandr', 'jewel', 'rune', 'curse', 'heal', 'astro']); ok(U(st, 'a:m').magic.length === 5, 'a master carries at most five spells'); }
  // cast: at once, mana and one a turn
  { const st = mk(2, ['gandr', 'curse']), m = U(st, 'a:m'), b = U(st, 'b:0'), mp = m.mp, hp = b.hp;
    ok(T.cast(st, 'a', 'gandr', 'b') && b.hp < hp && m.mp < mp && st.phase === 'choose', 'Gandr is cast at once: the enemy is hurt before the turn resolves');
    ok(!T.cast(st, 'a', 'curse', 'b'), 'one spell a turn');
    ok(T.options(st, 'a').magic.every(x => !x.ok), 'the panel shows the spells as spent this turn');
    T.choose(st, 'a', { cmd: 'guard', tgt: 'b', master: { k: 'spell', spell: 'curse' } }); ok(!st.pick.a.master, 'no second spell through the master action either');
    turn(st, null, { cmd: 'guard', tgt: 'a' }); ok(T.cast(st, 'a', 'curse', 'b') && hasB(b, 'poison'), 'next turn another spell');
    ok(!T.cast(st, 'b', 'jewel', 'a'), 'a master without that spell cannot cast it'); }
  // replay: the casts are inputs in their order
  { const st = mk(3, ['necro', 'suggest']), inputs = [];
    for (let t = 1; t <= 4 && !st.over; t++) { const k = t % 2 ? 'necro' : 'suggest'; if (T.cast(st, 'a', k, 'b')) inputs.push([st.t, 's', 'a', { spell: k, tgt: 'b' }]);
      for (const [sd, c] of [['a', { cmd: 'quick', tgt: 'b' }], ['b', { cmd: 'arts', tgt: 'a' }]]) { T.choose(st, sd, c); inputs.push([st.t, 'c', sd, c]); }
      inputs.push([st.t, 'done', 0]); let r = T.resolve(st); for (let g = 0; r === 'window' && g < 4; g++) { inputs.push([st.t, 'done', st.win.id]); r = T.resolve(st); } }
    const re = T.replay(mkS(3, ['necro', 'suggest']), inputs);
    ok(JSON.stringify(T.summary(re)) === JSON.stringify(T.summary(st)) && re.seq === st.seq, 'a replay with the casts gives the same battle'); }
  // effects
  { const st = mk(4, ['jewel']); const b = U(st, 'b:0'), hp = b.hp; T.cast(st, 'a', 'jewel', 'b'); const v = hp - b.hp; turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
    ok(v >= 30 && v <= 54 && !T.cast(st, 'a', 'jewel', 'b'), `Jewel Barrage: 30–54 once a battle (${v})`); }
  // co-op magic research: the new spells and arts
  { const st = mk(21, ['snare', 'aegis', 'transfer', 'scry']), b = U(st, 'b:0'), a = U(st, 'a:0'), hp = b.hp, g = a.gauge, kn = st.sides[0].know.b || 0;
    T.cast(st, 'a', 'snare', 'b'); ok(b.hp < hp && b.buffs.some(x => x.k === 'pin') && b.buffs.some(x => x.k === 'agiDown'), 'Snare Circle hurts, pins and slows the enemy servant');
    turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); T.cast(st, 'a', 'aegis'); ok(a.buffs.some(x => x.k === 'shield' && x.v >= 25), 'Fortress Field shields your servant');
    turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); const g2 = a.gauge; T.cast(st, 'a', 'transfer'); ok(a.gauge > g2 && a.buffs.some(x => x.k === 'atk'), 'Mana Transfer Rite charges the gauge and lifts attack');
    turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); T.cast(st, 'a', 'scry', 'b'); ok((st.sides[0].know.b || 0) > kn && b.buffs.some(x => x.k === 'expose'), 'Scrying Circle raises intel and exposes the enemy servant'); }
  { const a = mk(22, ['gandr']), b = mk(22, ['gandr'], { pas: { thrift: 3 } }), ma = U(a, 'a:m'), mb = U(b, 'a:m'), pa = ma.mp, pb = mb.mp; T.cast(a, 'a', 'gandr', 'b'); T.cast(b, 'a', 'gandr', 'b');
    ok(pb - mb.mp < pa - ma.mp, `Circuit Discipline makes spells cheaper (${pb - mb.mp} vs ${pa - ma.mp})`); }
  { const st = mk(5, ['rune'], { dist: 'close' }); T.cast(st, 'a', 'rune'); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' });
    ok(evs(st, 'rune').length === 1 || evs(st, 'dodge').length, 'Rune Ward softens the next hit'); }
  { const st = mk(6, ['astro'], { dist: 'close' }); T.cast(st, 'a', 'astro'); turn(st, { cmd: 'arts', tgt: 'b' }, { cmd: 'quick', tgt: 'a' });
    ok(evs(st, 'rps').find(e => e.unit === 'a:0').res === 'even' && evs(st, 'foresee').length, 'Foresight: a lost clash is a draw'); }
  { const st = mk(7, ['pin'], { dist: 'far' }); T.cast(st, 'a', 'pin', 'b'); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'advance', tgt: 'a' });
    ok(evs(st, 'pinned').length && st.dist['a|b'] === 'far', 'Shadow Pin: the enemy cannot move'); }
  { let hit = 0; for (let s = 0; s < 40; s++) { const st = mk(100 + s, ['suggest'], { lv: { suggest: 4 }, dist: 'close' }); T.cast(st, 'a', 'suggest', 'b'); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' }); if (evs(st, 'confused').length) hit++; }
    ok(hit >= 6 && hit <= 30, `Suggestion: sometimes the enemy plays a random card (${hit}/40)`); }
  { const st = mk(8, ['familiar'], { lv: { familiar: 4 } }); st.sides[0].know.b = 40; T.cast(st, 'a', 'familiar', 'b'); ok(st.sides[0].know.b === 75, 'Familiar Scout: intel +35 at level 4'); }
  { const st = mk(9, ['bajiquan']); ok(!T.options(st, 'a').magic[0].ok, 'Bajiquan only face to face'); const s2 = mk(9, ['bajiquan'], { dist: 'close' }); ok(T.cast(s2, 'a', 'bajiquan', 'b') && evs(s2, 'spell')[0].v >= 13, 'Bajiquan: the master strikes the servant'); }
  { const st = mk(10, ['baptism'], { lv: { baptism: 3 } }); const b = U(st, 'b:0'); b.buffs.push({ k: 'atk', v: 0.2, turns: 3, src: 'x' }, { k: 'def', v: 0.2, turns: 3, src: 'y' }, { k: 'eva', v: 0.2, turns: 3, src: 'z' });
    T.cast(st, 'a', 'baptism', 'b'); ok(b.buffs.length === 1, 'Baptism Rite strips two boosts at level 3'); }
  { const st = mk(11, ['alchemy']); const a = U(st, 'a:0'); a.buffs.push({ k: 'poison', v: 10, turns: 3, src: 'x' }); a.sm = 20; T.cast(st, 'a', 'alchemy'); ok(!a.buffs.length && a.sm > 20, 'Transmutation clears ailments and gives mana'); }
  { const st = mk(12, ['eye']); T.cast(st, 'a', 'eye', 'b'); ok(T.eff(st, U(st, 'b:0')).spd < T.eff(mk(12, []), U(mk(12, []), 'b:0')).spd, 'Mystic Eyes slow the enemy'); }
  // the master's defences: Bounded Field, Puppet Decoy, Swordsmanship, Executor body arts
  { const gun = { kill: { k: 'gun', lv: 3 } };
    const a0 = T.options(duel(13, 'artoria', 'cursedarm', { a: { m: gun } }), 'a').kill.chance.b;
    const s1 = duel(13, 'artoria', 'cursedarm', { a: { m: gun }, b: { human: 1, m: { magic: ['ward'] } } }); T.cast(s1, 'b', 'ward'); ok(T.options(s1, 'a').kill.chance.b < a0 || a0 === 0.2, 'Bounded Field: attacks on the master get through less often');
    const s3 = duel(13, 'artoria', 'cursedarm', { a: { m: { ...gun, pas: { anshou: 4 } } } }); ok(T.options(s3, 'a').kill.chance.b > a0 || a0 === 0.8, 'Hidden weapons: the master art gets through more often');
    let dec = 0, par = 0, low = 0; for (let s = 0; s < 30; s++) {
      const x = duel(200 + s, 'artoria', 'cursedarm', { a: { human: 1, m: gun }, b: { human: 1, m: { magic: ['puppet'] } } }); T.cast(x, 'b', 'puppet'); turn(x, { cmd: 'guard', tgt: 'b', master: { k: 'kill' } }, { cmd: 'guard', tgt: 'a' });
      if (evs(x, 'decoy').length) dec++; if (evs(x, 'kill').some(e => e.ok && e.v)) dec = -99;
      const y = duel(300 + s, 'artoria', 'cursedarm', { a: { human: 1, m: gun }, b: { human: 1, m: { pas: { sword: 1 } } } }); turn(y, { cmd: 'guard', tgt: 'b', master: { k: 'kill' } }, { cmd: 'guard', tgt: 'a' });
      if (evs(y, 'parry').length) par++; if (evs(y, 'kill').some(e => e.ok && e.v)) par = -99;
      const z = duel(400 + s, 'artoria', 'cursedarm', { a: { human: 1, m: gun }, b: { human: 1, m: { pas: { agent: 4 } } } }); turn(z, { cmd: 'guard', tgt: 'b', master: { k: 'kill' } }, { cmd: 'guard', tgt: 'a' });
      const k = evs(z, 'kill').find(e => e.ok); if (k && k.v > 7) low = -99; else if (k) low++; }
    ok(dec > 0, 'Puppet Decoy: a blow that gets through hits a doll'); ok(par > 0, 'Swordsmanship parries the first blow'); ok(low > 0, 'Executor body arts: a gun blow (14) lands at half'); }
  { const st = mk(14, [], { pas: { regen: 4 } }); const m = U(st, 'a:m'); m.hp = 10; turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); ok(m.hp === 17, 'Regeneration: the master heals 7 a turn at level 4'); }
  // the AI uses its spells
  { let used = new Set(); for (let s = 0; s < 30; s++) { const st = duel(500 + s, 'medea', 'cuchulainn', { a: { m: { magic: ['curse', 'necro', 'rune', 'astro', 'jewel'], circuits: 90 } } }); T.auto(st); for (const e of evs(st, 'spell')) if (e.unit === 'a:m') used.add(e.spell); }
    ok(used.size >= 4, 'the AI casts its different spells: ' + [...used].join(', ')); }
}

// 13) The bond of the life: affection protects the master, friendship fights in step
{
  const bd = (seed, bond, o = {}) => duel(seed, o.a || 'artoria', o.b || 'cursedarm', { a: { human: 1, sv: { bond }, m: o.am || {} }, b: { human: 1, m: o.bm || {} }, setup: { startDist: 'close' } });
  ok(T.BOND.love[3] === 'Lovers' && T.BOND.friend[3] === 'Soulmates', 'the stage names');
  ok(U(bd(1, { t: 'love', s: 9 }), 'a:0').bond.s === 3 && !U(bd(1, { t: 'x', s: 2 }), 'a:0').bond && !U(bd(1, { t: 'love', s: 0 }), 'a:0').bond, 'a bond is checked (stage 1–3, affection or friendship)');
  // Longing · Lovers: attacks on the master get through less often
  { const gun = { kill: { k: 'gun', lv: 1 } }, ch = bond => T.options(duel(2, 'cursedarm', 'artoria', { a: { m: gun }, b: { sv: { bond } } }), 'a').kill.chance.b;
    const c0 = ch(null), c2 = ch({ t: 'love', s: 2 }), c3 = ch({ t: 'love', s: 3 }), f3 = ch({ t: 'friend', s: 3 });
    ok((c2 < c0 || c2 === 0.2) && (c3 <= c2) && f3 === c0, `Longing and Lovers watch over the master (${c0} → ${c2} → ${c3}; friendship ${f3})`); }
  // Lovers: survives one fatal blow while its master stands
  const huge = (st, k) => U(st, 'b:0').buffs.push({ k: 'atk', v: 60, turns: 9, src: 'test' });
  { const st = bd(3, { t: 'love', s: 3 }); const a = U(st, 'a:0'); huge(st); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' });
    const ev = evs(st, 'bond'); ok(ev.length === 1 && ev[0].k === 'forYou' && a.alive && a.hp === 1 || evs(st, 'dodge').length || !evs(st, 'hit').some(e => e.tgt === 'a:0'), 'Lovers: "For you" — a healthy servant does not fall to one blow');
    if (ev.length) { a.hp = Math.round(a.hpMax * 0.5); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' }); ok(evs(st, 'bond').length === 1, 'only once a battle'); } }
  { const st = bd(6, { t: 'love', s: 3 }); const a = U(st, 'a:0'); a.hp = Math.round(a.hpMax * 0.2); huge(st); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' });
    ok(!evs(st, 'bond').length && (!a.alive || evs(st, 'dodge').length || !evs(st, 'hit').some(e => e.tgt === 'a:0')), 'not on a servant already worn down (below 30%)'); }
  { const st = bd(4, { t: 'love', s: 3 }); U(st, 'a:m').alive = false; huge(st); turn(st, null, { cmd: 'buster', tgt: 'a' }); ok(!evs(st, 'bond').length, 'not when its master is down'); }
  // Soulmates: back to back when badly hurt
  { const st = bd(5, { t: 'friend', s: 3 }); const a = U(st, 'a:0'); a.hp = Math.round(a.hpMax * 0.4); let g = 0;
    while (!evs(st, 'bond').length && a.alive && g++ < 6) turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'buster', tgt: 'a' });
    ok(evs(st, 'bond').some(e => e.k === 'backToBack'), 'Soulmates: "Back to back" when badly hurt'); }
  // friendship charges the Noble Phantasm faster
  { const g = bond => { const st = bd(6, bond, { b: 'cuchulainn' }); turn(st, { cmd: 'arts', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); return U(st, 'a:0').gauge; };
    ok(g({ t: 'friend', s: 2 }) > g(null), 'Best friends: the gauge fills faster'); }
}

// Reality Marbles: 3 turns of new rules; a foe's Anti-World NP breaks one at once, any other foe NP shortens it by a turn; no escape inside
{
  const open = (hero, foe, seed = 3) => { const st = duel(seed, hero, foe, { a: { human: 1 }, b: { human: 1 } }); U(st, 'a:0').gauge = 100; turn(st, { cmd: 'np', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); return st; };
  { const st = open('emiya', 'cuchulainn'); ok(st.marble && st.marble.n === 'Unlimited Blade Works', 'UBW: releasing it opens the Reality Marble');
    ok(evs(st, 'marble_hit').length >= 1, 'UBW: swords fall on the enemy at the end of the turn');
    const o = T.options(st, 'b'); ok(!o.cmds.find(c => c.k === 'escape').ok, 'nobody escapes a Reality Marble');
    let g = 0; while (st.marble && g++ < 5 && !st.over) turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
    ok(!st.marble && evs(st, 'marble_end').some(e => e.how === 'fades') && g === 2, 'the Marble lasts 3 turns counting the one it opened (' + (g + 1) + ')'); }
  { const st = open('emiya', 'gilgamesh'); U(st, 'b:0').gauge = 100; U(st, 'a:0').hp = U(st, 'a:0').hpMax; turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'np', tgt: 'a' });
    ok(evs(st, 'marble_end').some(e => e.how === 'broken'), 'an Anti-World Noble Phantasm (Enuma Elish) breaks the Marble at once'); }
  { const st = open('emiya', 'artoria'); const left = st.marble.left; U(st, 'b:0').gauge = 100; turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'np', tgt: 'a' });
    ok(evs(st, 'marble_short').length === 1 || evs(st, 'marble_end').some(e => e.how === 'broken'), 'any other enemy Noble Phantasm shortens it by a turn (from ' + left + ')'); }
  { const st = open('asterios', 'cuchulainn'); const o = T.options(st, 'b'); ok(st.marble && !o.cmds.find(c => c.k === 'advance').ok && !o.cmds.find(c => c.k === 'retreat').ok, 'Chaos Labyrinthos: the enemy can neither advance nor retreat'); }
  { const st = open('nero', 'cuchulainn'); const g0 = U(st, 'a:0').gauge; ok(st.marble && T.eff(st, U(st, 'b:0')).atk < T.eff(T.create({ seed: 1, sides: [side('a', 'nero'), side('b', 'cuchulainn')] }), T.create({ seed: 1, sides: [side('a', 'nero'), side('b', 'cuchulainn')] }).units.find(u => u.uid === 'b:0')).atk, 'Aestus Domus Aurea weakens the enemy (gauge ' + g0 + ')'); }
  for (const h of Object.keys(T.MARBLE)) { const st = open(h, 'cuchulainn', 9); ok(!!st.marble || evs(st, 'marble').length > 0, h + ': its Noble Phantasm opens ' + T.MARBLE[h].n); }
  ok(/Reality Marble/.test(T.npInfo({ t: 'field', k: 'army', f: [] }, 'emiya')) && /Gae Bolg/.test(T.npInfo({ t: 'pierce', k: 'unit', f: [] }, 'cuchulainn')), 'the battle screen can describe what a Noble Phantasm does (Marbles and legends included)');
  // a Guard Noble Phantasm wards against one bind
  { const st = duel(4, 'leonidas', 'enkidu', { a: { human: 1 }, b: { human: 1 } }); U(st, 'a:0').gauge = 100; turn(st, { cmd: 'np', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); ok(U(st, 'a:0').buffs.some(b => b.k === 'ward'), 'a Guard Noble Phantasm leaves a ward'); }
}

// Talk · truce · an NPC pair that runs when it is losing
{
  // against an NPC pair: a Talk lands by chance; once it does, the battle ends in a truce with no winner
  let truce = 0, refused = 0;
  for (let seed = 1; seed <= 60; seed++) { const st = duel(seed, 'siegfried', 'medusa', { a: { human: 1 } }); const o = T.options(st, 'a');
    if (seed === 1) ok(o.talk && o.talk.ok && o.talk.chance > 0 && !o.talk.human, 'talk: offered against an NPC pair, with its chance');
    turn(st, { cmd: 'guard', tgt: 'b', master: { k: 'talk' } });
    if (st.over && st.over.truce) { truce++; const sm = T.summary(st); if (truce === 1) ok(sm.truce && sm.winner == null, 'talk: a truce has no winner and says so in the summary'); }
    else if (evs(st, 'talk').some(e => e.how === 'refuse')) { refused++; if (refused === 1) { const o2 = T.options(st, 'a'); ok(o2.talk && !o2.talk.ok, 'talk: it waits a few turns after a refusal'); } } }
  ok(truce > 0 && refused > 0, 'talk: some NPC pairs listen, some do not (' + truce + '/' + (truce + refused) + ')');
  // more trust, more chance
  { const lo = duel(3, 'siegfried', 'medusa', { a: { human: 1 } }), hi = duel(3, 'siegfried', 'medusa', { a: { human: 1 } }); U(lo, 'a:0').trust = 10; U(hi, 'a:0').trust = 100; U(hi, 'a:0').bond = { t: 'friend', s: 3 };
    ok(T.options(hi, 'a').talk.chance > T.options(lo, 'a').talk.chance, 'talk: a servant that trusts its master (and a bond) makes the words carry further'); }
  // between two masters: an offer, then the other side may accept the truce next turn
  { const st = duel(5, 'artoria', 'medusa', { a: { human: 1 }, b: { human: 1 } });
    ok(T.options(st, 'a').talk.human, 'talk: against another master it is an offer');
    turn(st, { cmd: 'guard', tgt: 'b', master: { k: 'talk' } }, { cmd: 'guard', tgt: 'a' });
    ok(!st.over && evs(st, 'talk').some(e => e.how === 'offer'), 'talk: the offer goes out, the battle goes on');
    const ob = T.options(st, 'b'); ok(ob.truce && ob.truce.ok && !T.options(st, 'a').truce, 'truce: only the other side may accept it, the next turn');
    turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a', master: { k: 'truce' } });
    ok(st.over && st.over.truce, 'truce: accepted, the battle ends'); }
  { const st = duel(6, 'artoria', 'medusa', { a: { human: 1 }, b: { human: 1 } }); turn(st, { cmd: 'guard', tgt: 'b', master: { k: 'talk' } }, { cmd: 'guard', tgt: 'a' }); turn(st, { cmd: 'guard', tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); ok(!T.options(st, 'b').truce, 'truce: an offer not taken lapses'); }
  { const st = duel(7, 'artoria', 'medusa', { a: { human: 1 }, setup: { noEscape: 1 } }); ok(!T.options(st, 'a').talk, 'talk: not where there is no retreat (the final night)'); }
  // an NPC pair that is losing pulls back and runs
  let ran = 0; for (let seed = 1; seed <= 40; seed++) { const st = duel(seed, 'heracles', 'medusa', { a: { human: 1 } }); U(st, 'b:0').hp = Math.round(U(st, 'b:0').hpMax * 0.15);
    for (let i = 0; i < 6 && !st.over; i++) turn(st, { cmd: 'guard', tgt: 'b' }); if (evs(st, 'escape').some(e => e.unit === 'b:0')) ran++; }
  ok(ran >= 10, 'flee: a losing NPC servant tries to get away (' + ran + '/40)');
  { let pr = 0; for (let seed = 1; seed <= 20; seed++) { const st = duel(seed, 'heracles', 'medusa', { a: { human: 1 }, b: { human: 1 } }); U(st, 'b:0').hp = Math.round(U(st, 'b:0').hpMax * 0.15); turn(st, { cmd: 'guard', tgt: 'b' }); if (evs(st, 'escape').length) pr++; } ok(pr === 0, 'flee: a player’s servant never runs on its own'); }
}

console.log((fails ? 'FAIL' : 'PASS') + '  turn combat core: ' + (n - fails) + '/' + n + ' checks');
process.exit(fails ? 1 : 0);
