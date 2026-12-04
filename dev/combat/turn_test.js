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
  ok(turns / cnt >= 5 && turns / cnt <= 10, 'battles last 5–10 turns on average (' + (turns / cnt).toFixed(1) + ')');
  ok(to / cnt <= 0.15, 'few battles reach the 12-turn limit (' + Math.round(to / cnt * 100) + '%)');
}

// 3) Order: Quick strikes first whatever the speed; Arts/Buster by speed; both Quick → a clash
{
  let quickFirst = 0, fastFirst = 0, clash = 0;
  for (let s = 1; s <= 20; s++) {
    // a slow Saber (Nero, Agility D) Quick vs a fast one (Sigurd, Agility A+) Arts, face to face
    const st = duel(s, 'nero', 'sigurd', { setup: { startDist: 'close' } });
    turn(st, { cmd: 'quick', tgt: 'b' }, { cmd: 'arts', tgt: 'a' });
    const h = evs(st, 'hit'); if (h[0] && h[0].unit === 'a:0') quickFirst++;
    const st2 = duel(s, 'nero', 'sigurd', { setup: { startDist: 'close' } });
    turn(st2, { cmd: 'arts', tgt: 'b' }, { cmd: 'arts', tgt: 'a' });
    const h2 = evs(st2, 'hit'); if (h2[0] && h2[0].unit === 'b:0') fastFirst++;
    const st3 = duel(s, 'nero', 'sigurd', { setup: { startDist: 'close' } });
    turn(st3, { cmd: 'quick', tgt: 'b' }, { cmd: 'quick', tgt: 'a' });
    if (evs(st3, 'qclash').length) clash++;
  }
  ok(quickFirst === 20, 'Quick strikes before a faster servant\'s Arts (' + quickFirst + '/20)');
  ok(fastFirst >= 16, 'with Arts on both sides the faster servant strikes first (' + fastFirst + '/20)');
  ok(clash === 20, 'both Quick at each other: the blades clash (' + clash + '/20)');
}

// 4) Cards: Arts fills the NP gauge; Buster hits hardest and sometimes leaks; Guard softens
{
  const st = duel(3, 'artoria', 'mordred', { setup: { startDist: 'close' } });
  turn(st, { cmd: 'arts', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(U(st, 'a:0').gauge >= 25, 'Arts fills the NP gauge (+25)');
  const dmg = card => { let v = 0; for (let s = 1; s <= 30; s++) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: card, tgt: 'b' }, { cmd: 'advance', tgt: 'a' }); v += evs(x, 'hit').filter(e => e.unit === 'a:0').reduce((a, e) => a + e.v, 0); } return v / 30; };
  const q = dmg('quick'), a = dmg('arts'), b = dmg('buster');
  ok(b > a && a > q, `Buster > Arts > Quick in damage (${b.toFixed(0)} · ${a.toFixed(0)} · ${q.toFixed(0)})`);
  let leaks = 0, artsLeaks = 0;
  for (let s = 1; s <= 40; s++) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: 'buster', tgt: 'b' }, { cmd: 'advance', tgt: 'a' }); if (evs(x, 'leak').some(e => e.unit === 'a:0')) leaks++;
    const y = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(y, { cmd: 'arts', tgt: 'b' }, { cmd: 'advance', tgt: 'a' }); if (evs(y, 'leak').some(e => e.unit === 'a:0')) artsLeaks++; }
  ok(leaks >= 6 && leaks <= 24 && artsLeaks === 0, `Buster leaks information about the servant now and then (${leaks}/40), Arts never (${artsLeaks})`);
  const lk = duel(9, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); let g = 0;
  while (!evs(lk, 'leak').length && g++ < 10 && !lk.over) turn(lk, { cmd: 'buster', tgt: 'b' }, { cmd: 'guard', tgt: 'a' });
  ok(evs(lk, 'leak').length && lk.sides[1].know.a >= 15, 'a leak raises what the other side knows');
  const guard = card => { let v = 0; for (let s = 1; s <= 30; s++) { const x = duel(s, 'siegfried', 'gawain', { setup: { startDist: 'close' } }); turn(x, { cmd: card, tgt: 'b' }, { cmd: 'guard', tgt: 'a' }); v += evs(x, 'hit').filter(e => e.unit === 'a:0').reduce((a2, e) => a2 + e.v, 0); } return v / 30; };
  ok(guard('buster') < b * 0.5, 'Guard holds a Buster (' + guard('buster').toFixed(0) + ' vs ' + b.toFixed(0) + ')');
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

console.log((fails ? 'FAIL' : 'PASS') + '  turn combat core: ' + (n - fails) + '/' + n + ' checks');
process.exit(fails ? 1 : 0);
