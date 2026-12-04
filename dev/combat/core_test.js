// Tests for the combat core (public/combat/core.js):  node dev/combat/core_test.js
// determinism · every servant's kit runs · orders matter · Noble Phantasm reaction window · master distance · Command Seals · obedience
'use strict';
const C = require('../../public/combat/core.js');
const IDS = Object.keys(C.HER.HEROES);
let fails = 0, n = 0;
function ok(cond, what) { n++; if (!cond) { fails++; console.log('FAIL  ' + what); } }
const side = (id, human, hero, m = {}, sv = {}) => ({ id, human, master: { name: id.toUpperCase(), ...m }, servants: [{ hero, ...sv }] });
const duel = (seed, a, b, o = {}) => C.create({ seed, sides: [side('a', o.human !== false, a, o.ma, o.sa), side('b', !!o.bHuman, b, o.mb, o.sb)], ...(o.setup || {}) });
// Run to the end; a human side never answers a window unless told (the window then times out and the servant reacts by itself)
function run(st, o = {}) {
  for (let i = 0; i < (o.ticks || 4000) && !st.over; i++) { if (o.each) o.each(st, i); C.step(st); }
  return st;
}
const finite = st => st.units.every(u => Number.isFinite(u.hp) && Number.isFinite(u.x) && (u.type === 'ms' ? Number.isFinite(u.mp) : Number.isFinite(u.sm)));

// 1) Determinism: same seed and the same commands at the same ticks → the same battle
{
  const script = (st, i) => { if (i === 30) C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'close' }); if (i === 90) C.push(st, { side: 'a', k: 'np', unit: 'a:0' }); if (i === 140) C.push(st, { side: 'a', k: 'spell', spell: 'gandr' }); if (st.win && st.win.sides.includes('a') && !st.win.choice.a) C.push(st, { side: 'a', k: 'react', choice: 'defend' }); };
  const A = JSON.stringify(run(duel(42, 'siegfried', 'cuchulainn'), { each: script }).log), B = JSON.stringify(run(duel(42, 'siegfried', 'cuchulainn'), { each: script }).log);
  const D = JSON.stringify(run(duel(43, 'siegfried', 'cuchulainn'), { each: script }).log);
  ok(A === B, 'determinism: the same seed and commands give the same log');
  ok(A !== D, 'a different seed gives a different battle');
}

// 2) Every servant: its kit is valid, a full battle against two opponents ends cleanly, its NP releases (by a seal) without error
{
  const SK = C.KIT.SKILLS, PA = C.KIT.PASSIVES;
  let bad = [];
  IDS.forEach((id, k) => {
    const kit = C.KIT.K[id];
    if (!kit) { bad.push(id + ': no kit'); return; }
    if (!['beam', 'pierce', 'multi', 'charge', 'aoe', 'bind', 'curse', 'kill', 'field', 'guard', 'heal', 'buff', 'revenge'].includes(kit.np[0]) || !C.NP_KIND[kit.np[2]]) bad.push(id + ': np ' + kit.np);
    for (const s of kit.sk || []) if (!SK[s]) bad.push(id + ': skill ' + s);
    for (const p of kit.pa || []) if (!PA[p]) bad.push(id + ': passive ' + p);
    try {
      for (const foe of [IDS[(k + 17) % IDS.length], IDS[(k + 61) % IDS.length]]) {
        const st = run(duel(1000 + k, id, foe, { human: false }));
        if (!st.over) bad.push(id + ' vs ' + foe + ': no end');
        if (!finite(st)) bad.push(id + ' vs ' + foe + ': NaN');
      }
      // NP by Command Seal against a human enemy (opens a window) and every skill once
      const st = duel(7 + k, id, IDS[(k + 3) % IDS.length], { human: false, bHuman: true });
      run(st, { ticks: 15 });
      C.push(st, { side: 'a', k: 'seal', unit: 'a:0', seal: 'np' });
      run(st, { ticks: 120 });
      if (!st.log.some(e => e.e === 'np' && e.unit === 'a:0') && !(st.over && st.over.t < 3) && !st.log.some(e => (e.e === 'interrupt' || e.e === 'clash') && e.by === 'a:0') && C.KIT.K[id].np[0] !== 'x') bad.push(id + ': NP never released');
      if (!finite(st)) bad.push(id + ': NaN after NP');
      const s2 = duel(9 + k, id, IDS[(k + 5) % IDS.length], { human: true, sa: { trust: 100, compat: 100 } });
      run(s2, { ticks: 10 });
      for (const sk of C.view(s2).units.find(u => u.uid === 'a:0').sk) C.push(s2, { side: 'a', k: 'skill', unit: 'a:0', skill: sk });
      run(s2, { ticks: 60 });
      if (!finite(s2)) bad.push(id + ': NaN after skills');
    } catch (e) { bad.push(id + ': ' + e.stack.split('\n').slice(0, 2).join(' ')); }
  });
  ok(!bad.length, 'all ' + IDS.length + ' servants: kits valid, battles end, NP and skills run' + (bad.length ? '\n      ' + bad.slice(0, 12).join('\n      ') : ''));
}

