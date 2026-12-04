// co-op C2 room server: real-time battles between players (bt_start · bt_cmd · bt_end · the result on the board), on the M2 fake runtime.
// The server runs the combat core (src/coop/combat.gen.js) in lockstep; a page that replays the same setup + stamped commands with
// public/combat/core.js must reach exactly the server's result.
//   node dev/coop/m4/battle.js            all tests
//   node dev/coop/m4/battle.js --selftest plants bugs in a copy of room.js; every one must be caught
'use strict';
process.env.COOP_BT_MODE = process.env.COOP_BT_MODE || 'rt';   // C12: this file tests the real-time battles (turn battles: m4/tbattle.js)
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const { boot, cleanup } = require('../m2/harness');
const Core = require('../../../public/combat/core.js');

const MUTANTS = [
  ['hero taken from the card', "servants: [{ hero: h.hero,", 'servants: [{ hero: (c.hero || h.hero),'],
  ['commands act at once (no lead)', 'BT_LEAD = 2,', 'BT_LEAD = 0,'],
  ['anyone may command a battle', "if (!b || me < 0 || !b.setup.sides.some(s => s.id === BT_IDS[me]))", 'if (!b)'],
  ['clients may write results', " || m.slot.startsWith('r:')", ''],
  ['a down card still starts a battle', "(TYPE_OK.o(S[p]) && !S[p].down)", '(TYPE_OK.o(S[p]))'],
  ['magecraft levels dropped (C3)', 'magic, magicLv: ml } : {})', 'magic } : {})'],
  ['the battle starts before every card is in (C4)', "if (!pids || !pids.every(p => S[p] !== undefined)) return;", 'if (!pids) return;'],
  ['allies are enemies (C4)', '...(team(p) ? { team: team(p) } : {}), ', ''],
  ['final night allows escape', "noEscape: key.startsWith('F')", 'noEscape: false'],
  ['result never written', "B.s[slot] = { _: res };", ''],
];
if (process.argv.includes('--selftest')) {
  let missed = 0;
  for (const [name, from, to] of MUTANTS) {
    const r = spawnSync(process.execPath, [__filename], { encoding: 'utf8', env: { ...process.env, M2_MUTANT: JSON.stringify([from, to]) } });
    const out = (r.stdout || '') + (r.stderr || '');
    const fails = out.split('\n').filter(l => l.startsWith('FAIL')).map(l => l.slice(6).trim());
    const ok = r.status === 1 && fails.length > 0 && !/mutant target not found|RUNNER ERROR/.test(out);
    if (!ok) missed++;
    console.log(`${ok ? 'CAUGHT' : 'MISSED'}  ${name}${ok ? '  ← ' + fails.join(', ') : '\n' + out.split('\n').slice(-6).join('\n')}`);
  }
  console.log(`\nC2 battle selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
  process.exit(missed ? 1 : 0);
}

const T = [];
const test = (name, fn) => T.push({ name, fn });
const entry = (cls, hero, name) => ({ v: 1, cls, hero, name, sex: 'f', age: 20, year: 2020, birthYear: 2000, city: 'Seoul', origin: 'normal', circuit: 30, st: { mana: 10 }, wealth: 40, seal: 2, relic: null, trust: 50, fit: 60 });
const PICKS = [['rider', 'medusa'], ['sword', 'artoria'], ['caster', 'medea'], ['bow', 'emiya']];
const npcs = (skip = []) => [['lance', 'cu'], ['shadow', 'hassan'], ['berserk', 'heracles'], ['bow', 'emiya']].filter(x => !skip.includes(x[0])).map(([cls, hero], k) => ({ i: k + 1, cls, hero, alive: true, master: true, hp: 100 }));
async function warOn(n) {
  const w = await boot(); const R = await w.room(n);
  const all = [R.host, ...R.ps];
  await R.host.c.say({ v: 1, t: 'start_life', id: 's' });
  for (let i = 0; i < all.length; i++) {
    await all[i].c.say({ v: 1, t: 'class_claim', cls: PICKS[i][0], hero: PICKS[i][1], id: 'c' + i });
    await all[i].c.say({ v: 1, t: 'life_ready', entry: entry(PICKS[i][0], PICKS[i][1], 'M' + i), id: 'r' + i });
  }
  await R.host.c.say({ v: 1, t: 'war_start', npcs: npcs(PICKS.slice(0, n + 1).map(p => p[0])), id: 'ws' });
  return { w, ...R, all };
}
let rid = 0;
const put = (p, day, slot, val, as = '') => p.c.say({ v: 1, t: 'war_put', day, slot, val, as, id: 'pt' + ++rid });
const cmd = (p, key, c) => p.c.say({ v: 1, t: 'bt_cmd', key, cmd: c, id: 'bc' + ++rid });
const card = (o = {}) => ({ hero: 'heracles', hp: 90, sm: 70, seals: 3, trust: 60, ...o });
// Both players put their cards for duel `key` → the battle starts
async function duel(x, key = '1.1', ca = card(), cb = card()) {
  const w = [x.host.playerId, x.ps[0].playerId].sort(), W = c => (c && typeof c === 'object' && !c.with ? { ...c, with: w } : c);
  await put(x.host, 1, 'c:' + key, W(ca)); await put(x.ps[0], 1, 'c:' + key, W(cb));
  return x.host.c.of('bt_start').find(m => m.key === key);
}
// Run the room clock until the battle's result is on the board
async function finish(x, key, maxS = 600) {
  for (let s = 0; s < maxS; s++) { const e = x.host.c.of('bt_end').find(m => m.key === key); if (e) return e; await x.w.advance(1000); }
  throw new Error('battle never ended');
}
// What a page computes: the same setup, the commands as the server stamped them, run to the end
function replay(b, cmds) { const st = Core.create(b.setup); Core.advance(st, cmds, 1e6); return Core.summary(st); }

test('01 both cards in → bt_start to everyone: sides by player id, heroes from the roster, the cards\' state', async () => {
  const x = await warOn(2);
  const b = await duel(x, '1.1', card({ hp: 40, sm: 33, seals: 1 }), card());
  assert.ok(b, 'bt_start sent');
  assert.ok(x.ps[1].c.of('bt_start').length === 1, 'spectators get it too');
  const [pa, pb] = [x.host.playerId, x.ps[0].playerId].sort();
  assert.equal(b.a, pa); assert.equal(b.b, pb);
  const sideOf = pid => b.setup.sides[pid === b.a ? 0 : 1];
  assert.equal(sideOf(x.host.playerId).servants[0].hero, 'medusa', 'hero from the roster, not the card');
  assert.equal(sideOf(x.ps[0].playerId).servants[0].hero, 'artoria');
  assert.equal(sideOf(x.host.playerId).servants[0].hpPct, 40); assert.equal(sideOf(x.host.playerId).master.seals, 1);
  assert.equal(b.setup.noEscape, false);
  assert.ok(['street', 'park', 'forest', 'river'].includes(b.setup.env.terrain), 'C7: a chance meeting happens somewhere in the city');
  assert.ok(b.t0 > b.now && b.ms > 0, 'a short countdown before the fight');
});

test("02 no battle for a 'down' card; 'auto' = the servant fights alone; the final night has no escape", async () => {
  const x = await warOn(1);
  const w2 = [x.host.playerId, x.ps[0].playerId].sort();
  await put(x.host, 1, 'c:1.1', card({ with: w2 })); await put(x.ps[0], 1, 'c:1.1', { down: 1, with: w2 });
  assert.equal(x.host.c.of('bt_start').length, 0, 'no fight against a downed servant');
  assert.equal(x.host.c.of('war_put').find(m => m.slot === 'r:1.1').val.win, x.host.playerId, 'the one still standing wins');
  await put(x.host, 1, 'c:F1.1.0', card({ with: w2 }));
  x.w.rt.clock.t += 60e3; // the other player never answers: 'auto' after the time limit
  await put(x.host, 1, 'c:F1.1.0', 'auto', x.ps[0].playerId);
  const b = x.host.c.of('bt_start').find(m => m.key === 'F1.1.0');
  assert.ok(b, 'battle against the absent master');
  const auto = b.setup.sides[x.ps[0].playerId === b.a ? 0 : 1];
  assert.equal(auto.human, false, 'an absent master: the servant fights alone');
  assert.equal(b.setup.noEscape, true, 'final night: no retreat');
  assert.equal(b.setup.env.terrain, 'grail', 'C7: the final night on the ground of the Greater Grail');
});

test("02b C3: the master's life on the card → the battle (magecraft levels · martial arts · health · circuits); bad values clamped", async () => {
  const x = await warOn(1);
  const b = await duel(x, '1.1', card({ circ: 77, mhp: 40, body: 9, fit: 80, relic: 1, magic: { gandr: 3, ward: 1, bogus: 4, heal: 2, reinforce: 1, curse: 2, jewel: 1 }, pas: { agent: 3, bogus: 2, sword: 9 } }), card({ magic: 'x' }));
  const me = b.setup.sides[x.host.playerId === b.a ? 0 : 1], o = b.setup.sides[x.host.playerId === b.a ? 1 : 0];
  assert.deepEqual(me.master.magicLv, { gandr: 3, ward: 1, heal: 2, reinforce: 1 }, 'only known spells, at most 5 entries looked at');
  assert.deepEqual(me.master.magic, ['gandr', 'ward', 'heal', 'reinforce']);
  assert.deepEqual(me.master.pas, { agent: 3, sword: 4 }, 'the arts that work by themselves: known ones, levels clamped');
  const b2 = await duel(x, '1.2', card({ bond: { t: 'love', s: 7 } }), card({ bond: { t: 'evil', s: 2 } }));
  const m2 = b2.setup.sides[x.host.playerId === b2.a ? 0 : 1], o2 = b2.setup.sides[x.host.playerId === b2.a ? 1 : 0];
  assert.deepEqual(m2.servants[0].bond, { t: 'love', s: 3 }, 'the bond of the life goes in (stage clamped)');
  assert.ok(!o2.servants[0].bond, 'an unknown kind of bond is dropped');
  assert.equal(me.master.body, 4); assert.equal(me.master.hpPct, 40); assert.equal(me.master.circuits, 77); assert.equal(me.servants[0].compat, 80);
  assert.deepEqual(o.master.magic, [], 'no magecraft on the card: none in battle');
  assert.ok(me.master.relic === 1 && !o.master.relic, 'C6: the relic flag (Avalon) passes through only when set');
  const st = Core.create(b.setup), mu = st.units.find(u => u.uid === (me.id + ':m'));
  assert.ok(mu.body === 4 && mu.mlv.gandr === 3 && mu.hp < mu.hpMax * 0.45, 'the core takes them');
});

test('02c C4: a raid with an ally — three masters, two teams; the battle waits for every card on the "with" list', async () => {
  const x = await warOn(2), [h, p1, p2] = [x.host, x.ps[0], x.ps[1]];
  const ps = [h.playerId, p1.playerId, p2.playerId].sort(), team = { [h.playerId]: '1', [p2.playerId]: '1', [p1.playerId]: '2' };
  await put(h, 1, 'c:1.1', card({ with: ps, team })); await put(p1, 1, 'c:1.1', card({ with: ps, team }));
  assert.equal(h.c.of('bt_start').length, 0, 'not before the third card');
  await put(p2, 1, 'c:1.1', card({ with: ps, team }));
  const b = h.c.of('bt_start').pop();
  assert.ok(b && b.ps.join() === ps.join() && b.setup.sides.length === 3);
  const sideOf = pid => b.setup.sides.find(sd => sd.id === 'abc'[ps.indexOf(pid)]);
  assert.equal(b.setup.env.terrain, 'hideout', 'C7: a raid happens at the hideout of the raided master');
  assert.equal(sideOf(h.playerId).team, '1'); assert.equal(sideOf(p2.playerId).team, '1'); assert.equal(sideOf(p1.playerId).team, '2');
  await x.w.advance(4000);
  await cmd(p2, '1.1', { k: 'order', unit: 'x', order: 'attack' });
  assert.equal(h.c.of('bt_cmd').pop().cmd.side, 'abc'[ps.indexOf(p2.playerId)], 'the third master commands their own side');
  const e = await finish(x, '1.1');
  const st = Core.create(b.setup); Core.advance(st, h.c.of('bt_cmd').filter(m => m.key === '1.1').map(m => [m.n, m.cmd]), 1e6); const sm = Core.summary(st);
  assert.equal(e.res.team, sm.team, 'same winning team as a replay');
  if (e.res.team === '1') assert.deepEqual(e.res.winners.slice().sort(), [h.playerId, p2.playerId].sort()); else if (e.res.team === '2') assert.deepEqual(e.res.winners, [p1.playerId]);
  assert.equal(Object.keys(e.res.sides).length, 3);
});

test('02d C4: the final battle of every master; a down card stays out; one card left alive wins without a fight', async () => {
  const x = await warOn(2), [h, p1, p2] = [x.host, x.ps[0], x.ps[1]], ps = [h.playerId, p1.playerId, p2.playerId].sort();
  await put(h, 1, 'c:F1.all', card({ with: ps })); await put(p1, 1, 'c:F1.all', card({ with: ps })); await put(p2, 1, 'c:F1.all', { down: 1 });
  const b = h.c.of('bt_start').pop();
  assert.ok(b && b.setup.noEscape && b.setup.sides.length === 2, 'the downed master is not on the field');
  assert.ok(!b.setup.sides.some(sd => sd.id === 'abc'[ps.indexOf(p2.playerId)]));
  await x.w.advance(4000);
  await cmd(p2, 'F1.all', { k: 'order', unit: 'x', order: 'attack' });
  assert.equal(p2.c.last().code, 'bad_field', 'a master without a side on the field cannot command');
  const e = await finish(x, 'F1.all');
  assert.ok(e.res.winners.length === 1 && e.res.win, 'the final battle always has a winner');
  await put(h, 1, 'c:F1.x', card({ with: ps })); await put(p1, 1, 'c:F1.x', { down: 1 }); await put(p2, 1, 'c:F1.x', { down: 1 });
  const r = h.c.of('war_put').concat(p1.c.of('war_put')).find(m => m.slot === 'r:F1.x');
  assert.ok(r && r.val.none && r.val.win === h.playerId, 'the only one left wins, no battle');
});

test('03 bt_cmd: only the two masters; stamped ahead of the server step; relayed; bad commands refused', async () => {
  const x = await warOn(2);
  const b = await duel(x);
  await x.w.advance(4000);
  await cmd(x.ps[1], '1.1', { k: 'order', unit: 'a:0', order: 'attack' });
  assert.equal(x.ps[1].c.last().code, 'bad_field', 'a third player cannot command');
  await cmd(x.host, '1.1', { k: 'hack' });
  assert.equal(x.host.c.last().code, 'bad_field');
  await cmd(x.host, '1.1', { k: 'order', unit: 'x', order: 'defend', side: 'b' });
  const ack = x.host.c.of('ack').pop(), now = Math.floor((x.w.rt.clock.t - b.t0) / b.ms);
  assert.ok(ack.n >= now + 2, `stamped ahead: ${ack.n} vs step ${now}`);
  const rel = x.ps[0].c.of('bt_cmd').pop();
  assert.equal(rel.cmd.side, x.host.playerId === b.a ? 'a' : 'b', 'the side comes from the sender, never from the message');
  assert.equal(rel.n, ack.n);
  await put(x.host, 1, 'r:1.1', { win: x.host.playerId });
  assert.equal(x.host.c.last().code, 'bad_field', 'pages cannot write results');
});

test('04 lockstep: the server result equals a page replaying setup + stamped commands', async () => {
  const x = await warOn(1);
  const b = await duel(x, '1.1', card({ hp: 70 }), card());
  const mine = x.host.playerId === b.a ? 'a' : 'b', theirs = mine === 'a' ? 'b' : 'a';
  await x.w.advance(4000);
  await cmd(x.host, '1.1', { k: 'order', unit: mine + ':0', order: 'close' });
  await x.w.advance(3000);
  await cmd(x.ps[0], '1.1', { k: 'range', range: 'far' });
  await cmd(x.host, '1.1', { k: 'np', unit: mine + ':0', tgt: theirs + ':0' });
  await x.w.advance(2000);
  await cmd(x.host, '1.1', { k: 'seal', unit: mine + ':0', seal: 'power' });
  const e = await finish(x, '1.1');
  const cmds = x.ps[0].c.of('bt_cmd').filter(m => m.key === '1.1').map(m => [m.n, m.cmd]);
  assert.equal(cmds.length, 4);
  const sm = replay(b, cmds), pid = s => (s === 'a' ? b.a : s === 'b' ? b.b : null);
  assert.equal(e.res.win, pid(sm.winner), 'same winner');
  assert.deepEqual(e.res.sides[b.a], sm.sides.a); assert.deepEqual(e.res.sides[b.b], sm.sides.b);
  assert.ok([b.a, b.b].every(p => Number.isInteger(e.res.sides[p].trust)), 'C5: the result carries the trust of each servant (the war keeps it)');
  const r = x.ps[0].c.of('war_put').find(m => m.slot === 'r:1.1');
  assert.ok(r && r.pid === '_' && r.val.win === e.res.win, 'the result is on the board');
  await cmd(x.host, '1.1', { k: 'order', unit: mine + ':0', order: 'attack' });
  assert.equal(x.host.c.last().code, 'battle_over');
});

test('05 a battle survives a DO restart (replayed from storage); war_sync carries it', async () => {
  const x = await warOn(1);
  const b = await duel(x);
  await x.w.advance(6000);
  await cmd(x.ps[0], '1.1', { k: 'order', unit: (x.ps[0].playerId === b.a ? 'a' : 'b') + ':0', order: 'defend' });
  x.w.obj(x.rid).restart(); await x.w.rt.idle();
  const h2 = await x.w.connect(x.rid, x.host.token);
  await h2.say({ v: 1, t: 'war_sync', id: 'y' });
  const bs = h2.of('war_state').pop().bts['1.1'];
  assert.ok(bs && bs.cmds.length === 1 && !bs.end && bs.now, 'the running battle with its commands');
  let e = null;
  for (let s = 0; s < 600 && !e; s++) { e = h2.of('bt_end').find(m => m.key === '1.1'); if (!e) await x.w.advance(1000); }
  assert.ok(e, 'it still ends after the restart');
  const sm = replay(b, bs.cmds);
  assert.equal(e.res.win, sm.winner === 'a' ? b.a : sm.winner === 'b' ? b.b : null);
  await h2.say({ v: 1, t: 'war_sync', id: 'z' });
  const st = h2.of('war_state').pop();
  assert.ok(st.bts['1.1'].end && st.boards['1']['r:1.1']._, 'the result is stored');
});

(async () => {
  const only = process.argv.slice(2).find(a => !a.startsWith('--'));
  const list = only ? T.filter(t => t.name.includes(only)) : T;
  let fail = 0;
  const origErr = console.error;
  for (const t of list) {
    const t0 = Date.now(), logged = [];
    console.error = (...a) => logged.push(a.join(' '));
    try { await t.fn(); console.error = origErr; console.log(`PASS  ${t.name}  (${Date.now() - t0}ms)`); if (logged.length) console.log('      (server logged) ' + logged[0].split('\n')[0]); }
    catch (e) { console.error = origErr; fail++; console.log(`FAIL  ${t.name}`); console.log(String((e && e.stack) || e).split('\n').slice(0, 8).map(l => '      ' + l).join('\n')); if (logged.length) console.log('      (server logged) ' + logged.join('\n      ')); }
  }
  cleanup();
  console.log(`\nC2 battle server: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
