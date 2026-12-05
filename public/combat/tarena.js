// Turn-based arena (C12, dev/coop/TURN_COMBAT.md): the screen for public/combat/turn.js. Both sides choose, then the turn plays out
// step by step (sprites, numbers, the log). The page owns no rules: the panel builds a choice for CombatTurn.choose, and everything
// on screen comes from the state and the events of the last resolve.
//   TurnArena.start(prefs, seed)          a test battle from the arena setup (against the AI)
//   TurnArena.solo(setup, opts)           a battle this page runs by itself (co-op: an NPC pair) · opts: { side, names, limit?, done(summary), close() }
//   TurnArena.live(rec, opts) · feed(rec) a battle the room server runs (PvP): rec = { setup, inputs, dl, t0, off, chosen } from the server;
//                                          opts: { side, names, pick(choice), react(choice, windowId), close() }. This page only sends choices
//                                          and replays the inputs the server resolved (the same turn core, so the same battle).
(function () {
  'use strict';
  const T = window.CombatTurn, H = T.HER.HEROES, CLSN = T.HER.CLS, SK = T.KIT.SKILLS, SPELLS = T.SPELLS, NPK = T.KIT.K;
  const AR = (window.CombatArena && window.CombatArena.kit) || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
  const portrait = (id, cls = '') => `<span class="pf ${cls}" style="--img:url(../assets/portraits/${id}.webp)" aria-hidden="true"><i></i></span>`;
  const npKind = k => ({ unit: 'Anti-Unit', army: 'Anti-Army', fort: 'Anti-Fortress', world: 'Anti-World' }[k] || '');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const CHANT = AR.CHANT || {};

  // ---------------- names and texts ----------------
  const CMD = {
    quick: ['Quick', 'Beats Arts · loses to Buster. The winner of a clash strikes first and 30% harder, the loser last and 30% softer. Every hit fills the gauge the same'],
    arts: ['Arts', 'Beats Buster · loses to Quick. The winner of a clash strikes first and 30% harder, the loser last and 30% softer. Every hit fills the gauge the same'],
    buster: ['Buster', 'Beats Quick · loses to Arts. The winner of a clash strikes first and 30% harder, the loser last and 30% softer. Every hit fills the gauge the same'],
    guard: ['Guard', 'No attack. Hits on your servant are much weaker this turn'],
    np: ['Noble Phantasm', 'Releases the true name. Reveals your servant to everyone on the other side'],
    advance: ['Advance', 'One step closer instead of attacking (Riders: two). A close-combat servant\'s next card lands 20% harder'],
    retreat: ['Retreat', 'One step back instead of attacking'],
    escape: ['Escape', 'From far away: tries to leave the battle (Agility, Luck)'],
  };
  const REACT = {
    block: ['Block', 'Brace for it. The damage is about halved (sure-hit Noble Phantasms: less)'],
    dodge: ['Dodge', 'Agility against agility: can avoid it completely. Wide Noble Phantasms only partly'],
    seal: ['Command Seal: evade', 'One Command Seal pulls your servant out of its path (Anti-World: only partly)'],
    np: ['Answer with your Noble Phantasm', 'The two collide: scale (Anti-World > Fortress > Army > Unit) and current strength decide. Lore rivals meet as equals'],
  };
  const BUFFN = { momentum: ['Momentum', 'up'], atk: ['ATK↑', 'up'], def: ['DEF↑', 'up'], eva: ['Evasion↑', 'up'], evaR: ['Arrow guard', 'up'], crit: ['Crit↑', 'up'], spd: ['Speed↑', 'up'], acc: ['Accuracy↑', 'up'], all: ['All stats↑', 'up'],
    npUp: ['NP↑', 'up'], npFast: ['NP charge↑', 'up'], regen: ['Regen', 'up'], shield: ['Shield', 'up'], endure: ['Guts', 'up'],
    weaken: ['DEF↓', 'dn'], weakenAtk: ['ATK↓', 'dn'], blind: ['Sight↓', 'dn'], expose: ['Exposed', 'dn'], poison: ['Poison', 'dn'], stun: ['Bound', 'dn'], noheal: ['No healing', 'dn'],
    rune: ['Rune Ward', 'up'], foresee: ['Foresight', 'up'], confuse: ['Suggested', 'dn'], pin: ['Pinned', 'dn'], agiDown: ['AGI↓', 'dn'] };
  const DISTN = { close: 'Close', mid: 'Mid range', far: 'Far' };
  const POS = { close: [41, 59], mid: [27, 73], far: [12, 88] };

  // ---------------- state of the page ----------------
  let st = null, ME = 'a', FOE = 'b', MODE = null, pick = {}, playing = false, speed = 1, skip = false, disp = null, endShown = false, tIv = 0, deadline = 0;
  const SPR = {};
  const U = uid => st.units.find(u => u.uid === uid);
  const side = id => st.sides.find(s => s.id === id);
  const sv = id => st.units.find(u => u.side === id && u.type === 'sv');
  const ms = id => st.units.find(u => u.side === id && u.type === 'ms');
  const myTeam = () => side(ME).team;
  const foes = () => st.sides.filter(s => s.team !== myTeam());
  const SPEC = () => !!(MODE && MODE.spec);   // watching a battle of other masters: both sides are strangers
  const know = sid => SPEC() ? ((MODE.know || {})[sid] || 0) : sid === ME ? 100 : ((disp ? disp.know : side(ME).know)[sid] || 0);
  const dist = (a, b) => (disp ? disp.dist : st.dist)[a < b ? a + '|' + b : b + '|' + a] || 'mid';
  const foeMs = sid => (MODE && MODE.names && MODE.names[sid]) || 'the enemy master';
  // a servant's name as this side knows it
  function svName(u) {
    if (!u) return '?';
    if (!SPEC() && u.side === ME) return u.name;
    if (!SPEC() && u.team === myTeam()) return u.name;
    const k = know(u.side);
    if (SPEC()) return k >= T.KNOW.name ? u.name : `${foeMs(u.side)}'s ${k >= T.KNOW.cls ? (CLSN[u.cls] || u.cls) : 'servant'}`;   // watching: named after its master
    return k >= T.KNOW.name ? u.name : k >= T.KNOW.cls ? 'the enemy ' + (CLSN[u.cls] || u.cls) : 'the enemy servant';
  }
  const N = uid => { const u = uid && U(uid); if (!u) return '?'; return u.type === 'ms' ? (u.side === ME && !SPEC() ? 'you' : foeMs(u.side)) : svName(u); };
  const NC = uid => cap(N(uid));
  const mine = uid => { const u = uid && U(uid); return !SPEC() && !!u && u.team === myTeam(); };
  const npName = (uid, n) => SPEC() && know((U(uid) || {}).side) < T.KNOW.name ? 'a Noble Phantasm' : '「' + n + '」';   // a spectator sees the name only if it knows the servant

  // ---------------- opening a battle ----------------
  function start(S, seedStr) {
    const seed = parseInt(String(seedStr || '').trim(), 10) || (Date.now() % 2147483647);
    const k = +S.intel || 0;
    const setup = { seed, day: S.day, sides: [
      { id: 'a', human: true, know: { b: k }, master: { name: 'You', circuits: S.circ, magic: S.magic }, servants: [{ hero: S.a, trust: S.trust }] },
      { id: 'b', human: false, know: { a: k }, master: { name: 'Enemy master', circuits: 50, magic: ['reinforce', 'heal', 'gandr'] }, servants: [{ hero: S.b }] } ] };
    open(setup, { test: 1, side: 'a', limit: +S.turnSec || 0, seed, prefs: S, note: `Seed ${seed} · ${S.day ? 'day' : 'night'} · intel on the enemy ${k}%` });
  }
  function solo(setup, opts) {
    try { open(setup, { ...opts, side: opts.side || 'a' }); return true; }
    catch (err) { try { opts.done && opts.done({ error: String((err && err.message) || err) }); } catch (e) {} return false; }
  }
  function open(setup, mode) {
    stop(); MODE = mode; ME = mode.side; st = T.create(setup);
    FOE = (foes()[0] || {}).id;
    pick = {}; playing = false; skip = false; disp = null; endShown = false; speed = 1;
    for (const k of Object.keys(SPR)) delete SPR[k];
    $('setup').classList.add('hidden'); $('battle').classList.add('hidden'); $('tbattle').classList.remove('hidden');
    $('end').classList.add('hidden'); $('win').classList.add('hidden');
    { let seen = true; try { seen = localStorage.getItem('cupnight.tguide.v1') === '1'; } catch (e) {} $('tGuide').classList.toggle('hidden', seen || !!mode.spec || !!mode.replay); }   // the first battle shows how it works
    $('tLog').innerHTML = ''; $('tSpd').textContent = '×1';
    $('tBack').classList.toggle('hidden', !mode.test); $('tLiveBack').classList.add('hidden');
    const L = $('tLane'); L.classList.toggle('day', !!st.day); L.querySelectorAll('.tok,.fx,.banner').forEach(x => x.remove());
    for (const u of st.units) {
      const foe = u.team !== myTeam(), d = document.createElement('div');
      d.className = 'tok ' + u.type + (foe ? ' foe' : ''); d.id = 'tt-' + u.uid.replace(':', '_');
      d.innerHTML = u.type === 'sv' ? portrait(u.hero, foe ? 'foe' : '') : `<b></b><small>${esc(u.side === ME && !SPEC() ? 'You' : cap(foeMs(u.side)))}</small>`;
      L.appendChild(d);
      if (u.type === 'sv' && window.CombatSprites) window.CombatSprites.mount(d, u.hero, { scale: 0.5, ground: 150, flip: foe }).then(sp => { if (sp && d.isConnected) { SPR[u.uid] = sp; d.classList.add('has-spr'); } });
    }
    if (mode.note) line(`<span class="dim">${esc(mode.note)}</span>`);
    const T0 = (T.CORE.TERRAIN || {})[st.env.terrain];
    if (T0 && !mode.test) line(`<span class="dim">Battlefield: ${esc(T0.n || st.env.terrain)} · ${st.day ? 'day' : 'night'}${T0.civ ? ' · civilians nearby — a wide Noble Phantasm here breaks the secrecy of magecraft' : ''}</span>`);
    line(SPEC() ? `<span class="np">You are watching ${esc(foeMs(ME))} and ${esc(foeMs(FOE))} fight. Neither servant is known to you.</span>`
      : `<span class="np">${esc(sv(ME).name)} faces ${esc(svName(sv(FOE)))} — the fight for the Grail begins.</span>`);
    for (const e of st.log) logEv(e);
    buildCmd(); draw(); turnOpen();
  }
  function stop() { clearInterval(tIv); tIv = 0; }

  // ---------------- choosing ----------------
  function turnOpen() {
    if (st.over) return endScreen();
    pick = {}; stop();
    if (MODE.live) { tIv = setInterval(liveTick, 250); liveTick(); draw(); return; }
    if (!sv(ME) || !sv(ME).alive || sv(ME).gone) { go(); return; }   // nothing to choose: the turn runs on its own
    if (MODE.limit) { deadline = Date.now() + MODE.limit * 1000; tIv = setInterval(tick, 200); }
    draw();
  }
  // ---- live (PvP): the server's clock and its inputs
  const srvNow = () => Date.now() + ((MODE.rec && MODE.rec.off) || 0);
  function liveTick() {
    const r = MODE.rec; if (!r) return;
    const total = (st.phase === 'window' ? 10 : 15) * 1000, left = Math.max(0, Math.min(total, r.dl - srvNow())), wait0 = r.t0 - srvNow();
    $('tTimer').firstElementChild.style.width = (left / total * 100) + '%';
    $('tTime').textContent = wait0 > 0 ? `starting in ${Math.ceil(wait0 / 1000)} s` : left ? Math.ceil(left / 1000) + ' s' : 'time is up';
    const c = $('winCnt'), b = $('winBar'); if (c && st.win) { c.textContent = Math.ceil(left / 1000) + ' s'; if (b) b.style.width = (left / total * 100) + '%'; }
    if (wait0 > 0 || (wait0 > -400 && MODE.wasWaiting)) { MODE.wasWaiting = wait0 > 0; draw(); }
  }
  function live(rec, opts) {
    open(rec.setup, { live: 1, side: opts.side || 'a', names: opts.names, pickFn: opts.pick, castFn: opts.cast, reactFn: opts.react, close: opts.close, rec, ap: 0, wasWaiting: 1 });
    pump();
  }
  // Watching a battle of other masters (co-op): the same replay, no choices. opts: { names, famLv, scout() → { side: what I know } | null, close() }
  function watch(rec, opts) {
    const first = (rec.setup.sides[0] || {}).id || 'a';
    open(rec.setup, { live: 1, spec: 1, side: first, names: opts.names, close: opts.close, rec, ap: 0, wasWaiting: 1, know: {}, famLv: opts.famLv | 0, scoutFn: opts.scout, replay: !!opts.replay });   // replay: a finished fight, played turn by turn
    pump();
  }
  function scout() {
    if (!SPEC() || MODE.scouted || !MODE.scoutFn) return;
    MODE.scouted = 1; let r = null; try { r = MODE.scoutFn(); } catch (e) {}
    if (!r) { line('<span class="dim">Your familiar could not get close.</span>'); draw(); return; }
    for (const [sid, v] of Object.entries(r)) MODE.know[sid] = Math.max(MODE.know[sid] || 0, v | 0);
    line(`<span class="good">Your familiar watches from the shadows — ${st.sides.map(sd => `${esc(foeMs(sd.id))}'s servant: intel ${know(sd.id)}%`).join(' · ')}.</span>`);
    for (const sd of st.sides) { const u = sv(sd.id); if (u && know(sd.id) >= T.KNOW.name) line(`You know who it is: <b>${esc(u.name)}</b>.`); else if (u && know(sd.id) >= T.KNOW.cls) line(`You recognise a class: <b>${esc(CLSN[u.cls] || u.cls)}</b>.`); }
    draw();
  }
  function feed(rec) { if (!MODE || !MODE.live) return; MODE.rec = rec; pump(); draw(); }
  // Replays the inputs the server sent, one resolved step at a time (a page that joins late catches up without the show)
  async function pump() {
    if (!MODE.live || MODE.pumping) return; MODE.pumping = true;
    try {
      for (let g = 0; g < 500; g++) {
        const ins = MODE.rec.inputs || []; if (MODE.ap >= ins.length) break;
        const x = ins[MODE.ap++];
        if (x[1] === 'c') { T.choose(st, x[2], x[3]); continue; }
        if (x[1] === 's') {   // a spell cast at once (mine or theirs): it shows right away
          if (st.phase !== 'choose' || !x[3]) continue;
          const quiet = ins.slice(MODE.ap).some(y => y[1] === 'done');
          if (x[2] === ME) MODE.castSent = 0;
          playing = true; disp = snapshot(); draw();
          if (T.cast(st, x[2], x[3].spell, x[3].tgt)) await play(st.ev, quiet);
          playing = false; disp = null; skip = false; draw();
          continue;
        }
        if (x[1] === 'r') { if (st.win && st.win.id === x[4]) T.react(st, x[2], x[3]); continue; }
        if (x[1] !== 'done') continue;
        const quiet = !MODE.replay && ins.slice(MODE.ap).some(y => y[1] === 'done');   // more steps already waiting: catch up without the show (a replay shows every step)
        $('win').classList.add('hidden'); stop();
        playing = true; disp = snapshot(); draw();
        T.resolve(st);
        await play(st.ev, quiet);
        playing = false; disp = null; skip = false;
      }
    } finally { MODE.pumping = false; }
    if (!st) return;
    draw();
    if (st.over) return endScreen();
    if (st.phase === 'window' && st.win && st.win.sides.includes(ME) && !SPEC()) { if (MODE.winShown !== st.win.id) { MODE.winShown = st.win.id; openWin(); } }
    else if (st.phase === 'window') { stop(); tIv = setInterval(liveTick, 250); draw(); }
    else if (MODE.turnShown !== st.t) { MODE.turnShown = st.t; turnOpen(); }
  }
  function tick() {
    const left = Math.max(0, deadline - Date.now());
    $('tTimer').firstElementChild.style.width = (left / (MODE.limit * 1000) * 100) + '%';
    $('tTime').textContent = Math.ceil(left / 1000) + ' s';
    if (!left) { stop(); if (st.win) winAuto(); else go(true); }
  }
  // a spell: cast at once, before the turn ends (PvP: through the server, which sends it back to every page)
  async function castNow(k) {
    if (playing || st.over || st.phase !== 'choose') return;
    if (MODE.live) { if (MODE.castSent === st.t) return; MODE.castSent = st.t; try { MODE.castFn(k, FOE); } catch (e) {} draw(); return; }
    playing = true; disp = snapshot(); draw();
    if (T.cast(st, ME, k, FOE)) await play(st.ev);
    playing = false; disp = null; skip = false; draw();
    if (st.over) endScreen();   // the spell itself ended the battle (a finishing Gandr): the end screen, as after a turn
  }
  // the turn: send the choice, resolve, play it
  async function go(timeout) {
    if (playing || st.over) return;
    if (MODE.live) {   // PvP: the choice goes to the server; the turn resolves when everyone has chosen (or the time is up)
      if (MODE.sent === st.t) return;
      const p = { ...pick }; if (!p.tgt) p.tgt = FOE; if (!p.cmd) p.cmd = 'guard';
      MODE.sent = st.t; try { MODE.pickFn(p); } catch (e) {}
      draw(); return;
    }
    stop();
    const p = { ...pick };
    if (!p.tgt) p.tgt = FOE;
    if (p.cmd || p.skill || p.master || !timeout) { if (!p.cmd) p.cmd = 'guard'; T.choose(st, ME, p); }   // End the turn with nothing chosen: Guard
    else if (timeout) line('<span class="dim">Time is up — your servant decides for itself.</span>');
    await run();
  }
  async function run() {
    playing = true; disp = snapshot(); draw();
    const r = T.resolve(st);
    await play(st.ev);
    if (r === 'window' && st.win && st.win.sides.includes(ME)) { disp = null; draw(); openWin(); return; }
    if (r === 'window') { await run(); return; }   // only the AI reacts: carry on
    playing = false; disp = null; skip = false; draw();
    if (st.over) endScreen(); else turnOpen();
  }
  // what the screen shows while a turn plays out: the values from before it, changed event by event
  function snapshot() {
    return { u: Object.fromEntries(st.units.map(u => [u.uid, { hp: u.hp, gauge: u.gauge || 0, alive: u.alive, gone: u.gone }])),
      know: { ...side(ME).know }, dist: { ...st.dist } };
  }
  const D = uid => disp && disp.u[uid];

  // ---------------- playing the events ----------------
  const DELAY = { chosen: 900, hit: 650, rps: 700, ability: 600, kill: 800, qclash: 900, miss: 450, dodge: 500, np_start: 1100, np: 2500, clash: 2600, np_hit: 800, move: 550, skill: 550, spell: 650, seal: 700, decoy: 600, parry: 600, bond: 1100, pinned: 500, rune: 500, foresee: 500, confused: 600,
    down: 800, master_down: 800, revive: 800, endure: 600, leak: 700, reveal: 700, escape: 700, escape_fail: 500, react_res: 500, deathblow: 900, cover: 450, poison: 350, bound: 400, resist: 400 };
  async function play(evs, quiet) {
    for (const e of evs) {
      track(e); apply(e); if (!quiet) try { fx(e); } catch (err) { console.warn('turn fx', err); }
      logEv(e); if (quiet) continue; draw();
      const ms0 = DELAY[e.e] || 0;
      if (ms0 && !skip) await wait(ms0 / speed);
    }
  }
  function apply(e) {
    if (!disp) return;
    const t = D(e.tgt), u = D(e.unit);
    if ((e.e === 'hit' || e.e === 'np_hit') && t) t.hp -= e.v || 0;
    if (e.e === 'spell' && e.v && t && !['alchemy', 'aegis', 'transfer'].includes(e.spell)) { if (e.spell === 'heal') t.hp = Math.min(U(e.tgt).hpMax, t.hp + e.v); else t.hp -= e.v; }
    if (e.e === 'spell' && e.heal) { const o = D(U(e.unit).side + ':0'); if (o) o.hp = Math.min(U(U(e.unit).side + ':0').hpMax, o.hp + e.heal); }   // Life Drain
    if (e.e === 'poison' && u) u.hp -= e.v;
    if (e.e === 'kill' && e.v) { const x = D(e.ok ? e.tgt : e.cover); if (x) x.hp -= e.v; }
    if (e.e === 'ability' && e.k === 'avenger' && e.v && t) t.hp -= e.v;
    if (e.e === 'ability' && e.k === 'moon' && e.v && t && u) { t.gauge -= e.v; u.gauge += e.v; }
    if ((e.e === 'down' || e.e === 'master_down' || e.e === 'fade') && u) { u.hp = 0; u.alive = false; }
    if ((e.e === 'endure' || (e.e === 'bond' && e.k === 'forYou')) && u) u.hp = 1;
    if (e.e === 'revive' && u) u.hp = Math.round(U(e.unit).hpMax * 0.5);
    if (e.e === 'escape' && u) u.gone = true;
    if ((e.e === 'np' || (e.e === 'clash')) && u) u.gauge = 0;
    if (e.e === 'clash' && D(e.by)) D(e.by).gauge = 0;
    if (e.e === 'move' && e.tgt) { const a = U(e.unit).side, b = U(e.tgt).side; disp.dist[a < b ? a + '|' + b : b + '|' + a] = e.dist; }
    if ((e.e === 'leak') && e.side === ME) disp.know[U(e.unit).side] = e.now;
    if (e.e === 'reveal' && e.side === ME) disp.know[U(e.unit).side] = 100;
  }
  function sprite(uid, a) { const s = SPR[uid]; if (s) s.play(a); }
  function fx(e) {
    if (e.e === 'chosen') { const a = e.picks[ME], b = e.picks[FOE]; if (a && b) banner(`${CMD[a.cmd] ? CMD[a.cmd][0] : '—'}  ×  ${CMD[b.cmd] ? CMD[b.cmd][0] : '—'}`); }
    else if (e.e === 'hit') { sprite(e.unit, 'attack'); const t = U(e.tgt); if (t && t.type === 'sv' && e.v) sprite(e.tgt, e.guard ? 'guard' : 'hit'); floater(e.tgt, e.v + (e.crit ? '!' : ''), e.crit ? 'crit' : ''); }
    else if (e.e === 'qclash') { sprite(e.unit, 'attack'); sprite(e.tgt, 'attack'); banner('Clash!'); }
    else if (e.e === 'miss') floater(e.tgt || e.unit, e.why === 'reach' ? 'out of reach' : e.why === 'hidden' ? 'hidden' : 'miss', 'miss');
    else if (e.e === 'rps' && mine(e.unit)) banner(`${CMD[e.card][0]} × ${CMD[e.vs][0]} — ${e.res === 'win' ? 'you win the clash' : e.res === 'lose' ? 'you lose the clash' : 'draw'}`);
    else if (e.e === 'ability') floater(e.unit, e.n, 'heal');
    else if (e.e === 'kill') floater(e.ok ? e.tgt : e.cover || e.tgt, e.v ? String(e.v) : 'blocked', e.ok ? 'crit' : 'miss');
    else if (e.e === 'dodge') { sprite(e.unit, 'dodge'); floater(e.unit, 'dodged', 'miss'); }
    else if (e.e === 'np_start') { sprite(e.unit, 'ultimate'); U(e.unit) && tok(e.unit).classList.add('charging'); }
    else if (e.e === 'marble') banner(`Reality Marble — ${e.n}`);
    else if (e.e === 'marble_end' && e.how === 'broken') banner(`${e.n} shatters`);
    else if (e.e === 'np') { sprite(e.unit, 'ultimate'); if (npName(e.unit, e.n)[0] === '「') cutIn(e.unit, e.n, e.kind); banner(npName(e.unit, e.n)); }
    else if (e.e === 'clash') { sprite(e.unit, 'ultimate'); if (npName(e.unit, e.n)[0] === '「') cutIn(e.unit, e.n, e.kind, 'The answer · '); }
    else if (e.e === 'np_hit') { const t = U(e.tgt); if (t && t.type === 'sv') sprite(e.tgt, e.re === 'block' ? 'guard' : 'hit'); floater(e.tgt, e.v, 'big'); }
    else if (e.e === 'react_res' && e.choice === 'block') sprite(e.unit, 'guard');
    else if (e.e === 'down' || e.e === 'fade' || e.e === 'deathblow') sprite(e.unit, 'down');
    else if (e.e === 'revive') sprite(e.unit, 'idle_force');
    else if (e.e === 'spell') { const sd = (U(e.unit) || {}).side; if (sd && (sd !== ME || SPEC())) banner(`✦ ${cap(foeMs(sd))} casts ${e.n}`, 'cast');
      if (e.v && !['alchemy', 'aegis', 'transfer'].includes(e.spell)) floater(e.tgt, (e.spell === 'heal' ? '+' : '') + e.v, e.spell === 'heal' ? 'heal' : ''); else floater(e.tgt, e.ok ? e.n : 'resisted', e.ok ? 'heal' : 'miss'); }
    else if (e.e === 'decoy') floater(e.unit, 'a doll', 'miss');
    else if (e.e === 'bond') { floater(e.unit, e.n, 'heal'); if (mine(e.unit)) banner(e.n); }
    else if (e.e === 'parry') floater(e.unit, 'parried', 'miss');
    else if (e.e === 'pinned') floater(e.unit, 'pinned', 'miss');
    else if (e.e === 'rune' || e.e === 'foresee') floater(e.unit, e.e === 'rune' ? 'Rune Ward' : 'Foresight', 'heal');
    else if (e.e === 'poison') floater(e.unit, e.v, '');
    else if (e.e === 'skill') floater(e.unit, e.n, 'heal');
    if (e.e === 'np' || e.e === 'clash' || e.e === 'turn') document.querySelectorAll('#tLane .tok.charging').forEach(x => x.classList.remove('charging'));
  }
  const tok = uid => $('tt-' + uid.replace(':', '_'));
  function cutIn(uid, n, kind, pre) {
    const u = U(uid); if (!u) return;
    document.querySelectorAll('.cutin').forEach(x => x.remove());
    const d = document.createElement('div'); d.className = 'cutin' + (u.team !== myTeam() ? ' foe' : ''); d.setAttribute('aria-hidden', 'true');
    const say = CHANT[u.hero];
    d.innerHTML = portrait(u.hero) + (say ? `<div class="say">“${esc(say)}”</div>` : '') + `<div class="np">「${esc(n)}」</div><div class="rk">${pre || ''}${esc(u.np.rank || '')} · ${esc(npKind(kind))} · ${esc(u.name)}</div>`;
    document.body.appendChild(d); setTimeout(() => d.remove(), 2500 / Math.max(1, speed));
  }
  function xOf(uid) {
    const u = U(uid); if (!u) return 50;
    const p = POS[dist(ME, FOE)] || POS.mid;
    const base = u.side === ME ? p[0] : u.team === myTeam() ? p[0] - 6 : p[1];
    return u.type === 'ms' ? base + (u.side === ME ? -9 : 9) : base;
  }
  const LANE_PAD = 64, laneX = x => `calc(${LANE_PAD}px + (100% - ${2 * LANE_PAD}px) * ${Math.max(0, Math.min(100, x)) / 100})`;
  function floater(uid, text, cls) {
    const u = uid && U(uid); if (!u) return;
    const d = document.createElement('div'); d.className = 'fx ' + (cls || ''); d.textContent = text;
    d.style.left = laneX(xOf(uid)); d.style.top = (u.type === 'ms' ? 92 : 18 + Math.random() * 14) + 'px';
    $('tLane').appendChild(d); setTimeout(() => d.remove(), 1000);
  }
  function banner(text, cls) { const d = document.createElement('div'); d.className = 'banner' + (cls ? ' ' + cls : ''); d.textContent = text; $('tLane').appendChild(d); setTimeout(() => d.remove(), 1800); }
  // what the screen remembers of the battle so far: the cards each side has played (shown once a turn resolves) and the spells cast this turn
  function track(e) {
    const H = MODE.hist || (MODE.hist = {}), C = MODE.cast || (MODE.cast = {});
    if (e.e === 'chosen' && e.picks) for (const [sd, p] of Object.entries(e.picks)) if (p && p.cmd) (H[sd] = H[sd] || []).push(p.cmd);
    if (e.e === 'spell') { const sd = (U(e.unit) || {}).side; if (sd) C[sd] = { t: st.t, n: e.n }; }
  }
  const castNowOf = sd => { const c = (MODE.cast || {})[sd]; return c && c.t === st.t && st.phase === 'choose' && !st.over ? c.n : ''; };
  const LOSES = k => Object.keys(T.BEATS).find(x => T.BEATS[x] === k);

  // ---------------- the command panel ----------------
  function buildCmd() {
    if (SPEC()) {   // a spectator: no choices; a master with a familiar may send it once
      $('tCmd').innerHTML = `<div class="grp"><h3>WATCHING <span class="dim">— you are not in this battle</span></h3>
        <div class="hint">${MODE.replay ? 'A replay of a fight between two other pairs, as the familiars of the overseer saw it.' : 'Both servants are strangers to you. What you see here stays here, unless your familiar watches.'}</div>
        <div class="bts" id="tSpec">${MODE.replay ? '' : MODE.famLv ? `<button class="btn" id="tScout" title="Once a battle: your familiar watches both servants — you learn a little about each">Send your familiar<small>once · familiar magecraft lv ${MODE.famLv}</small></button>` : '<span class="dim">Without familiar magecraft you can only watch.</span>'}</div></div>
        <div class="tsum" id="tSum"></div>`;
      if ($('tScout')) $('tScout').onclick = scout;
      return;
    }
    const u = sv(ME), m = ms(ME);
    const btn = (attr, k, name, sub, title, cls = '') => `<button class="btn ${cls}" ${attr}="${k}" title="${esc(title || '')}">${esc(name)}${sub ? `<small>${sub}</small>` : ''}</button>`;
    $('tCmd').innerHTML = `
      <div class="grp"><h3>COMMAND <span class="dim">— one per turn</span></h3><div class="bts" id="tCards">
        ${['quick', 'arts', 'buster', 'guard'].map(k => btn('data-c', k, CMD[k][0], T.BEATS[k] ? `beats ${CMD[T.BEATS[k]][0]} · loses to ${CMD[LOSES(k)][0]}` : 'halves the damage', CMD[k][1], 'card ' + k)).join('')}
        <button class="btn np card" data-c="np" title="${esc(T.npInfo(u.np, u.hero))}">「${esc(u.np.name)}」<small id="tGauge"></small><small class="npdo">${esc(T.npInfo(u.np, u.hero, 1))}</small></button></div>
        <div class="hint" id="tReach"></div><div class="hint read" id="tRead"></div></div>
      <div class="grp"><h3>MOVE <span class="dim">— instead of attacking</span></h3><div class="bts" id="tMoves">${['advance', 'retreat', 'escape'].map(k => btn('data-c', k, CMD[k][0], '', CMD[k][1])).join('')}</div></div>
      <div class="grp" id="tTgtG"><h3>TARGET</h3><div class="bts" id="tTgt"></div></div>
      <div class="grp"><h3>SERVANT SKILL <span class="dim">— optional, one</span></h3><div class="bts" id="tSkills">${u.sk.map(k => btn('data-s', k, SK[k].n, '', '')).join('') || '<span class="dim">No skills</span>'}</div><div class="hint" id="tSkInfo"></div></div>
      <div class="grp" id="tAbG"><h3>CLASS ABILITY <span class="dim" id="tAbSt"></span></h3><div class="bts" id="tAb"></div><div class="hint" id="tAbInfo"></div></div>
      <div class="grp"><h3>MAGECRAFT <span class="dim">— cast at once, one a turn</span></h3><div class="bts" id="tSpells">${m.magic.map(k => btn('data-sp', k, SPELLS[k].n, `mana ${SPELLS[k].mp}`, SPELLS[k].info)).join('') || '<span class="dim">No magecraft learned</span>'}</div><div class="hint" id="tSpInfo"></div></div>
      <div class="grp"><h3>MASTER ACTION <span class="dim">— optional, one</span> <span class="seals" id="tSeals"></span></h3><div class="bts" id="tMaster">
        ${m.kill ? btn('data-m', 'kill:' + m.kill.k, T.KILL[m.kill.k].n, '', T.KILL[m.kill.k].info, 'kill') : ''}
        ${Object.entries(T.SEALS).map(([k, s]) => btn('data-m', 'seal:' + k, s.n, 'Command Seal', s.info, 'seal')).join('')}
        ${btn('data-m', 'talk:x', 'Talk', '', 'Call across the field to stop the fight. An NPC pair listens or not (your servant’s trust and bond, and how the fight goes); another master gets your offer and may accept it next turn.', 'talk')}
        ${btn('data-m', 'truce:x', 'Accept the truce', 'they asked', 'The other master asked to stop the fight. Accept, and both of you walk away from it.', 'truce')}</div></div>
      <div class="tsum" id="tSum"></div>
      <div class="row" style="justify-content:flex-end"><button class="go tgo" id="tGo">End the turn</button></div>`;
    $('tCards').onclick = $('tMoves').onclick = e => { const b = e.target.closest('[data-c]'); if (!b || b.disabled) return; pick.cmd = pick.cmd === b.dataset.c ? undefined : b.dataset.c; draw(); };
    $('tSkills').onclick = e => { const b = e.target.closest('[data-s]'); if (!b || b.disabled) return; pick.skill = pick.skill === b.dataset.s ? undefined : b.dataset.s; draw(); };
    $('tSpells').onclick = e => { const b = e.target.closest('[data-sp]'); if (!b || b.disabled) return; castNow(b.dataset.sp); };
    $('tMaster').onclick = e => { const b = e.target.closest('[data-m]'); if (!b || b.disabled) return;
      const [k, v] = b.dataset.m.split(':'), solo = ['kill', 'talk', 'truce'].includes(k), same = pick.master && (solo ? pick.master.k === k : (pick.master.spell || pick.master.seal) === v);
      pick.master = same ? undefined : solo ? { k } : { k, seal: v };
      if (pick.cmd === 'np' && !npReady()) pick.cmd = undefined;
      draw(); };
    $('tTgt').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; const [s] = b.dataset.t.split(':'); FOE = s; pick.tgt = s; draw(); };
    $('tAb').onclick = e => { const b = e.target.closest('[data-ab],[data-alt]'); if (!b || b.disabled) return;
      if (b.dataset.ab) pick.ab = pick.ab ? undefined : 1; else pick.alt = pick.alt === b.dataset.alt ? undefined : b.dataset.alt;
      if (!pick.ab) pick.alt = undefined; draw(); };
    $('tGo').onclick = () => go();
  }
  const npReady = () => { const o = T.options(st, ME), c = o.cmds.find(x => x.k === 'np'); return (c && c.ok) || (pick.master && pick.master.seal === 'np'); };
  function drawCmd() {
    if (SPEC()) { const b = $('tScout'); if (b) { b.disabled = !!MODE.scouted || !!st.over; if (MODE.scouted) b.querySelector('small').textContent = 'sent'; }
      $('tSum').innerHTML = `<span class="dim">${st.over ? 'The battle is over.' : playing ? 'The turn is playing out…' : MODE.replay ? 'Next turn…' : (MODE.rec && MODE.rec.chosen || []).length ? 'A master has chosen…' : 'The masters are choosing…'}</span>`; return; }
    const u = sv(ME), m = ms(ME), o = T.options(st, ME), sent = !!MODE.live && MODE.sent === st.t, early = !!MODE.live && MODE.rec && MODE.rec.t0 > srvNow();
    const lock = playing || !!st.over || !u.alive || u.gone || sent || early || st.phase !== 'choose';
    const tg = $('tTgt'), fs = foes();
    tg.innerHTML = fs.map(s => { const x = sv(s.id);   // masters are reached only by a class ability (Assassin) or a master art
      return `<button class="btn" data-t="${s.id}:sv" aria-pressed="${FOE === s.id}" ${x && x.alive && !x.gone ? '' : 'disabled'}>${esc(cap(svName(x)))}</button>`; }).join('');
    document.querySelectorAll('#tCards [data-c], #tMoves [data-c]').forEach(b => {
      const c = o.cmds.find(x => x.k === b.dataset.c) || {}, ok = b.dataset.c === 'np' ? npReady() : c.ok;
      b.disabled = lock || !ok; b.setAttribute('aria-pressed', pick.cmd === b.dataset.c);
      b.title = (CMD[b.dataset.c] || [])[1] + (c.why && !ok ? ' — ' + c.why : '');
    });
    $('tGauge').textContent = `${npKind(u.np.k)} · gauge ${Math.floor(D(u.uid) ? D(u.uid).gauge : u.gauge)}%`;
    $('tCards').querySelector('[data-c=np]').classList.toggle('ready', npReady() && !lock);
    { const fh = (MODE.hist || {})[FOE] || [], mh = (MODE.hist || {})[ME] || [], last = fh[fh.length - 1], mine = mh[mh.length - 1], nm = k => CMD[k] ? CMD[k][0] : '—';
      let r = fh.length ? `Their cards so far: ${['quick', 'arts', 'buster'].map(k => `${nm(k)} ${fh.filter(x => x === k).length}`).join(' · ')} · last turn: <b>${nm(last)}</b>.` : 'They have not shown a card yet.';
      if (pick.cmd && T.BEATS[pick.cmd] && T.BEATS[last]) r += T.BEATS[pick.cmd] === last ? ` <span class="w">Your ${nm(pick.cmd)} wins if they repeat it.</span>` : T.BEATS[last] === pick.cmd ? ` <span class="l">Your ${nm(pick.cmd)} loses if they repeat it.</span>` : '';
      if (T.BEATS[mine]) r += ` <span class="dim">Servants often answer the card you played last (${nm(mine)}) with ${nm(LOSES(mine))}${pick.cmd === T.BEATS[LOSES(mine)] ? ' — your ' + nm(pick.cmd) + ' would catch that' : pick.cmd === mine ? ' — playing it again is a risk' : ''}.</span>`;
      { const fu = sv(FOE), k = fu ? know(FOE) : 0, hb = fu && T.habitOf ? T.habitOf(st, FOE) : null;   // its habits, as far as you know the servant
        if (hb && k >= T.KNOW.cls) { const lean = (T.HABIT[fu.cls] && Object.entries(T.HABIT[fu.cls]).sort((a, b) => b[1] - a[1])[0]) || null;
          if (lean && lean[1] > 1) r += ` <span class="dim">${esc(CLSN[fu.cls] || fu.cls)}s lean to ${nm(lean[0])}.</span>`;
          if (k >= T.KNOW.name) r += ` <span class="dim">${esc(fu.name)} favours ${nm(hb.fav)}.</span>`; } }
      setHTML($('tRead'), r); }
    const d = dist(ME, FOE);
    $('tReach').textContent = u.ranged ? (d === 'close' ? 'Pressed close — a ranged servant hits a little weaker here.' : '') : d !== 'close' ? `${DISTN[d]} — out of reach for ${esc(u.name)}: advance before attacking.` : '';
    document.querySelectorAll('#tSkills [data-s]').forEach(b => { const s = o.skills.find(x => x.k === b.dataset.s) || {}, S = SK[b.dataset.s];
      b.disabled = lock || !s.ok; b.setAttribute('aria-pressed', pick.skill === b.dataset.s);
      b.innerHTML = `${esc(S.n)}<small>${s.ok ? 'mana ' + S.sm : esc(s.why || '')}</small>`; b.title = T.skillText(b.dataset.s) + ' — ' + String(S.info || '').replace(/\s*\(\d+ s\)/g, '').split('. ')[0];
      b.onmouseenter = b.onfocus = () => { $('tSkInfo').textContent = `${S.n}: ${T.skillText(b.dataset.s)}`; }; });
    { const k = pick.skill || (u.sk || [])[0]; $('tSkInfo').textContent = k && SK[k] ? `${SK[k].n}: ${T.skillText(k)}` : ''; }
    // the class ability: a button that rides on a card (Charge · Parting shot · Barrier · Strike the master · Split self), or a passive's state
    { const A = o.ab, g = $('tAbG'); g.hidden = !A;
      if (A) { const pc = A.chance && A.chance[FOE] != null ? Math.round(A.chance[FOE] * 100) : null;
        $('tAbSt').textContent = A.act ? '' : '— passive';
        $('tAb').innerHTML = A.act ? `<button class="btn" data-ab="1" aria-pressed="${!!pick.ab}" ${lock || !A.ok ? 'disabled' : ''}>${esc(A.n)}<small>${A.ok ? (pc != null ? pc + '% to reach the master' : 'ready') : esc(A.why)}</small></button>`
          + (A.k === 'ego' && pick.ab ? ['quick', 'arts', 'buster'].filter(c => c !== pick.cmd).map(c => `<button class="btn" data-alt="${c}" aria-pressed="${pick.alt === c}" ${lock ? 'disabled' : ''}>2nd: ${esc(CMD[c][0])}</button>`).join('') : '')
          : `<span class="dim">${esc(A.n)} — ${A.ok ? 'ready' : esc(A.why)}</span>`;
        $('tAbInfo').textContent = A.info + (A.act && pick.ab && !T.BEATS[pick.cmd] ? ' — choose Quick, Arts or Buster to go with it.' : '') + (A.k === 'shadow' && pc != null ? ` (your agility and luck against theirs: ${pc}%)` : ''); } }
    // magecraft: cast at once (the level makes it stronger; once-a-battle spells and face-to-face ones say so)
    { const cp = !!MODE.live && MODE.castSent === st.t;
      document.querySelectorAll('#tSpells [data-sp]').forEach(b => { const x = o.magic.find(y => y.k === b.dataset.sp) || {}, S = SPELLS[b.dataset.sp];
        b.disabled = lock || cp || !x.ok;
        b.innerHTML = `${esc(S.n)}<small>${x.ok ? `mana ${x.mp} · lv ${x.lv}` : esc(cp ? 'casting…' : x.why || 'You are down')}</small>`;
        b.onmouseenter = b.onfocus = () => { $('tSpInfo').textContent = `${S.n} (level ${x.lv || 1}): ${S.info}`; }; });
      const pas = Object.entries(m.pas || {}).map(([k, lv]) => `${T.PASSIVE[k].n} ${lv}: ${T.PASSIVE[k].info}`);
      if (!$('tSpInfo').textContent) $('tSpInfo').textContent = pas.length ? 'Always on — ' + pas.join(' · ') : 'Point at a spell to read it.'; }
    document.querySelectorAll('#tMaster [data-m]').forEach(b => { const [k, v] = b.dataset.m.split(':'), solo = ['kill', 'talk', 'truce'].includes(k), x = (k === 'talk' ? o.talk : k === 'truce' ? o.truce : (k === 'kill' ? [o.kill || {}].map(y => ({ ...y, k: v })) : o.seals).find(y => y.k === v)) || {};
      if (k === 'talk') b.hidden = !o.talk; if (k === 'truce') b.hidden = !o.truce;
      b.disabled = lock || !x.ok; b.setAttribute('aria-pressed', !!pick.master && (solo ? pick.master.k === k : (pick.master.spell || pick.master.seal) === v));
      if (k === 'talk') { const s = b.querySelector('small') || b.appendChild(document.createElement('small')); s.textContent = !x.ok ? (x.why || 'You are down') : x.human ? 'an offer they may accept' : `${Math.round((x.chance || 0) * 100)}% they listen`; }
      if (k === 'kill') b.querySelector('small').textContent = x.ok ? `${Math.round(((x.chance || {})[FOE] || 0) * 100)}% to get through` : (x.why || 'You are down'); });
    $('tSeals').innerHTML = [0, 1, 2].map(i => `<i class="${i < m.seals ? '' : 'used'}"></i>`).join('');
    const parts = [pick.cmd ? CMD[pick.cmd][0] + (pick.ab && o.ab && T.BEATS[pick.cmd] ? ' + ' + o.ab.n + (pick.alt ? ' (or ' + CMD[pick.alt][0] + ')' : '') : '') : null,
      pick.skill ? SK[pick.skill].n : null, pick.master ? (pick.master.k === 'talk' ? 'Talk' : pick.master.k === 'truce' ? 'Accept the truce' : pick.master.k === 'kill' ? (o.kill ? o.kill.n : '') : 'Command Seal: ' + T.SEALS[pick.master.seal].n) : null].filter(Boolean);
    const foeIn = MODE.live && MODE.rec && (MODE.rec.chosen || []).some(x => x !== ME);
    $('tSum').innerHTML = playing ? '<span class="dim">The turn is playing out…</span>' : early ? '<span class="dim">The battle is about to begin…</span>'
      : sent ? `<b>Your choice is in.</b> <span class="dim">${foeIn ? 'The other side has chosen too — resolving…' : MODE.live && MODE.rec && (MODE.rec.away || []).includes(FOE) ? 'The other master is away — their servant acts alone.' : 'Waiting for the other master…'}</span>`
      : !u.alive || u.gone ? '<span class="dim">Your servant is out of the fight.</span>'
      : foeIn && !parts.length ? '<span class="dim">The other master has chosen. Choose your command, skill and master action, then end the turn.</span>' : parts.length ? 'This turn: <b>' + parts.map(esc).join(' · ') + '</b>' + (pick.cmd ? '' : ' <span class="dim">(no command: Guard)</span>') : '<span class="dim">Choose a command (keys Q · A · B · G · N), a skill and a master action, then end the turn.</span>';
    $('tGo').disabled = lock;   // nothing chosen = Guard (a bound servant, a turn of only a spell): the turn can always be ended
  }

  // ---------------- drawing ----------------
  function bar(cls, v, max, label) { const p = max > 0 ? Math.max(0, Math.min(100, v / max * 100)) : 0; return `<div class="bar ${cls}"><b style="width:${p}%"></b><span>${label}</span></div>`; }
  function tags(u) {
    const seen = {}, out = [];
    for (const b of u.buffs) { if (!BUFFN[b.k]) continue; seen[b.k] = Math.max(seen[b.k] || 0, b.turns); }
    for (const [k, t] of Object.entries(seen)) { const [n, c] = BUFFN[k]; out.push(`<span class="tag ${c}" title="${t} turn${t > 1 ? 's' : ''} left">${n} ${t}</span>`); }
    if (u.hero === 'heracles' && !u.usedRevive && know(u.side) >= T.KNOW.name) out.push('<span class="tag up">God Hand</span>');
    if (u.bond && u.side === ME && !SPEC()) out.push(`<span class="tag bond" title="${esc(bondInfo(u.bond))}">${u.bond.t === 'love' ? '♥' : '★'} ${esc(T.BOND[u.bond.t][u.bond.s])}${u.bondUsed ? ' ✓' : ''}</span>`);   // your bond
    { const c = castNowOf(u.side); if (c && (u.side !== ME || SPEC())) out.push(`<span class="tag cast" title="Their master cast this spell this turn">✦ ${esc(c)}</span>`); }   // the spell their master cast this turn
    if (u.gone) out.push('<span class="tag">Left the field</span>');
    return out.join('');
  }
  // what the bond of the life does in battle (public/combat/turn.js BOND)
  function bondInfo(b) {
    if (b.t === 'love') return ['', 'Fondness: Noble Phantasm charges 5% faster', 'Longing: it watches over you — attacks on you get through 10 points less often · NP charge +5%',
      'Lovers: once a battle, while you stand, it survives a fatal blow that comes while it is still above 30% HP · attacks on you get through 15 points less often · NP charge +5%'][b.s];
    return ['', 'Comrades: Noble Phantasm charges 5% faster', 'Best friends: NP charge +12% · critical hits +5%', 'Soulmates: NP charge +12% · critical hits +5% · once a battle, badly hurt, it fights back to back with you: all stats +25% for 2 turns'][b.s];
  }
  function card(u, m) {
    const foe = SPEC() || u.team !== myTeam(), k = know(u.side), named = !foe || k >= T.KNOW.name, cls = !foe || k >= T.KNOW.cls;
    const d = D(u.uid), hp = d ? d.hp : u.hp, alive = d ? d.alive : u.alive, gauge = d ? d.gauge : u.gauge, mhp = D(m.uid) ? D(m.uid).hp : m.hp;
    return `${portrait(u.hero, (foe ? 'foe ' : '') + (named ? '' : 'unk ') + (!alive ? 'dead' : u.gone ? 'gone' : ''))}
      <div class="info"><div class="nm">${esc(named ? u.name : cls ? (CLSN[u.cls] || u.cls) + ' — true name unknown' : 'Unknown servant')}</div>
        <div class="cls">${cls ? esc(CLSN[u.cls] || u.cls) : 'Class unknown'}${foe ? ` · intel ${k}%` : ''}${named ? ` · 「${esc(u.np.name)}」 ${esc(npKind(u.np.k))}` : ''}</div>${named && foe ? `<div class="npdo" title="${esc(T.npInfo(u.np, u.hero))}">${esc(T.npInfo(u.np, u.hero, 1))}</div>` : ''}
        ${bar('hp', hp, u.hpMax, `HP ${Math.max(0, Math.round(hp))}/${u.hpMax}`)}
        ${bar('np', gauge, 100, `NP ${Math.floor(gauge)}%`)}
        ${bar('sm', u.sm, 100, `Mana ${Math.round(u.sm)}`)}
        <div class="tags">${tags(u)}</div>
        <div class="ms"><span>${esc(u.side === ME && !SPEC() ? 'You' : cap(foeMs(u.side)))}${m.alive ? '' : ' (down)'}</span><div class="bars">${bar('mhp', mhp, m.hpMax, `HP ${Math.max(0, Math.round(mhp))}${m.shield > 0 ? ' +' + Math.round(m.shield) : ''}`)}${bar('mmp', m.mp, m.mpMax, `Mana ${Math.round(m.mp)}`)}</div>
          <span class="seals" title="Command Seals">${[0, 1, 2].map(i => `<i class="${i < m.seals ? '' : 'used'}"></i>`).join('')}</span></div></div>`;
  }
  function setHTML(el, h) { if (el._h !== h) { el._h = h; el.innerHTML = h; } }
  function draw() {
    if (!st) return;
    if (!sv(FOE) || !sv(FOE).alive || sv(FOE).gone) { const f = foes().find(s => sv(s.id) && sv(s.id).alive && !sv(s.id).gone); if (f) FOE = f.id; }
    $('tTurn').textContent = `Turn ${Math.min(st.t, st.maxTurns)} / ${st.maxTurns}`;
    $('tState').textContent = st.over ? '— battle over' : playing ? '— the turn plays out' : st.win ? '— reaction window' : '— choose';
    const timed = MODE.limit || (MODE.live && !MODE.replay);
    $('tTimer').classList.toggle('hidden', !timed || playing || !!st.over); $('tTime').classList.toggle('hidden', !timed || playing || !!st.over);
    $('tSkip').classList.toggle('hidden', !playing);
    setHTML($('tA'), card(sv(ME), ms(ME))); setHTML($('tB'), card(sv(FOE), ms(FOE)));
    { const open = !!MODE.live && !MODE.replay && !playing && !st.over && st.phase === 'choose', ch = open ? (MODE.rec && MODE.rec.chosen) || [] : [];
      const meIn = open && (ch.includes(ME) || (!SPEC() && MODE.sent === st.t)), foeIn = open && ch.includes(FOE);
      $('tA').classList.toggle('chosen', meIn); $('tB').classList.toggle('chosen', foeIn);
      if (foeIn && !SPEC() && MODE.foeSeen !== st.t) { MODE.foeSeen = st.t; if (MODE.sent !== st.t) banner('The other master has chosen', 'chose'); }
      const away = open && (MODE.rec && MODE.rec.away || []).includes(FOE);   // the room stopped waiting for a master who let the time run out twice
      if (away !== !!MODE.awayShown && !SPEC()) { MODE.awayShown = away; if (away) banner('The other master is away — the turn no longer waits for them', 'chose'); } }
    const d = dist(ME, FOE); $('tDist').textContent = DISTN[d] + (st.marble ? ` · Reality Marble 「${st.marble.n}」 · ${st.marble.left} turn${st.marble.left > 1 ? 's' : ''}` : '');
    $('tLane').classList.toggle('marble', !!st.marble);
    for (const u of st.units) { const el = tok(u.uid); if (!el) continue; const x = D(u.uid) || u;
      el.style.left = laneX(xOf(u.uid));
      el.style.display = (u.type === 'sv' ? ((x.alive || SPR[u.uid]) && !x.gone) : x.alive) ? '' : 'none';
      el.classList.toggle('unk', u.type === 'sv' && u.team !== myTeam() && know(u.side) < T.KNOW.name); }
    drawCmd();
  }

  // ---------------- the reaction window ----------------
  function openWin() {
    const w = st.win, by = U(w.by), opts = w.opts[ME] || [], k = know(by.side), box = $('win');
    box.classList.remove('hidden');
    const named = k >= T.KNOW.name;
    box.innerHTML = `<div class="box"><div class="dg">DANGER — NOBLE PHANTASM</div><div class="nm" id="winName">${named ? '「' + esc(w.n) + '」' : 'A Noble Phantasm'}</div>
      <div class="ds">${esc(cap(svName(by)))} is about to release it · ${esc(npKind(w.kind))}</div>
      <div class="cnt" id="winCnt"></div><div class="tbar"><b id="winBar" style="width:100%"></b></div>
      <div class="ch" id="winCh">${opts.map(o => `<button class="btn" data-r="${o}">${esc(REACT[o][0])}<small>${esc(REACT[o][1])}</small></button>`).join('')}</div>
      <div class="note">${named ? 'You know who it is — you may answer with your own Noble Phantasm when its gauge is full.' : 'You know its class, not its true name: you can only brace or dodge.'} If you do not choose in 10 seconds, the servant decides.</div></div>`;
    $('winCh').onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return;
      if (MODE.live) { if (MODE.winSent === w.id) return; MODE.winSent = w.id; try { MODE.reactFn(b.dataset.r, w.id); } catch (e2) {}
        $('winCh').querySelectorAll('button').forEach(x => { x.disabled = true; x.setAttribute('aria-pressed', x === b); }); box.querySelector('.note').textContent = `「${REACT[b.dataset.r][0]}」 — waiting for the window to close.`; return; }
      T.react(st, ME, b.dataset.r); closeWin(); };
    const f = $('winCh').querySelector('button'); if (f) f.focus();
    stop();
    if (MODE.live) { tIv = setInterval(liveTick, 250); liveTick(); draw(); return; }
    { const total = 10000; deadline = Date.now() + total;   // a reaction window always runs out (10 s), with or without the turn timer
      const c0 = $('winCnt'); if (c0) c0.textContent = '10 s';
      tIv = setInterval(() => { const left = Math.max(0, deadline - Date.now()); const c = $('winCnt'), b0 = $('winBar'); if (c) c.textContent = Math.ceil(left / 1000) + ' s'; if (b0) b0.style.width = left / total * 100 + '%'; if (!left) winAuto(); }, 200); }
    draw();
  }
  function winAuto() { stop(); closeWin(); }
  function closeWin() { stop(); $('win').classList.add('hidden'); run(); }

  // ---------------- the end ----------------
  function endScreen() {
    if (endShown || !st.over) return; endShown = true; stop();
    const o = st.over, won = o.team != null ? o.team === myTeam() : o.winner === ME, none = !o.winner && o.team == null;
    const sum = T.summary(st);
    if (MODE.done && !MODE.sent && !SPEC()) { MODE.sent = 1; try { MODE.done(sum); } catch (e) {} }
    const box = $('end'); box.classList.remove('hidden');
    const title = o.truce ? 'Truce' : none ? 'No winner' : SPEC() ? cap(foeMs(o.winner || (st.sides.find(x => x.team === o.team) || {}).id)) + ' wins' : won ? 'Victory' : 'Defeat', sub = `${o.timeout ? `${st.maxTurns} turns passed — both sides withdraw. ` : ''}Turn ${o.t}`;
    if (!MODE.test) {
      box.innerHTML = `<div class="box"><h2>${title}</h2><p class="sub">${sub}</p>
        <div class="row" style="justify-content:center"><button class="btn" id="liveClose">${SPEC() ? 'Stop watching' : 'Back to the night'}</button><button class="btn" id="stay">View the field</button></div></div>`;
      const back = () => { $('tLiveBack').classList.add('hidden'); stop(); MODE.close && MODE.close(); };
      $('liveClose').onclick = back;
      $('stay').onclick = () => { box.classList.add('hidden'); $('tLiveBack').classList.remove('hidden'); $('tLiveBack').onclick = back; $('tLiveBack').focus(); };
      return;
    }
    box.innerHTML = `<div class="box"><h2>${title}</h2><p class="sub">${sub} · seed ${MODE.seed}</p>
      <div class="row" style="justify-content:center"><button class="btn" id="again">Same matchup again</button><button class="btn" id="toSetup">Back to setup</button><button class="btn" id="stay">View the field</button></div></div>`;
    $('again').onclick = () => start(MODE.prefs, '');
    $('toSetup').onclick = () => toSetup();
    $('stay').onclick = () => box.classList.add('hidden');
  }
  function toSetup() { stop(); playing = false; skip = true; $('tbattle').classList.add('hidden'); $('end').classList.add('hidden'); $('win').classList.add('hidden'); $('setup').classList.remove('hidden'); if (AR.drawSetup) AR.drawSetup(); }

  // ---------------- the log ----------------
  function line(html, cls) { const p = document.createElement('p'); if (cls) p.className = cls; p.innerHTML = html; const L = $('tLog'); L.appendChild(p); while (L.children.length > 300) L.firstChild.remove(); L.scrollTop = L.scrollHeight; }
  const tone = uid => SPEC() ? '' : mine(uid) ? 'good' : 'bad';
  function logEv(e) {
    const n = NC(e.unit), t = N(e.tgt);
    switch (e.e) {
      case 'turn': line(`<span class="turn">— Turn ${e.t} —</span>`); break;
      case 'chosen': { const a = e.picks[ME], b = e.picks[FOE];
        if (SPEC()) { line(`<span class="dim">${esc(cap(foeMs(ME)))}: ${a ? esc((CMD[a.cmd] || ['—'])[0]) : '—'} · ${esc(cap(foeMs(FOE)))}: ${b ? esc((CMD[b.cmd] || ['—'])[0]) : '—'}</span>`); break; }
        if (a || b) line(`<span class="dim">You: ${a ? esc(a.auto ? 'left to the servant' : (CMD[a.cmd] || ['—'])[0]) : '—'} · ${esc(cap(svName(sv(FOE))))}: ${b ? esc((CMD[b.cmd] || ['—'])[0]) : '—'}</span>`); break; }
      case 'lore': line({ rivals: `<span class="np">${esc(n)} and ${esc(t)} recognise each other — old rivals.</span>`, avalon: `<span class="good">Avalon — ${esc(n)} stands inside the Everdistant Utopia. Nothing reaches her.</span>`,
        rhoaias: `<span class="good">Rho Aias — seven petals bloom in front of ${esc(n)}.</span>` }[e.what] || ''); break;
      case 'bound': line(`${esc(n)} is bound and cannot act.`, 'dim'); break;
      case 'seal': line(e.seal === 'evade' ? `<span class="np">Command Seal — ${esc(n)} is pulled out of the way through space.</span> <span class="dim">Seals left: ${e.left}</span>`
        : `<span class="np">Command Seal 「${esc(e.n)}」 → ${esc(n)}</span> <span class="dim">Seals left: ${e.left}</span>`); break;
      case 'spell': line(`${mine(e.unit) ? 'Your' : esc(cap(foeMs(U(e.unit).side))) + '’s'} ${esc(e.n)}${e.tgt && e.tgt !== e.unit ? ' → ' + esc(N(e.tgt)) : ''}${e.v ? ' (' + ({ alchemy: 'mana +', aegis: 'shield ', transfer: 'gauge +' }[e.spell] || '') + e.v + ')' : ''}${e.gone && e.gone.length ? ' — strips ' + e.gone.map(k => (BUFFN[k] || [k])[0]).join(', ') : ''}${e.ok ? '' : ' — <span class="bad">resisted</span>'}`, 'dim'); break;
      case 'bond': line(e.k === 'forYou' ? `<span class="np">${esc(n)} will not fall — not while ${mine(e.unit) ? 'you stand' : 'its master stands'}. (For you)</span>`
        : `<span class="np">${esc(n)} ${mine(e.unit) ? 'and you fight back to back' : 'fights back to back with its master'} — all stats up. (Back to back)</span>`); break;
      case 'decoy': line(`<span class="${mine(e.unit) ? 'good' : 'bad'}">The attack on ${esc(N(e.unit))} strikes a doll — Puppet Decoy.</span>`); break;
      case 'parry': line(`<span class="${mine(e.unit) ? 'good' : 'bad'}">${esc(NC(e.unit))} ${e.unit === ms(ME).uid && !SPEC() ? 'parry' : 'parries'} the blow — Swordsmanship.</span>`); break;
      case 'pinned': line(`${esc(n)} cannot move — its shadow is pinned by Black Keys.`, tone(e.unit) === 'good' ? 'bad' : 'good'); break;
      case 'rune': line(`A rune flares — the blow on ${esc(N(e.unit))} is softened.`, 'dim'); break;
      case 'foresee': line(`Foresight — ${esc(n)} saw the clash coming: a draw.`, 'dim'); break;
      case 'confused': line(`${esc(n)} hesitates under a Suggestion and plays ${esc(CMD[e.card][0])} instead.`, 'dim'); break;
      case 'skill': line(`${esc(n)} uses 「${esc(e.n)}」${e.tgt && e.tgt !== e.unit ? ' → ' + esc(t) : ''}`, 'dim'); break;
      case 'resist': line(`${esc(n)} resists 「${esc(e.what)}」.`, 'dim'); break;
      case 'move': line(`${esc(n)} ${e.how === 'advance' ? 'closes in' : 'falls back'} — <b>${esc(DISTN[e.dist].toLowerCase())}</b>.`, 'dim'); break;
      case 'talk': { const who = SPEC() ? esc(cap(foeMs(e.side))) : e.side === ME ? 'You' : esc(cap(foeMs(e.side)));
        if (e.how === 'offer') line(e.side === ME && !SPEC() ? `<span class="good">You call across the field: “Enough. Let us both walk away tonight.” The other master can accept next turn.</span>` : `<span class="np">${who} calls across the field, asking to stop the fight.</span>${!SPEC() && e.to === ME ? ' <b>You can accept the truce this turn (Master action).</b>' : ''}`);
        else if (e.how === 'agree') line(`<span class="good">${who} called out, and the words reached them (${Math.round((e.p || 0) * 100)}%). The servants lower their weapons.</span>`);
        else if (e.how === 'refuse') line(`<span class="bad">${who} called out to stop the fight, but no one listened (${Math.round((e.p || 0) * 100)}%).</span>`);
        else if (e.how === 'accept') line(`<span class="good">${who} accepted the truce.</span>`);
        break; }
      case 'escape': line(`${esc(n)} leaves the battlefield${e.how === 'seal' ? ' (Command Seal)' : ''}.`, 'dim'); break;
      case 'escape_fail': line(`${esc(n)} tries to get away but cannot shake the enemy off.`, 'dim'); break;
      case 'qclash': line(`<span class="np">Quick against Quick — the blades meet!</span> ${e.win ? esc(NC(e.win)) + ' wins the exchange.' : 'Neither gives way.'}`); break;
      case 'rps': if (mine(e.unit) || (!mine(e.tgt) && e.res !== 'lose')) line(`<span class="np">${esc(n)}’s ${esc(CMD[e.card][0])} meets ${esc(N(e.tgt))}’s ${esc(CMD[e.vs][0])} — ${e.res === 'win' ? 'it wins the clash' : e.res === 'lose' ? 'it loses the clash' : 'a draw'}.</span>`); break;
      case 'ability': line(`${esc(n)} — 「${esc(e.n)}」${e.v ? ` (${e.v})` : ''}${e.card ? ` plays ${esc(CMD[e.card][0])}` : ''}`, tone(e.unit)); break;
      case 'kill': { const who = mine(e.unit) ? 'You' : esc(cap(foeMs(U(e.unit).side))), pc = Math.round((e.p || 0) * 100);
        line(e.ok ? `<span class="${tone(e.unit)}">${who}: 「${esc(e.n)}」 → ${esc(t)} — it gets through: <b>${e.v}</b></span> <span class="dim">(${pc}% chance)</span>`
          : `${who}: 「${esc(e.n)}」 → ${esc(t)} — ${e.cover ? esc(NC(e.cover)) + ' sees it coming and takes the blow' + (e.v ? ' (' + e.v + ')' : '') : 'it misses'}. <span class="dim">(${pc}% chance)</span>`, e.ok ? '' : 'dim'); break; }
      case 'hit': line(`${esc(n)} — <b>${esc((CMD[e.card] || [e.card])[0])}</b>${e.rps === 'win' ? ' (won the clash)' : e.rps === 'lose' ? ' (lost the clash)' : ''} → ${esc(t)}: <b>${e.v}</b>${e.crit ? ' critical!' : ''}${e.guard ? ' <span class="dim">(guarded)</span>' : ''}`, tone(e.unit)); break;
      case 'miss': if (e.why === 'hidden') line(`${esc(n)} cannot find ${esc(t)} — Presence Concealment.`, 'dim'); else if (e.why === 'reach') line(`${esc(n)}’s ${esc((CMD[e.card] || [e.card])[0])} cannot reach ${esc(t)} — too far.`, 'dim'); break;
      case 'cover': line(`${esc(n)} notices the attack on its master and steps in.${e.p != null ? ` <span class="dim">(${Math.round(e.p * 100)}% chance to get through)</span>` : ''}`, 'dim'); break;
      case 'dodge': line(`${esc(n)} dodges${e.np ? ' the Noble Phantasm' : ''}.`, tone(e.unit)); break;
      case 'leak': { const u = U(e.unit); if (SPEC()) break;
        if (e.side === ME && e.by === 'familiar') line(`<span class="good">Your familiar watches it — intel on ${esc(svName(u))} ${e.now}%.</span>${e.cls ? ` You recognise its class: <b>${esc(CLSN[u.cls])}</b>.` : ''}${e.name ? ` You know who it is: <b>${esc(u.name)}</b>.` : ''}`);
        else if (e.by === 'familiar') { if (u.side === ME) line('<span class="bad">A familiar is watching your servant.</span>'); }
        else if (e.side === ME) line(`<span class="good">That blow showed you something — intel on ${esc(svName(u))} ${e.now}%.</span>${e.cls ? ` You recognise its class: <b>${esc(CLSN[u.cls])}</b>.` : ''}${e.name ? ` You know who it is: <b>${esc(u.name)}</b>.` : ''}`);
        else if (u.side === ME) line(`<span class="bad">That blow showed too much — the enemy learns more about ${esc(u.name)}.</span>`); break; }
      case 'reveal': { const u = U(e.unit); if (SPEC()) break; if (e.side === ME) line(`<span class="np">True name revealed — ${esc(u.name)}.</span>`); else if (u.side === ME) line(`<span class="bad">The enemy now knows who ${esc(u.name)} is.</span>`); break; }
      case 'np_fail': line(`${esc(n)}’s gauge is not full — it hesitates.`, 'dim'); break;
      case 'np_start': line(`<span class="np">${esc(n)} gathers its mana — a Noble Phantasm is coming!</span>`); break;
      case 'window': if ((e.sides || []).includes(ME)) line('<span class="bad">— Reaction window —</span>'); break;
      case 'react_res': line(`${esc(n)}: ${esc((REACT[e.choice] || [e.choice])[0])}${e.auto ? ' <span class="dim">(its own call)</span>' : ''}`, 'dim'); break;
      case 'secrecy': line(`<span class="bad">${esc(n)}’s Noble Phantasm lit up the city — someone saw it.</span>`); break;
      case 'clash': line(`<span class="np">${e.lore ? 'Legends collide' : 'Clash'} — 「${esc(e.n)}」 ${npKind(e.kind)} meets 「${esc(e.bn)}」 ${npKind(e.bkind)}!</span>`);
        line(e.res === 'even' ? `<span class="np">Neither gives way. Both burn out — ${esc(n)} and ${esc(N(e.by))} are scorched by the backlash.</span>`
          : e.res === 'answer' ? `<span class="${tone(e.unit)}">${esc(n)}’s Noble Phantasm breaks through and swallows ${esc(N(e.by))}’s!</span>`
          : `<span class="${tone(e.by)}">${esc(NC(e.by))}’s Noble Phantasm overpowers ${esc(N(e.unit))}’s — it still lands, weakened.</span>`); break;
      case 'np': line(`<span class="np">${esc(npName(e.unit, e.n))} — released!</span>`); break;
      case 'marble': line(`<span class="np">Reality Marble — 「${esc(e.n)}」. The world is rewritten around ${esc(n)}.</span> <span class="dim">${esc(e.info)} (${e.left} turns)</span>`); break;
      case 'marble_hit': line(`${esc(cap(t))} ${e.tgt === ms(ME).uid && !SPEC() ? 'are' : 'is'} struck by ${esc(e.n)} — <b>${e.v}</b>`, tone(e.unit)); break;
      case 'marble_left': line(`<span class="dim">「${esc(e.n)}」 holds — ${e.left} turn${e.left > 1 ? 's' : ''} left.</span>`); break;
      case 'marble_short': line(`<span class="np">The Noble Phantasm shakes 「${esc(e.n)}」 — ${e.left} turn${e.left > 1 ? 's' : ''} left.</span>`); break;
      case 'marble_end': line(e.how === 'broken' ? `<span class="np">「${esc(e.n)}」 shatters — the real world returns.</span>` : e.how === 'overwritten' ? `<span class="np">「${esc(e.n)}」 is overwritten by another world.</span>` : `<span class="dim">「${esc(e.n)}」 fades — the real world returns.</span>`); break;
      case 'marble_block': line(`${esc(n)} cannot ${e.how === 'escape' ? 'escape' : e.how === 'advance' ? 'close in' : 'fall back'} — trapped inside 「${esc(e.n)}」.`, 'dim'); break;
      case 'ward': line(`A ward around ${esc(n)} turns the blow aside.`, tone(e.unit)); break;
      case 'np_strip': line(`<span class="dim">${esc(N(e.tgt))}’s ${e.k === 'multi' ? 'footing is gone — too many blows to dodge' : e.k === 'pierce' ? 'protections are pierced' : 'shield burns away'}.</span>`); break;
      case 'np_steal': line(`<span class="np">${esc(n)} seizes ${esc(N(e.tgt))}’s power — Noble Phantasm gauge ${e.v}.</span>`); break;
      case 'np_hit': line(`${esc(cap(t))} ${e.tgt === ms(ME).uid && !SPEC() ? 'are' : 'is'} hit by the Noble Phantasm — <b>${e.v}</b>${e.re === 'block' ? ' <span class="dim">(blocked)</span>' : e.re === 'dodge' ? ' <span class="dim">(grazed)</span>' : ''}`, mine(e.tgt) ? 'bad' : 'good'); break;
      case 'deathblow': line(`<span class="bad">A killing blow — it pierces ${esc(n)}’s heart.</span>`); break;
      case 'endure': line(`${esc(n)} survives a fatal wound.`, tone(e.unit)); break;
      case 'revive': line(`${esc(n)} rises again — the Labours are not over yet.`, tone(e.unit)); break;
      case 'poison': line(`${esc(n)} suffers from poison (${e.v}).`, 'dim'); break;
      case 'down': line(`<span class="bad">${esc(n)} falls.</span>`); break;
      case 'master_down': line(`<span class="bad">${esc(n)} ${e.unit === ms(ME).uid && !SPEC() ? 'fall' : 'falls'}. The mana supply is cut.</span>`); break;
      case 'fade': line(`<span class="bad">Out of mana — ${esc(n)} comes apart.</span>`); break;
      case 'sacrifice': line(`<span class="np">${esc(n)} gives everything.</span>`); break;
      case 'end': if (SPEC()) { line(`<span class="np">— Battle over: ${e.truce ? 'a truce' : e.timeout ? `no winner, ${st.maxTurns} turns passed` : e.winner ? esc(cap(foeMs(e.winner))) + '’s side wins' : 'no winner'} —</span>`); break; } { const won = e.team != null ? e.team === myTeam() : e.winner === ME; line(`<span class="np">— Battle over: ${e.truce ? 'a truce' : e.timeout ? `no winner, ${st.maxTurns} turns passed` : won ? 'victory' : e.winner || e.team != null ? 'defeat' : 'no winner'} —</span>`); break; }
    }
  }

  // ---------------- controls ----------------
  $('tBack').onclick = toSetup;
  $('tSkip').onclick = () => { skip = true; };
  $('tHelp').onclick = () => $('tGuide').classList.toggle('hidden');
  $('tGuideOk').onclick = () => { $('tGuide').classList.add('hidden'); try { localStorage.setItem('cupnight.tguide.v1', '1'); } catch (e) {} };
  $('tSpd').onclick = () => { speed = speed === 1 ? 2 : speed === 2 ? 0.5 : 1; $('tSpd').textContent = '×' + speed; };
  document.addEventListener('keydown', e => {
    if ($('tbattle').classList.contains('hidden') || !st || SPEC() || playing || st.over || st.win || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const k = { q: 'quick', a: 'arts', b: 'buster', g: 'guard', n: 'np' }[e.key.toLowerCase()];
    if (k) { const b = document.querySelector(`#tCards [data-c=${k}]`); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
    else if (e.key === 'Enter' && !$('tGo').disabled && e.target === document.body) { e.preventDefault(); go(); }
  });
  window.TurnArena = { start, solo, live, watch, feed, state: () => st, busy: () => playing };
})();