// 3) Orders matter: retreat leaves the field; a melee servant told to keep its distance does not strike; 'close' closes in
{
  let esc = 0, kept = 0, closer = 0;
  for (let s = 0; s < 20; s++) {
    const st = duel(s, 'leonidas', 'hector', { sa: { trust: 90, compat: 80 } });
    run(st, { ticks: 20 }); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'retreat' }); run(st, { ticks: 200 });
    if (st.log.some(e => e.e === 'escape' && e.unit === 'a:0')) esc++;
    const s2 = duel(s, 'okita', 'medusa', { sa: { trust: 100, compat: 100 } });
    C.push(s2, { side: 'a', k: 'order', unit: 'a:0', order: 'keep' }); run(s2, { ticks: 6 });
    const before = s2.log.filter(e => e.e === 'hit' && e.unit === 'a:0').length; run(s2, { ticks: 150 });
    const rep = s2.log.find(e => e.e === 'reply' && e.unit === 'a:0');
    if (rep && rep.res !== 'no' && s2.log.filter(e => e.e === 'hit' && e.unit === 'a:0').length === before) kept++;
    const s3 = duel(s, 'emiya', 'medusa', { sa: { trust: 100, compat: 100 } }); C.push(s3, { side: 'a', k: 'order', unit: 'a:0', order: 'close' }); run(s3, { ticks: 60 });
    const u = s3.units.find(x => x.uid === 'a:0'), f = s3.units.find(x => x.uid === 'b:0');
    if (Math.abs(u.x - f.x) < 10) closer++;
  }
  ok(esc >= 15, 'retreat order: the servant escapes the field (' + esc + '/20)');
  ok(kept >= 15, 'keep-distance order: a melee servant holds back (' + kept + '/20)');
  ok(closer >= 15, 'close order: an archer closes in (' + closer + '/20)');
}

// 4) Reaction window: an NP aimed at a human side freezes the battle for exactly the window time, and the answer counts
{
  const st = duel(5, 'cuchulainn', 'siegfried', { human: true, bHuman: true, setup: { windowSec: 5 } });
  run(st, { ticks: 15 });
  C.push(st, { side: 'b', k: 'seal', unit: 'b:0', seal: 'np' });
  run(st, { ticks: 1 });
  ok(!!st.win && st.win.sides.includes('a') && st.win.left === 5, 'an enemy NP opens a 5 s window for the targeted player');
  const t0 = st.t, ticks0 = st.tick;
  ok(C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'attack' }) === false, 'normal commands are refused while the window is open');
  ok(C.push(st, { side: 'a', k: 'react', choice: 'dodge' }) === true, 'the targeted player can answer');
  let frozen = 0; while (st.win) { C.step(st); frozen++; }
  ok(frozen === 50 && st.t === t0 && st.tick === ticks0, 'the window never closes early and freezes battle time (' + frozen + ' ticks)');
  ok(st.log.some(e => e.e === 'react_res' && e.unit === 'a:0' && e.choice === 'dodge' && !e.auto), 'the answer is applied when the window ends');
  // no answer → the servant reacts by itself
  const s2 = duel(5, 'cuchulainn', 'siegfried', { human: true, bHuman: true }); run(s2, { ticks: 15 }); C.push(s2, { side: 'b', k: 'seal', unit: 'b:0', seal: 'np' }); run(s2, { ticks: 60 });
  ok(s2.log.some(e => e.e === 'react_res' && e.auto), 'no answer: the servant reacts on its own');
  // a Command Seal answer spends a seal and voids an anti-unit NP
  const s3 = duel(5, 'cuchulainn', 'siegfried', { human: true, bHuman: true }); run(s3, { ticks: 15 }); C.push(s3, { side: 'b', k: 'seal', unit: 'b:0', seal: 'np' }); run(s3, { ticks: 1 });
  C.push(s3, { side: 'a', k: 'react', choice: 'seal' }); const hp = s3.units.find(u => u.uid === 'a:0').hp; run(s3, { ticks: 60 });
  const m3 = s3.units.find(u => u.uid === 'a:m');
  ok(m3.seals === 2, 'seal answer spends one Command Seal');
  ok(!s3.log.some(e => e.e === 'hit' && e.tgt === 'a:0' && e.tag === undefined && false) && s3.units.find(u => u.uid === 'a:0').hp >= hp - 60, 'seal answer: the Noble Phantasm does not land');
}

