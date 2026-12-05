// Turn-based combat core (C12, dev/coop/TURN_COMBAT.md). Replaces the real-time core for battles: every side chooses at the same time,
// then the turn resolves step by step. Pure and deterministic (no DOM, no clock, no Math.random): the same setup and the same inputs give
// the same battle on the room server and on every page.
//
//   const T = CombatTurn;  const st = T.create(setup);
//   T.choose(st, side, { cmd, tgt?, skill?, master? })   // cmd: quick · arts · buster · guard · advance · retreat · escape · np
//   T.resolve(st)          // runs the turn: 'turn' (next turn open) · 'window' (a reaction window waits) · 'over'
//   T.react(st, side, choice) then T.resolve(st)          // choice: block · dodge · seal · np  (what the side may pick: st.win.opts[side])
//   T.ai(st, side) → a choice for that side (an NPC, or a player who did not choose in time) · T.aiReact(st, side)
//   setup: { seed, day?, maxTurns?, env?, noEscape?, sides: [{ id, human, team?, know?: { [sideId]: 0–100 }, relic?,
//            master: { name, circuits, magic: [spell], magicLv?: { spell: 1–4 }, body?, seals, hpPct? },
//            servants: [{ hero, hpPct?, sm?, trust?, compat? }] }] }
//   Events of the last resolve: st.ev (also appended to st.log).
(function (root, f) { const x = f(root); if (typeof module === 'object' && module.exports) module.exports = x; else root.CombatTurn = x; })(this, function (root) {
  'use strict';
  const NODE = typeof module === 'object' && module.exports;
  const HER = NODE ? require('./heroes.js') : root.CombatHeroes;
  const KIT = NODE ? require('./kits.js') : root.CombatKits;
  const CORE = NODE ? require('./core.js') : root.CombatCore;   // shared tables: ranks, classes, magecraft, NP scales, terrain
  const { RV, CLS, NP_KIND, TERRAIN } = CORE;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const RANGES = ['close', 'mid', 'far'];
  const MAX_TURNS = 12, RAID_TURNS = 15;   // a raid on another master's hideout lasts longer than a chance meeting
  const CMDS = ['quick', 'arts', 'buster', 'guard', 'advance', 'retreat', 'escape', 'np'];
  // Cards: rock-paper-scissors — Quick beats Arts, Arts beats Buster, Buster beats Quick. The three are equally strong (damage · crit);
  // when two cards meet, the winner strikes first and harder, the loser later and softer. Every hit fills the gauge the same
  const CARD = { quick: { m: 1, crit: 0.06 }, arts: { m: 1, crit: 0.06 }, buster: { m: 1, crit: 0.06 } };
  const BEATS = { quick: 'arts', arts: 'buster', buster: 'quick' };
  const RPS = { win: 1.3, lose: 0.7, even: 1, none: 1 };
  const NP_GAIN = { hit: 15, hurt: 6, guarded: 8, dodge: 4 };   // a hit that lands · taking a hit · taking it on guard · dodging
  const DMG = 0.75;                                               // all servant damage (cards and Noble Phantasms): full damage killed servants too fast, half made battles too long — a quarter off
  const MASTER_CAP = 10;                                          // what one blow can take from a master
  // Guard: what reaches a guarding servant
  const GUARD = { quick: 0.5, arts: 0.5, buster: 0.5, np: 0.6 };
  // Class abilities. act: the master chooses it with a card (a button) · otherwise it fires by itself. cd: turns until it is ready again
  const ABIL = {
    rider: { n: 'Charge', cd: 2, act: 1, info: 'Advance and play a card in the same turn' },
    bow: { n: 'Parting shot', cd: 3, act: 1, info: 'Play a card, then step back in the same turn' },
    caster: { n: 'Barrier', cd: 3, act: 1, info: 'Guard and play a card in the same turn' },
    shadow: { n: 'Strike the master', cd: 3, act: 1, info: 'The card goes for the enemy master; their servant may notice and step in' },
    ego: { n: 'Split self', cd: 3, act: 1, info: 'Choose a second card; the one that fares better in the clash is played' },
    sword: { n: 'Riposte', cd: 3, info: 'When its card loses a clash, the clash is a draw instead' },
    lance: { n: 'Hold the line', cd: 2, info: 'Strikes first at an enemy that advances or retreats' },
    judge: { n: 'Judgment', cd: 4, info: 'When its card loses a clash, the clash is a draw instead' },
    avenger: { n: 'Revenge', cd: 3, info: 'Strikes back with 30% of a hit it takes' },
    moon: { n: 'Moon drain', cd: 3, info: 'A hit that lands steals 15% of the enemy Noble Phantasm gauge' },
    berserk: { n: 'Frenzy', cd: 0, info: 'Wins every drawn clash · cannot guard or step back' },
  };
  // Master arts learned in life (the game's ARTS: Black Keys · gunfight · exorcism): the only way a master reaches the enemy master
  const KILL = {
    blackkey: { n: 'Throw Black Keys', cd: 3, info: 'Church Black Keys at the enemy master', agi: 3, hit: 6 },
    gun: { n: 'Fire the gun', cd: 2, uses: 2, info: "A mage-killer's gun at the enemy master · twice a battle", agi: 3.4, hit: 8 },
    exorcism: { n: "Exorcist's blade", cd: 3, info: "An exorcist's talisman blade at the enemy master", agi: 3, hit: 6 },
  };
  // The master's magecraft in turns: every art learned in life is its own spell (index.html ART_SP), at most MAX_SPELLS of them.
  // A spell is cast at once while the side chooses (cast), one a turn; the AI casts it as its master action. tg: foe (the enemy servant) ·
  // own (my servant) · me (the master). once: one use a battle. close: only face to face. Levels 1–4 make it stronger
  const MAX_SPELLS = 5;
  const SPELLS = {
    gandr: { n: 'Gandr', mp: 10, cd: 2, tg: 'foe', info: 'A cursed bullet: 10–19 damage to the enemy servant, its defence down for 2 turns' },
    jewel: { n: 'Jewel Barrage', mp: 8, cd: 0, once: 1, tg: 'foe', info: 'Once a battle: the stored jewels burst on the enemy servant for 30–54 damage' },
    rune: { n: 'Rune Ward', mp: 12, cd: 3, tg: 'own', info: 'The next hit on your servant (within 3 turns) loses 34–61% of its damage' },
    reinforce: { n: 'Reinforcement', mp: 14, cd: 3, tg: 'own', info: 'Your servant: attack +13–20% and defence +10–13% for 3 turns' },
    ward: { n: 'Bounded Field', mp: 14, cd: 3, tg: 'me', info: 'You: a 33–60 shield; attacks on you get through 10–25 points less often for 2 turns' },
    heal: { n: 'Healing', mp: 18, cd: 3, tg: 'own', info: 'Heals your servant for 26–44' },
    suggest: { n: 'Suggestion', mp: 14, cd: 3, tg: 'foe', info: '33–57%: the enemy servant, dazed, plays a random card this turn and hits 15% weaker (Magic Resistance resists)' },
    curse: { n: 'Curse', mp: 14, cd: 3, tg: 'foe', info: 'The enemy servant loses 6–12 HP at the end of each turn, for 3 turns' },
    alchemy: { n: 'Transmutation', mp: 12, cd: 3, tg: 'own', info: "Clears your servant's ailments and gives it 12–24 mana" },
    familiar: { n: 'Familiar Scout', mp: 6, cd: 3, tg: 'foe', info: 'Your familiar watches the enemy servant: intel +20–35' },
    necro: { n: 'Life Drain', mp: 18, cd: 3, tg: 'foe', info: 'Takes 9–18 HP from the enemy servant and gives it to yours' },
    puppet: { n: 'Puppet Decoy', mp: 10, cd: 3, tg: 'me', info: 'The next attack on you strikes a doll instead; while the doll draws eyes, your servant: defence +8–14% for 2 turns' },
    astro: { n: 'Foresight', mp: 8, cd: 2, tg: 'own', info: 'This turn, a clash your servant loses is a draw instead' },
    baptism: { n: 'Baptism Rite', mp: 14, cd: 3, tg: 'foe', info: 'Strips 1–2 boosts from the enemy servant; burns an Avenger for 12–24' },
    pin: { n: 'Shadow Pin', mp: 8, cd: 3, tg: 'foe', info: 'Black Keys pin its shadow: the enemy servant cannot advance, retreat or escape this turn' },
    charm: { n: 'Charm Gaze', mp: 16, cd: 3, tg: 'foe', info: '25–46%: the enemy servant cannot act this turn (Magic Resistance resists)' },
    bindM: { n: 'Binding Spell', mp: 22, cd: 4, tg: 'foe', info: '25–46%: the enemy servant cannot act this turn (Magic Resistance resists)' },
    eye: { n: 'Mystic Eyes', mp: 10, cd: 0, once: 1, tg: 'foe', info: "Once a battle: the enemy servant's agility drops a rank and its defence falls 8–14% for 3 turns" },
    // co-op magic research (index.html CW_RES): spells a master works out during the war
    snare: { n: 'Snare Circle', mp: 10, cd: 3, tg: 'foe', info: 'A trap of runes under the enemy servant: 8–17 damage, it cannot advance, retreat or escape this turn, its agility drops a rank for 2 turns' },
    aegis: { n: 'Fortress Field', mp: 16, cd: 4, tg: 'own', info: 'A bounded field around your servant: a 25–52 shield for 3 turns' },
    transfer: { n: 'Mana Transfer Rite', mp: 16, cd: 4, tg: 'own', info: 'Your circuits pour into your servant: Noble Phantasm gauge +15–30, attack +6–12% for 2 turns' },
    scry: { n: 'Scrying Circle', mp: 8, cd: 3, tg: 'foe', info: 'Reads the enemy servant: intel +12–24, its defence falls 5–10% for 2 turns' },
    // co-op lineages (index.html ARTS, co-op lives only): Time Alter · gravity · imaginary numbers · Projection · spirit evocation
    accel: { n: 'Time Alter', mp: 16, cd: 4, tg: 'own', info: 'Your servant’s time runs double: faster, and evasion +6–12% for 2 turns' },
    gravity: { n: 'Gravity Press', mp: 14, cd: 3, tg: 'foe', info: 'Weight crushes the enemy servant: 7–16 damage, its agility drops a rank and its attack falls 5–9% for 2 turns' },
    shade: { n: 'Shadow Veil', mp: 12, cd: 3, tg: 'foe', info: 'Imaginary-number shadows wrap the enemy servant: its evasion falls 14–26% and it takes 4–7% more damage for 2 turns' },
    trace: { n: 'Trace On', mp: 12, cd: 2, tg: 'foe', info: 'Projection: a traced blade flies at the enemy servant for 9–21 damage; from level 3 your servant also wields a copy (attack +8% for 2 turns)' },
    wisp: { n: 'Spirit Call', mp: 10, cd: 2, tg: 'foe', info: 'Called spirits harry the enemy servant for 6–12 damage and give your servant 6–12 mana' },
    bajiquan: { n: 'Bajiquan', mp: 0, cd: 0, once: 1, close: 1, tg: 'foe', info: 'Once a battle, face to face: you strike the enemy servant yourself for 13–28' },
  };
  // Arts that work by themselves (levels 1–4)
  const PASSIVE = {
    agent: { n: 'Executor body arts', info: 'Damage you take is 25–50% lower' },
    anshou: { n: 'Hidden weapons', info: 'Your attacks on the enemy master get through 5–15 points more often' },
    sword: { n: 'Swordsmanship', info: 'The first blow that would reach you is parried' },
    regen: { n: 'Regeneration', info: 'You heal 4–7 HP at the end of each turn' },
    exorcism: { n: 'Exorcism', info: 'Your servant deals 10% more to an Avenger' },
    layered: { n: 'Layered Wards', info: 'Damage you take is 10–25% lower (research)' },
    thrift: { n: 'Circuit Discipline', info: 'Your spells cost 10–25% less mana (research)' },
  };
  // The bond between a master and its servant (co-op: the relationship of the life — affection or friendship, stages 1–3).
  // Affection protects the master; friendship fights in step. Stage names as the game shows them
  const BOND = { love: ['', 'Fondness', 'Longing', 'Lovers'], friend: ['', 'Comrades', 'Best friends', 'Soulmates'] };
  const bondOf = u => u && u.bond ? u.bond : null;
  const bondNp = u => { const b = bondOf(u); return !b ? 0 : b.t === 'friend' ? (b.s >= 2 ? 0.12 : 0.05) : 0.05; };   // NP charge
  const BOOSTS = ['atk', 'def', 'eva', 'evaR', 'all', 'shield', 'npUp', 'crit', 'spd', 'regen', 'acc', 'npFast'];
  const AILMENTS = ['weaken', 'weakenAtk', 'poison', 'noheal', 'blind', 'stun', 'confuse', 'pin', 'agiDown', 'expose'];
  // Servant skills that notice an attack on the master
  const SENSE = ['instinct', 'eyeTrue', 'eyeFalse', 'clairvoyance', 'revelation'];
  const SCALE = { unit: 1, army: 1.15, fort: 1.3, world: 1.5 };
  // What a side must know about an enemy servant before a reaction window opens against its Noble Phantasm
  const KNOW = { cls: 45, name: 80 };
  const SEALS = { power: { n: 'Give it everything', info: 'All stats up for 3 turns · servant mana +40' },
    np: { n: 'Release your Noble Phantasm', info: 'The Noble Phantasm can be released this turn, stronger' },
    escape: { n: 'Come back', info: 'Crosses space to the master\'s side. Leaves the battle' },
    endure: { n: 'Endure', info: 'For 2 turns: survives one fatal blow · damage taken down' } };
  // Class matchups (attacker → defender): the knights' triangle, the cavalry's triangle, the extra classes; Berserker hits harder and is hit much harder
  const ADV = { sword: ['lance'], lance: ['bow'], bow: ['sword'], rider: ['caster'], caster: ['shadow'], shadow: ['rider'], judge: ['moon'], moon: ['avenger'], avenger: ['judge'], ego: ['rider', 'caster', 'shadow'] };
  function affinity(a, d) {
    let m = 1;
    if ((ADV[a] || []).includes(d)) m *= 1.3; else if ((ADV[d] || []).includes(a)) m *= 0.8;
    if (a === 'berserk') m *= 1.2; if (d === 'berserk') m *= 1.4;
    return m;
  }
  const RIVALS = [['karna', 'arjuna'], ['achilles', 'hector'], ['artoria', 'mordred'], ['emiya', 'gilgamesh'], ['emiya_alter', 'gilgamesh'], ['cuchulainn', 'emiya'],
    ['lancelot', 'artoria'], ['scathach', 'cuchulainn'], ['siegfried', 'mordred'], ['gilles', 'jeanne'], ['jalter', 'jeanne'], ['kojiro', 'artoria'], ['ushiwaka', 'tamamo']];
  const LORE_NP = [['artoria', 'gilgamesh']];
  const pair = (L, a, b) => L.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
  const rivals = (a, b) => !!a && !!b && a.team !== b.team && pair(RIVALS, a.hero, b.hero);
  const loreClash = (a, b) => rivals(a, b) || pair(LORE_NP, a.hero, b.hero);

  // ---- RNG in the state (mulberry32)
  function rnd(st) { let a = st.rs = (st.rs + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }

  // ---- Setup
  function heroOf(id) { const h = HER.HEROES[id]; if (!h) throw new Error('unknown hero ' + id); return h; }
  const kitOf = id => KIT.K[id] || { np: ['beam', 'B', 'unit'], sk: [], mr: 2 };
  function params(h) { const s = h.s || []; return { str: RV(s[0]), end: RV(s[1]), agi: RV(s[2]), mana: RV(s[3]), luck: RV(s[4]) }; }
  // A skill's duration and cooldown in turns (the kits give seconds of the real-time combat)
  const turnsOf = sec => Math.max(1, Math.round(sec / 6));
  const cdOf = sec => Math.max(2, Math.round(sec / 6));
  function create(setup) {
    const st = { v: 1, t: 1, rs: (setup.seed | 0) || 1, day: !!setup.day, noEscape: !!setup.noEscape, maxTurns: setup.maxTurns || MAX_TURNS, env: { terrain: (setup.env && TERRAIN[setup.env.terrain]) ? setup.env.terrain : 'street', workshop: (setup.env && setup.env.workshop) || null },
      sides: [], units: [], dist: {}, pick: {}, last: {}, win: null, q: null, over: null, ev: [], log: [], seq: 0, phase: 'choose' };
    for (const sd of setup.sides) {
      const team = sd.team || sd.id, m = sd.master || {}, circ = clamp(m.circuits == null ? 50 : m.circuits, 0, 100), body = clamp(m.body | 0, 0, 4);
      const side = { id: sd.id, team, human: !!sd.human, relic: !!(sd.relic || m.relic), know: { ...(sd.know || {}) }, breach: 0, leaks: 0 };
      st.sides.push(side);
      const lv = m.magicLv || {}, magic = [...new Set(m.magic || [])].filter(k => SPELLS[k]).slice(0, MAX_SPELLS);
      const pas = Object.fromEntries(Object.entries(m.pas && typeof m.pas === 'object' ? m.pas : {}).filter(([k]) => PASSIVE[k]).map(([k, v]) => [k, clamp(v | 0 || 1, 1, 4)]));
      const mu = { uid: sd.id + ':m', side: sd.id, team, type: 'ms', name: m.name || 'Master', hpMax: 60 + circ * 0.4 + body * 10, mpMax: 60 + circ * 0.8, mpReg: 6 + circ / 10,
        magic, lv: Object.fromEntries(magic.map(k => [k, clamp(lv[k] | 0 || 1, 1, 4)])), seals: clamp(m.seals == null ? 3 : m.seals, 0, 3), cds: {}, shield: 0, alive: true, pas, used: {}, castT: 0, decoy: 0, veil: null, parry: pas.sword ? 1 : 0,
        kill: m.kill && KILL[m.kill.k] ? { k: m.kill.k, lv: clamp(m.kill.lv | 0 || 1, 1, 3), used: 0 } : null };
      mu.hpMax = Math.round(mu.hpMax); mu.hp = m.hpPct != null ? clamp(Math.round(mu.hpMax * m.hpPct / 100), 1, mu.hpMax) : mu.hpMax; mu.mp = Math.round(mu.mpMax);
      st.units.push(mu);
      (sd.servants || []).slice(0, 1).forEach((sv, k) => {
        const h = heroOf(sv.hero), kit = kitOf(sv.hero), c = CLS[h.cls] || CLS.sword, P = params(h), bal = (KIT.TBAL || {})[h.id] || 1;
        const np = kit.np || ['beam', 'B', 'unit'];
        const u = { uid: sd.id + ':' + k, side: sd.id, team, type: 'sv', hero: h.id, name: h.name, cls: h.cls, P, ranged: !!c.ranged, mr: kit.mr != null ? kit.mr : c.mr,
          fem: !!h.fem, sk: (kit.sk || []).filter(id => KIT.SKILLS[id]).slice(0, 3), np: { t: np[0], rank: np[1], r: RV(np[1]), k: np[2] || 'unit', f: np[3] || [], name: h.np || 'Noble Phantasm' },
          hpMax: Math.round((250 + P.end * 50) * bal), bal, sm: sv.sm == null ? 80 : clamp(sv.sm, 0, 100), gauge: 0, trust: sv.trust == null ? 50 : clamp(sv.trust, 0, 100),
          buffs: [], cds: {}, alive: true, gone: false, dmgTaken: 0, usedRevive: false, guard: false, ab: 1, orphan: null,
          bond: sv.bond && BOND[sv.bond.t] && (sv.bond.s | 0) >= 1 ? { t: sv.bond.t, s: clamp(sv.bond.s | 0, 1, 3) } : null, bondUsed: 0 };
        u.hp = sv.hpPct != null ? clamp(Math.round(u.hpMax * sv.hpPct / 100), 1, u.hpMax) : u.hpMax;
        st.units.push(u);
      });
    }
    const sv = st.units.filter(u => u.type === 'sv');
    for (let i = 0; i < sv.length; i++) for (let j = i + 1; j < sv.length; j++) if (sv[i].team !== sv[j].team) st.dist[dk(sv[i].side, sv[j].side)] = setup.startDist && RANGES.includes(setup.startDist) ? setup.startDist : 'mid';
    for (const a of sv) for (const b of sv) if (a !== b && rivals(a, b) && a.side < b.side) emit(st, { e: 'lore', what: 'rivals', unit: a.uid, tgt: b.uid });
    emit(st, { e: 'turn', t: st.t });
    return st;
  }
  const dk = (a, b) => a < b ? a + '|' + b : b + '|' + a;
  const U = (st, uid) => st.units.find(u => u.uid === uid);
  const sideOf = (st, id) => st.sides.find(s => s.id === id);
  const servantOf = (st, id) => st.units.find(u => u.side === id && u.type === 'sv');
  const masterOf = (st, id) => st.units.find(u => u.side === id && u.type === 'ms');
  const live = u => !!u && u.alive && !u.gone;
  const foeSides = (st, id) => { const me = sideOf(st, id); return st.sides.filter(s => s.team !== me.team && live(servantOf(st, s.id))); };
  const distOf = (st, a, b) => st.dist[dk(a, b)] || 'mid';
  function emit(st, e) { e.t = st.t; e.i = ++st.seq; st.ev.push(e); st.log.push(e); if (st.log.length > 4000) st.log.splice(0, st.log.length - 4000); }

  // ---- Buffs (in turns)
  const bsum = (u, k) => u.buffs.reduce((s, b) => s + (b.k === k ? b.v : 0), 0);
  const hasB = (u, k) => u.buffs.some(b => b.k === k);
  function buff(st, u, k, v, turns, src) {
    const old = u.buffs.find(b => b.k === k && b.src === src);
    if (old) { old.v = Math.max(old.v, v); old.turns = Math.max(old.turns, turns); } else u.buffs.push({ k, v, turns, src: src || k });
  }
  function eff(st, u) {
    const lowSm = u.sm <= 0 ? 0.7 : u.sm < 15 ? 0.88 : 1;
    let atk = 1 + bsum(u, 'atk') + bsum(u, 'all') - bsum(u, 'weakenAtk');
    if (u.cls === 'avenger') atk += (1 - u.hp / u.hpMax) * 0.4;
    const inWs = !!st.env.workshop && u.side === st.env.workshop && u.cls === 'caster';
    if (inWs) atk += 0.1;
    let def = bsum(u, 'def') + bsum(u, 'all') * 0.6 - bsum(u, 'weaken') - bsum(u, 'expose');
    if (inWs) def += 0.15;
    if (u.cls === 'judge') def += 0.1;   // a Ruler's authority
    const spd = agiOf(u) + (bsum(u, 'spd') + bsum(u, 'all') * 0.5) * 3 - (u.cls === 'berserk' ? 0.3 : 0) + (u.cls === 'rider' ? 1 : 0);   // Riding
    // class traits in turns: an Assassin is hard to pin down (Presence Concealment), a Rider on its mount a little
    let eva = bsum(u, 'eva') - bsum(u, 'blind') + (u.cls === 'shadow' ? 0.12 : u.cls === 'rider' ? 0.06 : 0);
    if (st.marble && u.type === 'sv') { const M = MARBLE[st.marble.hero], own = st.marble.team === u.team;   // inside a Reality Marble
      if (M.atk) atk += own ? (st.marble.by === u.uid ? M.atk[0] : 0) : M.atk[1];
      if (M.def && own && st.marble.by === u.uid) def += M.def[0];
      if (M.noEva && !own) eva = -1; }
    return { atk: Math.max(0.2, atk) * lowSm * u.bal, def: clamp(def, -0.6, 0.85), spd, eva, crit: bsum(u, 'crit'), low: lowSm };
  }

  const agiOf = u => u.P.agi - bsum(u, 'agiDown');   // Mystic Eyes slow it
  // ---- Class abilities · attacks on a master
  const isCard = c => !!CARD[c];
  const abReady = (st, u) => !!ABIL[u.cls] && st.t >= (u.ab || 0);
  function abUse(st, u, x) { const A = ABIL[u.cls]; if (A.cd) u.ab = st.t + A.cd; emit(st, { e: 'ability', unit: u.uid, k: u.cls, n: A.n, ...(x || {}) }); }
  // How likely an attack on side d's master gets through: the attacker's agility against the guarding servant's (10 points a rank),
  // luck moves it a little (5 points a rank); a servant that senses danger (Instinct · Mind's Eye · Clairvoyance · Revelation),
  // an Archer's eyes and a Ruler's insight notice more. Always 20–80 %; with no servant able to step in, 80 %
  function reachMaster(st, agi, luck, d, bonus = 0) {
    const x = servantOf(st, d), m = masterOf(st, d); if (!live(m)) return 0;
    const veil = m.veil && m.veil.t >= st.t ? m.veil.v : 0;   // Bounded Field
    if (!live(x) || hasB(x, 'stun')) return Math.round(clamp(0.8 - veil, 0.2, 0.8) * 100) / 100;
    let p = 0.5 + (agi - agiOf(x)) * 0.1 + (luck - x.P.luck) * 0.05 + bonus - veil;
    if (x.sk.some(k => SENSE.includes(k))) p -= 0.1;
    if (x.cls === 'bow' || x.cls === 'judge') p -= 0.1;
    const b = bondOf(x); if (b && b.t === 'love' && b.s >= 2) p -= b.s >= 3 ? 0.15 : 0.1;   // Longing · Lovers: it watches over its master
    return Math.round(clamp(p, 0.2, 0.8) * 100) / 100;
  }
  const killAgi = k => KILL[k.k].agi + (k.lv - 1) * 0.5;
  const anshou = m => m.pas && m.pas.anshou ? 0.05 + (m.pas.anshou - 1) / 30 : 0;   // Hidden weapons: 5–15 points
  const spellCost = (u, M, m) => Math.round(M.mp * (u && u.cls === 'caster' ? 0.7 : 1) * (m && m.pas && m.pas.thrift ? 0.95 - m.pas.thrift * 0.05 : 1));   // + Circuit Discipline   // Caster: Territory Creation makes magecraft cheaper

  // ---- Choosing
  // What a side may do this turn (for the UI and for validation)
  function options(st, id) {
    const u = servantOf(st, id), m = masterOf(st, id), out = { cmds: [], skills: [], magic: [], seals: [], targets: foeSides(st, id).map(s => s.id) };
    if (!live(u)) return out;
    const stun = hasB(u, 'stun');
    for (const c of CMDS) {
      let ok = !stun, why = stun ? 'Bound — it cannot act this turn' : '';
      if (ok && c === 'np' && u.gauge < 100) { ok = false; why = `Noble Phantasm gauge ${Math.floor(u.gauge)}%`; }
      if (ok && c === 'advance' && out.targets.every(t => distOf(st, id, t) === 'close')) { ok = false; why = 'Already face to face'; }
      if (ok && c === 'retreat' && out.targets.every(t => distOf(st, id, t) === 'far')) { ok = false; why = 'Already at the far end'; }
      if (ok && c === 'escape' && st.noEscape) { ok = false; why = 'There is no retreat from this battle'; }
      if (ok && c === 'escape' && out.targets.some(t => distOf(st, id, t) !== 'far')) { ok = false; why = 'Only from far away'; }
      if (ok && foeMarble(st, u) && (c === 'escape' || (foeMarble(st, u).maze && (c === 'advance' || c === 'retreat')))) { ok = false; why = c === 'escape' ? `Trapped inside ${foeMarble(st, u).n}` : 'Lost in the labyrinth'; }
      if (ok && u.cls === 'berserk' && (c === 'guard' || c === 'retreat')) { ok = false; why = 'Mad Enhancement: it will not hold back'; }
      out.cmds.push({ k: c, ok, why, ...(isCard(c) ? { beats: BEATS[c] } : {}) });
    }
    if (ABIL[u.cls]) { const A = ABIL[u.cls], left = (u.ab || 0) - st.t;
      let ok = !A.act || !stun, why = left > 0 ? `Ready in ${left} turn${left > 1 ? 's' : ''}` : stun && A.act ? 'Bound' : '';
      if (left > 0) ok = false;
      if (ok && u.cls === 'rider' && out.targets.every(t => distOf(st, id, t) === 'close')) { ok = false; why = 'Already face to face'; }
      const chance = u.cls === 'shadow' ? Object.fromEntries(out.targets.filter(t => live(masterOf(st, t))).map(t => [t, reachMaster(st, u.P.agi, u.P.luck, t)])) : undefined;
      if (ok && chance && !Object.keys(chance).length) { ok = false; why = 'No master within reach'; }
      out.ab = { k: u.cls, n: A.n, info: A.info, act: !!A.act, ok, why, ...(chance ? { chance } : {}) }; }
    for (const id2 of u.sk) { const S = KIT.SKILLS[id2], cd = (u.cds[id2] || 0) - st.t;
      out.skills.push({ k: id2, n: S.n, info: S.info, sm: S.sm, ok: cd <= 0 && u.sm >= S.sm && !stun, why: cd > 0 ? `Ready in ${cd} turn${cd > 1 ? 's' : ''}` : u.sm < S.sm ? `Servant mana ${Math.floor(u.sm)} / ${S.sm}` : stun ? 'Bound' : '' }); }
    if (live(m)) {
      for (const k of m.magic) { const M = SPELLS[k], cd = (m.cds[k] || 0) - st.t, cost = spellCost(u, M, m);
        const why = m.castT === st.t ? 'One spell a turn' : M.once && m.used[k] ? 'Used in this battle' : cd > 0 ? `Ready in ${cd} turn${cd > 1 ? 's' : ''}` : m.mp < cost ? `Mana ${Math.floor(m.mp)} / ${cost}`
          : M.tg === 'foe' && !out.targets.length ? 'No enemy servant' : M.close && !out.targets.some(t => distOf(st, id, t) === 'close') ? 'Only face to face' : '';
        out.magic.push({ k, n: M.n, info: M.info, mp: cost, lv: m.lv[k], tg: M.tg, ok: !why, why }); }
      if (m.kill) { const K = KILL[m.kill.k], cd = (m.cds.kill || 0) - st.t, out2 = K.uses && m.kill.used >= K.uses;
        const chance = Object.fromEntries(out.targets.filter(t => live(masterOf(st, t))).map(t => [t, reachMaster(st, killAgi(m.kill), 3, t, anshou(m))]));
        out.kill = { k: m.kill.k, n: K.n, info: K.info, lv: m.kill.lv, chance, ok: !out2 && cd <= 0 && Object.keys(chance).length > 0,
          why: out2 ? 'Used up in this battle' : cd > 0 ? `Ready in ${cd} turn${cd > 1 ? 's' : ''}` : Object.keys(chance).length ? '' : 'No master within reach' }; }
      // Talk: the master calls across the field to stop the fight (two sides only, never where there is no retreat). Against an NPC pair
      // the words land or not by the bond (the servant's trust and bond with its master) and how the fight is going; against another
      // master it is an offer, and their side may accept the truce next turn
      { const fs = foeSides(st, id); if (st.sides.length === 2 && fs.length === 1 && !st.noEscape) { const f = fs[0], x = servantOf(st, f.id), left = (m.talkT || 0) - st.t;
        const why = left > 0 ? `Ready in ${left} turn${left > 1 ? 's' : ''}` : !f.human && x && x.cls === 'berserk' ? 'A Berserker will not listen' : !live(x) ? 'No one to talk to' : '';
        out.talk = { ok: !why, why, human: !!f.human, ...(f.human ? {} : { chance: talkChance(st, id, f.id) }) };
        if (st.offer && st.offer.to === id && st.offer.t === st.t - 1) out.truce = { ok: true, from: st.offer.from }; } }
      for (const k of Object.keys(SEALS)) { const no = k === 'escape' && st.noEscape; out.seals.push({ k, n: SEALS[k].n, info: SEALS[k].info, ok: m.seals > 0 && !no, why: no ? 'There is no retreat from this battle' : m.seals > 0 ? '' : 'No Command Seals left' }); }
    }
    return out;
  }
  // Store a side's choice for this turn (invalid parts are dropped; a missing command becomes Guard at resolve time)
  function choose(st, id, c) {
    if (st.over || st.phase !== 'choose') return false;
    const sd = sideOf(st, id); if (!sd || !c || typeof c !== 'object') return false;
    const o = options(st, id), pick = {}, u = servantOf(st, id);
    const cmd = o.cmds.find(x => x.k === c.cmd);
    if (cmd && (cmd.ok || (c.cmd === 'np' && c.master && c.master.k === 'seal' && c.master.seal === 'np' && o.seals.some(s => s.ok)))) pick.cmd = c.cmd;
    if (c.tgt && o.targets.includes(c.tgt)) pick.tgt = c.tgt;
    if (c.ab && o.ab && o.ab.act && o.ab.ok && isCard(pick.cmd)) {   // a class ability rides on a card
      pick.ab = 1;
      if (u.cls === 'shadow') { pick.at = 'm'; if (!(pick.tgt && o.ab.chance[pick.tgt] != null)) pick.tgt = Object.keys(o.ab.chance)[0]; }
      if (u.cls === 'ego') { if (isCard(c.alt) && c.alt !== pick.cmd) pick.alt = c.alt; else delete pick.ab; }
    }
    if (c.skill && o.skills.some(s => s.k === c.skill && s.ok)) pick.skill = c.skill;
    if (c.master && c.master.k === 'spell' && o.magic.some(s => s.k === c.master.spell && s.ok)) pick.master = { k: 'spell', spell: c.master.spell };
    if (c.master && c.master.k === 'seal' && o.seals.some(s => s.k === c.master.seal && s.ok)) pick.master = { k: 'seal', seal: c.master.seal };
    if (c.master && c.master.k === 'kill' && o.kill && o.kill.ok) pick.master = { k: 'kill' };
    if (c.master && c.master.k === 'talk' && o.talk && o.talk.ok) pick.master = { k: 'talk' };
    if (c.master && c.master.k === 'truce' && o.truce && o.truce.ok) pick.master = { k: 'truce' };
    st.pick[id] = pick;
    return true;
  }
  const chosen = (st, id) => !!st.pick[id];
  const waiting = st => st.phase === 'choose' ? st.sides.filter(s => s.human && live(servantOf(st, s.id)) && !st.pick[s.id]).map(s => s.id) : st.win ? st.win.sides.filter(s => !st.win.choice[s]) : [];

  // ---- The AI: what a side does on its own (an NPC pair, or a player whose time ran out)
  // Card habits: every servant leans to some cards (its class, plus one favourite of its own) and tends to repeat a card that just worked,
  // so a master who reads the battle can predict it (the battle window's read-out shows the cards it played so far).
  const HABIT = { sword: { buster: 1.15 }, bow: { quick: 1.1, arts: 1.1, buster: 0.85 }, lance: { quick: 1.2 }, rider: { quick: 1.2 },
    caster: { arts: 1.35, quick: 0.85, buster: 0.85 }, shadow: { quick: 1.4, buster: 0.75 }, berserk: { buster: 1.5, arts: 0.8, quick: 0.8 }, avenger: { buster: 1.25 },
    judge: { arts: 1.2 }, moon: { arts: 1.3 }, ego: { quick: 1.1, arts: 1.1, buster: 0.9 } };
  const favOf = h => { let x = 0; for (const c of String(h || '')) x = (x * 31 + c.charCodeAt(0)) >>> 0; return ['quick', 'arts', 'buster'][x % 3]; };
  function habit(st, u) {
    const w = { quick: 1, arts: 1, buster: 1, ...(HABIT[u.cls] || {}) }; w[favOf(u.hero)] *= 1.2;
    const mine = st.last && st.last[u.side]; if (mine && w[mine]) w[mine] *= 1.2;   // a card that was just played comes again more often
    return w; }
  function ai(st, id) {
    const u = servantOf(st, id), m = masterOf(st, id), o = options(st, id); if (!live(u)) return {};
    const ok = k => (o.cmds.find(x => x.k === k) || {}).ok;
    const tgt = aiTarget(st, id), t = tgt && servantOf(st, tgt), d = tgt ? distOf(st, id, tgt) : 'mid';
    const r = rnd(st), out = { tgt };
    const hpP = u.hp / u.hpMax;
    const anyCard = () => ['quick', 'arts', 'buster'][Math.floor(rnd(st) * 3)];
    const lastResort = u.np.f.includes('selfKO');   // a Noble Phantasm that costs the servant's life: only at the very end
    // An NPC pair that sees it is losing tries to get away (not a player's servant on auto, not a Berserker, never where there is no retreat):
    // it pulls back to long range, then runs; near the end its master may spend a Command Seal to call it back
    const tHp = t ? t.hp / t.hpMax : 1, sd0 = sideOf(st, id), fin = t && tHp < 0.3 && ok('np');
    const losing = !!t && !(sd0 && sd0.human) && !st.noEscape && u.cls !== 'berserk' && !fin && (hpP < 0.22 || (hpP < 0.4 && tHp - hpP > 0.3));
    if (losing) out.flee = 1;
    if (losing && d === 'far' && ok('escape') && r < 0.85) out.cmd = 'escape';
    else if (losing && d !== 'far' && ok('retreat') && r < 0.75) out.cmd = 'retreat';
    else if (ok('np') && t && (lastResort ? hpP < 0.2 && t.hp / t.hpMax < 0.35 : t.hp / t.hpMax < 0.6 || r < 0.7)) out.cmd = 'np';
    else if (u.cls === 'rider' && d !== 'close' && o.ab && o.ab.ok && rnd(st) < 0.8) { out.cmd = anyCard(); out.ab = 1; }   // Charge
    else if (!u.ranged && (u.cls === 'lance' ? d === 'far' : d !== 'close') && ok('advance')) out.cmd = 'advance';
    else if (u.ranged && d === 'close' && r < 0.2 && ok('retreat')) out.cmd = 'retreat';
    else if (hpP < 0.18 && d === 'far' && ok('escape') && r < 0.5) out.cmd = 'escape';
    else if (hpP < 0.25 && ok('retreat') && r < 0.1) out.cmd = 'retreat';
    else {
      const foeNp = t && t.gauge >= 100, lc = tgt && st.last[tgt];
      if (lc && rnd(st) < 0.3) out.cmd = Object.keys(BEATS).find(k => BEATS[k] === lc);   // read the enemy: answer the card it played last
      else {
        const w = { ...habit(st, u), guard: foeNp ? 1.2 : 0.25 };
        const sum = Object.values(w).reduce((a, b) => a + b, 0); let x = rnd(st) * sum;
        for (const [k, v] of Object.entries(w)) { x -= v; if (x <= 0) { out.cmd = k; break; } }
      }
      if (!out.cmd || !ok(out.cmd)) out.cmd = 'arts';
    }
    if (!out.ab && o.ab && o.ab.act && o.ab.ok && isCard(out.cmd) && u.cls !== 'rider') {
      const c = u.cls, pr = c === 'shadow' ? ((o.ab.chance || {})[tgt] >= 0.4 ? 0.5 : 0) : c === 'bow' ? (d !== 'far' ? 0.6 : 0) : 0.6;
      if (rnd(st) < pr) { out.ab = 1; if (c === 'shadow') out.at = 'm'; if (c === 'ego') out.alt = BEATS[BEATS[out.cmd]]; }
    }
    // a skill that fits the moment
    const sk = o.skills.filter(s => s.ok).map(s => s.k);
    const E = id2 => KIT.SKILLS[id2].e, pick1 = es => sk.find(id2 => es.includes(E(id2)));
    let s = null;
    if (t && t.gauge >= 100) s = pick1(['def', 'eva', 'endure', 'shield', 'evaR']);
    if (!s && hpP < 0.45) s = pick1(['heal', 'regen', 'endure', 'def', 'shield']);
    if (!s && out.cmd === 'np') s = pick1(['npUp', 'atk', 'all', 'crit']);
    if (!s && u.gauge < 70) s = pick1(['npFast', 'mana']);
    if (!s && ['quick', 'arts', 'buster'].includes(out.cmd)) s = pick1(['atk', 'all', 'crit', 'expose', 'weaken', 'stun', 'charm', 'brave', 'multi', 'acc', 'blind', 'poison', 'weakenAtk', 'dispel']);
    if (s) out.skill = s;
    // the master
    if (live(m)) {
      const sp = aiSpell(st, id, o, out, t, d, hpP);
      if (o.truce && o.truce.ok && t && hpP <= tHp + 0.1) out.master = { k: 'truce' };   // an offered truce: taken unless it is clearly winning
      else if (out.flee && hpP < 0.15 && m.seals > 0 && o.seals.some(x => x.k === 'escape' && x.ok) && rnd(st) < 0.5) out.master = { k: 'seal', seal: 'escape' };   // losing: call it back
      else if (sp === 'heal' || sp === 'necro' && hpP < 0.45) out.master = { k: 'spell', spell: sp };
      else if (o.kill && o.kill.ok && (o.kill.chance[tgt] || 0) >= 0.3 && rnd(st) < 0.6) out.master = { k: 'kill' };
      else if (sp) out.master = { k: 'spell', spell: sp };
      else if (m.seals > 1 && hpP < 0.25 && rnd(st) < 0.4) out.master = { k: 'seal', seal: 'endure' };
    }
    delete out.flee; return out;
  }
  // which spell fits the moment (null: none); the master casts at most one a turn
  function aiSpell(st, id, o, out, t, d, hpP) {
    const sp = o.magic.filter(x => x.ok).map(x => x.k), has = k => sp.includes(k), r = () => rnd(st);
    if (!sp.length) return null;
    if (hpP < 0.45 && has('heal')) return 'heal';
    if (hpP < 0.45 && has('necro')) return 'necro';
    if (t && t.gauge >= 100 && has('rune')) return 'rune';
    if (t && t.gauge >= 100 && (has('charm') || has('bindM')) && r() < 0.5) return has('charm') ? 'charm' : 'bindM';
    if (t && t.gauge >= 100 && has('suggest') && r() < 0.6) return 'suggest';   // a random card instead of its Noble Phantasm
    if (has('astro') && t && st.last && BEATS[st.last[t.side]] === out.cmd && r() < 0.7) return 'astro';   // it beat this card last turn: foresee the clash
    { const fm = t && masterOf(st, t.side), mm = masterOf(st, id);
      if (has('puppet') && t && !(mm && mm.decoy) && (t.cls === 'shadow' || (fm && fm.kill) || (mm && mm.hp / mm.hpMax < 0.6)) && r() < 0.6) return 'puppet'; }   // a doll where its master stands
    if (has('eye') && t && (['rider', 'shadow', 'lance'].includes(t.cls) || r() < 0.25)) return 'eye';   // slow the fast ones first
    if (out.cmd === 'np' && has('reinforce')) return 'reinforce';
    if (has('bajiquan')) return 'bajiquan';
    if (has('jewel') && t && t.hp / t.hpMax < 0.5) return 'jewel';
    if (has('alchemy') && servantOf(st, id).buffs.some(b => AILMENTS.includes(b.k))) return 'alchemy';
    if (has('baptism') && t && (t.cls === 'avenger' || t.buffs.filter(b => BOOSTS.includes(b.k)).length >= 2)) return 'baptism';
    if (has('familiar') && t && (sideOf(st, id).know[t.side] || 0) < KNOW.name && r() < 0.5) return 'familiar';
    if (has('pin') && t && !servantOf(st, id).ranged !== !t.ranged && r() < 0.4) return 'pin';
    if (has('aegis') && t && t.gauge >= 80 && r() < 0.6) return 'aegis';
    if (has('transfer') && servantOf(st, id).gauge >= 55 && servantOf(st, id).gauge < 100 && r() < 0.5) return 'transfer';
    if (has('snare') && t && ['rider', 'shadow', 'lance'].includes(t.cls) && r() < 0.5) return 'snare';
    if (has('scry') && t && (sideOf(st, id).know[t.side] || 0) < KNOW.name && r() < 0.4) return 'scry';
    if (has('accel') && t && t.gauge >= 80 && r() < 0.5) return 'accel';
    if (has('gravity') && t && ['rider', 'shadow', 'lance'].includes(t.cls) && r() < 0.5) return 'gravity';
    if (has('wisp') && servantOf(st, id).sm < 45 && r() < 0.6) return 'wisp';
    const pool = ['curse', 'gandr', 'suggest', 'astro', 'reinforce', 'eye', 'ward', 'puppet', 'necro', 'snare', 'aegis', 'transfer', 'scry', 'accel', 'gravity', 'shade', 'trace', 'wisp'].filter(has);
    if (pool.length && r() < 0.55) return pool[Math.floor(r() * pool.length)];
    return null;
  }
  function aiTarget(st, id) {
    const fs = foeSides(st, id); if (!fs.length) return null;
    let best = fs[0], bv = -1;
    for (const s of fs) { const x = servantOf(st, s.id), me = servantOf(st, id); const v = (1 - x.hp / x.hpMax) + (rivals(me, x) ? 0.5 : 0) + (distOf(st, id, s.id) === 'close' ? 0.2 : 0); if (v > bv) { bv = v; best = s; } }
    return best.id;
  }

  // ---- Resolving a turn: a queue of steps; a Noble Phantasm may stop it for a reaction window
  function resolve(st) {
    if (st.over) return 'over';
    st.ev = [];
    if (st.phase === 'choose') {
      for (const s of st.sides) if (live(servantOf(st, s.id)) && !st.pick[s.id]) st.pick[s.id] = s.human ? autoPick(st, s.id) : ai(st, s.id);
      for (const s of st.sides) { const p = st.pick[s.id]; if (p && !p.tgt) p.tgt = aiTarget(st, s.id); }
      emit(st, { e: 'chosen', picks: JSON.parse(JSON.stringify(st.pick)) });
      st.q = plan(st); st.phase = 'resolve';
    }
    if (st.phase === 'window') { closeWindow(st); st.phase = 'resolve'; }
    while (st.q.length) {
      const step = st.q.shift();
      const r = runStep(st, step);
      if (st.over) return 'over';
      if (r === 'window') { st.phase = 'window'; return 'window'; }
    }
    endTurn(st);
    return st.over ? 'over' : 'turn';
  }
  // A player who did not choose in time: the servant decides (its own judgement, like the AI)
  function habitOf(st, id) { const u = servantOf(st, id); if (!u) return null; const w = habit(st, u), sum = w.quick + w.arts + w.buster; return { quick: w.quick / sum, arts: w.arts / sum, buster: w.buster / sum, fav: favOf(u.hero) }; }
  function autoPick(st, id) { const p = ai(st, id); p.auto = 1; delete p.master; return p; }
  function plan(st) {
    const q = [], P = st.pick;
    for (const s of st.sides) if (P[s.id] && P[s.id].master) q.push({ k: 'master', side: s.id });
    for (const s of st.sides) if (P[s.id] && P[s.id].skill) q.push({ k: 'skill', side: s.id });
    const charge = id => P[id] && P[id].ab && servantOf(st, id).cls === 'rider';
    const moving = id => P[id] && (['advance', 'retreat', 'escape'].includes(P[id].cmd) || charge(id));
    // Lancer · Hold the line: its card lands before an enemy's step
    for (const s of st.sides) { const p = P[s.id], u = servantOf(st, s.id);
      if (p && live(u) && u.cls === 'lance' && isCard(p.cmd) && abReady(st, u) && p.tgt && moving(p.tgt)) { p.done = 1; q.push({ k: 'hit', side: s.id, hold: 1 }); } }
    for (const s of st.sides) if (moving(s.id)) q.push({ k: 'move', side: s.id, as: charge(s.id) ? 'advance' : null });
    const by = c => st.sides.filter(s => P[s.id] && P[s.id].cmd === c).map(s => s.id);
    // Noble Phantasms: fastest first (ties: the seeded coin); then the cards meet (rock-paper-scissors)
    const order = ids => ids.map(id => ({ id, v: eff(st, servantOf(st, id)).spd + rnd(st) * 0.5 })).sort((a, b) => b.v - a.v).map(x => x.id);
    for (const id of order(by('np'))) q.push({ k: 'np', side: id });
    q.push({ k: 'cards' });
    // Archer · Parting shot: after its card, a step back
    for (const s of st.sides) if (P[s.id] && P[s.id].ab && servantOf(st, s.id).cls === 'bow') q.push({ k: 'move', side: s.id, as: 'retreat' });
    return q;
  }
  function runStep(st, s) {
    const P = st.pick[s.side], u = s.side && servantOf(st, s.side);
    if (s.k === 'cards') return cardPhase(st);
    if (!live(u) && s.k !== 'master') return;
    if (s.k === 'master') return masterAct(st, s.side, P);
    if (hasB(u, 'stun') && s.k !== 'master') { if (!s.stunTold) emit(st, { e: 'bound', unit: u.uid }); return; }
    if (s.k === 'skill') return useSkill(st, u, P.skill, P.tgt);
    if (s.k === 'move') return move(st, u, P, s.as);
    if (s.k === 'hit') { const t = servantOf(st, P.tgt); if (s.hold && live(t) && reach(st, u, P.tgt)) { abUse(st, u, { tgt: t.uid }); strike(st, u, P.tgt, P.cmd, null, { hold: 1 }); } else if (s.hold) P.done = 0; return; }
    if (s.k === 'np') return npStep(st, u, P, s);
  }

  // ---- The master's action
  function masterAct(st, id, P) {
    const m = masterOf(st, id), u = servantOf(st, id), a = P.master; if (!live(m) || !a) return;
    const t = P.tgt && servantOf(st, P.tgt);
    if (a.k === 'seal') {
      if (m.seals <= 0) return; m.seals--;
      emit(st, { e: 'seal', unit: u.uid, seal: a.seal, n: SEALS[a.seal].n, left: m.seals });
      if (a.seal === 'power') { buff(st, u, 'all', 0.3, 3, 'seal'); u.sm = clamp(u.sm + 40, 0, 100); u.buffs = u.buffs.filter(b => b.k !== 'stun'); }
      if (a.seal === 'np') { u.gauge = 100; u.sealNp = st.t; u.buffs = u.buffs.filter(b => b.k !== 'stun'); }
      if (a.seal === 'endure') { buff(st, u, 'endure', 1, 2, 'seal'); buff(st, u, 'def', 0.3, 2, 'sealD'); }
      if (a.seal === 'escape') { u.gone = true; emit(st, { e: 'escape', unit: u.uid, how: 'seal' }); checkOver(st); }
      return;
    }
    if (a.k === 'talk') {
      const f = foeSides(st, id)[0]; if (!f || !u) return; m.talkT = st.t + 3;
      if (f.human) { st.offer = { from: id, to: f.id, t: st.t }; emit(st, { e: 'talk', unit: u.uid, side: id, to: f.id, how: 'offer' }); return; }
      const p = talkChance(st, id, f.id), ok = rnd(st) < p;
      emit(st, { e: 'talk', unit: u.uid, side: id, to: f.id, how: ok ? 'agree' : 'refuse', p });
      if (ok) truceEnd(st); return;
    }
    if (a.k === 'truce') { const o = st.offer; if (!o || o.to !== id || !u) return; st.offer = null; emit(st, { e: 'talk', unit: u.uid, side: id, to: o.from, how: 'accept' }); truceEnd(st); return; }
    if (a.k === 'kill') {   // a master art at the enemy master (Black Keys · the gun · the exorcist's blade)
      const k = m.kill, K = k && KILL[k.k], d = P.tgt, tm = d && masterOf(st, d), x = d && servantOf(st, d); if (!K || !live(tm)) return;
      m.cds.kill = st.t + K.cd; k.used++;
      const p = reachMaster(st, killAgi(k), 3, d, anshou(m)), ok = rnd(st) < p;
      if (ok && tm.decoy) { tm.decoy = 0; emit(st, { e: 'kill', unit: m.uid, k: k.k, n: K.n, tgt: tm.uid, ok: 0, p, v: 0 }); emit(st, { e: 'decoy', unit: tm.uid, by: m.uid }); return; }   // Puppet Decoy
      const ev = { e: 'kill', unit: m.uid, k: k.k, n: K.n, tgt: tm.uid, ok: ok ? 1 : 0, p, v: 0, ...(!ok && live(x) ? { cover: x.uid } : {}) }; emit(st, ev);
      if (ok) ev.v = hurt(st, m, tm, K.hit + k.lv * 2, { raw: 1 });
      else if (live(x)) ev.v = hurt(st, null, x, 8 + k.lv * 4, { raw: 1 });   // its servant saw it coming and took the blow
      return;
    }
    spell(st, id, a.spell, P.tgt);
  }
  // A spell takes effect at once (cast) or as the master's action of the AI. Returns false if it could not be cast
  function spell(st, id, k, tgtSide) {
    const m = masterOf(st, id), u = servantOf(st, id), M = SPELLS[k]; if (!M || !live(m) || !live(u)) return false;
    const o = options(st, id), x = o.magic.find(y => y.k === k); if (!x || !x.ok) return false;
    if (M.tg === 'foe') { const ts = M.close ? o.targets.filter(t2 => distOf(st, id, t2) === 'close') : o.targets; if (!ts.includes(tgtSide)) tgtSide = ts.includes(aiTarget(st, id)) ? aiTarget(st, id) : ts[0]; }
    const t = M.tg === 'foe' ? servantOf(st, tgtSide) : null; if (M.tg === 'foe' && !live(t)) return false;
    const lv = m.lv[k] || 1, cost = spellCost(u, M, m), f = 0.85 + lv * 0.1;
    m.mp -= cost; m.castT = st.t; if (M.cd) m.cds[k] = st.t + M.cd; if (M.once) m.used[k] = 1;
    const ev = { e: 'spell', unit: m.uid, spell: k, n: M.n, tgt: (t || (M.tg === 'me' ? m : u)).uid, ok: 1 }; emit(st, ev);
    const chance = p => { const ok = rnd(st) < p; ev.ok = ok ? 1 : 0; ev.p = Math.round(p * 100) / 100; return ok; };
    switch (k) {
      case 'heal': ev.v = Math.round(20 + lv * 6); u.hp = Math.min(u.hpMax, u.hp + ev.v); break;
      case 'reinforce': buff(st, u, 'atk', 0.12 * f, 3, 'reinf'); buff(st, u, 'def', 0.1 * f, 3, 'reinfD'); break;
      case 'ward': m.shield = Math.max(m.shield, Math.round(24 + lv * 9)); m.veil = { t: st.t + 1, v: 0.05 + lv * 0.05 }; buff(st, u, 'def', 0.08 * f, 2, 'ward'); break;
      case 'rune': buff(st, u, 'rune', 0.25 + lv * 0.09, 3, 'rune'); break;
      case 'astro': buff(st, u, 'foresee', 1, 1, 'astro'); break;
      case 'alchemy': { const n = u.buffs.filter(b => AILMENTS.includes(b.k)).length; u.buffs = u.buffs.filter(b => !AILMENTS.includes(b.k)); ev.v = 8 + lv * 4; ev.n2 = n; u.sm = clamp(u.sm + ev.v, 0, 100); break; }
      case 'puppet': m.decoy = 1; buff(st, u, 'def', 0.08 * f, 2, 'puppet'); break;
      case 'gandr': ev.v = hurt(st, null, t, 7 + lv * 3, { raw: 1 }); buff(st, t, 'weaken', 0.08 * f, 2, 'gandr'); break;
      case 'jewel': ev.v = hurt(st, null, t, 22 + lv * 8, { raw: 1 }); break;
      case 'bajiquan': ev.v = hurt(st, m, t, 8 + lv * 5, { raw: 1 }); break;
      case 'necro': { ev.v = hurt(st, null, t, 6 + lv * 3, { raw: 1 }); if (!hasB(u, 'noheal')) u.hp = Math.min(u.hpMax, u.hp + ev.v); ev.heal = ev.v; break; }
      case 'curse': buff(st, t, 'poison', 4 + lv * 2, 3, 'curse'); break;
      case 'suggest': if (chance(clamp(0.25 + lv * 0.08 - t.mr * 0.05, 0.05, 0.62))) { buff(st, t, 'confuse', 1, 1, 'suggest'); buff(st, t, 'weakenAtk', 0.15, 1, 'suggest'); } break;
      case 'charm': case 'bindM': if (chance(clamp(0.18 + lv * 0.07 - t.mr * 0.06, 0.05, 0.55))) buff(st, t, 'stun', 1, 1, 'bind'); break;
      case 'pin': buff(st, t, 'pin', 1, 1, 'pin'); break;
      case 'snare': ev.v = hurt(st, null, t, 5 + lv * 3, { raw: 1 }); buff(st, t, 'pin', 1, 1, 'snare'); buff(st, t, 'agiDown', 1, 2, 'snare'); break;
      case 'aegis': ev.v = Math.round(16 + lv * 9); buff(st, u, 'shield', ev.v, 3, 'aegis'); break;
      case 'transfer': ev.v = Math.round(10 + lv * 5); u.gauge = clamp(u.gauge + ev.v, 0, 100); buff(st, u, 'atk', 0.06 * f, 2, 'transfer'); break;
      case 'scry': { const sd = sideOf(st, id), before = sd.know[t.side] || 0, now = clamp(before + 9 + lv * 3, 0, 100); sd.know[t.side] = now; buff(st, t, 'expose', 0.05 * f, 2, 'scry');
        emit(st, { e: 'leak', unit: t.uid, side: id, v: now - before, now, by: 'familiar', cls: before < KNOW.cls && now >= KNOW.cls ? 1 : 0, name: before < KNOW.name && now >= KNOW.name ? 1 : 0 }); break; }
      case 'accel': buff(st, u, 'spd', 0.3, 2, 'accel'); buff(st, u, 'eva', 0.05 * f, 2, 'accelE'); break;
      case 'gravity': ev.v = hurt(st, null, t, 4 + lv * 3, { raw: 1 }); buff(st, t, 'agiDown', 1, 2, 'gravity'); buff(st, t, 'weakenAtk', 0.05 * f, 2, 'gravity'); break;
      case 'shade': buff(st, t, 'blind', 0.1 + lv * 0.04, 2, 'shade'); buff(st, t, 'expose', 0.04 * f, 2, 'shadeX'); break;
      case 'trace': ev.v = hurt(st, null, t, 5 + lv * 4, { raw: 1 }); if (lv >= 3) buff(st, u, 'atk', 0.08, 2, 'trace'); break;
      case 'wisp': ev.v = hurt(st, null, t, 4 + lv * 2, { raw: 1 }); u.sm = clamp(u.sm + 4 + lv * 2, 0, 100); break;
      case 'eye': buff(st, t, 'agiDown', 1, 3, 'eye'); buff(st, t, 'weaken', 0.08 * f, 3, 'eye'); break;
      case 'familiar': { const sd = sideOf(st, id), before = sd.know[t.side] || 0, now = clamp(before + 15 + lv * 5, 0, 100); sd.know[t.side] = now;
        emit(st, { e: 'leak', unit: t.uid, side: id, v: now - before, now, by: 'familiar', cls: before < KNOW.cls && now >= KNOW.cls ? 1 : 0, name: before < KNOW.name && now >= KNOW.name ? 1 : 0 }); break; }
      case 'baptism': { const n = lv >= 3 ? 2 : 1, gone = [];
        for (let i = 0; i < n; i++) { const b = t.buffs.find(y => BOOSTS.includes(y.k)); if (!b) break; gone.push(b.k); t.buffs = t.buffs.filter(y => y !== b); }
        ev.gone = gone; if (t.cls === 'avenger') ev.v = hurt(st, null, t, 8 + lv * 4, { raw: 1 }); break; }
    }
    return true;
  }
  // A side casts a spell at once, while it chooses (the room server records it as an input [turn, 's', side, { spell, tgt }])
  function cast(st, id, k, tgtSide) {
    if (st.over || st.phase !== 'choose' || !sideOf(st, id)) return false;
    st.ev = [];
    return spell(st, id, k, tgtSide);
  }

  // ---- A servant skill
  function useSkill(st, u, id, tgtSide) {
    const S = KIT.SKILLS[id]; if (!S || (u.cds[id] || 0) > st.t || u.sm < S.sm) return;
    u.sm -= S.sm; u.cds[id] = st.t + cdOf(S.cd);
    const d = turnsOf(S.d || 6), t = tgtSide && servantOf(st, tgtSide), self = [u], team = st.units.filter(x => x.type === 'sv' && x.team === u.team && live(x));
    const on = S.tg === 'team' ? team : S.tg === 'enemy' ? (live(t) ? [t] : []) : self;
    const ev = { e: 'skill', unit: u.uid, skill: id, n: S.n, tgt: S.tg === 'enemy' && t ? t.uid : u.uid };
    for (const x of on) switch (S.e) {
      case 'heal': x.hp = Math.min(x.hpMax, x.hp + Math.round(x.hpMax * (S.v > 1 ? S.v / 400 : S.v) )); break;
      case 'mana': x.sm = clamp(x.sm + (S.v > 1 ? S.v : 30), 0, 100); break;
      case 'npFast': x.gauge = clamp(x.gauge + 30, 0, 100); break;
      case 'stun': case 'charm': { const p = clamp((S.v > 1 ? 0.5 : 0.35 + S.v * 0.3) - x.mr * 0.05, 0.1, 0.8); if (rnd(st) < p) { buff(st, x, 'stun', 1, 1, 'skill'); ev.ok = 1; } else { ev.ok = 0; emit(st, { e: 'resist', unit: x.uid, what: S.n }); } break; }
      case 'dispel': x.buffs = x.buffs.filter(b => !['atk', 'def', 'eva', 'all', 'shield', 'endure', 'npUp', 'crit'].includes(b.k)); break;
      case 'dash': if (live(t)) shift(st, u, t.side, -1); break;
      case 'disengage': if (live(t)) shift(st, u, t.side, +1); break;
      case 'shield': buff(st, x, 'shield', Math.round(S.v > 1 ? S.v : 40), d, id); break;
      case 'stealth': buff(st, x, 'eva', 0.5, 1, id); break;
      case 'regen': buff(st, x, 'regen', S.v > 1 ? S.v * 2 : 12, d, id); break;
      case 'poison': buff(st, x, 'poison', S.v > 1 ? S.v * 2 : 12, d, id); break;
      case 'endure': buff(st, x, 'endure', 1, d, id); break;
      case 'taunt': buff(st, x, 'def', 0.2, d, id); break;
      case 'multi': buff(st, x, 'crit', 0.25, d, id); break;
      case 'brave': buff(st, x, 'atk', S.v || 0.3, d, id); buff(st, x, 'crit', 0.15, d, id + 'C'); break;
      case 'evaR': buff(st, x, 'evaR', 1, d, id); break;
      default: buff(st, x, S.e, S.v || 0.2, d, id);   // atk · def · eva · crit · spd · acc · all · npUp · weaken · weakenAtk · expose · blind
    }
    emit(st, ev);
  }
  // What a skill really does in the turn core (the kit's info text is its lore): one plain line for the command panel
  function skillText(id) {
    const S = KIT.SKILLS[id]; if (!S) return '';
    const d = turnsOf(S.d || 6), T = n => n + (n === 1 ? ' turn' : ' turns'), pc = v => Math.round(v * 100) + '%';
    const who = S.tg === 'team' ? 'Your side' : S.tg === 'enemy' ? 'The enemy servant' : 'This servant', v = S.v;
    const x = {
      atk: `${who}: attack +${pc(v || 0.2)} for ${T(d)}`, def: `${who}: damage taken −${pc(v || 0.2)} for ${T(d)}`,
      eva: `${who}: evasion +${pc(v || 0.2)} for ${T(d)}`, crit: `${who}: critical chance +${pc(v || 0.2)} for ${T(d)}`,
      spd: `${who}: speed up for ${T(d)} — acts earlier in the turn`, acc: `${who}: accuracy +${pc(v || 0.2)} for ${T(d)} — the enemy dodges less`,
      all: `${who}: attack, defence and speed up for ${T(d)}`, npUp: `${who}: Noble Phantasm damage +${pc(v || 0.2)} for ${T(d)}`,
      weaken: `Enemy servant: its defence −${pc(v || 0.2)} for ${T(d)}`, weakenAtk: `Enemy servant: its attack −${pc(v || 0.2)} for ${T(d)}`,
      expose: `Enemy servant: it takes ${pc(v || 0.2)} more damage for ${T(d)}`, blind: `Enemy servant: its evasion −${pc(v || 0.2)} for ${T(d)}`,
      heal: `${who}: heals ${pc(v > 1 ? v / 400 : v)} of max HP`, mana: `${who}: restores ${v > 1 ? v : 30} servant mana`,
      npFast: `${who}: Noble Phantasm gauge +30%`, stun: 'Enemy servant: may be stunned for 1 turn (magic resistance lowers the chance)',
      charm: 'Enemy servant: may be charmed and lose its next turn (magic resistance lowers the chance)',
      dispel: 'Enemy servant: strips its attack, defence, evasion, shield and endurance buffs',
      dash: 'Closes one step of distance to the enemy at once', disengage: 'Backs off one step of distance from the enemy',
      shield: `${who}: a barrier that absorbs ${Math.round(v > 1 ? v : 40)} damage, for ${T(d)}`, stealth: `${who}: evasion +50% for 1 turn`,
      regen: `${who}: heals ${v > 1 ? v * 2 : 12} HP at the end of each turn, for ${T(d)}`,
      poison: `Enemy servant: loses ${v > 1 ? v * 2 : 12} HP at the end of each turn, for ${T(d)}`,
      endure: `${who}: survives the next fatal hit with 1 HP (within ${T(d)})`, taunt: `${who}: damage taken −20% for ${T(d)}`,
      multi: `${who}: critical chance +25% for ${T(d)}`, brave: `${who}: attack +${pc(v || 0.3)} and critical chance +15% for ${T(d)}`,
      evaR: `${who}: dodges ranged attacks far more often, for ${T(d)}`,
    }[S.e] || `${who}: ${S.e} for ${T(d)}`;
    return `${x} · mana ${S.sm} · cooldown ${T(cdOf(S.cd))}`;
  }
  // Distance between two sides: -1 closer, +1 farther
  function shift(st, u, other, dir) { const k = dk(u.side, other), i = RANGES.indexOf(st.dist[k] || 'mid'), j = clamp(i + dir, 0, 2); st.dist[k] = RANGES[j]; return RANGES[j]; }
  function move(st, u, P, as) {
    if (hasB(u, 'pin')) { emit(st, { e: 'pinned', unit: u.uid }); return; }   // Shadow Pin
    if (as && P.ab && ABIL[u.cls] && ABIL[u.cls].act) abUse(st, u);   // Charge · Parting shot
    const cmd = as || P.cmd;
    { const M = foeMarble(st, u); if (M && (cmd === 'escape' || (M.maze && (cmd === 'advance' || cmd === 'retreat')))) { emit(st, { e: 'marble_block', unit: u.uid, n: M.n, how: cmd }); return; } }
    const tgts = foeSides(st, u.side).map(s => s.id);
    if (cmd === 'escape') {
      const p = clamp(0.35 + (agiOf(u) - 3) * 0.1 + u.P.luck * 0.04, 0.15, 0.85);
      if (rnd(st) < p) { u.gone = true; emit(st, { e: 'escape', unit: u.uid, how: 'run' }); checkOver(st); } else emit(st, { e: 'escape_fail', unit: u.uid });
      return;
    }
    const dir = cmd === 'advance' ? -1 : 1, steps = u.cls === 'rider' && cmd === 'advance' ? 2 : 1;
    const on = P.tgt && tgts.includes(P.tgt) ? [P.tgt] : tgts;
    for (const o of on) { let r; for (let i = 0; i < steps; i++) r = shift(st, u, o, dir); emit(st, { e: 'move', unit: u.uid, tgt: servantOf(st, o).uid, how: cmd, dist: r }); }
    if (cmd === 'advance' && !u.ranged) buff(st, u, 'momentum', 0.2, 2, 'momentum');   // closing in: the next card lands harder
  }

  // ---- Attacks
  // Can u reach the target this turn with a normal attack?
  const reach = (st, u, tgtSide) => u.ranged ? true : u.cls === 'lance' ? distOf(st, u.side, tgtSide) !== 'far' : distOf(st, u.side, tgtSide) === 'close';   // a Lancer reaches from mid range
  // The cards meet: each card against its target's card (Quick > Arts > Buster > Quick). Winners strike first and harder, losers last and softer
  function cardPhase(st) {
    const P = st.pick, sv = id => servantOf(st, id);
    const ids = st.sides.map(s => s.id).filter(id => P[id] && isCard(P[id].cmd) && !P[id].done && live(sv(id)) && !hasB(sv(id), 'stun'));
    const vs = (a, b) => !b ? 'none' : BEATS[a] === b ? 'win' : BEATS[b] === a ? 'lose' : 'even';
    const rank = { win: 0, even: 1, none: 1, lose: 2 }, card = {}, res = {};
    for (const id of ids) { const p = P[id], tp = P[p.tgt]; let c = p.cmd;   // Split self: the better of its two cards against the target's
      if (p.alt && tp && isCard(tp.cmd) && rank[vs(p.alt, tp.cmd)] < rank[vs(c, tp.cmd)]) c = p.alt;
      card[id] = c; }
    for (const id of ids) if (hasB(sv(id), 'confuse')) { const c = ['quick', 'arts', 'buster'][Math.floor(rnd(st) * 3)]; emit(st, { e: 'confused', unit: sv(id).uid, card: c, was: card[id] }); card[id] = c; }   // Suggestion
    for (const id of ids) { const p = P[id], u = sv(id), t = sv(p.tgt); let r = vs(card[id], card[p.tgt]);
      if (r === 'even' && t) { if (u.cls === 'berserk' && t.cls !== 'berserk') r = 'win'; else if (t.cls === 'berserk' && u.cls !== 'berserk') r = 'lose'; }   // Frenzy
      res[id] = r; }
    for (const id of ids) { const p = P[id], u = sv(id);   // Riposte (Saber) · Judgment (Ruler): its lost clash becomes a draw
      if (res[id] === 'lose' && (u.cls === 'sword' || u.cls === 'judge') && abReady(st, u)) { res[id] = 'even'; if (res[p.tgt] === 'win' && P[p.tgt].tgt === id) res[p.tgt] = 'even'; abUse(st, u); }
      else if (res[id] === 'lose' && ownMarble(st, u) && ownMarble(st, u).even) { res[id] = 'even'; if (res[p.tgt] === 'win' && P[p.tgt].tgt === id) res[p.tgt] = 'even'; }   // Unlimited Blade Works: a sword for every sword
      else if (res[id] === 'lose' && hasB(u, 'foresee')) { res[id] = 'even'; if (res[p.tgt] === 'win' && P[p.tgt].tgt === id) res[p.tgt] = 'even'; u.buffs = u.buffs.filter(b => b.k !== 'foresee'); emit(st, { e: 'foresee', unit: u.uid }); } }   // Foresight
    for (const id of ids) { const p = P[id], u = sv(id);
      if (p.ab && (u.cls === 'caster' || u.cls === 'ego')) abUse(st, u, u.cls === 'ego' ? { card: card[id] } : {});
      if (card[p.tgt]) emit(st, { e: 'rps', unit: u.uid, tgt: sv(p.tgt).uid, card: card[id], vs: card[p.tgt], res: res[id] }); }
    const order = ids.map(id => ({ id, r: rank[res[id]], v: eff(st, sv(id)).spd + rnd(st) * 0.5 })).sort((a, b) => a.r - b.r || b.v - a.v);
    for (const { id } of order) strike(st, sv(id), P[id].tgt, card[id], P[id].at, { mult: RPS[res[id]], rps: res[id] });
  }
  function strike(st, u, tgtSide, card, at, o = {}) {
    if (!live(u)) return;
    const tsv = tgtSide && servantOf(st, tgtSide);
    if (at === 'm') {   // Assassin · Strike the master: it gets through, or the enemy servant notices and steps in
      const m = masterOf(st, tgtSide); if (!live(m)) return strike(st, u, tgtSide, card, null, o);
      if (!reach(st, u, tgtSide)) { emit(st, { e: 'miss', unit: u.uid, tgt: m.uid, why: 'reach', card }); return; }
      abUse(st, u, { tgt: m.uid });
      const p = reachMaster(st, agiOf(u), u.P.luck, tgtSide);
      const through = rnd(st) < p;
      if (through && m.decoy) { m.decoy = 0; emit(st, { e: 'decoy', unit: m.uid, by: u.uid }); return; }   // the blade finds a doll
      if (through) { const ev = { e: 'hit', unit: u.uid, tgt: m.uid, card, v: 0, crit: 0, guard: 0, p }; emit(st, ev); ev.v = hurt(st, u, m, 5 + u.P.agi, {});
        u.gauge = clamp(u.gauge + NP_GAIN.hit, 0, 100); return; }
      if (live(tsv)) emit(st, { e: 'cover', unit: tsv.uid, for: m.uid, by: u.uid, p });
      return strike(st, u, tgtSide, card, null, o);
    }
    const tgt = tgtSide && servantOf(st, tgtSide);
    if (!live(tgt)) { if (tsv && !live(tsv)) return; emit(st, { e: 'miss', unit: u.uid, why: 'gone', card }); return; }
    if (!reach(st, u, tgtSide)) { emit(st, { e: 'miss', unit: u.uid, tgt: tgt.uid, why: 'reach', card }); return; }
    if (tgt.cls === 'shadow' && st.t === 1) { emit(st, { e: 'miss', unit: u.uid, tgt: tgt.uid, why: 'hidden', card }); return; }   // Presence Concealment: not found on the first turn
    const C = CARD[card], e = eff(st, u), dP = st.pick[tgtSide], dist = distOf(st, u.side, tgtSide);
    // evasion (servants only; Quick is hard to dodge)
    if (tgt.type === 'sv') {
      const eva = clamp(eff(st, tgt).eva * (card === 'quick' ? 0.5 : 1) + (u.ranged && hasB(tgt, 'evaR') ? 0.6 : 0) - bsum(u, 'acc') + (terrain(st).acc && u.ranged ? -terrain(st).acc : 0), 0, 0.8);
      if (eva > 0 && rnd(st) < eva) { tgt.gauge = clamp(tgt.gauge + NP_GAIN.dodge, 0, 100); emit(st, { e: 'dodge', unit: tgt.uid, by: u.uid, card }); return; }
    }
    // the stat behind a hit: strength — a Caster (and the Moon Cancer) strikes with its magecraft when that is the stronger
    const pow = u.cls === 'caster' || u.cls === 'moon' ? Math.max(u.P.str, u.P.mana) : u.P.str;
    let d = (38 + 8 * pow) * e.atk * C.m * (o.mult || 1) * DMG;
    d *= affinity(u.cls, tgt.cls);
    if (rivals(u, tgt)) d *= 1.15;
    if (u.ranged && dist === 'close') d *= 0.85;   // an archer pressed close
    if (u.ranged && dist === 'far') d *= 0.75;     // a shot from far away loses its bite
    if (u.cls === 'sword' && dist === 'close') d *= 1.05;
    if (tgt.cls === 'caster' && dist === 'close') d *= 1.1;   // a Caster caught up close
    if (tgt.cls === 'avenger') { const mm = masterOf(st, u.side); if (mm && mm.pas.exorcism) d *= 1.1; }   // an exorcist's master
    const mo = bsum(u, 'momentum'); if (mo) { d *= 1 + mo; u.buffs = u.buffs.filter(b => b.k !== 'momentum'); }
    const crit = rnd(st) < clamp(C.crit + e.crit + u.P.luck * 0.01 + (u.cls === 'shadow' ? 0.1 : 0) + (bondOf(u) && bondOf(u).t === 'friend' && bondOf(u).s >= 2 ? 0.05 : 0), 0, 0.6); if (crit) d *= 1.6;   // an Assassin finds the gap
    d *= 0.9 + rnd(st) * 0.2;
    const guarded = dP && (dP.cmd === 'guard' || (dP.ab && tgt.cls === 'caster')) && !hasB(tgt, 'stun');   // Caster · Barrier guards while it strikes
    if (guarded) d *= GUARD[card];
    // the hit is told before what it causes (a fall, guts), so a screen playing the events shows them in order
    const ev = { e: 'hit', unit: u.uid, tgt: tgt.uid, card, v: 0, crit: crit ? 1 : 0, guard: guarded ? 1 : 0, ...(o.rps ? { rps: o.rps } : {}) };
    emit(st, ev); ev.v = hurt(st, u, tgt, d, {});
    u.gauge = clamp(u.gauge + NP_GAIN.hit * (1 + bsum(u, 'npFast') + bondNp(u)) * (u.cls === 'caster' || u.cls === 'moon' ? 1.25 : 1), 0, 100);   // a Caster's mana charges faster
    if (live(tgt)) tgt.gauge = clamp(tgt.gauge + (guarded ? NP_GAIN.guarded : NP_GAIN.hurt) * (tgt.cls === 'avenger' ? 2 : 1), 0, 100);   // an Avenger feeds on its wounds
    if (ev.v > 0 && live(tgt) && tgt.cls === 'avenger' && abReady(st, tgt)) { const back = Math.max(1, Math.round(ev.v * 0.3)); abUse(st, tgt, { tgt: u.uid, v: back }); hurt(st, tgt, u, back, { raw: 1 }); }   // Revenge
    if (ev.v > 0 && live(u) && u.cls === 'moon' && tgt.gauge > 0 && abReady(st, u)) { const v = Math.min(15, tgt.gauge); tgt.gauge -= v; u.gauge = clamp(u.gauge + v, 0, 100); abUse(st, u, { tgt: tgt.uid, v }); }   // Moon drain
    leak(st, u, tgt.side);
  }
  // Buster: a heavy swing shows the opponent who you are — sometimes
  function leak(st, u, toSide) {
    const p = clamp(0.35 - (u.P.luck - 3) * 0.04, 0.1, 0.5) / 3; if (rnd(st) >= p) return;   // any card now (it was Buster alone)
    for (const s of st.sides) if (s.team !== u.team) { const sv = servantOf(st, s.id), add = sv && sv.cls === 'judge' ? 30 : 15, before = s.know[u.side] || 0, now = clamp(before + add, 0, 100); s.know[u.side] = now;   // a Ruler sees twice as much
      emit(st, { e: 'leak', unit: u.uid, side: s.id, v: add, now, cls: before < KNOW.cls && now >= KNOW.cls ? 1 : 0, name: before < KNOW.name && now >= KNOW.name ? 1 : 0 }); }
    sideOf(st, u.side).leaks++;
  }
  const terrain = st => TERRAIN[st.env.terrain] || {};
  // Damage to a unit (shields, guts, God Hand, death); returns what landed
  const NP_KNEE = [0.35, 0.3];   // past 35 % of max HP, an NP hit does only 30 % of the rest
  function hurt(st, by, x, d, o) {
    if (!live(x)) return 0;
    if (x.type === 'sv' && !o.raw) d /= 1 + x.P.end * 0.05 + eff(st, x).def;
    if (x.type === 'sv' && (!o.raw || o.np)) { const rb = x.buffs.find(b => b.k === 'rune'); if (rb && d > 0) { d *= 1 - rb.v; x.buffs = x.buffs.filter(b => b !== rb); emit(st, { e: 'rune', unit: x.uid }); } }   // Rune Ward
    if (x.type === 'ms' && by && x.parry && d > 0) { x.parry = 0; emit(st, { e: 'parry', unit: x.uid, by: by.uid }); return 0; }   // Swordsmanship
    if (x.type === 'ms' && x.pas && x.pas.agent) d *= 1 - (0.25 + (x.pas.agent - 1) / 12);   // Executor body arts
    if (x.type === 'ms' && x.pas && x.pas.layered) d *= 1 - (0.05 + x.pas.layered * 0.05);   // Layered Wards (research)
    if (x.type === 'sv' && o.np) { const knee = x.hpMax * NP_KNEE[0]; if (d > knee) d = knee + (d - knee) * NP_KNEE[1]; }   // a Noble Phantasm hurts, but one alone should not kill a healthy servant
    if (x.type === 'ms' && x.shield > 0) { const a = Math.min(x.shield, d); x.shield -= a; d -= a; }
    if (x.type === 'ms') d = Math.min(d, MASTER_CAP);   // one blow never takes much from a master
    if (x.type === 'sv') { const sh = x.buffs.find(b => b.k === 'shield'); if (sh) { const a = Math.min(sh.v, d); sh.v -= a; d -= a; if (sh.v <= 0) x.buffs = x.buffs.filter(b => b !== sh); } }
    d = Math.max(0, Math.round(d)); if (!d) return 0;
    x.hp -= d; if (x.type === 'sv') { x.dmgTaken += d; }
    if (x.type === 'sv' && x.hp > 0 && x.hp < x.hpMax * 0.35 && bondOf(x) && bondOf(x).t === 'friend' && bondOf(x).s >= 3 && !x.bondUsed) { x.bondUsed = 1; buff(st, x, 'all', 0.25, 2, 'bond'); emit(st, { e: 'bond', unit: x.uid, k: 'backToBack', n: 'Back to back' }); }   // Soulmates
    if (x.hp <= 0) {
      if (x.type === 'sv' && hasB(x, 'endure')) { x.hp = 1; x.buffs = x.buffs.filter(b => b.k !== 'endure'); emit(st, { e: 'endure', unit: x.uid }); return d; }
      if (x.type === 'sv' && bondOf(x) && bondOf(x).t === 'love' && bondOf(x).s >= 3 && !x.bondUsed && x.hp + d >= x.hpMax * 0.3 && live(masterOf(st, x.side))) { x.bondUsed = 1; x.hp = 1; emit(st, { e: 'bond', unit: x.uid, k: 'forYou', n: 'For you' }); return d; }   // Lovers: it will not leave its master (a blow out of strength, not a finishing one on a worn servant)
      if (x.type === 'sv' && x.hero === 'heracles' && !x.usedRevive) { x.usedRevive = true; x.hp = Math.round(x.hpMax * 0.5); emit(st, { e: 'revive', unit: x.uid }); return d; }
      x.hp = 0; x.alive = false;
      if (x.type === 'ms') { const sv = servantOf(st, x.side); if (live(sv) && sv.cls === 'bow') sv.orphan = st.t; }   // Independent Action
      emit(st, x.type === 'sv' ? { e: 'down', unit: x.uid, by: by && by.uid } : { e: 'master_down', unit: x.uid, by: by && by.uid });
      checkOver(st);
    }
    return d;
  }

  // ---- Noble Phantasms
  // What side `id` may do against u's Noble Phantasm, from what it knows about u: [] (no window) · block/dodge(/seal) · + np
  function reactOpts(st, id, u) {
    const sd = sideOf(st, id), k = sd.know[u.side] || 0, x = servantOf(st, id), m = masterOf(st, id);
    if (k < KNOW.cls) return [];
    const o = ['block', 'dodge']; if (live(m) && m.seals > 0) o.push('seal');
    if (k >= KNOW.name && live(x) && x.gauge >= 100 && npClashable(x, u)) o.push('np');
    return o;
  }
  const npClashable = (x, by) => !['guard', 'heal', 'buff'].includes(x.np.t) && !(x.np.t === 'field' && !(loreClash(by, x) && x.np.f.includes('ubw')));
  function npTargets(st, u, P) {
    const t = u.np.t;
    if (['guard', 'heal', 'buff'].includes(t)) return [];
    const fs = foeSides(st, u.side).map(s => servantOf(st, s.id));
    if (t === 'field' || u.np.k === 'world' || u.np.k === 'fort') return fs;
    if (u.np.k === 'army') { const main = servantOf(st, P.tgt) || fs[0]; return fs.filter(x => x === main || distOf(st, x.side, main.side) !== 'far'); }
    const main = live(servantOf(st, P.tgt)) ? servantOf(st, P.tgt) : fs[0]; return main ? [main] : [];
  }
  function npStep(st, u, P, s) {
    if (!s.started) {
      if (u.gauge < 100) { emit(st, { e: 'np_fail', unit: u.uid }); return; }
      s.started = 1; s.hit = npTargets(st, u, P).map(x => x.uid); s.react = {};
      emit(st, { e: 'np_start', unit: u.uid, n: u.np.name, type: u.np.t, kind: u.np.k, rank: u.np.rank, tgt: s.hit[0] || null });
      // the reaction windows: every side in the path that knows enough about u
      const sides = [];
      for (const uid of s.hit) { const x = U(st, uid), o = reactOpts(st, x.side, u); if (!o.length) continue;
        const sd = sideOf(st, x.side); if (sd.human) sides.push(x.side); else s.react[uid] = aiReactFor(st, x, u, o); }
      if (sides.length) { st.win = { id: ++st.seq, by: u.uid, n: u.np.name, type: u.np.t, kind: u.np.k, rank: u.np.rank, sides, opts: Object.fromEntries(sides.map(id => [id, reactOpts(st, id, u)])), choice: {}, step: s };
        st.q.unshift(s); emit(st, { e: 'window', by: u.uid, n: u.np.name, kind: u.np.k, sides, opts: st.win.opts }); return 'window'; }
    }
    releaseNP(st, u, P, s);
  }
  function aiReactFor(st, x, by, o) {
    if (o.includes('np') && clashPow(st, x, by, loreClash(by, x)) >= clashPow(st, by, x, loreClash(by, x)) * 1.05) return 'np';
    if (o.includes('dodge') && x.P.agi >= 5 && !by.np.f.includes('sure')) return 'dodge';
    if (o.includes('seal') && x.hp < x.hpMax * 0.35 && rnd(st) < 0.5) return 'seal';
    return 'block';
  }
  function aiReact(st, id) { const w = st.win; if (!w) return null; const x = servantOf(st, id), by = U(st, w.by); return aiReactFor(st, x, by, w.opts[id] || []); }
  function react(st, id, choice) {
    const w = st.win; if (!w || !w.sides.includes(id) || w.choice[id]) return false;
    if (!(w.opts[id] || []).includes(choice)) return false;
    w.choice[id] = choice; return true;
  }
  function closeWindow(st) {
    const w = st.win; if (!w) return; st.win = null;
    for (const id of w.sides) { const x = servantOf(st, id); if (!x) continue; const ch = w.choice[id] || aiReact2(st, w, id); w.step.react[x.uid] = ch;
      emit(st, { e: 'react_res', unit: x.uid, choice: ch, auto: w.choice[id] ? 0 : 1 }); }
  }
  function aiReact2(st, w, id) { const x = servantOf(st, id), by = U(st, w.by); return aiReactFor(st, x, by, w.opts[id] || []); }
  function clashPow(st, u, o, lore) {
    const e = eff(st, u);
    let p = (2 + u.np.r) * (lore ? 1 : SCALE[u.np.k]) * (e.atk / e.low) * (0.55 + 0.45 * u.hp / u.hpMax) * (0.9 + 0.04 * u.P.mana) * (1 + bsum(u, 'npUp')) * (u.sealNp === st.t ? 1.3 : 1);
    if (u.np.f.includes('ubw') && o.hero === 'gilgamesh') p *= 1.3;
    if (u.np.f.includes('dispel') && u.np.k === 'world' && o.np.f.includes('ubw')) p *= 1.4;
    return p;
  }
  function reveal(st, u) {   // a released Noble Phantasm tells everyone on the other side who this servant is
    for (const s of st.sides) if (s.team !== u.team && (s.know[u.side] || 0) < 100) { s.know[u.side] = 100; emit(st, { e: 'reveal', unit: u.uid, side: s.id }); }
  }
  function releaseNP(st, u, P, s) {
    u.gauge = 0; reveal(st, u);
    if (terrain(st).civ && ['army', 'fort', 'world'].includes(u.np.k) && !['heal', 'buff', 'guard'].includes(u.np.t)) { const sd = sideOf(st, u.side); sd.breach += st.day ? 2 : 1; emit(st, { e: 'secrecy', side: sd.id, unit: u.uid, v: st.day ? 2 : 1 }); }
    // an answer with a Noble Phantasm: the two collide
    let mul = 1;
    const ans = Object.keys(s.react).filter(k => s.react[k] === 'np').map(k => U(st, k)).filter(x => live(x) && x.gauge >= 100);
    for (const k of Object.keys(s.react)) if (s.react[k] === 'np' && !ans.some(x => x.uid === k)) s.react[k] = 'block';
    if (ans.length) {
      const lore = loreClash(u, ans[0]), x = ans.sort((a, b) => clashPow(st, b, u, lore) - clashPow(st, a, u, lore))[0];
      for (const y of ans) if (y !== x) s.react[y.uid] = 'block';
      x.gauge = 0; reveal(st, x);
      const pa = clashPow(st, u, x, lore) * (0.9 + rnd(st) * 0.2), pb = clashPow(st, x, u, lore) * (0.9 + rnd(st) * 0.2), m = (pa - pb) / Math.max(pa, pb);
      const res = Math.abs(m) < 0.06 ? 'even' : m > 0 ? 'by' : 'answer';
      emit(st, { e: 'clash', unit: x.uid, by: u.uid, n: x.np.name, rank: x.np.rank, kind: x.np.k, bn: u.np.name, bkind: u.np.k, lore: lore ? 1 : 0, res });
      if (res === 'even') { for (const y of [u, x]) hurt(st, null, y, y.hpMax * 0.08, { raw: 1 }); return; }
      if (res === 'answer') { fireNP(st, x, { tgt: u.side }, { [u.uid]: 'none' }, 0.3 + 0.7 * -m); return; }
      s.react[x.uid] = 'none'; mul = 0.3 + 0.7 * m;
    }
    fireNP(st, u, P, s.react, mul, s.hit);
  }
  // ---- Reality Marbles: a Noble Phantasm that rewrites the battlefield's rules for 3 turns (counting the turn it opens). While it stands,
  // a foe's Anti-World Noble Phantasm tears it apart at once; any other foe Noble Phantasm shortens it by a turn. Nobody escapes a Marble.
  const MARBLE_T = 3;
  const MARBLE = {
    emiya: { n: 'Unlimited Blade Works', hit: 'falling swords', info: 'A wasteland of countless swords: at the end of each turn, blades fall on every enemy servant, and EMIYA’s losing cards become draws.', tick: (st, o) => 14 + o.np.r * 4, even: 1 },
    emiya_alter: { n: 'Unlimited Blade Works (Alter)', hit: 'swords and bullets', info: 'A wasteland of rusted blades: at the end of each turn, swords and bullets tear into every enemy servant and strip its evasion.', tick: (st, o, x) => { x.buffs = x.buffs.filter(b => b.k !== 'eva' && b.k !== 'evaR'); return 18 + o.np.r * 4; } },
    alexander: { n: 'Ionioi Hetairoi', hit: 'the charge of the Companions', info: 'The King’s Army: a desert where his Companions answer across time. They charge every enemy at the end of each turn, and Iskandar strikes harder.', tick: (st, o) => 20 + o.np.r * 3, atk: [0.15, 0] },
    nero: { n: 'Aestus Domus Aurea', info: 'The emperor’s golden theatre: Nero strikes harder, her enemies weaker, and her gauge rises every turn — the encore.', atk: [0.25, -0.2], self: (st, o) => { o.gauge = clamp(o.gauge + 15, 0, 100); } },
    ozymandias: { n: 'Ramesseum Tentyris', info: 'The temple complex of the sun king: Ozymandias heals and charges every turn, and Noble Phantasms hurt him less.', def: [0.15, 0], npRes: 0.7, self: (st, o) => { if (!hasB(o, 'noheal')) o.hp = Math.min(o.hpMax, o.hp + Math.round(o.hpMax * 0.08)); o.gauge = clamp(o.gauge + 15, 0, 100); } },
    asterios: { n: 'Chaos Labyrinthos', info: 'The eternal labyrinth: enemies can neither advance, retreat nor escape, and cannot dodge.', maze: 1, noEva: 1 },
    ereshkigal: { n: 'Kur Kigal Irkalla', hit: 'the cold of the underworld', info: 'The underworld itself: enemies cannot heal and freeze at the end of each turn; Ereshkigal is harder to hurt.', tick: (st, o, x) => { buff(st, x, 'noheal', 1, 2, 'irkalla'); return 12 + o.np.r * 3; }, def: [0.2, 0] },
  };
  const foeMarble = (st, u) => st.marble && u && st.marble.team !== u.team ? MARBLE[st.marble.hero] : null;
  const ownMarble = (st, u) => st.marble && u && st.marble.by === u.uid ? MARBLE[st.marble.hero] : null;
  function marbleOpen(st, u) {
    const M = MARBLE[u.hero]; if (st.marble) marbleEnd(st, 'overwritten', u);
    st.marble = { by: u.uid, team: u.team, side: u.side, hero: u.hero, n: M.n, left: MARBLE_T };
    emit(st, { e: 'marble', unit: u.uid, n: M.n, info: M.info, left: MARBLE_T });
  }
  function marbleEnd(st, how, by) { const mb = st.marble; if (!mb) return; st.marble = null; emit(st, { e: 'marble_end', unit: mb.by, n: mb.n, how, ...(by ? { by: by.uid } : {}) }); }
  function marbleTick(st) {
    const mb = st.marble; if (!mb) return; const o = U(st, mb.by), M = MARBLE[mb.hero];
    if (!live(o)) { marbleEnd(st, 'fades'); return; }
    if (M.tick) for (const x of st.units.filter(x => x.type === 'sv' && x.team !== mb.team && live(x))) { const v = M.tick(st, o, x); if (v > 0) { const ev = { e: 'marble_hit', unit: o.uid, tgt: x.uid, n: M.hit || M.n, v: 0 }; emit(st, ev); ev.v = hurt(st, o, x, v * DMG, { raw: 1 }); } }
    if (st.over || !st.marble) return;
    if (M.self && live(o)) M.self(st, o);
    mb.left--; if (mb.left <= 0) marbleEnd(st, 'fades'); else emit(st, { e: 'marble_left', unit: mb.by, n: mb.n, left: mb.left });
  }
  // a bind that a ward (Guard Noble Phantasms) turns aside
  function stunOn(st, x, turns, src) { if (hasB(x, 'ward')) { x.buffs = x.buffs.filter(b => b.k !== 'ward'); emit(st, { e: 'ward', unit: x.uid }); return false; } buff(st, x, 'stun', 1, turns, src); return true; }
  function deathOn(st, u, x) { if (!live(x)) return; if (hasB(x, 'ward')) { x.buffs = x.buffs.filter(b => b.k !== 'ward'); emit(st, { e: 'ward', unit: x.uid }); return; } if (hasB(x, 'endure')) return; emit(st, { e: 'deathblow', unit: x.uid, by: u.uid }); hurt(st, u, x, x.hp + 999, { raw: 1 }); }
  // ---- Famous Noble Phantasms: their legend on top of their type
  const NP_LORE = {
    cuchulainn: { info: 'Gae Bolg reverses cause and effect — the spear has already pierced the heart: a foe under 35 % may die outright, unless its luck saves it.', after: (st, u, x) => { if (x.hp < x.hpMax * 0.35 && rnd(st) < clamp(0.45 - x.P.luck * 0.06, 0.05, 0.4)) deathOn(st, u, x); } },
    scathach: { info: 'Gae Bolg Alternative: the cursed spear of the Land of Shadows — a foe under 35 % may die outright, unless its luck saves it.', after: (st, u, x) => { if (x.hp < x.hpMax * 0.35 && rnd(st) < clamp(0.4 - x.P.luck * 0.06, 0.05, 0.35)) deathOn(st, u, x); } },
    artoria: { info: 'The Sword of Promised Victory burns hardest against the dark: stronger against Avengers, Berserkers and Beasts.', vs: [['avenger', 'berserk', 'beast'], 1.2] },
    medusa: { info: 'Bellerophon tramples, and her gaze may turn the foe to stone (bound for a turn).', after: (st, u, x) => { if (rnd(st) < 0.35 - x.mr * 0.03) stunOn(st, x, 1, 'petrify'); } },
    tesla: { info: 'The lightning of a planet: the shock may leave the foe unable to act for a turn.', after: (st, u, x) => { if (rnd(st) < 0.3 - x.mr * 0.03) stunOn(st, x, 1, 'shock'); } },
    heracles: { info: 'Nine Lives: nine strikes as one — Guard does not soften them.', noGuard: 1 },
    nobunaga: { info: 'Three Thousand Worlds: the gun line that broke the cavalry — stronger against Riders and the divine.', vs: [['rider'], 1.3] },
    gilgamesh: { info: 'Enuma Elish, the star of creation: as an Anti-World Noble Phantasm it tears any Reality Marble apart and burns away shields.' },
    jack: { info: 'Maria the Ripper: night, fog and a woman make it deadlier — stronger at night.', night: 1.2 },
    lancelot: { info: 'Knight of Owner: whatever he grasps becomes his — he seizes part of the foe’s Noble Phantasm gauge.', team: (st, u, P) => { const t = live(servantOf(st, P.tgt)) ? servantOf(st, P.tgt) : (foeSides(st, u.side)[0] && servantOf(st, foeSides(st, u.side)[0].id)); if (t) { const v = Math.min(30, t.gauge); t.gauge -= v; u.gauge = clamp(u.gauge + v, 0, 100); emit(st, { e: 'np_steal', unit: u.uid, tgt: t.uid, v }); } } },
    jeanne: { info: 'Luminosité Eternelle: the flag of the saint also washes every curse and bind from her side.', team: (st, u) => { for (const x of st.units.filter(x => x.type === 'sv' && x.team === u.team && live(x))) x.buffs = x.buffs.filter(b => !['weaken', 'weakenAtk', 'poison', 'noheal', 'blind', 'stun', 'confuse', 'agiDown'].includes(b.k)); } },
    karna: { info: 'Vasavi Shakti: Karna gives up his golden armour for one spear of Indra that slays a god.' },
    arash: { info: 'Stella: one arrow that splits the earth — and takes the archer’s life with it.' },
    solomon: { info: 'Ars Nova: returning the rings to heaven, an Anti-World act that erases everything — including himself.' },
  };
  // ---- What a Noble Phantasm does, in words (the battle screen shows it)
  const NP_DO = { beam: 'A torrent of light — heavy damage that burns away shields', pierce: 'One strike at the heart — heavy damage through shields and guts, then lowers the foe’s defence', multi: 'A storm of blows — many hits that strip evasion', charge: 'A charging assault — heavy damage, knocks the foe back to mid range and may trample it (bound a turn)', aoe: 'An explosion — damage around the target that leaves it burning', bind: 'Binds the foe — light damage, may stop it acting next turn', curse: 'A curse — lowers the foe’s attack and defence for 3 turns', kill: 'An assassination — may kill outright, otherwise solid damage', revenge: 'Revenge — the more it was hurt, the harder it strikes back', field: 'A bounded field — allies hit harder and take less, foes weaken for 4 turns', guard: 'A great shield — the team takes far less damage for 2 turns and is warded against one bind or killing blow', heal: 'Restoration — heals the team, clears curses, poison and binds, and charges their gauges', buff: 'Empowerment — every stat up for 4 turns, its own curses washed away' };
  const NP_FLAG = { sure: 'cannot be fully dodged', ignore: 'ignores defence', noheal: 'wounds do not close', dispel: 'strips buffs', poison: 'poisons', selfKO: 'costs the user’s life', selfHit: 'hurts the user', female: 'stronger against women', divine: 'stronger against the divine', dragon: 'stronger against dragons', drain: 'drains health', heal: 'heals allies each turn', lastStand: 'the user cannot fall for a while' };
  function npInfo(np, hero, short) {
    if (!np) return ''; const reach = np.k === 'army' ? 'enemies near the target' : np.k === 'fort' || np.k === 'world' ? 'every enemy' : ''; const fl = (np.f || []).map(x => NP_FLAG[x]).filter(Boolean), M = MARBLE[hero], L = NP_LORE[hero];
    const base = (NP_DO[np.t] || 'A Noble Phantasm') + (reach && !['field', 'guard', 'heal', 'buff'].includes(np.t) ? ` · hits ${reach}` : '') + (fl.length ? ' · ' + fl.join(', ') : '') + '.';
    if (short) return M ? `Reality Marble «${M.n}» — rewrites the battlefield for 3 turns.` : base;
    return base + (L ? ' ' + L.info : '') + (M ? ` Reality Marble «${M.n}»: ${M.info} It lasts ${MARBLE_T} turns; an enemy Anti-World Noble Phantasm breaks it at once, any other shortens it by a turn. Nobody escapes it.` : '');
  }
  function fireNP(st, u, P, react, mul, hitIds) {
    const np = u.np, r = np.r, K = NP_KIND[np.k] || NP_KIND.unit, f = np.f, e = eff(st, u);
    const hit = (hitIds ? hitIds.map(id => U(st, id)) : npTargets(st, u, P)).filter(live);
    emit(st, { e: 'np', unit: u.uid, n: np.name, type: np.t, kind: np.k, tgt: hit[0] ? hit[0].uid : null });
    if (st.marble && st.marble.team !== u.team) { const mb = st.marble; if (np.k === 'world') marbleEnd(st, 'broken', u); else { mb.left--; if (mb.left <= 0) marbleEnd(st, 'broken', u); else emit(st, { e: 'marble_short', unit: u.uid, n: mb.n, left: mb.left }); } }
    const L = NP_LORE[u.hero] || null;
    const strip = { beam: ['shield'], pierce: ['shield', 'endure'], multi: ['eva', 'evaR'] }[np.t];   // what the type tears away before it lands
    if (strip) for (const x of hit) if (x.buffs.some(b => strip.includes(b.k))) { x.buffs = x.buffs.filter(b => !strip.includes(b.k)); emit(st, { e: 'np_strip', unit: u.uid, tgt: x.uid, k: np.t }); }
    const pw = 1.15 * (1 + bsum(u, 'npUp') + (u.sealNp === st.t ? 0.3 : 0)) * (e.atk / e.low) * mul;
    const dmgTo = (x, base, after) => {
      if (!live(x)) return;
      const re = react[x.uid] || 'none', dP = st.pick[x.side];
      let d = base * pw * K.m * DMG;
      if (rivals(u, x)) d *= 1.15;
      if (x.type === 'sv') d *= Math.sqrt(affinity(u.cls, x.cls));
      if (x.cls === 'judge' && !x.npHalf) { x.npHalf = 1; d *= 0.5; emit(st, { e: 'ability', unit: x.uid, k: 'judge', n: 'True Name Discernment' }); }   // a Ruler reads the first Noble Phantasm
      if (re === 'block' && x.hero === 'artoria' && !x.avalonUsed && sideOf(st, x.side).relic) { x.avalonUsed = 1; emit(st, { e: 'lore', what: 'avalon', unit: x.uid }); return; }
      if (re === 'block' && (x.hero === 'emiya' || x.hero === 'emiya_alter') && !x.rhoUsed && ['beam', 'pierce', 'multi', 'charge'].includes(np.t)) { x.rhoUsed = 1; d *= 0.4; emit(st, { e: 'lore', what: 'rhoaias', unit: x.uid }); }
      if (f.includes('divine') && x.P && x.cls !== 'berserk' && (HER.HEROES[x.hero].traits || []).includes('divine')) d *= 1.3;
      if (f.includes('female') && x.fem) d *= 1.3;
      if (L && L.vs && L.vs[0].includes(x.cls)) d *= L.vs[1];
      if (L && L.night && !st.day) d *= L.night;
      if (ownMarble(st, x) && ownMarble(st, x).npRes) d *= ownMarble(st, x).npRes;
      if (re === 'block') d *= f.includes('sure') ? 0.65 : 0.5;
      else if (re === 'seal') { d *= np.k === 'world' ? 0.3 : 0; const m = masterOf(st, x.side); if (m && m.seals > 0 && !x.sealUsed) { m.seals--; x.sealUsed = st.t; emit(st, { e: 'seal', unit: x.uid, seal: 'evade', n: 'Evade', left: m.seals }); } }
      else if (re === 'dodge') { const wide = np.k === 'fort' || np.k === 'world' || np.t === 'aoe';
        const p = f.includes('sure') ? clamp((x.P.luck - 2) * 0.1, 0, 0.4) : clamp(0.3 + (agiOf(x) - agiOf(u)) * 0.1 + eff(st, x).eva * 0.5, 0.05, 0.8);
        if (rnd(st) < p) { d *= wide ? 0.4 : 0; emit(st, { e: 'dodge', unit: x.uid, np: 1 }); } }
      else if (dP && (dP.cmd === 'guard' || (dP.ab && x.cls === 'caster')) && !hasB(x, 'stun') && !(L && L.noGuard)) d *= GUARD.np;   // no window: the turn's Guard still helps
      if (d > 0) { const ev = { e: 'np_hit', unit: u.uid, tgt: x.uid, v: 0, re }; emit(st, ev); ev.v = hurt(st, u, x, d, { raw: 0, np: 1 }); }
      if (live(x)) { x.gauge = clamp(x.gauge + 10, 0, 100); if (after) after(x); }
      if (live(x) && L && L.after) L.after(st, u, x);
      if (live(x) && f.includes('noheal')) buff(st, x, 'noheal', 1, 3, 'np');
      if (live(x) && f.includes('dispel')) x.buffs = x.buffs.filter(b => !['atk', 'def', 'eva', 'all', 'shield', 'endure', 'npUp'].includes(b.k));
      if (live(x) && f.includes('poison')) buff(st, x, 'poison', 15, 3, 'np');
    };
    const team = st.units.filter(x => x.type === 'sv' && x.team === u.team && live(x));
    switch (np.t) {
      case 'beam': for (const x of hit) dmgTo(x, 110 + r * 30 + u.P.mana * 6); break;
      case 'pierce': for (const x of hit) dmgTo(x, 120 + r * 32, x2 => buff(st, x2, 'weaken', 0.15, 3, 'np')); break;
      case 'multi': for (const x of hit) dmgTo(x, (26 + r * 8) * 5 * (np.k === 'unit' ? 1 : 0.8)); break;
      case 'charge': for (const x of hit) dmgTo(x, 105 + r * 30, x2 => { st.dist[dk(u.side, x2.side)] = 'mid'; if (rnd(st) < 0.3 - x2.mr * 0.03) stunOn(st, x2, 1, 'trample'); }); break;
      case 'aoe': for (const x of hit) dmgTo(x, 95 + r * 26 + u.P.mana * 4, x2 => buff(st, x2, 'poison', 10, 2, 'burn')); break;
      case 'bind': for (const x of hit) dmgTo(x, 50 + r * 15, x2 => { if (rnd(st) > x2.mr * 0.05) stunOn(st, x2, 1, 'np'); }); break;
      case 'curse': for (const x of hit) dmgTo(x, f.includes('pig') ? 40 : 60 + r * 20, x2 => { buff(st, x2, 'weaken', 0.3, 3, 'npc'); buff(st, x2, 'weakenAtk', f.includes('pig') ? 0.5 : 0.2, 3, 'npc'); if (f.includes('drain')) u.hp = Math.min(u.hpMax, u.hp + 40); }); break;
      case 'kill': for (const x of hit) { const re = react[x.uid];
        let p = 0.12 + r * 0.05 - x.P.luck * 0.03 - x.mr * 0.02 + (f.includes('female') && x.fem ? 0.15 : 0);
        if (re === 'block') p *= 0.6; if (re === 'seal') p = 0; if (re === 'dodge' && !f.includes('sure')) p *= 0.4; p *= mul;
        if (rnd(st) < clamp(p, 0, 0.5) && !hasB(x, 'endure') && !hasB(x, 'ward')) { emit(st, { e: 'deathblow', unit: x.uid, by: u.uid }); hurt(st, u, x, x.hp + 999, { raw: 1 }); }
        else if (hasB(x, 'ward')) { x.buffs = x.buffs.filter(b => b.k !== 'ward'); emit(st, { e: 'ward', unit: x.uid }); dmgTo(x, 70 + r * 20); }
        else dmgTo(x, 70 + r * 20); } break;
      case 'revenge': for (const x of hit) dmgTo(x, 50 + Math.min(300, u.dmgTaken * 0.6)); u.dmgTaken = 0; break;
      case 'field': {
        for (const x of team) { buff(st, x, 'atk', 0.3, 4, 'field'); buff(st, x, 'def', 0.15, 4, 'fieldD'); if (f.includes('heal')) buff(st, x, 'regen', 20, 4, 'fieldH'); }
        for (const x of hit) { buff(st, x, 'weakenAtk', 0.15, 4, 'field'); if (f.includes('curse') || f.includes('labyrinth')) buff(st, x, 'weaken', 0.25, 4, 'field'); if (f.includes('ubw') || f.includes('curse')) dmgTo(x, 45 + r * 12); }
        break; }
      case 'guard': for (const x of team) { buff(st, x, 'def', 0.6, 2, 'guard'); buff(st, x, 'shield', 60 + r * 10, 2, 'guardS'); buff(st, x, 'ward', 1, 2, 'ward'); } { const ms = masterOf(st, u.side); if (live(ms)) ms.shield = Math.max(ms.shield, 30); } break;
      case 'heal': for (const x of team) { x.buffs = x.buffs.filter(b => !['weaken', 'weakenAtk', 'poison', 'noheal', 'blind', 'stun'].includes(b.k)); x.hp = Math.min(x.hpMax, x.hp + 100 + r * 20); if (x !== u) x.gauge = clamp(x.gauge + 20, 0, 100); } break;
      case 'buff': { const on = np.k === 'army' ? team : [u]; u.buffs = u.buffs.filter(b => !['weaken', 'weakenAtk', 'poison', 'blind', 'agiDown', 'confuse'].includes(b.k)); for (const x of on) buff(st, x, 'all', 0.35, 4, 'npb'); if (f.includes('lastStand')) buff(st, u, 'endure', 1, 4, 'npe'); break; }
    }
    if (f.includes('selfKO')) { emit(st, { e: 'sacrifice', unit: u.uid }); u.hp = 0; u.alive = false; emit(st, { e: 'down', unit: u.uid }); checkOver(st); }
    if (f.includes('selfHit') && live(u)) u.hp = Math.max(1, u.hp - Math.round(u.hpMax * 0.3));
    if (L && L.team && live(u)) L.team(st, u, P || {});
    if (MARBLE[u.hero] && live(u) && !st.over) marbleOpen(st, u);
  }

  // ---- End of turn
  function endTurn(st) {
    marbleTick(st);
    if (st.over) return;
    for (const u of st.units) {
      if (!live(u)) continue;
      if (u.type === 'sv') {
        const rg = bsum(u, 'regen'); if (rg && !hasB(u, 'noheal')) u.hp = Math.min(u.hpMax, u.hp + rg);
        const po = bsum(u, 'poison'); if (po) { hurt(st, null, u, po, { raw: 1 }); emit(st, { e: 'poison', unit: u.uid, v: Math.round(po) }); }
        if (!live(u)) continue;
        const m = masterOf(st, u.side); u.sm = clamp(u.sm + (live(m) ? 6 : -8), 0, 100);
        if (!live(m) && u.cls === 'bow' && u.orphan != null && st.t >= u.orphan + 2) u.sm = 0;   // Independent Action runs out
        if (!live(m) && u.sm <= 0) { u.alive = false; u.hp = 0; emit(st, { e: 'fade', unit: u.uid }); checkOver(st); continue; }
        for (const b of u.buffs) b.turns--; u.buffs = u.buffs.filter(b => b.turns > 0);
      } else { u.mp = Math.min(u.mpMax, u.mp + u.mpReg); if (u.pas.regen) u.hp = Math.min(u.hpMax, u.hp + 3 + u.pas.regen); const sv = servantOf(st, u.side); if (live(sv) && sv.cls === 'caster') u.shield = Math.min(20, u.shield + 6); }   // Territory: a Caster wards its master
    }
    if (st.over) return;
    for (const s of st.sides) { const p = st.pick[s.id]; if (p && isCard(p.cmd)) st.last[s.id] = p.cmd; }   // what each side played (the AI reads it)
    st.pick = {}; st.q = null; st.phase = 'choose';
    if (st.t >= st.maxTurns) { st.over = { winner: null, team: null, timeout: true, t: st.t }; emit(st, { e: 'end', winner: null, timeout: 1 }); return; }
    st.t++; emit(st, { e: 'turn', t: st.t });
  }
  // How likely an NPC pair listens: 8 % at the least, more with the servant's trust (up to +20) and its bond with the master (+7 a stage),
  // more when this side is winning (up to +20) and less when it is losing (down to −15), +5 knowing who the enemy servant is; an Avenger hardly listens. 5–60 %
  function talkChance(st, id, f) {
    const u = servantOf(st, id), x = servantOf(st, f), b = bondOf(u); if (!u || !x) return 0;
    let p = 0.08 + (u.trust / 100) * 0.2 + (b ? b.s * 0.07 : 0) + clamp((u.hp / u.hpMax - x.hp / x.hpMax) * 0.4, -0.15, 0.2);
    if (((sideOf(st, id).know || {})[f] | 0) >= KNOW.name) p += 0.05;
    if (x.cls === 'avenger') p -= 0.1;
    return Math.round(clamp(p, 0.05, 0.6) * 100) / 100;
  }
  function truceEnd(st) { if (st.over) return; st.over = { winner: null, team: null, timeout: false, truce: true, t: st.t }; st.phase = 'over'; st.win = null; if (st.q) st.q.length = 0; emit(st, { e: 'end', winner: null, truce: 1 }); }
  function checkOver(st) {
    if (st.over) return;
    const standing = s => { const sv = servantOf(st, s.id); return live(sv) && (live(masterOf(st, s.id)) || (sv.cls === 'bow' && sv.orphan != null && st.t < sv.orphan + 2)); };
    const teams = new Set(st.sides.filter(standing).map(s => s.team));
    // a side whose master fell loses even if its servant still stands (it fades without mana soon); a servant gone (escape) leaves
    if (teams.size <= 1) {
      const team = teams.size ? [...teams][0] : null, w = team != null ? st.sides.filter(s => s.team === team && live(servantOf(st, s.id))) : [];
      st.over = { winner: w.length ? w[0].id : null, team, timeout: false, t: st.t }; st.phase = 'over'; st.win = null; if (st.q) st.q.length = 0;
      emit(st, { e: 'end', winner: st.over.winner, team });
    }
  }

  // ---- For the screen and the engines
  function view(st) {
    return { t: st.t, maxTurns: st.maxTurns, phase: st.phase, over: st.over, win: st.win && { id: st.win.id, by: st.win.by, n: st.win.n, kind: st.win.kind, rank: st.win.rank, sides: st.win.sides.slice(), opts: { ...st.win.opts }, choice: { ...st.win.choice } },
      dist: { ...st.dist }, env: st.env, marble: st.marble ? { ...st.marble } : null, sides: st.sides.map(s => ({ ...s, know: { ...s.know } })), units: st.units.map(u => ({ ...u, buffs: u.buffs.map(b => ({ ...b })) })) };
  }
  function summary(st) {
    const out = { winner: st.over ? st.over.winner : null, team: st.over ? st.over.team : null, t: st.t, turns: st.t, timeout: !!(st.over && st.over.timeout), ...(st.over && st.over.truce ? { truce: true } : {}), sides: {} };
    for (const sd of st.sides) {
      const m = masterOf(st, sd.id), u = servantOf(st, sd.id);
      out.sides[sd.id] = { team: sd.team, breach: sd.breach || 0, leaks: sd.leaks, know: { ...sd.know }, trust: u ? Math.round(u.trust) : 0, hp: u ? Math.max(0, Math.round(u.hp / u.hpMax * 100)) : 0, sm: u ? Math.round(u.sm) : 0,
        alive: !!(u && u.alive), gone: !!(u && u.gone), mhp: m ? Math.max(0, Math.round(m.hp / m.hpMax * 100)) : 0, malive: !!(m && m.alive), seals: m ? m.seals : 0,
        ...(u && u.bondUsed && u.bond ? { bond: u.bond.t === 'love' ? 'forYou' : 'backToBack' } : {}) };   // the bond held in this battle (the life's bond scene the morning after)
    }
    return out;
  }
  // Run a whole battle with no players (tests, balance, a battle nobody watches)
  function auto(st, cap = 60) { for (let i = 0; i < cap && !st.over; i++) { const r = resolve(st); if (r === 'window') continue; } return st; }
  // What an onlooker can tell of a battle from the room's record (co-op: news for the players not in it): the last finished turn,
  // each side's servant health (%) and whether it fell, and the sides that fired a Noble Phantasm after turn \`since\`
  function news(setup, inputs, since = 0) {
    const st = replay(setup, inputs), sum = summary(st), t = st.over ? st.t : st.t - 1, hp = {}, down = [], side = {};
    for (const [id, x] of Object.entries(sum.sides)) { hp[id] = x.hp; if (!x.alive) down.push(id); }
    for (const u of st.units) side[u.uid] = u.side;
    const np = [...new Set(st.log.filter(e => e.e === 'np' && e.t > since && e.t <= t).map(e => side[e.unit]).filter(Boolean))];
    return { t, over: !!st.over, winner: sum.winner, hp, down, np };
  }
  // Replay a battle from its setup and inputs [[turn, kind, side, value], …] (kind: 'c' choice · 'r' reaction) — the server's lockstep log
  function replay(setup, inputs) {
    const st = create(setup);
    for (let g = 0; g < 200 && !st.over; g++) {
      const forT = inputs.filter(x => x[0] === st.t);
      if (st.phase === 'choose') { for (const x of forT) if (x[1] === 'c') choose(st, x[2], x[3]); else if (x[1] === 's' && x[3]) cast(st, x[2], x[3].spell, x[3].tgt); }
      if (st.phase === 'window') { for (const x of forT) if (x[1] === 'r' && x[4] === st.win.id) react(st, x[2], x[3]); }
      const done = inputs.some(x => x[0] === st.t && x[1] === 'done' && (st.phase !== 'window' || x[2] === st.win.id));
      if (!done) break;
      resolve(st);
    }
    return st;
  }
  return { MARBLE, NP_LORE, npInfo, BOND, HABIT, habitOf, MAX_SPELLS, SPELLS, PASSIVE, cast, RANGES, MAX_TURNS, RAID_TURNS, CMDS, CARD, BEATS, ABIL, KILL, GUARD, SCALE, KNOW, SEALS, affinity, skillText, news, create, options, choose, chosen, waiting, ai, aiReact, react, resolve, view, summary, auto, replay, eff, rivals, HER, KIT, CORE };
});
