// Combat arena (C1): a single-player test page for the combat core. Portraits only (sprites come later).
// The page owns no rules: every button becomes a command for CombatCore.push, and the screen is drawn from the state after each tick.
(function () {
  'use strict';
  const C = window.CombatCore, H = C.HER.HEROES, CLSN = C.HER.CLS, SK = C.KIT.SKILLS, PA = C.KIT.PASSIVES;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Korean particles: J('세이버','이') → '세이버가'
  function J(w, p) {
    const c = String(w).charCodeAt(String(w).length - 1), has = c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 !== 0;
    const m = { 이: ['이', '가'], 은: ['은', '는'], 을: ['을', '를'], 과: ['과', '와'], 으로: ['으로', '로'] }[p];
    if (!m) return w + p;
    if (p === '으로' && has && (c - 0xAC00) % 28 === 8) return w + '로';
    return w + (has ? m[0] : m[1]);
  }
  const portrait = (id, cls = '') => `<span class="pf ${cls}" style="--img:url(../assets/portraits/${id}.webp)" aria-hidden="true"><i></i></span>`;
  const IDS = Object.keys(H).sort((a, b) => (H[a].cls + H[a].name).localeCompare(H[b].cls + H[b].name, 'ko'));

  // ---------------- setup ----------------
  const pref = (() => { try { return JSON.parse(localStorage.getItem('combat.setup') || '{}'); } catch (e) { return {}; } })();
  const S = { a: H[pref.a] ? pref.a : 'artoria', b: H[pref.b] ? pref.b : 'cuchulainn', circ: pref.circ || 55, trust: pref.trust == null ? 60 : pref.trust,
    magic: pref.magic || ['reinforce', 'heal', 'gandr'], range: pref.range || 'mid', day: !!pref.day, win: pref.win || 5, seed: '' };
  function savePref() { try { localStorage.setItem('combat.setup', JSON.stringify(S)); } catch (e) {} }
  function pickCard(id) {
    const h = H[id], k = C.KIT.K[id] || {}, np = k.np || [];
    return `${portrait(id)}<div><div class="nm">${esc(h.name)}</div><div class="ti">${esc(CLSN[h.cls] || h.cls)} · ${esc(h.title || '')}</div>
      <div class="np">보구 「${esc(h.np)}」 ${esc(np[1] || '')} · ${esc(npKindName(np[2]))}</div>
      <div class="ti">${(k.sk || []).map(s => esc(SK[s] ? SK[s].n : s)).join(' · ')}</div></div>`;
  }
  function grid(el, q, sel, on) {
    const qq = q.trim().toLowerCase();
    el.innerHTML = IDS.filter(id => !qq || (H[id].name + (CLSN[H[id].cls] || '') + id).toLowerCase().includes(qq))
      .map(id => `<button role="option" aria-pressed="${id === sel}" aria-selected="${id === sel}" data-id="${id}" title="${esc(H[id].name)}">${portrait(id)}<span>${esc(H[id].name.slice(0, 6))}</span></button>`).join('');
    el.onclick = e => { const b = e.target.closest('button[data-id]'); if (b) on(b.dataset.id); };
  }
  function chips(el, opts, val, on, multi) {
    el.innerHTML = opts.map(([k, n, t]) => `<button class="chip" data-k="${k}" aria-pressed="${multi ? val.includes(k) : val === k}" ${t ? `title="${esc(t)}"` : ''}>${esc(n)}</button>`).join('');
    el.onclick = e => { const b = e.target.closest('button[data-k]'); if (b) on(b.dataset.k); };
  }
  function drawSetup() {
    $('pickA').innerHTML = pickCard(S.a); $('pickB').innerHTML = pickCard(S.b);
    grid($('gridA'), $('qA').value, S.a, id => { S.a = id; drawSetup(); });
    grid($('gridB'), $('qB').value, S.b, id => { S.b = id; drawSetup(); });
    $('circ').value = S.circ; $('circV').textContent = S.circ; $('trust').value = S.trust; $('trustV').textContent = S.trust;
    chips($('magic'), Object.entries(C.MAGIC).map(([k, m]) => [k, m.n, m.info]), S.magic, k => { S.magic = S.magic.includes(k) ? S.magic.filter(x => x !== k) : S.magic.length < 3 ? [...S.magic, k] : S.magic; drawSetup(); }, true);
    chips($('range0'), Object.entries(C.RANGE).map(([k, r]) => [k, r.n, rangeInfo(k)]), S.range, k => { S.range = k; drawSetup(); });
    chips($('tod'), [['night', '밤'], ['day', '낮']], S.day ? 'day' : 'night', k => { S.day = k === 'day'; drawSetup(); });
    chips($('winSec'), [['5', '5초'], ['8', '8초'], ['12', '12초']], String(S.win), k => { S.win = +k; drawSetup(); });
  }
  $('qA').oninput = drawSetup; $('qB').oninput = drawSetup;
  $('circ').oninput = e => { S.circ = +e.target.value; $('circV').textContent = S.circ; };
  $('trust').oninput = e => { S.trust = +e.target.value; $('trustV').textContent = S.trust; };
  $('randB').onclick = () => { S.b = IDS[Math.floor(Math.random() * IDS.length)]; drawSetup(); };
  $('go').onclick = () => { savePref(); start(); };
  $('back').onclick = () => { stop(); $('battle').classList.add('hidden'); $('setup').classList.remove('hidden'); $('end').classList.add('hidden'); drawSetup(); };

  // ---------------- names ----------------
  const npKindName = k => ({ unit: '대인보구', army: '대군보구', fort: '대성보구', world: '대계보구' }[k] || '');
  const ORDERS = [
    ['attack', '공격', '목표에게 달려들어 싸운다'], ['close', '접근', '거리를 좁혀 붙는다'], ['keep', '거리 유지', '간격을 두고 견제한다(근접형은 공격하지 않는다)'],
    ['defend', '방어', '마스터 곁에서 막는다. 받는 피해 ↓ · 마스터를 감싼다'], ['auto', '자율', '서번트의 판단에 맡긴다'], ['retreat', '후퇴', '전장에서 이탈을 시도한다'],
  ];
  const REACT = [
    ['defend', '막아라', '피해를 크게 줄인다. 확정 명중 보구에도 통한다'],
    ['dodge', '피하라', '민첩이 높으면 완전히 피한다. 광역·확정 명중에는 약하다'],
    ['counter', '해방 전에 끊어라', '가까우면 해방을 끊고 반격한다. 실패하면 정통으로 맞는다'],
    ['seal', '령주: 피하라', '령주 하나로 공간을 넘어 피한다(대계보구는 일부만)'],
  ];
  const BUFFN = { atk: ['공격↑', 'up'], def: ['방어↑', 'up'], eva: ['회피↑', 'up'], evaR: ['화살막이', 'up'], crit: ['치명↑', 'up'], spd: ['속도↑', 'up'], acc: ['명중↑', 'up'], all: ['전능력↑', 'up'],
    npUp: ['보구↑', 'up'], npFast: ['보구 충전↑', 'up'], regen: ['재생', 'up'], shield: ['방패', 'up'], endure: ['불굴', 'up'], taunt: ['도발', 'up'], ubw: ['무한의 검제', 'up'],
    weaken: ['방어↓', 'dn'], weakenAtk: ['공격↓', 'dn'], blind: ['시야↓', 'dn'], expose: ['약점 노출', 'dn'], poison: ['독', 'dn'], stun: ['행동 불능', 'dn'], noheal: ['치유 불가', 'dn'] };
  function rangeInfo(k) { const r = C.RANGE[k]; return `${r.n}: 명령 ${r.delay}초 지연 · 순종 ${r.obey >= 0 ? '+' : ''}${Math.round(r.obey * 100)}% · 마술 성공 ${r.spell >= 0 ? '+' : ''}${Math.round(r.spell * 100)}% · 적의 공격 명중 ×${r.hitMe}`; }

  // ---------------- battle ----------------
  let st = null, raf = 0, acc = 0, last = 0, paused = false, speed = 1, tgtMode = 'sv', seenLog = 0, endShown = false;
  const ME = 'a', FOE = 'b';
  const U = uid => st.units.find(u => u.uid === uid);
  const nm = uid => { const u = uid && U(uid); return u ? (u.type === 'ms' ? (u.side === ME ? '나' : '적 마스터') : u.name) : '?'; };
  function start() {
    const seed = parseInt(($('seed').value || '').trim(), 10) || (Date.now() % 2147483647);
    st = C.create({ seed, day: S.day, windowSec: S.win, sides: [
      { id: ME, human: true, master: { name: '나', circuits: S.circ, magic: S.magic, range: S.range }, servants: [{ hero: S.a, trust: S.trust, compat: 55 }] },
      { id: FOE, human: false, master: { name: '적 마스터', circuits: 50, magic: ['reinforce', 'heal', 'gandr'], range: 'mid' }, servants: [{ hero: S.b, trust: 60, compat: 55 }] },
    ] });
    st.seedShown = seed;
    $('setup').classList.add('hidden'); $('battle').classList.remove('hidden'); $('end').classList.add('hidden'); $('win').classList.add('hidden');
    $('log').innerHTML = ''; seenLog = 0; endShown = false; paused = false; speed = 1; tgtMode = 'sv';
    $('lane').classList.toggle('day', S.day);
    $('lane').querySelectorAll('.tok,.fx,.banner').forEach(x => x.remove());
    for (const u of st.units) { const d = document.createElement('div'); d.className = 'tok ' + u.type + (u.side === FOE ? ' foe' : ''); d.id = 'tok-' + u.uid.replace(':', '_');
      d.innerHTML = u.type === 'sv' ? portrait(u.hero, u.side === FOE ? 'foe' : '') : `<b></b><small>${u.side === ME ? '나' : '적 마스터'}</small>`; $('lane').appendChild(d); }
    line(`<span class="dim">시드 ${seed} · ${S.day ? '낮' : '밤'} · 반응 창 ${S.win}초</span>`);
    line(`<span class="np">${esc(J(U('a:0').name, '과'))} ${esc(U('b:0').name)} — 성배를 건 싸움이 시작된다.</span>`);
    buildCmd(); draw();
    last = performance.now(); acc = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  function loop(now) {
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    if (!paused && st && !st.over) { acc += dt * speed; while (acc >= C.TICK) { acc -= C.TICK; C.step(st); for (const e of st.ev) fx(e); if (st.over) break; } }
    draw();
    raf = requestAnimationFrame(loop);
  }
  $('pause').onclick = () => { paused = !paused; $('pause').setAttribute('aria-pressed', paused); $('pause').textContent = paused ? '계속' : '일시정지'; };
  $('spd').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $('spd').textContent = '×' + speed; $('spd').setAttribute('aria-pressed', speed !== 1); };
  const send = cmd => { if (!st || st.over) return; const ok = C.push(st, { side: ME, ...cmd }); if (!ok && st.win) toast('반응 창이 열려 있는 동안에는 명령할 수 없다'); draw(); };

  // command panel (built once per battle; draw() updates labels and disabled state)
  function buildCmd() {
    const sv = U('a:0'), m = U('a:m');
    const k = C.KIT.K[sv.hero] || {}, np = k.np || [];
    $('cmd').innerHTML = `
      <div class="grp"><h3>목표</h3><div class="bts" id="tgt">
        <button class="btn" data-t="sv">적 서번트</button><button class="btn" data-t="ms" title="마스터를 노리는 명령은 명예를 아는 서번트가 거부하기도 한다">적 마스터</button></div></div>
      <div class="grp"><h3>명령 <span id="ordNow"></span></h3><div class="bts" id="orders">${ORDERS.map(([k2, n, t]) => `<button class="btn" data-o="${k2}" title="${esc(t)}">${n}</button>`).join('')}</div></div>
      <div class="grp"><h3>스킬</h3><div class="bts" id="skills">${sv.sk.map(id => `<button class="btn" data-s="${id}" title="${esc(SK[id].info || '')}">${esc(SK[id].n)}<small>마력 ${SK[id].sm} · ${SK[id].cd}초</small><span class="cd"></span></button>`).join('')}</div></div>
      <div class="grp"><h3>보구</h3><div class="bts"><button class="btn np" id="npBtn" title="${esc(H[sv.hero].npD || '')}">「${esc(sv.np.name)}」<small>${esc(np[1] || '')} · ${npKindName(np[2])} · 마력 ${C.npCost(sv)}</small><span class="cd"></span></button></div></div>
      <div class="grp"><h3>마스터 위치</h3><div class="bts" id="ranges">${Object.entries(C.RANGE).map(([k2, r]) => `<button class="btn" data-r="${k2}" title="${esc(rangeInfo(k2))}">${r.n}</button>`).join('')}</div><div class="hint" id="rangeHint"></div></div>
      <div class="grp"><h3>마력 공급</h3><div class="bts" id="transfer"><button class="btn" data-m="low">절약</button><button class="btn" data-m="normal">보통</button><button class="btn" data-m="high">전력</button>
        <button class="btn" id="pump" title="마스터 마력 20을 한 번에 서번트에게 쏟는다">마력 주입</button></div></div>
      <div class="grp"><h3>마술</h3><div class="bts" id="spells">${m.magic.map(id => `<button class="btn" data-sp="${id}" title="${esc(C.MAGIC[id].info)}">${esc(C.MAGIC[id].n)}<small>마력 ${C.MAGIC[id].mp}</small><span class="cd"></span></button>`).join('') || '<span class="dim">익힌 마술이 없다</span>'}</div></div>
      <div class="grp"><h3>령주 <span class="seals" id="sealsNow"></span></h3><div class="bts" id="sealBts">${Object.entries(C.SEALS).map(([k2, s]) => `<button class="btn seal" data-c="${k2}" title="${esc(s.info)}">${esc(s.n)}</button>`).join('')}</div></div>
      <div class="hint" id="cmdHint"></div>`;
    $('tgt').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { tgtMode = b.dataset.t; draw(); } };
    $('orders').onclick = e => { const b = e.target.closest('[data-o]'); if (b) send({ k: 'order', unit: 'a:0', order: b.dataset.o, tgt: b.dataset.o === 'attack' || b.dataset.o === 'close' ? tgtUid() : null }); };
    $('skills').onclick = e => { const b = e.target.closest('[data-s]'); if (b) send({ k: 'skill', unit: 'a:0', skill: b.dataset.s, tgt: tgtUid() }); };
    $('npBtn').onclick = () => send({ k: 'np', unit: 'a:0', tgt: tgtUid() });
    $('ranges').onclick = e => { const b = e.target.closest('[data-r]'); if (b) send({ k: 'range', range: b.dataset.r }); };
    $('transfer').onclick = e => { const b = e.target.closest('[data-m]'); if (b) send({ k: 'transfer', mode: b.dataset.m }); };
    $('pump').onclick = () => send({ k: 'pump' });
    $('spells').onclick = e => { const b = e.target.closest('[data-sp]'); if (b) { const sp = C.MAGIC[b.dataset.sp]; send({ k: 'spell', spell: b.dataset.sp, tgt: sp.tg === 'enemy' ? tgtUid() : null }); } };
    $('sealBts').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const s = C.SEALS[b.dataset.c];
      if (!confirm(`령주를 하나 쓴다 — 「${s.n}」\n${s.info}\n\n령주는 다시 차오르지 않는다.`)) return; send({ k: 'seal', unit: 'a:0', seal: b.dataset.c }); };
  }
  const tgtUid = () => tgtMode === 'ms' ? 'b:m' : 'b:0';

  // ---------------- drawing ----------------
  function bar(cls, v, max, label) { const p = max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0; return `<div class="bar ${cls}"><b style="width:${p}%"></b><span>${label}</span></div>`; }
  function tags(u) { const seen = new Set(), out = [];
    for (const b of u.buffs) { if (seen.has(b.k) || !BUFFN[b.k]) continue; seen.add(b.k); const [n, c] = BUFFN[b.k]; out.push(`<span class="tag ${c}">${n}</span>`); }
    if (u.stealth > 0) out.push('<span class="tag up">기척 차단</span>');
    if (u.kavacha) out.push('<span class="tag up">황금 갑옷</span>');
    if (u.lives) out.push(`<span class="tag up">12의 시련 ×${u.lives}</span>`);
    if (u.gone) out.push('<span class="tag">이탈</span>');
    if (u.act && u.act.k === 'np') out.push('<span class="tag dn">보구 충전</span>');
    return out.join(''); }
  function unitCard(sv, m) {
    const h = H[sv.hero], dead = !sv.alive, side = sv.side;
    return `${portrait(sv.hero, (side === FOE ? 'foe ' : '') + (dead ? 'dead' : sv.gone ? 'gone' : ''))}
      <div class="info"><div class="nm">${esc(sv.name)}</div><div class="cls">${esc(CLSN[sv.cls] || sv.cls)} · 대마력 ${['-', 'E', 'D', 'C', 'B', 'A', 'EX'][Math.max(0, Math.min(6, Math.round(sv.mr)))]}${sv.pa.length ? ' · ' + sv.pa.map(p => esc((PA[p] || p).split(' — ')[0])).join(' · ') : ''}</div>
        ${bar('hp', sv.hp, sv.hpMax, `HP ${Math.max(0, Math.round(sv.hp))}/${sv.hpMax}`)}
        ${bar('sm', sv.sm, 100, `마력 ${Math.round(sv.sm)}`)}
        <div class="tags">${tags(sv)}</div>
        <div class="ms"><span>${side === ME ? '나' : '적 마스터'}${m.alive ? '' : ' (쓰러짐)'}</span><div class="bars">${bar('mhp', m.hp, m.hpMax, `HP ${Math.round(m.hp)}${m.shield > 0 ? ' +' + Math.round(m.shield) : ''}`)}${bar('mmp', m.mp, m.mpMax, `마력 ${Math.round(m.mp)}`)}</div>
          <span class="seals" title="령주">${[0, 1, 2].map(i => `<i class="${i < m.seals ? '' : 'used'}"></i>`).join('')}</span></div></div>`;
  }
  function setHTML(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
  function draw() {
    if (!st) return;
    const a = U('a:0'), b = U('b:0'), am = U('a:m'), bm = U('b:m');
    $('clock').textContent = st.t.toFixed(1) + '초';
    $('state').textContent = st.win ? '— 시간이 멈췄다' : paused ? '— 일시정지' : st.over ? '— 전투 종료' : '';
    setHTML($('uA'), unitCard(a, am)); setHTML($('uB'), unitCard(b, bm));
    // lane tokens
    for (const u of st.units) { const d = $('tok-' + u.uid.replace(':', '_')); if (!d) continue;
      d.style.left = u.x + '%'; d.style.display = (u.type === 'sv' ? (u.alive && !u.gone) : u.alive) ? '' : 'none';
      d.classList.toggle('charging', !!(u.act && u.act.k === 'np')); d.classList.toggle('stealth', u.stealth > 0); d.classList.toggle('stun', (u.buffs || []).some(x => x.k === 'stun')); }
    const f = st.field[0]; $('fieldFx').classList.toggle('on', !!f); $('fieldName').textContent = f ? `「${f.n}」 ${Math.max(0, f.until - st.t).toFixed(0)}초` : '';
    // command panel state
    const busy = !!st.win || !!st.over || !a.alive || a.gone;
    document.querySelectorAll('#tgt [data-t]').forEach(x => { x.setAttribute('aria-pressed', x.dataset.t === tgtMode); x.disabled = x.dataset.t === 'sv' ? !(b.alive && !b.gone) : !bm.alive; });
    document.querySelectorAll('#orders [data-o]').forEach(x => { x.disabled = busy; x.setAttribute('aria-pressed', a.order.k === x.dataset.o); });
    document.querySelectorAll('#skills [data-s]').forEach(x => { const s = SK[x.dataset.s], left = (a.cds[x.dataset.s] || 0) - st.t; x.disabled = busy || left > 0 || a.sm < s.sm; x.querySelector('.cd').style.width = left > 0 ? (left / s.cd * 100) + '%' : '0'; });
    const npB = $('npBtn'), npLeft = a.npCd - st.t, cost = C.npCost(a);
    npB.disabled = busy || npLeft > 0 || a.sm < cost || !!a.act && a.act.k === 'np'; npB.classList.toggle('ready', !npB.disabled); npB.querySelector('.cd').style.width = npLeft > 0 ? (npLeft / 18 * 100) + '%' : '0';
    document.querySelectorAll('#ranges [data-r]').forEach(x => { x.setAttribute('aria-pressed', am.range === x.dataset.r); x.disabled = !am.alive || !!st.over; });
    $('rangeHint').textContent = am.alive ? rangeInfo(am.range) : '마스터가 쓰러졌다 — 서번트는 홀로 남은 마력으로 버틴다';
    document.querySelectorAll('#transfer [data-m]').forEach(x => { x.setAttribute('aria-pressed', st.sides[0].transfer === x.dataset.m); x.disabled = !am.alive || !!st.over; });
    $('pump').disabled = !am.alive || am.mp < 20 || !!st.over || busy;
    document.querySelectorAll('#spells [data-sp]').forEach(x => { const sp = C.MAGIC[x.dataset.sp], left = (am.cds[x.dataset.sp] || 0) - st.t; x.disabled = busy || !am.alive || left > 0 || am.mp < sp.mp; x.querySelector('.cd').style.width = left > 0 ? (left / sp.cd * 100) + '%' : '0'; });
    $('sealsNow').innerHTML = [0, 1, 2].map(i => `<i class="${i < am.seals ? '' : 'used'}"></i>`).join('');
    document.querySelectorAll('#sealBts [data-c]').forEach(x => { x.disabled = busy || !am.alive || am.seals <= 0; });
    $('ordNow').textContent = '— 지금: ' + (ORDERS.find(o => o[0] === a.order.k) || ['', '자율'])[1] + (a.order.tgt === 'b:m' ? ' (적 마스터)' : '');
    // log (new entries only)
    for (; seenLog < st.seq && st.log.length; ) { const next = st.log.filter(e => e.i > seenLog); for (const e of next) logEv(e); seenLog = st.seq; }
    drawWin(); drawEnd();
  }

  // reaction window
  let winId = 0;
  function drawWin() {
    const w = st.win, box = $('win');
    if (!w || !w.sides.includes(ME)) { box.classList.add('hidden'); winId = 0; return; }
    const by = U(w.by), m = U('a:m'), mine = w.choice[ME];
    if (winId !== w.id) {
      winId = w.id; box.classList.remove('hidden');
      box.innerHTML = `<div class="box"><div class="dg">DANGER — NOBLE PHANTASM</div><div class="nm" id="winName">「${esc(w.n)}」</div>
        <div class="ds">${esc(J(by.name, '이'))} 진명을 개방하려 한다 · ${npKindName(w.kind)}${w.targets.includes('a:m') ? ' · <b style="color:var(--seal)">마스터를 노린다</b>' : ''}</div>
        <div class="cnt" id="winCnt"></div><div class="tbar"><b id="winBar"></b></div>
        <div class="ch" id="winCh">${REACT.map(([k, n, t]) => `<button class="btn" data-r="${k}">${n}<small>${t}</small></button>`).join('')}</div>
        <div class="note" id="winNote">창은 일찍 닫히지 않는다. 고르지 않으면 서번트가 스스로 판단한다.</div></div>`;
      $('winCh').onclick = e => { const b = e.target.closest('[data-r]'); if (b && !st.win.choice[ME]) { C.push(st, { side: ME, k: 'react', choice: b.dataset.r }); draw(); } };
      const first = $('winCh').querySelector('button'); if (first) first.focus();
    }
    $('winCnt').textContent = w.left.toFixed(1) + '초'; $('winBar').style.width = (w.left / w.total * 100) + '%';
    $('winCh').querySelectorAll('[data-r]').forEach(x => { x.disabled = !!mine || (x.dataset.r === 'seal' && (!m.alive || m.seals <= 0)); x.setAttribute('aria-pressed', mine === x.dataset.r); });
    if (mine) $('winNote').textContent = `「${REACT.find(r => r[0] === mine)[1]}」 — 창이 닫히면 따른다.`;
  }
  function drawEnd() {
    if (!st.over || endShown) return; endShown = true;
    const won = st.over.winner === ME, draw0 = !st.over.winner;
    const box = $('end'); box.classList.remove('hidden');
    box.innerHTML = `<div class="box"><h2>${draw0 ? '승부가 나지 않았다' : won ? '승리' : '패배'}</h2>
      <p class="sub">${st.over.timeout ? '시간이 다 되었다. ' : ''}${st.t.toFixed(1)}초 · 시드 ${st.seedShown}</p>
      <div class="row" style="justify-content:center"><button class="btn" id="again">같은 조합으로 다시</button><button class="btn" id="toSetup">설정으로</button><button class="btn" id="stay">전장 보기</button></div></div>`;
    $('again').onclick = () => { $('seed').value = ''; start(); };
    $('toSetup').onclick = () => $('back').onclick();
    $('stay').onclick = () => box.classList.add('hidden');
  }

  // ---------------- events → floaters and the log ----------------
  function at(uid) { const u = U(uid); return u ? u.x : 50; }
  function floater(uid, text, cls) { const u = U(uid); if (!u) return; const d = document.createElement('div'); d.className = 'fx ' + (cls || ''); d.textContent = text;
    d.style.left = u.x + '%'; d.style.top = (u.type === 'ms' ? 92 : 18 + Math.random() * 14) + 'px'; $('lane').appendChild(d); setTimeout(() => d.remove(), 1000); }
  function banner(text) { const d = document.createElement('div'); d.className = 'banner'; d.textContent = text; $('lane').appendChild(d); setTimeout(() => d.remove(), 1800); }
  function fx(e) {
    if (e.e === 'hit') floater(e.tgt, e.v, e.crit ? 'crit' : '');
    else if (e.e === 'miss') floater(e.tgt, '빗나감', 'miss');
    else if (e.e === 'heal') floater(e.unit, '+' + e.v, 'heal');
    else if (e.e === 'np') banner('「' + e.n + '」');
    else if (e.e === 'np_hit') setTimeout(() => floater(e.tgt, e.v, 'big'), 0);
    else if (e.e === 'master_hit' && e.v > 0) floater(e.unit, e.v, 'big');
  }
  let toastT = 0;
  function toast(t) { const now = Date.now(); if (now - toastT < 800) return; toastT = now; line(`<span class="dim">${esc(t)}</span>`); }
  function line(html, cls, t) { const p = document.createElement('p'); if (cls) p.className = cls; p.innerHTML = (t != null ? `<span class="t">${t.toFixed(1)}</span>` : '') + html; const L = $('log'); L.appendChild(p); while (L.children.length > 220) L.firstChild.remove(); L.scrollTop = L.scrollHeight; }
  const RES = { ok: '', grudge: ' <span class="dim">(마지못해 따른다)</span>', no: ' <span class="bad">— 거부</span>', mana: ' <span class="bad">— 마력 부족</span>', cd: '', notgt: '' };
  const CMDN = { attack: '공격', close: '접근', keep: '거리 유지', defend: '방어', retreat: '후퇴', auto: '자율', skill: '스킬', np: '보구', master: '마스터를 쳐라' };
  function logEv(e) {
    const t = e.t, N = esc(nm(e.unit)), T = esc(nm(e.tgt || e.for || e.by));
    switch (e.e) {
      case 'reply': line(`${N} <span class="dim">[${CMDN[e.cmd] || e.cmd}]</span> <q>${esc(e.line)}</q>${RES[e.res] || ''}`, 'say' + (e.res === 'no' || e.res === 'mana' ? ' no' : ''), t); break;
      case 'skill': line(`${esc(J(nm(e.unit), '이'))} 「${esc(e.n)}」${e.tgt ? ' → ' + T : ''}`, 'dim', t); break;
      case 'spell': line(`${N}의 ${esc(e.n)}${e.tgt && e.tgt !== e.unit ? ' → ' + T : ''} — ${e.ok ? '<span class="good">성공</span>' : '<span class="bad">실패</span>'}`, '', t); break;
      case 'seal': line(`<span class="np">령주 「${esc(e.n)}」</span> → ${N}${e.power != null && e.power < 100 ? ` <span class="dim">(대마력에 눌려 ${e.power}%)</span>` : ''} · 남은 령주 ${e.left}${e.line ? ` <q>${esc(e.line)}</q>` : ''}`, 'say', t); break;
      case 'np_start': line(`<span class="np">${esc(J(nm(e.unit), '이'))} 진명 개방을 준비한다 — 「${esc(e.n)}」 ${esc(e.rank || '')} · ${npKindName(e.kind)}</span>`, '', t); break;
      case 'window': if (e.sides && e.sides.includes(ME)) line('<span class="bad">— 반응 창: 시간이 멈춘다 —</span>', '', t); break;
      case 'react_res': line(`${N}: ${(REACT.find(r => r[0] === e.choice) || ['', e.choice])[1]}${e.auto ? ' <span class="dim">(스스로 판단)</span>' : ''}`, 'dim', t); break;
      case 'interrupt': line(`<span class="good">${esc(J(nm(e.unit), '이'))} 해방 직전에 파고들어 ${esc(J(nm(e.by), '을'))} 끊어냈다!</span>`, '', t); break;
      case 'counter_fail': line(`<span class="bad">${esc(J(nm(e.unit), '은'))} 끊어내지 못했다.</span>`, '', t); break;
      case 'np': line(`<span class="np">「${esc(e.n)}」 — 해방!</span>`, '', t); break;
      case 'np_hit': line(`${esc(J(nm(e.tgt), '이'))} 보구에 맞았다 — <b>${e.v}</b>${e.re === 'defend' ? ' <span class="dim">(막아 냈다)</span>' : ''}`, e.tgt === 'a:0' || e.tgt === 'a:m' ? 'bad' : 'good', t); break;
      case 'dodge': line(`${esc(J(nm(e.unit), '이'))} 피했다.`, 'good', t); break;
      case 'deathblow': line(`<span class="bad">필살 — ${esc(J(nm(e.unit), '의'))} 심장을 꿰뚫었다.</span>`, '', t); break;
      case 'endure': line(`${esc(J(nm(e.unit), '이'))} 치명상을 버텨냈다.`, 'good', t); break;
      case 'revive': line(`${esc(J(nm(e.unit), '이'))} 되살아났다 — 시련은 아직 남았다.`, 'good', t); break;
      case 'guard': line(`${esc(J(nm(e.unit), '이'))} 마스터를 감쌌다.`, 'dim', t); break;
      case 'master_hit': if (e.v >= 12) line(`${esc(J(nm(e.unit), '이'))} 다쳤다 (${e.v}).`, e.unit === 'a:m' ? 'bad' : 'good', t); break;
      case 'master_down': line(`<span class="bad">${esc(J(nm(e.unit), '이'))} 쓰러졌다. 마력 공급이 끊긴다.</span>`, '', t); break;
      case 'down': line(`<span class="bad">${esc(J(nm(e.unit), '이'))} 소멸한다.</span>`, '', t); break;
      case 'fade': line(`<span class="bad">마력이 바닥났다 — ${esc(J(nm(e.unit), '의'))} 몸이 흩어진다.</span>`, '', t); break;
      case 'escape': line(`${esc(J(nm(e.unit), '이'))} 전장을 벗어났다${e.how === 'seal' ? ' (령주)' : ''}.`, 'dim', t); break;
      case 'cough': line(`${esc(J(nm(e.unit), '이'))} 피를 토한다 — 병약.`, 'dim', t); break;
      case 'resist': line(`${esc(J(nm(e.unit), '이'))} 「${esc(e.what)}」에 저항했다.`, 'dim', t); break;
      case 'noheal': line(`${N}: 상처가 아물지 않는다.`, 'dim', t); break;
      case 'sacrifice': line(`<span class="np">${esc(J(nm(e.unit), '이'))} 모든 것을 바쳤다.</span>`, '', t); break;
      case 'note': if (e.what === 'kavacha') line(`${esc(J(nm(e.unit), '이'))} 황금 갑옷을 벗어 창으로 바꾼다.`, 'np', t); break;
      case 'range': line(`나는 ${esc(C.RANGE[e.range].n)} 위치로 옮겼다.`, 'dim', t); break;
      case 'transfer': line(`마력 공급: ${{ low: '절약', normal: '보통', high: '전력' }[e.mode]}`, 'dim', t); break;
      case 'pump': line('마력을 한 번에 쏟아 넣었다.', 'dim', t); break;
      case 'end': line(`<span class="np">— 전투 종료: ${e.winner === ME ? '승리' : e.winner ? '패배' : '무승부'} —</span>`, '', t); break;
    }
  }
  drawSetup();
  // for tests and the console: read the state, run ticks without waiting for frames
  window.CombatArena = { state: () => st, run(n) { for (let i = 0; i < n && st && !st.over; i++) { C.step(st); for (const e of st.ev) fx(e); } draw(); return st && st.t; } };
  document.addEventListener('keydown', e => { if (e.key === ' ' && st && !$('battle').classList.contains('hidden') && e.target === document.body) { e.preventDefault(); $('pause').onclick(); } });
})();
