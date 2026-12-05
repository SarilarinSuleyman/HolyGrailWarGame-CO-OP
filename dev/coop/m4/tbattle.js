// co-op C12 room server: turn-based battles between players (bt_start · bt_pick · bt_react · bt_chosen · bt_turn · bt_end), on the M2
// fake runtime. Each turn the server collects the masters' choices (hidden until the turn resolves), resolves it with the turn core and
// sends the inputs; a page that replays setup + inputs with public/combat/turn.js must reach exactly the server's result.
//   node dev/coop/m4/tbattle.js            all tests
//   node dev/coop/m4/tbattle.js --selftest plants bugs in a copy of room.js; every one must be caught
'use strict';
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const { boot, cleanup } = require('../m2/harness');
const TC = require('../../../public/combat/turn.js');

const MUTANTS = [
  ['choices sent before the turn resolves', "this.broadcast({ t: 'bt_chosen', key: b.key, side, now: this.now() });", "this.broadcast({ t: 'bt_chosen', key: b.key, side, pick: b.pend[side], now: this.now() });"],
  ['pending choices in war_state', 'const { pend, ...x } = b; return { ...x,', 'const x = b; return { ...x,'],
  ['anyone may choose for a battle', "if (!b || b.mode !== 'turn' || me < 0 || !b.setup.sides.some(s => s.id === side))", "if (!b || b.mode !== 'turn')"],
  ['no deadline', 'if (turn && !st.over && this.now() >= b.dl) await this.btCommit(b, st);', ''],
  ['a choice may be changed', "if (b.pend[side] !== undefined) return this.send(ws, { t: 'ack', re: m.id, dup: true });", ''],
  ['the turn resolves at the first choice', 'if (!this.btWaiting(b, st).length) await this.btCommit(b, st);', 'await this.btCommit(b, st);'],
  ['reactions outside the window', "if (st.phase !== 'window' || !w || m.win !== w.id || !w.sides.includes(side) || !(w.opts[side] || []).includes(m.choice))", 'if (!w)'],
  ['an away master is still waited for', ' && (m[s] | 0) < 2);', ');'],
  ['intel from the card dropped', 'sd.know = Object.fromEntries(', 'sd.know0 = Object.fromEntries('],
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
  console.log(`\nC12 turn battle selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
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
const pickM = (p, key, pick) => p.c.say({ v: 1, t: 'bt_pick', key, pick, id: 'bp' + ++rid });
const reactM = (p, key, choice, win) => p.c.say({ v: 1, t: 'bt_react', key, choice, win, id: 'br' + ++rid });
const reply = (p, id) => p.c.msgs().filter(m => m && m.re === id).pop();
const card = (o = {}) => ({ hero: 'heracles', hp: 90, sm: 70, seals: 3, trust: 60, magic: { heal: 2 }, ...o });
async function duel(x, key = '1.1', ca = card(), cb = card()) {
  const w = [x.host.playerId, x.ps[0].playerId].sort(), W = c => (c && typeof c === 'object' && !c.with ? { ...c, with: w } : c);
  await put(x.host, 1, 'c:' + key, W(ca)); await put(x.ps[0], 1, 'c:' + key, W(cb));
  return x.host.c.of('bt_start').find(m => m.key === key);
}
const sideOf = (b, pid) => 'abcdefg'[b.ps.indexOf(pid)];
const inputs = (p, key) => p.c.msgs().filter(m => m && m.key === key && (m.t === 'bt_turn' || m.t === 'bt_cast')).flatMap(m => m.t === 'bt_cast' ? [m.input] : m.inputs);   // casts and turns, in arrival order
const castM = (p, key, spell, tgt) => p.c.say({ v: 1, t: 'bt_cast', key, spell, tgt, id: 'bc' + ++rid });
// What a page computes from what it received
const pageState = (b, p) => TC.replay(b.setup, inputs(p, b.key));

test('01 bt_start: a turn battle (mode, no inputs yet, a deadline after the countdown); the intel on the cards goes in', async () => {
  const x = await warOn(1);
  const [pa, pb] = [x.host.playerId, x.ps[0].playerId].sort();
  const b = await duel(x, '1.1', card({ know: { [x.ps[0].playerId]: 90 } }), card());
  assert.ok(b && b.mode === 'turn', 'turn mode by default');
  assert.deepEqual(b.inputs, []); assert.deepEqual(b.chosen, []);
  assert.ok(!('pend' in b), 'no pending choices on the wire');
  assert.ok(b.dl > b.t0 && b.t0 > b.now, 'a short countdown, then 15 s to choose');
  const me = b.setup.sides.find(s => s.id === sideOf(b, x.host.playerId)), o = b.setup.sides.find(s => s.id === sideOf(b, x.ps[0].playerId));
  assert.equal(me.know[o.id], 90, 'what the card says this master knows');
  assert.equal(o.know[me.id], 45, 'no intel on the card: the class everyone sees');
  assert.ok(!b.setup.maxTurns, 'a chance meeting keeps the usual 12 turns');
  const r = await duel(x, '1.2', card({ raid: 1 }), card({ raid: 1 }));
  assert.equal(r && r.setup.maxTurns, 15, 'a raid lasts 15 turns');
  assert.ok(pa && pb);
});

test('02 choices: hidden until both are in; then one bt_turn with both and the resolve; a page replays the same state', async () => {
  const x = await warOn(2);
  const b = await duel(x);
  await pickM(x.host, '1.1', { cmd: 'arts', tgt: sideOf(b, x.ps[0].playerId) });
  assert.equal(reply(x.host, 'bp' + rid).code, 'too_early', 'not before the countdown ends');
  await x.w.advance(3500);
  await pickM(x.host, '1.1', { cmd: 'buster', skill: 'nope', master: { k: 'spell', spell: 'heal' } });
  assert.equal(reply(x.host, 'bp' + rid).t, 'ack');
  const seen = x.ps[1].c.of('bt_chosen').pop();
  assert.ok(seen && seen.side === sideOf(b, x.host.playerId) && !('pick' in seen), 'everyone sees that a side has chosen — not what');
  assert.equal(x.ps[1].c.of('bt_turn').length, 0, 'nothing resolves with one choice');
  await pickM(x.host, '1.1', { cmd: 'quick' });
  assert.ok(reply(x.host, 'bp' + rid).dup, 'a choice cannot be changed');
  await pickM(x.ps[1], '1.1', { cmd: 'quick' });
  assert.equal(reply(x.ps[1], 'bp' + rid).code, 'bad_field', 'a spectator cannot choose');
  await pickM(x.ps[0], '1.1', { cmd: 'guard' });
  const tt = x.ps[1].c.of('bt_turn').pop();
  assert.ok(tt && tt.inputs.length === 3 && tt.inputs[2][1] === 'done', 'both choices and the resolve in one message');
  const mine = tt.inputs.find(i => i[1] === 'c' && i[2] === sideOf(b, x.host.playerId));
  assert.equal(mine[3].cmd, 'buster'); assert.ok(!mine[3].skill, 'what the core would not allow is dropped');
  const st = pageState(b, x.ps[1]);
  assert.ok(st.t === 2 || st.over, 'the page is on the next turn');
  assert.ok(tt.dl > tt.now + 15000 && tt.dl < tt.now + 25000, 'the next deadline: time to watch the turn, then 15 s to choose');
});

test('03 time is up: the servants decide for the masters who did not choose', async () => {
  const x = await warOn(1);
  const b = await duel(x);
  await x.w.advance(3500);
  await pickM(x.host, '1.1', { cmd: 'guard' });
  await x.w.advance(10000);
  assert.equal(x.host.c.of('bt_turn').length, 0, 'still waiting at 10 s');
  await x.w.advance(8000);
  const tt = x.host.c.of('bt_turn').pop();
  assert.ok(tt && tt.inputs.length === 2, 'my choice and the resolve; the other side was chosen by its servant');
  assert.ok(pageState(b, x.host).t >= 2 || pageState(b, x.host).over);
});

test('03b a master who lets the time run out twice is away: the turn no longer waits for them, until they choose again', async () => {
  const x = await warOn(1);
  const b = await duel(x);
  const turns = () => x.host.c.of('bt_turn').filter(m => m.key === b.key);
  const next = async (max) => { const n = turns().length; let s = 0; for (; s < max && turns().length === n; s++) await x.w.advance(1000); return s; };
  await x.w.advance(3500);
  for (let k = 0; k < 2; k++) { await pickM(x.host, b.key, { cmd: 'guard' }); const s = await next(40); assert.ok(s >= 14, 'turn ' + (k + 1) + ': waited for the other master (' + s + ' s)'); }
  assert.deepEqual(turns().pop().away, [sideOf(b, x.ps[0].playerId)], 'the room tells everyone the other master is away');
  await x.w.advance(6500);
  const n0 = turns().length; await pickM(x.host, b.key, { cmd: 'guard' });
  const s = turns().length > n0 ? 0 : await next(5); assert.ok(s <= 1, 'the turn resolves as soon as the present master chose (' + s + ' s)');
  await x.w.advance(6500);
  const n1 = turns().length; await pickM(x.ps[0], b.key, { cmd: 'arts' }); await pickM(x.host, b.key, { cmd: 'guard' });
  if (turns().length === n1) await next(3);
  assert.ok(!turns().pop().away, 'the away master chose again: back to normal');
  assert.ok(turns().pop().dl - turns().pop().now > 15000, 'and the room waits for them again');
});

// A master's choice in these tests: the Noble Phantasm when it is ready, otherwise what the servant would do (it closes the distance)
const npFirst = (st, sd) => ({ cmd: TC.options(st, sd).cmds.find(c => c.k === 'np').ok ? 'np' : (TC.ai(JSON.parse(JSON.stringify(st)), sd).cmd || 'arts') });
// Plays a whole battle: both masters choose each turn; a reaction window gets the first option of every side in it
async function playOut(x, b, pick = () => ({ cmd: 'buster' })) {
  const ps = [x.host, x.ps[0]];
  for (let g = 0; g < 120; g++) {
    if (x.host.c.of('bt_end').find(m => m.key === b.key)) return;
    const st = pageState(b, x.host);
    if (st.phase === 'choose') { for (const p of ps) { const sd = sideOf(b, p.playerId); if (TC.waiting(st).includes(sd)) await pickM(p, b.key, { ...pick(st, sd), tgt: sd === 'a' ? 'b' : 'a' }); } }
    else if (st.phase === 'window' && st.win) { for (const p of ps) { const sd = sideOf(b, p.playerId); if (st.win.sides.includes(sd)) await reactM(p, b.key, st.win.opts[sd][0], st.win.id); } }
    if (x.host.c.of('bt_turn').filter(m => m.key === b.key).length === 0 || g % 3 === 2) await x.w.advance(1000);
  }
}

test('04 a whole battle: the server result equals the replay of its inputs; reaction windows with known intel; the result on the board', async () => {
  const x = await warOn(1);
  let windows = 0;
  for (let k = 0; k < 10 && !(k >= 3 && windows); k++) {   // seeds are random: play until a window was answered (at least 3 battles)
    const key = '1.' + (k + 1), w2 = [x.host.playerId, x.ps[0].playerId].sort();
    await put(x.host, 1, 'c:' + key, card({ with: w2, know: { [x.ps[0].playerId]: 100 } })); await put(x.ps[0], 1, 'c:' + key, card({ with: w2, know: { [x.host.playerId]: 100 } }));
    const b = x.host.c.of('bt_start').find(m => m.key === key);
    await x.w.advance(3500);
    await playOut(x, b, npFirst);
    const e = x.host.c.of('bt_end').find(m => m.key === key);
    assert.ok(e, 'the battle ended');
    const st = pageState(b, x.host), sm = TC.summary(st);
    const ins = x.host.c.of('bt_turn').filter(m => m.key === key).flatMap(m => m.inputs); windows += ins.filter(i => i[1] === 'r').length;
    if (process.env.DBG) console.log(key, ins.length, JSON.stringify(ins.filter(i => i[1] !== 'c')), st.log.filter(e => /np|window/.test(e.e)).map(e => e.e).join(','));
    assert.ok(st.over, 'the replay ends too');
    const pid = s => s ? b.ps['abcdefg'.indexOf(s)] : null;
    assert.equal(e.res.win, pid(sm.winner), 'same winner as the replay');
    assert.equal(e.res.turns, sm.turns, 'the result counts turns');
    assert.deepEqual(e.res.sides[x.host.playerId].know, sm.sides[sideOf(b, x.host.playerId)].know, 'what each side learned comes back to the engines');
    assert.ok(x.host.c.of('war_put').find(m => m.slot === 'r:' + key), 'the result on the board');
  }
  assert.ok(windows > 0, 'Noble Phantasms against a known servant open reaction windows that the masters answered');
});

test('05 reaction windows: only the sides in it, only its options, only with its id', async () => {
  const x = await warOn(1);
  for (let k = 0; k < 6; k++) {
    const key = '2.' + k, w2 = [x.host.playerId, x.ps[0].playerId].sort();
    await put(x.host, 1, 'c:' + key, card({ with: w2, know: { [x.ps[0].playerId]: 100 } })); await put(x.ps[0], 1, 'c:' + key, card({ with: w2, know: { [x.host.playerId]: 100 } }));
    const b = x.host.c.of('bt_start').find(m => m.key === key);
    await x.w.advance(3500);
    for (let g = 0; g < 60; g++) {
      const st = pageState(b, x.host);
      if (st.over) break;
      if (st.phase === 'window') {
        const sd = st.win.sides[0], p = [x.host, x.ps[0]].find(q => sideOf(b, q.playerId) === sd), other = [x.host, x.ps[0]].find(q => q !== p);
        if (!st.win.sides.includes(sideOf(b, other.playerId))) { await reactM(other, key, 'block', st.win.id); assert.equal(reply(other, 'br' + rid).code, 'bad_phase', 'a side outside the window cannot answer'); }
        await reactM(p, key, 'bogus', st.win.id); assert.equal(reply(p, 'br' + rid).code, 'bad_phase', 'only the window\'s options');
        await reactM(p, key, st.win.opts[sd][0], st.win.id + 1); assert.equal(reply(p, 'br' + rid).code, 'bad_phase', 'only this window');
        await pickM(p, key, { cmd: 'arts' }); assert.equal(reply(p, 'bp' + rid).code, 'bad_phase', 'no turn choices while a window is open');
        return;
      }
      for (const p of [x.host, x.ps[0]]) { const sd = sideOf(b, p.playerId); if (st.phase === 'choose' && TC.waiting(st).includes(sd)) { await pickM(p, key, { ...npFirst(st, sd), tgt: sd === 'a' ? 'b' : 'a' }); } }
      await x.w.advance(1000);
    }
  }
  assert.fail('no reaction window opened in six battles');
});

test('06 a battle survives a DO restart (replayed from its inputs); war_sync carries it without the pending choices', async () => {
  const x = await warOn(1);
  const b = await duel(x);
  await x.w.advance(3500);
  await pickM(x.host, '1.1', { cmd: 'arts' }); await pickM(x.ps[0], '1.1', { cmd: 'arts' });
  await x.w.advance(1000);
  await pickM(x.host, '1.1', { cmd: 'buster' });
  x.w.obj(x.rid).restart(); await x.w.rt.idle();
  const h2 = await x.w.connect(x.rid, x.ps[0].token);
  await h2.say({ v: 1, t: 'war_sync', id: 'y' });
  const bs = h2.of('war_state').pop().bts['1.1'];
  assert.ok(bs && bs.mode === 'turn' && bs.inputs.length >= 3, 'the running battle with its inputs');
  assert.ok(!('pend' in bs) && bs.chosen.length === 1, 'who has chosen — not what');
  await h2.say({ v: 1, t: 'bt_pick', key: '1.1', pick: { cmd: 'guard' }, id: 'z1' });
  const tt = h2.of('bt_turn').pop();
  assert.ok(tt && tt.inputs.some(i => i[1] === 'c' && i[3].cmd === 'buster'), 'the choice made before the restart still counts');
  let e = null;
  for (let s = 0; s < 1200 && !e; s++) { e = h2.of('bt_end').find(m => m.key === '1.1'); if (!e) await x.w.advance(1000); }
  assert.ok(e, 'it still ends (the servants choose when nobody does)');
  const all = [...bs.inputs, ...h2.of('bt_turn').filter(m => m.key === '1.1').flatMap(m => m.inputs)];
  const sm = TC.summary(TC.replay(b.setup, all));
  assert.equal(e.res.win, sm.winner ? b.ps['abcdefg'.indexOf(sm.winner)] : null, 'same result as a replay');
});

test('05b a reaction window nobody answers closes at its deadline and the turn goes on', async () => {
  const x = await warOn(1);
  for (let k = 0; k < 8; k++) {
    const key = '3.' + k, w2 = [x.host.playerId, x.ps[0].playerId].sort();
    await put(x.host, 1, 'c:' + key, card({ with: w2, know: { [x.ps[0].playerId]: 100 } })); await put(x.ps[0], 1, 'c:' + key, card({ with: w2, know: { [x.host.playerId]: 100 } }));
    const b = x.host.c.of('bt_start').find(m => m.key === key);
    await x.w.advance(3500);
    for (let g = 0; g < 80; g++) {
      const st = pageState(b, x.host);
      if (st.over) break;
      if (st.phase === 'window') {
        const n0 = inputs(x.host, key).length, w0 = st.win && st.win.id;
        await x.w.advance(9000);
        assert.equal(inputs(x.host, key).length, n0, 'still open within its time');
        await x.w.advance(9000);
        const ins = inputs(x.host, key);
        assert.ok(ins.length > n0 && ins[ins.length - 1][1] === 'done', 'the window closed by itself and the turn resolved');
        const st2 = pageState(b, x.host);
        assert.ok(st2.over || st2.phase === 'choose' || (st2.phase === 'window' && st2.win && st2.win.id !== w0), 'the battle goes on: ' + st2.phase);   // a second Noble Phantasm in the same turn opens its own window
        return;
      }
      for (const p of [x.host, x.ps[0]]) { const sd = sideOf(b, p.playerId); if (st.phase === 'choose' && TC.waiting(st).includes(sd)) await pickM(p, key, { ...npFirst(st, sd), tgt: sd === 'a' ? 'b' : 'a' }); }
      await x.w.advance(1000);
    }
  }
  assert.fail('no reaction window opened in eight battles');
});

test('08 magecraft cast at once (bt_cast): checked by the core, recorded and sent to everyone before the turn resolves; class ability and master art in bt_pick', async () => {
  const x = await warOn(2);
  const b = await duel(x, '1.1', card({ magic: { gandr: 2, curse: 1 }, kill: { k: 'gun', lv: 2 } }), card({ hero: 'medusa' }));
  const me = sideOf(b, x.host.playerId), foe = sideOf(b, x.ps[0].playerId);
  await castM(x.host, '1.1', 'gandr', foe);
  assert.equal(reply(x.host, 'bc' + rid).code, 'too_early', 'not before the countdown ends');
  await x.w.advance(3500);
  await castM(x.host, '1.1', 'gandr', foe);
  assert.equal(reply(x.host, 'bc' + rid).t, 'ack');
  const cm = x.ps[1].c.of('bt_cast').pop();
  assert.ok(cm && cm.input[1] === 's' && cm.input[2] === me && cm.input[3].spell === 'gandr', 'everyone gets the cast at once');
  const st = pageState(b, x.ps[1]); assert.ok(st.phase === 'choose' && st.log.some(e => e.e === 'spell' && e.spell === 'gandr'), 'a page plays it before the turn resolves');
  await castM(x.host, '1.1', 'curse', foe);
  assert.equal(reply(x.host, 'bc' + rid).code, 'bad_field', 'one spell a turn');
  await castM(x.ps[0], '1.1', 'gandr', me);
  assert.equal(reply(x.ps[0], 'bc' + rid).code, 'bad_field', 'a spell this master does not know');
  await castM(x.ps[1], '1.1', 'gandr', me);
  assert.equal(reply(x.ps[1], 'bc' + rid).code, 'bad_field', 'a spectator cannot cast');
  await pickM(x.host, '1.1', { cmd: 'quick', tgt: foe, ab: 1, master: { k: 'kill' } });
  await pickM(x.ps[0], '1.1', { cmd: 'guard', tgt: me });
  const tt = x.host.c.of('bt_turn').pop(), mine = tt.inputs.find(i => i[1] === 'c' && i[2] === me);
  assert.ok(mine[3].master && mine[3].master.k === 'kill', 'the master art reaches the core');
  const s2 = pageState(b, x.host), srv = pageState(b, x.ps[1]);
  assert.ok(s2.log.some(e => e.e === 'kill') && s2.t === 2, 'the gun was fired in the turn');
  assert.equal(JSON.stringify(TC.summary(s2)), JSON.stringify(TC.summary(srv)), 'two pages see the same battle');
  const b2 = await duel(x, '1.2', card({ hero: 'medusa' }), card());
  await x.w.advance(3500);
  const me2 = sideOf(b2, x.host.playerId);
  await pickM(x.host, '1.2', { cmd: 'buster', tgt: sideOf(b2, x.ps[0].playerId), ab: 1 });
  await pickM(x.ps[0], '1.2', { cmd: 'guard', tgt: me2 });
  const t2 = x.host.c.of('bt_turn').filter(m => m.key === '1.2').pop();
  assert.ok(t2.inputs.find(i => i[1] === 'c' && i[2] === me2)[3].ab === 1, 'the class ability (Rider: Charge) reaches the core');
});

test('07 the real-time battles stay behind COOP_BT_MODE=rt; a turn battle refuses bt_cmd', async () => {
  const x = await warOn(1);
  await duel(x);
  await x.w.advance(3500);
  await x.host.c.say({ v: 1, t: 'bt_cmd', key: '1.1', cmd: { k: 'order', order: 'attack' }, id: 'q1' });
  assert.equal(reply(x.host, 'q1').code, 'bad_field');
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
  console.log(`\nC12 turn battle server: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