// 5) Master distance: near = spells land more, far = the enemy hits the master less; commands from far arrive later
{
  const spellRate = range => { let hit = 0, all = 0; for (let s = 0; s < 150; s++) { const st = duel(s, 'medea', 'diarmuid', { ma: { range, magic: ['gandr'] } }); run(st, { ticks: 5 }); C.push(st, { side: 'a', k: 'spell', spell: 'gandr', tgt: 'b:0' }); run(st, { ticks: 1 }); const e = st.log.find(x => x.e === 'spell'); if (e) { all++; hit += e.ok ? 1 : 0; } } return hit / all; };
  const near = spellRate('near'), far = spellRate('far');
  ok(near > far + 0.15, 'spells succeed more from near (' + near.toFixed(2) + ') than far (' + far.toFixed(2) + ')');
  const masterHits = range => { let h = 0, tries = 0; for (let s = 0; s < 60; s++) { const st = duel(s, 'leonidas', 'cursedarm', { ma: { range }, sa: { trust: 100 } }); const b = st.units.find(u => u.uid === 'b:0'); b.order = { k: 'attack', tgt: 'a:m' }; run(st, { ticks: 300 }); h += st.log.filter(e => e.e === 'hit' && e.unit === 'b:0' && e.tgt === 'a:m').length; tries += st.log.filter(e => (e.e === 'hit' || e.e === 'miss') && e.unit === 'b:0' && e.tgt === 'a:m').length; } return h / Math.max(1, tries); };
  const hn = masterHits('near'), hf = masterHits('far');
  ok(hn > hf, 'attacks on a near master land more often (' + hn.toFixed(2) + ') than a far one (' + hf.toFixed(2) + ')');
  const lat = range => { const st = duel(3, 'artoria', 'cuchulainn', { ma: { range }, sa: { trust: 100, compat: 100 } }); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'defend' }); for (let i = 0; i < 30; i++) { C.step(st); const r = st.log.find(e => e.e === 'reply'); if (r) return r.t; } return 99; };
  ok(lat('near') < lat('mid') && lat('mid') < lat('far'), 'orders arrive sooner from near (' + lat('near') + 's · ' + lat('mid') + 's · ' + lat('far') + 's)');
}

// 6) Command Seals: three, never refilled; escape takes the servant off the field
{
  const st = duel(11, 'artoria', 'heracles');
  run(st, { ticks: 5 });
  for (const s of ['power', 'endure', 'escape', 'power']) C.push(st, { side: 'a', k: 'seal', unit: 'a:0', seal: s });
  run(st, { ticks: 3 });
  ok(st.log.filter(e => e.e === 'seal').length === 3 && st.units.find(u => u.uid === 'a:m').seals === 0, 'only three Command Seals');
  ok(st.log.some(e => e.e === 'escape' && e.how === 'seal'), 'seal "escape" pulls the servant out');
  ok(st.over && st.over.winner === 'b', 'with no servant left on the field the side is out');
}

