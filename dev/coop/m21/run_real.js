// co-op M2.1: tests the room server + lobby client (public/coop/lobby-core.js) on the real local Cloudflare runtime (wrangler dev → workerd).
//   node dev/coop/m21/run_real.js            # starts wrangler dev with a temporary state folder · free port and stops it after the tests
//   node dev/coop/m21/run_real.js --long     # + reserved seat expiry (120 s alarm)
//   node dev/coop/m21/run_real.js --url http://127.0.0.1:8787   # against an already running server (restart tests are skipped)
// Does not connect to a Cloudflare account (local mode, telemetry off). Does not deploy.
// Requires Node 22.12 or later (wrangler 4). If the current Node is older, re-runs with the Node 22 found by dev/coop/node22.js.
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const { node22 } = require('../node22');

if (+process.versions.node.split('.')[0] < 22) {
  const n = node22();
  if (!n) { console.log('FAIL  setup: Node >= 22.12 not found (see dev/coop/README.md, M2.1)'); process.exit(1); }
  const r = spawnSync(n, [__filename, ...process.argv.slice(2)], { stdio: 'inherit' });
  process.exit(r.status == null ? 1 : r.status);
}

const Lobby = require(path.join(ROOT, 'public/coop/lobby-core.js'));
const ARGS = process.argv.slice(2);
const LONG = ARGS.includes('--long');
const URL_ARG = (ARGS.find(a => a.startsWith('--url=')) || '').slice(6) || (ARGS.includes('--url') ? ARGS[ARGS.indexOf('--url') + 1] : '');
let BASE = URL_ARG.replace(/\/$/, '');
const STATE = fs.mkdtempSync(path.join(os.tmpdir(), 'cupnight-wrangler-'));
let wr = null, wrLog = '';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, what = 'condition') {
  const t0 = Date.now();
  for (;;) { let v; try { v = fn(); } catch (e) { v = false; } if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout waiting for ' + what); await sleep(40); }
}
// Look like different 'client addresses' (the local runtime passes cf-connecting-ip through) — so the tests do not hit the rate limit (20 per minute)
let ipN = 0; const nextIp = () => `10.77.${(++ipN >> 8) & 255}.${ipN & 255}`;

// ---- wrangler dev
async function startWrangler(port) {
  const n = process.execPath; // Already Node 22
  const bin = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  if (!fs.existsSync(bin)) throw new Error('wrangler not installed: run "npm install" with Node 22 (see dev/coop/README.md)');
  wrLog = '';
  wr = spawn(n, [bin, 'dev', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', STATE, '--show-interactive-dev-session=false', '--var', 'COOP_BT_FAST:50'],   // C2: battles 50× faster
    { cwd: ROOT, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  wr.stdout.on('data', d => (wrLog += d)); wr.stderr.on('data', d => (wrLog += d));
  BASE = `http://127.0.0.1:${port}`;
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (e) {}
    if (wr.exitCode != null) throw new Error('wrangler exited:\n' + wrLog.slice(-2000));
    if (Date.now() - t0 > 120e3) throw new Error('wrangler did not start:\n' + wrLog.slice(-2000));
    await sleep(500);
  }
}
async function stopWrangler() {
  if (!wr) return;
  const p = wr; wr = null;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
  else p.kill('SIGTERM');
  await until(() => p.exitCode != null || p.signalCode != null, 15000, 'wrangler exit').catch(() => {});
  await sleep(500);
}

// ---- HTTP
async function post(p, body, ip = nextIp()) {
  const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}
// Only check the HTTP status of the upgrade request (the WebSocket API does not expose the rejection status code)
function upgradeStatus(rid, headers = {}) {
  return new Promise((res, rej) => {
    const u = new URL(BASE + '/api/coop/ws?rid=' + encodeURIComponent(rid));
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers: {
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': crypto.randomBytes(16).toString('base64'), 'cf-connecting-ip': nextIp(), ...headers } });
    req.on('upgrade', (r, sock) => { sock.destroy(); res(r.statusCode); });
    req.on('response', r => { r.resume(); res(r.statusCode); });
    req.on('error', rej);
    req.end();
  });
}

// ---- Recording WebSocket (collects all received text to check that no token leaks)
const ALL = [];
class RecWS extends WebSocket {
  constructor(url) {
    super(url, { headers: { 'cf-connecting-ip': nextIp() } });
    this.got = []; ALL.push(this);
    this.addEventListener('message', e => this.got.push(String(e.data)));
  }
}
// Raw socket: open and hello
async function raw(rid, token) {
  const ws = new RecWS(`${BASE.replace(/^http/, 'ws')}/api/coop/ws?rid=${rid}`);
  ws.closedWith = null;
  ws.addEventListener('close', e => (ws.closedWith = e.code));
  ws.msgs = () => ws.got.map(s => JSON.parse(s));
  ws.of = t => ws.msgs().filter(m => m.t === t);
  await until(() => ws.readyState === 1 || ws.closedWith != null, 8000, 'ws open');
  if (token !== undefined) ws.send(JSON.stringify({ v: 1, t: 'hello', token }));
  return ws;
}
// Lobby client (the real public/coop/lobby-core.js) — one tab = one sessionStorage
function memStorage(init) { const m = new Map(init ? init.m : []); return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const clients = [];
let R16 = null; // R16 → R17: the 7 engines at READY continue into the war
let R17 = null; // co-op M5: R17 → R18: the same engines live on after the war
function tab(storage = memStorage()) {
  const ip = nextIp();
  const c = Lobby.createClient({ base: BASE, WebSocket: RecWS, storage, fetch: (u, init) => fetch(u, { ...init, headers: { ...(init.headers || {}), 'cf-connecting-ip': ip } }) });
  c.storage = storage; clients.push(c);
  return c;
}
const open = c => until(() => c.state.phase === 'open', 10000, 'lobby open');
const seen = (c, n) => until(() => c.connected() === n, 10000, `${n} connected`);
const status = (c, pid) => (c.state.room.players.find(p => p.playerId === pid) || {}).status;

// ---- Tests
const T = [];
const test = (name, fn, opt = {}) => T.push({ name, fn, ...opt });
const assert = require('assert/strict');

test('R01 existing routes and single-player page unchanged', async () => {
  const idx = await fetch(BASE + '/');
  const html = await idx.text();
  const file = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.equal(idx.status, 200);
  assert.equal(crypto.createHash('sha256').update(html).digest('hex'), crypto.createHash('sha256').update(file).digest('hex'), 'served index.html differs from public/index.html');
  assert.ok(html.includes('<script id="sim">'));
  const h = await (await fetch(BASE + '/api/health')).json();
  assert.equal(h.ok, true); assert.equal(h.db, true);
  const nf = await fetch(BASE + '/api/does-not-exist');
  assert.equal(nf.status, 404); assert.deepEqual(await nf.json(), { ok: false, error: 'not_found' });
  assert.equal((await fetch(BASE + '/api/coop')).status, 404);
  assert.equal((await fetch(BASE + '/api/life')).status, 405);
  const lob = await fetch(BASE + '/coop');
  assert.equal(lob.status, 200); assert.ok((await lob.text()).includes('lobby-core.js'));
  const csp = idx.headers.get('content-security-policy') || '';
  assert.ok(csp.includes("connect-src 'self'"), 'CSP header from public/_headers is served');
});

let R = null; // Shared: 7 people in one room
test('R02 host creates a room (lobby client)', async () => {
  const host = tab();
  const r = await host.create('호스트');
  assert.equal(r.ok, true);
  await open(host);
  assert.equal(host.state.you.host, true); assert.equal(host.state.you.seat, 0);
  assert.match(host.state.session.code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
  assert.equal(host.connected(), 1);
  assert.equal(host.state.room.hostId, host.state.you.playerId);
  assert.ok(!('token' in host.state.session), 'token kept out of UI state');
  const s = JSON.parse(host.storage.getItem(Lobby.SESSION_KEY));
  assert.match(s.token, /^[A-Za-z0-9_-]{43}$/);
  R = { host, code: host.state.session.code, rid: host.state.session.rid, ps: [] };
});

test('R03 second and third players join; lists update', async () => {
  for (const name of ['둘째', 'Third']) {
    const c = tab();
    assert.equal((await c.join(R.code.toLowerCase(), name)).ok, true);
    await open(c); R.ps.push(c);
  }
  for (const c of [R.host, ...R.ps]) await seen(c, 3);
  assert.deepEqual(R.ps.map(c => c.state.you.seat), [1, 2]);
  assert.ok(R.ps.every(c => !c.state.you.host));
  const ev = R.host.state.events.map(e => e.t + ':' + e.name);
  for (const e of ['player_joined:둘째', 'player_connected:둘째', 'player_joined:Third', 'player_connected:Third']) assert.ok(ev.includes(e), 'host saw ' + e);
  assert.deepEqual(R.ps[1].state.room.players.map(p => [p.seat, p.name, p.host]), [[0, '호스트', true], [1, '둘째', false], [2, 'Third', false]]);
});

test('R04 seven-player capacity; eighth rejected', async () => {
  for (let i = 4; i <= 7; i++) { const c = tab(); assert.equal((await c.join(R.code, 'P' + i)).ok, true); await open(c); R.ps.push(c); }
  for (const c of [R.host, ...R.ps]) await seen(c, 7);
  assert.deepEqual([R.host, ...R.ps].map(c => c.state.you.seat), [0, 1, 2, 3, 4, 5, 6]);
  const eighth = tab();
  const r = await eighth.join(R.code, '여덟');
  assert.deepEqual(r, { ok: false, error: 'room_full', status: 409 });
  assert.equal(eighth.state.notice.code, 'room_full'); assert.equal(eighth.state.phase, 'idle');
  assert.equal((await post('/api/coop/rooms/join', { v: 1, code: R.code, name: 'x' })).status, 409);
  assert.equal(R.host.state.room.players.length, 7);
});

test('R05 disconnect and reconnect (socket drop + page refresh)', async () => {
  const p = R.ps[0], pid = p.state.you.playerId;
  p._dropSocket(); // When the socket drops, the client reconnects on its own
  await until(() => R.host.state.events.some(e => e.t === 'player_disconnected' && e.playerId === pid), 8000, 'disconnect seen');
  await until(() => R.host.state.events.some(e => e.t === 'player_reconnected' && e.playerId === pid), 10000, 'reconnect seen');
  await open(p);
  assert.equal(p.state.you.playerId, pid); assert.equal(p.state.you.seat, 1);
  // Refresh = new client with the same tab storage; the old page's socket goes away
  const q = R.ps[1], qpid = q.state.you.playerId;
  const st = memStorage(q.storage); // Same sessionStorage
  q._dropSocket(); q.state.phase = 'ended'; // Old page closed (does not reconnect)
  const q2 = tab(st);
  assert.equal(q2.resume(), true);
  await open(q2);
  assert.equal(q2.state.you.playerId, qpid); assert.equal(q2.state.you.seat, 2); assert.equal(q2.state.session.name, 'Third');
  R.ps[1] = q2;
  await seen(R.host, 7);
  assert.equal(status(R.host, qpid), 'connected');
});

test('R06 invalid authentication rejected', async () => {
  const other = tab(); await other.create('다른방'); await open(other);
  const otherTok = JSON.parse(other.storage.getItem(Lobby.SESSION_KEY)).token;
  for (const tok of ['nope', 'A'.repeat(43), otherTok]) {
    const ws = await raw(R.rid, tok);
    await until(() => ws.closedWith != null, 8000, 'closed');
    assert.equal(ws.closedWith, 4003, tok); assert.equal(ws.of('error')[0].code, 'bad_token');
  }
  // Tab with a tampered token: clears the session and finishes
  const st = memStorage(); st.setItem(Lobby.SESSION_KEY, JSON.stringify({ v: 1, rid: R.rid, code: R.code, token: 'B'.repeat(43), name: 'x' }));
  const bad = tab(st);
  bad.resume();
  await until(() => bad.state.phase === 'ended', 8000, 'ended');
  assert.equal(bad.state.endReason, 'bad_token'); assert.equal(st.getItem(Lobby.SESSION_KEY), null);
  // Commands before auth · invalid messages
  const a = await raw(R.rid);
  a.send(JSON.stringify({ v: 1, t: 'close' }));
  await until(() => a.closedWith != null);
  assert.equal(a.closedWith, 4003); assert.equal(a.of('error')[0].code, 'not_authenticated');
  // Other origin · upgrade status
  assert.equal(await upgradeStatus(R.rid, { origin: 'https://evil.example' }), 403);
  assert.equal(await upgradeStatus('A'.repeat(43)), 404);
  assert.equal(await upgradeStatus('bad'), 400);
  assert.equal(R.host.connected(), 7);
  other.close(); await until(() => other.state.phase === 'ended');
});

test('R07 non-host cannot close; host cannot leave; spoofed fields rejected', async () => {
  const p = R.ps[2];
  assert.equal(p.close(), true);
  await until(() => p.state.notice && p.state.notice.code === 'forbidden', 8000, 'forbidden');
  assert.equal(R.host.state.room.status, 'open');
  assert.equal(R.host.leave(), true);
  await until(() => R.host.state.notice && R.host.state.notice.code === 'host_cannot_leave', 8000, 'host_cannot_leave');
  const tok = JSON.parse(p.storage.getItem(Lobby.SESSION_KEY)).token;
  const ws = await raw(R.rid, tok);
  await until(() => ws.of('welcome').length);
  for (const m of [{ v: 1, t: 'close', host: true }, { v: 1, t: 'close', playerId: R.host.state.you.playerId }, { v: 1, t: 'sync', seat: 0 }]) {
    const n = ws.of('error').length;
    ws.send(JSON.stringify(m));
    await until(() => ws.of('error').length > n);
    assert.equal(ws.of('error').pop().code, 'unknown_field');
  }
  assert.equal(R.host.state.room.status, 'open');
  // The new socket with the same token wins, so p (old tab) gets 'replaced'
  await until(() => p.state.phase === 'replaced', 8000, 'replaced');
  assert.equal(R.host.state.events.filter(e => e.t === 'player_disconnected' && e.playerId === p.state.you.playerId).length, 0);
  ws.close(); await until(() => status(R.host, p.state.you.playerId) === 'disconnected', 8000, 'disconnected');
  p.retry(); await open(p);
  await until(() => status(R.host, p.state.you.playerId) === 'connected');
});

test('R08 non-host leaves; seat freed', async () => {
  const p = R.ps[3], pid = p.state.you.playerId, seat = p.state.you.seat;
  assert.equal(p.leave(), true);
  await until(() => p.state.phase === 'ended', 8000, 'ended');
  assert.equal(p.state.endReason, 'left'); assert.equal(p.storage.getItem(Lobby.SESSION_KEY), null);
  await until(() => R.host.state.events.some(e => e.t === 'player_left' && e.playerId === pid && e.reason === 'left'));
  await seen(R.host, 6);
  const n = tab(); await n.join(R.code, '새사람'); await open(n);
  assert.equal(n.state.you.seat, seat);
  R.ps[3] = n;
  await seen(R.host, 7);
});

test('R09 malformed messages', async () => {
  const tok = JSON.parse(R.ps[4].storage.getItem(Lobby.SESSION_KEY)).token;
  const ws = await raw(R.rid, tok);
  await until(() => ws.of('welcome').length);
  const cases = [['nope', 'bad_json'], ['[]', 'bad_message'], [{ v: 2, t: 'sync' }, 'bad_version'], [{ v: 1, t: 'zz' }, 'unknown_type']];
  for (const [m, code] of cases) {
    const n = ws.of('error').length;
    ws.send(typeof m === 'string' ? m : JSON.stringify(m));
    await until(() => ws.of('error').length > n);
    assert.equal(ws.of('error').pop().code, code);
  }
  ws.send('x'.repeat(5000));
  await until(() => ws.closedWith != null, 8000, 'strike close');
  assert.equal(ws.closedWith, 4004);
  await until(() => R.ps[4].state.phase === 'replaced');
  R.ps[4].retry(); await open(R.ps[4]);
  await seen(R.host, 7);
});

test('R10 auth timeout alarm (15 s) on real runtime', async () => {
  const ws = await raw(R.rid);
  await sleep(12000);
  assert.equal(ws.closedWith, null, 'still open at 12 s');
  await until(() => ws.closedWith != null, 15000, 'auth timeout close');
  assert.equal(ws.closedWith, 4008); assert.equal(ws.of('error')[0].code, 'auth_timeout');
}, { slow: true });

test('R11 idle sockets survive (hibernation-eligible) and keep identity', async () => {
  // Leave it with no messages for 15 seconds (the DO may hibernate meanwhile), then talk again
  await sleep(15000);
  for (const c of [R.host, R.ps[0], R.ps[5]]) {
    const n = c.state.seq;
    assert.equal(c.sync(), true);
    await until(() => c.state.room && c.state.seq >= n);
  }
  await until(() => R.host.state.room.players.every(p => p.status === 'connected'), 8000, 'all connected');
  assert.equal(R.host.connected(), 7);
}, { slow: true });

test('R12 persistence across a real workerd restart', async () => {
  if (URL_ARG) return 'skipped (--url)';
  const before = R.host.state.room.players.map(p => [p.seat, p.name, p.host]);
  const seq = R.host.state.seq, port = +new URL(BASE).port;
  await stopWrangler();
  await until(() => [R.host, ...R.ps].every(c => c.state.phase !== 'open'), 15000, 'clients notice restart');
  await startWrangler(port);
  for (const c of [R.host, ...R.ps]) if (c.state.phase === 'lost') c.retry();
  for (const c of [R.host, ...R.ps]) await open(c);
  for (const c of [R.host, ...R.ps]) await seen(c, 7);
  assert.deepEqual(R.host.state.room.players.map(p => [p.seat, p.name, p.host]), before);
  assert.equal(R.host.state.you.host, true);
  assert.ok(R.host.state.seq > seq, 'seq continues after restart');
  assert.equal((await post('/api/coop/rooms/join', { v: 1, code: R.code, name: 'x' })).status, 409);
});

test('R13 host closes the room', async () => {
  assert.equal(R.host.close(), true);
  for (const c of [R.host, ...R.ps]) await until(() => c.state.phase === 'ended', 8000, 'ended');
  assert.ok([R.host, ...R.ps].every(c => c.state.endReason === 'room_closed:host_closed'));
  assert.ok([R.host, ...R.ps].every(c => c.storage.getItem(Lobby.SESSION_KEY) === null));
  const j = await post('/api/coop/rooms/join', { v: 1, code: R.code, name: 'late' });
  assert.equal(j.status, 410); assert.equal(j.j.error, 'room_closed');
  assert.equal(await upgradeStatus(R.rid), 410);
  const late = tab(); const r = await late.join(R.code, 'late');
  assert.equal(r.error, 'room_closed'); assert.equal(late.state.notice.code, 'room_closed');
});

test('R16 M3 life phase: 7 real engine lives race for classes, all READY', async () => {
  // Each bot = one tab: lobby-core + life-core + its own engine (public/index.html sim). They run interleaved, so class claims race for real
  const { load, recorder } = require('../simload');
  const { createLife } = require(path.join(ROOT, 'public/coop/life-core.js'));
  const { makeSim } = load(path.join(ROOT, 'public/index.html'), { ghostP: 0 });
  const host = tab(); assert.equal((await host.create('Host')).ok, true); await open(host);
  const bots = [host];
  for (let i = 1; i < 7; i++) { const c = tab(); assert.equal((await c.join(host.state.session.code, 'M' + i)).ok, true); await open(c); bots.push(c); }
  for (const c of bots) await seen(c, 7);
  host.startLife();
  for (const c of bots) await until(() => c.state.room.phase === 'life' && typeof c.state.you.seed === 'number', 10000, 'life_started');
  assert.equal((await post('/api/coop/rooms/join', { v: 1, code: host.state.session.code, name: 'Late' })).j.error, 'room_started');
  const P = bots.map(c => {
    const sim = makeSim(), r = recorder();
    const life = createLife({ Sim: sim, makeSim, claim: (cl, h) => c.claim(cl, h), progress: (a, y) => c.progress(a, y), ready: e => c.ready(e) });
    sim.setHooks({ ...r.hooks, ...life.hooks });
    assert.ok(Number.isInteger(c.state.you.place) && c.state.you.place > 0, 'the lobby client keeps the room birthplace');
    sim.newLife({ seed: c.state.you.seed, place: c.state.you.place, len: 20, coop: true }); sim.start();   // as bridge.js lifeOpt() does
    c.subscribe(st => { const me = c.me(); if (st.room && me) { life.server(me.life || null); life.setTaken(st.room.players.filter(p => p.playerId !== me.playerId).map(p => p.life && p.life.cls).filter(Boolean)); } });
    return { c, sim, life };
  });
  const t0 = Date.now();
  while (!P.every(p => p.sim.coop().ready)) {
    if (Date.now() - t0 > 240000) throw new Error('lives did not reach READY');
    for (const p of P) {
      if (p.life.st.busy || p.sim.coop().ready) continue;
      for (let k = 0; k < 40 && !p.sim.S.pending; k++) p.sim.tick(1);
      if (p.sim.S.pending && !p.life.st.busy) p.life.resolve(p.sim.autoChoice(p.sim.S.pending), 'x');
      p.life.poll();
    }
    await sleep(2);
  }
  for (const c of bots) await until(() => c.state.room.phase === 'war_ready' && c.state.events.some(e => e.t === 'all_ready'), 15000, 'all_ready');
  const cls = P.map(p => p.sim.coop().cls), srv = host.state.room.players.map(p => p.life.cls);
  assert.equal(new Set(cls).size, 7, 'classes unique: ' + cls);
  assert.deepEqual([...cls].sort(), [...srv].sort(), 'server classes = engine classes');
  assert.ok(host.state.room.players.every(p => p.life.ready && p.life.age >= 16 && p.life.age <= 31));
  const npc = host.state.events.find(e => e.t === 'all_ready').npc;
  const conflicts = P.reduce((a, p) => a + p.life.st.conflicts, 0), warns = P.map(p => p.life.st.warn).filter(Boolean);
  assert.deepEqual(warns, []);
  assert.equal(new Set(P.map(p => p.sim.S.city.n)).size, 1, 'every player is born in the same city: ' + P.map(p => p.sim.S.city.n));
  R16 = { P, bots, host };
  return `classes ${cls.join(',')} · NPC ${npc.join(',') || '-'} · ${conflicts} conflict re-rolls`;
});

test('R17 M4.1 + M4.2 + C2 shared war: the same 7 engines play one war on the room clock to the end (raids · server battles with orders · the final battle)', async () => {
  if (!R16) throw new Error('needs R16');
  const { P, host } = R16; R16 = null;
  // Each bot wires the engine hooks like public/coop/bridge.js (outbox resent until acked)
  for (const p of P) {
    const c = p.c, q = [];
    const W = () => c.state.war, hostDone = () => !!(W() && W().done.includes(c.state.room.hostId));
    p.q = q; p.maxDay = 0;
    p.flush = async () => {
      if (p.flushing) return; p.flushing = true;
      try { while (q.length && c.state.phase === 'open') { const x = q[0]; const r = x.t === 'report' ? await c.warReport(x.n, x.x) : x.t === 'put' ? await c.warPut(x.n, x.x.slot, x.x.val) : await c.warWorld(x.n, x.t === 'final' ? 'f' : 'n', x.x); if (!r.ok && /network|timeout/.test(r.code || '')) break; if (!r.ok) p.refused = (p.refused || 0) + 1; q.shift(); } }
      finally { p.flushing = false; }
    };
    // co-op M5: an engine out of the war already asks for the epilogue (epi_ready); R18 sends it through epi-core
    p.warSend = (t, n, x) => { q.push({ t, n, x }); p.flush(); };
    p.sim.setHooks({
      coopHost: () => !!c.state.you.host,
      coopGate: p.warGate = (k, n) => { const w = W(); if (!w || !w.roster) return false; return k === 'day' ? w.day >= n : k === 'world' ? !!w.worlds[String(n)] || hostDone() : k === 'final' ? !!w.worlds['F' + n] || hostDone()
        : k === 'intents' ? w.roster.humans.map(h => h.pid).filter(x => !w.done.includes(x)).every(x => ((w.boards[n] || {}).i || {})[x] !== undefined) : false; },
      coopMe: () => c.state.you.playerId,
      coopBoard: (n, slot) => { const B = W() && W().boards[n] && W().boards[n][slot]; return B ? JSON.parse(JSON.stringify(B)) : null; },
      coopPut: (n, slot, val) => { q.push({ t: 'put', n, x: { slot, val } }); p.flush(); },
      coopWorldFor: n => { const w = W(), x = w && w.worlds[String(n)]; return x ? JSON.parse(JSON.stringify(x)) : null; },
      coopReports: n => ((W() && W().reports[n]) || []).filter(r => r.pid !== c.state.you.playerId),
      coopSend: (t, n, x) => { if (String(t).startsWith('epi_')) (p.epiHeld = p.epiHeld || []).push({ t, n, x }); else p.warSend(t, n, x); },   // co-op M5
    });
  }
  const ro = P[0].sim.coopRoster(host.state.room.taken);
  for (const n of ro.npcs) assert.ok(!host.state.room.taken.includes(n.cls), 'NPC pair on a player class ' + n.cls);   // 7 players: an NPC pair only if someone holds a special class
  assert.equal((await host.warStart(ro.npcs)).ok, true);
  for (const p of P) await until(() => p.c.state.war && p.c.state.war.roster, 10000, 'war_started');
  for (const p of P) assert.equal(p.sim.coopWarStart({ npcs: p.c.state.war.roster.npcs, humans: p.c.state.war.roster.humans.filter(h => h.pid !== p.c.state.you.playerId) }), true);
  // drive each engine until the room has its final report (the Grail winner's finale sends it after the ending scenes)
  const inWar = p => p.sim.S && !p.sim.S.dead && p.sim.S.phase === 'war' && !host.state.war.done.includes(p.c.state.you.playerId);
  // M4.2: raid another master on some nights; duel moves are a mix
  let rs = 99; const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };
  const pick = sim => { const d = sim.S.pending, cs = d.choices || [], ok = cs.map((x, i) => x.off ? -1 : i).filter(i => i >= 0);
    const raid = cs.findIndex(x => x.t === 'Raid another master' && !x.off); if (raid >= 0 && rnd() < 0.4) return raid;
    if (d.title === 'Which master will you strike?') return 0;
    return sim.autoChoice(d); };
  const t0 = Date.now(), duels = new Set();
  while (P.some(inWar) || P.some(p => p.q.length)) {
    if (Date.now() - t0 > 300000) throw new Error('war stuck: ' + P.map(p => { const v = p.sim.coop().war; return v ? `${v.day}${v.tod}${v.wait ? '/' + v.wait.k + v.wait.n : ''}` : '-'; }).join(' ') + ' · room day ' + host.state.war.day);
    for (const p of P) {
      if (inWar(p)) for (let k = 0; k < 40 && inWar(p); k++) { if (p.sim.S.pending) p.sim.resolve(pick(p.sim), 'x'); else p.sim.tick(1); if (p.sim.S.war && p.sim.S.war.pvDone) for (const key of Object.keys(p.sim.S.war.pvDone)) duels.add(key); if (p.sim.S.war && p.sim.S.war.final && p.sim.S.war.heroAlive && !p.sim.S.dead) p.atFinal = 1; }
      { // like the bridge: a master already out of the war gets a 'down' card on the board (the final bracket holds every master)
        const v = p.sim.coop(), q = v && v.war && v.war.wait, w = p.c.state.war;
        if (q && q.slot && w) { const B = (w.boards[q.n] || {})[q.slot] || {}; for (const x of q.pids || []) if (x !== p.c.state.you.playerId && B[x] === undefined && w.done.includes(x) && !(p.asked || (p.asked = {}))[q.slot + x]) { p.asked[q.slot + x] = 1; p.c.warPut(q.n, q.slot, 'down', x); } }
      }
      { // C2: a master in a battle gives an order now and then (the side is the one the server gave this player)
        const v = p.sim.coop(), q = v && v.war && v.war.wait, b = q && q.k === 'combat' && p.c.state.war.bts[q.key];
        const ps = b && (b.ps || [b.a, b.b]), me = b && 'abcdefg'[ps.indexOf(p.c.state.you.playerId)], foe = b && (b.setup.sides.find(sd => sd.id !== me && (sd.team == null || sd.team !== (b.setup.sides.find(x => x.id === me) || {}).team)) || {}).id;
        if (b && !b.end && me && b.mode === 'turn') {   // C12: a turn battle — choose like a player would (the servant's own pick), once per step
          const TC = require('../../../public/combat/turn.js'), st = TC.replay(b.setup, b.inputs || []), step = st.t + ':' + (st.win ? st.win.id : st.phase);
          if (!st.over && p.btStep !== q.key + step && TC.waiting(st).includes(me)) { p.btStep = q.key + step;
            if (st.phase === 'window' && st.win) p.c.btReact(q.key, TC.aiReact(st, me) || 'block', st.win.id); else p.c.btPick(q.key, TC.ai(st, me)); (p.cmds = p.cmds || 0, p.cmds++); }
        } else if (b && !b.end && me && foe && rnd() < 0.3) {
          const c = [{ k: 'order', unit: me + ':0', order: ['attack', 'close', 'keep', 'defend', 'auto'][Math.floor(rnd() * 5)], tgt: foe + ':0' }, { k: 'np', unit: me + ':0', tgt: foe + ':0' }, { k: 'range', range: ['near', 'mid', 'far'][Math.floor(rnd() * 3)] }, { k: 'react', choice: 'defend' }][Math.floor(rnd() * 4)];
          p.c.btCmd(q.key, c); (p.cmds = p.cmds || 0, p.cmds++); }
      }
      const d = p.sim.S.war && p.sim.S.war.day; if (d > p.maxDay) { p.maxDay = d; assert.ok(d <= p.c.state.war.day, `engine on day ${d} before the room opened it (${p.c.state.war.day})`); }
      p.flush();
    }
    await sleep(5);
  }
  await until(() => host.state.room.war.done.length === 7, 15000, 'every player out of the shared clock');
  assert.deepEqual(P.map(p => p.refused || 0), [0, 0, 0, 0, 0, 0, 0], 'no report refused');
  const days = P.map(p => p.maxDay), alive = P.filter(p => p.sim.S.war.heroAlive && !p.sim.S.dead).length;
  if (P.some(p => p.atFinal)) assert.ok([...duels].some(k => k.startsWith('F')), 'the final battle was fought: ' + [...duels]);   // C4: one battle of every master still holding a servant
  assert.ok(alive <= 1, 'at most one master still has a servant after the final night: ' + alive);
  // C2: every battle has the server's result, and every page that replays it with the stamped commands gets the same result
  const Core = require('../../../public/combat/core.js'), bts = Object.values(host.state.war.bts || {});
  for (const b of bts) {
    assert.ok(b.end, 'battle ' + b.key + ' has a result');
    let sm; if (b.mode === 'turn') { const TC = require('../../../public/combat/turn.js'); sm = TC.summary(TC.replay(b.setup, b.inputs || [])); }   // C12: a turn battle replays from its inputs
    else { const st = Core.create(b.setup); Core.advance(st, b.cmds, 1e6); sm = Core.summary(st); }
    const ps = b.ps || [b.a, b.b];
    for (const [id, x] of Object.entries(sm.sides)) assert.deepEqual(b.end.sides[ps['abcdefg'.indexOf(id)]], x, 'replay = server (' + b.key + ')');
  }
  const ncmd = P.reduce((a, p) => a + (p.cmds || 0), 0);
  // Everyone's engine agrees on who is still standing (the humans list each engine kept)
  R17 = { P, host };   // co-op M5: R18 closes the room
  return `NPC pairs ${ro.npcs.length} · last day ${Math.max(...days)} · room day ${host.state.war.day} · duels ${duels.size} · server battles ${bts.length} (orders sent ${ncmd}) · servants alive at the end ${alive}/7`;
});

test('R18 M5 shared post-war life: the same 7 engines live on together on the room\'s year clock until everyone has died (meetings · choices · the mana contract)', async () => {
  if (!R17) throw new Error('needs R17');
  const { P, host } = R17; R17 = null;
  const { createEpi } = require(path.join(ROOT, 'public/coop/epi-core.js'));
  const me = p => p.c.state.you.playerId;
  // Each bot wires the epilogue like public/coop/bridge.js: epi-core's hooks on top of the war hooks, epi_* messages to its outbox
  for (const p of P) {
    const epi = createEpi({ client: p.c, storage: null, key: me(p) }); p.epi = epi;
    p.sim.setHooks({
      coopGate: (k, n) => { const r = epi.hooks.coopGate(k, n); return r === null ? p.warGate(k, n) : r; },
      coopEpiMeets: epi.hooks.coopEpiMeets, coopEpiChoice: epi.hooks.coopEpiChoice,
      coopSend: (t, n, x) => { if (String(t).startsWith('epi_')) epi.send(t, n, x); else p.warSend(t, n, x); },
    });
    for (const x of p.epiHeld || []) epi.send(x.t, x.n, x.x);
  }
  const live = p => p.sim.S && !p.sim.S.dead && p.sim.S.phase === 'epi';
  await until(() => P.filter(live).every(p => p.c.state.epi && p.c.state.epi.year >= 1) || host.state.room.phase === 'over', 30000, 'epi_started');
  host.epiCfg(8, 5);   // the host's speed and a short decision time
  let flip = 0; const t0 = Date.now(), seen = {}, mx = { kept: 0, faded: 0, meets: 0, filled: 0 };
  while (P.some(live) || P.some(p => p.epi.outbox().length)) {
    if (Date.now() - t0 > 420000) throw new Error('epilogue stuck: ' + P.map(p => { const v = p.sim.coopEpi(); return live(p) ? `${v && v.y}/${v && v.wait ? v.wait.k : '-'}${v && v.ask ? '?' + v.ask : ''}` : 'x'; }).join(' ') + ' · room year ' + (host.state.epi && host.state.epi.year));
    for (const p of P) {
      if (live(p)) for (let k = 0; k < 60 && live(p); k++) {
        const v = p.sim.coopEpi();
        if (p.sim.S.pending) p.sim.resolve(v && v.ask === 'meet' ? (flip = (flip * 5 + 3) % 7) % 2 : p.sim.autoChoice(p.sim.S.pending), 'x'); else p.sim.tick(1);
        if (!live(p)) break;
        const S = p.sim.S, lived = S.age - S.epi.cx.age0, w = p.sim.coopEpi();
        if (!w.done) assert.ok(lived <= p.c.state.epi.year, `engine lived ${lived} epilogue years before the room opened ${p.c.state.epi.year}`);
        if (S.flags.manaKeep) { assert.ok(S.flags.war !== 'victor' && S.flags.war !== 'shared', 'a Grail winner was offered the mana contract'); if (!p.kept) mx.kept++; p.kept = 1; assert.ok(!S.flags.relWed || p.wed, 'a mana-kept servant got a wedding'); } else p.wed = !!S.flags.relWed;
        if (S.flags.mkFaded && !p.faded) { p.faded = 1; mx.faded++; }
        for (const [y, m] of Object.entries(w.met || {})) { const id = y + '|' + m.k, o = seen[id]; if (o && o.pid === me(p)) continue;
          if (o) assert.ok(o.mine === m.theirs && o.theirs === m.mine, `meeting ${id}: both sides see the same two choices`); else { seen[id] = { ...m, pid: me(p) }; mx.meets++; } }
      }
      const v = live(p) && p.sim.coopEpi(); if (v) p.epi.fill(v);
      p.epi.flush();
    }
    await sleep(5);
  }
  await until(() => host.state.room.phase === 'over', 20000, 'room over (nobody left on the clock)');
  const ages = P.map(p => p.sim.S.age);
  host.close();
  return `room years ${host.state.epi.year} · ages at death ${ages.join(',')} · meetings ${mx.meets} · servants kept ${mx.kept} faded ${mx.faded}`;
});

test('R14 tokens never reach other players', async () => {
  // No token-shaped string (43-character base64url) may appear in anything any client received (tokens reach their owner only via HTTP responses)
  const all = ALL.flatMap(w => w.got).join('\n');
  assert.ok(!/[A-Za-z0-9_-]{43}/.test(all), 'a 43-char token-like string appeared in a WebSocket message');
  assert.ok(!/"th"|"token"/.test(all));
});

test('R15 reserved seat expires after 120 s (alarm)', async () => {
  const h = tab(); await h.create('H'); await open(h);
  const j = await post('/api/coop/rooms/join', { v: 1, code: h.state.session.code, name: '예약' });
  assert.equal(j.status, 200);
  await until(() => h.state.room.players.length === 2);
  assert.equal(status(h, j.j.playerId), 'reserved');
  await until(() => h.state.events.some(e => e.t === 'player_left' && e.reason === 'expired'), 140000, 'expiry');
  assert.equal(h.state.room.players.length, 1);
  h.close();
}, { long: true });

(async () => {
  let fail = 0, ran = 0;
  try {
    if (!BASE) await startWrangler(8800 + Math.floor(Math.random() * 90));
    console.log(`runtime: ${URL_ARG ? BASE : 'wrangler dev (workerd) ' + BASE}  node ${process.versions.node}`);
    for (const t of T) {
      if (t.long && !LONG) { console.log(`SKIP  ${t.name}  (--long)`); continue; }
      const t0 = Date.now(); ran++;
      try {
        const r = await t.fn();
        console.log(`PASS  ${t.name}  (${((Date.now() - t0) / 1000).toFixed(1)}s)${typeof r === 'string' ? '  ' + r : ''}`);
      } catch (e) {
        fail++;
        console.log(`FAIL  ${t.name}\n      ${String((e && e.stack) || e).split('\n').slice(0, 6).join('\n      ')}`);
        if (/R0[2-4]/.test(t.name)) { console.log('      (later tests depend on this room — stopping)'); break; }
      }
    }
  } catch (e) { fail++; console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); }
  for (const c of clients) try { c.forget(); } catch (e) {}
  await stopWrangler();
  try { fs.rmSync(STATE, { recursive: true, force: true }); } catch (e) {}
  if (fail && wrLog) console.log('\n--- wrangler log (tail) ---\n' + wrLog.split('\n').filter(l => !/\[wrangler:info\] (GET|POST)/.test(l)).slice(-25).join('\n'));
  console.log(`\nM2.1 real runtime: ${ran - fail}/${ran} passed`);
  process.exit(fail ? 1 : 0);
})();
