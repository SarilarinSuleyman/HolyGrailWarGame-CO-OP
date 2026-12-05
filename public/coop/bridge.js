// co-op M3: game page ↔ co-op room. Loaded only when the game page was opened as /?coop=1 from the co-op lobby in this tab
// (index.html sets window.COOP_ROOM from the tab's lobby session). Single-player never loads this file.
// - connects to the room with the tab's session (lobby-core) · starts the life with the room's seed
// - claims the servant class on the server before a summon is applied (life-core) · reports age and READY
// - draws a small room panel (players · ages · READY) and the waiting / summoning banners
// M4.1 — the shared war:
// - the host's page builds the roster (Sim.coopRoster) and sends war_start; every page then starts the war (Sim.coopWarStart)
// - engine hooks: coopHost · coopGate (the room's clock / worlds) · coopWorldFor · coopReports · coopSend (outbox, resent until the server acks)
// - war decisions have a time limit set by the host (auto-pick when it runs out); the host's time speed applies to everyone
// M4.2 — live battles between players: the night board (coopMe · coopBoard · coopPut). Values go through the outbox like reports;
// when this page waits on a board slot that an absent player never fills, it asks the room to fill it with 'auto' after the time limit
// C11 — battles against NPC pairs: the same window, run by the page itself (CombatArena.solo); the result goes to Sim.coopNpcResult.
// C2 — real-time battles: while the engine waits on a battle the room server runs, the battle window (combat/index.html?live=1) is shown in
// a frame over the page. It replays the server's setup and stamped commands in time with the server; this page sends my orders (bt_cmd)
// co-op M5 — shared post-war life (coop/epi-core.js): the epilogue hooks are added to the engine's; the panel shows each master's age and
// servant during the epilogue; the host's speed and decision time apply to everyone (epiClock); absent players' meeting choices are filled
(function () {
  'use strict';
  const COOP = window.COOP_ROOM;
  if (!COOP || !window.CoopLobby || !window.CoopLife || typeof Sim === 'undefined' || typeof makeSim !== 'function') return;
  // the co-op texts are English only
  const lang = 'en';
  const T = {
    en: {
      room: 'Co-op room', lobby: 'Lobby', notStarted: 'The host has not pressed “Start lives” yet. Please wait in the lobby.',
      age: a => 'age ' + a, ready: 'READY', summoned: 'summoned', living: 'living', off: 'offline',
      waitAll: (a, b) => `READY ${a}/${b} · waiting for the other masters to be invited to the Holy Grail War`,
      allReady: 'Every master is ready. The Holy Grail War is about to begin…',
      youReady: 'You are READY. Time has stopped — waiting for the other masters.',
      summoning: 'The circle glows… agreeing classes with the other masters', claimFail: 'Could not reach the room server, so the summon was put off. Please choose again.',
      clash: 'Warning: your class clashes with another master (summoned while offline).', ended: 'Disconnected from the room', conn: 'Connecting to the room…', recon: n => `Connection lost — reconnecting (try ${n})… Your moves are kept and sent once it is back.`, lost: 'Cannot reach the room. Click here to try again.', replaced: 'This seat was opened in another tab, so this one stopped.', newHost: (n, r) => (r === 'given' ? `The host handed the role to ${n}.` : r === 'host_left' ? `The host left — ${n} is the host now.` : `The host was away too long — ${n} is the host now.`), youHost: 'You are the host now. Your page keeps the clock of the war.', npc: n => 'NPC pairs: ' + n,
      waitIntents: 'The other masters are choosing tonight\'s action…', waitDuel: 'The other master is choosing a move…', waitBracket: 'Final night — waiting for the other duels to end…', waitBattle: 'A battle is under way…', openBattle: 'Battle window',
      day: n => `Day ${n}`, alive: 'alive', down: 'servant lost', dead: 'dead', out: 'war over', npcLeft: n => `NPC pairs ${n}`,
      waitDay: n => `Day ${n} — waiting for the other masters' nights to end`, waitWorld: "The host's world is passing the night…", waitFinal: "Final night — waiting for the host's world…",
      act: { event: 'in an event', battle: 'in battle', npc: 'in battle', wait: 'waiting' }, watch: 'Watch', watchT: 'Watch this battle (you are not in it)',
      bout: (d, a, b) => `Night ${d}: ${a} vs ${b}`, boutT: 'Watch a replay of this fight between two NPC pairs', boutNo: 'That fight could not be shown.',
      timer: s => `⏱ auto-pick in ${s}s`, away: s => `⏱ you seem away — auto-pick in ${s}s (choose anything to come back)`, cfg: 'Decision time', speedHost: 'The host sets the time speed', pending: n => `unsent ${n}`,
    },
  }[lang];
  const CLS_N = Sim.CLS || {};
  const CLS_EN = { sword: 'Saber', bow: 'Archer', lance: 'Lancer', rider: 'Rider', caster: 'Caster', shadow: 'Assassin', berserk: 'Berserker', avenger: 'Avenger', judge: 'Ruler', moon: 'Moon Cancer', ego: 'Alter Ego', beast: 'Beast' };
  const clsName = c => CLS_EN[c] || (CLS_N[c] && CLS_N[c].n) || c;

  const client = CoopLobby.createClient({ base: location.origin, WebSocket, fetch: (u, i) => fetch(u, i), storage: sessionStorage, recent: localStorage });
  const life = CoopLife.createLife({
    Sim, makeSim,
    claim: (c, h) => client.claim(c, h),
    progress: (a, y) => client.progress(a, y),
    ready: e => client.ready(e),
    onBusy: b => { summon.hidden = !b; },
  });

  const epi = window.CoopEpi ? CoopEpi.createEpi({ client, storage: sessionStorage, key: COOP.key }) : null;   // co-op M5
  // ---- M4.1 war: outbox (reports · worlds) kept in this tab until the server acks, so a dropped connection or a refresh loses nothing
  const QKEY = 'cupnight.coop.warq.' + (COOP.key || '');
  let outbox = []; try { outbox = JSON.parse(sessionStorage.getItem(QKEY) || '[]') || []; } catch (e) {}
  const saveQ = () => { try { sessionStorage.setItem(QKEY, JSON.stringify(outbox)); } catch (e) {} };
  let flushing = false;
  async function flush() {
    if (flushing || client.state.phase !== 'open' || !outbox.length) return;
    flushing = true;
    try {
      while (outbox.length && client.state.phase === 'open') {
        const q = outbox[0];
        const r = q.t === 'report' ? await client.warReport(q.n, q.x) : q.t === 'put' ? await client.warPut(q.n, q.x.slot, q.x.val) : await client.warWorld(q.n, q.t === 'final' ? 'f' : 'n', q.x);
        if (!r.ok && (r.code === 'network' || r.code === 'timeout' || r.code === 'rate_limited')) break;   // try again later
        outbox.shift(); saveQ();   // sent (or refused for good: wrong phase · bad field — retrying would not help)
      }
    } finally { flushing = false; }
  }
  const W = () => client.state.war;
  const hostDone = () => { const w = W(), r = client.state.room; return !!(w && r && w.done.includes(r.hostId)); };
  const myPid = () => client.state.you && client.state.you.playerId;
  const warHooks = {
    coopHost: () => !!(client.state.you && client.state.you.host),
    coopGate: (k, n) => {
      const w = W(); if (!w || !w.roster) return false;
      if (k === 'day') return w.day >= n;
      if (k === 'world') return !!w.worlds[String(n)] || hostDone();
      if (k === 'final') return !!w.worlds['F' + n] || hostDone();
      if (k === 'intents') { const B = (w.boards[n] || {}).i || {}; return livePids().every(p => B[p] !== undefined); }   // M4.2 (host)
      return false;
    },
    coopWorldFor: n => { const w = W(), x = w && w.worlds[String(n)]; return x ? JSON.parse(JSON.stringify(x)) : null; },
    coopReports: n => { const w = W(); return ((w && w.reports[n]) || []).filter(r => r && r.pid !== myPid()).map(r => JSON.parse(JSON.stringify(r))); },
    coopSend: (t, n, x) => { if (t !== 'report' && t !== 'world' && t !== 'final') return; outbox.push({ t, n, x }); saveQ(); flush(); },
    // M4.2 night board: only what the room confirmed (first write wins) — my value goes out through the outbox and shows once acked
    coopMe: () => myPid() || null,
    coopNoCrisis: () => { try { return localStorage.getItem('cupnight.coop.crisis') === 'off'; } catch (e) { return false; } },   // the host turned crises off in the lobby
    coopBoard: (n, slot) => { const w = W(), B = w && w.boards[n] && w.boards[n][slot]; return B ? JSON.parse(JSON.stringify(B)) : null; },
    coopPut: (n, slot, val) => { if (!W() || !myPid()) return; outbox.push({ t: 'put', n, x: { slot, val } }); saveQ(); flush(); },
    coopNpcBattle: true,    // C11 + C12: NPC pairs are fought in the battle window (npcView), turn by turn (TurnArena)
    coopToast: t => { try { flash(String(t).slice(0, 120)); } catch (e) {} },   // a short note on the co-op panel (an alliance offer)
  };
  // Players still on the shared clock: in the roster, still in the room, not out of the war
  function livePids() { const w = W(), r = client.state.room; if (!w || !w.roster || !r) return []; return w.roster.humans.map(h => h.pid).filter(p => r.players.some(x => x.playerId === p) && !w.done.includes(p)); }
  Sim.setHooks(Object.assign({}, life.hooks, warHooks, epi ? { ...epi.hooks,   // co-op M5: one coopGate / coopSend for the war and the epilogue
    coopGate: (k, n) => (k === 'epi' || k === 'year' ? epi.hooks.coopGate(k, n) : warHooks.coopGate(k, n)),
    coopSend: (t, n, x) => (String(t).startsWith('epi_') ? epi.send(t, n, x) : warHooks.coopSend(t, n, x)) } : {}));
  // Every decision of the page goes through the wrapped resolve. Without a possible summon it is applied synchronously, exactly as before
  Sim.resolve = (i, txt) => {
    life.resolve(i, txt).then(ok => {
      if (ok || !Sim.S || !Sim.S.pending) return;
      flash(T.claimFail);
      try { document.getElementById('dlg').classList.remove('hidden', 'busy'); window.__coopUI.showDecision(Sim.S.pending); } catch (e) {}
    });
  };
  window.CoopBridge = {
    client, life, outbox: () => outbox.slice(),
    lifeOpt: () => { const y = client.state.you; return y && typeof y.seed === 'number' ? { seed: y.seed, ...(typeof y.place === 'number' ? { place: y.place } : {}) } : {}; },
  };

  // ---- Screen
  const css = document.createElement('style');
  css.textContent = `
  #coopPanel{position:fixed;left:10px;bottom:10px;z-index:9000;max-width:min(300px,calc(100vw - 20px));background:rgba(20,17,27,.94);border:1px solid #3a3346;border-radius:10px;color:#e8e1d2;font:12px/1.45 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.45)}
  #coopPanel header{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:7px 10px;cursor:pointer;border-bottom:1px solid #2e2a3b}
  #coopPanel header b{color:#e3c98d;font-weight:600}
  #coopPanel header a{color:#9c94a9;text-decoration:none;font-size:11px}
  #coopPanel ul{list-style:none;margin:0;padding:6px 10px;max-height:40vh;overflow:auto}
  #coopPanel li{display:flex;justify-content:space-between;gap:8px;padding:2px 0}
  #coopPanel li.me{color:#e3c98d}
  #coopPanel li .s{color:#9c94a9;white-space:nowrap}
  #coopPanel li button.watch{margin-left:6px;padding:0 7px;font:inherit;font-size:11px;color:#e3c98d;background:#2a2433;border:1px solid #4a4058;border-radius:6px;cursor:pointer}
  #coopPanel li button.watch:hover{background:#3a3146}
  #coopPanel li .s.r{color:#86ab92}
  #coopPanel li .s.x{color:#c98a8a}
  #coopPanel .msg{padding:6px 10px;border-top:1px solid #2e2a3b;color:#d9c9a6}
  #coopPanel .spec{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:6px 10px;border-top:1px solid #2e2a3b;color:#c9b8e8}
  #coopPanel .cfg{display:flex;gap:6px;align-items:center;padding:6px 10px;border-top:1px solid #2e2a3b;color:#9c94a9}
  #coopPanel .cfg select{background:#221d2c;color:#e8e1d2;border:1px solid #3a3346;border-radius:6px;font:inherit;padding:1px 4px}
  #coopPanel.min ul,#coopPanel.min .msg,#coopPanel.min .cfg{display:none}
  #coopSummon{position:fixed;inset:0;z-index:9500;display:flex;align-items:center;justify-content:center;background:rgba(10,8,14,.6);color:#e3c98d;font:15px/1.5 system-ui,sans-serif;text-align:center;padding:20px}
  #coopSummon span{background:rgba(20,17,27,.95);border:1px solid #6b5126;border-radius:10px;padding:16px 20px;max-width:420px}
  #coopReady{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:8900;background:rgba(29,36,32,.95);border:1px solid #35503e;color:#bfe0c9;border-radius:8px;padding:8px 14px;font:13px/1.45 system-ui,sans-serif;max-width:calc(100vw - 20px);text-align:center}
  #coopTimer{position:fixed;right:12px;top:12px;z-index:9600;background:rgba(43,30,20,.95);border:1px solid #6b5126;color:#f0d9a8;border-radius:8px;padding:6px 12px;font:13px/1.4 system-ui,sans-serif}
  #coopSum{position:fixed;inset:0;z-index:9700;display:flex;align-items:center;justify-content:center;background:rgba(10,8,14,.72);font:13px/1.5 system-ui,sans-serif;color:#e8e1d2;padding:14px}
  #coopSum .box{background:rgba(20,17,27,.98);border:1px solid #6b5126;border-radius:12px;max-width:560px;width:100%;max-height:86vh;overflow:auto;padding:16px 18px}
  #coopSum h3{margin:0 0 8px;color:#e3c98d;font-size:17px}
  #coopSum h4{margin:12px 0 4px;color:#c9b8e8;font-size:13px}
  #coopSum table{width:100%;border-collapse:collapse}
  #coopSum td{padding:2px 6px 2px 0;vertical-align:top}
  #coopSum td.f{color:#9c94a9}
  #coopSum .me{color:#e3c98d}
  #coopSum ol{margin:0;padding-left:0;list-style:none}
  #coopSum li{padding:1px 0}
  #coopSum li b{color:#9c94a9;font-weight:500;display:inline-block;min-width:62px}
  #coopSum .hl{color:#e3c98d;margin:6px 0}
  #coopSum button{margin-top:12px;padding:5px 16px;font:inherit;color:#e3c98d;background:#2a2433;border:1px solid #4a4058;border-radius:7px;cursor:pointer}
  [hidden]{display:none!important}`;
  document.head.appendChild(css);
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const panel = el('div'); panel.id = 'coopPanel';
  const head = el('header'), title = el('b'), back = el('a', null, T.lobby + ' ↗');
  back.href = 'coop'; back.onclick = e => e.stopPropagation();
  head.append(title, back); head.onclick = () => panel.classList.toggle('min');
  const list = el('ul'), msg = el('div', 'msg');
  // Host only, during the war: decision time limit
  const cfg = el('div', 'cfg'), sel = el('select');
  for (const s of [10, 15, 30, 60]) { const o = el('option', null, s + 's'); o.value = s; sel.appendChild(o); }
  sel.onchange = () => { if (inEpiRoom()) { const e = client.state.epi; client.epiCfg((e && e.cfg && e.cfg.speed) || 1, +sel.value); return; } const w = W(); client.warCfg((w && w.cfg && w.cfg.speed) || 1, +sel.value); };
  cfg.append(el('span', null, T.cfg), sel);
  // Spectator: a master who is out of the war (dead, servant lost, war over for them) follows the others' battles while the war goes on
  const spec = el('div', 'spec'), specT = el('span'), specB = el('button', 'watch');
  specB.type = 'button'; spec.append(specT, specB); spec.hidden = true;
  let follow = true; try { follow = localStorage.getItem('cupnight.coop.follow') !== '0'; } catch (e) {}
  specB.onclick = e => { e.stopPropagation(); follow = !follow; try { localStorage.setItem('cupnight.coop.follow', follow ? '1' : '0'); } catch (x) {} specAt = 0; draw(); };
  // War summary: built from the war journal every engine keeps from the worlds it applied (Sim.S.war.cw.hist)
  const sumRow = el('div', 'spec'), sumB = el('button', 'watch', 'War summary');
  sumB.type = 'button'; sumRow.append(el('span', null, 'The war is over for you'), sumB); sumRow.hidden = true;
  sumB.onclick = e => { e.stopPropagation(); sumShow(); };
  panel.append(head, list, msg, spec, sumRow, cfg);
  const summon = el('div'); summon.id = 'coopSummon'; summon.hidden = true; summon.appendChild(el('span', null, T.summoning));
  const banner = el('div'); banner.id = 'coopReady'; banner.hidden = true;
  const timerEl = el('div'); timerEl.id = 'coopTimer'; timerEl.hidden = true;
  document.body.append(panel, summon, banner, timerEl);
  let flashT = null, flashMsg = null;
  msg.addEventListener('click', () => { const p = client.state.phase; if ((p === 'lost' || p === 'replaced') && client.retry) client.retry(); });
  const evSeen = new Set();   // the host moved to someone else (the old host was away too long)
  function hostNews() { const ev = client.state.events || []; for (const e of ev) if (e && e.t === 'host_changed' && !evSeen.has(e)) { evSeen.add(e); flash(client.state.you && e.playerId === client.state.you.playerId ? T.youHost : T.newHost(e.name || '?', e.reason)); } }
  function flash(t) { flashMsg = t; clearTimeout(flashT); flashT = setTimeout(() => { flashMsg = null; draw(); }, 6000); draw(); }

  function draw() {
    const st = client.state, room = st.room;
    title.textContent = T.room + (st.session ? ' · ' + st.session.code : '');
    list.textContent = '';
    const v = Sim.coop ? Sim.coop() : null, wv = v && v.war;
    if (room) {
      for (const p of room.players) {
        const L = p.life || {}, li = el('li', st.you && p.playerId === st.you.playerId ? 'me' : '');
        li.appendChild(el('span', null, p.name + (p.host ? ' ★' : '')));
        let s, c = 's' + (L.ready ? ' r' : '');
        if (wv) {   // war: what my engine knows about each master
          const h = st.you && p.playerId === st.you.playerId ? wv.me : wv.humans.find(x => x.pid === p.playerId);
          s = clsName(L.cls) + ' · ' + (!h ? '' : h.dead ? T.dead : h.done ? T.out : h.alive ? T.alive : T.down);
          if (h && (h.dead || !h.alive)) c = 's x';
          if (p.status !== 'connected') s += ' · ' + T.off;
          if (p.status === 'connected' && h && !h.dead && !h.done && T.act[p.act]) s += ' · ' + T.act[p.act];   // so the others see whom they wait for
        } else {
          s = p.status !== 'connected' ? T.off : L.ready ? T.ready + (L.cls ? ' · ' + clsName(L.cls) : '') : L.cls ? T.summoned : room.phase ? T.living + ' · ' + T.age(L.age || 0) : '';
          if (p.status === 'connected' && room.phase === 'life' && !L.ready && p.act !== 'wait' && T.act[p.act]) s += ' · ' + T.act[p.act];
        }
        const sp = el('span', c, s);
        const wk = wv && p.act === 'battle' ? watchable(p.playerId) : null;   // a battle of other masters I can watch
        if (wk) { const b = el('button', 'watch', T.watch); b.type = 'button'; b.title = T.watchT; b.onclick = e => { e.stopPropagation(); watchOpen(wk); }; sp.appendChild(b); }
        li.appendChild(sp);
        list.appendChild(li);
      }
      if (wv) boutRows(wv);   // last night's fights of two NPC pairs: watchable as a replay
      if (wv) { const li = el('li'); li.append(el('span', null, T.npcLeft(wv.npcs.filter(x => x.alive).length + '/' + wv.npcs.length)), el('span', 's', T.day(wv.day))); list.appendChild(li); }
    }
    let m = '';
    if (st.phase === 'ended') m = T.ended;
    else if (st.phase === 'reconnecting') m = T.recon(st.tries || 1);
    else if (st.phase === 'lost') m = T.lost;
    else if (st.phase === 'replaced') m = T.replaced;
    else if (!room) m = T.conn;
    else if (!room.phase) m = T.notStarted;
    else if (wv && wv.wait) m = wv.wait.k === 'day' ? T.waitDay(wv.wait.n) : wv.wait.k === 'final' ? T.waitFinal : wv.wait.k === 'intents' ? T.waitIntents : wv.wait.k === 'pvp' ? T.waitDuel : wv.wait.k === 'combat' ? T.waitBattle : wv.wait.k === 'pvpb' ? T.waitBracket : T.waitWorld;
    else if (room.phase === 'war_ready') m = T.allReady;
    else if (room.phase === 'life') { const n = room.players.filter(p => p.life && p.life.ready).length; if (v && v.ready) m = T.waitAll(n, room.players.length); }
    if (outbox.length > 1) m = (m ? m + ' · ' : '') + T.pending(outbox.length);
    if (life.st.warn === 'class_clash') m = T.clash + (m ? ' ' + m : '');
    if (epiPanel(room)) m = epiMsg() || m;   // co-op M5: the epilogue replaces the war rows
    if (flashMsg) m = flashMsg;
    msg.textContent = m; msg.hidden = !m; msg.style.cursor = st.phase === 'lost' || st.phase === 'replaced' ? 'pointer' : '';
    const w = W();
    cfg.hidden = !(wv && st.you && st.you.host);
    if (w && w.cfg && document.activeElement !== sel) sel.value = String(w.cfg.timer);
    if (inEpiRoom()) { const e = st.epi, r = room.epi; cfg.hidden = !(r && st.you && r.host === st.you.playerId); if (e && e.cfg && document.activeElement !== sel) sel.value = String(e.cfg.timer); }   // co-op M5
    // Banner while READY (time stopped)
    banner.hidden = !(v && v.ready && !wv);
    banner.textContent = room && room.phase === 'war_ready' ? T.allReady : T.youReady;
    // Do not start a life before the host started the lives (the room's seed is needed)
    const sb = document.getElementById('startBtn');
    if (sb) sb.disabled = !(room && room.phase === 'life' && st.you && typeof st.you.seed === 'number');
  }

  // ---- M4.1: start the shared war
  let startSent = false;
  function warStep() {
    const st = client.state, room = st.room, v = Sim.coop ? Sim.coop() : null;
    if (!room || !v || !st.you) return;
    // Host: build the roster from this engine once everyone is READY
    if (room.phase === 'war_ready' && st.you.host && v.ready && !v.war && !startSent && st.phase === 'open') {
      const ro = Sim.coopRoster(room.taken || []);
      if (ro) { startSent = true; client.warStart(ro.npcs).then(r => { if (!r.ok && r.code !== 'already_started') startSent = false; }); }
    }
    // Everyone: the roster arrived and this engine is still READY → start the war
    const w = W();
    if (w && w.roster && v.ready && !v.war) {
      const me = st.you.playerId;
      if (Sim.coopWarStart({ npcs: w.roster.npcs, humans: w.roster.humans.filter(h => h.pid !== me) })) draw();
    }
  }

  // ---- M4.1: the host's speed for everyone · decision time limit with auto-pick
  const inWar = () => { const v = Sim.coop ? Sim.coop() : null; return !!(v && v.war && !v.war.ended && Sim.S && Sim.S.phase === 'war'); };
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('.ctrl [data-sp]');
    if (!b || !inWar()) return;
    const st = client.state, w = W();
    if (st.you && st.you.host) client.warCfg(+b.dataset.sp, (w && w.cfg && w.cfg.timer) || 15);
    else flash(T.speedHost);
  }, true);
  let tDec = null, tAt = 0, hidAt = 0, lastFrame = performance.now();
  // Away: after 3 decisions in a row left to the timer, the next ones wait only 3 s, so one absent player does not hold the room up. Any choice of your own ends it
  let tMiss = 0; const AWAY_N = 3, AWAY_MS = 3000;
  const decLim = base => tMiss >= AWAY_N ? Math.min(base, AWAY_MS) : base, decTxt = s => (tMiss >= AWAY_N ? T.away : T.timer)(Math.max(0, s));
  // M4.2: this page waits on a board slot it already filled; a player who never fills theirs gets 'auto' (the room checks the time too)
  const seenAt = {}, askedAt = {};
  function absentFill() {
    const v = Sim.coop ? Sim.coop() : null, q = v && v.war && v.war.wait, w = W(), me = myPid();
    if (!q || !q.slot || q.k === 'combat' || !w || !me || client.state.phase !== 'open') return;
    const B = (w.boards[q.n] || {})[q.slot] || {}, key = q.n + '|' + q.slot, now = Date.now(), r = client.state.room;
    for (const p of q.pids || []) {   // a master already out of the war (or out of the room) shows a 'down' card at once
      if (p === me || B[p] !== undefined || !(w.done.includes(p) || (r && !r.players.some(x => x.playerId === p))) || now - (askedAt[key + p] || 0) < 4000) continue;
      askedAt[key + p] = now; client.warPut(q.n, q.slot, 'down', p);
    }
    if (B[me] === undefined || q.any) return;
    if (!seenAt[key]) seenAt[key] = now;
    if (now - seenAt[key] < (((w.cfg && w.cfg.timer) || 15) + 9) * 1000) return;
    for (const p of q.k === 'intents' ? livePids() : (q.pids || [])) {
      if (p === me || B[p] !== undefined || now - (askedAt[key + p] || 0) < 4000) continue;
      askedAt[key + p] = now; client.warPut(q.n, q.slot, 'auto', p);
    }
  }
  (function frame() { lastFrame = performance.now(); requestAnimationFrame(frame); })();
  function warClock() {
    const w = W();
    // A hidden or covered tab gets no animation frames (the page's loop stops): keep this engine going during the war
    // so the others are not held up (timers still run, ~1/s). Some browsers starve frames without setting document.hidden
    if ((document.hidden || performance.now() - lastFrame > 1000) && inWar()) {
      const now = performance.now(), dt = hidAt ? Math.min(2, (now - hidAt) / 1000) : 0.25; hidAt = now;
      try { for (let t = dt; t > 0.001; t -= 0.25) Sim.tick(Math.min(0.25, t)); } catch (e) {}
    } else hidAt = 0;
    absentFill();
    if (inWar() && w && w.cfg && Sim.S.speed !== w.cfg.speed) { Sim.S.speed = w.cfg.speed; try { window.__coopUI.syncCtrl(); } catch (e) {} }
    const d = inWar() && Sim.S.pending;
    if (!d || life.st.busy) { if (tDec && !d) tMiss = 0; tDec = null; timerEl.hidden = true; return; }   // a decision gone before its time ran out: the player chose
    const lim = decLim(((w && w.cfg && w.cfg.timer) || 15) * 1000), now = Date.now();
    if (d !== tDec) { if (tDec) tMiss = 0; tDec = d; tAt = now; }
    const left = Math.ceil((lim - (now - tAt)) / 1000);
    timerEl.hidden = false; timerEl.textContent = decTxt(left);
    if (now - tAt >= lim) {
      tDec = null; tMiss++;
      try { window.__coopUI.choose(Sim.autoChoice(d)); } catch (e) { try { Sim.resolve(Sim.autoChoice(d), ''); } catch (e2) {} }
    }
  }

  // a master's name in this page's language (the engine's name tables: a Korean name reads 'Han Seoyun' in English)
  const nmT = s => { try { const H = Sim.hooks ? Sim.hooks() : null; return H && H.coopTr ? H.coopTr(String(s)) : String(s); } catch (e) { return String(s); } };
  // ---- C2: the battle window
  let btBox = null, btFrame = null, btKey = null, btReady = false;
  const btShut = {};
  function btOpen() {
    if (!btBox) {
      btBox = document.createElement('div'); btBox.id = 'coopBattle';
      btBox.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(8,6,12,.92);display:flex';
      btFrame = document.createElement('iframe'); btFrame.title = T.openBattle; btFrame.style.cssText = 'flex:1;border:0;width:100%;height:100%';
      btBox.appendChild(btFrame); document.body.appendChild(btBox);
    }
    btBox.hidden = false; btBox.style.display = 'flex';
  }
  // Watching a turn battle of other masters: the same arena in spectator mode, fed from the room's record like my own battles
  function watchable(pid) {
    const w = W(), me = myPid(); if (!w || !w.bts || !me || btKey) return null;
    for (const [k, b] of Object.entries(w.bts)) { const ps = b.ps || [b.a, b.b];
      if (b.mode === 'turn' && !b.end && ps.includes(pid) && !ps.includes(me) && !btShut['w:' + k]) return k; }
    return null;
  }
  // out of the war while it goes on: dead, or this master's war is over (the room keeps them in war.done)
  const isSpectator = () => { const room = client.state.room, me = myPid(); if (!room || room.phase !== 'war' || !me) return false;
    const v = Sim.coop ? Sim.coop() : null; return !!(Sim.S && (Sim.S.dead || (v && v.war && v.war.ended))) || ((room.war && room.war.done) || []).includes(me); };
  let specAt = 0, specEnd = 0;
  function spectate() {
    const on = isSpectator(); spec.hidden = !on; if (!on) return;
    const w = W(), live = Object.entries((w && w.bts) || {}).filter(([k, b]) => b.mode === 'turn' && !b.end && !btShut['w:' + k]);
    specT.textContent = live.length ? `Spectator · ${live.length} battle${live.length > 1 ? 's' : ''} going on` : 'Spectator · no battle right now';
    specB.textContent = follow ? 'Follow battles: on' : 'Follow battles: off';
    if (!follow) return;
    const cur = btKey && w && w.bts && w.bts[btKey];
    if (cur && cur.end) { if (!specEnd) specEnd = Date.now(); if (Date.now() - specEnd > 6000) { btBox.style.display = 'none'; btKey = null; specEnd = 0; } return; }   // a finished battle stays on screen a moment
    if (btKey || !live.length || Date.now() - specAt < 2000) return;
    specAt = Date.now(); watchOpen(live[0][0]);
  }
  // ---- War summary
  const sumBox = el('div'); sumBox.id = 'coopSum'; sumBox.hidden = true; document.body.appendChild(sumBox);
  sumBox.onclick = e => { if (e.target === sumBox) sumBox.hidden = true; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function sumData() { const S = Sim.S, cw = S && S.war && S.war.cw; if (!(cw && Array.isArray(cw.hist) && cw.hist.length)) return null;
    const w = W(), hist = cw.hist.map(e => ({ ...e })), B = (d, k) => { const s = w && w.boards && w.boards[d] && w.boards[d]['r:' + k]; return s && s._ && typeof s._ === 'object' ? s._ : null; };
    for (const [k, F] of Object.entries((w && w.worlds) || {})) if (k[0] === 'F' && F && Array.isArray(F.pvp)) for (const v of F.pvp) if (v && !hist.some(e => e.k === 'duel' && e.key === v.key)) hist.push({ d: +k.slice(1), k: 'duel', key: v.key, a: v.a, b: v.b, kind: 'final', al: v.al });   // the final bracket
    for (const e of hist) if (e.k === 'duel' && !e.win) { const r = B(e.d, e.key); if (r && typeof r.win === 'string') { e.win = r.win; e.ws = Array.isArray(r.winners) ? r.winners : null; } }   // results the engine had not read yet
    hist.sort((a, b) => a.d - b.d); return { S, cw, hist }; }
  function sumHtml() {
    const x = sumData(); if (!x) return '';
    const me = myPid(), w = W(), hs = (w && w.roster && w.roster.humans) || [], nm = p => { const h = hs.find(y => y.pid === p); return (h && h.name && nmT(h.name)) || (x.cw.humans.find(y => y.pid === p) || {}).name || 'a master'; };
    const tally = {}; const t = p => tally[p] || (tally[p] = { w: 0, l: 0 });
    for (const e of x.hist) if (e.k === 'duel' && e.win) for (const p of [e.a, e.b, ...(e.al || [])]) { const won = e.ws ? e.ws.includes(p) : p === e.win; won ? t(p).w++ : t(p).l++; }
    const fell = {}; for (const e of x.hist) if (e.k === 'out' && e.pid && !fell[e.pid]) fell[e.pid] = e.d;
    const rows = [...new Set([me, ...hs.map(h => h.pid)])].filter(Boolean).map(p => { const h = hs.find(y => y.pid === p) || {}, r = t(p), mine = p === me, dead = mine ? (x.S.dead || !x.S.war.heroAlive) : fell[p] != null || (x.cw.humans.find(y => y.pid === p) || {}).alive === false;
      return `<tr class="${mine ? 'me' : ''}"><td>${esc(nm(p))}${mine ? ' (you)' : ''}</td><td class="f">${esc(h.cls ? h.cls[0].toUpperCase() + h.cls.slice(1) : '')}</td><td>${r.w}W ${r.l}L</td><td class="f">${dead ? 'out' + (fell[p] ? ' on night ' + fell[p] : '') : 'still standing'}</td></tr>`; }).join('');
    const line = e => e.k === 'duel' ? `${esc(nm(e.a))}${(e.al || []).length ? ' and ' + e.al.map(nm).map(esc).join(', ') : ''} ${e.bet ? 'betrayed' : e.kind === 'raid' ? 'raided' : e.kind === 'final' ? 'faced in the final battle' : 'ran into'} ${esc(nm(e.b))}${e.win ? ' — ' + esc(nm(e.win)) + ' won' : ''}`
      : e.k === 'pact' ? `${esc(nm(e.a))} and ${esc(nm(e.b))} sealed an alliance` : e.k === 'fall' ? `${esc(e.n)} fell` : e.k === 'out' ? `${esc(nm(e.pid))} was out of the war` : e.k === 'cx' ? esc(e.n) : e.k === 'ev' ? 'City news: ' + esc(e.n) : e.k === 'ovs' ? esc(e.n) : e.k === 'aday' ? `${esc(nm(e.a))} and ${esc(nm(e.b))} spent a day together, as allies` : e.k === 'org' ? esc(e.n) : e.k === 'so' ? `${esc(nm(e.pid))} found a Spirit Origin record: ${esc(e.n)}` : '';
    const ev = x.hist.filter(e => e.k !== 'out' || !x.hist.some(q => q.k === 'duel' && q.d === e.d && (q.a === e.pid || q.b === e.pid))).map(e => [e.d, line(e)]).filter(r => r[1]);
    const best = Object.entries(tally).sort((a, b) => b[1].w - a[1].w || a[1].l - b[1].l)[0], bet = x.hist.filter(e => e.k === 'duel' && e.bet).length, pacts = x.hist.filter(e => e.k === 'pact').length;
    const hl = [best && best[1].w ? `Most victories: <b>${esc(nm(best[0]))}</b> (${best[1].w})` : '', pacts ? `Alliances sealed: ${pacts}` : '', bet ? `Betrayals: ${bet}` : '', `Nights: ${Math.max(...x.hist.map(e => e.d | 0))}`].filter(Boolean).join(' · ');
    return `<div class="box"><h3>The war in review</h3><div class="hl">${hl}</div><h4>Masters</h4><table>${rows}</table><h4>Night by night</h4><ol>${ev.map(([d, s]) => `<li><b>Night ${d}</b> ${s}</li>`).join('') || '<li>Nothing of note.</li>'}</ol><button type="button">Close</button></div>`;
  }
  function sumShow() { const h = sumHtml(); if (!h) return; sumBox.innerHTML = h; sumBox.hidden = false; const b = sumBox.querySelector('button'); if (b) b.onclick = () => { sumBox.hidden = true; }; }
  // The button shows once my war is over; the summary opens by itself once, when the whole room's war has ended
  function sumCheck() { const room = client.state.room, x = sumData(); const mineOver = !!(x && Sim.S && (Sim.S.dead || (Sim.S.war && Sim.S.war.ended) || Sim.S.phase !== 'war'));
    sumRow.hidden = !mineOver;
    const roomOver = !!(room && room.code && x && (['epi_ready', 'epi', 'over'].includes(room.phase) || (room.phase === 'war' && room.war && Array.isArray(room.war.done) && Array.isArray(room.players) && room.players.length && room.players.every(p => room.war.done.includes(p.playerId)))));
    if (roomOver) { const k = 'cupnight.coop.sum.' + room.code; let seen = false; try { seen = !!localStorage.getItem(k); localStorage.setItem(k, '1'); } catch (e) {} if (!seen) sumShow(); } }
  function watchOpen(key) {
    const w = W(), rec = w && w.bts && w.bts[key]; if (!rec || btKey) return;
    btKey = key; btReady = false; btOpen();
    const ps = rec.ps || [rec.a, rec.b], names = {};
    ps.forEach((p, i) => { const h = w.roster && w.roster.humans.find(x => x.pid === p); names['abcdefg'[i]] = (h && h.name && nmT(h.name)) || 'A master'; });
    btFrame.onload = () => {
      try {
        const cw = btFrame.contentWindow, close = () => { btBox.style.display = 'none'; btKey = null; if (isSpectator()) btShut['w:' + key] = 1; };   // a spectator who closes a battle is not sent back to it
        cw.TurnArena.watch(w.bts[key], { names, famLv: Sim.coopFamiliar ? Sim.coopFamiliar() : 0, close,
          scout: () => { const r = Sim.coopScout ? Sim.coopScout(key, ps) : null; return r ? Object.fromEntries(ps.map((p, i) => ['abcdefg'[i], r[p] | 0])) : null; } });
        btReady = true;
      } catch (e) { btBox.style.display = 'none'; btKey = null; }
    };
    btFrame.src = 'combat/index.html?live=1&watch=1&k=' + encodeURIComponent(key);
    draw();
  }
  // Last night's fights between two NPC pairs (the host noted them in the world): a replay in the turn arena. The engine decided each fight by
  // itself; the replay is a turn battle of the same two servants (their health before it) whose seed gives the same winner.
  const svCls = id => { const T0 = window.CombatTurn, h = T0 && T0.HER && T0.HER.HEROES[id]; return h ? clsName(h.cls) : 'Servant'; };
  function boutRows(wv) {
    const L = wv.bouts || []; if (!L.length || (wv.boutsD | 0) < wv.day - 1 || btKey) return;
    L.forEach((b, k) => { const li = el('li'), sp = el('span', 's'), bt = el('button', 'watch', T.watch);
      bt.type = 'button'; bt.title = T.boutT; bt.onclick = e => { e.stopPropagation(); boutOpen(b, k, wv.boutsD | 0); };
      sp.appendChild(bt); li.append(el('span', null, T.bout(wv.boutsD | 0, svCls(b.a.hero), svCls(b.b.hero))), sp); list.appendChild(li); });
  }
  function boutRec(b, day, k) {
    const C = window.CombatTurn; if (!C || !b || !b.a || !b.b) return null;
    const sd = (id, x) => ({ id, human: false, master: { name: x.m || 'A master', seals: 1, circuits: Math.max(20, Math.min(90, x.pw || 50)), hpPct: 100, magic: ['gandr', 'reinforce', 'heal'], magicLv: { gandr: 1, reinforce: 1, heal: 1 } },
      servants: [{ hero: x.hero, hpPct: Math.max(1, Math.min(100, x.hp | 0)), sm: 80, trust: 60, compat: 55 }] });
    for (let s = 0; s < 80; s++) {
      const seed = (Math.imul(day + 1, 7919) + Math.imul(k + 1, 104729) + Math.imul(s, 15485863)) | 1;
      const setup = { seed, env: { terrain: ['street', 'park', 'forest', 'river'][(seed >>> 0) % 4] }, sides: [sd('a', b.a), sd('b', b.b)] };
      let st; try { st = C.create(JSON.parse(JSON.stringify(setup))); } catch (e) { return null; }
      let n = 0; while (!st.over && n < 80) { C.resolve(st); n++; }
      const win = st.over ? (st.over.winner || null) : null;
      if (st.over && win === (b.win || null)) return { setup, inputs: Array.from({ length: n }, (_, i) => [i, 'done']), t0: 0, dl: 0, off: 0, mode: 'turn' };
    }
    return null;
  }
  function boutOpen(b, k, day) {
    if (btKey) return; const rec = boutRec(b, day, k); if (!rec) { flash(T.boutNo); return; }
    btKey = 'bout:' + day + ':' + k; btReady = false; btOpen();
    const names = { a: b.a.m || 'A master', b: b.b.m || 'A master' };
    btFrame.onload = () => {
      try { const cw = btFrame.contentWindow, close = () => { btBox.style.display = 'none'; btKey = null; draw(); };
        cw.TurnArena.watch(rec, { names, famLv: 0, close, replay: 1 }); btReady = true; }
      catch (e) { btBox.style.display = 'none'; btKey = null; }
    };
    btFrame.src = 'combat/index.html?live=1&watch=1&k=' + encodeURIComponent(btKey);
    draw();
  }
  // C11: a battle against an NPC pair — the engine holds its setup (S.war.npcBt); the arena runs it by itself and hands the result back
  function npcView(q) {
    const nb = q && q.k === 'npcbt' && Sim.S && Sim.S.war && Sim.S.war.npcBt;
    if (!nb || nb.key !== q.key || btShut[nb.key] || nb.key === btKey) return false;
    btKey = nb.key; btReady = false; btOpen();
    const fail = () => { try { Sim.coopNpcResult(nb.key, { error: 1 }); } catch (e) {} btShut[nb.key] = 1; btBox.style.display = 'none'; btKey = null; };
    btFrame.onload = () => {
      try {
        const cw = btFrame.contentWindow, run = cw.TurnArena ? cw.TurnArena.solo : cw.CombatArena.solo;   // C12: the turn-based arena
        const ok = run(nb.setup, { side: 'a', names: nb.names,
          done: sum => { try { Sim.coopNpcResult(nb.key, sum); } catch (e) {} },
          close: () => { btShut[nb.key] = 1; btBox.style.display = 'none'; btKey = null; } });
        if (ok === false) fail(); else btReady = true;
      } catch (e) { fail(); }
    };
    btFrame.onerror = fail;
    btFrame.src = 'combat/index.html?solo=1&k=' + encodeURIComponent(nb.key);
    return true;
  }
  function battleView() {
    const v = Sim.coop ? Sim.coop() : null, q = v && v.war && v.war.wait, w = W();
    if (npcView(q)) return;
    const key = q && q.k === 'combat' && w && w.bts && w.bts[q.key] && !btShut[q.key] ? q.key : null;
    if (key && key !== btKey) { // a new battle: (re)load the arena in the frame
      btKey = key; btReady = false;
      // side ids follow the sorted player ids of the meeting (C4: up to 7); every side gets its master's name
      const rec = w.bts[key], ps = rec.ps || [rec.a, rec.b], side = 'abcdefg'[ps.indexOf(myPid())], names = {};
      ps.forEach((p, i) => { const h = w.roster && w.roster.humans.find(x => x.pid === p); names['abcdefg'[i]] = (h && h.name && nmT(h.name)) || 'A master'; });
      btOpen();
      btFrame.onload = () => {
        try {
          const cw = btFrame.contentWindow, close = () => { btShut[key] = 1; btBox.style.display = 'none'; btKey = null; };
          if (w.bts[key].mode === 'turn' && cw.TurnArena)   // C12: a turn battle — my choices and reactions go to the server
            cw.TurnArena.live(w.bts[key], { side, names, pick: p => client.btPick(key, p), cast: (k, t) => client.btCast(key, k, t), react: (c, id) => client.btReact(key, c, id), close });
          else cw.CombatArena.live(w.bts[key], { side, names, send: cmd => client.btCmd(key, cmd), close });
          btReady = true;
        } catch (e) {}
      };
      btFrame.src = 'combat/index.html?live=1&k=' + encodeURIComponent(key);
      return;
    }
    if (btKey && btReady && w && w.bts[btKey]) { try { const r = w.bts[btKey], cw = btFrame.contentWindow; if (r.mode === 'turn') cw.TurnArena.feed(r); else cw.CombatArena.feed(r); } catch (e) {} }
  }

  // ---- co-op M5: shared post-war life
  const EP_T = { hold: 'The war is over for you. Waiting for the other masters to come out of it…', year: y => `Year ${y} after the war — waiting for the other masters' year to end`,
    meet: 'Waiting for the other master\'s answer…', yr: y => `Year ${y} after the war`, keep: { stay: 'servant at your side', mana: 'servant kept by mana', none: '' }, spect: 'spectating', over: 'Every master\'s story has ended.' };
  const inEpiRoom = () => { const r = client.state.room; return !!(r && (r.phase === 'epi' || r.phase === 'epi_ready' || r.phase === 'over')); };
  const epiV = () => (Sim.coopEpi ? Sim.coopEpi() : null);
  const inEpi = () => { const v = epiV(); return !!(v && !v.done && Sim.S && Sim.S.phase === 'epi' && !Sim.S.dead); };
  function epiPanel(room) {
    const v = epiV(); if (!room || !(inEpiRoom() || (v && v.hold))) return false;
    const R = room.epi || { info: {}, done: [], dead: [] }; list.textContent = '';
    for (const p of room.players) {
      const I = (R.info || {})[p.playerId] || {}, dead = (R.dead || []).includes(p.playerId) || I.alive === false, li = el('li', client.state.you && p.playerId === client.state.you.playerId ? 'me' : '');
      li.appendChild(el('span', null, p.name + (R.host === p.playerId ? ' ★' : '')));
      li.appendChild(el('span', 's' + (dead ? ' x' : ''), [dead ? T.dead : I.age ? T.age(I.age) : '', !dead && EP_T.keep[I.keep] || '', p.status !== 'connected' ? T.off : ''].filter(Boolean).join(' · ')));
      list.appendChild(li);
    }
    if (R.year) { const li = el('li'); li.append(el('span', null, EP_T.yr(R.year))); list.appendChild(li); }
    return true;
  }
  function epiMsg() {
    const v = epiV(), room = client.state.room; if (room && room.phase === 'over') return EP_T.over;
    if (!v) return Sim.S && Sim.S.dead ? EP_T.spect : '';
    if (v.hold) return EP_T.hold;
    if (v.wait && v.wait.k === 'meet') return EP_T.meet;
    if (v.wait && v.wait.k === 'year') return EP_T.year(v.wait.y - 1);
    return '';
  }
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest && e.target.closest('.ctrl [data-sp]');
    if (!b || !inEpi()) return;
    const st = client.state, R = st.room && st.room.epi, ep = st.epi;
    if (R && st.you && R.host === st.you.playerId) client.epiCfg(+b.dataset.sp, (ep && ep.cfg && ep.cfg.timer) || 15);
    else flash(T.speedHost);
  }, true);
  let eDec = null, eAt = 0, eHid = 0;
  // Same behaviour as warClock in the epilogue: a hidden tab keeps its engine going, the host's speed, auto-pick when the time runs out
  function epiClock() {
    if (!epi) return;
    const v = epiV(), ep = client.state.epi, live = inEpi();
    epi.fill(v);
    if ((document.hidden || performance.now() - lastFrame > 1000) && live) {
      const now = performance.now(), dt = eHid ? Math.min(2, (now - eHid) / 1000) : 0.25; eHid = now;
      try { for (let t = dt; t > 0.001; t -= 0.25) Sim.tick(Math.min(0.25, t)); } catch (e) {}
    } else eHid = 0;
    if (live && ep && ep.cfg && Sim.S.speed !== ep.cfg.speed) { Sim.S.speed = ep.cfg.speed; try { window.__coopUI.syncCtrl(); } catch (e) {} }
    const d = live && !(v && v.done) && Sim.S.pending;
    if (!d) { if (eDec) tMiss = 0; eDec = null; if (!inWar()) timerEl.hidden = true; return; }
    const lim = decLim(((ep && ep.cfg && ep.cfg.timer) || 15) * 1000), now = Date.now();
    if (d !== eDec) { if (eDec) tMiss = 0; eDec = d; eAt = now; }
    timerEl.hidden = false; timerEl.textContent = decTxt(Math.ceil((lim - (now - eAt)) / 1000));
    if (now - eAt >= lim) { eDec = null; tMiss++; try { window.__coopUI.choose(Sim.autoChoice(d)); } catch (e) { try { Sim.resolve(Sim.autoChoice(d), ''); } catch (e2) {} } }
  }

  client.subscribe(st => {
    const room = st.room, me = client.me();
    if (room && me) {
      life.server(me.life || null);
      life.setTaken(room.players.filter(p => p.playerId !== me.playerId).map(p => p.life && p.life.cls).filter(Boolean));
    }
    if (st.phase === 'open') { flush(); if (epi) epi.flush(); }
    warStep();
    battleView();
    draw();
  });
  // Battles I am not in: the room sends every page each battle's setup and turn inputs, so the turn core replays it here and my engine
  // gets a digest (start · each finished turn · end) — it writes the news to my life record with as much detail as my intel allows.
  // A player whose page says 'npc' is fighting an NPC pair (no record here): only the start and the end are known.
  const watchSeen = {}, actSeen = {};
  function watchBattles() {
    const v = Sim.coop ? Sim.coop() : null, w = W(), me = myPid(), room = client.state.room;
    if (!Sim.coopWatch || !v || !v.war || !w || !me) return;
    const busy = new Set();
    for (const [key, b] of Object.entries(w.bts || {})) {
      const ps = b.ps || [b.a, b.b]; if (!b.end) ps.forEach(p => busy.add(p));
      if (ps.includes(me) || b.mode !== 'turn' || !b.setup) continue;
      let s = watchSeen[key];
      if (!s) { s = watchSeen[key] = { n: -1, t: 0, end: !!b.end }; if (s.end) continue; Sim.coopWatch({ key, ps, stage: 'start' }); }
      if (s.end) continue;
      const ins = b.inputs || [];
      if (ins.length !== s.n && typeof CombatTurn !== 'undefined') {
        s.n = ins.length;
        try {
          const n = CombatTurn.news(b.setup, ins, s.t), pid = id => ps['abcdefg'.indexOf(id)];
          if (n.t > s.t) {
            const hp = {}; for (const [id, x] of Object.entries(n.hp)) if (pid(id)) hp[pid(id)] = x;
            Sim.coopWatch({ key, ps, stage: 'turn', t: n.t, hp, np: n.np.map(pid).filter(Boolean), down: n.down.map(pid).filter(Boolean) }); s.t = n.t;
          }
        } catch (e) {}
      }
      if (b.end) { s.end = true; Sim.coopWatch({ key, ps, stage: 'end', win: (b.end && b.end.win) || null }); }
    }
    if (!room) return;
    for (const p of room.players) {
      if (p.playerId === me) continue;
      const q = actSeen[p.playerId] || (actSeen[p.playerId] = { key: null });
      const a = p.status === 'connected' ? p.act || null : null;
      if (a === 'npc' && !q.key && !busy.has(p.playerId)) { q.key = 'npc:' + p.playerId + ':' + v.war.day + ':' + Date.now(); Sim.coopWatch({ key: q.key, ps: [p.playerId], stage: 'start', npc: 1 }); }
      else if (q.key && a !== 'npc') { Sim.coopWatch({ key: q.key, ps: [p.playerId], stage: 'end', npc: 1 }); q.key = null; }
    }
  }
  // What I am doing right now (battle · event · waiting · playing), told to the room so the others' panels show whom they wait for
  function actNow() {
    const S = Sim.S, v = Sim.coop ? Sim.coop() : null, wv = v && v.war, q = wv && wv.wait;
    if (!S || S.dead) return null;
    if (q && q.k === 'npcbt') return 'npc';   // against an NPC pair (others' pages tell their life record)
    if (q && ['combat', 'pvp'].includes(q.k)) return 'battle';
    if (S.pending) return 'event';
    if (q || (v && v.ready && !wv)) return 'wait';
    return 'play';
  }
  let actAt = 0;
  function actSend() {
    const st = client.state, room = st.room;
    if (st.phase !== 'open' || !room || !room.phase || !st.you || !client.act) return;
    const me = room.players.find(p => p.playerId === st.you.playerId), a = actNow();
    if (!a || !me || me.act === a || Date.now() - actAt < 1500) return;
    actAt = Date.now(); client.act(a);
  }
  setInterval(() => { if (client.state.phase === 'open' && client.state.room && client.state.room.phase === 'life') life.poll(); hostNews(); try { spectate(); } catch (e) {} try { sumCheck(); } catch (e) {} warStep(); battleView(); flush(); actSend(); try { watchBattles(); } catch (e) {} draw(); }, 1000);
  setInterval(warClock, 250);
  setInterval(epiClock, 250);   // co-op M5
  setInterval(() => { if (epi) epi.flush(); }, 1000);
  if (!client.resume()) draw();
})();