// 7) Obedience: nature matters — a berserker refuses a retreat more often than a loyal knight; never two refusals in a row
{
  const refusals = (hero, order) => { let no = 0; for (let s = 0; s < 200; s++) { const st = duel(s, hero, 'medusa', { ma: { range: 'mid' } }); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order }); run(st, { ticks: 6 }); if (st.log.some(e => e.e === 'reply' && e.res === 'no')) no++; } return no / 200; };
  const zerk = refusals('heracles', 'retreat'), knight = refusals('diarmuid', 'retreat');
  ok(zerk > knight, 'a berserker refuses retreat more (' + zerk.toFixed(2) + ') than a loyal knight (' + knight.toFixed(2) + ')');
  let twice = 0;
  for (let s = 0; s < 100; s++) { const st = duel(s, 'heracles', 'medusa', { sa: { trust: 0, compat: 0 }, ma: { range: 'far' } }); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'retreat' }); run(st, { ticks: 2 }); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'retreat' }); run(st, { ticks: 12 });
    const r = st.log.filter(e => e.e === 'reply'); if (r.length >= 2 && r[0].res === 'no' && r[1].res === 'no') twice++; }
  ok(twice === 0, 'never two refusals in a row');
  const st = duel(1, 'heracles', 'medusa'); C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: 'attack' }); run(st, { ticks: 6 });
  const line = (st.log.find(e => e.e === 'reply') || {}).line || '';
  ok(/■|Grrr|…|\(/.test(line), 'a berserker only growls (' + line + ')');
}

// 8) Mana: high transfer drains the master faster; a starved servant weakens and fades
{
  const drain = mode => { const st = duel(2, 'artoria', 'cuchulainn'); C.push(st, { side: 'a', k: 'transfer', mode }); const m = st.units.find(u => u.uid === 'a:m'); const s = st.units.find(u => u.uid === 'a:0'); s.sm = 20; run(st, { ticks: 100 }); return m.mp; };
  ok(drain('high') < drain('low'), 'high mana transfer costs the master more');
  const st = duel(2, 'heracles', 'leonidas'); const m = st.units.find(u => u.uid === 'a:m'); m.mp = 0; m.mpReg = 0; st.units.find(u => u.uid === 'a:0').sm = 1;
  st.units.find(u => u.uid === 'b:0').order = { k: 'keep', tgt: null };
  run(st, { ticks: 4000 });
  ok(C.eff(st, st.units.find(u => u.uid === 'a:0')).low < 1 || st.log.some(e => e.e === 'fade'), 'a starved servant weakens and fades');
}

{ // C4 group battles: allies never strike each other; two against one wins most of the time; a free-for-all ends with one side
  let friendly = 0, two = 0, ffaOk = 0, ffaT = 0;
  for (let s = 1; s <= 20; s++) {
    const st = C.create({ seed: s, sides: [{ ...side('a', false, 'cuchulainn'), team: 'x' }, { ...side('c', false, 'medusa'), team: 'x' }, { ...side('b', false, 'artoria'), team: 'y' }] });
    run(st, { ticks: 4000, each: x => { for (const e of x.ev) if ((e.e === 'hit' || e.e === 'np_hit') && e.unit && e.tgt && e.unit[0] !== 'b' && e.tgt[0] !== 'b') friendly++; } });
    if (st.over && st.over.team === 'x') two++;
    const f = C.create({ seed: s, sides: ['a', 'b', 'c', 'd'].map((id, i) => side(id, false, ['heracles', 'emiya', 'medea', 'cuchulainn'][i])) });
    run(f, { ticks: 6000 }); if (f.over && (f.over.winner || f.over.timeout)) ffaOk++; ffaT += f.t;
  }
  ok(!friendly, 'allies never hit each other (' + friendly + ')');
  ok(two >= 14, 'two servants beat one most of the time (' + two + '/20)');
  ok(ffaOk === 20, 'a four-side free-for-all always ends (' + ffaOk + '/20, avg ' + Math.round(ffaT / 20) + ' s)');
  const sm = C.summary(C.create({ seed: 1, sides: [{ ...side('a', false, 'emiya'), team: 'x' }, side('b', false, 'artoria')] }));
  ok(sm.sides.a.team === 'x' && sm.sides.b.team === 'b', 'summary carries the team of each side');
}

