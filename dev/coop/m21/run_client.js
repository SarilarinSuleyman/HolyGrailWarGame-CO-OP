// co-op M2.1: tests the rules of the lobby client (public/coop/lobby-core.js) with fake sockets (no server, also runs on Node 18).
//   node dev/coop/m21/run_client.js      — PASS/FAIL, exit 1 on failure
// Tests that actually talk to the server are in run_real.js (wrangler dev).
'use strict';
const assert = require('assert/strict');
const path = require('path');
const L = require(path.resolve(__dirname, '../../../public/coop/lobby-core.js'));

// Manually driven clock · sockets
function world() {
  const w = { t: 0, timers: [], socks: [], posts: [] };
  w.setTimeout = (f, ms) => { const id = { f, at: w.t + ms }; w.timers.push(id); return id; };
  w.clearTimeout = id => { w.timers = w.timers.filter(x => x !== id); };
  w.setInterval = () => ({}); w.clearInterval = () => {};
  w.tick = async ms => { w.t += ms; for (;;) { const due = w.timers.filter(x => x.at <= w.t).sort((a, b) => a.at - b.at)[0]; if (!due) break; w.timers = w.timers.filter(x => x !== due); due.f(); } await new Promise(r => setImmediate(r)); };
  class WS { constructor(url) { this.url = url; this.sent = []; w.socks.push(this); } send(s) { this.sent.push(JSON.parse(s)); } close() {} }
  w.WS = WS;
  w.last = () => w.socks[w.socks.length - 1];
  w.srv = (s, m) => s.onmessage({ data: JSON.stringify({ v: 1, seq: m.seq || 1, ...m }) });
  w.reply = { ok: true, j: { ok: true, v: 1, t: 'room_created', code: 'ABCD2345', rid: 'R'.repeat(43), playerId: 'p_x', seat: 0, host: true, token: 'T'.repeat(43) } };
  w.fetch = async (u, init) => { w.posts.push({ u, body: JSON.parse(init.body) }); const r = w.reply; return { status: r.status || 200, json: async () => r.j }; };
  const m = new Map(); w.storage = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m };
  w.client = () => L.createClient({ base: 'http://h.test', WebSocket: WS, fetch: w.fetch, storage: w.storage, setTimeout: w.setTimeout, clearTimeout: w.clearTimeout, setInterval: w.setInterval, clearInterval: w.clearInterval, now: () => w.t });
  return w;
}
const room = (players, hostId = 'p_x') => ({ code: 'ABCD2345', status: 'open', max: 7, hostId, players });
const P = (id, seat, status = 'connected', name = id) => ({ playerId: id, seat, name, host: seat === 0, status });

const T = [];
const test = (n, f) => T.push([n, f]);

test('C01 code/name helpers mirror server rules', () => {
  assert.equal(L.normCode(' abcd-2345 '), 'ABCD2345'); assert.equal(L.codeOk('abcd2345'), true);
  for (const bad of ['ABCD234', 'ABCD23450', 'OOOO1111', '', null]) assert.equal(L.codeOk(bad), false);
  assert.equal(L.nameOk('세이버'), true); assert.equal(L.nameOk(''), false); assert.equal(L.nameOk('<b>'), false); assert.equal(L.nameOk('x'.repeat(21)), false);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(L.retryDelay), [1000, 2000, 4000, 8000, 10000, 10000, 10000]);
});

