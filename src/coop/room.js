// co-op M2: 7-player room server — one Durable Object per room. Protocol in PROTOCOL.md.
// Handles rooms · seats · connections · reconnection, and (M3) the async life phase: each player lives their own life locally;
// the room tracks age, the summoned class (unique per room) and READY. (M4.1) the shared war: the room is the clock (day N opens when every
// player still in the war reported night N-1) and relays the host's world (NPC pairs' nights) and the players' reports to the host.
// (M4.2) live battles between players: a small per-night board (intents · duel cards · duel moves), first write wins.
// (C2) real-time battles between players: when both duel cards are on the board the server starts the battle and is its authority —
// the combat core (src/coop/combat.gen.js, built from public/combat/) runs here in lockstep with the pages; the result goes on the board.
// (C12) turn-based battles between players (the default): every turn the server collects the masters' choices (hidden until the turn
// resolves, 15 s), resolves the turn with the turn core and sends the inputs; pages replay them. COOP_BT_MODE=rt keeps the real-time C2 battles.
// An old-style DO class that does not import 'cloudflare:workers', so it also runs as is in the Node tests (dev/coop/m2).

import CombatCore, { CombatTurn } from './combat.gen.js';
import { EPI_SHAPE, epiMessage, epiAfter, epiView } from './epi.js'; // co-op M5: shared post-war life

export const PROTOCOL_VERSION = 1;
export const MAX_PLAYERS = 7;

