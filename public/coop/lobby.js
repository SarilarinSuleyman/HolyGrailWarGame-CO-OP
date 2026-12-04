// co-op M2.1 lobby screen — draws the state from lobby-core.js. M3: start lives (host) · go to my life (/?coop=1) · ages and READY per seat · kick. Text sent by others, such as names, is only ever inserted via textContent.
(function () {
  'use strict';
  const L = window.CoopLobby;
  const $ = id => document.getElementById(id);

  // ---- Strings: follow the language the game chose (cupnight.lang), but only Korean · English
  let lang = 'ko';
  try {
    const v = JSON.parse(localStorage.getItem('cupnight.lang') || 'null');
    lang = v ? (v === 'ko' ? 'ko' : 'en') : ((navigator.language || 'ko').toLowerCase().startsWith('ko') ? 'ko' : 'en');
  } catch (e) {}
  const S = {
    ko: {
      title: '협동 대기실', back: '← 혼자 하기로', sub: '최대 7명 · 방을 만들고 코드를 친구에게 알려 주세요. 시험판: 각자 성배전쟁 초대까지 삶을 살고(속도 자유), 모두 준비되면 함께 성배전쟁을 치릅니다(사람끼리의 싸움은 다음 단계).',
      startLife: '삶 시작 (모두)', startHint: '누르면 더 이상 들어올 수 없습니다. 접속하지 않은 자리는 빠집니다.', goLife: '내 삶으로 →', kick: '내보내기',
      confirmStart: '모두의 삶을 시작할까요? 이후로는 새 플레이어가 들어올 수 없습니다.', confirmKick: n => `${n} 님을 내보낼까요? 소환한 클래스가 비게 됩니다.`,
      lifeAge: a => a + '세', lifeReady: c => '준비 완료' + (c ? ' · ' + c : ''), lifeSummoned: '소환함', lifeLiving: '살아가는 중',
      phaseLife: (a, b) => `삶 진행 중 · 준비 완료 ${a}/${b}`, phaseReady: '모든 마스터 준비 완료! 곧 성배전쟁이 시작됩니다 — 「내 삶으로 →」', phaseWar: d => `성배전쟁 진행 중 · 제${d}일`,
      cls: { sword: '세이버', bow: '아처', lance: '랜서', rider: '라이더', caster: '캐스터', shadow: '어새신', berserk: '버서커', avenger: '어벤저', judge: '룰러', moon: '문 캔서', ego: '얼터 에고' },
      name: '마스터 이름', nameHint: '1–20자 · 한글 · 영문 · 숫자', createH: '새 방 만들기', createHint: '내가 방장(자리 0)이 됩니다.', create: '방 만들기',
      joinH: '코드로 들어가기', code: '방 코드', join: '들어가기', retry: '다시 연결', forget: '이 방 잊기', roomCode: '방 코드',
      connected: '접속', seatsTaken: '자리', copyCode: '코드 복사', copyLink: '초대 링크 복사', leave: '방 나가기', close: '방 닫기', events: '소식', again: '처음으로',
      foot: '접속 정보(재접속 토큰)는 이 탭에만 저장되며 탭을 닫으면 사라집니다. 같은 브라우저의 다른 탭은 다른 플레이어로 들어갑니다.',
      seat: n => '자리 ' + n, empty: '빈 자리', host: '방장', you: '나',
      st: { connected: '접속 중', disconnected: '연결 끊김', reserved: '들어오는 중' },
      phase: { connecting: '연결 중…', open: '연결됨', reconnecting: '다시 연결 중…', lost: '연결 안 됨', replaced: '다른 곳에서 접속', idle: '' },
      lostText: '서버에 닿지 않습니다. 방이 닫혔거나 서버가 꺼졌을 수 있습니다.', replacedText: '다른 탭이나 창에서 이 자리로 접속해 여기 연결은 닫혔습니다.',
      reconnecting: n => `연결이 끊겨 다시 연결하는 중… (${n}번째)`,
      ev: {
        player_joined: n => `${n} 님이 자리를 잡았습니다`, player_connected: n => `${n} 님이 접속했습니다`, player_reconnected: n => `${n} 님이 다시 접속했습니다`,
        player_disconnected: n => `${n} 님의 연결이 끊겼습니다`, player_left: (n, r) => (r === 'expired' ? `${n} 님이 제때 접속하지 않아 자리가 비었습니다` : r === 'kicked' ? `${n} 님을 내보냈습니다` : r === 'not_started' ? `${n} 님은 접속하지 않아 빠졌습니다` : `${n} 님이 나갔습니다`),
        life_started: () => '삶이 시작되었습니다', player_ready: n => `${n} 님이 서번트를 소환하고 준비를 마쳤습니다`, all_ready: () => '모든 마스터가 준비되었습니다',
      },
      end: {
        kicked: ['방에서 내보내졌습니다', '방장이 이 자리를 비웠습니다.'],
        left: ['방에서 나왔습니다', '자리가 비었습니다. 다시 들어가려면 코드로 새로 들어가세요.'],
        'room_closed:host_closed': ['방장이 방을 닫았습니다', '이 방은 끝났습니다.'],
        'room_closed:host_absent': ['방이 닫혔습니다', '방장이 접속하지 않아 방이 닫혔습니다.'],
        'room_closed:': ['방이 닫혔습니다', '이 방은 끝났습니다.'],
        bad_token: ['자리를 잃었습니다', '이 탭의 접속 정보가 더 이상 맞지 않습니다(자리가 만료되었거나 방이 바뀌었습니다).'],
        not_member: ['자리를 잃었습니다', '더 이상 이 방의 플레이어가 아닙니다.'],
      },
      err: {
        bad_name: '이름은 1–20자, 한글 · 영문 · 숫자로 해 주세요(쓸 수 없는 말이 들어 있을 수도 있습니다).', bad_code: '방 코드는 8자입니다(0 · O · 1 · I · L 없음).',
        no_room: '그 코드의 방이 없습니다.', room_full: '방이 가득 찼습니다(7명).', room_closed: '이미 닫힌 방입니다.', slow_down: '너무 자주 시도했습니다. 1분 뒤 다시 해 주세요.',
        coop_disabled: '이 서버에서는 협동 모드가 꺼져 있습니다.', network: '서버에 연결할 수 없습니다.', server: '서버 오류가 났습니다.', busy: '잠시 뒤 다시 해 주세요.',
        forbidden: '방장만 할 수 있습니다.', already_started: '이미 시작했습니다.', room_started: '이미 시작한 방이라 들어갈 수 없습니다.', host_cannot_leave: '방장은 나갈 수 없습니다. 방을 닫아 주세요.', bad_origin: '다른 주소에서 온 요청이라 거절되었습니다.',
        _: c => '오류: ' + c,
      },
      confirmClose: '방을 닫을까요? 모든 플레이어의 연결이 끊기고 되돌릴 수 없습니다.', confirmLeave: '방에서 나갈까요? 자리가 비고, 다시 들어오면 새 자리를 받습니다.',
      copied: '복사했습니다', copyFail: '복사하지 못했습니다',
    },
    en: {
      title: 'Co-op Lobby', back: '← Single player', sub: 'Up to 7 players · create a room and share the code. Prototype: everyone lives their own life up to the Holy Grail War invitation (any speed); once all are READY everyone plays the same Holy Grail War (human-vs-human battles come next).',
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
  document.title = (lang === 'ko' ? '성배전쟁 · ' : 'Holy Grail War · ') + S.title;
  for (const el of document.querySelectorAll('[data-t]')) { const v = S[el.dataset.t]; if (typeof v === 'string') el.textContent = v; }

  const client = L.createClient({ base: location.origin, WebSocket, fetch: (u, i) => fetch(u, i), storage: sessionStorage });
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
  $('leave').onclick = () => { if (confirm(S.confirmLeave)) client.leave(); };
  $('close').onclick = () => { if (confirm(S.confirmClose)) client.close(); };
  $('retry').onclick = () => client.retry();
  $('startLife').onclick = () => { if (confirm(S.confirmStart)) client.startLife(); };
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
          card.appendChild(who); card.appendChild(k); box.appendChild(card); continue;
        }
      } else {
        who.appendChild(el('div', 'nm', S.empty));
        who.appendChild(el('div', 'st', S.seat(s)));
      }
      card.appendChild(who);
      box.appendChild(card);
    }
    const isHost = !!(st.you && st.you.host), live = st.phase === 'open';
    $('leave').hidden = !st.you || isHost; $('close').hidden = !isHost;
    $('leave').disabled = $('close').disabled = !live;
    // M3 life phase
    const ph = room && room.phase;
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
