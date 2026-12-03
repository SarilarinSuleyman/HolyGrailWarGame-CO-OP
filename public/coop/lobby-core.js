// co-op M2.1 대기실 클라이언트 — 화면 없는 부분 (브라우저 · Node 공통).
// 서버(src/coop/room.js, 프로토콜 src/coop/PROTOCOL.md v1)와 이야기하고 상태를 만든다. 그리기는 lobby.js.
// 클라이언트는 아무것도 주장하지 않는다: 내가 누구인지(playerId · 자리 · 방장)는 서버의 welcome, 방 모습은 서버의 room 스냅숏만 믿는다.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.CoopLobby = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const V = 1, MAX = 7;
  const SESSION_KEY = 'cupnight.coop.session.v1';
  const CODE_RE = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
  const NAME_RE = /^[0-9A-Za-z가-힣ぁ-んァ-ヶー一-龯 .·'-]{1,20}$/;
  const normCode = s => (typeof s === 'string' ? s.toUpperCase().replace(/[\s-]/g, '') : '');
  const cleanName = s => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
  const nameOk = s => NAME_RE.test(cleanName(s));
  const codeOk = s => CODE_RE.test(normCode(s));

  // 세션: 이 탭의 sessionStorage에만 (새로 고침 · 재접속용. 탭을 닫으면 사라지고 다른 탭과 나누지 않는다)
  function sessionStore(storage) {
    return {
      load() {
        try {
          const s = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
          if (s && s.v === V && typeof s.token === 'string' && typeof s.rid === 'string' && typeof s.code === 'string') return s;
        } catch (e) {}
        return null;
      },
      save(s) { try { storage.setItem(SESSION_KEY, JSON.stringify({ v: V, rid: s.rid, code: s.code, token: s.token, name: s.name })); } catch (e) {} },
      clear() { try { storage.removeItem(SESSION_KEY); } catch (e) {} },
    };
  }

  // 서버가 닫은 이유(닫힘 코드) → 다시 붙을지
  const CLOSE = { 4000: 'left', 4001: 'replaced', 4002: 'room_closed', 4003: 'bad_token', 4004: 'protocol', 4008: 'auth_timeout', 4010: 'not_member' };
  const FINAL = new Set(['left', 'room_closed', 'bad_token', 'not_member']); // 세션을 지우고 끝
  const retryDelay = n => Math.min(10000, 1000 * Math.pow(2, Math.max(0, n - 1))); // 1 2 4 8 10 10 …
  const MAX_TRIES = 6; // 연속 실패 6번(약 35초)이면 멈추고 사람에게 묻는다

  function createClient(o) {
    const base = (o.base || '').replace(/\/$/, '');
    const WS = o.WebSocket, fetchF = o.fetch, store = sessionStore(o.storage);
    const setT = o.setTimeout || setTimeout, clearT = o.clearTimeout || clearTimeout;
    const setI = o.setInterval || setInterval, clearI = o.clearInterval || clearInterval;
    const now = o.now || (() => Date.now());
    const st = {
      phase: 'idle', // idle · connecting · open · reconnecting · lost · replaced · ended
      session: null, // { rid, code, name } — 토큰은 상태에 넣지 않는다
      you: null, room: null, seq: 0,
      events: [], // { t, playerId, name, seat, reason, at }
      notice: null, // { kind:'error'|'info', code }
      endReason: null, tries: 0, busy: false,
    };
    let ws = null, token = null, timer = null, pinger = null, nid = 0, welcomed = false;
    const listeners = new Set();
    const emit = () => { for (const f of listeners) try { f(st); } catch (e) {} };
    const note = (kind, code) => { st.notice = code ? { kind, code, at: now() } : null; };
    const nameOf = (room, pid) => { const p = room && room.players.find(x => x.playerId === pid); return p ? p.name : null; };

    async function post(path, body) {
      let r;
      try {
        r = await fetchF(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch (e) { return { ok: false, error: 'network' }; }
      let j = null; try { j = await r.json(); } catch (e) {}
      if (!j || typeof j !== 'object') return { ok: false, error: r.status >= 500 ? 'server' : 'network', status: r.status };
      if (!j.ok) return { ok: false, error: String(j.error || 'server'), status: r.status };
      return { ok: true, j };
    }
    async function enter(kind, code, name) {
      if (st.busy || ws) return { ok: false, error: 'busy' };
      name = cleanName(name);
      if (!nameOk(name)) { note('error', 'bad_name'); emit(); return { ok: false, error: 'bad_name' }; }
      if (kind === 'join' && !codeOk(code)) { note('error', 'bad_code'); emit(); return { ok: false, error: 'bad_code' }; }
      st.busy = true; note(null); emit();
      const r = kind === 'create' ? await post('/api/coop/rooms', { v: V, name }) : await post('/api/coop/rooms/join', { v: V, code: normCode(code), name });
      st.busy = false;
      if (!r.ok) { note('error', r.error); emit(); return r; }
      const s = { rid: r.j.rid, code: r.j.code, token: r.j.token, name };
      store.save(s);
      begin(s);
      return { ok: true };
    }
    function begin(s) {
      token = s.token;
      st.session = { rid: s.rid, code: s.code, name: s.name };
      st.you = null; st.room = null; st.seq = 0; st.events = []; st.endReason = null; st.tries = 0;
      open();
    }
    function open() {
      clearT(timer); timer = null;
      if (!token || !st.session) return;
      st.phase = st.tries ? 'reconnecting' : 'connecting'; welcomed = false; emit();
      let sock;
      try { sock = new WS(o.wsUrl ? o.wsUrl(st.session.rid) : wsUrlOf(base, st.session.rid)); } catch (e) { return failed(); }
      ws = sock;
      sock.onopen = () => { if (ws === sock) sock.send(JSON.stringify({ v: V, t: 'hello', token, id: 'h' + ++nid })); };
      sock.onmessage = ev => { if (ws === sock) onMsg(ev.data); };
      let done = false;
      const fin = code => { if (done) return; done = true; if (ws === sock) { ws = null; onClose(code); } };
      sock.onclose = ev => fin(ev.code);
      // 업그레이드가 거절되면(404 · 410 · 429) 브라우저는 error 뒤 close(1006)를 주지만, close가 오지 않는 구현도 있다(Node 22의 undici)
      sock.onerror = () => { setT(() => { if (!done) { try { sock.close(); } catch (e) {} fin(1006); } }, 1000); };
    }
    function wsUrlOf(b, rid) {
      const u = new URL((b || (typeof location !== 'undefined' ? location.origin : '')) + '/api/coop/ws');
      u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
      u.searchParams.set('rid', rid);
      return u.toString();
    }
    function onMsg(data) {
      let m; try { m = JSON.parse(data); } catch (e) { return; }
      if (!m || m.v !== V || typeof m.t !== 'string') return;
      if (typeof m.seq === 'number' && m.seq > st.seq) st.seq = m.seq;
      const prev = st.room;
      if (m.room && typeof m.room === 'object' && Array.isArray(m.room.players)) st.room = m.room;
      switch (m.t) {
        case 'welcome':
          st.you = { playerId: m.you.playerId, seat: m.you.seat, host: !!m.you.host };
          st.phase = 'open'; st.tries = 0; welcomed = true; note(null);
          clearI(pinger); pinger = setI(() => { try { ws && ws.send('{"v":1,"t":"ping"}'); } catch (e) {} }, 25000);
          break;
        case 'player_joined': case 'player_connected': case 'player_reconnected': case 'player_disconnected': case 'player_left':
          st.events.push({ t: m.t, playerId: m.playerId, seat: m.seat, name: nameOf(m.room, m.playerId) || nameOf(prev, m.playerId), reason: m.reason, at: now() });
          if (st.events.length > 50) st.events.shift();
          break;
        case 'room_closed':
          end('room_closed:' + (m.reason || ''));
          break;
        case 'error':
          if (m.code === 'replaced') { st.phase = 'replaced'; stopPing(); }
          else if (m.code === 'bad_token' || m.code === 'not_member') end(m.code);
          else if (m.code === 'room_closed') end('room_closed:');
          else note('error', m.code);
          break;
        default: break; // room_state · pong · ack: 방 모습만 바꾸면 끝
      }
      emit();
    }
    function stopPing() { clearI(pinger); pinger = null; }
    function end(reason) {
      st.phase = 'ended'; st.endReason = reason; token = null; store.clear(); stopPing(); clearT(timer); timer = null;
    }
    function onClose(code) {
      stopPing();
      if (st.phase === 'ended' || st.phase === 'idle') return emit();
      const why = CLOSE[code];
      if (why === 'replaced' || st.phase === 'replaced') { st.phase = 'replaced'; return emit(); }
      if (FINAL.has(why)) { end(why === 'room_closed' ? 'room_closed:' : why); return emit(); }
      failed();
    }
    function failed() {
      ws = null; stopPing();
      st.tries++;
      if (st.tries >= MAX_TRIES) { st.phase = 'lost'; return emit(); }
      st.phase = 'reconnecting'; emit();
      timer = setT(open, retryDelay(st.tries));
    }
    function send(t) {
      if (!ws || st.phase !== 'open') return false;
      try { ws.send(JSON.stringify({ v: V, t, id: t[0] + ++nid })); return true; } catch (e) { return false; }
    }
    const api = {
      state: st,
      subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
      create: name => enter('create', '', name),
      join: (code, name) => enter('join', code, name),
      // 새로 고침 뒤: 이 탭에 세션이 있으면 다시 붙는다
      resume() { const s = store.load(); if (!s || ws) return false; begin(s); return true; },
      hasSession: () => !!store.load(),
      leave: () => send('leave'),
      close: () => send('close'),
      sync: () => send('sync'),
      retry() { if (st.phase === 'lost' || st.phase === 'replaced') { st.tries = 0; open(); } },
      // 이 탭에서 세션을 잊는다(서버의 자리는 그대로 — 예약이면 120초 뒤 비고, 접속했던 자리는 방이 닫히거나 지워질 때까지 남는다)
      forget() { token = null; store.clear(); stopPing(); clearT(timer); timer = null; const w = ws; ws = null; try { w && w.close(1000, 'forget'); } catch (e) {} Object.assign(st, { phase: 'idle', session: null, you: null, room: null, seq: 0, events: [], endReason: null, tries: 0 }); note(null); emit(); },
      // 시험용: 소켓만 끊기(망 끊김 흉내)
      _dropSocket() { try { ws && ws.close(); } catch (e) {} },
      connected: () => (st.room ? st.room.players.filter(p => p.status === 'connected').length : 0),
    };
    return api;
  }

  return { V, MAX, SESSION_KEY, CLOSE, MAX_TRIES, normCode, cleanName, nameOk, codeOk, retryDelay, sessionStore, createClient };
});
