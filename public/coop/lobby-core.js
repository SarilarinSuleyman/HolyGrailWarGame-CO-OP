// co-op M2.1 lobby client — the part without a screen (shared by browser · Node). M3: life-phase requests (start · progress · class claim · READY · kick).
// M4.1: the shared war — state.war { day, cfg, roster, worlds, reports (host only), done } and its requests.
// M4.2: state.war.boards { night: { slot: { playerId: value } } } — intents · duel cards · duel moves (warPut).
// co-op M5: state.epi { year, cfg, meets, ch, over } — the shared post-war life (the year clock, meetings, choices) and its requests.
// C2: state.war.bts { key: { day, key, a, b, setup, t0, ms, cmds: [[n, cmd]], end, off } } — the real-time battles the server runs;
// off = the server clock minus this page's clock (from each message's 'now'), so the page steps its own core in time with the server.
// Talks to the server (src/coop/room.js, protocol src/coop/PROTOCOL.md v1) and builds state. Drawing is in lobby.js.
// The client asserts nothing: who I am (playerId · seat · host) comes only from the server's welcome, and the room view only from the server's room snapshot.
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

  // Session: only in this tab's sessionStorage (for refresh · reconnect. Gone when the tab closes and not shared with other tabs)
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

  // Recent seats: kept in localStorage (opt-in through o.recent) so a closed tab or a crashed browser can take its seat back from the lobby.
  // Only used when the person clicks "Rejoin"; a fresh tab still joins as a new player. Dropped when the seat ends (left · kicked · room closed).
  const RECENT_KEY = 'cupnight.coop.recent.v1', RECENT_MAX = 5, RECENT_DAYS = 3;
  function recentStore(storage) {
    const read = () => { try { const a = JSON.parse(storage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a.filter(x => x && typeof x.rid === 'string' && typeof x.token === 'string' && typeof x.code === 'string') : []; } catch (e) { return []; } };
    const write = a => { try { storage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, RECENT_MAX))); } catch (e) {} };
    return {
      list(now) { return read().filter(x => now - (x.at || 0) < RECENT_DAYS * 864e5); },
      put(s, now) { write([{ rid: s.rid, code: s.code, token: s.token, name: s.name, at: now }, ...read().filter(x => x.token !== s.token)]); },
      drop(token) { write(read().filter(x => x.token !== token)); },
    };
  }

  // Reason the server closed (close code) → whether to reconnect
  const CLOSE = { 4000: 'left', 4001: 'replaced', 4002: 'room_closed', 4003: 'bad_token', 4004: 'protocol', 4008: 'auth_timeout', 4010: 'not_member' };
  const FINAL = new Set(['left', 'room_closed', 'bad_token', 'not_member']); // Clear the session and finish
  const retryDelay = n => Math.min(10000, 1000 * Math.pow(2, Math.max(0, n - 1))); // 1 2 4 8 10 10 …
  const MAX_TRIES = 6; // After 6 consecutive failures (about 35 seconds), stop and ask the person

  function createClient(o) {
    const base = (o.base || '').replace(/\/$/, '');
    const WS = o.WebSocket, fetchF = o.fetch, store = sessionStore(o.storage), recent = o.recent ? recentStore(o.recent) : null;
    const setT = o.setTimeout || setTimeout, clearT = o.clearTimeout || clearTimeout;
    const setI = o.setInterval || setInterval, clearI = o.clearInterval || clearInterval;
    const now = o.now || (() => Date.now());
    const st = {
      phase: 'idle', // idle · connecting · open · reconnecting · lost · replaced · ended
      session: null, // { rid, code, name } — the token is not put in state
      you: null, room: null, seq: 0,
      events: [], // { t, playerId, name, seat, reason, at }
      notice: null, // { kind:'error'|'info', code }
      endReason: null, tries: 0, busy: false,
      epi: null, // co-op M5 { year (open epilogue year), cfg, meets: { year: [[pidA, pidB, kind]] }, ch: { year: { meet: { pid: i } } }, over }
      war: null, // M4.1 { day, cfg:{speed,timer}, roster:{npcs,humans}, worlds:{key:world}, reports:{night:[{pid,report}]} (host), done:[pid], boards:{night:{slot:{pid:val}}} (M4.2) }
    };
    let ws = null, token = null, timer = null, pinger = null, nid = 0, welcomed = false;
    const pend = new Map(); // request id → { res, t } (M3: replies matched by 're')
    const settle = (id, m) => { const p = pend.get(id); if (!p) return false; pend.delete(id); clearT(p.t); p.res(m); return true; };
    const flush = () => { for (const id of [...pend.keys()]) settle(id, { t: 'error', code: 'network' }); };
    const listeners = new Set();
    const emit = () => { for (const f of listeners) try { f(st); } catch (e) {} };
    const note = (kind, code) => { st.notice = code ? { kind, code, at: now() } : null; };
    const nameOf = (room, pid) => { const p = room && room.players.find(x => x.playerId === pid); return p ? p.name : null; };
    const EP = () => st.epi || (st.epi = { year: 0, cfg: null, meets: {}, ch: {}, over: false }); // co-op M5
    const cset = (y, k, pid, i) => { const c = EP().ch, Y = c[y] || (c[y] = {}), K = Y[k] || (Y[k] = {}); K[pid] = i; };
    const W = () => st.war || (st.war = { day: 0, cfg: null, roster: null, worlds: {}, reports: {}, done: [], boards: {}, bts: {} });
    const btIn = (b, at) => { const w = W(), o = w.bts[b.key] || {}; w.bts[b.key] = { ...o, ...b, cmds: (b.cmds || o.cmds || []).slice(), ...(b.mode === 'turn' ? { inputs: (b.inputs || o.inputs || []).slice(), chosen: (b.chosen || []).slice() } : {}), off: at - now() }; };
    const bset = (n, slot, pid, val) => { const b = W().boards, B = b[n] || (b[n] = {}), S = B[slot] || (B[slot] = {}); S[pid] = val; };
    // Keep only the last few nights in memory (the engine reads the night it is on)
    const trim = () => { const w = st.war, keep = w.day - 4; for (const k of Object.keys(w.worlds)) if (+k.replace('F', '') < keep) delete w.worlds[k]; for (const k of Object.keys(w.reports)) if (+k < keep) delete w.reports[k]; for (const k of Object.keys(w.boards)) if (+k < keep) delete w.boards[k]; for (const [k, b] of Object.entries(w.bts || {})) if (b.day < keep) delete w.bts[k]; };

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
      store.save(s); if (recent) recent.put(s, now());
      begin(s);
      return { ok: true };
    }
    function begin(s) {
      token = s.token;
      st.session = { rid: s.rid, code: s.code, name: s.name };
      st.you = null; st.room = null; st.seq = 0; st.events = []; st.endReason = null; st.tries = 0; st.war = null; st.epi = null;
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
      // When the upgrade is rejected (404 · 410 · 429) browsers give error then close(1006), but some implementations never send close (Node 22's undici)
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
      if (st.room && st.room.epi && typeof st.room.epi.year === 'number') { const e = EP(); if (st.room.epi.year > e.year) e.year = st.room.epi.year; if (st.room.epi.cfg) e.cfg = st.room.epi.cfg; } // co-op M5
      if (st.room && st.room.war && typeof st.room.war.day === 'number') { const w = W(); if (st.room.war.day > w.day) w.day = st.room.war.day; w.done = (st.room.war.done || []).slice(); if (st.room.war.cfg) w.cfg = st.room.war.cfg; }
      switch (m.t) {
        case 'welcome':
          st.you = { playerId: m.you.playerId, seat: m.you.seat, host: !!m.you.host, seed: typeof m.you.seed === 'number' ? m.you.seed : null, place: typeof m.you.place === 'number' ? m.you.place : null };   // place: the room's one birthplace
          st.phase = 'open'; st.tries = 0; welcomed = true; note(null);
          clearI(pinger); pinger = setI(() => { try { ws && ws.send('{"v":1,"t":"ping"}'); } catch (e) {} }, 25000);
          if (st.room && st.room.phase === 'war') send('war_sync'); // M4.1: after a (re)connect, fetch the roster · worlds · reports
          if (st.room && (st.room.phase === 'epi' || st.room.phase === 'epi_ready' || st.room.phase === 'over')) send('epi_sync'); // co-op M5
          break;
        case 'player_joined': case 'player_connected': case 'player_reconnected': case 'player_disconnected': case 'player_left':
          st.events.push({ t: m.t, playerId: m.playerId, seat: m.seat, name: nameOf(m.room, m.playerId) || nameOf(prev, m.playerId), reason: m.reason, at: now() });
          if (st.events.length > 50) st.events.shift();
          break;
        case 'host_changed':   // the host was gone too long: the room handed the host role to another player
          if (st.you) st.you.host = m.playerId === st.you.playerId;
          st.events.push({ t: m.t, playerId: m.playerId, from: m.from, reason: m.reason, name: nameOf(m.room, m.playerId), at: now() });
          if (st.events.length > 50) st.events.shift();
          if (st.you && st.you.host && st.room && st.room.phase === 'war') send('war_sync'); // the new host needs the night reports
          break;
        case 'life_started':
          if (m.you && st.you && m.you.playerId === st.you.playerId) { st.you.seed = typeof m.you.seed === 'number' ? m.you.seed : null; st.you.place = typeof m.you.place === 'number' ? m.you.place : null; }
          st.events.push({ t: m.t, at: now() });
          break;
        case 'player_ready': case 'all_ready':
          st.events.push({ t: m.t, playerId: m.playerId, name: nameOf(m.room, m.playerId), npc: m.npc, at: now() });
          if (st.events.length > 50) st.events.shift();
          break;
        // ---- M4.1 shared war
        case 'war_started': { const w = W(); w.day = m.day; w.cfg = m.cfg; w.roster = m.roster; w.done = []; break; }
        case 'war_state': { const w = W(); w.day = Math.max(w.day, m.day); w.cfg = m.cfg; w.roster = m.roster; w.done = (m.done || []).slice(); Object.assign(w.worlds, m.worlds || {}); Object.assign(w.reports, m.reports || {}); for (const [n, B] of Object.entries(m.boards || {})) for (const [slot, S] of Object.entries(B || {})) for (const [pid, val] of Object.entries(S || {})) bset(n, slot, pid, val); for (const b of Object.values(m.bts || {})) btIn(b, b.now); trim(); break; }
        case 'war_day': { const w = W(); w.day = Math.max(w.day, m.day); if (m.reports) Object.assign(w.reports, m.reports); trim(); break; }
        case 'war_world': W().worlds[m.key] = m.world; break;
        case 'war_cfg': W().cfg = m.cfg; break;
        case 'war_out': { const w = W(); if (!w.done.includes(m.playerId)) w.done.push(m.playerId); break; }
        case 'war_put': bset(m.day, m.slot, m.playerId === undefined ? m.pid : m.playerId, m.val); break; // M4.2
        // ---- C2 real-time battles (the server is the authority; pages replay the same commands at the same steps)
        case 'bt_start': { const { t, v, seq, room, now: at, ...b } = m; btIn({ ...b, cmds: [], end: null }, at); break; }
        case 'bt_cmd': { const b = W().bts[m.key]; if (b && !b.cmds.some(c => c[0] === m.n && JSON.stringify(c[1]) === JSON.stringify(m.cmd))) { b.cmds.push([m.n, m.cmd]); b.off = m.now - now(); } break; }
        case 'bt_end': { const b = W().bts[m.key]; if (b) b.end = m.res; break; }
        // ---- C12 turn battles: the inputs of each resolved step (in order) · who has chosen this turn (never what)
        case 'bt_turn': { const b = W().bts[m.key]; if (b && Array.isArray(m.inputs)) { const ins = b.inputs || (b.inputs = []); if (!ins.length || JSON.stringify(ins.slice(-m.inputs.length)) !== JSON.stringify(m.inputs)) ins.push(...m.inputs); b.dl = m.dl; b.chosen = []; b.away = Array.isArray(m.away) ? m.away : []; b.off = m.now - now(); } break; }
        case 'bt_cast': { const b = W().bts[m.key]; if (b && Array.isArray(m.input)) { const ins = b.inputs || (b.inputs = []), j = JSON.stringify(m.input); if (!ins.some(x => JSON.stringify(x) === j)) ins.push(m.input); b.off = m.now - now(); } break; }   // a spell cast at once
        case 'bt_chosen': { const b = W().bts[m.key]; if (b) { b.chosen = b.chosen || []; if (!b.chosen.includes(m.side)) b.chosen.push(m.side); } break; }
        // ---- co-op M5 shared post-war life
        case 'epi_started': { const e = EP(); e.year = Math.max(e.year, m.year); e.meets[m.year] = m.meets || []; if (m.cfg) e.cfg = m.cfg; break; }
        case 'epi_year': { const e = EP(); e.year = Math.max(e.year, m.year); e.meets[m.year] = m.meets || []; for (const y of Object.keys(e.meets)) if (+y < e.year - 3) { delete e.meets[y]; delete e.ch[y]; } break; }
        case 'epi_choice': cset(m.year, m.meet, m.pid, m.i); break;
        case 'epi_cfg': EP().cfg = m.cfg; break;
        case 'epi_over': EP().over = true; break;
        case 'epi_state': { const e = EP(); e.year = Math.max(e.year, m.year || 0); if (m.cfg) e.cfg = m.cfg; Object.assign(e.meets, m.meets || {}); for (const [y, Y] of Object.entries(m.ch || {})) for (const [k, K] of Object.entries(Y || {})) for (const [pid, i] of Object.entries(K || {})) cset(y, k, pid, i); break; }
        case 'room_closed':
          end('room_closed:' + (m.reason || ''));
          break;
        case 'error':
          if (m.code === 'replaced') { st.phase = 'replaced'; stopPing(); }
          else if (m.code === 'bad_token' || m.code === 'not_member' || m.code === 'kicked') end(m.code);
          else if (m.code === 'room_closed') end('room_closed:');
          else if (!(m.re && pend.has(m.re))) note('error', m.code); // a reply to a request goes to its caller
          break;
        default: break; // room_state · pong · ack · class_result · life_progress · class_claimed: only update the room view and finish
      }
      if (m.re) settle(m.re, m);
      emit();
    }
    function stopPing() { clearI(pinger); pinger = null; }
    function end(reason) {
      flush();
      if (recent && token) recent.drop(token);
      st.phase = 'ended'; st.endReason = reason; token = null; store.clear(); stopPing(); clearT(timer); timer = null;
    }
    function onClose(code) {
      stopPing(); flush();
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
    function send(t, fields) {
      if (!ws || st.phase !== 'open') return false;
      const id = t[0] + ++nid;
      try { ws.send(JSON.stringify({ v: V, t, id, ...(fields || {}) })); return id; } catch (e) { return false; }
    }
    // Send and wait for the reply with re = id (class_result · ack · error). Never rejects: { t:'error', code:'network'|'timeout' } instead
    function request(t, fields, ms = 10000) {
      return new Promise(res => {
        const id = send(t, fields);
        if (!id) return res({ t: 'error', code: 'network' });
        pend.set(id, { res, t: setT(() => settle(id, { t: 'error', code: 'timeout' }), ms) });
      });
    }
    const api = {
      state: st,
      subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
      create: name => enter('create', '', name),
      join: (code, name) => enter('join', code, name),
      // After a refresh: if this tab has a session, reconnect
      resume() { const s = store.load(); if (!s || ws) return false; begin(s); return true; },
      hasSession: () => !!store.load(),
      // Seats this browser held lately (newest first) · take one back in this tab
      recentSeats: () => (recent ? recent.list(now()).map(x => ({ code: x.code, name: x.name, at: x.at, token: x.token })) : []),
      rejoin(tok) { if (!recent || ws) return false; const x = recent.list(now()).find(y => y.token === tok); if (!x) return false; const s = { rid: x.rid, code: x.code, token: x.token, name: x.name }; store.save(s); recent.put(s, now()); begin(s); return true; },
      forgetSeat(tok) { if (recent) recent.drop(tok); },
      leave: () => !!send('leave'),
      close: () => !!send('close'),
      sync: () => !!send('sync'),
      // ---- M3 life phase
      startLife: () => !!send('start_life'),
      kick: playerId => !!send('kick', { playerId }),
      giveHost: playerId => !!send('host_give', { playerId }),
      progress: (age, year) => !!send('life_progress', { age, year }),
      async claim(cls, hero) {
        const m = await request('class_claim', { cls, hero });
        return m.t === 'class_result' ? { ok: !!m.ok, code: m.code, taken: m.taken, cls: m.cls } : { ok: false, code: m.code || m.t };
      },
      async ready(entry) { const m = await request('life_ready', { entry }); return { ok: m.t === 'ack', code: m.code }; },
      // ---- M4.1 shared war
      async warStart(npcs) { const m = await request('war_start', { npcs }); return { ok: m.t === 'war_started', code: m.code }; },
      async warReport(day, report) { const m = await request('war_report', { day, report }); return { ok: m.t === 'ack', code: m.code }; },
      async warWorld(day, kind, world) { const m = await request('war_world', { day, kind, world }); if (m.t === 'ack') W().worlds[(kind === 'f' ? 'F' : '') + day] = m.world || world; return { ok: m.t === 'ack', code: m.code }; },
      // M4.2: a value on the night board (first write wins: the stored value comes back). as: another player's slot ('auto' only)
      async warPut(day, slot, val, as) {
        const m = await request('war_put', { day, slot, val, as: as || '' });
        if (m.t === 'ack') bset(day, slot, as || (st.you && st.you.playerId), m.val);
        return { ok: m.t === 'ack', code: m.code, val: m.val };
      },
      warCfg: (speed, timer) => !!send('war_cfg', { speed, timer }),
      btCmd: (key, cmd) => !!send('bt_cmd', { key, cmd }), // C2: a command for my side (the side is set by the server)
      btPick: (key, pick) => !!send('bt_pick', { key, pick }), // C12: my choice for this turn
      btCast: (key, spell, tgt) => !!send('bt_cast', { key, spell, tgt: tgt || '' }), // a spell cast at once
      btReact: (key, choice, win) => !!send('bt_react', { key, choice, win }), // C12: my answer in a reaction window
      warSync: () => !!send('war_sync'),
      act: a => !!send('act', { a }), // what my page is doing now: play · event · battle · wait (the room shows it next to my name)
      // ---- co-op M5 shared post-war life
      async epiReady(entry) { const m = await request('epi_ready', { entry }); return { ok: m.t === 'ack', code: m.code }; },
      async epiReport(year, report) { const m = await request('epi_report', { year, report }); return { ok: m.t === 'ack', code: m.code }; },
      // a meeting choice (first write wins: the stored value comes back). as: the other player's slot (-1 = their default, only when allowed)
      async epiChoice(year, meet, i, as) { const m = await request('epi_choice', { year, meet, i, as: as || '' }); if (m.t === 'ack') cset(year, meet, as || (st.you && st.you.playerId), m.val); return { ok: m.t === 'ack', code: m.code, val: m.val }; },
      epiCfg: (speed, timer) => !!send('epi_cfg', { speed, timer }),
      epiSync: () => !!send('epi_sync'),
      me() { const r = st.room, y = st.you; return r && y ? r.players.find(p => p.playerId === y.playerId) || null : null; },
      retry() { if (st.phase === 'lost' || st.phase === 'replaced') { st.tries = 0; open(); } },
      // Forget the session in this tab (the seat on the server stays — a reserved seat frees after 120 seconds, a connected seat remains until the room is closed or deleted)
      forget() { token = null; store.clear(); stopPing(); clearT(timer); timer = null; const w = ws; ws = null; try { w && w.close(1000, 'forget'); } catch (e) {} Object.assign(st, { phase: 'idle', session: null, you: null, room: null, seq: 0, events: [], endReason: null, tries: 0 }); note(null); emit(); },
      // For tests: drop only the socket (simulates a network drop)
      _dropSocket() { try { ws && ws.close(); } catch (e) {} },
      connected: () => (st.room ? st.room.players.filter(p => p.status === 'connected').length : 0),
    };
    return api;
  }

  return { V, MAX, SESSION_KEY, CLOSE, MAX_TRIES, normCode, cleanName, nameOk, codeOk, retryDelay, sessionStore, createClient };
});
