// co-op M2.1 lobby screen — draws the state from lobby-core.js. M3: start lives (host) · go to my life (/?coop=1) · ages and READY per seat · kick. Text sent by others, such as names, is only ever inserted via textContent.
(function () {
  'use strict';
  const L = window.CoopLobby;
  const $ = id => document.getElementById(id);

  // ---- Strings: the co-op screens are English only
  const lang = 'en';
  const S = {
    en: {
      title: 'Co-op Lobby', back: '← Single player', sub: 'Up to 7 players · create a room and share the code. Everyone lives their own life up to the Holy Grail War invitation, then all masters fight the same war together, in turn-based battles.',
      startLife: 'Start lives (everyone)', startHint: 'After this nobody can join. Seats that never connected are dropped.', goLife: 'Go to my life →', kick: 'Kick',
      confirmStart: 'Start everyone\'s life? New players cannot join after this.', confirmKick: n => `Kick ${n}? Their servant class becomes free.`,
      lifeAge: a => 'age ' + a, lifeReady: c => 'READY' + (c ? ' · ' + c : ''), lifeSummoned: 'summoned', lifeLiving: 'living',
      phaseLife: (a, b) => `Lives in progress · READY ${a}/${b}`, phaseReady: 'Every master is READY! The Holy Grail War is about to begin — “Go to my life →”', phaseWar: d => `Holy Grail War in progress · day ${d}`,
      cls: { sword: 'Saber', bow: 'Archer', lance: 'Lancer', rider: 'Rider', caster: 'Caster', shadow: 'Assassin', berserk: 'Berserker', avenger: 'Avenger', judge: 'Ruler', moon: 'Moon Cancer', ego: 'Alter Ego' },
      name: 'Master name', nameHint: '1–20 characters · letters, numbers, Hangul', createH: 'Create a room', createHint: 'You become the host (seat 0).', create: 'Create room',
      joinH: 'Join with a code', code: 'Room code', join: 'Join', retry: 'Reconnect', forget: 'Forget this room', roomCode: 'Room code',
      connected: 'Online', seatsTaken: 'Seats', copyCode: 'Copy code', copyLink: 'Copy invite link', leave: 'Leave room', close: 'Close room', events: 'Activity', again: 'Back to start',
      foot: 'Your reconnect token is stored only in this tab and disappears when you close it. Other tabs in the same browser join as different players.',
      seat: n => 'Seat ' + n, empty: 'Empty seat', host: 'HOST', you: 'YOU',
      st: { connected: 'Connected', disconnected: 'Disconnected', reserved: 'Joining…' },
      phase: { connecting: 'Connecting…', open: 'Connected', reconnecting: 'Reconnecting…', lost: 'Offline', replaced: 'Opened elsewhere', idle: '' },
      lostText: 'Cannot reach the server. The room may be closed or the server is down.', replacedText: 'This seat was opened in another tab or window, so this connection was closed.',
      reconnecting: n => `Connection lost — reconnecting… (attempt ${n})`,
      ev: {
        player_joined: n => `${n} took a seat`, player_connected: n => `${n} connected`, player_reconnected: n => `${n} reconnected`,
        player_disconnected: n => `${n} disconnected`, player_left: (n, r) => (r === 'expired' ? `${n}'s seat expired (never connected)` : r === 'kicked' ? `${n} was kicked` : r === 'not_started' ? `${n} was dropped (never connected)` : `${n} left`),
        host_changed: (n, r) => (r === 'given' ? `The host handed the role to ${n}` : r === 'host_left' ? `The host left — ${n} is the host now` : `The host was away too long — ${n} is the host now`),
        life_started: () => 'Lives started', player_ready: n => `${n} summoned a servant and is READY`, all_ready: () => 'Every master is READY',
      },
      end: {
        kicked: ['You were kicked', 'The host removed you from the room.'],
        left: ['You left the room', 'Your seat is free. To come back, join again with the code.'],
        'room_closed:host_closed': ['The host closed the room', 'This room has ended.'],
        'room_closed:host_absent': ['Room closed', 'The host never connected, so the room was closed.'],
        'room_closed:': ['Room closed', 'This room has ended.'],
        bad_token: ['Seat lost', 'This tab\'s session is no longer valid (the seat expired or the room changed).'],
        not_member: ['Seat lost', 'You are no longer a player in this room.'],
      },
      err: {
        bad_name: 'Names are 1–20 letters, numbers or Hangul (some words are not allowed).', bad_code: 'Room codes are 8 characters (no 0, O, 1, I or L).',
        no_room: 'No room with that code.', room_full: 'The room is full (7 players).', room_closed: 'That room is already closed.', slow_down: 'Too many attempts. Try again in a minute.',
        coop_disabled: 'Co-op is disabled on this server.', network: 'Cannot reach the server.', server: 'Server error.', busy: 'Please try again shortly.',
        forbidden: 'Only the host can do that.', already_started: 'Already started.', room_started: 'That room has already started; nobody can join now.', host_cannot_leave: 'The host cannot leave — close the room instead.', bad_origin: 'Request rejected (wrong origin).',
        _: c => 'Error: ' + c,
      },
      confirmClose: 'Close the room? Everyone will be disconnected. This cannot be undone.', confirmLeave: 'Leave the room? Your seat will be freed; rejoining gives you a new seat.',
      copied: 'Copied', copyFail: 'Could not copy',
    },
  }[lang];
  document.documentElement.lang = lang;
  document.title = 'Holy Grail War · ' + S.title;
  for (const el of document.querySelectorAll('[data-t]')) { const v = S[el.dataset.t]; if (typeof v === 'string') el.textContent = v; }

  const client = L.createClient({ base: location.origin, WebSocket, fetch: (u, i) => fetch(u, i), storage: sessionStorage, recent: localStorage });
  window.__coop = client; // For viewing in dev tools (the token is not in state)

  // ---- Input
  const nameIn = $('name'), codeIn = $('code');
  try { nameIn.value = localStorage.getItem('cupnight.coop.name') || ''; } catch (e) {}
  const hashCode = L.normCode(decodeURIComponent((location.hash || '').slice(1)));
  if (L.codeOk(hashCode)) codeIn.value = hashCode;
  const rememberName = () => { try { localStorage.setItem('cupnight.coop.name', L.cleanName(nameIn.value)); } catch (e) {} };
  $('create').onclick = () => { rememberName(); client.create(nameIn.value); };
  $('join').onclick = () => { rememberName(); client.join(codeIn.value, nameIn.value); };
  codeIn.addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
  nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') (L.codeOk(codeIn.value) ? $('join') : $('create')).click(); });
  $('leave').onclick = () => { const st = client.state, h = st.you && st.you.host; if (confirm(h ? 'Leave the room? The host role passes to the next master, and your seat is freed for good.' : S.confirmLeave)) client.leave(); };
  $('close').onclick = () => { if (confirm(S.confirmClose)) client.close(); };
  $('retry').onclick = () => client.retry();
  $('startLife').onclick = () => { if (confirm(S.confirmStart)) client.startLife(); };
  // Host: crises in the war (read by the host's game page when the war starts)
  { const sel = $('cxSel'); try { sel.value = localStorage.getItem('cupnight.coop.crisis') === 'off' ? 'off' : 'random'; } catch (e) {} sel.onchange = () => { try { localStorage.setItem('cupnight.coop.crisis', sel.value); } catch (e) {} }; }
  let waitedInLobby = false, leaving = false;
  $('goLife').onclick = () => { location.href = './?coop=1'; }; // same tab: the session in sessionStorage goes along
  $('forget').onclick = () => client.forget();
  $('again').onclick = () => client.forget();
  let flash = null;
  async function copy(text, btn) {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = S.copied; } catch (e) { btn.textContent = S.copyFail; }
    clearTimeout(flash); flash = setTimeout(() => { btn.textContent = old; }, 1400);
  }
  $('copyCode').onclick = e => client.state.session && copy(client.state.session.code, e.currentTarget);
  $('copyLink').onclick = e => client.state.session && copy(location.origin + location.pathname + '#' + client.state.session.code, e.currentTarget);

  // ---- Drawing
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const hhmm = t => new Date(t).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  function render(st) {
    const inRoom = !!st.session && st.phase !== 'idle' && st.phase !== 'ended';
    $('start').hidden = inRoom || st.phase === 'ended';
    $('lobby').hidden = !inRoom;
    $('ended').hidden = st.phase !== 'ended';
    $('create').disabled = $('join').disabled = st.busy;
    // seats this browser held lately: take one back after a closed tab
    const rs = !inRoom && st.phase !== 'ended' && client.recentSeats ? client.recentSeats() : [], rl = $('recentList');
    $('recentBox').hidden = !rs.length; rl.textContent = '';
    for (const x of rs) {
      const li = el('li'), b = el('button', null, 'Rejoin'), f = el('button', 'x', 'Forget');
      li.append(el('span', null, `${x.code} · ${x.name} · ${new Date(x.at).toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`), b, f);
      b.onclick = () => client.rejoin(x.token); f.onclick = () => { client.forgetSeat(x.token); render(client.state); };
      rl.appendChild(li);
    }

    const n = $('notice');
    if (st.notice) { n.hidden = false; n.className = 'notice ' + st.notice.kind; n.textContent = S.err[st.notice.code] || S.err._(st.notice.code); } else n.hidden = true;

    if (st.phase === 'ended') {
      const [t, d] = S.end[st.endReason] || S.end['room_closed:'];
      $('endTitle').textContent = t; $('endText').textContent = d;
      return;
    }
    if (!inRoom) return;

    $('roomCode').textContent = st.session.code;
    const room = st.room, players = room ? room.players : [];
    $('nConn').textContent = String(players.filter(p => p.status === 'connected').length);
    $('nSeat').textContent = String(players.length);
    const pill = $('pill'); pill.className = 'pill' + (st.phase === 'open' ? ' on' : '');
    pill.querySelector('.dot').className = 'dot' + (st.phase === 'open' ? ' on' : st.phase === 'lost' || st.phase === 'replaced' ? ' off' : ' res');
    $('pillText').textContent = S.phase[st.phase] || st.phase;

    const conn = $('conn');
    conn.hidden = !(st.phase === 'reconnecting' || st.phase === 'lost' || st.phase === 'replaced');
    $('connText').textContent = st.phase === 'lost' ? S.lostText : st.phase === 'replaced' ? S.replacedText : S.reconnecting(st.tries);
    $('retry').hidden = !(st.phase === 'lost' || st.phase === 'replaced');

    // Seats 0–6 (the server's room snapshot as is)
    const box = $('seats'); box.textContent = '';
    for (let s = 0; s < L.MAX; s++) {
      const p = players.find(x => x.seat === s);
      const card = el('div', 'seat' + (p ? '' : ' empty') + (p && st.you && p.playerId === st.you.playerId ? ' me' : ''));
      card.appendChild(el('span', 'no', '#' + s));
      const who = el('div', 'who');
      if (p) {
        const nm = el('div', 'nm', p.name);
        if (p.host) nm.appendChild(el('span', 'tag host', S.host));
        if (st.you && p.playerId === st.you.playerId) nm.appendChild(el('span', 'tag you', S.you));
        who.appendChild(nm);
        const line = el('div', 'st');
        line.appendChild(el('span', 'dot ' + (p.status === 'connected' ? 'on' : p.status === 'disconnected' ? 'off' : 'res')));
        line.appendChild(el('span', null, S.st[p.status] || p.status));
        const L = p.life;
        who.appendChild(line);
        if (L) who.appendChild(el('div', 'st life' + (L.ready ? ' ready' : ''), L.ready ? S.lifeReady(S.cls[L.cls] || L.cls) : L.cls ? S.lifeSummoned : S.lifeLiving + ' · ' + S.lifeAge(L.age)));
        if (room.phase && st.you && st.you.host && !p.host) {
          const k = el('button', 'ghost kick', S.kick); k.type = 'button'; k.disabled = st.phase !== 'open';
          k.onclick = () => { if (confirm(S.confirmKick(p.name))) client.kick(p.playerId); };
          const g = el('button', 'ghost kick', 'Make host'); g.type = 'button'; g.disabled = st.phase !== 'open' || p.status !== 'connected';
          g.onclick = () => { if (confirm(`Hand the host role to ${p.name}? They will keep the clock of the war; you play on as a normal master.`)) client.giveHost(p.playerId); };
          card.appendChild(who); card.appendChild(g); card.appendChild(k); box.appendChild(card); continue;
        }
      } else {
        who.appendChild(el('div', 'nm', S.empty));
        who.appendChild(el('div', 'st', S.seat(s)));
      }
      card.appendChild(who);
      box.appendChild(card);
    }
    const isHost = !!(st.you && st.you.host), live = st.phase === 'open';
    $('leave').hidden = !st.you || (isHost && !(room && room.phase && room.players.length > 1)); $('close').hidden = !isHost;   // once the lives started, a host may leave: the role passes on
    $('leave').disabled = $('close').disabled = !live;
    // M3 life phase
    const ph = room && room.phase;
    // the host started the lives while this page was waiting in the lobby: everyone goes to their life at once (no "Go to my life" click).
    // A page that opens the lobby after the start only shows the button, so going back to the lobby later does not bounce you.
    if (room && !ph && live) waitedInLobby = true;
    if (ph && waitedInLobby && !leaving) { leaving = true; setTimeout(() => { location.href = './?coop=1'; }, 600); }
    $('startBox').hidden = !(isHost && room && !ph);
    $('startLife').disabled = !live;
    $('lifeBox').hidden = !ph;
    if (ph) $('lifeText').textContent = ph === 'war' ? S.phaseWar((room.war && room.war.day) || 1) : ph === 'war_ready' ? S.phaseReady : S.phaseLife(players.filter(p => p.life && p.life.ready).length, players.length);

    const log = $('log'); log.textContent = '';
    for (const e of st.events.slice().reverse()) {
      const li = el('li');
      li.appendChild(el('time', null, hhmm(e.at)));
      const f = S.ev[e.t];
      li.appendChild(el('span', null, f ? f(e.name || (e.seat != null ? S.seat(e.seat) : ''), e.reason) : e.t));
      log.appendChild(li);
    }
  }
  client.subscribe(render);
  if (!client.resume()) render(client.state); // Refresh: reconnect with this tab's session
})();