test('C02 create: real endpoint, token only in sessionStorage, hello with that token', async () => {
  const w = world(), c = w.client();
  assert.equal((await c.create('  세이버  ')).ok, true);
  assert.deepEqual(w.posts[0], { u: 'http://h.test/api/coop/rooms', body: { v: 1, name: '세이버' } });
  const s = JSON.parse(w.storage.getItem(L.SESSION_KEY));
  assert.equal(s.token, 'T'.repeat(43));
  assert.ok(!JSON.stringify(c.state).includes('T'.repeat(43)), 'token not in UI state');
  const ws = w.last();
  assert.equal(ws.url, 'ws://h.test/api/coop/ws?rid=' + 'R'.repeat(43));
  assert.ok(!ws.url.includes('T'.repeat(10)), 'token not in URL');
  ws.onopen();
  assert.deepEqual(Object.keys(ws.sent[0]).sort(), ['id', 't', 'token', 'v']);
  assert.equal(ws.sent[0].token, 'T'.repeat(43));
  w.srv(ws, { t: 'welcome', you: { playerId: 'p_x', seat: 0, host: true }, room: room([P('p_x', 0)]) });
  assert.equal(c.state.phase, 'open'); assert.equal(c.state.you.host, true); assert.equal(c.connected(), 1);
});

test('C03 identity comes only from the server (welcome + room snapshot)', async () => {
  const w = world(); w.reply = { ok: true, j: { ...w.reply.j, t: 'joined', seat: 3, host: false, playerId: 'p_me' } };
  const c = w.client();
  await c.join('abcd2345', 'Me');
  assert.deepEqual(w.posts[0].body, { v: 1, code: 'ABCD2345', name: 'Me' }); // Seat · host · id are not sent
  const ws = w.last(); ws.onopen();
  w.srv(ws, { t: 'welcome', you: { playerId: 'p_me', seat: 3, host: false }, room: room([P('p_x', 0), P('p_me', 3)]) });
  assert.equal(c.state.you.host, false);
  // Room view is the server snapshot as is; event names come from the snapshot (for someone who left, from the previous snapshot)
  w.srv(ws, { t: 'player_joined', seq: 2, playerId: 'p_z', seat: 1, room: room([P('p_x', 0), P('p_z', 1, 'reserved', 'Zed'), P('p_me', 3)]) });
  w.srv(ws, { t: 'player_left', seq: 3, playerId: 'p_z', seat: 1, reason: 'left', room: room([P('p_x', 0), P('p_me', 3)]) });
  assert.deepEqual(c.state.events.map(e => [e.t, e.name]), [['player_joined', 'Zed'], ['player_left', 'Zed']]);
  assert.equal(c.state.room.players.length, 2); assert.equal(c.state.seq, 3);
  // Other versions · garbled text are ignored
  ws.onmessage({ data: '{"v":2,"t":"room_closed"}' }); ws.onmessage({ data: 'garbage' });
  assert.equal(c.state.phase, 'open');
  // leave/close requests carry only v · t · id
  c.close(); c.leave();
  assert.deepEqual(ws.sent.slice(1).map(m => Object.keys(m).sort().join()), ['id,t,v', 'id,t,v']);
  w.srv(ws, { t: 'error', code: 'forbidden' });
  assert.equal(c.state.notice.code, 'forbidden'); assert.equal(c.state.phase, 'open');
});

test('C04 drop → retries with backoff → reconnect; gives up after MAX_TRIES', async () => {
  const w = world(), c = w.client();
  await c.create('H'); let ws = w.last(); ws.onopen(); w.srv(ws, { t: 'welcome', you: { playerId: 'p_x', seat: 0, host: true }, room: room([P('p_x', 0)]) });
  ws.onclose({ code: 1006 });
  assert.equal(c.state.phase, 'reconnecting'); assert.equal(w.socks.length, 1);
  await w.tick(999); assert.equal(w.socks.length, 1);
  await w.tick(1); assert.equal(w.socks.length, 2);
  ws = w.last(); ws.onopen(); assert.equal(ws.sent[0].t, 'hello');
  w.srv(ws, { t: 'welcome', you: { playerId: 'p_x', seat: 0, host: true }, room: room([P('p_x', 0)]) });
  assert.equal(c.state.phase, 'open'); assert.equal(c.state.tries, 0);
  // Consecutive failures (upgrade rejected: including implementations that send only error and no close)
  ws.onclose({ code: 1006 });
  for (let i = 0; i < L.MAX_TRIES + 2; i++) { await w.tick(10000); const s = w.last(); if (s.onerror && !s.failed) { s.failed = true; s.onerror(); } await w.tick(1000); }
  assert.equal(c.state.phase, 'lost');
  const n = w.socks.length; await w.tick(60000); assert.equal(w.socks.length, n, 'no more retries after lost');
  c.retry(); assert.equal(w.socks.length, n + 1);
});

