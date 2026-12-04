// co-op M5 room server: the shared post-war life (epi_ready · epi_report · epi_choice · epi_cfg · epi_sync), on the M2 fake runtime.
//   node dev/coop/m5/server.js            all tests
//   node dev/coop/m5/server.js --selftest plants bugs in a copy of src/coop/epi.js; every one must be caught
'use strict';
const assert = require('assert/strict');
const { spawnSync } = require('child_process');
const { boot, cleanup } = require('../m2/harness');

const F = 'src/coop/epi.js';
const MUTANTS = [
  ['clock ignores missing reports', '!live.every(k => (x.got[k] | 0) >= x.year)', 'false', F],
  ['done players still hold the clock', ' && !(r.epi && r.epi.done[k])', '', F],
  ['war dead join the clock', '!warDead(r, k) && ', '', F],
  ['epilogue opens before everyone is ready', 'if (live.every(k => x.ready[k])) {', 'if (live.some(k => x.ready[k])) {', F],
  ['epi_ready accepted mid-war', "(r.phase === 'war' && r.war && r.war.done[pid])", "r.phase === 'war'", F],
  ['report ahead of the clock', 'y < 1 || y > x.year ||', 'y < 1 ||', F],
  ['non-host can set the pace', "if (epiHost(r) !== pid) return err('forbidden');", '', F],
  ['choice: last write wins', "if (C[who] !== undefined) return R.send(ws, { t: 'ack', re: m.id, dup: true, val: C[who] });", '', F],
  ['fill without waiting', 'R.now() - T[pid] < (x.cfg.timer + 8) * 1000', 'false', F],
  ['two meetings for one player', 'if (!used.has(a) && !used.has(b) && rnd() < MEET_P)', 'if (rnd() < MEET_P)', F],
  ['meetings never pruned', '      prune(x);\n', '', F],
  ['host stays host after dying', 'if (live.includes(r.hostId)) return r.hostId;', 'return r.hostId;', F],
];
if (process.argv.includes('--selftest')) {
  let missed = 0;
  for (const [name, from, to, file] of MUTANTS) {
    const r = spawnSync(process.execPath, [__filename], { encoding: 'utf8', env: { ...process.env, M2_MUTANT: JSON.stringify([from, to, file]) } });
    const out = (r.stdout || '') + (r.stderr || '');
    const fails = out.split('\n').filter(l => l.startsWith('FAIL')).map(l => l.slice(6).trim());
    const ok = r.status === 1 && fails.length > 0 && !/mutant target not found|RUNNER ERROR/.test(out);
    if (!ok) missed++;
    console.log(`${ok ? 'CAUGHT' : 'MISSED'}  ${name}${ok ? '  ← ' + fails.join(', ') : '\n' + out.split('\n').slice(-6).join('\n')}`);
  }
  console.log(`\nM5 server selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
  process.exit(missed ? 1 : 0);
}

const T = [];
const test = (name, fn) => T.push({ name, fn });
const entry = (cls, hero, name) => ({ v: 1, cls, hero, name, sex: 'f', age: 20, year: 2020, birthYear: 2000, city: '서울', origin: 'normal', circuit: 30, st: { mana: 10 }, wealth: 40, seal: 2, relic: null, trust: 50, fit: 60 });
const PICKS = [['rider', 'medusa'], ['sword', 'artoria'], ['caster', 'medea'], ['bow', 'emiya']];
const npcs = (skip = []) => [['lance', 'cu'], ['shadow', 'hassan'], ['berserk', 'heracles'], ['bow', 'emiya']].filter(x => !skip.includes(x[0])).map(([cls, hero], k) => ({ i: k + 1, cls, hero, alive: true, master: true, hp: 100 }));
let rid = 0;
// A room of n+1 players in the shared war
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
const warEnd = (p, dead) => p.c.say({ v: 1, t: 'war_report', day: 1, report: { me: { alive: !dead, dead: !!dead, done: true }, pairs: {} }, id: 'we' + ++rid });
const ready = (p, alive = true) => p.c.say({ v: 1, t: 'epi_ready', entry: { name: 'M', age: 30, year: 2021, hero: 'medusa', keep: 'none', alive }, id: 'er' + ++rid });
const rep = (p, year, me = {}) => p.c.say({ v: 1, t: 'epi_report', year, report: { me: { alive: true, age: 30 + year, keep: 'none', ...me } }, id: 'ep' + ++rid });
const choose = (p, year, meet, i, as = '') => p.c.say({ v: 1, t: 'epi_choice', year, meet, i, as, id: 'ec' + ++rid });
// Everyone out of the war (dead: indexes that died in it) and every survivor ready: the epilogue is open
async function epiOn(n, dead = []) {
  const x = await warOn(n);
  for (let i = 0; i < x.all.length; i++) await warEnd(x.all[i], dead.includes(i));
  for (let i = 0; i < x.all.length; i++) if (!dead.includes(i)) await ready(x.all[i]);
  return x;
}
const year = c => { const s = c.of('epi_started'), y = c.of('epi_year'); return y.length ? y[y.length - 1].year : s.length ? s[0].year : 0; };
// Move the clock until year y holds a meeting (2 players: 30% a year)
async function untilMeet(x, ps) {
  for (let y = year(x.host.c); y < 70; y++) {
    const L = y === 1 ? x.host.c.of('epi_started')[0].meets : x.host.c.of('epi_year').find(m => m.year === y).meets;
    if (L.length) return { y, L };
    for (const p of ps) await rep(p, y);
  }
  throw new Error('no meeting in 70 years');
}

test('01 epi_ready: only after my last war report; the epilogue opens when every survivor is ready', async () => {
  const { host, ps } = await warOn(1);
  await ready(host);
  assert.equal(host.c.last().code, 'wrong_phase', 'still in the war');
  await warEnd(host);
  await ready(host);
  assert.equal(host.c.of('ack').pop().re, 'er' + rid, 'out of the war: accepted while the others still fight');
  assert.equal(host.c.of('epi_started').length, 0);
  await warEnd(ps[0]);
  assert.equal(host.c.of('epi_started').length, 0, 'the other player is not ready yet');
  await ready(ps[0], 'x');
  await ready(ps[0]);
  for (const p of [host, ps[0]]) { const m = p.c.of('epi_started'); assert.equal(m.length, 1); assert.equal(m[0].year, 1); assert.deepEqual(m[0].cfg, { speed: 1, timer: 15 }); }
  await ps[0].c.say({ v: 1, t: 'epi_ready', entry: { hero: 'Bad Hero' }, id: 'bad' });
  assert.equal(ps[0].c.last().code, 'bad_entry');
});

test('02 players dead in the war never join the clock', async () => {
  const { host, ps } = await epiOn(2, [1]);
  assert.equal(host.c.of('epi_started').length, 1, 'opened without the dead player');
  await rep(host, 1); await rep(ps[1], 1);
  assert.equal(year(host.c), 2);
  const s = host.c.of('epi_year').pop().meets;
  for (const m of s) assert.ok(!m.includes(ps[0].playerId), 'the dead player is in no meeting');
  await ready(ps[0], false);
  await rep(host, 2); await rep(ps[1], 2);
  assert.equal(year(host.c), 3, 'a late epi_ready from the dead player changes nothing');
});

test('03 the clock: year Y+1 opens only when everyone on it reported year Y', async () => {
  const { host, ps } = await epiOn(2);
  await rep(host, 1); await rep(ps[0], 1);
  assert.equal(host.c.of('epi_year').length, 0, 'one player has not reported yet');
  await rep(ps[1], 2);
  assert.equal(ps[1].c.last().code, 'bad_field', 'cannot report a year that is not open');
  await rep(ps[1], 1);
  assert.equal(year(host.c), 2); assert.equal(year(ps[1].c), 2);
  await rep(host, 2); await rep(ps[0], 2); await rep(ps[1], 2);
  assert.equal(year(ps[0].c), 3);
});

test('04 a player who died or passed the cap leaves the clock; nobody left → over', async () => {
  const { host, ps } = await epiOn(2);
  await rep(ps[1], 1, { done: true, dead: true, alive: false });
  assert.ok(host.c.of('epi_out').some(m => m.playerId === ps[1].playerId));
  await rep(host, 1); await rep(ps[0], 1);
  assert.equal(year(host.c), 2, 'opened without the dead player');
  await rep(host, 2); await rep(ps[0], 2, { done: true });
  assert.equal(year(host.c), 3);
  await rep(host, 3, { done: true });
  assert.equal(host.c.of('epi_over').length, 1);
  await host.c.say({ v: 1, t: 'epi_sync', id: 'y' });
  assert.equal(host.c.of('epi_state').pop().room.phase, 'over');
});

test('05 a player who leaves the room no longer holds the clock', async () => {
  const { host, ps } = await epiOn(2);
  await rep(host, 1); await rep(ps[0], 1);
  await ps[1].c.say({ v: 1, t: 'leave', id: 'bye' });
  assert.equal(year(host.c), 2);
});

test('06 meetings: at most one per player a year; choices are first-write-wins and only by its two players', async () => {
  const { host, all } = await epiOn(3);
  // over many years nobody is in two meetings in one year
  for (let y = 1; y <= 30; y++) {
    const L = y === 1 ? host.c.of('epi_started')[0].meets : host.c.of('epi_year').find(m => m.year === y).meets;
    const who = L.flatMap(m => [m[0], m[1]]);
    assert.equal(new Set(who).size, who.length, `year ${y}: a player in two meetings`);
    for (const m of L) assert.ok(['rivals', 'allies', 'servants', 'favour'].includes(m[2]));
    for (const p of all) await rep(p, y);
  }
  const x = { host }, M = await untilMeet(x, all), m = M.L[0];
  const a = all.find(p => p.playerId === m[0]), b = all.find(p => p.playerId === m[1]), c = all.find(p => p !== a && p !== b);
  await choose(c, M.y, 0, 1);
  assert.equal(c.c.last().code, 'bad_field', 'not in this meeting');
  await choose(a, M.y, 0, -1);
  assert.equal(a.c.last().code, 'bad_field', 'my own choice is 0..3');
  await choose(a, M.y, 0, 1);
  assert.equal(a.c.of('ack').pop().val, 1);
  assert.ok(b.c.of('epi_choice').some(e => e.pid === a.playerId && e.i === 1 && e.year === M.y));
  await choose(a, M.y, 0, 0);
  const d = a.c.of('ack').pop(); assert.equal(d.dup, true); assert.equal(d.val, 1, 'the first choice stands');
});

test('07 filling an absent partner: at once when they are off the clock, otherwise only after timer + 8 s', async () => {
  const { w, host, ps } = await epiOn(1);
  const all = [host, ps[0]], M = await untilMeet({ host }, all), m = M.L[0];
  const a = all.find(p => p.playerId === m[0]), b = all.find(p => p.playerId === m[1]);
  await choose(a, M.y, 0, -1, b.playerId);
  assert.equal(a.c.last().code, 'too_early', 'I have not chosen myself yet');
  await choose(a, M.y, 0, 0);
  await choose(a, M.y, 0, 1, b.playerId);
  assert.equal(a.c.last().code, 'too_early', 'only -1 (the default) may be filled');
  await choose(a, M.y, 0, -1, b.playerId);
  assert.equal(a.c.last().code, 'too_early', 'the partner is still on the clock and the time is not up');
  await w.advance(24000);
  await choose(a, M.y, 0, -1, b.playerId);
  assert.equal(a.c.of('ack').pop().val, -1, 'filled after timer + 8 s');
  await choose(b, M.y, 0, 1);
  const d = b.c.of('ack').pop(); assert.equal(d.dup, true); assert.equal(d.val, -1, 'the filled choice stands');
});

test('08 a partner who is off the clock can be filled at once', async () => {
  const { host, ps } = await epiOn(1);
  const all = [host, ps[0]], M = await untilMeet({ host }, all), m = M.L[0];
  const a = all.find(p => p.playerId === m[0]), b = all.find(p => p.playerId === m[1]);
  await rep(b, M.y, { done: true, dead: true, alive: false });
  await choose(a, M.y, 0, 0);
  await choose(a, M.y, 0, -1, b.playerId);
  assert.equal(a.c.of('ack').pop().val, -1);
});

test('09 epi_cfg: the epilogue host only; when the host dies the lowest seat on the clock takes over', async () => {
  const { host, ps } = await epiOn(2);
  await ps[0].c.say({ v: 1, t: 'epi_cfg', speed: 4, timer: 30, id: 'x' });
  assert.equal(ps[0].c.last().code, 'forbidden');
  await host.c.say({ v: 1, t: 'epi_cfg', speed: 99, timer: 1, id: 'h' });
  assert.deepEqual(ps[1].c.of('epi_cfg').pop().cfg, { speed: 8, timer: 5 }, 'bounded');
  await rep(host, 1, { done: true, dead: true, alive: false });
  await host.c.say({ v: 1, t: 'epi_cfg', speed: 2, timer: 20, id: 'h2' });
  assert.equal(host.c.last().code, 'forbidden', 'a dead host no longer sets the pace');
  await ps[0].c.say({ v: 1, t: 'epi_cfg', speed: 2, timer: 20, id: 'p' });
  assert.deepEqual(ps[1].c.of('epi_cfg').pop().cfg, { speed: 2, timer: 20 });
  await ps[1].c.say({ v: 1, t: 'epi_sync', id: 'y' });
  assert.equal(ps[1].c.of('epi_state').pop().room.epi.host, ps[0].playerId);
});

test('10 epi_sync after a restart; only the last three years of meetings are kept', async () => {
  const { w, host, ps, rid: roomId } = await epiOn(1);
  for (let y = 1; y <= 8; y++) { await rep(host, y); await rep(ps[0], y); }
  w.obj(roomId).restart(); await w.rt.idle();
  const h2 = await w.connect(roomId, host.token);
  await h2.say({ v: 1, t: 'epi_sync', id: 'y' });
  const s = h2.of('epi_state').pop();
  assert.equal(s.year, 9);
  assert.deepEqual(Object.keys(s.meets).map(Number).sort((a, b) => a - b), [7, 8, 9], 'bounded: ' + Object.keys(s.meets));
  assert.equal(s.room.phase, 'epi');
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
  console.log(`\nM5 server: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
