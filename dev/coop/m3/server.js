// co-op M3 room server: life phase (start_life · life_progress · class_claim · life_ready · kick), on the M2 fake runtime.
//   node dev/coop/m3/server.js            all tests
//   node dev/coop/m3/server.js --selftest plants bugs in a copy of room.js; every one must be caught
'use strict';
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const { boot, cleanup } = require('../m2/harness');

const MUTANTS = [
  ['two players get the same class', 'if (taken.includes(m.cls)) return', 'if (false) return'],
  ['join allowed after start', "if (r.phase) return E('room_started', 409);", ''],
  ['non-host can start', "if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: id });\n    if (r.phase) return", 'if (r.phase) return'],
  ['READY without matching class', 'e.cls !== L.cls || e.hero !== L.hero', 'false'],
  ['war_ready never reached', "r.phase = 'war_ready'; r.seq++; return true;", 'return false;'],
  ['seed leaks to others', "...(p.life ? { seed: p.life.seed,", '...(p.life ? { seeds: Object.values(r.players).map(x => x.life && x.life.seed), seed: p.life.seed,'],
  ['no shared birthplace', "r.place = crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647 + 1;", 'r.place = 0;'],
  ['kick keeps the player', 'delete r.players[target]; this.recent.delete(target);', 'this.recent.delete(target);'],
  ['age moves after READY', 'if (L.ready) return; // READY', 'if (false) return; // READY'],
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
  console.log(`\nM3 server selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
  process.exit(missed ? 1 : 0);
}

const T = [];
const test = (name, fn) => T.push({ name, fn });
const row = (room, pid) => room.players.find(p => p.playerId === pid);
const entry = (cls, hero, age = 20) => ({ v: 1, cls, hero, name: '테스트', sex: 'f', age, year: 2000 + age, birthYear: 2000, city: '서울', origin: 'normal', circuit: 30, st: { mana: 10, lore: 5, will: 7, bond: 3, health: 80, evil: 99 }, wealth: 40, seal: 2, relic: null, trust: 50, fit: 60, extra: 'x'.repeat(50) });
async function started(n) {
  const w = await boot(); const R = await w.room(n);
  await R.host.c.say({ v: 1, t: 'start_life', id: 's' });
  return { w, ...R, all: [R.host, ...R.ps] };
}

test('01 start_life: host only, seeds private, lobby view unchanged before', async () => {
  const w = await boot(); const { host, ps, code } = await w.room(2);
  assert.equal(host.c.of('welcome')[0].room.phase, undefined, 'no life fields in the lobby view');
  assert.equal(row(host.c.of('welcome')[0].room, host.playerId).life, undefined);
  await ps[0].c.say({ v: 1, t: 'start_life', id: 'x' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  const reserved = await w.join(code, 'Late');   // joined but never connected → dropped at start
  await host.c.say({ v: 1, t: 'start_life', id: 's' });
  const ls = host.c.of('life_started');
  assert.equal(ls.length, 1); assert.equal(ls[0].re, 's');
  assert.equal(ls[0].room.phase, 'life'); assert.deepEqual(ls[0].room.taken, []);
  assert.equal(ls[0].room.players.length, 3, 'reserved seat dropped');
  assert.equal(host.c.of('player_left').pop().reason, 'not_started');
  const seeds = [host, ...ps].map(p => p.c.of('life_started')[0].you.seed);
  for (const s of seeds) assert.ok(Number.isInteger(s) && s > 0);
  for (const p of [host, ...ps]) assert.deepEqual(Object.keys(p.c.of('life_started')[0].you).sort(), ['host', 'place', 'playerId', 'seat', 'seed'], 'only my own seed and the room birthplace');
  const places = [host, ...ps].map(p => p.c.of('life_started')[0].you.place);
  assert.ok(Number.isInteger(places[0]) && places[0] > 0 && places.every(x => x === places[0]), 'one birthplace for the whole room');
  assert.equal(new Set(seeds).size, 3);
  assert.ok(!JSON.stringify(ls[0].room).includes(String(seeds[1])), 'no seeds in the shared view');
  for (const p of ls[0].room.players) assert.deepEqual(p.life, { age: 0, year: 0, cls: null, ready: false });
  // Nobody joins after the start; a second start is refused
  assert.equal((await w.join(code, 'Later')).j.error, 'room_started');
  assert.equal(reserved.status, 200);
  await host.c.say({ v: 1, t: 'start_life', id: 's2' });
  assert.equal(host.c.last().code, 'already_started');
  // Reconnect: the welcome carries my own seed again
  const again = await w.connect(ps[1].rid, ps[1].token);
  assert.equal(again.of('welcome')[0].you.seed, seeds[2]);
  assert.equal(w.rt.errors.length, 0, String(w.rt.errors[0]));
});

test('02 progress is shared and validated', async () => {
  const { host, ps } = await started(1);
  await ps[0].c.say({ v: 1, t: 'life_progress', age: 12, year: 2012 });
  const lp = host.c.of('life_progress').pop();
  assert.equal(lp.playerId, ps[0].playerId); assert.equal(lp.age, 12);
  assert.deepEqual(row(lp.room, ps[0].playerId).life, { age: 12, year: 2012, cls: null, ready: false });
  for (const bad of [{ age: '12', year: 2012 }, { age: 12 }, { age: -1, year: 2000 }, { age: 12, year: 2012, x: 1 }, { age: Infinity, year: 1 }]) {
    await ps[0].c.say({ v: 1, t: 'life_progress', ...bad, id: 'b' });
    assert.match(ps[0].c.last().code, /bad_field|unknown_field|bad_json/);
  }
});

test('03 progress before the start is refused', async () => {
  const w = await boot(); const { host } = await w.room(0);
  await host.c.say({ v: 1, t: 'life_progress', age: 3, year: 2003, id: 'p' });
  assert.equal(host.c.last().code, 'not_started');
  await host.c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'artoria', id: 'c' });
  assert.equal(host.c.last().code, 'not_started');
});

test('04 classes are unique: first claim wins, the loser learns what is taken', async () => {
  const { host, ps } = await started(2);
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'artoria', id: 'c1' });
  assert.deepEqual(ps[0].c.of('class_result').pop(), { v: 1, seq: ps[0].c.of('class_result').pop().seq, t: 'class_result', re: 'c1', ok: true, cls: 'sword' });
  assert.equal(host.c.of('class_claimed').pop().cls, 'sword');
  await ps[1].c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'siegfried', id: 'c2' });
  const r = ps[1].c.of('class_result').pop();
  assert.equal(r.ok, false); assert.equal(r.code, 'class_taken'); assert.deepEqual(r.taken, ['sword']);
  await ps[1].c.say({ v: 1, t: 'class_claim', cls: 'avenger', hero: 'jeanne_alter', id: 'c3' });
  assert.equal(ps[1].c.of('class_result').pop().ok, true);
  await host.c.say({ v: 1, t: 'class_claim', cls: 'avenger', hero: 'gilles', id: 'c4' });
  assert.equal(host.c.of('class_result').pop().code, 'class_taken', 'special classes are unique too');
  // Same claim again = ok (idempotent); a different class before READY moves the claim
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'artoria', id: 'c5' });
  assert.equal(ps[0].c.of('class_result').pop().ok, true);
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'bow', hero: 'emiya', id: 'c6' });
  assert.equal(ps[0].c.of('class_result').pop().ok, true);
  await host.c.say({ v: 1, t: 'sync', id: 'y' });
  assert.deepEqual(host.c.of('room_state').pop().room.taken.sort(), ['avenger', 'bow']);
  let k = 0;
  for (const bad of [{ cls: 'beast', hero: 'x' }, { cls: 'sword', hero: 'Bad Hero' }, { cls: 1, hero: 'x' }]) {
    await host.c.say({ v: 1, t: 'class_claim', ...bad, id: 'b' + k++ });
    assert.equal(host.c.last().code, 'bad_field');
  }
});

test('05 READY: entry must match the claim, is whitelisted, freezes age', async () => {
  const { host, ps } = await started(1);
  await ps[0].c.say({ v: 1, t: 'life_ready', entry: entry('lance', 'cu'), id: 'r0' });
  assert.equal(ps[0].c.last().code, 'bad_entry', 'no claim yet');
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'lance', hero: 'cu', id: 'c' });
  await ps[0].c.say({ v: 1, t: 'life_ready', entry: entry('lance', 'diarmuid'), id: 'r1' });
  assert.equal(ps[0].c.last().code, 'bad_entry', 'hero differs from the claim');
  await ps[0].c.say({ v: 1, t: 'life_ready', entry: entry('lance', 'cu', 23), id: 'r2' });
  assert.equal(ps[0].c.of('ack').pop().re, 'r2');
  const pr = host.c.of('player_ready').pop();
  assert.equal(pr.playerId, ps[0].playerId); assert.equal(pr.cls, 'lance');
  assert.deepEqual(row(pr.room, ps[0].playerId).life, { age: 23, year: 2023, cls: 'lance', ready: true });
  assert.equal(pr.room.phase, 'life', 'host not ready yet');
  await ps[0].c.say({ v: 1, t: 'life_progress', age: 30, year: 2030 });
  await host.c.say({ v: 1, t: 'sync', id: 'y' });
  assert.equal(row(host.c.of('room_state').pop().room, ps[0].playerId).life.age, 23, 'age frozen after READY');
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'artoria', id: 'c2' });
  assert.equal(ps[0].c.of('class_result').pop().code, 'already_ready');
});

test('06 all ready → war_ready + NPC classes; stored entry is clean', async () => {
  const { w, host, ps, rid } = await started(2);
  const picks = [['sword', 'artoria'], ['avenger', 'jeanne_alter'], ['caster', 'medea']];
  const all = [host, ...ps];
  for (let i = 0; i < 3; i++) {
    await all[i].c.say({ v: 1, t: 'class_claim', cls: picks[i][0], hero: picks[i][1], id: 'c' + i });
    await all[i].c.say({ v: 1, t: 'life_ready', entry: entry(picks[i][0], picks[i][1], 16 + i * 7), id: 'r' + i });
  }
  const ar = host.c.of('all_ready');
  assert.equal(ar.length, 1);
  assert.deepEqual(ar[0].npc, ['bow', 'lance', 'rider', 'shadow', 'berserk']);
  assert.equal(ar[0].room.phase, 'war_ready');
  for (const p of all) assert.equal(p.c.of('all_ready').length, 1);
  const stored = w.obj(rid).store.get('room').players[ps[0].playerId].life.entry;
  assert.equal(stored.extra, undefined); assert.equal(stored.st.evil, undefined); assert.equal(stored.st.mana, 10);
  assert.equal(stored.cls, 'avenger');
  await host.c.say({ v: 1, t: 'life_progress', age: 50, year: 2050, id: 'p' });
  assert.equal(host.c.last().code, 'wrong_phase');
});

test('07 leaving frees the class and can complete READY', async () => {
  const { host, ps } = await started(2);
  await host.c.say({ v: 1, t: 'class_claim', cls: 'rider', hero: 'medusa', id: 'a' });
  await host.c.say({ v: 1, t: 'life_ready', entry: entry('rider', 'medusa'), id: 'b' });
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'sword', hero: 'artoria', id: 'c' });
  await ps[0].c.say({ v: 1, t: 'life_ready', entry: entry('sword', 'artoria'), id: 'd' });
  await ps[1].c.say({ v: 1, t: 'class_claim', cls: 'bow', hero: 'emiya', id: 'e' });
  assert.equal(host.c.of('all_ready').length, 0);
  await ps[1].c.say({ v: 1, t: 'leave', id: 'bye' });
  const ar = host.c.of('all_ready');
  assert.equal(ar.length, 1, 'the last non-ready player left → war_ready');
  assert.ok(!ar[0].room.taken.includes('bow'), 'class freed');
  assert.ok(ar[0].npc.includes('bow'));
});

test('08 host kick (e.g. a friend who quit) frees the class and completes READY', async () => {
  const { host, ps } = await started(2);
  await ps[0].c.say({ v: 1, t: 'kick', playerId: host.playerId, id: 'k0' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'kick', playerId: host.playerId, id: 'k1' });
  assert.equal(host.c.last().code, 'bad_player');
  await host.c.say({ v: 1, t: 'kick', playerId: 'p_nobodynobodynobo', id: 'k2' });
  assert.equal(host.c.last().code, 'bad_player');
  for (const [p, c, h] of [[host, 'rider', 'medusa'], [ps[0], 'sword', 'artoria']]) {
    await p.c.say({ v: 1, t: 'class_claim', cls: c, hero: h, id: 'c' });
    await p.c.say({ v: 1, t: 'life_ready', entry: entry(c, h), id: 'r' });
  }
  await ps[1].c.say({ v: 1, t: 'class_claim', cls: 'bow', hero: 'emiya', id: 'c' });
  await host.c.say({ v: 1, t: 'kick', playerId: ps[1].playerId, id: 'k3' });
  assert.equal(ps[1].c.of('error').pop().code, 'kicked');
  const left = host.c.of('player_left').pop();
  assert.equal(left.reason, 'kicked'); assert.equal(left.playerId, ps[1].playerId);
  assert.equal(host.c.of('all_ready').length, 1);
  assert.ok(!host.c.of('all_ready')[0].room.taken.includes('bow'));
});

test('09 life state survives a DO restart', async () => {
  const { w, host, ps, rid } = await started(1);
  await ps[0].c.say({ v: 1, t: 'life_progress', age: 9, year: 2009 });
  await ps[0].c.say({ v: 1, t: 'class_claim', cls: 'shadow', hero: 'hassan', id: 'c' });
  const seed = ps[0].c.of('life_started')[0].you.seed;
  w.obj(rid).restart(); await w.rt.idle();
  const c2 = await w.connect(rid, ps[0].token);
  const wel = c2.of('welcome')[0];
  assert.equal(wel.you.seed, seed);
  assert.equal(wel.room.phase, 'life');
  assert.deepEqual(row(wel.room, ps[0].playerId).life, { age: 9, year: 2009, cls: 'shadow', ready: false });
  void host;
});

test('10 act: what a player is doing shows next to their name, validated, only on change, gone with the connection', async () => {
  const { w, host, ps, rid } = await started(1);
  const p = ps[0];
  await p.c.say({ v: 1, t: 'act', a: 'battle' });
  const pa = host.c.of('player_act');
  assert.equal(pa.length, 1); assert.equal(pa[0].playerId, p.playerId); assert.equal(pa[0].a, 'battle');
  assert.equal(row(pa[0].room, p.playerId).act, 'battle');
  assert.equal(row(pa[0].room, host.playerId).act, undefined, 'no act until a player sends one');
  await p.c.say({ v: 1, t: 'act', a: 'battle' });
  assert.equal(host.c.of('player_act').length, 1, 'the same activity again is not broadcast');
  for (const bad of [{ a: 'hack' }, { a: 3 }, { a: 'event', x: 1 }]) {
    await p.c.say({ v: 1, t: 'act', ...bad, id: 'b' });
    assert.match(p.c.last().code, /bad_field|unknown_field/);
  }
  await p.c.say({ v: 1, t: 'act', a: 'event' });
  assert.equal(row(host.c.of('player_act').pop().room, p.playerId).act, 'event');
  // a new connection starts with no activity
  p.c.close(); await w.rt.idle();
  const c2 = await w.connect(rid, p.token);
  assert.equal(row(c2.of('welcome')[0].room, p.playerId).act, undefined);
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
  console.log(`\nM3 server: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