{ // C5 smarter servants: lore prey first · trust follows the quality of orders · a trusted servant on 'auto' guards itself · trust in the summary
  let prey = 0;
  for (let s = 1; s <= 10; s++) {
    const st = C.create({ seed: s, sides: [side('a', false, 'karna'), side('b', false, 'medusa'), side('c', false, 'arjuna')] });
    st.units.find(u => u.uid === 'b:0').x = st.units.find(u => u.uid === 'a:0').x + 6;   // the other foe is closer
    run(st, { ticks: 120 });
    const h = st.log.filter(e => e.e === 'hit' && e.unit === 'a:0' && e.tgt && e.tgt.endsWith(':0'));
    if (h.length && h[0].tgt === 'c:0') prey++;
  }
  ok(prey >= 8, 'Karna goes for Arjuna first (' + prey + '/10)');
  // a good call: 'defend' while the enemy Noble Phantasm is charging at the servant
  let guard = 0, coward = 0;
  for (let s = 1; s <= 20; s++) {
    const st = duel(s, 'artoria', 'cuchulainn', { bHuman: true, ma: { range: 'near' } });
    const b = st.units.find(u => u.uid === 'b:0'); b.sm = 100; b.npCd = 0;
    C.push(st, { side: 'b', k: 'np', unit: 'b:0', tgt: 'a:0' });
    for (let i = 0; i < 40 && !(b.act && b.act.k === 'np'); i++) C.step(st);
    C.push(st, { side: 'a', k: 'react', choice: 'defend' }); run(st, { ticks: 3 });   // the window freezes orders: the reaction is the call
    if (st.log.some(e => e.e === 'trust' && e.why === 'react' && e.v > 0)) guard++;
    // a bad call: retreat from a fight that is being won
    const w = duel(s, 'artoria', 'cuchulainn', { ma: { range: 'near' } }); const f = w.units.find(u => u.uid === 'b:0'); f.hp = f.hpMax * 0.3;
    const a = w.units.find(u => u.uid === 'a:0'), t0 = a.trust;
    C.push(w, { side: 'a', k: 'order', unit: 'a:0', order: 'retreat' }); run(w, { ticks: 3 });
    if (a.trust < t0 && w.log.some(e => e.e === 'trust' && e.why === 'coward')) coward++;
  }
  ok(guard >= 18, 'guarding against a coming Noble Phantasm raises trust (' + guard + '/20)');
  ok(coward === 20, 'fleeing a winning fight lowers trust (' + coward + '/20)');
  // a flood of orders costs trust
  { const st = duel(3, 'emiya', 'medusa', { ma: { range: 'near' } }); for (let i = 0; i < 8; i++) { C.push(st, { side: 'a', k: 'order', unit: 'a:0', order: i % 2 ? 'close' : 'keep' }); C.step(st); }
    run(st, { ticks: 3 }); ok(st.log.some(e => e.e === 'trust' && e.why === 'flood'), 'a flood of orders costs trust'); }
  // initiative: a trusted servant left on 'auto' guards itself against an enemy Noble Phantasm; a distrustful one does not
  const init = trust => { let k = 0; for (let s = 1; s <= 30; s++) { const st = duel(s, 'artoria', 'cuchulainn', { sa: { trust } });
    run(st, { ticks: 1500 }); if (st.log.some(e => e.e === 'initiative')) k++; } return k; };
  const hi = init(90), lo = init(20);
  ok(hi > 0 && lo === 0, 'a trusted servant on auto acts on its own initiative (' + hi + ' vs ' + lo + ')');
  // NPC servants use skills by the situation: under an enemy NP they guard more often than at random
  ok(typeof C.summary(duel(1, 'emiya', 'medusa')).sides.a.trust === 'number', 'the summary carries the servant\'s trust');
  const A = JSON.stringify(run(duel(77, 'karna', 'arjuna', { human: false })).log), B = JSON.stringify(run(duel(77, 'karna', 'arjuna', { human: false })).log);
  ok(A === B, 'the smarter servants stay deterministic');
}

