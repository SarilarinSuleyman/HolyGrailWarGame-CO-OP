// Combat arena (C1): a single-player test page for the combat core. Portraits only (sprites come later).
// The page owns no rules: every button becomes a command for CombatCore.push, and the screen is drawn from the state after each tick.
(function () {
  'use strict';
  const C = window.CombatCore, H = C.HER.HEROES, CLSN = C.HER.CLS, SK = C.KIT.SKILLS, PA = C.KIT.PASSIVES;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const portrait = (id, cls = '') => `<span class="pf ${cls}" style="--img:url(../assets/portraits/${id}.webp)" aria-hidden="true"><i></i></span>`;
  const IDS = Object.keys(H).sort((a, b) => (H[a].cls + H[a].name).localeCompare(H[b].cls + H[b].name, 'en'));
  const sec = v => v.toFixed(1) + ' s';

  // ---------------- setup ----------------
  const pref = (() => { try { return JSON.parse(localStorage.getItem('combat.setup') || '{}'); } catch (e) { return {}; } })();
  const S = { a: H[pref.a] ? pref.a : 'artoria', b: H[pref.b] ? pref.b : 'cuchulainn', circ: pref.circ || 55, trust: pref.trust == null ? 60 : pref.trust,
    magic: pref.magic || ['reinforce', 'heal', 'gandr'], range: pref.range || 'mid', day: !!pref.day, win: pref.win || 5, seed: '',
    mode: pref.mode || 'turn', intel: pref.intel == null ? 50 : pref.intel, turnSec: pref.turnSec || 0 };   // C12: turn-based by default
  function savePref() { try { localStorage.setItem('combat.setup', JSON.stringify(S)); } catch (e) {} }
  function pickCard(id) {
    const h = H[id], k = C.KIT.K[id] || {}, np = k.np || [];
    return `${portrait(id)}<div><div class="nm">${esc(h.name)}</div><div class="ti">${esc(CLSN[h.cls] || h.cls)} · ${esc(h.title || '')}</div>
      <div class="np">Noble Phantasm 「${esc(h.np)}」 ${esc(np[1] || '')} · ${esc(npKindName(np[2]))}</div>
      <div class="ti">${(k.sk || []).map(s => esc(SK[s] ? SK[s].n : s)).join(' · ')}</div></div>`;
  }
  function grid(el, q, sel, on) {
    const qq = q.trim().toLowerCase();
    el.innerHTML = IDS.filter(id => !qq || (H[id].name + ' ' + (CLSN[H[id].cls] || '') + ' ' + id).toLowerCase().includes(qq))
      .map(id => `<button role="option" aria-pressed="${id === sel}" aria-selected="${id === sel}" data-id="${id}" title="${esc(H[id].name)}">${portrait(id)}<span>${esc(H[id].name.split(' ')[0].slice(0, 10))}</span></button>`).join('');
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
    const SP = window.CombatTurn ? window.CombatTurn.SPELLS : C.MAGIC, maxSp = window.CombatTurn ? window.CombatTurn.MAX_SPELLS : 3;   // the turn battles: every art's spell, up to 5
    chips($('magic'), Object.entries(SP).filter(([k]) => k !== 'bindM' || !window.CombatTurn).map(([k, m]) => [k, m.n, m.info]), S.magic, k => { S.magic = S.magic.includes(k) ? S.magic.filter(x => x !== k) : S.magic.length < maxSp ? [...S.magic, k] : S.magic; drawSetup(); }, true);
    chips($('range0'), Object.entries(C.RANGE).map(([k, r]) => [k, r.n, rangeInfo(k)]), S.range, k => { S.range = k; drawSetup(); });
    chips($('tod'), [['night', 'Night'], ['day', 'Day']], S.day ? 'day' : 'night', k => { S.day = k === 'day'; drawSetup(); });
    chips($('winSec'), [['5', '5 s'], ['8', '8 s'], ['12', '12 s']], String(S.win), k => { S.win = +k; drawSetup(); });
    chips($('mode'), [['turn', 'Turns', 'C12: both sides choose, then the turn plays out'], ['rt', 'Real time', 'The old real-time combat (C1–C10)']], S.mode, k => { S.mode = k; drawSetup(); });
    chips($('intel'), [['0', 'Nothing', 'No reaction window against its Noble Phantasm'], ['50', 'Its class', 'Block or dodge its Noble Phantasm'], ['100', 'Its true name', 'Also answer with your own Noble Phantasm']], String(S.intel), k => { S.intel = +k; drawSetup(); });
    chips($('turnSec'), [['0', 'None'], ['30', '30 s']], String(S.turnSec), k => { S.turnSec = +k; drawSetup(); });
    $('winSec').closest('.row').classList.toggle('hidden', S.mode === 'turn'); $('intel').closest('.row').classList.toggle('hidden', S.mode !== 'turn'); $('turnSec').closest('.row').classList.toggle('hidden', S.mode !== 'turn');
    $('range0').closest('.row').classList.toggle('hidden', S.mode === 'turn');
  }
  $('qA').oninput = drawSetup; $('qB').oninput = drawSetup;
  $('circ').oninput = e => { S.circ = +e.target.value; $('circV').textContent = S.circ; };
  $('trust').oninput = e => { S.trust = +e.target.value; $('trustV').textContent = S.trust; };
  $('randB').onclick = () => { S.b = IDS[Math.floor(Math.random() * IDS.length)]; drawSetup(); };
  $('go').onclick = () => { savePref(); if (S.mode === 'turn' && window.TurnArena) window.TurnArena.start(S, $('seed').value); else start(); };
  $('back').onclick = () => { stop(); $('battle').classList.add('hidden'); $('setup').classList.remove('hidden'); $('end').classList.add('hidden'); drawSetup(); };

  // ---------------- names ----------------
  const npKindName = k => ({ unit: 'Anti-Unit', army: 'Anti-Army', fort: 'Anti-Fortress', world: 'Anti-World' }[k] || '');
  const ORDERS = [
    ['attack', 'Attack', 'Charges the target and fights'], ['close', 'Close in', 'Closes the distance and stays on the target'], ['keep', 'Keep distance', 'Keeps a gap and harasses (melee servants do not attack)'],
    ['defend', 'Defend', 'Guards at the master\'s side. Less damage taken · shields the master'], ['auto', 'Auto', 'Leaves it to the servant\'s judgement'], ['retreat', 'Retreat', 'Tries to leave the battlefield'],
  ];
  const REACT = [
    ['defend', 'Block it', 'Greatly reduces the damage. Works against sure-hit Noble Phantasms too'],
    ['dodge', 'Dodge it', 'High agility can avoid it completely. Weak against wide or sure-hit ones'],
    ['np', 'Noble Phantasm', 'Answer with your own. The two collide: the larger scale (Anti-World > Fortress > Army > Unit) and its current strength decide which breaks through. Lore rivals meet as equals'],
    ['seal', 'Command Seal: evade', 'One Command Seal moves the servant out of the way through space (anti-world: only partly)'],
  ];
  const REACTN = { ...Object.fromEntries(REACT.map(r => [r[0], r[1]])), counter: 'Cut it off' };   // the AI may still try to cut a release short
  const CLASHNO = { cd: 'Its Noble Phantasm is not ready yet', mana: 'Not enough mana for its Noble Phantasm', type: 'Its Noble Phantasm cannot strike back', stun: 'It cannot move', down: 'It cannot fight' };
  const BUFFN = { atk: ['ATK↑', 'up'], def: ['DEF↑', 'up'], eva: ['Evasion↑', 'up'], evaR: ['Arrow guard', 'up'], crit: ['Crit↑', 'up'], spd: ['Speed↑', 'up'], acc: ['Accuracy↑', 'up'], all: ['All stats↑', 'up'],
    npUp: ['NP↑', 'up'], npFast: ['NP charge↑', 'up'], regen: ['Regen', 'up'], shield: ['Shield', 'up'], endure: ['Guts', 'up'], taunt: ['Taunt', 'up'], ubw: ['Unlimited Blade Works', 'up'],
    weaken: ['DEF↓', 'dn'], weakenAtk: ['ATK↓', 'dn'], blind: ['Sight↓', 'dn'], expose: ['Exposed', 'dn'], poison: ['Poison', 'dn'], stun: ['Stunned', 'dn'], noheal: ['No healing', 'dn'] };
  function rangeInfo(k) { const r = C.RANGE[k], pc = v => (v >= 0 ? '+' : '') + Math.round(v * 100) + '%'; return `${r.n}: orders arrive in ${r.delay} s · obedience ${pc(r.obey)} · spell success ${pc(r.spell)} · enemy hits on you ×${r.hitMe}`; }
  const RANK = mr => ['-', 'E', 'D', 'C', 'B', 'A', 'EX'][Math.max(0, Math.min(6, Math.round(mr)))];

  // ---------------- battle ----------------
  let st = null, raf = 0, acc = 0, last = 0, paused = false, speed = 1, tgtMode = 'sv', seenLog = 0, endShown = false;
  // ME · FOE: the sides on this page (a test battle: always a · b; a live co-op battle: the side the server gave this player)
  let ME = 'a', FOE = 'b', MY0 = 'a:0', FO0 = 'b:0', MYM = 'a:m', FOM = 'b:m', LIVE = null;
  // C4: with more than two sides, FOE is the enemy side currently targeted (picked in the TARGET panel); allies share my team
  const setFoe = f => { FOE = f; FO0 = FOE + ':0'; FOM = FOE + ':m'; };
  const setSide = me => { ME = me; MY0 = ME + ':0'; MYM = ME + ':m'; setFoe(me === 'a' ? 'b' : 'a'); };
  const U = uid => st.units.find(u => u.uid === uid);
  const myTeam = () => { const s = st && st.sides.find(x => x.id === ME); return s ? s.team : ME; };
  const foeSides = () => st.sides.filter(s => s.team !== myTeam());
  const allySides = () => st.sides.filter(s => s.id !== ME && s.team === myTeam());
  const foeMs = side => (LIVE && ((LIVE.names && LIVE.names[side]) || (side === FOE && LIVE.foeName))) || 'Enemy master';
  const nm = uid => { const u = uid && U(uid); return u ? (u.type === 'ms' ? (u.side === ME ? 'You' : LIVE ? foeMs(u.side) : 'The enemy master') : u.name) : '?'; };
  const msName = side => side === ME ? 'You' : foeMs(side);
  function start() {
    LIVE = null; setSide('a');
    const seed = parseInt(($('seed').value || '').trim(), 10) || (Date.now() % 2147483647);
    st = C.create({ seed, day: S.day, windowSec: S.win, sides: [
      { id: ME, human: true, master: { name: 'You', circuits: S.circ, magic: S.magic, range: S.range }, servants: [{ hero: S.a, trust: S.trust, compat: 55 }] },
      { id: FOE, human: false, master: { name: 'Enemy master', circuits: 50, magic: ['reinforce', 'heal', 'gandr'], range: 'mid' }, servants: [{ hero: S.b, trust: 60, compat: 55 }] },
    ] });
    st.seedShown = seed;
    open1(`Seed ${seed} · ${S.day ? 'day' : 'night'} · reaction window ${S.win} s`);
    last = performance.now(); acc = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  }
  // Puts the battle in st on the screen (lane tokens · command panel · log)
  // C8: a sprite per servant token (by unit id) and the line each servant says before its Noble Phantasm (only some have one)
  const SPR = {};
  // A battlefield position (0–100) on the lane, with room at both edges so a servant pushed to the edge stays fully on screen
  const LANE_PAD = 64, laneX = x => `calc(${LANE_PAD}px + (100% - ${2 * LANE_PAD}px) * ${Math.max(0, Math.min(100, x)) / 100})`;
  const CHANT = {
    artoria: 'Light of every star that ever fell — gather in this blade.', mordred: 'Father, look at me. This is MY blade!', gilgamesh: 'Wake, Ea. Let them see the world before it had a shape.',
    emiya: 'Steel is my body, and fire is my blood.', emiya_alter: 'No hope, no regret — only steel left to shoot.', karna: 'Take my armour, god of thunder — take it, and burn with me.',
    arjuna: 'Lord Shiva, lend me the arrow that ends all things.', cuchulainn: 'Your heart is already pierced — the spear only has to arrive.', heracles: '■■■■■■——!!',
    jeanne: 'Lord, I give You this flag. Shield those who stand behind me.', jalter: 'Burn, all of you. This is the fire you lit for me.', medusa: 'Run while you still can.',
    achilles: 'Come, my immortal steeds — we ride through all of it!', alexander: 'My friends across time — gather! We ride again!', gilles: 'Behold, Jeanne! The book of the deep calls them all!',
    tamamo: 'A sun on the water, a mirror in the dark — shine.', ishtar: 'Down on your knees before the Mountain of Heaven!', ereshkigal: 'Be judged in the land of no return.',
    lancelot: 'Arrrthurrr——!!', siegfried: 'Fall, sunset of the dragon — Balmung!', okita: 'One step, three strikes. You will not see the second.', kojiro: 'Three arcs, one moment. There is nowhere to run.',
    ozymandias: 'Look upon my works, mighty one — and despair.', merlin: 'A garden where no one is ever sad again… welcome.', solomon: 'Return to me, everything I lent this world.',
  };
  function cutIn(e) {
    const u = U(e.unit); if (!u) return; const foe = u.team !== myTeam(), L = document.body;   // above everything, the reaction window too
    L.querySelectorAll('.cutin').forEach(x => x.remove());
    const d = document.createElement('div'); d.className = 'cutin' + (foe ? ' foe' : ''); d.setAttribute('aria-hidden', 'true');
    const say = CHANT[u.hero];
    d.innerHTML = portrait(u.hero) + (say ? `<div class="say">“${esc(say)}”</div>` : '') + `<div class="np">「${esc(e.n)}」</div><div class="rk">${e.e === 'clash' ? 'The answer · ' : ''}${esc(e.rank || '')} · ${esc(npKindName(e.kind))} · ${esc(u.name)}</div>`;
    L.appendChild(d); setTimeout(() => d.remove(), 2500);
  }
  // play the matching sprite action for an event
  function animate(e) {
    const p = (uid, a) => { const s = SPR[uid]; if (s) s.play(a); };
    if (e.e === 'hit') { p(e.unit, 'attack'); const t = U(e.tgt); if (t && t.type === 'sv' && e.v) p(e.tgt, t.stance === 'defend' ? 'guard' : 'hit'); }
    else if (e.e === 'np_start') { p(e.unit, 'ultimate'); cutIn(e); }
    else if (e.e === 'np') p(e.unit, 'ultimate');
    else if (e.e === 'clash') { p(e.unit, 'ultimate'); cutIn(e); }   // C10: the answer gets its own cut-in
    else if (e.e === 'np_hit') { const t = U(e.tgt); if (t && t.type === 'sv') p(e.tgt, e.re === 'defend' ? 'guard' : 'hit'); }
    else if (e.e === 'dodge') p(e.unit, 'dodge');
    else if (e.e === 'react_res' && e.choice === 'defend') p(e.unit, 'guard');
    else if (e.e === 'down' || e.e === 'fade' || e.e === 'deathblow') p(e.unit, 'down');
    else if (e.e === 'revive') { const s = SPR[e.unit]; if (s) s.play('idle_force'); }
  }
  function open1(note) {
    for (const k of Object.keys(SPR)) delete SPR[k];
    $('setup').classList.add('hidden'); $('battle').classList.remove('hidden'); $('end').classList.add('hidden'); $('win').classList.add('hidden');
    $('log').innerHTML = ''; seenLog = 0; endShown = false; paused = false; speed = 1; tgtMode = 'sv';
    $('pause').textContent = 'Pause'; $('pause').setAttribute('aria-pressed', false); $('spd').textContent = '×1';
    $('lane').classList.toggle('day', S.day);
    $('lane').querySelectorAll('.tok,.fx,.banner').forEach(x => x.remove());
    if (!foeSides().some(f => f.id === FOE)) { const f = foeSides()[0]; if (f) setFoe(f.id); }   // never target an ally
    if (st && st.env) { const T = C.TERRAIN[st.env.terrain] || {}, ws = st.env.workshop && st.sides.find(s => s.id === st.env.workshop);   // C7: where the battle happens
      line(`<span class="dim">Battlefield: ${esc(T.n || st.env.terrain)} · ${st.day ? 'day' : 'night'}${T.civ ? ' · civilians nearby — a wide Noble Phantasm here breaks the secrecy of magecraft' : ''}${ws ? ` · ${ws.id === ME ? 'your' : esc(ws.name) + "'s"} workshop` : ''}</span>`, '', 0); }
    for (const u of st.units) { const foe = u.team !== myTeam(); const d = document.createElement('div'); d.className = 'tok ' + u.type + (foe ? ' foe' : '') + (u.side !== ME && !foe ? ' ally' : ''); d.id = 'tok-' + u.uid.replace(':', '_');
      d.innerHTML = u.type === 'sv' ? portrait(u.hero, foe ? 'foe' : '') : `<b></b><small>${esc(msName(u.side))}</small>`; $('lane').appendChild(d);
      if (u.type === 'sv' && window.CombatSprites) window.CombatSprites.mount(d, u.hero, { scale: 0.5, ground: 150, flip: u.dir < 0 }).then(sp => { if (sp && d.isConnected) { SPR[u.uid] = sp; d.classList.add('has-spr'); } }); }
    $('lane').classList.toggle('mine-right', ME === 'b');
    $('pause').classList.toggle('hidden', !!LIVE); $('spd').classList.toggle('hidden', !!LIVE); $('back').classList.toggle('hidden', !!LIVE); $('liveBack').classList.add('hidden');
    if (note) line(`<span class="dim">${esc(note)}</span>`);
    line(`<span class="np">${esc(U(MY0).name)} and ${esc(U(FO0).name)} — the fight for the Grail begins.</span>`);
    buildCmd(); draw();
  }
  // ---- Live co-op battle (C2): the room server is the authority. This page replays the same setup and the commands the server stamped
  // (step n at t0 + n·ms on the server clock), so it shows exactly what the server computes. Orders go to the server, never into st directly.
  // opts: { side: 'a'|'b', foeName, send(cmd), close() } · rec: { setup, t0, ms, cmds: [[n, cmd]], off (server clock − this clock), end }
  function live(rec, opts) {
    stop(); LIVE = { rec, ...opts }; setSide(opts.side);
    st = C.create(rec.setup);
    open1(rec.setup.noEscape ? 'The final night — there is no retreat.' : 'A live battle: the other master is giving orders right now too.');
    last = performance.now(); raf = requestAnimationFrame(loop);
    liveIv = setInterval(() => { if (LIVE && st && !st.over) { const n = liveN(); if (n > st.n) { playTo(n, n - st.n > 30); draw(); } } }, 100); // also when the tab gets no frames
  }
  // C11: a battle this page runs by itself (co-op: against an NPC pair, whose side the AI plays). Real time like a live battle (no pause);
  // opts: { side, names, done(summary) — once, when it ends · close() — the player leaves the window }
  function solo(setup, opts) {
    stop(); LIVE = { solo: 1, ...opts }; setSide(opts.side || 'a');
    try { st = C.create(setup); } catch (err) { LIVE = null; try { opts.done && opts.done({ error: String((err && err.message) || err) }); } catch (e2) {} return false; }
    open1(setup.noEscape ? 'The final battle — there is no retreat.' : 'Another pair of this war stands in your way.');
    const t0 = performance.now();
    LIVE.n = () => Math.floor((performance.now() - t0) / (C.TICK * 1000));
    last = performance.now(); raf = requestAnimationFrame(loop);
    liveIv = setInterval(() => { soloStep(); }, 100);   // also when the tab gets no frames
    return true;
  }
  function soloStep() {
    if (!LIVE || !LIVE.solo || !st) return;
    const n = LIVE.n();
    for (let g = 0; !st.over && st.n < n && g < 60; g++) { C.step(st); for (const e of st.ev) fx(e); }
    if (st.over && !LIVE.sent) { LIVE.sent = 1; try { LIVE.done && LIVE.done(C.summary(st)); } catch (e) {} }
  }
  // New commands (or the result) from the server. A command stamped for a step this page already ran: replay from the start
  function feed(rec) {
    if (!LIVE || LIVE.solo) return; LIVE.rec = rec;
    if (rec.cmds.some(c => c[0] < st.n && !(st.pushed || {})[c[0] + JSON.stringify(c[1])])) {
      const n = st.n; st = C.create(rec.setup); playTo(n, true); $('log').innerHTML = ''; seenLog = 0;
    }
  }
  const liveN = () => Math.floor((Date.now() + (LIVE.rec.off || 0) - LIVE.rec.t0) / LIVE.rec.ms);
  function playTo(n, quiet) {
    const cmds = LIVE.rec.cmds, P = st.pushed || (st.pushed = {});
    for (let g = 0; st.n < n && !st.over && g < 5000; g++) {
      for (const c of cmds) if (c[0] === st.n) { P[c[0] + JSON.stringify(c[1])] = 1; C.push(st, c[1]); }
      C.step(st); if (!quiet) for (const e of st.ev) fx(e);
    }
  }
  let liveIv = 0;
  function stop() { cancelAnimationFrame(raf); raf = 0; clearInterval(liveIv); liveIv = 0; }
  function loop(now) {
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    if (LIVE && LIVE.solo) soloStep();
    else if (LIVE && st && !st.over) { const n = liveN(); playTo(n, n - st.n > 30); }
    else if (!paused && st && !st.over) { acc += dt * speed; while (acc >= C.TICK) { acc -= C.TICK; C.step(st); for (const e of st.ev) fx(e); if (st.over) break; } }
    draw();
    raf = requestAnimationFrame(loop);
  }
  $('pause').onclick = () => { paused = !paused; $('pause').setAttribute('aria-pressed', paused); $('pause').textContent = paused ? 'Resume' : 'Pause'; };
  $('spd').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $('spd').textContent = '×' + speed; $('spd').setAttribute('aria-pressed', speed !== 1); };
  const send = cmd => { if (!st || st.over) return;
    if (LIVE && !LIVE.solo) { if (st.win && cmd.k !== 'react') { toast('No orders while a reaction window is open'); return; } LIVE.send(cmd); return; }
    const ok = C.push(st, { side: ME, ...cmd }); if (!ok && st.win) toast('No orders while a reaction window is open'); draw(); };

  // command panel (built once per battle; draw() updates labels and disabled state)
  function buildCmd() {
    const sv = U(MY0), m = U(MYM);
    const k = C.KIT.K[sv.hero] || {}, np = k.np || [];
    $('cmd').innerHTML = `
      <div class="grp"><h3>TARGET</h3>${foeSides().length > 1 ? `<div class="bts" id="tgtSide">${foeSides().map(f => `<button class="btn" data-fs="${f.id}">${esc(foeMs(f.id))}</button>`).join('')}</div>` : ''}<div class="bts" id="tgt">
        <button class="btn" data-t="sv">Enemy servant</button><button class="btn" data-t="ms" title="Servants with a sense of honour may refuse to strike a master">Enemy master</button></div>
        ${allySides().length ? `<div class="hint">Allies: ${allySides().map(s => esc(foeMs(s.id)) + "'s " + esc((U(s.id + ':0') || {}).name || 'servant')).join(', ')}</div>` : ''}</div>
      <div class="grp"><h3>ORDERS <span id="ordNow"></span></h3><div class="bts" id="orders">${ORDERS.map(([k2, n, t]) => `<button class="btn" data-o="${k2}" title="${esc(t)}">${n}</button>`).join('')}</div></div>
      <div class="grp"><h3>SKILLS</h3><div class="bts" id="skills">${sv.sk.map(id => `<button class="btn" data-s="${id}" title="${esc(SK[id].info || '')}">${esc(SK[id].n)}<small>mana ${SK[id].sm} · ${SK[id].cd} s</small><span class="cd"></span></button>`).join('')}</div></div>
      <div class="grp"><h3>NOBLE PHANTASM</h3><div class="bts"><button class="btn np" id="npBtn" title="${esc(H[sv.hero].npD || '')}">「${esc(sv.np.name)}」<small>${esc(np[1] || '')} · ${npKindName(np[2])} · mana ${C.npCost(sv)}</small><span class="cd"></span></button></div></div>
      <div class="grp"><h3>MASTER POSITION</h3><div class="bts" id="ranges">${Object.entries(C.RANGE).map(([k2, r]) => `<button class="btn" data-r="${k2}" title="${esc(rangeInfo(k2))}">${r.n}</button>`).join('')}</div><div class="hint" id="rangeHint"></div></div>
      <div class="grp"><h3>MANA SUPPLY</h3><div class="bts" id="transfer"><button class="btn" data-m="low">Save</button><button class="btn" data-m="normal">Normal</button><button class="btn" data-m="high">Full</button>
        <button class="btn" id="pump" title="Pours 20 of your mana into the servant at once">Mana injection</button></div></div>
      <div class="grp"><h3>MAGECRAFT</h3><div class="bts" id="spells">${m.magic.map(id => `<button class="btn" data-sp="${id}" title="${esc(C.MAGIC[id].info)}">${esc(C.MAGIC[id].n)}<small>mana ${C.MAGIC[id].mp}</small><span class="cd"></span></button>`).join('') || '<span class="dim">No magecraft learned</span>'}</div></div>
      <div class="grp"><h3>COMMAND SEALS <span class="seals" id="sealsNow"></span></h3><div class="bts" id="sealBts">${Object.entries(C.SEALS).map(([k2, s]) => `<button class="btn seal" data-c="${k2}" title="${esc(s.info)}">${esc(s.n)}</button>`).join('')}</div></div>
      <div class="hint" id="cmdHint"></div>`;
    if ($('tgtSide')) $('tgtSide').onclick = e => { const b = e.target.closest('[data-fs]'); if (b) { setFoe(b.dataset.fs); draw(); } };
    $('tgt').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { tgtMode = b.dataset.t; draw(); } };
    $('orders').onclick = e => { const b = e.target.closest('[data-o]'); if (b) send({ k: 'order', unit: MY0, order: b.dataset.o, tgt: b.dataset.o === 'attack' || b.dataset.o === 'close' ? tgtUid() : null }); };
    $('skills').onclick = e => { const b = e.target.closest('[data-s]'); if (b) send({ k: 'skill', unit: MY0, skill: b.dataset.s, tgt: tgtUid() }); };
    $('npBtn').onclick = () => send({ k: 'np', unit: MY0, tgt: tgtUid() });
    $('ranges').onclick = e => { const b = e.target.closest('[data-r]'); if (b) send({ k: 'range', range: b.dataset.r }); };
    $('transfer').onclick = e => { const b = e.target.closest('[data-m]'); if (b) send({ k: 'transfer', mode: b.dataset.m }); };
    $('pump').onclick = () => send({ k: 'pump' });
    $('spells').onclick = e => { const b = e.target.closest('[data-sp]'); if (b) { const sp = C.MAGIC[b.dataset.sp]; send({ k: 'spell', spell: b.dataset.sp, tgt: sp.tg === 'enemy' ? tgtUid() : null }); } };
    $('sealBts').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; const s = C.SEALS[b.dataset.c];
      if (!confirm(`Use one Command Seal — 「${s.n}」\n${s.info}\n\nCommand Seals never come back.`)) return; send({ k: 'seal', unit: MY0, seal: b.dataset.c }); };
  }
  const tgtUid = () => tgtMode === 'ms' ? FOM : FO0;

  // ---------------- drawing ----------------
  function bar(cls, v, max, label) { const p = max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0; return `<div class="bar ${cls}"><b style="width:${p}%"></b><span>${label}</span></div>`; }
  function tags(u) { const seen = new Set(), out = [];
    for (const b of u.buffs) { if (seen.has(b.k) || !BUFFN[b.k]) continue; seen.add(b.k); const [n, c] = BUFFN[b.k]; out.push(`<span class="tag ${c}">${n}</span>`); }
    if (u.stealth > 0) out.push('<span class="tag up">Hidden</span>');
    if (u.kavacha) out.push('<span class="tag up">Golden armour</span>');
    if (u.lives) out.push(`<span class="tag up">Twelve Labours ×${u.lives}</span>`);
    if (u.gone) out.push('<span class="tag">Left the field</span>');
    if (u.act && u.act.k === 'np') out.push('<span class="tag dn">Charging NP</span>');
    return out.join(''); }
  function unitCard(sv, m) {
    const dead = !sv.alive, side = sv.side;
    return `${portrait(sv.hero, (side === FOE ? 'foe ' : '') + (dead ? 'dead' : sv.gone ? 'gone' : ''))}
      <div class="info"><div class="nm">${esc(sv.name)}</div><div class="cls">${esc(CLSN[sv.cls] || sv.cls)} · Magic Resistance ${RANK(sv.mr)}${sv.pa.length ? ' · ' + sv.pa.map(p => esc((PA[p] || p).split(' — ')[0])).join(' · ') : ''}</div>
        ${bar('hp', sv.hp, sv.hpMax, `HP ${Math.max(0, Math.round(sv.hp))}/${sv.hpMax}`)}
        ${bar('sm', sv.sm, 100, `Mana ${Math.round(sv.sm)}`)}
        <div class="tags">${tags(sv)}</div>
        <div class="ms"><span>${msName(side)}${m.alive ? '' : ' (down)'}</span><div class="bars">${bar('mhp', m.hp, m.hpMax, `HP ${Math.round(m.hp)}${m.shield > 0 ? ' +' + Math.round(m.shield) : ''}`)}${bar('mmp', m.mp, m.mpMax, `Mana ${Math.round(m.mp)}`)}</div>
          <span class="seals" title="Command Seals">${[0, 1, 2].map(i => `<i class="${i < m.seals ? '' : 'used'}"></i>`).join('')}</span></div></div>`;
  }
  function setHTML(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
  function draw() {
    if (!st) return;
    if (!(U(FO0) && U(FO0).alive && !U(FO0).gone)) { const f = foeSides().find(s => !s.out); if (f && f.id !== FOE) setFoe(f.id); }   // the target fell: the next enemy
    if ($('tgtSide')) $('tgtSide').querySelectorAll('[data-fs]').forEach(x => { const s = st.sides.find(y => y.id === x.dataset.fs); x.setAttribute('aria-pressed', x.dataset.fs === FOE); x.disabled = !s || s.out; });
    const a = U(MY0), b = U(FO0), am = U(MYM), bm = U(FOM);
    $('clock').textContent = sec(st.t);
    const wait = LIVE && !LIVE.solo && !st.over && st.n === 0 ? liveN() : 0;
    $('state').textContent = wait < 0 ? `— starting in ${Math.ceil(-wait * LIVE.rec.ms / 1000)} s` : st.win ? '— time has stopped' : paused ? '— paused' : st.over ? '— battle over' : '';
    setHTML($('uA'), unitCard(a, am)); setHTML($('uB'), unitCard(b, bm));
    // lane tokens
    for (const u of st.units) { const d = $('tok-' + u.uid.replace(':', '_')); if (!d) continue;
      d.style.left = laneX(u.x); d.style.display = (u.type === 'sv' ? ((u.alive || SPR[u.uid]) && !u.gone) : u.alive) ? '' : 'none';
      d.classList.toggle('charging', !!(u.act && u.act.k === 'np')); d.classList.toggle('stealth', u.stealth > 0); d.classList.toggle('stun', (u.buffs || []).some(x => x.k === 'stun')); }
    const f = st.field[0]; $('fieldFx').classList.toggle('on', !!f); $('fieldName').textContent = f ? `「${f.n}」 ${Math.max(0, f.until - st.t).toFixed(0)} s` : '';
    // command panel state
    const busy = !!st.win || !!st.over || !a.alive || a.gone;
    document.querySelectorAll('#tgt [data-t]').forEach(x => { x.setAttribute('aria-pressed', x.dataset.t === tgtMode); x.disabled = x.dataset.t === 'sv' ? !(b.alive && !b.gone) : !bm.alive; });
    document.querySelectorAll('#orders [data-o]').forEach(x => { x.disabled = busy; x.setAttribute('aria-pressed', a.order.k === x.dataset.o); });
    document.querySelectorAll('#skills [data-s]').forEach(x => { const s = SK[x.dataset.s], left = (a.cds[x.dataset.s] || 0) - st.t; x.disabled = busy || left > 0 || a.sm < s.sm; x.querySelector('.cd').style.width = left > 0 ? (left / s.cd * 100) + '%' : '0'; });
    const npB = $('npBtn'), npLeft = a.npCd - st.t, cost = C.npCost(a);
    npB.disabled = busy || npLeft > 0 || a.sm < cost || !!a.act && a.act.k === 'np'; npB.classList.toggle('ready', !npB.disabled); npB.querySelector('.cd').style.width = npLeft > 0 ? (npLeft / 18 * 100) + '%' : '0';
    document.querySelectorAll('#ranges [data-r]').forEach(x => { x.setAttribute('aria-pressed', am.range === x.dataset.r); x.disabled = !am.alive || !!st.over; });
    $('rangeHint').textContent = am.alive ? rangeInfo(am.range) : 'You are down — the servant holds on with the mana it has left';
    document.querySelectorAll('#transfer [data-m]').forEach(x => { x.setAttribute('aria-pressed', st.sides.find(x => x.id === ME).transfer === x.dataset.m); x.disabled = !am.alive || !!st.over; });
    $('pump').disabled = !am.alive || am.mp < 20 || !!st.over || busy;
    document.querySelectorAll('#spells [data-sp]').forEach(x => { const sp = C.MAGIC[x.dataset.sp], left = (am.cds[x.dataset.sp] || 0) - st.t; x.disabled = busy || !am.alive || left > 0 || am.mp < sp.mp; x.querySelector('.cd').style.width = left > 0 ? (left / sp.cd * 100) + '%' : '0'; });
    $('sealsNow').innerHTML = [0, 1, 2].map(i => `<i class="${i < am.seals ? '' : 'used'}"></i>`).join('');
    document.querySelectorAll('#sealBts [data-c]').forEach(x => { x.disabled = busy || !am.alive || am.seals <= 0; });
    $('ordNow').textContent = '— now: ' + (ORDERS.find(o => o[0] === a.order.k) || ['', 'Auto'])[1] + (a.order.tgt === FOM ? ' (enemy master)' : '');
    // log (new entries only)
    for (; seenLog < st.seq && st.log.length; ) { const next = st.log.filter(e => e.i > seenLog); for (const e of next) logEv(e); seenLog = st.seq; }
    drawWin(); drawEnd();
  }

  // reaction window
  let winId = 0;
  function drawWin() {
    const w = st.win, box = $('win');
    if (!w || !w.sides.includes(ME)) { box.classList.add('hidden'); winId = 0; return; }
    const by = U(w.by), m = U(MYM), mine = w.choice[ME];
    if (winId !== w.id) {
      winId = w.id; box.classList.remove('hidden');
      box.innerHTML = `<div class="box"><div class="dg">DANGER — NOBLE PHANTASM</div><div class="nm" id="winName">「${esc(w.n)}」</div>
        <div class="ds">${esc(by.name)} is about to release its true name · ${npKindName(w.kind)}${w.targets.includes(MYM) ? ' · <b style="color:var(--seal)">aimed at you</b>' : ''}</div>
        <div class="cnt" id="winCnt"></div><div class="tbar"><b id="winBar"></b></div>
        <div class="ch" id="winCh">${REACT.map(([k, n, t]) => `<button class="btn" data-r="${k}">${n}<small>${t}</small></button>`).join('')}</div>
        <div class="note" id="winNote">The window never closes early. If you do not choose, the servant decides for itself.</div></div>`;
      $('winCh').onclick = e => { const b = e.target.closest('[data-r]'); if (b && !st.win.choice[ME] && !(LIVE && LIVE.reacted === w.id)) { if (LIVE) LIVE.reacted = w.id; send({ k: 'react', choice: b.dataset.r }); draw(); } };
      const first = $('winCh').querySelector('button'); if (first) first.focus();
    }
    $('winCnt').textContent = sec(w.left); $('winBar').style.width = (w.left / w.total * 100) + '%';
    $('winCh').querySelectorAll('[data-r]').forEach(x => { x.disabled = !!mine || (x.dataset.r === 'seal' && (!m.alive || m.seals <= 0)) || (x.dataset.r === 'np' && !!w.npOk && w.npOk[ME] !== 'ok');
      if (x.dataset.r === 'np' && w.npOk && w.npOk[ME] !== 'ok') x.querySelector('small').textContent = CLASHNO[w.npOk[ME]] || 'Not possible now'; x.setAttribute('aria-pressed', mine === x.dataset.r); });
    if (mine) $('winNote').textContent = `「${REACTN[mine]}」 — carried out when the window closes.`;
  }
  function drawEnd() {
    if (!st.over || endShown) return; endShown = true;
    const won = st.over.team != null ? st.over.team === myTeam() : st.over.winner === ME, draw0 = !st.over.winner;
    const box = $('end'); box.classList.remove('hidden');
    if (LIVE) {
      box.innerHTML = `<div class="box"><h2>${draw0 ? 'No winner' : won ? 'Victory' : 'Defeat'}</h2>
        <p class="sub">${st.over.timeout ? 'Time ran out. ' : ''}${sec(st.t)}</p>
        <div class="row" style="justify-content:center"><button class="btn" id="liveClose">Back to the night</button><button class="btn" id="stay">View the field</button></div></div>`;
      const back = () => { $('liveBack').classList.add('hidden'); stop(); LIVE.close && LIVE.close(); };
      $('liveClose').onclick = back;
      // after "View the field" the way back stays in the top bar (in a live battle the other top buttons are hidden)
      $('stay').onclick = () => { box.classList.add('hidden'); $('liveBack').classList.remove('hidden'); $('liveBack').onclick = back; $('liveBack').focus(); };
      return;
    }
    box.innerHTML = `<div class="box"><h2>${draw0 ? 'No winner' : won ? 'Victory' : 'Defeat'}</h2>
      <p class="sub">${st.over.timeout ? 'Time ran out. ' : ''}${sec(st.t)} · seed ${st.seedShown}</p>
      <div class="row" style="justify-content:center"><button class="btn" id="again">Same matchup again</button><button class="btn" id="toSetup">Back to setup</button><button class="btn" id="stay">View the field</button></div></div>`;
    $('again').onclick = () => { $('seed').value = ''; start(); };
    $('toSetup').onclick = () => $('back').onclick();
    $('stay').onclick = () => box.classList.add('hidden');
  }

  // ---------------- events → floaters and the log ----------------
  function floater(uid, text, cls) { const u = U(uid); if (!u) return; const d = document.createElement('div'); d.className = 'fx ' + (cls || ''); d.textContent = text;
    d.style.left = laneX(u.x); d.style.top = (u.type === 'ms' ? 92 : 18 + Math.random() * 14) + 'px'; $('lane').appendChild(d); setTimeout(() => d.remove(), 1000); }
  function banner(text) { const d = document.createElement('div'); d.className = 'banner'; d.textContent = text; $('lane').appendChild(d); setTimeout(() => d.remove(), 1800); }
  function fx(e) {
    try { animate(e); } catch (err) { console.warn("sprite fx", err); }   // a sprite problem never stops the battle
    if (e.e === 'hit') floater(e.tgt, e.v, e.crit ? 'crit' : '');
    else if (e.e === 'miss') floater(e.tgt, 'miss', 'miss');
    else if (e.e === 'heal') floater(e.unit, '+' + e.v, 'heal');
    else if (e.e === 'np') banner('「' + e.n + '」');
    else if (e.e === 'np_hit') floater(e.tgt, e.v, 'big');
    else if (e.e === 'master_hit' && e.v > 0) floater(e.unit, e.v, 'big');
  }
  let toastT = 0;
  function toast(t) { const now = Date.now(); if (now - toastT < 800) return; toastT = now; line(`<span class="dim">${esc(t)}</span>`); }
  function line(html, cls, t) { const p = document.createElement('p'); if (cls) p.className = cls; p.innerHTML = (t != null ? `<span class="t">${t.toFixed(1)}</span>` : '') + html; const L = $('log'); L.appendChild(p); while (L.children.length > 220) L.firstChild.remove(); L.scrollTop = L.scrollHeight; }
  const RES = { ok: '', grudge: ' <span class="dim">(obeys reluctantly)</span>', no: ' <span class="bad">— refused</span>', mana: ' <span class="bad">— not enough mana</span>', cd: '', notgt: '' };
  const CMDN = { attack: 'Attack', close: 'Close in', keep: 'Keep distance', defend: 'Defend', retreat: 'Retreat', auto: 'Auto', skill: 'Skill', np: 'Noble Phantasm', master: 'Strike the master' };
  function logEv(e) {
    const t = e.t, N = esc(nm(e.unit)), T = esc(nm(e.tgt || e.for || e.by)), NB = esc(nm(e.by)), NT = esc(nm(e.tgt));
    const yours = uid => uid === MYM ? 'your' : esc(nm(uid)) + '\'s';
    switch (e.e) {
      case 'reply': line(`${N} <span class="dim">[${CMDN[e.cmd] || e.cmd}]</span> <q>${esc(e.line)}</q>${RES[e.res] || ''}`, 'say' + (e.res === 'no' || e.res === 'mana' ? ' no' : ''), t); break;
      case 'skill': line(`${N} uses 「${esc(e.n)}」${e.tgt ? ' → ' + T : ''}`, 'dim', t); break;
      case 'spell': line(`${e.unit === MYM ? 'Your' : 'The enemy master\'s'} ${esc(e.n)}${e.tgt && e.tgt !== e.unit ? ' → ' + T : ''} — ${e.ok ? '<span class="good">success</span>' : '<span class="bad">failed</span>'}`, '', t); break;
      case 'seal': line(`<span class="np">Command Seal 「${esc(e.n)}」</span> → ${N}${e.power != null && e.power < 100 ? ` <span class="dim">(pushed back by Magic Resistance: ${e.power}%)</span>` : ''} · seals left ${e.left}${e.line ? ` <q>${esc(e.line)}</q>` : ''}`, 'say', t); break;
      case 'np_start': line(`<span class="np">${N} prepares to release its true name — 「${esc(e.n)}」 ${esc(e.rank || '')} · ${npKindName(e.kind)}</span>`, '', t); break;
      case 'window': if (e.sides && e.sides.includes(ME)) line('<span class="bad">— Reaction window: time stops —</span>', '', t); break;
      case 'react_res': line(`${N}: ${REACTN[e.choice] || e.choice}${e.auto ? ' <span class="dim">(its own call)</span>' : ''}`, 'dim', t); break;
      case 'interrupt': line(`<span class="good">${N} cuts in just before the release and stops ${NB}!</span>`, '', t); break;
      // C10: Noble Phantasm clash
      case 'clash': line(`<span class="np">${e.lore ? 'Legends collide' : 'Clash'} — 「${esc(e.n)}」 ${npKindName(e.kind)} meets 「${esc(e.bn)}」 ${npKindName(e.bkind)}!</span>`, '', t);
        line(e.res === 'even' ? `<span class="np">Neither gives way. Both Noble Phantasms burn out — ${N} and ${NB} are scorched by the backlash.</span>`
          : e.res === 'answer' ? `<span class="${e.unit === MY0 ? 'good' : 'bad'}">${N}'s Noble Phantasm breaks through and swallows ${NB}'s!</span>`
          : `<span class="${e.by === MY0 ? 'good' : 'bad'}">${NB}'s Noble Phantasm overpowers ${N}'s — it still lands, weakened.</span>`, '', t); break;
      case 'clash_fail': line(`<span class="bad">${N} cannot answer — ${esc((CLASHNO[e.why] || '').toLowerCase())}. It braces instead.</span>`, '', t); break;
      case 'counter_fail': line(`<span class="bad">${N} could not cut it off.</span>`, '', t); break;
      case 'np': line(`<span class="np">「${esc(e.n)}」 — released!</span>`, '', t); break;
      case 'np_hit': line(`${NT} ${e.tgt === MYM ? 'are' : 'is'} hit by the Noble Phantasm — <b>${e.v}</b>${e.re === 'defend' ? ' <span class="dim">(blocked)</span>' : ''}`, e.tgt === MY0 || e.tgt === MYM ? 'bad' : 'good', t); break;
      case 'dodge': line(`${N} dodged.`, 'good', t); break;
      case 'deathblow': line(`<span class="bad">A killing blow — it pierces ${yours(e.unit)} heart.</span>`, '', t); break;
      case 'endure': line(`${N} survives a fatal wound.`, 'good', t); break;
      case 'revive': line(`${N} rises again — the Labours are not over yet.`, 'good', t); break;
      case 'guard': line(`${N} shields ${e.for === MYM ? 'you' : 'its master'}.`, 'dim', t); break;
      case 'master_hit': if (e.v >= 12) line(`${N} ${e.unit === MYM ? 'are' : 'is'} wounded (${e.v}).`, e.unit === MYM ? 'bad' : 'good', t); break;
      case 'master_down': line(`<span class="bad">${N} ${e.unit === MYM ? 'fall' : 'falls'}. The mana supply is cut.</span>`, '', t); break;
      case 'down': line(`<span class="bad">${N} fades away.</span>`, '', t); break;
      case 'fade': line(`<span class="bad">Out of mana — ${yours(e.unit)} body comes apart.</span>`, '', t); break;
      case 'escape': line(`${N} leaves the battlefield${e.how === 'seal' ? ' (Command Seal)' : ''}.`, 'dim', t); break;
      case 'cough': line(`${N} coughs up blood — Frail.`, 'dim', t); break;
      case 'resist': line(`${N} resists 「${esc(e.what)}」.`, 'dim', t); break;
      case 'noheal': line(`${N}: the wound will not close.`, 'dim', t); break;
      case 'sacrifice': line(`<span class="np">${N} gives everything.</span>`, '', t); break;
      case 'note': if (e.what === 'kavacha') line(`${N} sheds the golden armour and turns it into a spear.`, 'np', t); break;
      case 'range': line(`You move to the ${esc(C.RANGE[e.range].n.toLowerCase())} position.`, 'dim', t); break;
      case 'transfer': line(`Mana supply: ${{ low: 'save', normal: 'normal', high: 'full' }[e.mode]}`, 'dim', t); break;
      case 'pump': line('You pour your mana in at once.', 'dim', t); break;
      // C6: lore matchups
      case 'lore': line({ rivals: `<span class="np">${N} and ${NT} recognise each other — old rivals.</span>`, clash: `${N}'s blades meet the treasures of the Gate in mid-air.`,
        npclash: `<span class="np">Two Noble Phantasms collide — ${N} and ${NT} cancel half of each other's force.</span>`, tear: `<span class="np">Ea tears the Reality Marble of ${NT} apart.</span>`,
        avalon: `<span class="good">Avalon — ${N} stands inside the Everdistant Utopia. Nothing reaches her.</span>`, rhoaias: `<span class="good">Rho Aias — seven petals bloom in front of ${N}.</span>` }[e.what] || '', '', t); break;
      // C7: the secrecy of magecraft
      case 'secrecy': line(`<span class="bad">${N}'s Noble Phantasm lit up the city — someone saw it. (secrecy ${e.side === ME ? 'broken by you' : 'broken'})</span>`, '', t); break;
      // C5: the servant judges its master's orders (own servant only) and acts on its own initiative
      case 'trust': if (e.unit === MY0) line(`${N} ${e.v > 0 ? 'trusts you more' : 'trusts you less'} — ${{ flood: 'too many orders at once', guard: 'a timely guard', saved: 'you pulled it out in time', coward: 'it was told to flee a fight it was winning', opening: 'the Noble Phantasm found an opening', dishonour: 'a dishonourable order', react: 'the right call' }[e.why] || e.why}.`, e.v > 0 ? 'good' : 'bad', t); break;
      case 'initiative': if (e.unit === MY0) line(`${N} acts on its own initiative.`, 'dim', t); break;
      case 'end': line(`<span class="np">— Battle over: ${(e.team != null ? e.team === myTeam() : e.winner === ME) ? 'victory' : e.winner ? 'defeat' : 'draw'} —</span>`, '', t); break;
    }
  }
  if (/[?&]live=1/.test(location.search)) { $('setup').classList.add('hidden'); document.body.classList.add('live'); } else drawSetup();
  // for tests and the console: read the state, run ticks without waiting for frames
  window.CombatArena = { kit: { CHANT, drawSetup }, live, solo, feed, state: () => st, run(n) { for (let i = 0; i < n && st && !st.over; i++) { C.step(st); for (const e of st.ev) fx(e); } draw(); return st && st.t; } };
  document.addEventListener('keydown', e => { if (e.key === ' ' && st && !$('battle').classList.contains('hidden') && e.target === document.body) { e.preventDefault(); $('pause').onclick(); } });
})();
