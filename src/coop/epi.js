// co-op M5: shared post-war life — the room's part. Protocol: PROTOCOL.md → "Shared post-war life (M5)".
// Phases: war → epi_ready (every player is out of the war) → epi (every living player's engine reached the start of the epilogue)
// → over (nobody alive is left on the clock). The room is the year clock: epilogue year Y+1 opens when every living player still on the
// clock reported the end of year Y. When a year opens the room also rolls that year's meetings between players; the two players of a
// meeting choose, and the first choice written for each of them stands (an absent player's choice is filled with -1 = the default).
// All state lives in room.epi (small: meetings and choices of the last EPI_KEEP years only). Handlers take the CoopRoom as R.

export const EPI_SHAPE = {
  epi_ready: { entry: 'o' }, epi_report: { year: 'n', report: 'o' }, epi_choice: { year: 'n', meet: 'n', i: 'n', as: 's' },
  epi_cfg: { speed: 'n', timer: 'n' }, epi_sync: {},
};
export const EPI_YEARS = 80;            // highest epilogue year the room opens (the engines leave the clock after 60)
export const EPI_KEEP = 3;              // years of meetings · choices kept
export const MEET_P = 0.3;              // chance that two living players meet in a year (at most one meeting per player)
export const MEET_KINDS = ['rivals', 'allies', 'servants', 'favour'];
const HERO_RE = /^[a-z0-9_]{0,24}$/;
const num = (x, lo, hi) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : 0);
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

// Entry at the start of the epilogue (engine cxStart): only known fields, bounded
export function cleanEpiEntry(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e) || typeof e.hero !== 'string' || !HERO_RE.test(e.hero)) return null;
  return { name: typeof e.name === 'string' ? e.name.slice(0, 24) : '', age: num(e.age, 0, 150), year: num(e.year, 0, 9999), hero: e.hero,
    keep: e.keep === 'stay' ? 'stay' : 'none', alive: e.alive !== false };
}
const E = r => r.epi || (r.epi = { year: 0, cfg: { speed: 1, timer: 15 }, ready: {}, got: {}, done: {}, info: {}, meets: {}, ch: {}, cht: {} });
const warDead = (r, pid) => !!(r.war && r.war.dead && r.war.dead[pid]);
// Players on the epilogue clock: in the room, alive after the war, not out of the epilogue (dead · past the cap)
export const epiLive = r => Object.keys(r.players).filter(k => !warDead(r, k) && !(r.epi && r.epi.done[k]));
// The host for the epilogue: the room's host while they are on the clock, else the lowest seat still on it
export function epiHost(r) {
  const live = epiLive(r);
  if (live.includes(r.hostId)) return r.hostId;
  return live.sort((a, b) => r.players[a].seat - r.players[b].seat)[0] || r.hostId;
}
export function epiView(r) {
  const x = r.epi;
  return { year: x.year, done: Object.keys(x.done), dead: Object.keys((r.war && r.war.dead) || {}), cfg: x.cfg, host: epiHost(r), info: x.info, ready: Object.keys(x.ready) };
}
// That year's meetings: random pairs of living players, at most one meeting each
function roll(r, y) {
  const live = epiLive(r).sort(), pairs = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) pairs.push([live[i], live[j]]);
  for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pairs[i], pairs[j]] = [pairs[j], pairs[i]]; }
  const used = new Set(), out = [];
  for (const [a, b] of pairs) if (!used.has(a) && !used.has(b) && rnd() < MEET_P) { used.add(a); used.add(b); out.push([a, b, MEET_KINDS[Math.floor(rnd() * MEET_KINDS.length)]]); }
  return out;
}
function prune(x) {
  const keep = x.year - EPI_KEEP + 1;
  for (const o of [x.meets, x.ch, x.cht]) for (const y of Object.keys(o)) if (+y < keep) delete o[y];
}
// Move the phase / the year clock as far as it can go. Returns the messages to broadcast after the save
function step(r) {
  const out = [];
  if (r.phase === 'war' && r.war && Object.keys(r.players).every(k => r.war.done[k])) { r.phase = 'epi_ready'; E(r); r.seq++; }
  if (r.phase === 'epi_ready') {
    const x = E(r), live = epiLive(r);
    if (!live.length) { r.phase = 'over'; r.seq++; out.push({ t: 'epi_over' }); return out; }
    if (live.every(k => x.ready[k])) {
      r.phase = 'epi'; x.year = 1; x.meets[1] = roll(r, 1); r.seq++;
      out.push({ t: 'epi_started', year: 1, meets: x.meets[1], cfg: x.cfg });
    }
  }
  if (r.phase === 'epi') {
    const x = r.epi;
    for (;;) {
      const live = epiLive(r);
      if (!live.length) { r.phase = 'over'; r.seq++; out.push({ t: 'epi_over' }); break; }
      if (x.year >= EPI_YEARS || !live.every(k => (x.got[k] | 0) >= x.year)) break;
      x.year++; x.meets[x.year] = roll(r, x.year); r.seq++;
      prune(x);
      out.push({ t: 'epi_year', year: x.year, meets: x.meets[x.year] });
    }
  }
  return out;
}
// After anything that may move the phase or the clock (a war report, a player leaving or kicked, an epilogue report)
export async function epiAfter(R) {
  const r = R.room; if (!r || r.status !== 'open' || !r.phase) return;
  const out = step(r); if (!out.length) return;
  r.touched = R.now();
  await R.save();
  for (const m of out) R.broadcast(m);
}

