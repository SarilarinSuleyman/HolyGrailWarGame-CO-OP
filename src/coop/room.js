// co-op M2: 7인 방 서버 — Durable Object 하나가 방 하나. 프로토콜은 PROTOCOL.md.
// 게임 진행(사건 · 결정 · 전투 · 상태 동기화)은 아직 없다. 방 · 자리 · 접속 · 재접속만 다룬다.
// 'cloudflare:workers'를 가져오지 않는 옛 형태의 DO 클래스라 Node 시험(dev/coop/m2)에서도 그대로 돈다.

export const PROTOCOL_VERSION = 1;
export const MAX_PLAYERS = 7;

const CODE_ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // 헷갈리는 0·O·1·I·L 뺌 (31자)
const CODE_LEN = 8; // 31^8 ≈ 8.5e11
const CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const RID_RE = /^[A-Za-z0-9_-]{43}$/; // SHA-256 base64url
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32바이트 base64url
const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const NAME_RE = /^[0-9A-Za-z가-힣ぁ-んァ-ヶー一-龯 .·'-]{1,20}$/;

// 시간(ms)
export const TIMES = {
  auth: 15e3, // 소켓을 연 뒤 hello까지
  reserve: 120e3, // 들어온(join) 뒤 한 번도 접속하지 않으면 자리를 비운다
  idle: 24 * 3600e3, // 아무도 접속하지 않은 열린 방을 지운다
  tomb: 24 * 3600e3, // 닫힌 방 기록(코드 재사용 · 늦은 재접속에 'room_closed'를 주려고)
};
const MSG_MAX = 4096, BODY_MAX = 1024, SOCK_MAX = 32;
const RATE = { n: 40, win: 10e3 }; // 소켓마다 10초에 40개
const STRIKES = 5; // 잘못된 메시지 5번이면 끊는다
export const CLOSE = { left: 4000, replaced: 4001, closed: 4002, auth: 4003, protocol: 4004, timeout: 4008, gone: 4010 };

// ---- 작은 도구
const b64u = a => { let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const sha = async s => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
export function newCode() {
  const out = [];
  while (out.length < CODE_LEN) for (const x of rand(16)) if (x < 248 && out.length < CODE_LEN) out.push(CODE_ABC[x % 31]); // 248 = 31*8: 치우침 없음
  return out.join('');
}
export const normCode = s => (typeof s === 'string' && s.length <= 32 ? s.toUpperCase().replace(/[\s-]/g, '') : '');
export const ridOf = code => sha('coop-room:' + code);
const newToken = () => b64u(rand(32));
const newPid = () => 'p_' + b64u(rand(12));

const J = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});
const E = (error, status) => J({ ok: false, v: PROTOCOL_VERSION, error }, status);

class TooBig extends Error {}
async function readBody(request) {
  if (+request.headers.get('content-length') > BODY_MAX) throw new TooBig();
  if (!request.body) return null;
  const reader = request.body.getReader(), chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_MAX) { try { reader.cancel(); } catch (e) {} throw new TooBig(); }
    chunks.push(value);
  }
  const all = new Uint8Array(size); let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(all)); } catch (e) { return null; }
}
// 꼭 있어야 할 칸만, 모르는 칸은 거부 (playerId · host · seat 같은 칸을 클라이언트가 보내도 받지 않는다)
function shape(o, keys) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'bad_request';
  if (o.v !== PROTOCOL_VERSION) return 'bad_version';
  for (const k of Object.keys(o)) if (k !== 'v' && !keys.includes(k)) return 'unknown_field';
  return null;
}
function cleanName(n, h) {
  if (typeof n !== 'string') return null;
  const t = n.trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(t)) return null;
  if (h.badName && h.badName(t)) return null;
  return t;
}
function sameOrigin(request, url) {
  const o = request.headers.get('origin');
  if (!o) return true; // 브라우저가 아닌 클라이언트. 막아야 할 것은 다른 사이트의 브라우저(CSWSH)
  try { return new URL(o).host === url.host; } catch (e) { return false; }
}