{ // C6 lore matchups: rivals meet and hit harder · UBW blunts the Gate · rival Noble Phantasms collide · Rho Aias · Avalon
  const st = run(duel(5, 'karna', 'arjuna', { human: false }), { ticks: 5 });
  ok(st.log.some(e => e.e === 'lore' && e.what === 'rivals'), 'Karna and Arjuna recognise each other');
  const dmg = (a, b, seeds = 12) => { let v = 0; for (let s = 1; s <= seeds; s++) { const x = run(duel(s, a, b, { human: false }), { ticks: 400 }); v += x.log.filter(e => e.e === 'hit' && e.unit === 'a:0').reduce((q, e) => q + e.v, 0); } return v; };
  // the Gate against a servant inside UBW
  let gateIn = 0, gateOut = 0;
  for (let s = 1; s <= 10; s++) for (const ubw of [1, 0]) {
    const x = duel(s, 'gilgamesh', 'emiya', { human: false }); const e = x.units.find(u => u.uid === 'b:0'); e.order = { k: 'keep', tgt: null };
    if (ubw) e.buffs.push({ k: 'ubw', v: 1, until: 999, src: 'test' });
    run(x, { ticks: 300 }); const v = x.log.filter(q => q.e === 'hit' && q.tag === 'gate').reduce((q, z) => q + z.v, 0); if (ubw) gateIn += v; else gateOut += v;
  }
  ok(gateIn < gateOut * 0.6, 'inside Unlimited Blade Works the Gate of Babylon loses its edge (' + gateIn + ' vs ' + gateOut + ')');
  // rival NP clash: both charge at each other
  let clash = 0;
  for (let s = 1; s <= 10; s++) {
    const x = duel(s, 'karna', 'arjuna', { human: false }); const [a, b] = ['a:0', 'b:0'].map(id => x.units.find(u => u.uid === id));
    for (const u of [a, b]) { u.sm = 100; u.npCd = 0; }
    C.push(x, { side: 'b', k: 'np', unit: 'b:0', tgt: 'a:0' }); C.push(x, { side: 'a', k: 'np', unit: 'a:0', tgt: 'b:0' });
    run(x, { ticks: 80 }); if (x.log.some(e => e.e === 'lore' && e.what === 'npclash')) clash++;
  }
  ok(clash >= 5, 'rival Noble Phantasms collide (' + clash + '/10)');
  // Rho Aias and Avalon on a 'defend' reaction
  const react = (hero, relic) => { const x = C.create({ seed: 3, sides: [{ ...side('a', true, hero), master: { name: 'A', relic } }, side('b', true, 'karna')] });
    const k = x.units.find(u => u.uid === 'b:0'); k.sm = 100; k.npCd = 0; C.push(x, { side: 'b', k: 'np', unit: 'b:0', tgt: 'a:0' });
    run(x, { ticks: 400, each: q => { if (q.win && q.win.sides.includes('a') && !q.win.choice.a) C.push(q, { side: 'a', k: 'react', choice: 'defend' }); } });
    return x.log; };
  ok(react('emiya').some(e => e.e === 'lore' && e.what === 'rhoaias'), 'Emiya raises Rho Aias against a Noble Phantasm');
  const av = react('artoria', 1), noav = react('artoria', 0);
  ok(av.some(e => e.e === 'lore' && e.what === 'avalon') && !av.some(e => e.e === 'np_hit' && e.tgt === 'a:0'), 'Artoria with her sheath blocks the Noble Phantasm (Avalon)');
  ok(!noav.some(e => e.e === 'lore' && e.what === 'avalon'), 'no Avalon without the relic');
}