export async function epiMessage(R, ws, pid, m) {
  const r = R.room, err = code => R.send(ws, { t: 'error', code, re: m.id });
  if (m.t === 'epi_ready') {
    if (!(r.phase === 'epi_ready' || r.phase === 'epi' || (r.phase === 'war' && r.war && r.war.done[pid]))) return err('wrong_phase');
    const e = cleanEpiEntry(m.entry); if (!e) return err('bad_entry');
    const x = E(r);
    if (!x.ready[pid]) { x.ready[pid] = e; x.info[pid] = { age: e.age, keep: e.keep, alive: e.alive }; r.seq++; await R.save(); }
    R.send(ws, { t: 'ack', re: m.id });
    R.broadcast({ t: 'epi_in', playerId: pid });
    return epiAfter(R);
  }
  if (m.t === 'epi_sync') {
    if (r.phase !== 'epi' && r.phase !== 'epi_ready' && r.phase !== 'over') return err('wrong_phase');
    const x = E(r);
    return R.send(ws, { t: 'epi_state', re: m.id, year: x.year, cfg: x.cfg, meets: x.meets, ch: x.ch, room: R.view() });
  }
  if (r.phase !== 'epi' || !r.epi) return err('wrong_phase');
  const x = r.epi;
  if (m.t === 'epi_cfg') {
    if (epiHost(r) !== pid) return err('forbidden');
    x.cfg = { speed: Math.min(8, Math.max(0.25, m.speed)), timer: Math.round(Math.min(120, Math.max(5, m.timer))) };
    r.seq++; await R.save();
    return R.broadcast({ t: 'epi_cfg', cfg: x.cfg, re: m.id });
  }
  if (m.t === 'epi_report') {
    const y = m.year, me = m.report.me;
    if (!Number.isInteger(y) || y < 1 || y > x.year || !me || typeof me !== 'object' || Array.isArray(me)) return err('bad_field');
    if (x.done[pid]) return R.send(ws, { t: 'ack', re: m.id });
    x.got[pid] = Math.max(x.got[pid] | 0, y);
    x.info[pid] = { age: num(me.age, 0, 150), keep: ['stay', 'mana', 'none'].includes(me.keep) ? me.keep : 'none', alive: me.alive !== false && !me.dead, year: x.got[pid] };
    if (me.done) x.done[pid] = 1;
    r.seq++; r.touched = R.now();
    await R.save();
    R.send(ws, { t: 'ack', re: m.id });
    if (me.done) R.broadcast({ t: 'epi_out', playerId: pid });
    return epiAfter(R);
  }
  if (m.t === 'epi_choice') {
    const y = m.year, k = m.meet, L = x.meets[y], mt = L && Number.isInteger(k) ? L[k] : null, who = m.as || pid;
    if (!mt || !Number.isInteger(m.i) || m.i < -1 || m.i > 3 || (mt[0] !== who && mt[1] !== who) || (who !== pid && mt[0] !== pid && mt[1] !== pid) || (who === pid && m.i < 0)) return err('bad_field');
    const C = (x.ch[y] || (x.ch[y] = {}))[k] || (x.ch[y][k] = {}), T = (x.cht[y] || (x.cht[y] = {}))[k] || (x.cht[y][k] = {});
    if (C[who] !== undefined) return R.send(ws, { t: 'ack', re: m.id, dup: true, val: C[who] });
    // Filling the other player's choice (-1 = their default): at once when they are off the clock or out of the room, otherwise only after
    // my own choice has waited longer than the decision time + 8 s
    if (who !== pid) {
      const gone = !r.players[who] || x.done[who] || warDead(r, who);
      if (m.i !== -1 || (!gone && (T[pid] === undefined || R.now() - T[pid] < (x.cfg.timer + 8) * 1000))) return err('too_early');
    }
    C[who] = m.i; T[who] = R.now(); r.seq++;
    await R.save();
    R.send(ws, { t: 'ack', re: m.id, val: m.i });
    return R.broadcast({ t: 'epi_choice', year: y, meet: k, pid: who, i: m.i }, ws);
  }
}