// ---- Worker 쪽 경로: /api/coop/*
// h: worker.js가 넘기는 기존 도구 { slowDown(env, request, kind), badName(name) }
export async function coopRoute(request, env, url, h = {}) {
  const p = url.pathname;
  if (!env.COOP_ROOM) return E('coop_disabled', 503);
  if (!sameOrigin(request, url)) return E('bad_origin', 403);
  const slow = async kind => (h.slowDown ? await h.slowDown(env, request, kind) : false);
  try {
    if (p === '/api/coop/rooms') {
      if (request.method !== 'POST') return E('method', 405);
      if (await slow('coop_create')) return E('slow_down', 429);
      const b = await readBody(request);
      const bad = shape(b, ['name']); if (bad) return E(bad, 400);
      const name = cleanName(b.name, h); if (!name) return E('bad_name', 400);
      for (let i = 0; i < 5; i++) { // 코드가 겹치면(아주 드묾) 다시
        const code = newCode(), rid = await ridOf(code);
        const res = await stubOf(env, rid).fetch(new Request('https://coop-room.internal/create', { method: 'POST', body: JSON.stringify({ code, rid, name }) }));
        if (res.status !== 409) return res;
      }
      return E('busy', 503);
    }
    if (p === '/api/coop/rooms/join') {
      if (request.method !== 'POST') return E('method', 405);
      if (await slow('coop_join')) return E('slow_down', 429);
      const b = await readBody(request);
      const bad = shape(b, ['code', 'name']); if (bad) return E(bad, 400);
      const code = normCode(b.code); if (!CODE_RE.test(code)) return E('bad_code', 400);
      const name = cleanName(b.name, h); if (!name) return E('bad_name', 400);
      const rid = await ridOf(code);
      return await stubOf(env, rid).fetch(new Request('https://coop-room.internal/join', { method: 'POST', body: JSON.stringify({ name }) }));
    }
    if (p === '/api/coop/ws') {
      if (request.method !== 'GET') return E('method', 405);
      if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return E('upgrade_required', 426);
      const rid = url.searchParams.get('rid') || '';
      if (!RID_RE.test(rid)) return E('bad_room', 400);
      if (await slow('coop_ws')) return E('slow_down', 429);
      return await stubOf(env, rid).fetch(request);
    }
  } catch (e) {
    if (e instanceof TooBig) return E('too_big', 413);
    throw e;
  }
  return E('not_found', 404);
}
const stubOf = (env, rid) => env.COOP_ROOM.get(env.COOP_ROOM.idFromName(rid));

// ---- 들어오는 소켓 메시지 검사
const SHAPE = { hello: ['token'], ping: [], sync: [], leave: [], close: [] };
export function parseMsg(data) {
  if (typeof data !== 'string') return { err: 'bad_message' };
  if (data.length > MSG_MAX) return { err: 'too_big' };
  let m; try { m = JSON.parse(data); } catch (e) { return { err: 'bad_json' }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { err: 'bad_message' };
  const id = typeof m.id === 'string' && ID_RE.test(m.id) ? m.id : undefined;
  if (Object.prototype.hasOwnProperty.call(m, 'id') && id === undefined) return { err: 'bad_id' };
  if (m.v !== PROTOCOL_VERSION) return { err: 'bad_version', id };
  if (typeof m.t !== 'string' || !Object.prototype.hasOwnProperty.call(SHAPE, m.t)) return { err: 'unknown_type', id };
  const allow = ['v', 't', 'id', ...SHAPE[m.t]];
  for (const k of Object.keys(m)) if (!allow.includes(k)) return { err: 'unknown_field', id };
  for (const k of SHAPE[m.t]) if (typeof m[k] !== 'string') return { err: 'bad_field', id };
  return { msg: m };
}

const att = ws => { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } };
const setAtt = (ws, a) => { try { ws.serializeAttachment(a); } catch (e) {} };