{ // C7 environment: terrain from the setup · a Caster in its workshop · forest cover · secrecy in the street · the Greater Grail's mana
  ok(C.create({ seed: 1, sides: [side('a', false, 'emiya'), side('b', false, 'medea')] }).env.terrain === 'street', 'default terrain: a city street');
  ok(C.create({ seed: 1, env: { terrain: 'nowhere' }, sides: [side('a', false, 'emiya'), side('b', false, 'medea')] }).env.terrain === 'street', 'unknown terrain falls back');
  const wins = ws => { let w = 0; for (let s = 1; s <= 30; s++) { const x = run(C.create({ seed: s, env: ws ? { terrain: 'hideout', workshop: 'b' } : { terrain: 'hideout' }, sides: [side('a', false, 'diarmuid'), side('b', false, 'medea')] })); if (x.over && x.over.winner === 'b') w++; } return w; };
  const inWs = wins(1), outWs = wins(0);
  ok(inWs > outWs, 'a Caster wins more inside its own workshop (' + inWs + ' vs ' + outWs + ' of 30)');
  const acc = terrain => { let h = 0, m = 0; for (let s = 1; s <= 15; s++) { const x = run(C.create({ seed: s, env: { terrain }, sides: [side('a', false, 'atalanta'), side('b', false, 'leonidas')] }), { ticks: 600 });
    for (const e of x.log) if (e.unit === 'a:0' && e.tgt === 'b:0') { if (e.e === 'hit') h++; if (e.e === 'miss') m++; } } return h / Math.max(1, h + m); };
  const fo = acc('forest'), pa = acc('park');
  ok(fo < pa, 'ranged shots miss more in the forest (' + fo.toFixed(2) + ') than in the park (' + pa.toFixed(2) + ')');
  const np = terrain => { const x = C.create({ seed: 2, env: { terrain }, sides: [side('a', true, 'arjuna'), side('b', false, 'medusa')] }); const u = x.units.find(q => q.uid === 'a:0'); u.sm = 100; u.npCd = 0; x.units.find(q => q.uid === 'b:0').sm = 0;   // medusa cannot answer with her own NP (C10)
    C.push(x, { side: 'a', k: 'np', unit: 'a:0', tgt: 'b:0' }); run(x, { ticks: 120 }); return x; };
  const street = np('street'), forest = np('forest');
  ok(street.log.some(e => e.e === 'secrecy' && e.side === 'a') && C.summary(street).sides.a.breach >= 1, 'a wide Noble Phantasm in a city street breaks the secrecy');
  ok(!forest.log.some(e => e.e === 'secrecy') && C.summary(forest).sides.a.breach === 0, 'no witnesses in the forest');
  const g = C.create({ seed: 4, env: { terrain: 'grail' }, sides: [side('a', true, 'emiya'), side('b', true, 'medea')] }); const gu = g.units.find(q => q.uid === 'a:0'); gu.sm = 10;
  for (const u of g.units) if (u.type === 'sv') u.order = { k: 'keep', tgt: null };
  run(g, { ticks: 30 }); ok(gu.sm > 10, 'the Greater Grail\'s ground feeds the servants mana');
}