const CODE_ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // Leaves out the confusing 0·O·1·I·L (31 characters)
const CODE_LEN = 8; // 31^8 ≈ 8.5e11
const CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
const RID_RE = /^[A-Za-z0-9_-]{43}$/; // SHA-256 base64url
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes base64url
const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const NAME_RE = /^[0-9A-Za-z가-힣ぁ-んァ-ヶー一-龯 .·'-]{1,20}$/;
const PID_RE = /^p_[A-Za-z0-9_-]{16}$/;
const HERO_RE = /^[a-z0-9_]{1,24}$/;
// Servant classes (engine ids). Every class is unique within a room — the seven normal ones and the special 8th ones alike
export const CLASSES = ['sword', 'bow', 'lance', 'rider', 'caster', 'shadow', 'berserk', 'avenger', 'judge', 'moon', 'ego'];

// Times (ms)
export const TIMES = {
  auth: 15e3, // From opening the socket until hello
  reserve: 120e3, // If a player never connects after joining, free the seat
  idle: 24 * 3600e3, // Delete open rooms nobody is connected to
  tomb: 24 * 3600e3, // Record of closed rooms (for code reuse · to answer late reconnects with 'room_closed')
  hostMove: 45e3, // A host who has been gone this long hands the room to the next connected player (the war cannot go on without one)
};
const MSG_MAX = 4096, BODY_MAX = 1024, SOCK_MAX = 32;
const WAR_MAX = 16384; // M4.1: war messages carry the roster · a world · a report (still bounded)
const ACTS = new Set(['play', 'event', 'battle', 'npc', 'wait']);   // npc: a battle against an NPC pair   // the page activities a player can show
const WAR_T = new Set(['war_start', 'war_report', 'war_world', 'war_cfg', 'war_sync', 'war_put', 'bt_cmd', 'bt_pick', 'bt_react', 'bt_cast']);
const SLOT_RE = /^[A-Za-z0-9:._-]{1,40}$/, BOARD_MAX = 300, VAL_MAX = 2048; // M4.2 board: slot names · slots per night · one value
const WAR_DAYS = 30, WAR_KEEP = 3; // highest day number accepted · days of worlds/reports kept in storage
// C2 battles: one step of the core every BT_MS ms (env.COOP_BT_FAST speeds it up in tests) · a command acts BT_LEAD steps after it reached
// the server (so every page gets it before that step) · the fight starts BT_WAIT ms after both cards are in · at most BT_CMDS commands per battle
const BT_MS = 100, BT_LEAD = 2, BT_WAIT = 3000, BT_CMDS = 800;
// C12 turn battles: time to choose · time in a reaction window · time the pages need to play a turn out (added to the next deadline)
const BT_TURN_MS = 15000, BT_WIN_MS = 10000, BT_PLAY_MS = 6000;
const BT_IDS = 'abcdefg'; // side ids of a battle, by the sorted player ids of the meeting
const BT_K = new Set(['order', 'skill', 'np', 'seal', 'spell', 'range', 'transfer', 'pump', 'react']);
const BT_F = ['unit', 'tgt', 'order', 'skill', 'seal', 'spell', 'range', 'mode', 'choice'];
const RATE = { n: 40, win: 10e3 }; // 40 per 10 seconds per socket
const STRIKES = 5; // Disconnect after 5 invalid messages
export const CLOSE = { left: 4000, replaced: 4001, closed: 4002, auth: 4003, protocol: 4004, timeout: 4008, gone: 4010 };

// ---- Small helpers
const b64u = a => { let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const rand = n => crypto.getRandomValues(new Uint8Array(n));
const sha = async s => b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
export function newCode() {
  const out = [];
  while (out.length < CODE_LEN) for (const x of rand(16)) if (x < 248 && out.length < CODE_LEN) out.push(CODE_ABC[x % 31]); // 248 = 31*8: no bias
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
// Only the required fields; unknown fields are rejected (fields like playerId · host · seat are not accepted even if the client sends them)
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
  if (!o) return true; // Non-browser client. What must be blocked is browsers on other sites (CSWSH)
  try { return new URL(o).host === url.host; } catch (e) { return false; }
}

// ---- Worker-side routes: /api/coop/*
// h: existing helpers passed in by worker.js { slowDown(env, request, kind), badName(name) }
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
      for (let i = 0; i < 5; i++) { // Retry if the code collides (very rare)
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

// ---- Validation of incoming socket messages
// field → type: s string · n finite number · o plain object
const SHAPE = {
  hello: { token: 's' }, ping: {}, sync: {}, leave: {}, close: {},
  start_life: {}, kick: { playerId: 's' }, host_give: { playerId: 's' }, // host only (M3)
  life_progress: { age: 'n', year: 'n' }, class_claim: { cls: 's', hero: 's' }, life_ready: { entry: 'o' }, // M3
  war_start: { npcs: 'a' }, war_world: { day: 'n', kind: 's', world: 'o' }, war_cfg: { speed: 'n', timer: 'n' }, // M4.1 host only
  war_report: { day: 'n', report: 'o' }, war_sync: {}, // M4.1
  war_put: { day: 'n', slot: 's', val: 'v', as: 's' }, // M4.2 (as: '' = my own slot · a player id = fill an absent player's slot with 'auto')
  bt_cmd: { key: 's', cmd: 'o' }, // C2: a command for my side of a running battle
  act: { a: 's' }, // what my page is doing now (shown next to my name): play · event · battle · wait
  bt_pick: { key: 's', pick: 'o' }, bt_cast: { key: 's', spell: 's', tgt: 's' }, bt_react: { key: 's', choice: 's', win: 'n' }, // C12: my choice for this turn · my answer in a reaction window
  ...EPI_SHAPE, // co-op M5: epi_ready · epi_report · epi_choice · epi_cfg · epi_sync (src/coop/epi.js)
};
const TYPE_OK = { s: x => typeof x === 'string', n: x => typeof x === 'number' && Number.isFinite(x), o: x => !!x && typeof x === 'object' && !Array.isArray(x), a: x => Array.isArray(x), v: x => typeof x === 'string' || (!!x && typeof x === 'object' && !Array.isArray(x)) };
export function parseMsg(data) {
  if (typeof data !== 'string') return { err: 'bad_message' };
  if (data.length > WAR_MAX || (data.length > MSG_MAX && !data.includes('"t":"war_'))) return { err: 'too_big' };
  let m; try { m = JSON.parse(data); } catch (e) { return { err: 'bad_json' }; }
  if (!m || typeof m !== 'object' || Array.isArray(m)) return { err: 'bad_message' };
  const id = typeof m.id === 'string' && ID_RE.test(m.id) ? m.id : undefined;
  if (Object.prototype.hasOwnProperty.call(m, 'id') && id === undefined) return { err: 'bad_id' };
  if (m.v !== PROTOCOL_VERSION) return { err: 'bad_version', id };
  if (typeof m.t !== 'string' || !Object.prototype.hasOwnProperty.call(SHAPE, m.t)) return { err: 'unknown_type', id };
  const spec = SHAPE[m.t], allow = ['v', 't', 'id', ...Object.keys(spec)];
  for (const k of Object.keys(m)) if (!allow.includes(k)) return { err: 'unknown_field', id };
  for (const k of Object.keys(spec)) if (!TYPE_OK[spec[k]](m[k])) return { err: 'bad_field', id };
  if (data.length > MSG_MAX && !WAR_T.has(m.t)) return { err: 'too_big', id };
  return { msg: m };
}

// READY entry from the client (engine coopEntry()): only known fields, bounded sizes. M4 builds the shared war from these
const NUM = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : null);
const STR = (x, n) => (typeof x === 'string' ? x.slice(0, n) : null);
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  if (!CLASSES.includes(e.cls) || typeof e.hero !== 'string' || !HERO_RE.test(e.hero)) return null;
  const st = {};
  if (e.st && typeof e.st === 'object') for (const k of ['mana', 'lore', 'will', 'bond', 'health']) { const v = NUM(e.st[k], -999, 999); if (v !== null) st[k] = v; }
  return {
    v: 1, cls: e.cls, hero: e.hero, name: STR(e.name, 24), sex: STR(e.sex, 4), age: NUM(e.age, 0, 150) || 0, year: NUM(e.year, 0, 9999) || 0,
    birthYear: NUM(e.birthYear, 0, 9999), city: STR(e.city, 24), origin: STR(e.origin, 24), circuit: NUM(e.circuit, -99, 999), st,
    wealth: NUM(e.wealth, -9999, 99999), seal: typeof e.seal === 'number' || typeof e.seal === 'string' ? STR(String(e.seal), 24) : null,
    relic: typeof e.relic === 'string' && HERO_RE.test(e.relic) ? e.relic : null, trust: NUM(e.trust, -999, 999), fit: NUM(e.fit, -999, 999),
  };
}

const att = ws => { try { return ws.deserializeAttachment() || {}; } catch (e) { return {}; } };
const setAtt = (ws, a) => { try { ws.serializeAttachment(a); } catch (e) {} };

// ---- Room Durable Object
// Storage ('room'): { v, rid, code, status:'open'|'closed', created, touched, closedAt, closeReason, hostId, seq,
//                       players: { [playerId]: { seat, name, th (token SHA-256), joined, lastSeen, ever (connected at least once),
//                                                life?: { seed, age, year, cls, hero, ready, entry } } },
//                       phase?: undefined (lobby) | 'life' | 'war_ready' | 'war', lifeAt?,
//                       war?: { day (highest open day), done: { [playerId]: 1 } (out of the shared clock: dead · war over), cfg: { speed, timer } } }
// M4.1 war data in their own keys (one room key stays small): 'war:roster' { npcs, humans } · 'war:r:<day>' { [playerId]: report } ·
// 'war:w:<day>' / 'war:w:F<day>' the host's world of that night / final night. Only the last WAR_KEEP days are kept.
// Connection state is not stored — it is computed each time from live sockets (getWebSockets + attachment).
// Socket attachment: { st:'anon'|'auth'|'gone', pid, at (open time), w, n (rate window), k (violation count) }
export class CoopRoom {
  constructor(state, env) {
    this.state = state; this.env = env || {};
    this.room = null;
    this.recent = new Map(); // playerId → recent message ids (deduplication, in memory · best effort)
    this.wd = null; // M4.1 war data cache { roster, rep: { day: { pid: report } }, worlds: { key: world } } (loaded on demand)
    state.blockConcurrencyWhile(async () => { this.room = (await state.storage.get('room')) || null; });
    try {
      if (typeof WebSocketRequestResponsePair === 'function' && state.setWebSocketAutoResponse) {
        state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"v":1,"t":"ping"}', '{"v":1,"t":"pong"}'));
      }
    } catch (e) {}
  }
  now() { const f = this.env.__COOP_NOW; return typeof f === 'function' ? f() : Date.now(); } // Changed only in tests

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
    if (this.room) return E('exists', 409); // The same code already exists (open · closed alike)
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
    if (!r) return E('no_room', 404); // Nothing is written to this DO
    if (r.status !== 'open') return E('room_closed', 410);
    if (r.phase) return E('room_started', 409); // M3: nobody joins once the lives have started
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

  // ---- Socket events (Hibernation API)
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
    if (a.st !== 'anon' && a.st !== 'auth') return; // A socket already marked to be closed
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
    // On every message, check the sender is still in this room (the pid in the attachment is the value the server set at hello)
    const r = this.room, p = r && r.players[a.pid];
    if (!r || r.status !== 'open' || !p) return this.drop(ws, a, CLOSE.gone, 'not_member', m.id);
    if (m.id) { // If the same id is sent again, do not run it again
      const seen = this.recent.get(a.pid) || [];
      if (seen.includes(m.id)) return this.send(ws, { t: 'ack', re: m.id, dup: true });
      seen.push(m.id); if (seen.length > 32) seen.shift();
      this.recent.set(a.pid, seen);
    }
    if (m.t === 'sync') return this.send(ws, { t: 'room_state', re: m.id, room: this.view() });
    if (m.t === 'leave') return this.leave(ws, a.pid, m.id);
    if (m.t === 'close') return this.closeRoom(ws, a.pid, m.id);
    if (m.t === 'start_life') return this.startLife(ws, a.pid, m.id);
    if (m.t === 'kick') return this.kick(ws, a.pid, m.playerId, m.id);
    if (m.t === 'host_give') return this.hostGive(ws, a.pid, m.playerId, m.id);
    if (m.t === 'act') return this.act(ws, a, m);
    if (m.t === 'life_progress') return this.progress(ws, a.pid, m);
    if (m.t === 'class_claim') return this.claim(ws, a.pid, m);
    if (m.t === 'life_ready') return this.ready(ws, a.pid, m);
    if (m.t === 'war_start') return this.warStart(ws, a.pid, m);
    if (m.t === 'war_report') return this.warReport(ws, a.pid, m);
    if (m.t === 'war_world') return this.warWorld(ws, a.pid, m);
    if (m.t === 'war_cfg') return this.warCfg(ws, a.pid, m);
    if (m.t === 'war_sync') return this.warSync(ws, a.pid, m.id);
    if (m.t === 'war_put') return this.warPut(ws, a.pid, m);
    if (m.t === 'bt_cmd') return this.btCmd(ws, a.pid, m);
    if (m.t === 'bt_pick') return this.btPick(ws, a.pid, m, false);
    if (m.t === 'bt_react') return this.btPick(ws, a.pid, m, true);
    if (m.t === 'bt_cast') return this.btCast(ws, a.pid, m);
    if (m.t.startsWith('epi_')) return epiMessage(this, ws, a.pid, m); // co-op M5
  }

  // ---- M3: life phase
  you(pid) {
    const r = this.room, p = r.players[pid];
    return { playerId: pid, seat: p.seat, host: pid === r.hostId, ...(p.life ? { seed: p.life.seed, ...(r.place ? { place: r.place } : {}) } : {}) };   // place: everyone in the room is born in the same city
  }
  // Host: everyone in the room starts their life. Seats that never connected are dropped. Each player gets a private seed
  async startLife(ws, pid, id) {
    const r = this.room;
    if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: id });
    if (r.phase) return this.send(ws, { t: 'error', code: 'already_started', re: id });
    const now = this.now(), gone = [];
    for (const k of Object.keys(r.players)) if (!r.players[k].ever) { gone.push({ playerId: k, seat: r.players[k].seat }); delete r.players[k]; }
    for (const k of Object.keys(r.players)) {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647 + 1;
      r.players[k].life = { seed, age: 0, year: 0, cls: null, hero: null, ready: false, entry: null };
    }
    r.place = crypto.getRandomValues(new Uint32Array(1))[0] % 2147483647 + 1;   // one birthplace for the whole room (the engine maps it to a city)
    r.phase = 'life'; r.lifeAt = now; r.touched = now; r.seq++;
    await this.save();
    for (const g of gone) this.broadcast({ t: 'player_left', playerId: g.playerId, seat: g.seat, reason: 'not_started' });
    const room = this.view();
    for (const s of this.state.getWebSockets()) { const sa = att(s); if (sa.st === 'auth' && r.players[sa.pid]) this.send(s, { t: 'life_started', re: sa.pid === pid ? id : undefined, you: this.you(sa.pid), room }); }
    await this.schedule();
  }
  // Host: hand the host role to another connected player
  async hostGive(ws, pid, target, id) {
    const r = this.room;
    if (r.phase === 'war') await this.wload();
    if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: id });
    if (!PID_RE.test(target) || !r.players[target] || target === pid || !this.live(target).length) return this.send(ws, { t: 'error', code: 'bad_player', re: id });
    r.hostId = target; r.seq++; r.touched = this.now();
    await this.save();
    this.broadcast({ t: 'host_changed', playerId: target, from: pid, reason: 'given', re: id, room: this.view() });
    await this.schedule();
  }
  // The next host when the host goes: a connected player first, then players still in the war, then the lowest seat
  nextHost() {
    const r = this.room, done = (r.war && r.war.done) || {};
    const c = Object.entries(r.players).filter(([id]) => id !== r.hostId)
      .sort((a, b) => (this.live(a[0]).length ? 0 : 1) - (this.live(b[0]).length ? 0 : 1) || (!!done[a[0]] - !!done[b[0]]) || a[1].seat - b[1].seat)[0];
    return c ? c[0] : null;
  }
  // Host: remove a player (e.g. a friend who left for good while the others wait). Their class becomes free
  async kick(ws, pid, target, id) {
    const r = this.room;
    if (r.phase === 'war') await this.wload();
    if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: id });
    if (!PID_RE.test(target) || !r.players[target] || target === r.hostId) return this.send(ws, { t: 'error', code: 'bad_player', re: id });
    const p = r.players[target], socks = this.live(target);
    delete r.players[target]; this.recent.delete(target);
    r.seq++; r.touched = this.now();
    const done = this.checkAllReady(), from = this.warAdvance();
    await this.save();
    this.broadcast({ t: 'player_left', playerId: target, seat: p.seat, reason: 'kicked', re: id });
    if (from) this.warOpened(from);
    for (const s of socks) { const sa = att(s); sa.st = 'gone'; setAtt(s, sa); this.send(s, { t: 'error', code: 'kicked' }); try { s.close(CLOSE.gone, 'kicked'); } catch (e) {} }
    if (done) this.announceAllReady();
    await epiAfter(this); // co-op M5: a player who leaves no longer holds the epilogue clock
    await this.schedule();
  }
  lifeOf(ws, pid, id) {
    const r = this.room, p = r.players[pid];
    if (r.phase !== 'life' || !p.life) { this.send(ws, { t: 'error', code: r.phase ? 'wrong_phase' : 'not_started', re: id }); return null; }
    return p.life;
  }
  takenBy(except) { const out = []; for (const [k, p] of Object.entries(this.room.players)) if (k !== except && p.life && p.life.cls) out.push(p.life.cls); return out; }
  async progress(ws, pid, m) {
    const L = this.lifeOf(ws, pid, m.id); if (!L) return;
    if (L.ready) return; // READY: age is frozen
    const age = Math.floor(m.age), year = Math.floor(m.year);
    if (age < 0 || age > 150 || year < 0 || year > 9999) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    if (age === L.age && year === L.year) return;
    L.age = age; L.year = year; this.room.seq++;
    await this.save();
    this.broadcast({ t: 'life_progress', playerId: pid, age, year });
  }
  // A player is about to summon (decided by a dry run on their page). Classes are unique: the first claim wins.
  // Before READY a player may change their claim (e.g. they restarted their life); the old class becomes free
  async claim(ws, pid, m) {
    const L = this.lifeOf(ws, pid, m.id); if (!L) return;
    if (!CLASSES.includes(m.cls) || !HERO_RE.test(m.hero)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    if (L.ready && L.cls !== m.cls) return this.send(ws, { t: 'class_result', re: m.id, ok: false, code: 'already_ready', cls: L.cls });
    const taken = this.takenBy(pid);
    if (taken.includes(m.cls)) return this.send(ws, { t: 'class_result', re: m.id, ok: false, code: 'class_taken', taken });
    if (L.cls === m.cls && L.hero === m.hero) return this.send(ws, { t: 'class_result', re: m.id, ok: true, cls: m.cls });
    L.cls = m.cls; L.hero = m.hero; this.room.seq++;
    await this.save();
    this.send(ws, { t: 'class_result', re: m.id, ok: true, cls: m.cls });
    this.broadcast({ t: 'class_claimed', playerId: pid, cls: m.cls }, ws);
  }
  async ready(ws, pid, m) {
    const L = this.lifeOf(ws, pid, m.id); if (!L) return;
    const e = cleanEntry(m.entry);
    if (!e || !L.cls || e.cls !== L.cls || e.hero !== L.hero) return this.send(ws, { t: 'error', code: 'bad_entry', re: m.id });
    if (L.ready) return this.send(ws, { t: 'ack', re: m.id });
    L.ready = true; L.entry = e; L.age = e.age; L.year = e.year;
    this.room.seq++;
    const done = this.checkAllReady();
    await this.save();
    this.send(ws, { t: 'ack', re: m.id });
    this.broadcast({ t: 'player_ready', playerId: pid, cls: L.cls });
    if (done) this.announceAllReady();
  }
  // Everyone invited and summoned → the war can start (M4). Classes nobody took will be NPC pairs
  checkAllReady() {
    const r = this.room, ps = Object.values(r.players);
    if (r.phase === 'life' && ps.length && ps.every(p => p.life && p.life.ready)) { r.phase = 'war_ready'; r.seq++; return true; }
    return false;
  }
  announceAllReady() {
    const taken = this.takenBy(null), npc = CLASSES.slice(0, 7).filter(c => !taken.includes(c));
    this.broadcast({ t: 'all_ready', npc });
  }

  // ---- M4.1: shared war
  async wload() {
    if (this.wd) return this.wd;
    const all = await this.state.storage.list({ prefix: 'war:' }), d = { roster: null, rep: {}, worlds: {}, boards: {}, bts: {} };
    for (const [k, v] of all) {
      if (k === 'war:roster') d.roster = v;
      else if (k.startsWith('war:r:')) d.rep[+k.slice(6)] = v;
      else if (k.startsWith('war:w:')) d.worlds[k.slice(6)] = v;
      else if (k.startsWith('war:b:')) d.boards[+k.slice(6)] = v;
      else if (k.startsWith('war:bt:')) d.bts[k.slice(7)] = v;
    }
    return (this.wd = d);
  }
  warOf(ws, pid, id) {
    const r = this.room;
    if (r.phase !== 'war' || !r.war) { this.send(ws, { t: 'error', code: 'wrong_phase', re: id }); return null; }
    return r.war;
  }
  // Host, after all_ready: the NPC pairs of this war (built by the host's engine). The server adds the humans from what it stored at READY
  async warStart(ws, pid, m) {
    const r = this.room;
    if (r.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: m.id });
    if (r.phase !== 'war_ready') return this.send(ws, { t: 'error', code: r.phase === 'war' ? 'already_started' : 'wrong_phase', re: m.id });
    const taken = this.takenBy(null), seen = new Set();
    const ok = m.npcs.length <= 12 && m.npcs.every(x => TYPE_OK.o(x) && Number.isInteger(x.i) && x.i > 0 && x.i < 100 && !seen.has(x.i) && seen.add(x.i)
      && CLASSES.includes(x.cls) && !taken.includes(x.cls) && typeof x.hero === 'string' && HERO_RE.test(x.hero));
    if (!ok) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const humans = Object.entries(r.players).sort((a, b) => a[1].seat - b[1].seat).map(([k, p]) => ({ pid: k, name: (p.life.entry && p.life.entry.name) || p.name, cls: p.life.cls, hero: p.life.hero }));
    const roster = { npcs: m.npcs, humans };
    this.wd = { roster, rep: {}, worlds: {}, boards: {}, bts: {} };
    r.phase = 'war'; r.war = { day: 1, done: {}, cfg: { speed: 1, timer: 15 } }; r.touched = this.now(); r.seq++;
    await this.state.storage.put('war:roster', roster);
    await this.save();
    const room = this.view();
    for (const s of this.state.getWebSockets()) { const sa = att(s); if (sa.st === 'auth' && r.players[sa.pid]) this.send(s, { t: 'war_started', re: sa.pid === pid ? m.id : undefined, day: 1, cfg: r.war.cfg, roster, room }); }
  }
  // A player's dawn report of night `day` ({ me, pairs }); me.done = they left the shared clock (dead · their war is over)
  async warReport(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    const day = m.day, rp = m.report;
    if (!Number.isInteger(day) || day < 1 || day > W.day || !TYPE_OK.o(rp.me) || (rp.pairs !== undefined && !TYPE_OK.o(rp.pairs))) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    if (W.done[pid]) return this.send(ws, { t: 'ack', re: m.id });
    const d = await this.wload(), R = d.rep[day] || (d.rep[day] = {}), old = R[pid];
    if (old) { // a second report of the same night (the player died or ended after the first one): later changes on top
      const pairs = { ...(old.pairs || {}) };
      for (const [i, x] of Object.entries(rp.pairs || {})) pairs[i] = { ...(pairs[i] || {}), ...x };
      R[pid] = { me: rp.me, pairs };
    } else R[pid] = { me: rp.me, pairs: rp.pairs || {} };
    if (rp.me.done) W.done[pid] = 1;
    if (rp.me.dead) (W.dead || (W.dead = {}))[pid] = 1; // co-op M5: a dead master is a spectator after the war
    this.room.seq++; this.room.touched = this.now();
    const from = this.warAdvance();
    await this.state.storage.put('war:r:' + day, R);
    await this.save();
    this.send(ws, { t: 'ack', re: m.id });
    if (rp.me.done) this.broadcast({ t: 'war_out', playerId: pid });
    if (from) this.warOpened(from);
    await epiAfter(this); // co-op M5: the last player out of the war opens the epilogue
  }
  // Open every day whose previous night all players still in the war have reported. Returns the day before the first newly opened one (or 0)
  warAdvance() {
    const r = this.room, W = r.war, d = this.wd;
    if (r.phase !== 'war' || !W || !d) return 0;
    const from = W.day;
    for (;;) {
      const live = Object.keys(r.players).filter(k => !W.done[k]);
      if (!live.length || W.day >= WAR_DAYS) break;
      const R = d.rep[W.day] || {};
      if (!live.every(k => R[k])) break;
      W.day++;
    }
    if (W.day === from) return 0;
    r.seq++; r.touched = this.now();
    this.warPrune();
    return from;
  }
  warPrune() {
    const W = this.room.war, d = this.wd, keep = W.day - WAR_KEEP;
    for (const n of Object.keys(d.rep)) if (+n < keep) { delete d.rep[n]; this.state.storage.delete('war:r:' + n); }
    for (const k of Object.keys(d.worlds)) if (+k.replace('F', '') < keep) { delete d.worlds[k]; this.state.storage.delete('war:w:' + k); }
    for (const n of Object.keys(d.boards)) if (+n < keep) { delete d.boards[n]; this.state.storage.delete('war:b:' + n); }
    for (const [k, b] of Object.entries(d.bts)) if (b.day < keep) { delete d.bts[k]; this.sims && this.sims.delete(k); this.state.storage.delete('war:bt:' + k); }
  }
  // Days from+1 … day are open: everyone learns the day; the host also gets the reports of the nights before (to merge into the world)
  warOpened(from) {
    const r = this.room, W = r.war, d = this.wd, room = this.view();
    const reports = {};
    for (let n = from; n < W.day; n++) reports[n] = Object.entries(d.rep[n] || {}).map(([k, report]) => ({ pid: k, report }));
    for (const s of this.state.getWebSockets()) {
      const sa = att(s); if (sa.st !== 'auth' || !r.players[sa.pid]) continue;
      this.send(s, { t: 'war_day', day: W.day, ...(sa.pid === r.hostId ? { reports } : {}), room });
    }
  }
  // Host: the NPC pairs' night (kind 'n') or the final night (kind 'f') for everyone
  async warWorld(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    if (this.room.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: m.id });
    if (!Number.isInteger(m.day) || m.day < 1 || m.day > W.day || (m.kind !== 'n' && m.kind !== 'f') || !Array.isArray(m.world.pairs)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const d = await this.wload(), key = (m.kind === 'f' ? 'F' : '') + m.day;
    if (d.worlds[key]) return this.send(ws, { t: 'ack', re: m.id, dup: true, world: d.worlds[key] }); // M4.2: first world wins (duels were drawn from it)
    d.worlds[key] = m.world;
    await this.state.storage.put('war:w:' + key, m.world);
    this.send(ws, { t: 'ack', re: m.id });
    this.broadcast({ t: 'war_world', key, world: m.world }, ws);
  }
  // Host: time speed and the decision time limit (seconds) for everyone
  async warCfg(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    if (this.room.hostId !== pid) return this.send(ws, { t: 'error', code: 'forbidden', re: m.id });
    W.cfg = { speed: Math.min(8, Math.max(0.25, m.speed)), timer: Math.round(Math.min(120, Math.max(5, m.timer))) };
    this.room.seq++;
    await this.save();
    this.broadcast({ t: 'war_cfg', cfg: W.cfg, re: m.id });
  }
  // After a (re)connect: everything a page needs to continue the war
  async warSync(ws, pid, id) {
    const W = this.warOf(ws, pid, id); if (!W) return;
    const d = await this.wload(), r = this.room, reports = {};
    if (pid === r.hostId) for (const n of Object.keys(d.rep)) reports[n] = Object.entries(d.rep[n]).filter(([k]) => k !== pid).map(([k, report]) => ({ pid: k, report }));
    const boards = {}; for (const [n, B] of Object.entries(d.boards)) boards[n] = B.s;
    const bts = {}; for (const [k, b] of Object.entries(d.bts)) bts[k] = this.btPub(b);
    this.send(ws, { t: 'war_state', re: id, day: W.day, cfg: W.cfg, done: Object.keys(W.done), roster: d.roster, worlds: d.worlds, boards, bts, ...(pid === r.hostId ? { reports } : {}), room: this.view() });
  }
  // M4.2: the night board — small per-player values everyone sees: intents ('i'), duel cards ('c:<key>'), duel moves ('m:<key>:<round>').
  // First write wins: a page that replays the night gets its earlier value back. as = another player's slot (an absent player must not hold
  // the others up): 'down' for a player already out of the war (or out of the room), at once; otherwise only 'auto', and only after the
  // writer's own value in that slot waited longer than the decision time + 8 s
  async warPut(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    const who = m.as || pid, d = await this.wload(), inRoster = !!(d.roster && d.roster.humans.some(h => h.pid === who));
    if (!Number.isInteger(m.day) || m.day < 1 || m.day > W.day || !SLOT_RE.test(m.slot) || m.slot.startsWith('r:') || JSON.stringify(m.val).length > VAL_MAX || !inRoster || (who === pid && m.val === 'down')) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const B = d.boards[m.day] || { s: {}, t: {} }, S = B.s[m.slot] || {}, T = B.t[m.slot] || {};
    if (S[who] !== undefined) return this.send(ws, { t: 'ack', re: m.id, dup: true, val: S[who] });
    const gone = W.done[who] || !this.room.players[who];
    if (who !== pid && !(m.val === 'down' && gone) && (m.val !== 'auto' || T[pid] === undefined || this.now() - T[pid] < (W.cfg.timer + 8) * 1000)) return this.send(ws, { t: 'error', code: 'too_early', re: m.id });
    if (!B.s[m.slot] && Object.keys(B.s).length >= BOARD_MAX) return this.send(ws, { t: 'error', code: 'board_full', re: m.id });
    S[who] = m.val; T[who] = this.now(); B.s[m.slot] = S; B.t[m.slot] = T; d.boards[m.day] = B;
    this.room.touched = this.now();
    await this.state.storage.put('war:b:' + m.day, B);
    this.send(ws, { t: 'ack', re: m.id, val: m.val });
    this.broadcast({ t: 'war_put', day: m.day, slot: m.slot, pid: who, val: m.val }, ws);
    if (m.slot.startsWith('c:') && Object.keys(S).length >= 2) await this.btStart(m.day, m.slot.slice(2), S);
  }

  // ---- C2: real-time battles (lockstep). A battle is { day, key, a, b (player ids → sides 'a' · 'b'), setup, t0, ms, cmds: [[n, cmd]], end }
  // in 'war:bt:<key>'. Step n of the core happens at t0 + n·ms; a command stamped n is pushed after n steps, on the server and on every page.
  // The server's own core state (this.sims) is only a cache: it can always be rebuilt from the record by replay.
  btMs() { const f = +this.env.COOP_BT_FAST; return BT_MS / (f > 0 && f <= 100 ? f : 1); }
  btSide(card, h) { // a duel card from the board → one side of the battle (the hero always from the roster, never from the card)
    const n = (x, lo, hi, d) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : d);
    const auto = card === 'auto', c = auto ? {} : card;
    // C3: the master's life — magecraft as { combat spell: level 1–4 } (at most 3), martial arts level, health
    const ml = {}; if (TYPE_OK.o(c.magic)) for (const [k, v] of Object.entries(c.magic).slice(0, CombatTurn.MAX_SPELLS)) if (Object.hasOwn(CombatTurn.SPELLS, k) || Object.hasOwn(CombatCore.MAGIC, k)) ml[k] = n(v, 1, 4, 1);
    const pas = {}; if (!auto && TYPE_OK.o(c.pas)) for (const [k, v] of Object.entries(c.pas).slice(0, 8)) if (Object.hasOwn(CombatTurn.PASSIVE, k)) pas[k] = n(v, 1, 4, 1);   // arts that work by themselves
    const magic = auto ? undefined : Object.keys(ml);
    return { human: !auto, master: { name: STR(h.name, 24) || 'Master', seals: n(c.seals, 0, 3, auto ? 1 : 3), circuits: n(c.circ, 0, 100, 50), hpPct: n(c.mhp, 1, 100, 100),
      ...(magic ? { magic, magicLv: ml } : {}), ...(Object.keys(pas).length ? { pas } : {}), body: n(c.body, 0, 4, 0), ...(c.relic === 1 ? { relic: 1 } : {}),
      ...(!auto && TYPE_OK.o(c.kill) && typeof c.kill.k === 'string' && Object.hasOwn(CombatTurn.KILL, c.kill.k) ? { kill: { k: c.kill.k, lv: n(c.kill.lv, 1, 3, 1) } } : {}) },   // a master art that reaches the enemy master   // C6: summoned with the servant's own relic (Avalon)
      servants: [{ hero: h.hero, hpPct: n(c.hp, 1, 100, auto ? 60 : 100), sm: n(c.sm, 0, 100, auto ? 50 : 80), trust: n(c.trust, 0, 100, 50), compat: n(c.fit, 0, 100, 50),
        ...(!auto && TYPE_OK.o(c.bond) && (c.bond.t === 'love' || c.bond.t === 'friend') ? { bond: { t: c.bond.t, s: n(c.bond.s, 1, 3, 1) } } : {}) }] };   // the bond of the life (affection · friendship)
  }
  // Who is in a meeting: the 'with' list on the cards (C4: up to 7 masters; every engine's card names the same list — a 'down' card too).
  // 'auto' / 'down' strings written by the room carry no list. The battle starts once every one of them has a card on the board
  btWho(S) {
    const roster = this.wd.roster.humans.map(h => h.pid);
    for (const v of Object.values(S)) if (TYPE_OK.o(v) && Array.isArray(v.with) && v.with.length >= 2 && v.with.length <= MAX_PLAYERS && new Set(v.with).size === v.with.length && v.with.every(p => roster.includes(p))) return v.with.slice().sort();
    return null;
  }
  async btStart(day, key, S) {
    const d = this.wd; if (d.bts[key] || (d.boards[day] && d.boards[day].s['r:' + key])) return;
    const pids = this.btWho(S); if (!pids || !pids.every(p => S[p] !== undefined)) return;
    const hs = pids.map(p => d.roster.humans.find(h => h.pid === p)), ok = p => S[p] === 'auto' || (TYPE_OK.o(S[p]) && !S[p].down);
    const live = pids.filter(ok);
    // fewer than two servants able to fight (or a hero the core does not know): no battle, the one still standing (if any) wins
    if (live.length < 2 || !hs.every(h => h && CombatCore.HER.HEROES[h.hero])) return this.btResult({ day, key, ps: pids }, { win: live.length === 1 ? live[0] : null, winners: live.length === 1 ? live : [], t: 0, none: 1, sides: {} });
    const card = Object.values(S).find(v => TYPE_OK.o(v) && TYPE_OK.o(v.team)) || {}, team = p => (card.team && typeof card.team[p] === 'string' ? card.team[p].slice(0, 8) : undefined);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] | 0 || 1;
    const sides = live.map(p => ({ id: BT_IDS[pids.indexOf(p)], ...(team(p) ? { team: team(p) } : {}), ...this.btSide(S[p], hs[pids.indexOf(p)]) }));
    // C12: what each master knows about the other servants (from their card; a master who sent none: the class, which everyone sees)
    for (const p of live) { const c = TYPE_OK.o(S[p]) && TYPE_OK.o(S[p].know) ? S[p].know : {}, sd = sides.find(x => x.id === BT_IDS[pids.indexOf(p)]);
      sd.know = Object.fromEntries(live.filter(q => q !== p).map(q => [BT_IDS[pids.indexOf(q)], typeof c[q] === 'number' && Number.isFinite(c[q]) ? Math.min(100, Math.max(0, Math.round(c[q]))) : 45])); }
    // C7: where it happens — the final night on the Greater Grail's ground · a raid at the raided master's hideout (a Caster defending it
    // fights inside its workshop) · a chance meeting somewhere in the city at night
    const def = card.team ? live.find(p => team(p) === '2') : null, dh = def && CombatCore.HER.HEROES[hs[pids.indexOf(def)].hero];
    const env = key.startsWith('F') ? { terrain: 'grail' } : def ? { terrain: 'hideout', ...(dh && dh.cls === 'caster' ? { workshop: BT_IDS[pids.indexOf(def)] } : {}) }
      : { terrain: ['street', 'park', 'forest', 'river'][(seed >>> 0) % 4] };
    const raid = !key.startsWith('F') && Object.values(S).some(v => TYPE_OK.o(v) && v.raid === 1);   // a raid on a master's hideout: more turns
    const setup = { seed, noEscape: key.startsWith('F'), env, sides, ...(raid ? { maxTurns: CombatTurn.RAID_TURNS } : {}) };
    const ms = this.btMs(), b = { day, key, ps: pids, a: pids[0], b: pids[1], setup, t0: this.now() + BT_WAIT * ms / BT_MS, ms, cmds: [], end: null };
    if (this.btTurns()) Object.assign(b, { mode: 'turn', inputs: [], pend: {}, dl: b.t0 + this.btSpan(BT_TURN_MS) });   // C12
    d.bts[key] = b;
    await this.state.storage.put('war:bt:' + key, b);
    this.broadcast({ t: 'bt_start', ...this.btPub(b) });
    await this.schedule();
  }
  // ---- C12: turn battles. A battle record also holds { mode: 'turn', inputs: [[turn, 'c' | 'r' | 'done', side | window id, value, window id?]],
  // pend: { side: choice } (this turn's choices so far — never sent before the turn resolves), dl: the deadline of this turn or window }.
  btTurns() { return this.env.COOP_BT_MODE !== 'rt'; }
  btSpan(ms) { const f = +this.env.COOP_BT_FAST; return ms / (f > 0 && f <= 100 ? f : 1); }
  btPub(b) { const { pend, ...x } = b; return { ...x, ...(b.mode === 'turn' ? { chosen: Object.keys(pend || {}) } : {}), now: this.now() }; }
  btTsim(b) { // the server's turn-core state of a battle: rebuilt from its inputs when not cached
    if (b.end) return null;
    const sims = this.sims || (this.sims = new Map());
    let st = sims.get(b.key);
    if (!st) { st = CombatTurn.replay(b.setup, b.inputs); sims.set(b.key, st); }
    return st;
  }
  // The sides still to answer: this turn's human sides with a servant able to act · the sides in an open reaction window
  // A side that let the time run out on 2 turns in a row is away: nobody waits for it any more (its servant acts alone) until it chooses again
  btWaiting(b, st) { const m = b.miss || {}; return CombatTurn.waiting(st).filter(s => b.pend[s] === undefined && (m[s] | 0) < 2); }
  async btPick(ws, pid, m, react) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    const d = await this.wload(), b = d.bts[m.key];
    const me = b ? (b.ps || [b.a, b.b]).indexOf(pid) : -1, side = BT_IDS[me];
    if (!b || b.mode !== 'turn' || me < 0 || !b.setup.sides.some(s => s.id === side)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const st = this.btTsim(b);
    if (!st || st.over) { await this.btTick(); return this.send(ws, { t: 'error', code: 'battle_over', re: m.id }); }
    if (this.now() < b.t0) return this.send(ws, { t: 'error', code: 'too_early', re: m.id });
    if (b.pend[side] !== undefined) return this.send(ws, { t: 'ack', re: m.id, dup: true });
    if (!react) {
      if (st.phase !== 'choose' || !CombatTurn.waiting(st).includes(side)) return this.send(ws, { t: 'error', code: 'bad_phase', re: m.id });
      const p = m.pick, c = {};   // only plain fields reach the core; the core drops what this side may not do this turn
      for (const f of ['cmd', 'tgt', 'at', 'skill', 'alt']) if (typeof p[f] === 'string' && p[f].length <= 32) c[f] = p[f];
      if (p.ab === 1 || p.ab === true) c.ab = 1;   // the class ability rides on the card
      if (TYPE_OK.o(p.master) && ['kill', 'talk', 'truce'].includes(p.master.k)) c.master = { k: p.master.k };   // a master art at the enemy master · talk · accepting a truce
      else if (TYPE_OK.o(p.master) && ['spell', 'seal'].includes(p.master.k)) { const v = p.master.k === 'spell' ? p.master.spell : p.master.seal; if (typeof v === 'string' && v.length <= 32) c.master = { k: p.master.k, [p.master.k]: v }; }
      if (!CombatTurn.choose(st, side, c)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
      b.pend[side] = st.pick[side]; delete st.pick[side];   // kept aside until the turn resolves (the cached state stays as the inputs say)
    } else {
      const w = st.win;
      if (st.phase !== 'window' || !w || m.win !== w.id || !w.sides.includes(side) || !(w.opts[side] || []).includes(m.choice)) return this.send(ws, { t: 'error', code: 'bad_phase', re: m.id });
      b.pend[side] = m.choice;
    }
    await this.state.storage.put('war:bt:' + b.key, b);
    this.send(ws, { t: 'ack', re: m.id });
    this.broadcast({ t: 'bt_chosen', key: b.key, side, now: this.now() });   // who has chosen — never what
    if (!this.btWaiting(b, st).length) await this.btCommit(b, st);
  }
  // A spell cast at once while the sides choose: the core checks it (mana · cooldown · one a turn), it goes into the record right away and
  // every page plays it (bt_cast) — the choices of the turn are still hidden
  async btCast(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    const d = await this.wload(), b = d.bts[m.key];
    const me = b ? (b.ps || [b.a, b.b]).indexOf(pid) : -1, side = BT_IDS[me];
    if (!b || b.mode !== 'turn' || me < 0 || !b.setup.sides.some(s => s.id === side) || m.spell.length > 32 || m.tgt.length > 8) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const st = this.btTsim(b);
    if (!st || st.over) return this.send(ws, { t: 'error', code: 'battle_over', re: m.id });
    if (this.now() < b.t0) return this.send(ws, { t: 'error', code: 'too_early', re: m.id });
    if (st.phase !== 'choose') return this.send(ws, { t: 'error', code: 'bad_phase', re: m.id });
    const x = { spell: m.spell, tgt: m.tgt };
    if (!CombatTurn.cast(st, side, x.spell, x.tgt)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const input = [st.t, 's', side, x];
    b.inputs.push(input);
    await this.state.storage.put('war:bt:' + b.key, b);
    this.send(ws, { t: 'ack', re: m.id });
    this.broadcast({ t: 'bt_cast', key: b.key, input, now: this.now() });
    if (st.over) await this.btTick();   // the spell ended the battle: the result goes out now, not at the next tick
  }
  // Every choice is in (or the time ran out): the inputs of this step go into the record, the turn core resolves, everyone gets them
  async btCommit(b, st) {
    const t = st.t, add = [];
    const miss = b.miss || (b.miss = {});   // away tracking: a side that did not answer in time misses a turn, any answer clears it
    for (const sd of CombatTurn.waiting(st)) miss[sd] = b.pend[sd] === undefined ? (miss[sd] | 0) + 1 : 0;
    if (st.phase === 'choose') {
      for (const s of Object.keys(b.pend).sort()) { add.push([t, 'c', s, b.pend[s]]); CombatTurn.choose(st, s, b.pend[s]); }
      add.push([t, 'done', 0]);
    } else if (st.phase === 'window' && st.win) {
      const id = st.win.id;
      for (const s of Object.keys(b.pend).sort()) { add.push([t, 'r', s, b.pend[s], id]); CombatTurn.react(st, s, b.pend[s]); }
      add.push([t, 'done', id]);
    } else return;
    const r = CombatTurn.resolve(st);
    b.inputs.push(...add); b.pend = {};
    const left = st.over ? [] : this.btWaiting(b, st);   // nobody left to wait for (every side still to answer is away): play the turn out and go on
    b.dl = this.now() + this.btSpan(BT_PLAY_MS + (left.length ? (r === 'window' ? BT_WIN_MS : BT_TURN_MS) : 1000));
    const away = Object.keys(b.miss).filter(sd => b.miss[sd] >= 2);
    await this.state.storage.put('war:bt:' + b.key, b);
    this.broadcast({ t: 'bt_turn', key: b.key, inputs: add, dl: b.dl, ...(away.length ? { away } : {}), now: this.now() });
  }
  btSim(b) { // the server's core state of a battle, advanced to now (null after the end)
    if (b.end) return null;
    const sims = this.sims || (this.sims = new Map());
    let st = sims.get(b.key);
    if (!st) { st = CombatCore.create(b.setup); sims.set(b.key, st); }
    const n = Math.max(0, Math.floor((this.now() - b.t0) / b.ms));
    CombatCore.advance(st, b.cmds, n);
    return st;
  }
  async btCmd(ws, pid, m) {
    const W = this.warOf(ws, pid, m.id); if (!W) return;
    const d = await this.wload(), b = d.bts[m.key];
    if (b && b.mode === 'turn') return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });   // C12: a turn battle takes bt_pick
    const me = b ? (b.ps || [b.a, b.b]).indexOf(pid) : -1;
    if (!b || me < 0 || !b.setup.sides.some(s => s.id === BT_IDS[me])) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    const st = this.btSim(b);
    if (!st || st.over) { await this.btTick(); return this.send(ws, { t: 'error', code: 'battle_over', re: m.id }); }
    if (b.cmds.length >= BT_CMDS) return this.send(ws, { t: 'error', code: 'too_many', re: m.id });
    const c = m.cmd, cmd = { side: BT_IDS[me], k: c.k };
    if (!BT_K.has(c.k)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    for (const f of BT_F) if (c[f] !== undefined) { if (typeof c[f] !== 'string' || c[f].length > 32) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id }); cmd[f] = c[f]; }
    const last = b.cmds.length ? b.cmds[b.cmds.length - 1][0] : 0, n = Math.max(st.n + BT_LEAD, last, Math.floor((this.now() - b.t0) / b.ms) + BT_LEAD, BT_LEAD);
    b.cmds.push([n, cmd]);
    await this.state.storage.put('war:bt:' + b.key, b);
    this.send(ws, { t: 'ack', re: m.id, n });
    this.broadcast({ t: 'bt_cmd', key: b.key, n, cmd, now: this.now() });
  }
  // Every second while battles run (and on each command): a battle whose core says it is over gets its result on the board ('r:<key>')
  async btTick() {
    const d = this.wd; if (!d) return;
    for (const b of Object.values(d.bts)) {
      const turn = b.mode === 'turn', st = turn ? this.btTsim(b) : this.btSim(b); if (!st) continue;
      if (turn && !st.over && this.now() >= b.dl) await this.btCommit(b, st);   // C12: time is up — the servants decide for the ones who did not
      if (!st.over) continue;
      const ps = b.ps || [b.a, b.b], sm = (turn ? CombatTurn : CombatCore).summary(st), pid = s => (s ? ps[BT_IDS.indexOf(s)] || null : null);
      let team = sm.team;
      if (team == null && b.setup.noEscape) { // the final night has a winner: the team with the most servant HP still standing
        const score = {}; for (const [id, x] of Object.entries(sm.sides)) score[x.team] = (score[x.team] || 0) + (x.alive && !x.gone ? 1000 + x.hp : 0);
        team = Object.keys(score).sort((p, q) => score[q] - score[p] || (p < q ? -1 : 1))[0];
      }
      const winners = Object.entries(sm.sides).filter(([, x]) => team != null && x.team === team).map(([id]) => pid(id));
      const sides = {}; for (const [id, x] of Object.entries(sm.sides)) sides[pid(id)] = x;
      const res = { win: winners[0] || null, winners, team, t: sm.t, timeout: sm.timeout, ...(sm.truce ? { truce: true } : {}), sides, ...(turn ? { turns: sm.turns } : {}) };
      this.sims.delete(b.key);
      await this.btResult(b, res);
    }
  }
  async btResult(b, res) { // the result on the board ('r:<key>', written by the server only) and to everyone
    const d = this.wd; b.end = res;
    if (b.setup) await this.state.storage.put('war:bt:' + b.key, b);
    const B = d.boards[b.day] || { s: {}, t: {} }, slot = 'r:' + b.key;
    B.s[slot] = { _: res }; B.t[slot] = { _: this.now() }; d.boards[b.day] = B;
    await this.state.storage.put('war:b:' + b.day, B);
    this.broadcast({ t: 'war_put', day: b.day, slot, pid: '_', val: res });
    this.broadcast({ t: 'bt_end', key: b.key, res });
  }

  async hello(ws, m) {
    if (!TOKEN_RE.test(m.token)) return this.drop(ws, att(ws), CLOSE.auth, 'bad_token', m.id);
    const th = await sha(m.token);
    // (after await) re-check against the current state; from here until save, nothing is awaited
    const a = att(ws);
    if (a.st !== 'anon') return;
    const r = this.room;
    if (!r || r.status !== 'open') return this.drop(ws, a, CLOSE.closed, 'room_closed', m.id);
    const pid = Object.keys(r.players).find(k => r.players[k].th === th);
    if (!pid) return this.drop(ws, a, CLOSE.auth, 'bad_token', m.id);
    const p = r.players[pid], now = this.now();
    // If the same person is already attached, the new socket wins. The old socket is closed with 'replaced' and no disconnect notice is sent
    const olds = this.live(pid, ws);
    for (const o of olds) { const oa = att(o); oa.st = 'gone'; setAtt(o, oa); this.send(o, { t: 'error', code: 'replaced' }); try { o.close(CLOSE.replaced, 'replaced'); } catch (e) {} }
    a.st = 'auth'; a.pid = pid; a.k = 0; setAtt(ws, a);
    const ev = olds.length ? null : p.ever ? 'player_reconnected' : 'player_connected';
    p.ever = true; p.lastSeen = now; r.touched = now;
    if (ev) r.seq++;
    await this.save();
    this.send(ws, { t: 'welcome', re: m.id, you: this.you(pid), room: this.view() });
    if (ev) this.broadcast({ t: ev, playerId: pid, seat: p.seat }, ws);
    await this.schedule();
  }

  async leave(ws, pid, id) {
    const r = this.room;
    if (r.phase === 'war') await this.wload();
    if (pid === r.hostId) {   // once the lives started, a leaving host hands the role to the next player first (in the lobby or alone: close the room instead)
      const next = r.phase ? this.nextHost() : null; if (!next) return this.send(ws, { t: 'error', code: 'host_cannot_leave', re: id });
      r.hostId = next; r.seq++;
      this.broadcast({ t: 'host_changed', playerId: next, from: pid, reason: 'host_left' });
    }
    const p = r.players[pid];
    const socks = this.live(pid);
    delete r.players[pid]; this.recent.delete(pid); // The token goes away too
    r.seq++; r.touched = this.now();
    const done = this.checkAllReady(), from = this.warAdvance(); // M3: the one everybody was waiting for left
    await this.save();
    this.broadcast({ t: 'player_left', playerId: pid, seat: p.seat, reason: 'left', re: id });
    if (from) this.warOpened(from);
    for (const s of socks) { const sa = att(s); sa.st = 'gone'; setAtt(s, sa); try { s.close(CLOSE.left, 'left'); } catch (e) {} }
    if (done) this.announceAllReady();
    await epiAfter(this); // co-op M5: a player who leaves no longer holds the epilogue clock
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
    for (const p of Object.values(r.players)) p.th = null; // Token invalidated
    r.seq++;
    await this.save();
    this.broadcast({ t: 'room_closed', reason, re: id });
    for (const s of this.state.getWebSockets()) { const sa = att(s); sa.st = 'gone'; setAtt(s, sa); try { s.close(CLOSE.closed, 'room_closed'); } catch (e) {} }
    this.recent.clear();
    await this.schedule();
  }

  // The server closes the socket. If it was an authenticated socket and that person has no other socket, announce the disconnect
  async drop(ws, a, code, why, id) {
    const was = a.st === 'auth' ? a.pid : null;
    a.st = 'gone'; setAtt(ws, a);
    this.send(ws, { t: 'error', code: why, re: id });
    try { ws.close(code, why); } catch (e) {}
    if (was) await this.lost(was, ws);
  }
  // Disconnect from the client side (normal · abnormal alike)
  async onGone(ws) {
    const a = att(ws);
    if (a.st === 'gone') return; // Already handled by the server (replace · leave · close · kick)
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

  // ---- Alarm: auth timeout · empty reserved seats · long-empty rooms · deleting closed-room records
  async alarm() {
    const now = this.now();
    for (const s of this.state.getWebSockets()) {
      const a = att(s);
      if (a.st === 'anon' && now - a.at >= TIMES.auth) { a.st = 'gone'; setAtt(s, a); this.send(s, { t: 'error', code: 'auth_timeout' }); try { s.close(CLOSE.timeout, 'auth_timeout'); } catch (e) {} }
    }
    const r = this.room;
    if (r && r.status === 'closed' && now - r.closedAt >= TIMES.tomb) return this.wipe();
    if (r && r.status === 'open' && r.phase === 'war') { await this.wload(); await this.btTick(); } // C2: battles that ended
    if (r && r.status === 'open') {
      const host = r.players[r.hostId];
      if (host && !host.ever && now - host.joined >= TIMES.reserve) return this.shut('host_absent'); // Do not hand over a room without a host
      for (const pid of Object.keys(r.players)) {
        const p = r.players[pid];
        if (pid === r.hostId || p.ever || now - p.joined < TIMES.reserve) continue;
        delete r.players[pid]; r.seq++; r.touched = now;
        await this.save();
        this.broadcast({ t: 'player_left', playerId: pid, seat: p.seat, reason: 'expired' });
      }
      await this.hostMove(now);
      if (!this.liveAll().size && now - r.touched >= TIMES.idle) return this.wipe();
    }
    await this.schedule();
  }
  // The host went away (closed the tab, lost the connection) and did not come back in TIMES.hostMove: the room gets a new host,
  // the connected player with the lowest seat (players still in the war first), so the shared war does not wait forever for its worlds.
  async hostMove(now) {
    const r = this.room, h = r.players[r.hostId];
    if (!h || !h.ever || this.live(r.hostId).length || now - (h.lastSeen || 0) < TIMES.hostMove) return false;
    const done = (r.war && r.war.done) || {};
    const next = Object.entries(r.players).filter(([id]) => id !== r.hostId && this.live(id).length)
      .sort((a, b) => (!!done[a[0]] - !!done[b[0]]) || a[1].seat - b[1].seat)[0];
    if (!next) return false;
    const from = r.hostId; r.hostId = next[0]; r.seq++; r.touched = now;
    await this.save();
    this.broadcast({ t: 'host_changed', playerId: r.hostId, from, reason: 'host_away', room: this.view() });
    return true;
  }
  async wipe() {
    for (const s of this.state.getWebSockets()) { const a = att(s); a.st = 'gone'; setAtt(s, a); try { s.close(CLOSE.gone, 'room_gone'); } catch (e) {} }
    this.room = null; this.recent.clear();
    await this.state.storage.deleteAll(); // The alarm is deleted too
    try { await this.state.storage.deleteAlarm(); } catch (e) {}
  }
  async schedule() {
    const r = this.room, t = [];
    for (const s of this.state.getWebSockets()) { const a = att(s); if (a.st === 'anon') t.push(a.at + TIMES.auth); }
    if (r && r.status === 'closed') t.push(r.closedAt + TIMES.tomb);
    if (r && r.status === 'open') {
      for (const p of Object.values(r.players)) if (!p.ever) t.push(p.joined + TIMES.reserve);
      if (!this.liveAll().size) t.push(r.touched + TIMES.idle);
      const h = r.players[r.hostId]; if (h && h.ever && !this.live(r.hostId).length && this.liveAll().size) t.push((h.lastSeen || 0) + TIMES.hostMove);
      if (r.phase === 'war' && Object.values((await this.wload()).bts).some(b => !b.end)) t.push(this.now() + 1000); // C2: a battle is running
    }
    if (!r && !t.length) return; // Nothing is written for a nonexistent room (wrong code)
    if (!t.length) { await this.state.storage.deleteAlarm(); return; }
    const at = Math.min(...t), cur = await this.state.storage.getAlarm();
    if (cur !== at) await this.state.storage.setAlarm(at);
  }

  // ---- State
  async save() { await this.state.storage.put('room', this.room); }
  live(pid, except) { return this.state.getWebSockets().filter(s => s !== except && s.readyState !== 2 && s.readyState !== 3 && (a => a.st === 'auth' && a.pid === pid)(att(s))); }
  // What a player's page is doing now (kept on the socket, so it is gone with the connection and survives hibernation); sent only on change
  act(ws, a, m) {
    if (!ACTS.has(m.a)) return this.send(ws, { t: 'error', code: 'bad_field', re: m.id });
    if (a.act === m.a) return;
    a.act = m.a; setAtt(ws, a);
    this.broadcast({ t: 'player_act', playerId: a.pid, a: m.a });
  }
  acts() { const out = {}; for (const s of this.state.getWebSockets()) { if (s.readyState === 2 || s.readyState === 3) continue; const a = att(s); if (a.st === 'auth' && a.act) out[a.pid] = a.act; } return out; }
  liveAll() {
    const out = new Set();
    for (const s of this.state.getWebSockets()) { if (s.readyState === 2 || s.readyState === 3) continue; const a = att(s); if (a.st === 'auth') out.add(a.pid); }
    return out;
  }
  // The room view sent out — never includes tokens (hashes included)
  view() {
    const r = this.room; if (!r) return null;
    const on = this.liveAll(), acts = this.acts();
    const players = Object.keys(r.players).map(id => {
      const p = r.players[id];
      const L = p.life, life = L ? { age: L.age, year: L.year, cls: L.cls, ready: L.ready } : undefined;
      return { playerId: id, seat: p.seat, name: p.name, host: id === r.hostId, status: on.has(id) ? 'connected' : p.ever ? 'disconnected' : 'reserved', life, ...(acts[id] ? { act: acts[id] } : {}) };
    }).sort((x, y) => x.seat - y.seat);
    const lifeV = r.phase ? { phase: r.phase, taken: this.takenBy(null) } : {};
    if (r.war) lifeV.war = { day: r.war.day, done: Object.keys(r.war.done), cfg: r.war.cfg };
    if (r.epi) lifeV.epi = epiView(r); // co-op M5
    return { code: r.code, status: r.status, max: MAX_PLAYERS, hostId: r.hostId, players, closeReason: r.closeReason || undefined, ...lifeV };
  }
  send(ws, msg) { try { ws.send(JSON.stringify({ v: PROTOCOL_VERSION, seq: this.room ? this.room.seq : 0, ...msg })); } catch (e) {} }
  broadcast(msg, except) {
    const full = { ...msg, room: this.view() };
    for (const s of this.state.getWebSockets()) if (s !== except && att(s).st === 'auth') this.send(s, full);
  }
}
