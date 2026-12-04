// Combat core (C1): the hybrid battle — servants fight on their own in real time, masters give commands, and dangerous moments
// (an enemy Noble Phantasm) open a short reaction window that is the same for every player in that battle.
// Pure and deterministic: no DOM, no clock, no Math.random. State in → commands in → next state. The same file can run in the
// browser (single-player, the arena page) and later in the room server as the authority of a co-op battle.
//
//   const C = CombatCore;  const st = C.create(setup);  C.push(st, cmd);  C.step(st)  // one tick = 0.1 s of battle
//   setup: { seed, day?, windowSec?, timeLimit?, noEscape?, sides: [{ id, human, master:{ name, circuits, magic, magicLv?, body?, seals, range, hpPct? }, servants:[{ hero, trust, compat, hp? | hpPct?, sm? }] }] }
//   cmd:   { side, k: 'order'|'skill'|'np'|'seal'|'spell'|'range'|'transfer'|'pump'|'react', unit?, order?, tgt?, skill?, seal?, spell?, range?, mode?, choice? }
//   Every event of a tick is in st.ev (and appended to st.log): hit · miss · down · np_start · np · window · react · clash · reply · skill · spell · seal · escape · end …
(function (root, f) { const x = f(root); if (typeof module === 'object' && module.exports) module.exports = x; else root.CombatCore = x; })(this, function (root) {
  'use strict';
  const HER = (typeof module === 'object' && module.exports) ? require('./heroes.js') : root.CombatHeroes;
  const KIT = (typeof module === 'object' && module.exports) ? require('./kits.js') : root.CombatKits;
  const TICK = 0.1;
  const RANK = { E: 1, D: 2, C: 3, B: 4, A: 5, EX: 6 };
  // Rank → number (A = 5, A+ = 5.4, EX = 6, '?' = 4). 'E~A++' (Unlimited Blade Works) counts as its upper end
  const RV = r => { if (typeof r === 'number') return r; r = String(r || ''); if (r.includes('~')) r = r.split('~').pop(); if (r === '-') return 0.5; if (r === '?') return 4;
    const b = RANK[r.replace(/[+-]/g, '')] || 3; return b + (r.match(/\+/g) || []).length * 0.4 - (r.includes('-') ? 0.4 : 0); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // ---- Classes: reach, speed, what they do when the master gives no order, class passives (the Holy Grail's class skills)
  const CLS = {
    sword:   { reach: 6,  ranged: 0, def: 'attack', pa: ['riding'], mr: 3 },
    bow:     { reach: 42, ranged: 1, def: 'keep',   pa: ['independence'], mr: 2 },
    lance:   { reach: 9,  ranged: 0, def: 'attack', pa: [], mr: 2, fast: 1 },
    rider:   { reach: 7,  ranged: 0, def: 'attack', pa: ['riding'], mr: 2 },
    caster:  { reach: 34, ranged: 1, def: 'keep',   pa: ['territory'], mr: 4, magic: 1 },
    shadow:  { reach: 5,  ranged: 0, def: 'attack', pa: ['presence'], mr: 0, hunter: 1 },
    berserk: { reach: 6,  ranged: 0, def: 'attack', pa: ['madEnh'], mr: 0 },
    avenger: { reach: 6,  ranged: 0, def: 'attack', pa: ['avenger'], mr: 0 },
    judge:   { reach: 6,  ranged: 0, def: 'attack', pa: [], mr: 6 },
    moon:    { reach: 30, ranged: 1, def: 'keep',   pa: ['territory'], mr: 4, magic: 1 },
    ego:     { reach: 6,  ranged: 0, def: 'attack', pa: [], mr: 3 },
  };
  // Master's distance from their servant: commands arrive later and are trusted less from far away; spells land better up close;
  // but up close the enemy reaches the master more easily
  const RANGE = {
    near: { off: 7,  delay: 0.1, obey: 0.08,  spell: 0.2,   hitMe: 1.35, n: 'Near' },
    mid:  { off: 18, delay: 0.4, obey: 0,     spell: 0,     hitMe: 1.0,  n: 'Mid' },
    far:  { off: 34, delay: 0.9, obey: -0.1,  spell: -0.25, hitMe: 0.55, n: 'Far' },
  };
  // Master magecraft in battle (the branches a master learned in life). mp = master mana · cd = seconds
  const MAGIC = {
    reinforce: { n: 'Reinforcement', mp: 14, cd: 12, tg: 'ally', info: 'My servant\'s strength · endurance up (8 s)' },
    heal:      { n: 'Healing', mp: 18, cd: 15, tg: 'ally', info: 'Closes my servant\'s wounds' },
    gandr:     { n: 'Gandr', mp: 10, cd: 6, tg: 'enemy', info: 'A cursed bullet. A servant\'s defence drops; a master is wounded directly' },
    bindM:     { n: 'Binding Spell', mp: 22, cd: 20, tg: 'enemy', info: 'Briefly binds the enemy servant (weak against Magic Resistance)' },
    ward:      { n: 'Bounded Field', mp: 14, cd: 18, tg: 'self', info: 'A barrier that protects the master (absorbs damage)' },
  };
  // Command Seals: three absolute orders. A clear, short order is strongest; a long vague one ('obey') is resisted by Magic Resistance
  const SEALS = {
    power:  { n: 'Give it everything', info: 'All stats up · restores servant mana (10 s)' },
    np:     { n: 'Release your Noble Phantasm', info: 'Charges the Noble Phantasm at once, without mana · more power' },
    escape: { n: 'Come back', info: 'Crosses space to the master\'s side. Leaves the battle' },
    endure: { n: 'Endure', info: 'For 15 s: survives one fatal blow · damage taken down' },
    obey:   { n: 'Obey me', info: 'Follows every order for 30 s (weaker against high Magic Resistance)' },
  };
  // NP numbers by type: base damage + per rank · charge seconds by kind · mana cost
  const NP_KIND = { unit: { m: 1.25, ch: 1.6, sm: 0 }, army: { m: 1.0, ch: 2.4, sm: 10 }, fort: { m: 1.15, ch: 3.0, sm: 20 }, world: { m: 1.4, ch: 3.4, sm: 30 } };
  const WINDOW = 5;

  // ---- RNG in the state (serialisable): mulberry32
  function rnd(st) { let a = st.rs = (st.rs + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  const pickR = (st, a) => a[Math.floor(rnd(st) * a.length)];

  // ---- Setup
  function heroOf(id) { const h = HER.HEROES[id]; if (!h) throw new Error('unknown hero ' + id); return h; }
  function kitOf(id) { return KIT.K[id] || { np: ['beam', 'B', 'army'], sk: ['manaBurst', 'instinct', 'battleCont'], mr: 2 }; }
  function params(h) { const s = h.s.map(x => (x === '?' ? 'B' : x)); return { str: RV(s[0]), agi: RV(s[1]), end: RV(s[2]), mana: RV(s[3]), luck: RV(s[4]) }; }
  function create(setup) {
    const st = { v: 1, n: 0, t: 0, tick: 0, rs: (setup.seed | 0) || 1, day: !!setup.day, windowSec: setup.windowSec || WINDOW, limit: setup.timeLimit || 240, noEscape: !!setup.noEscape,
      sides: [], units: [], inbox: [], win: null, over: null, ev: [], log: [], seq: 0, field: [],
      env: { terrain: TERRAIN[(setup.env || {}).terrain] ? setup.env.terrain : 'street', workshop: (setup.env || {}).workshop || null } };
    // C4 group battles: sides of the same team are allies (default: every side its own team). Teams are spread along the field;
    // allied sides stand a little apart within their team's spot
    const teams = [...new Set(setup.sides.map(sd => (sd.team == null ? sd.id : String(sd.team))))], n = teams.length, inTeam = {};
    setup.sides.forEach((sd, i) => {
      const team = sd.team == null ? sd.id : String(sd.team), ti = teams.indexOf(team), k = (inTeam[team] = (inTeam[team] || 0) + 1) - 1;
      const spot = n === 1 ? 50 : 15 + (70 * ti) / (n - 1), dir = spot < 50 ? 1 : -1, home = clamp(spot - dir * k * 7, 3, 97);
      const m = sd.master || {}, circ = clamp(m.circuits == null ? 50 : m.circuits, 0, 100);
      const side = { id: sd.id, team, human: !!sd.human, home, dir, transfer: 'normal', out: false, name: m.name || sd.id, relic: !!m.relic };
      st.sides.push(side);
      const mu = { uid: sd.id + ':m', side: sd.id, team, type: 'ms', name: m.name || 'Master', circuits: circ, hpMax: 60 + circ * 0.4, mpMax: 60 + circ * 0.8, mpReg: 0.9 + circ / 70,
        range: RANGE[m.range] ? m.range : 'mid', seals: m.seals == null ? 3 : clamp(m.seals, 0, 3), magic: (m.magic || ['reinforce', 'heal', 'gandr']).filter(k => MAGIC[k]),
        cds: {}, shield: 0, alive: true, x: home - dir * 18, buffs: [], mlv: m.magicLv || {}, body: clamp(m.body | 0, 0, 4),
        P: { str: 1 + clamp(m.body | 0, 0, 4), agi: 2 + clamp(m.body | 0, 0, 4) * 0.7, end: 1 + clamp(m.body | 0, 0, 4) * 0.5, mana: 1 + circ / 25, luck: 3 }, pa: [], mr: 0, traits: [], stance: 'normal', dmgTaken: 0, reach: 3, ranged: true };
      mu.hpMax += mu.body * 10;   // a trained body takes more
      mu.hp = m.hpPct != null ? clamp(Math.round(mu.hpMax * m.hpPct / 100), 1, mu.hpMax) : mu.hpMax; mu.mp = mu.mpMax;
      st.units.push(mu);
      (sd.servants || []).forEach((sv, k) => {
        const h = heroOf(sv.hero), kit = kitOf(sv.hero), c = CLS[h.cls] || CLS.sword, P = params(h);
        const u = { uid: sd.id + ':' + k, side: sd.id, team, type: 'sv', hero: h.id, name: h.name, cls: h.cls, P, traits: h.traits, fem: !!h.fem,
          reach: c.reach, ranged: !!c.ranged, magic: !!c.magic, mr: kit.mr != null ? kit.mr : c.mr, pa: [...c.pa, ...(kit.pa || [])], sk: (kit.sk || []).slice(0, 3),
          np: { t: kit.np[0], r: RV(kit.np[1]), rank: kit.np[1], k: kit.np[2], f: kit.np[3] || [], name: h.np }, npCd: 0,
          hpMax: Math.round((250 + P.end * 50) * ((KIT.BAL || {})[h.id] || 1)), bal: (KIT.BAL || {})[h.id] || 1, sm: sv.sm == null ? 80 : clamp(sv.sm, 0, 100), trust: sv.trust == null ? 50 : clamp(sv.trust, 0, 100), compat: sv.compat == null ? 50 : clamp(sv.compat, 0, 100),
          x: home + dir * (k * 4), dir, alive: true, gone: false, order: { k: 'auto', tgt: null }, act: null, cdAtk: 0.5 + k * 0.3, cds: {}, buffs: [], stance: 'normal',
          dmgTaken: 0, guts: 0, refusedAt: -99, obeyUntil: 0, stealth: 0, critNext: 0, kavacha: kit.pa && kit.pa.includes('kavacha') ? 1 : 0, lives: kit.pa && kit.pa.includes('godHand') ? 1 : 0 };
        u.hp = sv.hpPct != null ? clamp(Math.round(u.hpMax * sv.hpPct / 100), 1, u.hpMax) : sv.hp == null ? u.hpMax : clamp(sv.hp, 1, u.hpMax);
        if (u.pa.includes('presence')) u.stealth = 6;
        st.units.push(u);
      });
    });
    return st;
  }

  // ---- Lookups
  const U = (st, uid) => st.units.find(u => u.uid === uid);
  const sideOf = (st, id) => st.sides.find(s => s.id === id);
  const masterOf = (st, side) => st.units.find(u => u.type === 'ms' && u.side === side);
  const servantsOf = (st, side) => st.units.filter(u => u.type === 'sv' && u.side === side);
  const live = u => u && u.alive && !u.gone;
  const foes = (st, u) => st.units.filter(x => x.team !== u.team && live(x) && !sideOf(st, x.side).out);
  const foeServants = (st, u) => foes(st, u).filter(x => x.type === 'sv');
  const dist = (a, b) => Math.abs(a.x - b.x);
  const has = (u, p) => u.pa && u.pa.includes(p);
  function emit(st, e) { e.t = Math.round(st.t * 10) / 10; e.i = ++st.seq; st.ev.push(e); st.log.push(e); if (st.log.length > 400) st.log.shift(); }

  // ---- Buffs: { k, v, until } · k: atk · def · eva · evaR · crit · spd · acc · all · weaken · weakenAtk · blind · expose · npUp · npFast · regen · poison · stun · taunt · endure · brave · field…
  function buff(st, u, k, v, d, x) { u.buffs = u.buffs.filter(b => !(b.k === k && b.src === (x && x.src))); u.buffs.push({ k, v, until: st.t + d, ...(x || {}) }); }
  const bsum = (u, k) => u.buffs.reduce((s, b) => s + (b.k === k ? b.v : 0), 0);
  const hasB = (u, k) => u.buffs.some(b => b.k === k);
  function stunned(st, u) { return u.buffs.some(b => b.k === 'stun'); }

  // Effective stats (mana starvation · Mad Enhancement · Avenger · day for Gawain · field effects)
  function eff(st, u) {
    const P = u.P, low = u.sm < 20 ? (u.sm <= 0 ? 0.65 : 0.82) : 1;
    let atk = 1 + bsum(u, 'atk') + bsum(u, 'all') - bsum(u, 'weakenAtk');
    if (has(u, 'madEnh')) atk += 0.2;
    if (has(u, 'avenger')) atk += (1 - u.hp / u.hpMax) * 0.5;
    if (has(u, 'heroic')) atk += (1 - u.hp / u.hpMax) * 0.4;
    if (has(u, 'sunBlessing') && st.day) atk += 0.5;
    if (has(u, 'divinity')) atk += 0.05;
    let def = bsum(u, 'def') + bsum(u, 'all') * 0.6 - bsum(u, 'weaken');
    if (u.stance === 'defend') def += 0.45;
    if (inWorkshop(st, u)) { def += 0.15; atk += 0.1; }   // C7: Territory Creation — a Caster in its own workshop
    let spdE = 0; if (st.env.workshop && u.type === 'sv' && sideOf(st, u.side).team !== sideOf(st, st.env.workshop).team && st.units.some(x => inWorkshop(st, x) && live(x))) spdE = -0.12;   // ... and its bounded field drags at intruders
    return { atk: atk * low * (u.bal || 1), def: clamp(def, -0.6, 0.85), eva: bsum(u, 'eva') - bsum(u, 'blind'), crit: 0.05 + P.luck * 0.02 + bsum(u, 'crit'), spd: 1 + bsum(u, 'spd') + spdE, acc: bsum(u, 'acc') - bsum(u, 'blind'), low };
  }

  // ---- Commands: queued with the delay of the master's distance (seals, spells and the master's own settings act at once)
  function push(st, cmd) {
    if (!cmd || st.over) return false;
    const side = sideOf(st, cmd.side), m = side && masterOf(st, side.id); if (!side || side.out) return false;
    if (cmd.k === 'react') { if (!st.win || !st.win.sides.includes(side.id)) return false; if (!['defend', 'dodge', 'np', 'counter', 'seal'].includes(cmd.choice)) return false; st.win.choice[side.id] = cmd.choice;
      { const u = servantsOf(st, side.id).find(x => live(x) && st.win.targets.includes(x.uid)); if (u && (cmd.choice === 'defend' || (cmd.choice === 'dodge' && u.P.agi >= 4))) { u.trust = clamp(u.trust + 1, 0, 100); emit(st, { e: 'trust', unit: u.uid, v: 1, why: 'react' }); } } emit(st, { e: 'react', side: side.id, choice: cmd.choice }); return true; }
    if (cmd.k === 'ai') { side.human = !cmd.on; emit(st, { e: 'ai', side: side.id, on: !!cmd.on }); return true; }   // the servant fights on its own judgement (the master left)
    if (st.win) return false;   // the battle is frozen while a reaction window is open
    const instant = ['seal', 'spell', 'range', 'transfer', 'pump'].includes(cmd.k);
    const delay = instant || !m || !m.alive ? 0 : RANGE[m.range].delay;
    st.inbox.push({ ...cmd, at: st.t + delay, n: ++st.seq });
    return true;
  }
  function deliver(st) {
    const due = st.inbox.filter(c => c.at <= st.t + 1e-9).sort((a, b) => a.n - b.n);
    st.inbox = st.inbox.filter(c => c.at > st.t + 1e-9);
    for (const c of due) apply(st, c);
  }
  // Obedience: trust, compatibility, the master's distance and the servant's nature. Never two refusals in a row
  function obeys(st, u, kind) {
    const m = masterOf(st, u.side), t = u.traits || [];
    if (st.t < u.obeyUntil) return 'ok';
    if (st.t - u.refusedAt < 6) return 'ok';
    let p = 0.84 + (u.trust - 50) * 0.004 + (u.compat - 50) * 0.003 + (m && m.alive ? RANGE[m.range].obey : -0.15);
    if (kind === 'retreat') p -= (t.includes('honor') ? 0.15 : 0) + (t.includes('ambition') ? 0.08 : 0) + (u.cls === 'berserk' ? 0.2 : 0);
    if (kind === 'defend' || kind === 'keep') p -= (u.cls === 'berserk' ? 0.2 : 0) + (t.includes('ambition') ? 0.05 : 0);
    if (kind === 'master') p -= (t.includes('honor') ? 0.2 : 0) + (t.includes('mercy') ? 0.1 : 0);
    if (kind === 'np') p += t.includes('honor') ? 0.05 : 0;
    if (kind === 'skill' && has(u, 'madEnh')) p -= 0.25;   // Mad Enhancement: complex orders do not get through
    if (t.includes('loyalty')) p += 0.06;
    if (t.includes('freedom')) p -= 0.04;
    if (m && m.alive && m.hp < m.hpMax * 0.5) p -= 0.08;
    const r = rnd(st);
    if (r < p) return 'ok';
    if (r < p + 0.12) return 'grudge';
    u.refusedAt = st.t; return 'no';
  }
  // C5: a servant judges its master's orders. A good call (guarding against a coming NP, pulling back when badly hurt, the NP on a bound
  // or exposed foe) raises trust; a bad one (fleeing a winning fight, a dishonourable order, a flood of orders) lowers it. Trust feeds obedience
  function judge(st, u, c, kind, tg) {
    const tr = u.traits || [], hpP = u.hp / u.hpMax, foe = tg && tg.type === 'sv' ? tg : foeServants(st, u)[0];
    const recent = (u.orders = (u.orders || []).filter(t => st.t - t < 3)); recent.push(st.t);
    let v = 0, why = '';
    if (recent.length > 4) { v = -1; why = 'flood'; }
    else if (kind === 'defend' && npThreat(st, u)) { v = 2; why = 'guard'; }
    else if (kind === 'retreat' && hpP < 0.3) { v = 2; why = 'saved'; }
    else if (kind === 'retreat' && hpP > 0.7 && foe && foe.hp / foe.hpMax < 0.5) { v = tr.includes('honor') ? -4 : -2; why = 'coward'; }
    else if (kind === 'np' && foe && (hasB(foe, 'stun') || hasB(foe, 'expose'))) { v = 2; why = 'opening'; }
    else if (kind === 'master' && (tr.includes('honor') || tr.includes('mercy'))) { v = -3; why = 'dishonour'; }
    if (!v) return;
    u.trust = clamp(u.trust + v, 0, 100);
    emit(st, { e: 'trust', unit: u.uid, v, why });
  }
  function apply(st, c) {
    const side = sideOf(st, c.side), m = masterOf(st, c.side);
    if (c.k === 'range') { if (m && m.alive && RANGE[c.range]) { m.range = c.range; emit(st, { e: 'range', side: c.side, range: c.range }); } return; }
    if (c.k === 'transfer') { if (['low', 'normal', 'high'].includes(c.mode)) { side.transfer = c.mode; emit(st, { e: 'transfer', side: c.side, mode: c.mode }); } return; }
    if (c.k === 'pump') { // pour mana into the servant at once
      const u = servantsOf(st, c.side).find(live); if (!m || !m.alive || !u || m.mp < 20) return;
      m.mp -= 20; u.sm = clamp(u.sm + 25 * (m.hp < m.hpMax * 0.5 ? 0.6 : 1), 0, 100); emit(st, { e: 'pump', side: c.side, unit: u.uid }); return; }
    if (c.k === 'spell') return castSpell(st, m, c.spell, c.tgt);
    if (c.k === 'seal') return useSeal(st, m, U(st, c.unit), c.seal);
    const u = U(st, c.unit); if (!live(u) || u.side !== c.side) return;
    const tg = c.tgt && U(st, c.tgt);
    const kind = c.k === 'order' ? (c.order === 'attack' && tg && tg.type === 'ms' ? 'master' : c.order) : c.k;
    if (c.k === 'order' && !['attack', 'defend', 'close', 'keep', 'retreat', 'auto'].includes(c.order)) return;
    if (st.noEscape && c.k === 'order' && c.order === 'retreat') { emit(st, { e: 'reply', unit: u.uid, cmd: 'retreat', res: 'noesc', line: Lines.noEscape(u) }); return; }
    if (c.k === 'skill' && (!u.sk.includes(c.skill) || (u.cds[c.skill] || 0) > st.t)) return;
    judge(st, u, c, kind, tg);
    const o = obeys(st, u, kind);
    emit(st, { e: 'reply', unit: u.uid, cmd: kind, res: o, line: Lines.say(u, kind, o, st) });
    if (o === 'no') return;
    const go = () => {
      if (!live(u)) return;
      if (c.k === 'order') { u.order = { k: c.order, tgt: tg && live(tg) && tg.team !== u.team ? tg.uid : null }; u.stance = c.order === 'defend' ? 'defend' : 'normal'; if (c.order === 'retreat') u.retreatAt = st.t; }
      else if (c.k === 'skill') useSkill(st, u, c.skill, tg);
      else if (c.k === 'np') startNP(st, u, tg, false);
    };
    if (o === 'grudge') st.inbox.push({ k: '_later', at: st.t + 1.5, n: ++st.seq, f: go }); else go();
  }

  // ---- Skills
  function pickFoe(st, u, tg, any) { if (tg && live(tg) && tg.team !== u.team) return tg; const f = foeServants(st, u).filter(x => any || !x.stealth); return f.sort((a, b) => dist(a, u) - dist(b, u))[0] || null; }
  function useSkill(st, u, id, tg) {
    const s = KIT.SKILLS[id]; if (!s || (u.cds[id] || 0) > st.t || stunned(st, u)) return false;
    if (u.sm < s.sm) { emit(st, { e: 'reply', unit: u.uid, cmd: 'skill', res: 'mana', line: Lines.noMana(u) }); return false; }
    u.sm -= s.sm; u.cds[id] = st.t + s.cd;
    const team = st.units.filter(x => x.team === u.team && x.type === 'sv' && live(x));
    const foe = pickFoe(st, u, tg);
    let mult = 1; if (s.sun && st.day) mult = 1.6;
    const ok = x => !(s.magic && x && rnd(st) < x.mr * 0.09);   // magic skills can be shrugged off by Magic Resistance
    switch (s.e) {
      case 'atk': case 'def': case 'eva': case 'evaR': case 'crit': case 'spd': case 'acc': case 'all': case 'npUp': case 'npFast':
        for (const x of s.tg === 'team' ? team : s.tg === 'ally' ? [allyPick(st, u, s.e)] : [u]) if (x) buff(st, x, s.e === 'evaR' ? 'evaR' : s.e, s.v * mult, s.d, { src: id }); break;
      case 'brave': buff(st, u, 'atk', s.v, s.d, { src: id }); u.buffs = u.buffs.filter(b => !['stun', 'charm'].includes(b.k)); break;
      case 'endure': buff(st, u, 'endure', 1, s.d, { src: id }); break;
      case 'mana': u.sm = clamp(u.sm + s.v, 0, 100); break;
      case 'shield': { const x = allyPick(st, u, 'shield') || u; buff(st, x, 'shield', s.v, s.d, { src: id }); break; }
      case 'heal': { const x = s.tg === 'self' ? u : allyPick(st, u, 'heal'); if (x) healU(st, x, s.v); break; }
      case 'regen': buff(st, u, 'regen', s.v, s.d, { src: id }); break;
      case 'disengage': u.x = clamp(u.x - u.dir * s.v, 0, 100); u.buffs = u.buffs.filter(b => !['weaken', 'weakenAtk', 'blind', 'poison', 'stun'].includes(b.k)); break;
      case 'stealth': u.stealth = s.d; u.critNext = 1; break;
      case 'taunt': buff(st, u, 'taunt', 1, s.d, { src: id }); buff(st, u, 'def', s.v, s.d, { src: id + 'd' }); break;
      case 'dash': if (foe) { u.x = clamp(foe.x - Math.sign(foe.x - u.x || u.dir) * 3, 0, 100); u.critNext = 1; u.cdAtk = 0; } break;
      case 'multi': if (foe) for (let i = 0; i < s.v; i++) attackHit(st, u, foe, { mult: 0.45, ranged: 1, tag: id }); break;
      case 'weaken': case 'weakenAtk': case 'blind': case 'expose': if (foe && ok(foe)) buff(st, foe, s.e, s.v * (s.divine && has(foe, 'divinity') ? 1.5 : 1), s.d, { src: id, by: u.uid }); break;
      case 'poison': if (foe) buff(st, foe, 'poison', s.v, s.d, { src: id }); break;
      case 'stun': if (foe && ok(foe)) buff(st, foe, 'stun', 1, s.v, { src: id }); else if (foe) emit(st, { e: 'resist', unit: foe.uid, by: u.uid, what: s.n }); break;
      case 'charm': if (foe && (!s.female || foe.fem) && ok(foe) && rnd(st) > foe.mr * 0.06) buff(st, foe, 'stun', 1, s.v, { src: id, charm: 1 }); else if (foe) emit(st, { e: 'resist', unit: foe.uid, by: u.uid, what: s.n }); break;
      case 'dispel': if (foe) foe.buffs = foe.buffs.filter(b => !['atk', 'def', 'eva', 'all', 'crit', 'spd', 'shield', 'endure', 'npUp'].includes(b.k)); break;
    }
    emit(st, { e: 'skill', unit: u.uid, skill: id, n: s.n, tgt: foe && ['multi', 'weaken', 'weakenAtk', 'blind', 'expose', 'poison', 'stun', 'charm', 'dash', 'dispel'].includes(s.e) ? foe.uid : null });
    return true;
  }
  function allyPick(st, u, why) { const team = st.units.filter(x => x.team === u.team && x.type === 'sv' && live(x)); if (why === 'heal') return team.sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0]; return team.find(x => x !== u) || u; }
  function healU(st, x, v) { if (hasB(x, 'noheal')) { emit(st, { e: 'noheal', unit: x.uid }); return; } const was = x.hp; x.hp = clamp(x.hp + v, 0, x.hpMax); emit(st, { e: 'heal', unit: x.uid, v: Math.round(x.hp - was) }); }

  // ---- Master magecraft · Command Seals
  function castSpell(st, m, id, tgt) {
    const s = MAGIC[id]; if (!m || !m.alive || !s || !m.magic.includes(id) || (m.cds[id] || 0) > st.t || m.mp < s.mp) return;
    m.mp -= s.mp; m.cds[id] = st.t + s.cd;
    const mine = servantsOf(st, m.side).find(live), tg = tgt && U(st, tgt);
    const lv = clamp((m.mlv && m.mlv[id]) || 1, 1, 4), pw = 0.85 + lv * 0.15;
    let p = 0.6 + m.circuits * 0.003 + RANGE[m.range].spell - (m.hp < m.hpMax * 0.5 ? 0.15 : 0) + (lv - 1) * 0.05;
    if (s.tg === 'enemy') { const t = tg && live(tg) && tg.team !== m.team ? tg : pickFoe(st, m, null); if (!t) return; if (t.type === 'sv') p -= t.mr * 0.07; p -= Math.min(0.3, dist(m, t) / 200);
      const hit = rnd(st) < clamp(p, 0.08, 0.95);
      emit(st, { e: 'spell', unit: m.uid, spell: id, n: s.n, tgt: t.uid, ok: hit });
      if (!hit) return;
      if (id === 'gandr') { if (t.type === 'ms') hurtMaster(st, t, (16 + m.circuits * 0.08) * pw, m); else buff(st, t, 'weaken', 0.15 * pw, 8, { src: 'gandr' }); }
      if (id === 'bindM' && t.type === 'sv') buff(st, t, 'stun', 1, 1.4 * pw, { src: 'bindM' });
      return; }
    const hit = rnd(st) < clamp(p + 0.15, 0.1, 0.98);
    emit(st, { e: 'spell', unit: m.uid, spell: id, n: s.n, tgt: s.tg === 'self' ? m.uid : mine && mine.uid, ok: hit });
    if (!hit) return;
    if (id === 'reinforce' && mine) { buff(st, mine, 'atk', 0.25 * pw, 8, { src: 'reinforce' }); buff(st, mine, 'def', 0.15, 8, { src: 'reinforceD' }); }
    if (id === 'heal' && mine) healU(st, mine, (30 + m.circuits * 0.2) * pw);
    if (id === 'ward') m.shield = (25 + m.circuits * 0.15) * pw;
  }
  function useSeal(st, m, u, id) {
    if (!m || !m.alive || m.seals <= 0 || !SEALS[id] || !live(u) || u.side !== m.side || (st.noEscape && id === 'escape')) return;
    m.seals--;
    let power = 1;
    if (id === 'obey') power = u.cls === 'berserk' ? 1 : 1 - u.mr * 0.07;   // a long, vague order: Magic Resistance pushes back
    emit(st, { e: 'seal', unit: u.uid, seal: id, n: SEALS[id].n, power: Math.round(power * 100), left: m.seals, line: Lines.seal(u, id) });
    if (id === 'power') { buff(st, u, 'all', 0.4, 10, { src: 'seal' }); u.sm = clamp(u.sm + 40, 0, 100); u.buffs = u.buffs.filter(b => b.k !== 'stun'); }
    if (id === 'np') { u.npCd = 0; startNP(st, u, null, true); }
    if (id === 'escape') { u.gone = true; u.act = null; emit(st, { e: 'escape', unit: u.uid, how: 'seal' }); }
    if (id === 'endure') { buff(st, u, 'endure', 1, 15, { src: 'seal' }); buff(st, u, 'def', 0.3, 15, { src: 'sealD' }); }
    if (id === 'obey') { u.obeyUntil = st.t + 30 * power; }
    if (st.win && st.win.by === u.uid) st.win.sealBy = 1;
  }

  // ---- Noble Phantasm: charge (the enemies can see it coming) → reaction window → release
  function npCost(u) { if (u.np.f.includes('noMana')) return 0; return Math.round(28 + u.np.r * 7 + NP_KIND[u.np.k].sm); }
  function startNP(st, u, tg, bySeal) {
    if (!live(u) || u.act && u.act.k === 'np' || stunned(st, u)) return false;
    if (!bySeal && u.npCd > st.t) { emit(st, { e: 'reply', unit: u.uid, cmd: 'np', res: 'cd', line: Lines.npCd(u) }); return false; }
    const cost = bySeal ? 0 : npCost(u);
    if (u.sm < cost) { emit(st, { e: 'reply', unit: u.uid, cmd: 'np', res: 'mana', line: Lines.noMana(u) }); return false; }
    const K = NP_KIND[u.np.k], fast = bsum(u, 'npFast');
    const target = ['field', 'guard', 'heal', 'buff'].includes(u.np.t) ? null : pickFoe(st, u, tg, bySeal);   // a Command Seal finds even a hidden foe
    if (!target && !['field', 'guard', 'heal', 'buff'].includes(u.np.t)) { emit(st, { e: 'reply', unit: u.uid, cmd: 'np', res: 'notgt', line: Lines.noTarget(u) }); return false; }
    u.sm -= cost;
    u.act = { k: 'np', t: K.ch * (1 - fast) * (bySeal ? 0.5 : 1), tgt: target && target.uid, seal: bySeal ? 1 : 0, react: {} };
    u.stealth = 0;
    emit(st, { e: 'np_start', unit: u.uid, n: u.np.name, type: u.np.t, kind: u.np.k, rank: u.np.rank, tgt: target && target.uid, ch: u.act.t });
    // The reaction window: every player whose servants stand in its path sees the same window, for the same time
    const hit = npTargets(st, u, target);
    const sides = [...new Set(hit.map(x => x.side))].filter(id => sideOf(st, id).human);
    if (sides.length) { st.win = { id: ++st.seq, by: u.uid, n: u.np.name, type: u.np.t, kind: u.np.k, left: st.windowSec, total: st.windowSec, sides, choice: {}, targets: hit.map(x => x.uid),
      npOk: Object.fromEntries(sides.map(sid => { const x = hit.find(y => y.side === sid); return [sid, x ? npClashOk(st, x, u) : 'down']; })) }; emit(st, { e: 'window', ...st.win, choice: undefined }); }
    else for (const x of hit) u.act.react[x.uid] = aiReact(st, x, u);
    return true;
  }
  function npTargets(st, u, target) {
    const t = u.np.t;
    if (['field', 'guard', 'heal', 'buff'].includes(t)) return t === 'field' ? foeServants(st, u) : [];
    if (u.np.k === 'unit') return target ? [target] : [];
    if (u.np.k === 'army') return foeServants(st, u).filter(x => target && dist(x, target) <= 22);
    return foeServants(st, u);
  }
  // What a servant does on its own when it sees a Noble Phantasm coming (no answer from its master)
  function aiReact(st, x, by, noNp) {
    if (!noNp && npClashOk(st, x, by) === 'ok') { const lore = loreClash(by, x); if (clashPow(st, x, by, lore) >= clashPow(st, by, x, lore) * 1.05) return 'np'; }   // C10: answer with its own NP when it should win
    if (x.cls === 'berserk') return 'counter';
    if (x.P.agi >= 5 && !by.np.f.includes('sure')) return 'dodge';
    if (dist(x, by) <= x.reach + 2 && x.P.agi >= by.P.agi) return 'counter';
    return 'defend';
  }
  function closeWindow(st) {
    const w = st.win, by = U(st, w.by); st.win = null;
    if (!live(by) || !by.act || by.act.k !== 'np') return;
    for (const uid of w.targets) {
      const x = U(st, uid); if (!live(x)) continue;
      const side = sideOf(st, x.side), m = masterOf(st, x.side);
      let ch = side.human ? w.choice[x.side] : null;
      if (ch === 'seal' && !(m && m.alive && m.seals > 0)) ch = null;
      if (!ch) ch = aiReact(st, x, by);
      if (ch === 'seal') { m.seals--; emit(st, { e: 'seal', unit: x.uid, seal: 'evade', n: 'Evade', left: m.seals, line: Lines.seal(x, 'escape') }); }
      by.act.react[x.uid] = ch;
      emit(st, { e: 'react_res', unit: x.uid, choice: ch, auto: !(side.human && w.choice[x.side]) });
      if (ch === 'counter') { // try to cut the release short
        const reach = x.ranged ? x.reach : x.reach + 6;
        const p = clamp(0.18 + (x.P.agi - by.P.agi) * 0.08 + (x.ranged ? -0.05 : 0) + (hasB(x, 'eva') ? 0.08 : 0), 0.05, 0.6);
        if (dist(x, by) <= reach + 8 && rnd(st) < p) {
          by.act = null; by.npCd = st.t + 8; emit(st, { e: 'interrupt', unit: x.uid, by: by.uid });
          attackHit(st, x, by, { mult: 1.3, sure: 1, tag: 'counter' });
          return;
        }
        emit(st, { e: 'counter_fail', unit: x.uid, by: by.uid });
      }
    }
  }
  // ---- C10: Noble Phantasm clash. A servant in the path answers with its own Noble Phantasm; the two collide.
  // The larger scale weighs more (Anti-World > Anti-Fortress > Anti-Army > Anti-Unit); lore pairs meet as equals. The servant's current
  // strength (attack with buffs, wounds, mana, rank) decides the rest. Close → both cancel out; otherwise the winner breaks through, weakened.
  const SCALE = { unit: 1, army: 1.15, fort: 1.3, world: 1.5 };
  const LORE_NP = [['artoria', 'gilgamesh']];   // on top of the C6 rivals (Excalibur against Enuma Elish)
  const loreClash = (a, b) => rivals(a, b) || LORE_NP.some(([x, y]) => (a.hero === x && b.hero === y) || (a.hero === y && b.hero === x));
  // Can x answer by's Noble Phantasm with its own? 'ok' or why not (down · stun · type · cd · mana)
  function npClashOk(st, x, by) {
    if (!live(x) || x.type !== 'sv') return 'down';
    if (stunned(st, x)) return 'stun';
    if (['guard', 'heal', 'buff'].includes(x.np.t) || (x.np.t === 'field' && !(loreClash(by, x) && x.np.f.includes('ubw')))) return 'type';
    if (x.act && x.act.k === 'np') return 'ok';   // already charging one: it simply lets it go
    if (x.npCd > st.t) return 'cd';
    if (x.sm < npCost(x)) return 'mana';
    return 'ok';
  }
  function clashPow(st, u, o, lore, seal) {
    const e = eff(st, u);   // attack with its buffs, without the low-mana penalty (both have just spent their mana on the NP)
    let p = (2 + u.np.r) * (lore ? 1 : SCALE[u.np.k]) * (e.atk / e.low) * (0.55 + 0.45 * u.hp / u.hpMax) * (0.9 + 0.04 * u.P.mana) * (1 + bsum(u, 'npUp')) * (seal ? 1.3 : 1);
    if (u.np.f.includes('ubw') && o.hero === 'gilgamesh') p *= 1.3;   // the blades of the Reality Marble against the Gate
    if (u.np.f.includes('dispel') && u.np.k === 'world' && o.np.f.includes('ubw')) p *= 1.4;   // Ea tears it
    return p;
  }
  // Called as u's NP is released. true: u's NP never lands (cancelled or broken by the answer)
  function resolveClash(st, u, a) {
    if (a.clashed) return false;
    const cands = Object.keys(a.react).filter(k => a.react[k] === 'np').map(k => U(st, k)).filter(Boolean);
    if (!cands.length) return false;
    let best = null;
    for (const x of cands) {
      const ok = npClashOk(st, x, u);
      if (ok !== 'ok') { a.react[x.uid] = 'defend'; if (live(x)) emit(st, { e: 'clash_fail', unit: x.uid, by: u.uid, why: ok }); continue; }
      const lore = loreClash(u, x), p = clashPow(st, x, u, lore); if (!best || p > best.p) best = { x, p, lore };
    }
    for (const x of cands) if (a.react[x.uid] === 'np' && (!best || x !== best.x)) a.react[x.uid] = 'defend';   // one answer per Noble Phantasm
    if (!best) return false;
    const x = best.x, lore = best.lore;
    if (!(x.act && x.act.k === 'np')) x.sm -= npCost(x);
    x.act = null; x.npCd = st.t + 18; x.stealth = 0;
    const pa = clashPow(st, u, x, lore, a.seal) * (0.9 + rnd(st) * 0.2), pb = best.p * (0.9 + rnd(st) * 0.2), m = (pa - pb) / Math.max(pa, pb);
    const res = Math.abs(m) < 0.06 ? 'even' : m > 0 ? 'by' : 'answer';
    emit(st, { e: 'clash', unit: x.uid, by: u.uid, n: x.np.name, rank: x.np.rank, kind: x.np.k, bn: u.np.name, bkind: u.np.k, lore: lore ? 1 : 0, pa: Math.round(pa * 10), pb: Math.round(pb * 10), res });
    if (res === 'even') { for (const y of [u, x]) y.hp = Math.max(1, y.hp - y.hpMax * 0.08); return true; }
    if (res === 'by') { a.react[x.uid] = 'none'; a.mul = 0.3 + 0.7 * m; return false; }
    const react = {};
    for (const y of npTargets(st, x, u)) react[y.uid] = y === u ? 'none' : aiReact(st, y, x, true);
    x.act = { k: 'np', t: 0, tgt: u.uid, seal: 0, react, mul: 0.3 + 0.7 * -m, clashed: 1 };
    releaseNP(st, x);
    return true;
  }
  function releaseNP(st, u) {
    const a = u.act; u.act = null; u.npCd = st.t + 18;
    if (resolveClash(st, u, a)) return;
    const rv = a.tgt && U(st, a.tgt); if (rv && rivals(u, rv) && rv.act && rv.act.k === 'np' && rv.act.tgt === u.uid && !a.clash) st.inbox.push({ k: '_later', at: st.t, n: ++st.seq, f: () => { if (live(rv) && rv.act && rv.act.k === 'np') { rv.act.clash = 1; releaseNP(st, rv); } } });
    const np = u.np, r = np.r, K = NP_KIND[np.k], e = eff(st, u), f = np.f;
    const pw = (1 + bsum(u, 'npUp') + (a.seal ? 0.3 : 0)) * (has(u, 'sunBlessing') && st.day && f.includes('sun') ? 1.5 : 1) * e.atk * (a.mul || 1);
    const tgt = a.tgt && U(st, a.tgt);
    emit(st, { e: 'np', unit: u.uid, n: np.name, type: np.t, kind: np.k, tgt: tgt && tgt.uid });
    if (terr(st).civ && ['army', 'fort', 'world'].includes(np.k) && !['heal', 'buff', 'guard'].includes(np.t)) { const sd = sideOf(st, u.side); sd.breach = (sd.breach || 0) + (st.day ? 2 : 1); emit(st, { e: 'secrecy', side: sd.id, unit: u.uid, v: st.day ? 2 : 1 }); }   // C7
    if (f.includes('armorOff') && u.kavacha) { u.kavacha = 0; emit(st, { e: 'note', unit: u.uid, what: 'kavacha' }); }
    const hitList = npTargets(st, u, tgt);
    // C6: a rival charging its own Noble Phantasm at u — the two collide and each loses half its force
    const clash = !a.clash && tgt && rivals(u, tgt) && tgt.act && tgt.act.k === 'np' && tgt.act.tgt === u.uid;
    if (clash) emit(st, { e: 'lore', what: 'npclash', unit: u.uid, tgt: tgt.uid });
    if (f.includes('dispel') && np.k === 'world') for (const x of hitList) if (hasB(x, 'ubw')) { x.buffs = x.buffs.filter(b => b.k !== 'ubw'); emit(st, { e: 'lore', what: 'tear', unit: u.uid, tgt: x.uid }); }
    const dmgTo = (x, base, o = {}) => {
      if (!live(x)) return;
      const re = a.react[x.uid] || 'none';
      let d = base * pw * K.m;
      if (clash || a.clash) d *= 0.5;
      if (rivals(u, x)) d *= 1.15;
      if (re === 'defend' && avalon(st, x)) { x.avalonUsed = 1; emit(st, { e: 'lore', what: 'avalon', unit: x.uid }); return; }   // C6: Avalon
      if (re === 'defend' && (x.hero === 'emiya' || x.hero === 'emiya_alter') && !x.rhoUsed && ['beam', 'pierce', 'multi', 'charge'].includes(np.t)) { x.rhoUsed = 1; d *= 0.4; emit(st, { e: 'lore', what: 'rhoaias', unit: x.uid }); }   // C6: Rho Aias (×0.5 more on top of the guard)
      if (f.includes('dragon') && x.pa.includes('fafnir')) d *= 1.3;
      if (f.includes('divine') && has(x, 'divinity')) d *= 1.4;
      if (f.includes('female') && x.fem) d *= 1.35;
      if (re === 'defend') d *= f.includes('sure') ? 0.65 : 0.5;
      if (re === 'seal') d *= np.k === 'world' ? 0.3 : 0;
      if (re === 'dodge') { const wide = np.k === 'fort' || np.k === 'world' || np.t === 'aoe';
        const p = f.includes('sure') ? clamp((x.P.luck - 2) * 0.12, 0, 0.5) : clamp(0.25 + (x.P.agi - u.P.agi) * 0.08 + bsum(x, 'eva') * 0.5, 0.05, 0.8);
        if (rnd(st) < p) { d *= wide ? 0.4 : 0; emit(st, { e: 'dodge', unit: x.uid, np: 1 }); } }
      if (re === 'counter') d *= 1.15;
      if (d > 0) { const ev = { e: 'np_hit', unit: u.uid, tgt: x.uid, v: 0, re }; emit(st, ev); ev.v = Math.round(damage(st, u, x, d, { np: 1, ignore: f.includes('ignore') ? 0.5 : 0, magic: np.t === 'aoe' || np.t === 'curse', sure: 1 })); }
      if (live(x) && f.includes('noheal')) buff(st, x, 'noheal', 1, 20, { src: 'np' });
      if (live(x) && f.includes('dispel')) x.buffs = x.buffs.filter(b => !['atk', 'def', 'eva', 'all', 'shield', 'endure', 'npUp'].includes(b.k));
      if (live(x) && f.includes('poison')) buff(st, x, 'poison', 6, 10, { src: 'np' });
      if (o.after && live(x)) o.after(x);
    };
    switch (np.t) {
      case 'beam': for (const x of hitList) dmgTo(x, 40 + r * 15 + u.P.mana * 3); break;
      case 'pierce': for (const x of hitList) dmgTo(x, 44 + r * 16, { after: x2 => buff(st, x2, 'weaken', 0.1, 10, { src: 'np' }) }); break;
      case 'multi': for (const x of hitList) for (let i = 0; i < 6; i++) dmgTo(x, (12 + r * 4.5) * (np.k === 'unit' ? 1.05 : 0.8)); break;
      case 'charge': { const t0 = tgt || hitList[0]; if (t0) u.x = clamp(t0.x + Math.sign(t0.x - u.x || u.dir) * 4, 0, 100);
        for (const x of hitList) dmgTo(x, (38 + r * 14) * (x === t0 ? 1 : 0.6), { after: x2 => { x2.x = clamp(x2.x + Math.sign(x2.x - u.x || 1) * 8, 0, 100); } }); break; }
      case 'aoe': for (const x of hitList) dmgTo(x, 30 + r * 12 + u.P.mana * 2); break;
      case 'bind': for (const x of hitList) dmgTo(x, 18 + r * 6, { after: x2 => { if (rnd(st) > x2.mr * 0.05) buff(st, x2, 'stun', 1, 1.8 + r * 0.35, { src: 'np' }); } }); break;
      case 'curse': for (const x of hitList) dmgTo(x, f.includes('pig') ? 15 : 22 + r * 8, { after: x2 => { buff(st, x2, 'weaken', 0.3, 12, { src: 'npc' }); buff(st, x2, 'weakenAtk', f.includes('pig') ? 0.6 : 0.2, 12, { src: 'npc' }); if (f.includes('drain')) healU(st, u, 25); } }); break;
      case 'kill': for (const x of hitList) { const re = a.react[x.uid];
        let p = 0.12 + r * 0.05 - x.P.luck * 0.03 - x.mr * 0.02 + (f.includes('female') && x.fem ? 0.15 : 0) + (f.includes('female') && !st.day ? 0.1 : 0);
        if (re === 'defend' || re === 'counter') p *= 0.6; if (re === 'seal') p = 0; if (re === 'dodge' && !f.includes('sure')) p *= 0.4;
        if (rnd(st) < clamp(p * (a.mul || 1), 0, 0.55) && !hasB(x, 'endure')) { emit(st, { e: 'deathblow', unit: x.uid, by: u.uid }); damage(st, u, x, x.hp + 999, { np: 1, sure: 1, raw: 1 }); }
        else dmgTo(x, 26 + r * 9); } break;
      case 'revenge': for (const x of hitList) dmgTo(x, 20 + Math.min(220, u.dmgTaken * 0.75)); u.dmgTaken = 0; break;
      case 'field': {
        const team = st.units.filter(x => x.team === u.team && x.type === 'sv' && live(x)), d = 14 + r;
        st.field.push({ by: u.uid, side: u.side, n: np.name, until: st.t + d, f });
        for (const x of team) { buff(st, x, 'atk', 0.3, d, { src: 'field' }); buff(st, x, 'def', 0.15, d, { src: 'fieldD' }); if (f.includes('heal')) buff(st, x, 'regen', 5, d, { src: 'fieldH' }); }
        for (const x of hitList) { if (f.includes('curse') || f.includes('labyrinth')) buff(st, x, 'weaken', 0.25, d, { src: 'field' }); buff(st, x, 'weakenAtk', 0.15, d, { src: 'field' }); if (f.includes('ubw') || f.includes('curse')) dmgTo(x, 16 + r * 4); }
        if (f.includes('ubw')) buff(st, u, 'ubw', 1, d, { src: 'field' });   // inside the Reality Marble every attack is a rain of swords
        break; }
      case 'guard': { const team = st.units.filter(x => x.team === u.team && x.type === 'sv' && live(x));
        for (const x of team) buff(st, x, 'def', 0.6, 6 + r * 0.5, { src: 'guard' });
        if (f.includes('taunt')) buff(st, u, 'taunt', 1, 8, { src: 'guard' });
        const ms = masterOf(st, u.side); if (ms && ms.alive) ms.shield = Math.max(ms.shield, 30); break; }
      case 'heal': for (const x of st.units.filter(y => y.team === u.team && y.type === 'sv' && live(y))) { x.buffs = x.buffs.filter(b => !['weaken', 'weakenAtk', 'poison', 'noheal', 'blind'].includes(b.k)); healU(st, x, 40 + r * 9); } break;
      case 'buff': { const d = 15 + r; const team = np.k === 'army' ? st.units.filter(x => x.team === u.team && x.type === 'sv' && live(x)) : [u];
        for (const x of team) { buff(st, x, 'all', 0.35, d, { src: 'npb' }); if (f.includes('reveal')) buff(st, x, 'acc', 0.3, d, { src: 'npr' }); }
        if (f.includes('lastStand')) buff(st, u, 'endure', 1, d, { src: 'npe' });
        break; }
    }
    if (f.includes('selfKO')) { emit(st, { e: 'sacrifice', unit: u.uid }); u.hp = 0; down(st, u, null); }
    if (f.includes('selfHit') && live(u)) { u.hp = Math.max(1, u.hp - u.hpMax * 0.35); }
  }

  // ---- Damage
  function hitChance(st, a, d, o) {
    if (o.sure) return 1;
    const ea = eff(st, a), ed = eff(st, d);
    let p = 0.84 + (a.P.agi - d.P.agi) * 0.04 + (a.P.luck - d.P.luck) * 0.015 + ea.acc - ed.eva * 0.8;
    if (o.ranged) p -= bsum(d, 'evaR') - (terr(st).acc || 0);   // C7: forest cover / open park
    if (d.type === 'ms') { const m = d; p = 0.62 * RANGE[m.range].hitMe + ea.acc; }
    return clamp(p, 0.12, 0.97);
  }
  function damage(st, a, d, raw, o = {}) {
    if (!live(d)) return 0;
    if (d.type === 'ms') return hurtMaster(st, d, raw, a);
    let v = raw;
    if (!o.raw) {
      const ed = eff(st, d);
      v *= 1 - ed.def * (1 - (o.ignore || 0));
      if (hasB(d, 'expose')) v *= 1 + bsum(d, 'expose');
      if (o.magic) v *= 1 - d.mr * 0.06;
      if (d.kavacha) v *= 0.55;
      if (has(d, 'heel') && !(a && has(a, 'divinity'))) v *= o.np ? 0.75 : 0.5;
      if (has(d, 'fafnir') && !o.np && raw < 30) v *= 0.45;
      const sh = d.buffs.find(b => b.k === 'shield'); if (sh) { const t = Math.min(sh.v, v); sh.v -= t; v -= t; if (sh.v <= 0) d.buffs = d.buffs.filter(b => b !== sh); }
    }
    v = Math.max(0, v);
    d.hp -= v; d.dmgTaken += v;
    if (d.hp <= 0) {
      if (hasB(d, 'endure')) { d.hp = 1; d.buffs = d.buffs.filter(b => b.k !== 'endure'); emit(st, { e: 'endure', unit: d.uid }); }
      else if (d.lives > 0) { d.lives--; d.hp = d.hpMax * 0.5; emit(st, { e: 'revive', unit: d.uid }); }
      else if (has(d, 'battleCont') && !d.guts) { d.guts = 1; d.hp = 1; emit(st, { e: 'endure', unit: d.uid }); }
      else down(st, d, a);
    }
    return v;
  }
  function hurtMaster(st, m, v, by) {
    if (!m.alive) return 0;
    const t = Math.min(m.shield, v); m.shield -= t; v -= t;
    m.hp -= v; emit(st, { e: 'master_hit', unit: m.uid, v: Math.round(v), by: by && by.uid });
    if (m.hp <= 0) { m.hp = 0; m.alive = false; emit(st, { e: 'master_down', unit: m.uid, by: by && by.uid }); }
    return v;
  }
  function down(st, d, by) { d.alive = false; d.hp = 0; d.act = null; emit(st, { e: 'down', unit: d.uid, by: by && by.uid }); }
  // One normal attack (or one sword of a barrage)
  function attackHit(st, a, d, o = {}) {
    if (!live(a) || !live(d)) return;
    // a servant stands between its master and the blow
    if (d.type === 'ms') { const g = servantsOf(st, d.side).find(x => live(x) && !stunned(st, x) && !x.act);
      if (g && rnd(st) < (g.stance === 'defend' ? 0.7 : 0.3)) { emit(st, { e: 'guard', unit: g.uid, for: d.uid }); d = g; } }
    const ea = eff(st, a);
    const p = hitChance(st, a, d, { ranged: o.ranged || a.ranged, sure: o.sure });
    if (rnd(st) >= p) { emit(st, { e: 'miss', unit: a.uid, tgt: d.uid, tag: o.tag }); return; }
    const P = a.P, phys = a.ranged ? 6 + (P.str + P.agi) * 1.5 : 6 + P.str * 3.2, arcane = 6 + P.mana * 3.2;
    const base = a.magic ? arcane : a.type === 'sv' ? Math.max(phys, arcane * 0.9) : phys;   // servants who fight with magecraft (Tesla, Semiramis, Medb) hit with their mana
    let v = base * ea.atk * (o.mult || 1);
    let crit = a.critNext || rnd(st) < ea.crit + (CLS[a.cls] && CLS[a.cls].hunter ? 0.12 : 0); a.critNext = 0;
    if (crit) v *= 1.6;
    if (d.type === 'ms') v *= 0.8;
    if (rivals(a, d)) v *= 1.15;   // C6
    if (o.tag === 'gate' && hasB(d, 'ubw')) { v *= 0.35; if (rnd(st) < 0.3) emit(st, { e: 'lore', what: 'clash', unit: d.uid, tgt: a.uid }); }   // C6: blades of the Reality Marble meet the Gate's treasures
    if (o.tag === 'ubw' && d.hero === 'gilgamesh') v *= 1.3;   // ... and the faker's blades outpace the king's
    const ev = { e: 'hit', unit: a.uid, tgt: d.uid, v: 0, crit: crit ? 1 : 0, tag: o.tag }; emit(st, ev);   // before a 'down' it may cause
    ev.v = Math.round(damage(st, a, d, v, { magic: a.magic }));
  }

  // ---- The servant's own judgement (kept simple: the master's orders lead; NPC sides use their skills and NP by themselves)
  function targetFor(st, u) {
    const o = u.order;
    const t = o.tgt && U(st, o.tgt);
    if (live(t) && !(t.stealth > 0 && !hasB(u, 'acc'))) return t;
    const taunt = foes(st, u).find(x => x.type === 'sv' && hasB(x, 'taunt'));
    if (taunt) return taunt;
    const sv = foeServants(st, u).filter(x => !(x.stealth > 0) || hasB(u, 'acc'));
    const prey = sv.find(x => (PREY[u.hero] || []).includes(x.hero)); if (prey) return prey;   // C5: a lore rival on the field
    const tr = u.traits || [];
    if (sv.length > 1 && tr.includes('ambition')) return sv.slice().sort((a, b) => a.hp / a.hpMax - b.hp / b.hpMax)[0];   // the weakest prey
    if (sv.length > 1 && tr.includes('honor')) return sv.slice().sort((a, b) => b.hp - a.hp)[0];   // the strongest foe
    if (sv.length > 1 && tr.includes('loyalty')) { const m = masterOf(st, u.side); if (m && m.alive) return sv.slice().sort((a, b) => dist(a, m) - dist(b, m))[0]; }   // whoever threatens the master
    if (CLS[u.cls] && CLS[u.cls].hunter && !sideOf(st, u.side).human) { const m = foes(st, u).find(x => x.type === 'ms'); if (m && rnd(st) < 0.5) return m; }   // an assassin goes for the master
    if (!sv.length) return foes(st, u).find(x => x.type === 'ms') || null;
    return sv.sort((a, b) => dist(a, u) - dist(b, u))[0];
  }
  function moveTo(st, u, x, spd) { const dx = x - u.x; if (Math.abs(dx) < 0.3) return; u.x = clamp(u.x + Math.sign(dx) * Math.min(Math.abs(dx), spd * TICK), 0, 100); }
  function speedOf(u, st) { return (6 + u.P.agi * 2.2) * (has(u, 'riding') ? 1.2 + ((st && terr(st).ride) || 0) : 1) * (CLS[u.cls] && CLS[u.cls].fast ? 1.1 : 1); }
  // ---- C7: where the battle happens. street: civilians nearby (a wide Noble Phantasm breaks the secrecy of magecraft) · park: open
  // ground, ranged shots carry · forest: cover, ranged shots miss more · river: open banks, riders run
  // freely · hideout: a master's base; a Caster defending its own base fights inside its workshop · grail: the final night's ground,
  // thick with mana. Night is the default; daylight (setup.day) strengthens sun-blessed servants and hurts secrecy more.
  const TERRAIN = { street: { n: 'City street', civ: 1 }, park: { n: 'Park', acc: 0.04 }, forest: { n: 'Forest', acc: -0.08 }, river: { n: 'Riverbank', ride: 0.15 },
    hideout: { n: 'Hideout' }, grail: { n: 'The Greater Grail', mana: 1 } };
  const terr = st => TERRAIN[st.env.terrain] || {};
  const inWorkshop = (st, u) => !!st.env.workshop && u.side === st.env.workshop && u.cls === 'caster';
  // ---- C6: lore matchups. Rivals hit each other harder and their Noble Phantasms clash; a few legends answer each other
  const RIVALS = [['karna', 'arjuna'], ['achilles', 'hector'], ['artoria', 'mordred'], ['emiya', 'gilgamesh'], ['emiya_alter', 'gilgamesh'], ['cuchulainn', 'emiya'],
    ['lancelot', 'artoria'], ['scathach', 'cuchulainn'], ['siegfried', 'mordred'], ['gilles', 'jeanne'], ['jalter', 'jeanne'], ['kojiro', 'artoria'], ['ushiwaka', 'tamamo']];
  const rivals = (a, b) => !!a && !!b && a.team !== b.team && RIVALS.some(([x, y]) => (a.hero === x && b.hero === y) || (a.hero === y && b.hero === x));
  // Avalon: Artoria summoned with her own sheath (the master's relic) blocks one Noble Phantasm completely
  const avalon = (st, u) => u.hero === 'artoria' && !u.avalonUsed && !!(sideOf(st, u.side).relic);
  // ---- C5: smarter servants
  // Lore rivals and prey: a servant that sees one of these on the field goes for it first (unless its master named a target)
  const PREY = { gilgamesh: ['emiya', 'emiya_alter', 'enkidu', 'artoria'], lancelot: ['artoria'], mordred: ['artoria'], karna: ['arjuna'], arjuna: ['karna'],
    achilles: ['hector'], hector: ['achilles'], emiya: ['gilgamesh'], emiya_alter: ['gilgamesh'], cuchulainn: ['emiya', 'scathach'], kojiro: ['artoria'],
    gilles: ['jeanne'], scathach: ['cuchulainn'], siegfried: ['mordred'], ushiwaka: ['tamamo'] };
  // Is an enemy Noble Phantasm about to hit u? (a foe charging one that targets u, or a wide one)
  const npThreat = (st, u) => foes(st, u).find(x => x.act && x.act.k === 'np' && !['field', 'guard', 'heal', 'buff'].includes(x.np.t) && (x.act.tgt === u.uid || x.np.k !== 'unit'));
  // Which skill fits this moment (null: none). Defence when an enemy NP comes · recovery when hurt · buffs before the own NP or in reach · debuffs on a close target
  function smartSkill(st, u, t) {
    const ready = u.sk.filter(id => (u.cds[id] || 0) <= st.t && u.sm >= KIT.SKILLS[id].sm), E = id => KIT.SKILLS[id].e, has1 = es => ready.find(id => es.includes(E(id)));
    if (!ready.length) return null;
    const hpP = u.hp / u.hpMax, d = t ? dist(u, t) : 99;
    if (npThreat(st, u)) return has1(['eva', 'def', 'endure', 'shield', 'disengage', 'stealth', 'evaR', 'taunt']);
    if (hpP < 0.4) { const h = has1(['heal', 'regen', 'endure', 'def', 'shield']); if (h) return h; if (hpP < 0.25) return has1(['disengage', 'stealth']); }
    if (u.sm < 30) { const m = has1(['mana']); if (m) return m; }
    if (u.npCd <= st.t && u.sm >= npCost(u) + 15) { const b = has1(['npUp', 'npFast', 'atk', 'all', 'crit']); if (b) return b; }
    if (t && d <= u.reach + 2 && t.type === 'sv') { const x = has1(['stun', 'expose', 'weaken', 'weakenAtk', 'blind', 'charm', 'poison', 'dispel', 'atk', 'all', 'crit', 'brave', 'multi', 'spd', 'acc']); if (x) return x; }
    if (t && d > u.reach + 6) return has1(['dash']);
    return null;
  }
  // When to release the own NP: more likely against a bound or exposed target or with buffs up; less against an evasive or hidden one
  function npMoment(st, u, t) {
    let p = 0.01;
    if (hasB(t, 'stun') || hasB(t, 'expose') || hasB(t, 'weaken')) p *= 4;
    if (hasB(u, 'npUp') || hasB(u, 'atk') || hasB(u, 'all')) p *= 2;
    if (hasB(t, 'eva') || t.stealth > 0) p *= 0.3;
    if (st.win) p = 0;
    return p;
  }
  function think(st, u) {
    if (!live(u) || stunned(st, u)) return;
    if (u.act) { u.act.t -= TICK; if (u.act.t <= 0) { if (u.act.k === 'np') releaseNP(st, u); else if (u.act.k === 'atk') { const t = U(st, u.act.tgt); u.act = null; if (t && live(t) && dist(u, t) <= u.reach + 4) attackHit(st, u, t, {}); } } return; }
    const side = sideOf(st, u.side), o = u.order, spd = speedOf(u, st);
    if (o.k === 'retreat') {
      const edge = side.home < 50 ? 0 : 100; moveTo(st, u, edge, spd * 1.1);
      const near = foeServants(st, u).filter(x => dist(x, u) < 10).length;
      if ((Math.abs(u.x - edge) < 2 && !near) || st.t - (u.retreatAt || 0) > 7 && !near) { u.gone = true; emit(st, { e: 'escape', unit: u.uid, how: 'run' }); }
      return;
    }
    // NPC sides use skills and the Noble Phantasm by themselves, at the right moment (C5). A player's servant left on 'auto' with
    // enough trust also guards itself on its own initiative (defensive and recovery skills only)
    const t = targetFor(st, u);
    const own = !side.human, initiative = side.human && o.k === 'auto' && u.trust >= 60 && !has(u, 'madEnh');
    if ((own || initiative) && rnd(st) < (npThreat(st, u) ? 0.25 : own ? 0.03 : 0.015)) {
      const id = smartSkill(st, u, t);
      if (id && (own || ['eva', 'def', 'endure', 'shield', 'disengage', 'evaR', 'heal', 'regen'].includes(KIT.SKILLS[id].e))) { useSkill(st, u, id, null); if (initiative) emit(st, { e: 'initiative', unit: u.uid, skill: id }); return; }
    }
    if (!t) return;
    if (own && u.npCd <= st.t && u.sm >= npCost(u) + 5 && t.hp > t.hpMax * 0.25 && rnd(st) < npMoment(st, u, t)) { startNP(st, u, t, false); return; }
    // C5: an enemy wide NP is coming — an NPC servant on 'auto' steps away from its allies so one blast does not take them all
    if (own && o.k === 'auto') { const th = npThreat(st, u); if (th && th.np.k === 'army') { const al = st.units.find(x => x !== u && x.team === u.team && x.type === 'sv' && live(x) && dist(x, u) < 8); if (al) { moveTo(st, u, u.x + (u.x >= al.x ? 1 : -1) * 10, speedOf(u)); return; } } }
    const d = dist(u, t);
    let want = o.k === 'close' ? 4 : o.k === 'keep' ? (u.ranged ? u.reach - 6 : 16) : o.k === 'defend' ? Math.min(d, u.reach) : u.ranged ? u.reach - 8 : u.reach - 1;
    if (o.k === 'defend') { const m = masterOf(st, u.side); if (m && m.alive && dist(u, m) > 12) { moveTo(st, u, m.x + side.dir * 6, spd); } }
    else if (d > Math.min(want + 1.5, u.reach - 0.5) || (o.k !== 'keep' && d > u.reach - 0.5)) moveTo(st, u, t.x - Math.sign(t.x - u.x || 1) * want, spd);
    else if (d < want - 3 && (o.k === 'keep' || u.ranged)) moveTo(st, u, t.x - Math.sign(t.x - u.x || 1) * want, spd * 0.8);
    // attack when in reach (keeping distance as a melee servant: no attack)
    const reach = u.reach + (hasB(u, 'ubw') ? 30 : 0);
    if (dist(u, t) <= reach && u.cdAtk <= 0 && !(o.k === 'keep' && !u.ranged)) {
      const e = eff(st, u);
      let iv = (2.3 - u.P.agi * 0.2) / e.spd; if (o.k === 'defend') iv *= 1.6; if (u.ranged && foeServants(st, u).some(x => !x.ranged && dist(x, u) < 6)) iv *= 1.3;
      if (has(u, 'frail') && rnd(st) < 0.04) { u.cdAtk = 1.2; emit(st, { e: 'cough', unit: u.uid }); return; }
      u.cdAtk = iv; u.stealth = 0;
      if (hasB(u, 'ubw')) { for (let i = 0; i < 3; i++) attackHit(st, u, t, { mult: 0.5, ranged: 1, tag: 'ubw' }); return; }
      if (u.hero === 'gilgamesh' && rnd(st) < 0.5) { for (let i = 0; i < 2; i++) attackHit(st, u, t, { mult: 0.6, ranged: 1, tag: 'gate' }); return; }   // the Gate of Babylon as his normal attack
      u.act = { k: 'atk', t: 0.25, tgt: t.uid };
    }
  }

  // ---- Master AI (NPC sides): reinforce, heal and curse
  function masterThink(st, m) {
    const side = sideOf(st, m.side); if (side.human || !m.alive || rnd(st) > 0.02) return;
    const mine = servantsOf(st, m.side).find(live); if (!mine) return;
    const ready = m.magic.filter(k => (m.cds[k] || 0) <= st.t && m.mp >= MAGIC[k].mp);
    if (!ready.length) return;
    const k = mine.hp < mine.hpMax * 0.5 && ready.includes('heal') ? 'heal' : pickR(st, ready);
    castSpell(st, m, k, null);
  }

  // ---- One tick
  function step(st) {
    st.ev = [];
    st.n++;   // step calls (lockstep: a command stamped n is pushed on the state after n steps)
    if (st.over) return st.ev;
    if (st.win) { st.win.left = Math.round((st.win.left - TICK) * 10) / 10; if (st.win.left <= 0) closeWindow(st); return st.ev; }
    st.t = Math.round((st.t + TICK) * 10) / 10; st.tick++;
    if (st.tick === 1) { const sv = st.units.filter(u => u.type === 'sv'); for (let i = 0; i < sv.length; i++) for (let j = i + 1; j < sv.length; j++) if (rivals(sv[i], sv[j])) emit(st, { e: 'lore', what: 'rivals', unit: sv[i].uid, tgt: sv[j].uid }); }
    const later = st.inbox.filter(c => c.k === '_later' && c.at <= st.t + 1e-9); st.inbox = st.inbox.filter(c => !later.includes(c)); for (const c of later) c.f();
    deliver(st);
    for (const side of st.sides) {
      const m = masterOf(st, side.id), svs = servantsOf(st, side.id).filter(live);
      for (const x of svs) if (live(x) && (inWorkshop(st, x) || terr(st).mana)) x.sm = clamp(x.sm + (inWorkshop(st, x) ? 1.5 : 0.8) * TICK, 0, 100);   // C7
      if (m.alive) { m.mp = clamp(m.mp + m.mpReg * TICK, 0, m.mpMax); m.x = svs.length ? clamp(svs[0].x - side.dir * RANGE[m.range].off, 0, 100) : m.x; }
      const rate = { low: 1, normal: 2.5, high: 5 }[side.transfer] * (m.alive && m.hp < m.hpMax * 0.5 ? 0.6 : 1);
      for (const u of svs) {
        u.buffs = u.buffs.filter(b => b.until > st.t);
        let up = (u.cls === 'berserk' ? 1.1 : 0.55) * TICK;
        if (has(u, 'independence')) up *= 0.5;
        u.sm -= up;
        if (m.alive && m.mp > 0) { const give = Math.min(rate * TICK, m.mp, 100 - u.sm); if (give > 0) { m.mp -= give; u.sm += give; } }
        if (has(u, 'territory') && u.order.k !== 'close') u.sm = Math.min(100, u.sm + 0.5 * TICK);
        if (u.sm < 0) { u.sm = 0; u.hp -= 1.2 * TICK; if (u.hp <= 0) { emit(st, { e: 'fade', unit: u.uid }); down(st, u, null); continue; } }   // no mana: the body starts to come apart
        const rg = bsum(u, 'regen') - bsum(u, 'poison') + (has(u, 'selfRepair') ? 0.5 : 0);
        if (rg > 0 && !hasB(u, 'noheal')) u.hp = Math.min(u.hpMax, u.hp + rg * TICK); else if (rg < 0) { u.hp += rg * TICK; if (u.hp <= 0) down(st, u, null); }
        if (u.stealth > 0) u.stealth = Math.max(0, u.stealth - TICK);
        u.cdAtk -= TICK;
      }
      masterThink(st, m);
    }
    for (const u of st.units) if (u.type === 'sv') think(st, u);
    st.field = st.field.filter(f => f.until > st.t);
    // end: a side is out when it has no servant left on the field
    for (const side of st.sides) if (!side.out && !servantsOf(st, side.id).some(live)) { side.out = true; emit(st, { e: 'side_out', side: side.id }); }
    const left = st.sides.filter(s => !s.out), lt = [...new Set(left.map(s => s.team))];
    if (lt.length <= 1 || st.t >= st.limit) { st.over = { winner: lt.length === 1 ? left[0].id : null, team: lt.length === 1 ? lt[0] : null, t: st.t, timeout: st.t >= st.limit }; st.win = null; emit(st, { e: 'end', ...st.over }); }
    return st.ev;
  }

  // ---- Servant lines: how they answer an order (by nature; the berserker only growls)
  const Lines = (function () {
    const T = {
      honor: { ok: { attack: ['I go in head on.', 'Leave it to me. This blade knows no shame.'], defend: ['Guarding is a knight\'s duty too.'], close: ['Closing the distance.'], keep: ['Very well, I keep my distance.'], retreat: ['…I will withdraw. Just this once.'], skill: ['Behold.'], np: ['I release its true name!'], master: ['…Strike the master? Very well, if that is the order.'], auto: ['I fight by my own judgement.'] },
        grudge: ['I do not agree, but I will obey.', '…Understood.'], no: { retreat: ['Show my back? I refuse.'], master: ['I will not cut down one who cannot fight.'], any: ['This is not the time for that.'] } },
      loyalty: { ok: { attack: ['As you command.', 'By your will, Master.'], defend: ['I will protect you.'], close: ['I will press in.'], keep: ['I will keep my distance.'], retreat: ['Falling back.'], skill: ['Now.'], np: ['This strike is for you, Master!'], master: ['If you command it — that master.'], auto: ['Leave it to my judgement.'] },
        grudge: ['…Yes. I will obey.', 'Give me a moment.'], no: { any: ['Forgive me, I cannot follow that order right now.'] } },
      freedom: { ok: { attack: ['Alright, let\'s play.', 'Now this is fun.'], defend: ['Tch, just guard? Fine, whatever.'], close: ['Going in!'], keep: ['I\'ll back off a bit.'], retreat: ['Pull out? Okay.'], skill: ['Take this, then.'], np: ['Here comes the big one!'], master: ['The master first? Smart.'], auto: ['I\'ll handle it.'] },
        grudge: ['Haah… fine, fine.', 'I\'ll do it my way. A bit later.'], no: { any: ['Nope. Right now I trust my gut.'] } },
      ambition: { ok: { attack: ['I shall crush them.', 'Witness my power.'], defend: ['Hmph. Holding out is a strategy too, I suppose.'], close: ['Approaching.'], keep: ['I will deal with them from afar.'], retreat: ['…Next time, I win.'], skill: ['A fraction of my power.'], np: ['Bow before me!'], master: ['Strike the head first. Naturally.'], auto: ['Leave it to me.'] },
        grudge: ['I dislike being ordered around, but…', '…Fine. Just this once.'], no: { retreat: ['Retreat? Don\'t make me laugh.'], any: ['My judgement is right.'] } },
      mercy: { ok: { attack: ['…I\'m going.', 'I\'ll end this as fast as I can.'], defend: ['I\'ll protect you.'], close: ['I\'ll get closer.'], keep: ['I\'ll stay back.'], retreat: ['Yes, falling back.'], skill: ['Now!'], np: ['…Forgive me.'], master: ['Do I really… have to aim at a person?'], auto: ['I\'ll watch for it.'] },
        grudge: ['…Alright.', 'My heart isn\'t in it, but…'], no: { master: ['I don\'t want to hurt that person.'], any: ['Not now. Please trust me.'] } },
    };
    const growl = { ok: ['■■■■──!', '……!!'], grudge: ['■■…', 'Grrr…'], no: ['■■■■■■!!', '(ignores the order)'] };
    const pick = (a, st) => a[Math.floor(rnd(st) * a.length)];
    return {
      say(u, cmd, res, st) {
        if (u.cls === 'berserk' && !['lancelot', 'spartacus', 'tamamocat'].includes(u.hero)) return pick(growl[res] || growl.ok, st);
        const tr = (u.traits || []).find(x => T[x]) || 'loyalty', L = T[tr];
        if (res === 'ok') return pick(L.ok[cmd] || L.ok.attack, st);
        if (res === 'grudge') return pick(L.grudge, st);
        return pick((L.no[cmd] || L.no.any), st);
      },
      seal(u, id) { return { power: '…Strength is flooding into me!', np: 'The Command Seal\'s order — received!', escape: '(turns to light and returns to the master)', endure: 'I cannot fall yet.', obey: '…So you bind me with a Command Seal.' }[id] || ''; },
      noMana() { return 'Not enough mana…'; },
      npCd() { return 'I cannot use it again yet.'; },
      noTarget() { return '…I cannot see the enemy.'; },
      noEscape() { return 'There is nowhere to run tonight.'; },
    };
  })();

  // ---- What the arena shows
  function view(st) {
    return { t: st.t, over: st.over, win: st.win && { ...st.win }, field: st.field.slice(), sides: st.sides.map(s => ({ ...s })),
      units: st.units.map(u => ({ uid: u.uid, side: u.side, type: u.type, name: u.name, hero: u.hero, cls: u.cls, x: u.x, hp: u.hp, hpMax: u.hpMax, sm: u.sm, mp: u.mp, mpMax: u.mpMax,
        alive: u.alive, gone: u.gone, act: u.act && { k: u.act.k, t: u.act.t }, order: u.order, stance: u.stance, stealth: u.stealth, seals: u.seals, range: u.range, shield: u.shield,
        buffs: (u.buffs || []).map(b => b.k), cds: u.cds, npCd: u.npCd, np: u.np, sk: u.sk, magic: u.magic, P: u.P, mr: u.mr, pa: u.pa })) };
  }
  // The outcome of a battle for the war: per side, the servant's and master's HP as a percentage, mana, seals left and how it ended
  function summary(st) {
    const out = { winner: st.over ? st.over.winner : null, team: st.over ? st.over.team : null, t: st.t, timeout: !!(st.over && st.over.timeout), sides: {} };
    for (const sd of st.sides) {
      const m = masterOf(st, sd.id), u = servantsOf(st, sd.id)[0];
      out.sides[sd.id] = { team: sd.team, breach: sd.breach || 0, trust: u ? Math.round(u.trust) : 0, hp: u ? Math.max(0, Math.round(u.hp / u.hpMax * 100)) : 0, sm: u ? Math.round(u.sm) : 0, alive: !!(u && u.alive), gone: !!(u && u.gone),
        mhp: m ? Math.max(0, Math.round(m.hp / m.hpMax * 100)) : 0, malive: !!(m && m.alive), seals: m ? m.seals : 0 };
    }
    return out;
  }
  // Lockstep: replay a battle from its setup and stamped commands [[n, cmd], …] up to n steps (the server and every page get the same state)
  function advance(st, cmds, n) {
    while (st.n < n && !st.over) { for (const c of cmds) if (c[0] === st.n) push(st, c[1]); step(st); }
    return st;
  }
  return { TICK, RV, CLS, RANGE, MAGIC, SEALS, NP_KIND, TERRAIN, SCALE, create, push, step, view, npCost, eff, summary, advance, Lines, HER, KIT };
});
