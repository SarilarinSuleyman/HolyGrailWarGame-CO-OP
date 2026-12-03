// co-op M2.1: 실제 로컬 Cloudflare 런타임(wrangler dev → workerd)에서 방 서버 + 대기실 클라이언트(public/coop/lobby-core.js)를 시험한다.
//   node dev/coop/m21/run_real.js            # wrangler dev를 임시 저장 폴더 · 빈 포트로 띄우고 시험 뒤 끈다
//   node dev/coop/m21/run_real.js --long     # + 예약 자리 만료(120초 알람)까지
//   node dev/coop/m21/run_real.js --url http://127.0.0.1:8787   # 이미 떠 있는 서버에 (재시작 시험은 건너뜀)
// Cloudflare 계정에 연결하지 않는다(로컬 모드, 텔레메트리 끔). 배포하지 않는다.
// Node 22.12 이상이 필요하다(wrangler 4). 지금 Node가 낮으면 dev/coop/node22.js가 찾은 Node 22로 다시 실행한다.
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
// 서로 다른 '접속 주소'로 보이게 (로컬 런타임은 cf-connecting-ip를 그대로 넘긴다) — 시험이 속도 제한(분당 20번)에 걸리지 않게
let ipN = 0; const nextIp = () => `10.77.${(++ipN >> 8) & 255}.${ipN & 255}`;

// ---- wrangler dev
async function startWrangler(port) {
  const n = process.execPath; // 이미 Node 22
  const bin = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
  if (!fs.existsSync(bin)) throw new Error('wrangler not installed: run "npm install" with Node 22 (see dev/coop/README.md)');
  wrLog = '';
  wr = spawn(n, [bin, 'dev', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', STATE, '--show-interactive-dev-session=false'],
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
// 업그레이드 요청의 HTTP 상태만 본다 (WebSocket API는 거절 상태 코드를 보여 주지 않는다)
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

// ---- 기록하는 WebSocket (모든 받은 글을 모아 토큰이 새는지 본다)
const ALL = [];
class RecWS extends WebSocket {
  constructor(url) {
    super(url, { headers: { 'cf-connecting-ip': nextIp() } });
    this.got = []; ALL.push(this);
    this.addEventListener('message', e => this.got.push(String(e.data)));
  }
}
// 날것 소켓: 열고 hello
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
// 대기실 클라이언트(실제 public/coop/lobby-core.js) — 탭 하나 = sessionStorage 하나
function memStorage(init) { const m = new Map(init ? init.m : []); return { m, getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; }
const clients = [];
function tab(storage = memStorage()) {
  const ip = nextIp();
  const c = Lobby.createClient({ base: BASE, WebSocket: RecWS, storage, fetch: (u, init) => fetch(u, { ...init, headers: { ...(init.headers || {}), 'cf-connecting-ip': ip } }) });
  c.storage = storage; clients.push(c);
  return c;
}
const open = c => until(() => c.state.phase === 'open', 10000, 'lobby open');
const seen = (c, n) => until(() => c.connected() === n, 10000, `${n} connected`);
const status = (c, pid) => (c.state.room.players.find(p => p.playerId === pid) || {}).status;

// ---- 시험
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

let R = null; // 공유: 방 하나에 7명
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
  p._dropSocket(); // 소켓이 끊기면 클라이언트가 스스로 다시 붙는다
  await until(() => R.host.state.events.some(e => e.t === 'player_disconnected' && e.playerId === pid), 8000, 'disconnect seen');
  await until(() => R.host.state.events.some(e => e.t === 'player_reconnected' && e.playerId === pid), 10000, 'reconnect seen');
  await open(p);
  assert.equal(p.state.you.playerId, pid); assert.equal(p.state.you.seat, 1);
  // 새로 고침 = 같은 탭 저장소로 새 클라이언트, 옛 페이지의 소켓은 사라진다
  const q = R.ps[1], qpid = q.state.you.playerId;
  const st = memStorage(q.storage); // 같은 sessionStorage
  q._dropSocket(); q.state.phase = 'ended'; // 옛 페이지 닫힘 (다시 붙지 않음)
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
  // 고친 토큰을 가진 탭: 세션을 지우고 끝낸다
  const st = memStorage(); st.setItem(Lobby.SESSION_KEY, JSON.stringify({ v: 1, rid: R.rid, code: R.code, token: 'B'.repeat(43), name: 'x' }));
  const bad = tab(st);
  bad.resume();
  await until(() => bad.state.phase === 'ended', 8000, 'ended');
  assert.equal(bad.state.endReason, 'bad_token'); assert.equal(st.getItem(Lobby.SESSION_KEY), null);
  // 인증 전 명령 · 잘못된 메시지
  const a = await raw(R.rid);
  a.send(JSON.stringify({ v: 1, t: 'close' }));
  await until(() => a.closedWith != null);
  assert.equal(a.closedWith, 4003); assert.equal(a.of('error')[0].code, 'not_authenticated');
  // 다른 출처 · 업그레이드 상태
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
  // 같은 토큰의 새 소켓이 이겨서 p(옛 탭)는 'replaced'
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
  // 15초 동안 아무 메시지도 없게 둔 뒤(이 사이 DO는 잠들 수 있다) 다시 말을 건다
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

test('R14 tokens never reach other players', async () => {
  // 모든 클라이언트가 받은 글 안에 어떤 토큰 모양(43자 base64url)도 없어야 한다 (토큰은 HTTP 응답으로만 주인에게 간다)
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