test('C05 final close codes end the session; replaced does not ping-pong', async () => {
  for (const [code, reason] of [[4000, 'left'], [4002, 'room_closed:'], [4003, 'bad_token'], [4010, 'not_member']]) {
    const w = world(), c = w.client();
    await c.create('H'); const ws = w.last(); ws.onopen();
    w.srv(ws, { t: 'welcome', you: { playerId: 'p_x', seat: 0, host: true }, room: room([P('p_x', 0)]) });
    ws.onclose({ code });
    assert.equal(c.state.phase, 'ended', String(code)); assert.equal(c.state.endReason, reason);
    assert.equal(w.storage.getItem(L.SESSION_KEY), null);
    await w.tick(60000); assert.equal(w.socks.length, 1, 'no retry after ' + code);
  }
  const w = world(), c = w.client();
  await c.create('H'); const ws = w.last(); ws.onopen();
  w.srv(ws, { t: 'welcome', you: { playerId: 'p_x', seat: 0, host: true }, room: room([P('p_x', 0)]) });
  w.srv(ws, { t: 'error', code: 'replaced' }); ws.onclose({ code: 4001 });
  assert.equal(c.state.phase, 'replaced'); await w.tick(60000); assert.equal(w.socks.length, 1);
  assert.ok(w.storage.getItem(L.SESSION_KEY), 'session kept so this tab can take the seat back');
  // room_closed message
  const w2 = world(), c2 = w2.client();
  await c2.create('H'); const s2 = w2.last(); s2.onopen();
  w2.srv(s2, { t: 'room_closed', reason: 'host_closed', room: { ...room([]), status: 'closed' } }); s2.onclose({ code: 4002 });
  assert.equal(c2.state.endReason, 'room_closed:host_closed');
});

test('C06 page refresh resumes from sessionStorage; HTTP errors surface', async () => {
  const w = world(), c = w.client();
  await c.create('H');
  const c2 = w.client(); // New page, same tab storage
  assert.equal(c2.resume(), true); assert.equal(c2.state.session.code, 'ABCD2345');
  assert.equal(w.last().url.endsWith('R'.repeat(43)), true);
  const w3 = world(); assert.equal(w3.client().resume(), false);
  w3.storage.setItem(L.SESSION_KEY, '{"v":1,"rid":5}'); assert.equal(w3.client().resume(), false, 'malformed session ignored');
  for (const [status, error] of [[404, 'no_room'], [409, 'room_full'], [410, 'room_closed'], [429, 'slow_down']]) {
    const w4 = world(); w4.reply = { status, j: { ok: false, v: 1, error } };
    const c4 = w4.client(); const r = await c4.join('ABCD2345', 'x');
    assert.equal(r.error, error); assert.equal(c4.state.notice.code, error); assert.equal(c4.state.phase, 'idle'); assert.equal(w4.socks.length, 0);
  }
  const w5 = world(); w5.fetch = async () => { throw new Error('offline'); };
  const c5 = L.createClient({ base: '', WebSocket: w5.WS, fetch: w5.fetch, storage: w5.storage });
  assert.equal((await c5.create('x')).error, 'network');
  const c6 = w.client(); assert.equal((await c6.join('nope', 'x')).error, 'bad_code'); assert.equal((await c6.create('')).error, 'bad_name');
});

(async () => {
  let fail = 0;
  for (const [n, f] of T) {
    try { await f(); console.log('PASS  ' + n); } catch (e) { fail++; console.log('FAIL  ' + n + '\n      ' + String(e.stack || e).split('\n').slice(0, 5).join('\n      ')); }
  }
  console.log(`\nM2.1 client: ${T.length - fail}/${T.length} passed`);
  process.exit(fail ? 1 : 0);
})();
