// co-op M4.1 room server: the shared war (war_start · war_report · war_world · war_cfg · war_sync), on the M2 fake runtime.
// M4.2: the night board (war_put: intents · duel cards · duel moves) and the first-world-wins rule.
//   node dev/coop/m4/server.js            all tests
//   node dev/coop/m4/server.js --selftest plants bugs in a copy of room.js; every one must be caught
'use strict';
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const { boot, cleanup } = require('../m2/harness');

const MUTANTS = [
  ['clock ignores missing reports', 'if (!live.every(k => R[k])) break;', ''],
  ['done players still block the clock', "const live = Object.keys(r.players).filter(k => !W.done[k]);", 'const live = Object.keys(r.players);'],
  ['non-host can send the world', "if (this.room.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: m.id });\n    if (!Number.isInteger(m.day)", 'if (!Number.isInteger(m.day)'],
  ['non-host can start the war', "if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: m.id });\n    if (r.phase !== 'war_ready')", "if (r.phase !== 'war_ready')"],
  ['NPC pair may hold a player class', '&& !taken.includes(x.cls) ', ''],
  ['reports go to everyone', "...(sa.pid === r.hostId ? { reports } : {})", '...{ reports }'],
  ['leaving does not move the clock', 'const done = this.checkAllReady(), from = this.warAdvance(); // M3', 'const done = this.checkAllReady(), from = 0; // M3'],
  ['second report replaces the first', "for (const [i, x] of Object.entries(rp.pairs || {})) pairs[i] = { ...(pairs[i] || {}), ...x };", 'for (const k of Object.keys(pairs)) delete pairs[k]; Object.assign(pairs, rp.pairs || {});'],
  ['war messages limited to 4 KB', "if (data.length > MSG_MAX && !WAR_T.has(m.t)) return { err: 'too_big', id };", "if (data.length > MSG_MAX) return { err: 'too_big', id };"],
  // M4.2
  ['board: last write wins', "if (S[who] !== undefined) return this.send(ws, { t: 'ack', re: m.id, dup: true, val: S[who] });", ''],
  ['auto fill without waiting', 'this.now() - T[pid] < (W.cfg.timer + 8) * 1000', 'false'],
  ['down fill for players still in the war', "!(m.val === 'down' && gone)", "!(m.val === 'down')"],
  ['a second world replaces the first', 'if (d.worlds[key]) return this.send(ws, { t: \'ack\', re: m.id, dup: true, world: d.worlds[key] });', ''],
  ['host never moves', 'const next = Object.entries(r.players)', 'const next = null && Object.entries(r.players)'],
  ['host moves at once', 'hostMove: 45e3', 'hostMove: 1e3'],
  ['host_give lets anyone hand over', "if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: id });\n    if (!PID_RE.test(target) || !r.players[target] || target === pid", "if (!PID_RE.test(target) || !r.players[target] || target === pid"],
  ['boards never pruned', "for (const n of Object.keys(d.boards)) if (+n < keep) { delete d.boards[n]; this.state.storage.delete('war:b:' + n); }", ''],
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
  console.log(`\nM4 server selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
  process.exit(missed ? 1 : 0);
}

const T = [];
const test = (name, fn) => T.push({ name, fn });
const entry = (cls, hero, name) => ({ v: 1, cls, hero, name, sex: 'f', age: 20, year: 2020, birthYear: 2000, city: '서울', origin: 'normal', circuit: 30, st: { mana: 10 }, wealth: 40, seal: 2, relic: null, trust: 50, fit: 60 });
const PICKS = [['rider', 'medusa'], ['sword', 'artoria'], ['caster', 'medea'], ['bow', 'emiya']];
const npcs = (skip = []) => [['lance', 'cu'], ['shadow', 'hassan'], ['berserk', 'heracles'], ['bow', 'emiya']].filter(x => !skip.includes(x[0])).map(([cls, hero], k) => ({ i: k + 1, cls, hero, alive: true, master: true, hp: 100 }));
// A room of n+1 players, all READY (war_ready)
async function warReady(n) {
  const w = await boot(); const R = await w.room(n);
  const all = [R.host, ...R.ps];
  await R.host.c.say({ v: 1, t: 'start_life', id: 's' });
  for (let i = 0; i < all.length; i++) {
    await all[i].c.say({ v: 1, t: 'class_claim', cls: PICKS[i][0], hero: PICKS[i][1], id: 'c' + i });
    await all[i].c.say({ v: 1, t: 'life_ready', entry: entry(PICKS[i][0], PICKS[i][1], 'M' + i), id: 'r' + i });
  }
  return { w, ...R, all };
}
async function warOn(n) {
  const x = await warReady(n);
  await x.host.c.say({ v: 1, t: 'war_start', npcs: npcs(PICKS.slice(0, n + 1).map(p => p[0])), id: 'ws' });
  return x;
}
let rid = 0;
const report = (p, day, me = {}, pairs = {}) => p.c.say({ v: 1, t: 'war_report', day, report: { me: { alive: true, hp: 90, ...me }, pairs }, id: 'rp' + ++rid });

test('01 war_start: host only, at war_ready, roster = NPC pairs + humans from READY', async () => {
  const { host, ps, all } = await warReady(2);
  await ps[0].c.say({ v: 1, t: 'war_start', npcs: npcs(['rider', 'sword', 'caster']), id: 'x' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'war_start', npcs: [{ i: 1, cls: 'lance', hero: 'Bad Hero' }], id: 'bad' });
  assert.equal(host.c.last().code, 'bad_field', 'hero id checked');
  await host.c.say({ v: 1, t: 'war_start', npcs: [{ i: 1, cls: 'sword', hero: 'x' }], id: 'clash' });
  assert.equal(host.c.last().code, 'bad_field', 'sword is a player class');
  await host.c.say({ v: 1, t: 'war_start', npcs: [{ i: 1, cls: 'lance', hero: 'cu' }, { i: 1, cls: 'bow', hero: 'emiya' }], id: 'dupi' });
  assert.equal(host.c.last().code, 'bad_field', 'pair numbers are unique');
  await host.c.say({ v: 1, t: 'war_start', npcs: npcs(['rider', 'sword', 'caster']), id: 'ok' });
  for (const p of all) {
    const m = p.c.of('war_started'); assert.equal(m.length, 1);
    assert.equal(m[0].day, 1); assert.deepEqual(m[0].cfg, { speed: 1, timer: 15 });
    assert.deepEqual(m[0].roster.npcs.map(x => x.cls), ['lance', 'shadow', 'berserk', 'bow']);
    assert.deepEqual(m[0].roster.humans.map(h => [h.pid, h.name, h.cls, h.hero]), all.map((q, i) => [q.playerId, 'M' + i, PICKS[i][0], PICKS[i][1]]));
    assert.equal(m[0].room.phase, 'war'); assert.deepEqual(m[0].room.war, { day: 1, done: [], cfg: { speed: 1, timer: 15 } });
  }
  assert.equal(host.c.of('war_started')[0].re, 'ok');
  await host.c.say({ v: 1, t: 'war_start', npcs: npcs(['rider', 'sword', 'caster']), id: 'again' });
  assert.equal(host.c.last().code, 'already_started');
});

test('02 war messages before the war are refused', async () => {
  const { host } = await warReady(1);
  await report(host, 1);
  assert.equal(host.c.last().code, 'wrong_phase');
  await host.c.say({ v: 1, t: 'war_sync', id: 'y' });
  assert.equal(host.c.last().code, 'wrong_phase');
});

test('03 the clock: day N+1 opens only when everyone reported night N; the host alone gets the reports', async () => {
  const { host, ps } = await warOn(2);
  await report(host, 1);
  await report(ps[0], 1, {}, { 2: { alive: false } });
  assert.equal(host.c.of('war_day').length, 0, 'one player has not reported yet');
  await report(ps[1], 2);
  assert.equal(ps[1].c.last().code, 'bad_field', 'cannot report a night that is not open');
  await report(ps[1], 1, { hp: 40 });
  const hd = host.c.of('war_day'), pd = ps[0].c.of('war_day');
  assert.equal(hd.length, 1); assert.equal(hd[0].day, 2); assert.equal(pd[0].day, 2);
  assert.equal(pd[0].reports, undefined, 'reports only for the host');
  const r1 = hd[0].reports[1];
  assert.equal(r1.length, 3);
  assert.deepEqual(r1.find(x => x.pid === ps[0].playerId).report.pairs, { 2: { alive: false } });
  assert.equal(r1.find(x => x.pid === ps[1].playerId).report.me.hp, 40);
  assert.equal(hd[0].room.war.day, 2);
});

test('04 a player who is done (dead · war over) no longer holds the clock', async () => {
  const { host, ps } = await warOn(2);
  await report(ps[1], 1, { done: true, alive: false });
  assert.ok(host.c.of('war_out').some(m => m.playerId === ps[1].playerId));
  await report(host, 1); await report(ps[0], 1);
  assert.equal(host.c.of('war_day').pop().day, 2);
  await report(host, 2); await report(ps[0], 2);
  assert.equal(host.c.of('war_day').pop().day, 3, 'day 3 opened without the done player');
  await report(ps[1], 2);
  assert.equal(ps[1].c.of('ack').pop().re, 'rp' + rid, 'late report of a done player is acked and ignored');
  assert.deepEqual(host.c.of('war_day').pop().room.war.done, [ps[1].playerId]);
});

test('05 a second report of the same night (died after dawn) merges on top', async () => {
  const { host, ps } = await warOn(1);
  await report(ps[0], 1, {}, { 1: { hp: 50 }, 2: { hp: 70 } });
  await report(ps[0], 1, { done: true }, { 1: { alive: false } });
  await report(host, 1);
  const r = host.c.of('war_day').pop().reports[1].find(x => x.pid === ps[0].playerId).report;
  assert.deepEqual(r.pairs, { 1: { hp: 50, alive: false }, 2: { hp: 70 } });
  assert.equal(r.me.done, true);
});

test('06 the world: host only, relayed to the others, kept for war_sync', async () => {
  const { host, ps } = await warOn(2);
  const world = { pairs: [{ i: 1, alive: false }], humans: [], notices: ['Notice from the overseer: a pair is out'] };
  await ps[0].c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world, id: 'x' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'war_world', day: 2, kind: 'n', world, id: 'x2' });
  assert.equal(host.c.last().code, 'bad_field', 'day 2 is not open');
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'q', world, id: 'x3' });
  assert.equal(host.c.last().code, 'bad_field');
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world, id: 'w1' });
  assert.equal(host.c.of('ack').pop().re, 'w1');
  assert.equal(host.c.of('war_world').length, 0, 'not echoed to the host');
  for (const p of ps) { const m = p.c.of('war_world').pop(); assert.equal(m.key, '1'); assert.deepEqual(m.world, world); }
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'f', world, id: 'w2' });
  assert.equal(ps[0].c.of('war_world').pop().key, 'F1');
  await ps[1].c.say({ v: 1, t: 'war_sync', id: 'y' });
  const st = ps[1].c.of('war_state').pop();
  assert.equal(st.day, 1); assert.deepEqual(Object.keys(st.worlds).sort(), ['1', 'F1']); assert.equal(st.roster.humans.length, 3);
  assert.equal(st.reports, undefined);
});

test('07 big war messages pass (16 KB), other messages stay at 4 KB', async () => {
  const { host, ps } = await warOn(1);
  const notices = Array.from({ length: 12 }, () => '감'.repeat(400));
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: { pairs: [], humans: [], notices }, id: 'big' });
  assert.equal(host.c.of('ack').pop().re, 'big');
  assert.equal(ps[0].c.of('war_world').pop().world.notices.length, 12);
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: { pairs: [], pad: 'x'.repeat(17000) }, id: 'huge' });
  assert.equal(host.c.of('error').pop().code, 'too_big');
  await ps[0].c.say({ v: 1, t: 'life_progress', age: 1, year: 2, id: 'pad', pad: 'x'.repeat(5000) });
  assert.equal(ps[0].c.of('error').pop().code, 'too_big', 'a non-war message hiding "t":"war_" in its padding is still too big');
});

test('08 leaving · kick during the war move the clock', async () => {
  const { host, ps } = await warOn(2);
  await report(host, 1); await report(ps[0], 1);
  await ps[1].c.say({ v: 1, t: 'leave', id: 'bye' });
  assert.equal(host.c.of('war_day').pop().day, 2, 'the one everybody waited for left');
  await report(host, 2);
  await host.c.say({ v: 1, t: 'kick', playerId: ps[0].playerId, id: 'k' });
  assert.equal(host.c.of('war_day').pop().day, 3);
});

test('09 war_cfg (host): clamped · shared; war_sync gives the host the stored reports', async () => {
  const { host, ps } = await warOn(1);
  await ps[0].c.say({ v: 1, t: 'war_cfg', speed: 2, timer: 10, id: 'c0' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'war_cfg', speed: 99, timer: 1, id: 'c1' });
  assert.deepEqual(ps[0].c.of('war_cfg').pop().cfg, { speed: 8, timer: 5 });
  await report(ps[0], 1, {}, { 3: { alive: false } });
  await host.c.say({ v: 1, t: 'war_sync', id: 'y' });
  const st = host.c.of('war_state').pop();
  assert.deepEqual(st.cfg, { speed: 8, timer: 5 });
  assert.deepEqual(st.reports['1'].map(x => x.pid), [ps[0].playerId]);
});

test('10 war state survives a DO restart (clock · reports · worlds)', async () => {
  const { w, host, ps, rid: roomId } = await warOn(1);
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: { pairs: [{ i: 2, alive: false }] }, id: 'w' });
  await report(ps[0], 1, {}, { 1: { hp: 3 } });
  w.obj(roomId).restart(); await w.rt.idle();
  const h2 = await w.connect(roomId, host.token);
  await h2.say({ v: 1, t: 'war_sync', id: 'y' });
  const st = h2.of('war_state').pop();
  assert.equal(st.day, 1); assert.deepEqual(st.worlds['1'].pairs, [{ i: 2, alive: false }]);
  assert.equal(st.reports['1'][0].report.pairs['1'].hp, 3);
  await h2.say({ v: 1, t: 'war_report', day: 1, report: { me: { alive: true } }, id: 'hr' });
  assert.equal(h2.of('war_day').pop().day, 2, 'the clock continues after the restart');
});

test('11 old reports and worlds are pruned from storage', async () => {
  const { w, host, ps, rid: roomId } = await warOn(1);
  for (let d = 1; d <= 8; d++) {
    await host.c.say({ v: 1, t: 'war_world', day: d, kind: 'n', world: { pairs: [] }, id: 'w' + d });
    await report(host, d); await report(ps[0], d);
  }
  assert.equal(host.c.of('war_day').pop().day, 9);
  const keys = [...w.obj(roomId).store.keys()].filter(k => k.startsWith('war:')).sort();
  assert.ok(!keys.includes('war:r:1') && !keys.includes('war:w:1'), 'old days gone: ' + keys);
  assert.ok(keys.includes('war:r:8') && keys.includes('war:w:8') && keys.includes('war:roster'));
  assert.ok(keys.length <= 1 + 2 * 3 + 1, 'bounded: ' + keys);
});

const put = (p, day, slot, val, as = '') => p.c.say({ v: 1, t: 'war_put', day, slot, val, as, id: 'pt' + ++rid });

test('12 war_put: first write wins, relayed to the others, kept for war_sync', async () => {
  const { host, ps } = await warOn(2);
  await put(ps[0], 1, 'i', { mode: 'raid', target: host.playerId, alive: true });
  const a = ps[0].c.of('ack').pop(); assert.deepEqual(a.val, { mode: 'raid', target: host.playerId, alive: true });
  for (const p of [host, ps[1]]) { const m = p.c.of('war_put').pop(); assert.equal(m.pid, ps[0].playerId); assert.equal(m.slot, 'i'); assert.equal(m.day, 1); }
  assert.equal(ps[0].c.of('war_put').length, 0, 'not echoed to the writer');
  await put(ps[0], 1, 'i', { mode: 'hide', alive: true });
  const d = ps[0].c.of('ack').pop(); assert.equal(d.dup, true); assert.equal(d.val.mode, 'raid', 'the first value comes back');
  assert.equal(host.c.of('war_put').length, 1, 'a refused rewrite is not relayed');
  await put(ps[1], 2, 'i', 'x'); assert.equal(ps[1].c.last().code, 'bad_field', 'day 2 is not open');
  await put(ps[1], 1, 'bad slot!', 'x'); assert.equal(ps[1].c.last().code, 'bad_field');
  await put(ps[1], 1, 'c:1.1', { pad: 'x'.repeat(2100) }); assert.equal(ps[1].c.last().code, 'bad_field', 'one value stays small');
  await ps[1].c.say({ v: 1, t: 'war_put', day: 1, slot: 'i', val: 3, as: '', id: 'num' }); assert.equal(ps[1].c.last().code, 'bad_field', 'a value is a string or an object');
  await put(host, 1, 'c:1.1', { hero: 'medusa', hp: 80 });
  await ps[1].c.say({ v: 1, t: 'war_sync', id: 'y' });
  const st = ps[1].c.of('war_state').pop();
  assert.equal(st.boards['1'].i[ps[0].playerId].mode, 'raid'); assert.equal(st.boards['1']['c:1.1'][host.playerId].hp, 80);
  assert.equal(JSON.stringify(st.boards).includes('"t"'), false, 'write times stay on the server');
});

test("13 filling an absent player's slot: 'auto' after the time limit, 'down' for players out of the war", async () => {
  const { w, host, ps } = await warOn(2);
  const slot = 'm:1.1:1';
  await put(host, 1, slot, 'auto', ps[0].playerId);
  assert.equal(host.c.last().code, 'too_early', 'the writer has no value of its own there');
  await put(host, 1, slot, 'atk');
  await put(host, 1, slot, 'auto', ps[0].playerId);
  assert.equal(host.c.last().code, 'too_early', 'right after: still too early');
  await w.advance(10e3);
  await put(host, 1, slot, 'auto', ps[0].playerId);
  assert.equal(host.c.last().code, 'too_early', 'timer 15 s + 8 s not over yet');
  await w.advance(14e3);
  await put(host, 1, slot, 'np', ps[0].playerId);
  assert.equal(host.c.last().code, 'too_early', "only the value 'auto'");
  await put(host, 1, slot, 'auto', ps[0].playerId);
  assert.equal(host.c.of('ack').pop().val, 'auto');
  assert.equal(ps[0].c.of('war_put').pop().pid, ps[0].playerId);
  await put(ps[0], 1, slot, 'np');
  assert.equal(ps[0].c.of('ack').pop().val, 'auto', 'the late player gets the filled value back');
  // 'down': only for a player already out of the war, at once
  await put(ps[1], 1, 'c:F1.1.0', 'down', host.playerId);
  assert.equal(ps[1].c.last().code, 'too_early', 'the host is still in the war');
  await put(ps[1], 1, 'c:F1.1.0', 'down');
  assert.equal(ps[1].c.last().code, 'bad_field', "nobody writes 'down' for themselves");
  await report(ps[0], 1, { done: true });
  await put(ps[1], 1, 'c:F1.1.0', 'down', ps[0].playerId);
  assert.equal(ps[1].c.of('ack').pop().val, 'down');
  await put(ps[1], 1, 'c:x', 'auto', 'p_AAAAAAAAAAAAAAAA');
  assert.equal(ps[1].c.last().code, 'bad_field', 'not a player of this war');
});

test('14 the first world of a night wins (a replayed host night gets it back)', async () => {
  const { host, ps } = await warOn(1);
  const w1 = { pairs: [{ i: 1, alive: false }], pvp: [{ key: '1.1', a: host.playerId, b: ps[0].playerId, seed: 7 }] };
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: w1, id: 'a' });
  await host.c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: { pairs: [] }, id: 'b' });
  const a = host.c.of('ack').pop(); assert.equal(a.dup, true); assert.deepEqual(a.world, w1);
  assert.equal(ps[0].c.of('war_world').length, 1, 'the second one is not relayed');
  await ps[0].c.say({ v: 1, t: 'war_sync', id: 'y' });
  assert.deepEqual(ps[0].c.of('war_state').pop().worlds['1'], w1);
});

test('15 boards survive a DO restart and are pruned with the old days', async () => {
  const { w, host, ps, rid: roomId } = await warOn(1);
  await put(ps[0], 1, 'i', { mode: 'scout', alive: true });
  w.obj(roomId).restart(); await w.rt.idle();
  const h2 = await w.connect(roomId, host.token);
  await h2.say({ v: 1, t: 'war_sync', id: 'y' });
  assert.equal(h2.of('war_state').pop().boards['1'].i[ps[0].playerId].mode, 'scout');
  const p2 = await w.connect(roomId, ps[0].token);
  await p2.say({ v: 1, t: 'war_put', day: 1, slot: 'i', val: { mode: 'hide' }, as: '', id: 'again' });
  assert.equal(p2.of('ack').pop().val.mode, 'scout', 'first write still wins after the restart');
  for (let d = 1; d <= 8; d++) {
    await h2.say({ v: 1, t: 'war_put', day: d, slot: 'i', val: { mode: 'other' }, as: '', id: 'hp' + d });
    await h2.say({ v: 1, t: 'war_report', day: d, report: { me: { alive: true } }, id: 'hr' + d });
    await p2.say({ v: 1, t: 'war_report', day: d, report: { me: { alive: true } }, id: 'pr' + d });
  }
  const keys = [...w.obj(roomId).store.keys()].filter(k => k.startsWith('war:b:'));
  assert.ok(!keys.includes('war:b:1') && keys.includes('war:b:8') && keys.length <= 4, 'boards bounded: ' + keys);
});

test('16 a host who stays gone hands the room to the next connected player, who then gets the reports', async () => {
  const { w, host, ps } = await warOn(2);
  await report(ps[1], 1, { done: true, alive: false });   // done players are picked last
  host.c.close(); await w.rt.idle();
  await w.advance(20e3);
  assert.equal(ps[0].c.of('host_changed').length, 0, 'a short drop keeps the host');
  await w.advance(30e3);
  const hc = ps[0].c.of('host_changed');
  assert.equal(hc.length, 1); assert.equal(hc[0].playerId, ps[0].playerId, 'the lowest seat still in the war'); assert.equal(hc[0].from, host.playerId);
  assert.equal(hc[0].room.hostId, ps[0].playerId);
  await report(ps[0], 1);
  await ps[0].c.say({ v: 1, t: 'war_world', day: 1, kind: 'n', world: { pairs: [], humans: [], notices: [] }, id: 'nw' });
  assert.equal(ps[0].c.last().t, 'ack', 'the new host can send the world');
  await ps[0].c.say({ v: 1, t: 'war_sync', id: 'sy' });
  assert.ok(ps[0].c.of('war_state').pop().reports, 'the new host gets the reports');
  const c2 = await w.connect(host.rid, host.token);
  assert.equal(c2.of('welcome')[0].you.host, false, 'the old host comes back as a player');
  await w.advance(60e3);
  assert.equal(ps[0].c.of('host_changed').length, 1, 'no second move while the new host is here');
});

test('17 the host hands the role over by hand · a host who leaves mid-war passes it on', async () => {
  const { w, host, ps } = await warOn(2);
  await ps[0].c.say({ v: 1, t: 'host_give', playerId: ps[1].playerId, id: 'g0' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'host_give', playerId: 'nobody', id: 'g1' });
  assert.equal(host.c.last().code, 'bad_player');
  await host.c.say({ v: 1, t: 'host_give', playerId: ps[1].playerId, id: 'g2' });
  const g = ps[0].c.of('host_changed').pop();
  assert.equal(g.playerId, ps[1].playerId); assert.equal(g.reason, 'given'); assert.equal(g.room.hostId, ps[1].playerId);
  await ps[1].c.say({ v: 1, t: 'leave', id: 'l1' });
  const h2 = ps[0].c.of('host_changed').pop();
  assert.equal(h2.reason, 'host_left'); assert.ok([host.playerId, ps[0].playerId].includes(h2.playerId));
  assert.ok(ps[0].c.of('player_left').some(m => m.playerId === ps[1].playerId), 'the old host is gone from the room');
  assert.equal(ps[0].c.of('player_left').pop().room.hostId, h2.playerId);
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
  console.log(`\nM4 server: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
