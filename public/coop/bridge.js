// co-op M3: game page ↔ co-op room. Loaded only when the game page was opened as /?coop=1 from the co-op lobby in this tab
// (index.html sets window.COOP_ROOM from the tab's lobby session). Single-player never loads this file.
// - connects to the room with the tab's session (lobby-core) · starts the life with the room's seed
// - claims the servant class on the server before a summon is applied (life-core) · reports age and READY
// - draws a small room panel (players · ages · READY) and the waiting / summoning banners
(function () {
  'use strict';
  const COOP = window.COOP_ROOM;
  if (!COOP || !window.CoopLobby || !window.CoopLife || typeof Sim === 'undefined' || typeof makeSim !== 'function') return;
  let lang = 'ko';
  try { const v = JSON.parse(localStorage.getItem('cupnight.lang') || 'null'); lang = v ? (v === 'ko' ? 'ko' : 'en') : ((navigator.language || 'ko').toLowerCase().startsWith('ko') ? 'ko' : 'en'); } catch (e) {}
  const T = {
    ko: {
      room: '협동 방', lobby: '대기실', notStarted: '방장이 아직 「삶 시작」을 누르지 않았습니다. 대기실에서 기다려 주세요.',
      age: a => a + '세', ready: '준비 완료', summoned: '소환함', living: '살아가는 중', off: '연결 끊김',
      waitAll: (a, b) => `준비 완료 ${a}/${b} · 다른 마스터들이 성배전쟁에 초대되기를 기다리는 중`,
      allReady: '모든 마스터가 준비되었습니다. 성배전쟁(공동 진행)은 다음 단계(M4)에서 열립니다.',
      youReady: '당신은 준비되었습니다. 시간이 멈췄습니다 — 다른 마스터를 기다립니다.',
      summoning: '소환진이 빛난다… 다른 마스터들과 클래스를 맞추는 중', claimFail: '방 서버에 닿지 않아 소환을 미뤘습니다. 다시 선택해 주세요.',
      clash: '경고: 다른 마스터와 클래스가 겹쳤습니다(오프라인 중 소환).', ended: '방과의 연결이 끝났습니다', conn: '방에 연결 중…', npc: n => 'NPC 조: ' + n,
    },
    en: {
      room: 'Co-op room', lobby: 'Lobby', notStarted: 'The host has not pressed “Start lives” yet. Please wait in the lobby.',
      age: a => 'age ' + a, ready: 'READY', summoned: 'summoned', living: 'living', off: 'offline',
      waitAll: (a, b) => `READY ${a}/${b} · waiting for the other masters to be invited to the Holy Grail War`,
      allReady: 'Every master is ready. The shared Holy Grail War opens in the next milestone (M4).',
      youReady: 'You are READY. Time has stopped — waiting for the other masters.',
      summoning: 'The circle glows… agreeing classes with the other masters', claimFail: 'Could not reach the room server, so the summon was put off. Please choose again.',
      clash: 'Warning: your class clashes with another master (summoned while offline).', ended: 'Disconnected from the room', conn: 'Connecting to the room…', npc: n => 'NPC pairs: ' + n,
    },
  }[lang];
  const CLS_N = Sim.CLS || {};
  const clsName = c => (CLS_N[c] && CLS_N[c].n) || c;

  const client = CoopLobby.createClient({ base: location.origin, WebSocket, fetch: (u, i) => fetch(u, i), storage: sessionStorage });
  const life = CoopLife.createLife({
    Sim, makeSim,
    claim: (c, h) => client.claim(c, h),
    progress: (a, y) => client.progress(a, y),
    ready: e => client.ready(e),
    onBusy: b => { summon.hidden = !b; },
  });
  Sim.setHooks(life.hooks);
  // Every decision of the page goes through the wrapped resolve. Without a possible summon it is applied synchronously, exactly as before
  Sim.resolve = (i, txt) => {
    life.resolve(i, txt).then(ok => {
      if (ok || !Sim.S || !Sim.S.pending) return;
      flash(T.claimFail);
      try { document.getElementById('dlg').classList.remove('hidden', 'busy'); window.__coopUI.showDecision(Sim.S.pending); } catch (e) {}
    });
  };
  window.CoopBridge = {
    client, life,
    lifeOpt: () => { const y = client.state.you; return y && typeof y.seed === 'number' ? { seed: y.seed } : {}; },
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
  #coopPanel li .s.r{color:#86ab92}
  #coopPanel .msg{padding:6px 10px;border-top:1px solid #2e2a3b;color:#d9c9a6}
  #coopPanel.min ul,#coopPanel.min .msg{display:none}
  #coopSummon{position:fixed;inset:0;z-index:9500;display:flex;align-items:center;justify-content:center;background:rgba(10,8,14,.6);color:#e3c98d;font:15px/1.5 system-ui,sans-serif;text-align:center;padding:20px}
  #coopSummon span{background:rgba(20,17,27,.95);border:1px solid #6b5126;border-radius:10px;padding:16px 20px;max-width:420px}
  #coopReady{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:8900;background:rgba(29,36,32,.95);border:1px solid #35503e;color:#bfe0c9;border-radius:8px;padding:8px 14px;font:13px/1.45 system-ui,sans-serif;max-width:calc(100vw - 20px);text-align:center}
  [hidden]{display:none!important}`;
  document.head.appendChild(css);
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
  const panel = el('div'); panel.id = 'coopPanel';
  const head = el('header'), title = el('b'), back = el('a', null, T.lobby + ' ↗');
  back.href = 'coop'; back.onclick = e => e.stopPropagation();
  head.append(title, back); head.onclick = () => panel.classList.toggle('min');
  const list = el('ul'), msg = el('div', 'msg');
  panel.append(head, list, msg);
  const summon = el('div'); summon.id = 'coopSummon'; summon.hidden = true; summon.appendChild(el('span', null, T.summoning));
  const banner = el('div'); banner.id = 'coopReady'; banner.hidden = true;
  document.body.append(panel, summon, banner);
  let flashT = null, flashMsg = null;
  function flash(t) { flashMsg = t; clearTimeout(flashT); flashT = setTimeout(() => { flashMsg = null; draw(); }, 6000); draw(); }

  function draw() {
    const st = client.state, room = st.room, me = client.me();
    title.textContent = T.room + (st.session ? ' · ' + st.session.code : '');
    list.textContent = '';
    const v = Sim.coop ? Sim.coop() : null;
    if (room) {
      for (const p of room.players) {
        const L = p.life || {}, li = el('li', st.you && p.playerId === st.you.playerId ? 'me' : '');
        li.appendChild(el('span', null, p.name + (p.host ? ' ★' : '')));
        const s = p.status !== 'connected' ? T.off : L.ready ? T.ready + (L.cls ? ' · ' + clsName(L.cls) : '') : L.cls ? T.summoned : room.phase ? T.living + ' · ' + T.age(L.age || 0) : '';
        li.appendChild(el('span', 's' + (L.ready ? ' r' : ''), s));
        list.appendChild(li);
      }
    }
    let m = '';
    if (st.phase === 'ended') m = T.ended;
    else if (!room) m = T.conn;
    else if (!room.phase) m = T.notStarted;
    else if (room.phase === 'war_ready') m = T.allReady;
    else { const n = room.players.filter(p => p.life && p.life.ready).length; if (v && v.ready) m = T.waitAll(n, room.players.length); }
    if (life.st.warn === 'class_clash') m = T.clash + (m ? ' ' + m : '');
    if (flashMsg) m = flashMsg;
    msg.textContent = m; msg.hidden = !m;
    // Banner while READY (time stopped)
    banner.hidden = !(v && v.ready);
    banner.textContent = room && room.phase === 'war_ready' ? T.allReady : T.youReady;
    // Do not start a life before the host started the lives (the room's seed is needed)
    const sb = document.getElementById('startBtn');
    if (sb) sb.disabled = !(room && room.phase === 'life' && st.you && typeof st.you.seed === 'number');
  }

  client.subscribe(st => {
    const room = st.room, me = client.me();
    if (room && me) {
      life.server(me.life || null);
      life.setTaken(room.players.filter(p => p.playerId !== me.playerId).map(p => p.life && p.life.cls).filter(Boolean));
    }
    draw();
  });
  setInterval(() => { if (client.state.phase === 'open' && client.state.room && client.state.room.phase === 'life') life.poll(); draw(); }, 1000);
  if (!client.resume()) draw();
})();