// ---- 방 Durable Object
// 저장(storage 'room'): { v, rid, code, status:'open'|'closed', created, touched, closedAt, closeReason, hostId, seq,
//                       players: { [playerId]: { seat, name, th(토큰 SHA-256), joined, lastSeen, ever(한 번이라도 접속) } } }
// 접속 상태는 저장하지 않는다 — 살아 있는 소켓(getWebSockets + 첨부)에서 매번 계산한다.
// 소켓 첨부: { st:'anon'|'auth'|'gone', pid, at(연 시각), w, n(속도 창), k(위반 수) }
export class CoopRoom {
  constructor(state, env) {
    this.state = state; this.env = env || {};
    this.room = null;
    this.recent = new Map(); // playerId → 최근 메시지 id (중복 처리, 메모리 · 최선 노력)
    state.blockConcurrencyWhile(async () => { this.room = (await state.storage.get('room')) || null; });
    try {
      if (typeof WebSocketRequestResponsePair === 'function' && state.setWebSocketAutoResponse) {
        state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"v":1,"t":"ping"}', '{"v":1,"t":"pong"}'));
      }
    } catch (e) {}
  }
  now() { const f = this.env.__COOP_NOW; return typeof f === 'function' ? f() : Date.now(); } // 시험에서만 바꾼다

  async fetch(req) {
    const p = new URL(req.url).pathname;
    try {
      if (req.method === 'POST' && p === '/create') return await this.create(await req.json());
      if (req.method === 'POST' && p === '/join') return await this.join(await req.json());
      if (p === '/api/coop/ws') return await this.accept(req);
    } catch (e) {
      console.error('coop room fetch', (e && e.stack) || e);
      return E('server', 500);
    }
    return E('not_found', 404);
  }

  async create({ code, rid, name }) {
    const token = newToken(), th = await sha(token), pid = newPid(), now = this.now();
    if (this.room) return E('exists', 409); // 같은 코드가 이미 있음(열림 · 닫힘 모두)
    this.room = {
      v: PROTOCOL_VERSION, rid, code, status: 'open', created: now, touched: now, closedAt: 0, closeReason: null, hostId: pid, seq: 1,
      players: { [pid]: { seat: 0, name, th, joined: now, lastSeen: 0, ever: false } },
    };
    await this.save();
    await this.schedule();
    return J({ ok: true, v: PROTOCOL_VERSION, t: 'room_created', code, rid, playerId: pid, seat: 0, host: true, token, max: MAX_PLAYERS, seq: this.room.seq, room: this.view() }, 201);
  }

  async join({ name }) {
    const token = newToken(), th = await sha(token), pid = newPid(), now = this.now();
    const r = this.room;
    if (!r) return E('no_room', 404); // 이 DO에는 아무것도 쓰지 않는다
    if (r.status !== 'open') return E('room_closed', 410);
    const taken = new Set(Object.values(r.players).map(p => p.seat));
    if (taken.size >= MAX_PLAYERS) return E('room_full', 409);
    let seat = 0; while (taken.has(seat)) seat++;
    r.players[pid] = { seat, name, th, joined: now, lastSeen: 0, ever: false };
    r.seq++; r.touched = now;
    await this.save();
    this.broadcast({ t: 'player_joined', playerId: pid, seat });
    await this.schedule();
    return J({ ok: true, v: PROTOCOL_VERSION, t: 'joined', code: r.code, rid: r.rid, playerId: pid, seat, host: false, token, max: MAX_PLAYERS, seq: r.seq, room: this.view() });
  }

  async accept(req) {
    if ((req.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return E('upgrade_required', 426);
    const r = this.room;
    if (!r) return E('no_room', 404);
    if (r.status !== 'open') return E('room_closed', 410);
    if (this.state.getWebSockets().length >= SOCK_MAX) return E('busy', 503);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server);
    const now = this.now();
    setAtt(server, { st: 'anon', at: now, w: now, n: 0, k: 0 });
    await this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- 소켓 이벤트 (Hibernation API)
  async webSocketMessage(ws, data) {
    try { await this.onMessage(ws, data); } catch (e) {
      console.error('coop room message', (e && e.stack) || e);
      this.send(ws, { t: 'error', code: 'server' });
    }
  }
  async webSocketClose(ws, code, reason, wasClean) { await this.onGone(ws); try { ws.close(1000, 'bye'); } catch (e) {} }
  async webSocketError(ws, err) { await this.onGone(ws); }

  async onMessage(ws, data) {
    const a = att(ws);
    if (a.st !== 'anon' && a.st !== 'auth') return; // 이미 끊기로 한 소켓
    const now = this.now();
    if (!(now - (a.w || 0) < RATE.win)) { a.w = now; a.n = 0; }
    a.n = (a.n || 0) + 1;
    if (a.n > RATE.n) return this.drop(ws, a, CLOSE.protocol, 'rate_limited');
    const pm = parseMsg(data);
    if (pm.err) {
      a.k = (a.k || 0) + 1;
      if (a.st === 'anon' || a.k >= STRIKES) return this.drop(ws, a, CLOSE.protocol, pm.err, pm.id);
      setAtt(ws, a);
      return this.send(ws, { t: 'error', code: pm.err, re: pm.id });
    }
    setAtt(ws, a);
    const m = pm.msg;
    if (m.t === 'ping') return this.send(ws, { t: 'pong', re: m.id });
    if (a.st === 'anon') {
      if (m.t !== 'hello') return this.drop(ws, a, CLOSE.auth, 'not_authenticated', m.id);
      return this.hello(ws, m);
    }
    if (m.t === 'hello') return this.send(ws, { t: 'error', code: 'already_authenticated', re: m.id });
    // 모든 메시지마다 아직 이 방의 사람인지 확인 (첨부의 pid는 서버가 hello에서 정한 값)
    const r = this.room, p = r && r.players[a.pid];
    if (!r || r.status !== 'open' || !p) return this.drop(ws, a, CLOSE.gone, 'not_member', m.id);
    if (m.id) { // 같은 id를 다시 보내면 다시 실행하지 않는다
      const seen = this.recent.get(a.pid) || [];
      if (seen.includes(m.id)) return this.send(ws, { t: 'ack', re: m.id, dup: true });
      seen.push(m.id); if (seen.length > 32) seen.shift();
      this.recent.set(a.pid, seen);
    }
    if (m.t === 'sync') return this.send(ws, { t: 'room_state', re: m.id, room: this.view() });
    if (m.t === 'leave') return this.leave(ws, a.pid, m.id);
    if (m.t === 'close') return this.closeRoom(ws, a.pid, m.id);
  }

  async hello(ws, m) {
    if (!TOKEN_RE.test(m.token)) return this.drop(ws, att(ws), CLOSE.auth, 'bad_token', m.id);
    const th = await sha(m.token);
    // (await 뒤) 지금 상태로 다시 확인하고, 여기서부터 save 전까지는 기다리지 않는다
    const a = att(ws);
    if (a.st !== 'anon') return;
    const r = this.room;
    if (!r || r.status !== 'open') return this.drop(ws, a, CLOSE.closed, 'room_closed', m.id);
    const pid = Object.keys(r.players).find(k => r.players[k].th === th);
    if (!pid) return this.drop(ws, a, CLOSE.auth, 'bad_token', m.id);
    const p = r.players[pid], now = this.now();
    // 같은 사람이 이미 붙어 있으면 새 소켓이 이긴다. 옛 소켓은 'replaced'로 닫고, 끊김 알림은 보내지 않는다
    const olds = this.live(pid, ws);
    for (const o of olds) { const oa = att(o); oa.st = 'gone'; setAtt(o, oa); this.send(o, { t: 'error', code: 'replaced' }); try { o.close(CLOSE.replaced, 'replaced'); } catch (e) {} }
    a.st = 'auth'; a.pid = pid; a.k = 0; setAtt(ws, a);
    const ev = olds.length ? null : p.ever ? 'player_reconnected' : 'player_connected';
    p.ever = true; p.lastSeen = now; r.touched = now;
    if (ev) r.seq++;
    await this.save();
    this.send(ws, { t: 'welcome', re: m.id, you: { playerId: pid, seat: p.seat, host: pid === r.hostId }, room: this.view() });
    if (ev) this.broadcast({ t: ev, playerId: pid, seat: p.seat }, ws);
    await this.schedule();
  }

  async leave(ws, pid, id) {
    const r = this.room;
    if (pid === r.hostId) return this.send(ws, { t: 'error', code: 'host_cannot_leave', re: id }); // 방장 넘기기는 없다: 방장은 close
    const p = r.players[pid];
    const socks = this.live(pid);
    delete r.players[pid]; this.recent.delete(pid); // 토큰도 함께 사라진다
    r.seq++; r.touched = this.now();
    await this.save();
    this.broadcast({ t: 'player_left', playerId: pid, seat: p.seat, reason: 'left', re: id });
    for (const s of socks) { const sa = att(s); sa.st = 'gone'; setAtt(s, sa); try { s.close(CLOSE.left, 'left'); } catch (e) {} }
    await this.schedule();
  }

  async closeRoom(ws, pid, id) {
    const r = this.room;
    if (pid !== r.hostId) return this.send(ws, { t: 'error', code: 'forbidden', re: id });
    await this.shut('host_closed', id);
  }
  async shut(reason, id) {
    const r = this.room, now = this.now();
    r.status = 'closed'; r.closedAt = now; r.closeReason = reason; r.touched = now;
    for (const p of Object.values(r.players)) p.th = null; // 토큰 무효
    r.seq++;
    await this.save();
    this.broadcast({ t: 'room_closed', reason, re: id });
    for (const s of this.state.getWebSockets()) { const sa = att(s); sa.st = 'gone'; setAtt(s, sa); try { s.close(CLOSE.closed, 'room_closed'); } catch (e) {} }
    this.recent.clear();
    await this.schedule();
  }

  // 소켓을 서버가 끊는다. 인증된 소켓이었고 그 사람의 다른 소켓이 없으면 끊김을 알린다
  async drop(ws, a, code, why, id) {
    const was = a.st === 'auth' ? a.pid : null;
    a.st = 'gone'; setAtt(ws, a);
    this.send(ws, { t: 'error', code: why, re: id });
    try { ws.close(code, why); } catch (e) {}
    if (was) await this.lost(was, ws);
  }
  // 클라이언트 쪽에서 끊김 (정상 · 비정상 모두)
  async onGone(ws) {
    const a = att(ws);
    if (a.st === 'gone') return; // 서버가 이미 처리(교체 · 퇴장 · 닫힘 · 추방)
    const was = a.st === 'auth' ? a.pid : null;
    a.st = 'gone'; setAtt(ws, a);
    if (was) await this.lost(was, ws);
    else await this.schedule();
  }
  async lost(pid, ws) {
    const r = this.room, p = r && r.players[pid];
    if (!p || r.status !== 'open' || this.live(pid, ws).length) return;
    const now = this.now();
    p.lastSeen = now; r.touched = now; r.seq++;
    await this.save();
    this.broadcast({ t: 'player_disconnected', playerId: pid, seat: p.seat });
    await this.schedule();
  }

  // ---- 알람: 인증 시간 초과 · 비어 있는 예약 자리 · 오래 빈 방 · 닫힌 방 기록 지우기
  async alarm() {
    const now = this.now();
    for (const s of this.state.getWebSockets()) {
      const a = att(s);
      if (a.st === 'anon' && now - a.at >= TIMES.auth) { a.st = 'gone'; setAtt(s, a); this.send(s, { t: 'error', code: 'auth_timeout' }); try { s.close(CLOSE.timeout, 'auth_timeout'); } catch (e) {} }
    }
    const r = this.room;
    if (r && r.status === 'closed' && now - r.closedAt >= TIMES.tomb) return this.wipe();
    if (r && r.status === 'open') {
      const host = r.players[r.hostId];
      if (host && !host.ever && now - host.joined >= TIMES.reserve) return this.shut('host_absent'); // 방장 없이 방을 넘기지 않는다
      for (const pid of Object.keys(r.players)) {
        const p = r.players[pid];
        if (pid === r.hostId || p.ever || now - p.joined < TIMES.reserve) continue;
        delete r.players[pid]; r.seq++; r.touched = now;
        await this.save();
        this.broadcast({ t: 'player_left', playerId: pid, seat: p.seat, reason: 'expired' });
      }
      if (!this.liveAll().size && now - r.touched >= TIMES.idle) return this.wipe();
    }
    await this.schedule();
  }
  async wipe() {
    for (const s of this.state.getWebSockets()) { const a = att(s); a.st = 'gone'; setAtt(s, a); try { s.close(CLOSE.gone, 'room_gone'); } catch (e) {} }
    this.room = null; this.recent.clear();
    await this.state.storage.deleteAll(); // 알람도 함께 지워진다
    try { await this.state.storage.deleteAlarm(); } catch (e) {}
  }
  async schedule() {
    const r = this.room, t = [];
    for (const s of this.state.getWebSockets()) { const a = att(s); if (a.st === 'anon') t.push(a.at + TIMES.auth); }
    if (r && r.status === 'closed') t.push(r.closedAt + TIMES.tomb);
    if (r && r.status === 'open') {
      for (const p of Object.values(r.players)) if (!p.ever) t.push(p.joined + TIMES.reserve);
      if (!this.liveAll().size) t.push(r.touched + TIMES.idle);
    }
    if (!r && !t.length) return; // 없는 방(잘못된 코드)에는 아무것도 쓰지 않는다
    if (!t.length) { await this.state.storage.deleteAlarm(); return; }
    const at = Math.min(...t), cur = await this.state.storage.getAlarm();
    if (cur !== at) await this.state.storage.setAlarm(at);
  }

  // ---- 상태
  async save() { await this.state.storage.put('room', this.room); }
  live(pid, except) { return this.state.getWebSockets().filter(s => s !== except && s.readyState !== 2 && s.readyState !== 3 && (a => a.st === 'auth' && a.pid === pid)(att(s))); }
  liveAll() {
    const out = new Set();
    for (const s of this.state.getWebSockets()) { if (s.readyState === 2 || s.readyState === 3) continue; const a = att(s); if (a.st === 'auth') out.add(a.pid); }
    return out;
  }
  // 밖으로 내보내는 방 모습 — 토큰(해시 포함)은 절대 넣지 않는다
  view() {
    const r = this.room; if (!r) return null;
    const on = this.liveAll();
    const players = Object.keys(r.players).map(id => {
      const p = r.players[id];
      return { playerId: id, seat: p.seat, name: p.name, host: id === r.hostId, status: on.has(id) ? 'connected' : p.ever ? 'disconnected' : 'reserved' };
    }).sort((x, y) => x.seat - y.seat);
    return { code: r.code, status: r.status, max: MAX_PLAYERS, hostId: r.hostId, players, closeReason: r.closeReason || undefined };
  }
  send(ws, msg) { try { ws.send(JSON.stringify({ v: PROTOCOL_VERSION, seq: this.room ? this.room.seq : 0, ...msg })); } catch (e) {} }
  broadcast(msg, except) {
    const full = { ...msg, room: this.view() };
    for (const s of this.state.getWebSockets()) if (s !== except && att(s).st === 'auth') this.send(s, full);
  }
}