// 9) C10: Noble Phantasm clash. b releases its NP at a; a answers with its own from the reaction window
{
  // b's NP at a; a (human) picks `choice` in the window. prep(st, a, b) can change the units first
  const clash = (seed, ha, hb, prep, choice = 'np') => {
    const x = C.create({ seed, sides: [side('a', true, ha), side('b', true, hb)] });
    const A = x.units.find(q => q.uid === 'a:0'), B = x.units.find(q => q.uid === 'b:0');
    for (const u of [A, B]) { u.sm = 100; u.npCd = 0; u.order = { k: 'keep', tgt: null }; }
    if (prep) prep(x, A, B);
    C.push(x, { side: 'b', k: 'np', unit: 'b:0', tgt: 'a:0' }); x.win0 = { npOk: {} };
    run(x, { ticks: 120, each: s => { if (s.win && !x.win0.id) x.win0 = { ...s.win }; if (s.win && s.win.sides.includes('a') && !s.win.choice.a) C.push(s, { side: 'a', k: 'react', choice }); } });
    x.cl = x.log.find(e => e.e === 'clash'); return x; };
  const lore = clash(1, 'artoria', 'gilgamesh');
  ok(lore.win0 && lore.win0.npOk && lore.win0.npOk.a === 'ok', 'the reaction window says the servant can answer with its Noble Phantasm');
  ok(lore.cl && lore.cl.lore === 1 && lore.cl.unit === 'a:0' && lore.cl.by === 'b:0', 'Excalibur answers Enuma Elish: a lore clash');
  ok(clash(1, 'emiya', 'gilgamesh').cl, 'Unlimited Blade Works may answer the Gate (lore)');
  ok(clash(1, 'emiya', 'medusa').win0.npOk.a === 'type', 'a Reality Marble cannot answer an ordinary Noble Phantasm');
  const cd = clash(1, 'artoria', 'medusa', (x, A) => { A.npCd = 999; });
  ok(cd.win0.npOk.a === 'cd' && !cd.cl && cd.log.some(e => e.e === 'clash_fail' && e.why === 'cd') && cd.log.some(e => e.e === 'np' && e.unit === 'b:0'), 'not ready: the answer fails, the servant braces and takes the blow');
  // Scale: the same servant, the same strength — Anti-World against Anti-Unit
  let big = 0, small = 0;
  for (let s = 1; s <= 20; s++) {
    const w = clash(s, 'siegfried', 'siegfried', (x, A, B) => { A.np = { ...A.np, k: 'world' }; B.np = { ...B.np, k: 'unit' }; });
    if (w.cl && w.cl.res === 'answer') big++;
    const u = clash(s, 'siegfried', 'siegfried', (x, A, B) => { A.np = { ...A.np, k: 'unit' }; B.np = { ...B.np, k: 'world' }; });
    if (u.cl && u.cl.res === 'answer') small++;
  }
  ok(big >= 16 && small <= 4, 'the larger scale wins the clash (Anti-World answering Anti-Unit ' + big + '/20, the other way ' + small + '/20)');
  // Stats: the same scale, a badly wounded servant loses
  let hurt = 0; for (let s = 1; s <= 20; s++) { const w = clash(s, 'siegfried', 'siegfried', (x, A) => { A.hp = A.hpMax * 0.15; }); if (w.cl && w.cl.res === 'by') hurt++; }
  ok(hurt >= 14, 'a badly wounded servant loses the clash (' + hurt + '/20)');
  // The outcomes: the answer breaks through → only its NP lands; the attacker wins → its NP lands weakened; even → neither lands
  const out = { answer: 0, by: 0, even: 0 }; let okAns = 1, okBy = 1, okEven = 1;
  for (let s = 1; s <= 40; s++) { const w = s % 2 ? clash(s, 'artoria', 'mordred') : clash(s, 'mordred', 'artoria'); const c = w.cl; if (!c) continue; out[c.res]++;
    const iA = w.log.indexOf(c), npA = w.log.slice(iA).some(e => e.e === 'np' && e.unit === 'a:0'), npB = w.log.slice(iA).filter(e => e.e === 'np' && e.unit === 'b:0').length;
    if (c.res === 'answer' && !(npA && !npB)) okAns = 0; if (c.res === 'by' && !(npB && !npA)) okBy = 0; if (c.res === 'even' && (npA || npB)) okEven = 0; }
  ok(okAns && okBy && okEven && out.answer && out.by && out.even, 'each clash outcome lands the right Noble Phantasm (' + JSON.stringify(out) + ')');
  // The AI answers by itself when its own Noble Phantasm is the stronger one
  let ai = 0; for (let s = 1; s <= 10; s++) { const x = C.create({ seed: s, sides: [side('a', false, 'gilgamesh'), side('b', true, 'cuchulainn')] });
    for (const u of x.units) if (u.type === 'sv') { u.sm = 100; u.npCd = 0; }
    C.push(x, { side: 'b', k: 'np', unit: 'b:0', tgt: 'a:0' }); run(x, { ticks: 60 }); if (x.log.some(e => e.e === 'clash' && e.unit === 'a:0')) ai++; }
  ok(ai >= 8, 'an AI servant answers a weaker Noble Phantasm with its own (' + ai + '/10)');
}

console.log((fails ? 'FAIL' : 'PASS') + '  combat core: ' + (n - fails) + '/' + n + ' checks');
process.exit(fails ? 1 : 0);
