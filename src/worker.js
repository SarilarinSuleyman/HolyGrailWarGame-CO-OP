// Holy Grail War — server-side code
// Game files (public/) are served directly by Cloudflare; this only handles /api/ requests.
//
//   GET  /api/health  health check
//   POST /api/life    receives the game result anonymously when a life ends
//   POST /api/life/fix  fills lives stored with an empty servant field (while new servants were missing from the allow list) from that device's records
//   GET  /api/stats   returns the combined results (the combined result is kept as one D1 row and only one request recounts every 10 minutes)
//                     ?since=&until= (ms timestamps, since=new is when the 17 new servants were first recorded) — only that period, by class · servant · ending (stats page /stats.html)
//   POST /api/ghost   sends a surviving pair to another winter (name included only if they chose to make it public)
//   GET  /api/ghost   ?year=&dev= — receives a few pairs from other devices that survived a war 1~40 years earlier
//   POST /api/ghost/shown · /withdraw · /report — appearance count, withdrawing, reporting (hidden after 3)
//   POST /api/ghost/result  result of the war that pair cut into (sent once by the receiving device when the war ends)
//   POST /api/ghost/news    the sending device fetches news of its pairs' results (contains no info about the receiving player)
//   POST /api/ghost/mine    list of pairs not yet withdrawn by the sending device (and linked devices) — the 'sent pairs' tab on the title screen
//   POST /api/sync/new · /code · /join · /pull · /push · /leave · /devs · /kick · /name
//        Device link: so the same person can use the same records across web · mobile, keeps a compressed record bundle under a secret key.
//        The key itself is not stored, only its hash. A link code can be used only once within 10 minutes.
//        Each device gets its own pass (dk) and only its hash is stored. Disconnecting another device from the list deletes only that device's pass.
//        The device list keeps only the device kind (e.g. 'iPhone · Safari'), a user-given name, when linked, and when last synced.
//        Deleted 180 days after last access or when all devices disconnect. The contents are never opened (only the size is checked).
//
// Received: servant · class, ending kind, Grail state, city, origin, circuit rank, age at death, language,
//          the list of achievements unlocked so far on that device, a random number generated per device.
// Not received: names, sentences the player typed such as wishes · last words, IP addresses.
//   (Only for name reports, so the same person cannot report several times, a short value made irreversibly by mixing
//    the client address with a value only the server knows is stored with the report record. The address itself is not stored.)
//
// Security: every request is checked assuming anyone can send it with a script.
//   - Limit the body size while reading it (content-length is not trusted)
//   - Servants · classes · achievements · origins · cities only accept values that exist in the game (src/known.js, auto-generated at build)
//   - Every /api/ request is rate-limited per client address
//   - Limit the number of results and pairs one device can send per day
//   - A report only hides a pair once it comes from 3 different client addresses
import { KNOWN } from './known.js';
import { coopRoute } from './coop/room.js';
export { CoopRoom } from './coop/room.js'; // co-op M2: room Durable Object (COOP_ROOM in wrangler.jsonc)

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra },
  });

const HEROES = KNOWN.heroes, ACH = new Set(KNOWN.ach), ORIGINS = new Set(KNOWN.origins), CITIES = new Set(KNOWN.cities);
const heroOk = h => (typeof h === 'string' && Object.prototype.hasOwnProperty.call(HEROES, h) ? h : null);

// Count the size while reading the body. Stop right there if it exceeds the limit.
async function readJson(request, max) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch {} throw new TooBig(); }
    chunks.push(value);
  }
  const buf = new Uint8Array(size); let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(buf)); } catch { return null; }
}
class TooBig extends Error {}

const ipOf = request => request.headers.get('cf-connecting-ip') || 'x';
// Rate limit per client address (20 per minute). Counted separately per kind.
async function slowDown(env, request, kind) {
  if (!env.RL) return false;
  const { success } = await env.RL.limit({ key: kind + ':' + ipOf(request) });
  return !success;
}
const SLOW = () => json({ ok: false, error: 'slow_down' }, 429);

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS lives (
     id TEXT PRIMARY KEY, ts INTEGER NOT NULL, dev TEXT NOT NULL, lang TEXT,
     hero TEXT, cls TEXT, ending TEXT NOT NULL, cup TEXT, city TEXT, origin TEXT, circuit INTEGER, age INTEGER)`,
  `CREATE INDEX IF NOT EXISTS lives_hero ON lives(hero)`,
  `CREATE TABLE IF NOT EXISTS devices (dev TEXT PRIMARY KEY, first INTEGER NOT NULL, last INTEGER NOT NULL, lives INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS dev_ach (dev TEXT NOT NULL, ach TEXT NOT NULL, PRIMARY KEY (dev, ach))`,
  `CREATE TABLE IF NOT EXISTS ghosts (
     id TEXT PRIMARY KEY, dev TEXT NOT NULL, created INTEGER NOT NULL, year INTEGER NOT NULL,
     hero TEXT NOT NULL, cls TEXT NOT NULL, lang TEXT, data TEXT NOT NULL,
     shown INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`,
  `CREATE INDEX IF NOT EXISTS ghosts_year ON ghosts(year)`,
  `CREATE TABLE IF NOT EXISTS ghost_reports (id TEXT NOT NULL, dev TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (id, dev))`,
  `CREATE INDEX IF NOT EXISTS lives_dev ON lives(dev, ts)`,
  `CREATE INDEX IF NOT EXISTS lives_ts ON lives(ts)`,
  `CREATE INDEX IF NOT EXISTS ghosts_dev ON ghosts(dev)`,
  `CREATE TABLE IF NOT EXISTS ghost_seen (id TEXT NOT NULL, dev TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (id, dev))`,
  `CREATE TABLE IF NOT EXISTS ghost_flags (id TEXT NOT NULL, who TEXT NOT NULL, dev TEXT, ts INTEGER NOT NULL, PRIMARY KEY (id, who))`,
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ghost_results (
     id TEXT NOT NULL, dev TEXT NOT NULL, owner TEXT NOT NULL, ts INTEGER NOT NULL,
     year INTEGER NOT NULL, city TEXT, join_day INTEGER NOT NULL, ending TEXT NOT NULL, out_day INTEGER, tod TEXT, by_who TEXT, ally INTEGER NOT NULL DEFAULT 0,
     name TEXT, hero TEXT, cls TEXT, sent_year INTEGER, sent_city TEXT, PRIMARY KEY (id, dev))`,
  `CREATE INDEX IF NOT EXISTS ghost_results_owner ON ghost_results(owner, ts)`,
  // Keep lives that went through the Black Grail route separately (for boss balance checks). Same id as lives.
  `CREATE TABLE IF NOT EXISTS cx_lives (
     id TEXT PRIMARY KEY, ts INTEGER NOT NULL, dev TEXT NOT NULL, hero TEXT, cls TEXT,
     cx_end TEXT NOT NULL, by_who TEXT NOT NULL, fate TEXT NOT NULL, mode TEXT, st INTEGER, comp INTEGER, tries INTEGER, sk INTEGER, day INTEGER)`,
  `CREATE INDEX IF NOT EXISTS cx_lives_ts ON cx_lives(ts)`,
  // Device link: gid = SHA-256 of the secret key. data = the record bundle the device compressed and sent (the server never opens it)
  `CREATE TABLE IF NOT EXISTS sync_groups (gid TEXT PRIMARY KEY, ver INTEGER NOT NULL, ts INTEGER NOT NULL, seen INTEGER NOT NULL, devs INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sync_groups_seen ON sync_groups(seen)`,
  `CREATE TABLE IF NOT EXISTS sync_codes (code TEXT PRIMARY KEY, gid TEXT NOT NULL, key TEXT NOT NULL, exp INTEGER NOT NULL)`,
  // Each linked device: did = SHA-256 of the pass (dk) only that device has, pid = short number used to pick it from the list,
  // name = user-given name, lbl = device kind (e.g. 'iPhone · Safari'), first = when linked, seen = when last synced
  `CREATE TABLE IF NOT EXISTS sync_devs (did TEXT PRIMARY KEY, gid TEXT NOT NULL, pid TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', lbl TEXT NOT NULL DEFAULT '', first INTEGER NOT NULL, seen INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sync_devs_gid ON sync_devs(gid)`,
  // Stats snapshot: keeps the combined result as one row. busy = time the request currently recounting took the turn
  `CREATE TABLE IF NOT EXISTS stats_snap (k TEXT PRIMARY KEY, at INTEGER NOT NULL, busy INTEGER NOT NULL DEFAULT 0, body TEXT NOT NULL)`,
  // 11-22: running counts for global stats. Triggers add to them whenever a row goes into lives · dev_ach (CNT_SETUP fills them only the first time)
  `CREATE TABLE IF NOT EXISTS c_tot (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS c_hero (hero TEXT PRIMARY KEY, n INTEGER NOT NULL, g INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS c_end (ending TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS c_cup (cup TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS c_ach (ach TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  // 11-23: running counts for Black Grail aggregates (empty values are stored as '' · -1 so they group into the same row)
  `CREATE TABLE IF NOT EXISTS c_cxr (cx_end TEXT NOT NULL, by_who TEXT NOT NULL, fate TEXT NOT NULL, comp INTEGER NOT NULL, mode TEXT NOT NULL, n INTEGER NOT NULL, tr INTEGER NOT NULL, PRIMARY KEY (cx_end, by_who, fate, comp, mode))`,
  `CREATE TABLE IF NOT EXISTS c_cxc (cls TEXT NOT NULL, mode TEXT NOT NULL, n INTEGER NOT NULL, me INTEGER NOT NULL, alive INTEGER NOT NULL, PRIMARY KEY (cls, mode))`,
];
// Schema setup: once done, only a flag is kept. If several requests share waiting on an in-flight promise, then when the request that created
// that promise ends first, the rest fail with 'This promise was created by a request that has since ended', so each request waits on its own.
// (Fine even if a few requests run together on first start, because it is CREATE ... IF NOT EXISTS)
let schemaOk = false;
const ensureSchema = async env => {
  if (schemaOk) return;
  await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
  schemaOk = true;
};

const ENDINGS = new Set(['shared', 'victor', 'lost', 'survived', 'collapsed', 'withdrew', 'refused', 'dead', 'none']);
const ID = /^[A-Za-z0-9_-]{1,40}$/;
// Black Grail result: ending · side that defeated the boss · my servant's end
const CX_END = new Set(['seal', 'key', 'break', 'claim', 'flood', 'npcBreak', 'npcClaim', 'none']);
const CX_BY = new Set(['me', 'npc', 'none']);
const CX_MODE = new Set(['nat', 'always']); // Scenario settings: natural occurrence · always
const CX_FATE = new Set(['alive', 'boss', 'shadow', 'fight', 'swallow', 'defect', 'keyGone', 'other']);
function cxOk(c) {
  if (!c || typeof c !== 'object') return null;
  const end = CX_END.has(c.end) ? c.end : null, by = CX_BY.has(c.by) ? c.by : null, fate = CX_FATE.has(c.fate) ? c.fate : null;
  if (!end || !by || !fate) return null;
  return { end, by, fate, mode: CX_MODE.has(c.mode) ? c.mode : 'nat', st: int(c.st, 0, 3), comp: int(c.comp, 0, 6), tries: int(c.tries, 0, 60), sk: int(c.sk, 0, 30), day: int(c.day, 0, 30) };
}               // Internal names such as servants · achievements · classes · origins
const str = (v, re) => (typeof v === 'string' && re.test(v) ? v : null);
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);

async function postLife(request, env) {
  if (await slowDown(env, request, 'l')) return SLOW();
  const b = await readJson(request, 8000);
  if (!b) return json({ ok: false, error: 'bad_json' }, 400);
  if (b.v !== 1) return json({ ok: false, error: 'bad_version' }, 400);

  const id = str(b.life, ID), dev = str(b.dev, ID), ending = ENDINGS.has(b.end) ? b.end : null;
  if (!id || !dev || !ending) return json({ ok: false, error: 'bad_fields' }, 400);
  const hero = heroOk(b.hero), cls = hero && b.cls === HEROES[hero] ? b.cls : null;
  const cup = b.cup === 'pure' || b.cup === 'dark' ? b.cup : null;
  const lang = ['ko', 'en', 'ja'].includes(b.lang) ? b.lang : null;
  const ach = Array.isArray(b.ach) ? [...new Set(b.ach.filter(a => typeof a === 'string' && ACH.has(a)))] : [];
  const city = typeof b.city === 'string' && CITIES.has(b.city) ? b.city : null;
  const origin = typeof b.origin === 'string' && ORIGINS.has(b.origin) ? b.origin : null;
  const now = Date.now();

  await ensureSchema(env);
  // One device can send up to 150 results per day
  const day = await env.DB.prepare(`SELECT COUNT(*) AS n FROM lives WHERE dev = ? AND ts > ?`).bind(dev, now - 864e5).first();
  if (day && day.n >= 150) return json({ ok: false, error: 'too_many' }, 429);
  const ins = await env.DB.prepare(
    `INSERT OR IGNORE INTO lives (id, ts, dev, lang, hero, cls, ending, cup, city, origin, circuit, age)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, now, dev, lang, hero, hero ? cls : null, ending, cup, city, origin, int(b.circuit, 0, 9), int(b.age, 0, 150)).run();
  const fresh = ins.meta && ins.meta.changes > 0;
  const cx = hero ? cxOk(b.cx) : null;

  const stmts = [
    env.DB.prepare(
      `INSERT INTO devices (dev, first, last, lives) VALUES (?, ?, ?, ?)
       ON CONFLICT(dev) DO UPDATE SET last = excluded.last, lives = devices.lives + excluded.lives`
    ).bind(dev, now, now, fresh ? 1 : 0),
    // Achievements go in as one statement (11-23: one statement per achievement averaged 60 per run and was half of all queries → D1 overloaded)
    ...(ach.length ? [env.DB.prepare(`INSERT OR IGNORE INTO dev_ach (dev, ach) SELECT ?1, value FROM json_each(?2)`).bind(dev, JSON.stringify(ach))] : []),
  ];
  if (cx && fresh) stmts.push(env.DB.prepare(
    `INSERT OR IGNORE INTO cx_lives (id, ts, dev, hero, cls, cx_end, by_who, fate, mode, st, comp, tries, sk, day) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, now, dev, hero, cls, cx.end, cx.by, cx.fate, cx.mode, cx.st, cx.comp, cx.tries, cx.sk, cx.day));
  await env.DB.batch(stmts);
  return json({ ok: true, fresh });
}


// The 17 new servants missing from the allow list until the November 1 deploy. Lives sent during that time were stored with an empty servant field.
// Only fixes records that are the same life sent by the same device, have an empty servant field, went through the war, and were stored in that period. No new records are added.
const FIXABLE = new Set(['baobhan', 'barghest', 'melusine', 'muramasa', 'ishtar', 'ereshkigal', 'lanling', 'habetrot', 'quetzalcoatl', 'kama', 'sheba', 'asclepius', 'constantine', 'huyan', 'lilith', 'yuyoku', 'nameless']);
const FIX_BEFORE = Date.UTC(2026, 10, 2, 15, 0, 0);
async function fixLives(request, env) {
  if (await slowDown(env, request, 'f')) return SLOW();
  const b = await readJson(request, 6000);
  const dev = str(b && b.dev, ID);
  if (!b || b.v !== 1 || !dev || !Array.isArray(b.list)) return json({ ok: false, error: 'bad_fields' }, 400);
  const list = b.list.slice(0, 60).map(x => {
    const id = str(x && x.life, ID), hero = heroOk(x && x.hero);
    return id && hero && FIXABLE.has(hero) ? [id, hero, HEROES[hero]] : null;
  }).filter(Boolean);
  if (!list.length) return json({ ok: true, fixed: 0 });
  await ensureSchema(env);
  const rs = await env.DB.batch(list.map(([id, hero, cls]) => env.DB.prepare(
    `UPDATE lives SET hero = ?, cls = ? WHERE id = ? AND dev = ? AND hero IS NULL AND ending != 'none' AND ts < ?`
  ).bind(hero, cls, id, dev, FIX_BEFORE)));
  return json({ ok: true, fixed: rs.reduce((a, r) => a + ((r.meta && r.meta.changes) || 0), 0) });
}

// ---- Pairs from another winter ----
// A sends a surviving pair (POST /api/ghost), and when B's war opens it receives pairs from a war 1~40 years earlier (GET /api/ghost).
const NAME_OK = /^[0-9A-Za-z가-힣ぁ-んァ-ヶー一-龯 .·'-]{1,20}$/;
const BAD = ['씨발', '시발', 'ㅅㅂ', '병신', 'ㅂㅅ', '좆', '존나', '개새', '새끼', '니미', '느금', '애미', '애비', '섹스', '보지', '자지', '창녀', '걸레', '장애인', '틀딱', '한남', '김치녀', '일베',
  'fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'nigg', 'fag', 'rape', 'nazi', 'hitler', 'porn', 'sex',
  'ちんこ', 'まんこ', 'セックス', '死ね', 'きちがい', 'ガイジ'];
const badName = n => { const t = n.toLowerCase().replace(/[\s.·'-]/g, ''); return BAD.some(w => t.includes(w)); };
const GHOST_ENDS = new Set(['victor', 'shared', 'survived', 'withdrew']);
const TACS = new Set(['proud', 'hunter', 'cunning', 'defensive', 'naive', 'reckless', 'desperate']);
// 11-25: the sending master's awakened Mystic Eyes {id, gr 1~4, ctl 0~2}. null means no Mystic Eyes; if the field is absent (old record) it is not included
const EYES = new Set(['charm', 'bind', 'flame', 'stone', 'future', 'past', 'jinx', 'compel', 'telek', 'blood']);
const cleanEye = e => e && typeof e === 'object' && EYES.has(e.id) ? { id: e.id, gr: Number.isFinite(e.gr) ? Math.max(1, Math.min(4, Math.round(e.gr))) : 1, ctl: Number.isFinite(e.ctl) ? Math.max(0, Math.min(2, Math.round(e.ctl))) : 0 } : null;

function cleanGhost(b) {
  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  if (!NAME_OK.test(name)) return [null, 'bad_name'];
  if (badName(name)) return [null, 'name_blocked'];
  const hero = heroOk(b.hero), cls = hero && b.cls === HEROES[hero] ? b.cls : null, year = int(b.year, 1900, 2140);
  if (!hero || !cls || !year || !GHOST_ENDS.has(b.end)) return [null, 'bad_fields'];
  const know = Array.isArray(b.know) ? [...new Map(b.know.slice(0, 12).filter(k => k && heroOk(k.h) && k.h !== hero).map(k => [k.h, k])).values()].slice(0, 8).map(k => ({
    h: k.h, n: k.n ? 1 : 0, a: k.a ? 1 : 0, f: k.f ? 1 : 0, k: k.k ? 1 : 0, al: k.al ? 1 : 0,
  })) : [];
  return [{
    name, hero, cls, year, end: b.end,
    sex: b.sex === 'f' ? 'f' : 'm',
    age: int(b.age, 10, 90) ?? 25,
    city: typeof b.city === 'string' && CITIES.has(b.city) ? b.city : '',
    circuit: int(b.circuit, 0, 9) ?? 0,
    trust: int(b.trust, 0, 100) ?? 50,
    bond: int(b.bond, 0, 200) ?? 50,
    kills: int(b.kills, 0, 9) ?? 0,
    n: int(b.n, 1, 1e6),
    seals: int(b.seals, 0, 9) ?? 0,   // 11-25: including Command Seals gained from events (formerly capped at 3 strokes)
    pw: int(b.pw, 40, 95) ?? 70,
    tac: TACS.has(b.tac) ? b.tac : 'defensive',
    know,
    ...(b.eye !== undefined ? { eye: cleanEye(b.eye) } : {}),
  }, null];
}

async function postGhost(request, env) {
  if (await slowDown(env, request, 'g')) return SLOW();
  const b = await readJson(request, 6000);
  if (!b) return json({ ok: false, error: 'bad_json' }, 400);
  const dev = str(b.dev, ID);
  if (b.v !== 1 || !dev) return json({ ok: false, error: 'bad_fields' }, 400);
  const [g, err] = cleanGhost(b);
  if (!g) return json({ ok: false, error: err }, 400);
  await ensureSchema(env);
  const mine = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ghosts WHERE dev = ?`).bind(dev).first();
  if (mine && mine.n >= 30) return json({ ok: false, error: 'too_many' }, 429);
  const id = 'g' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const lang = ['ko', 'en', 'ja'].includes(b.lang) ? b.lang : null;
  await env.DB.prepare(`INSERT INTO ghosts (id, dev, created, year, hero, cls, lang, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, dev, Date.now(), g.year, g.hero, g.cls, lang, JSON.stringify(g)).run();
  return json({ ok: true, id });
}

// Ghost candidates: pair ids are random characters, so id order is effectively a shuffled order. Start at a random position and read GH_N in id order
// (the old ORDER BY random() read and shuffled every matching pair). +year: makes it use the id index instead of the year index.
// 11-25: candidates read are kept in memory for 1 minute per year. Requests do not share waiting on the same promise (same reason as 11-17 fix 2) — if empty at the same time, each reads on its own
// 11-25 fix: reading 48 averaged 4 thousand rows · P99 2 s per call and actually blocked D1 → back to 12 as before (same cost per call as before, reused if the same server gets it within 1 minute)
const GH_N = 12, GH_TTL = 60e3, GH_KEYS = 64, GH_POOL = new Map();
async function ghostPool(env, year) {
  const now = Date.now(), c = GH_POOL.get(year);
  if (c && now - c.at < GH_TTL) return c.list;
  const pivot = 'g' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const pick = op => env.DB.prepare(
    `SELECT id, dev, data FROM ghosts WHERE id ${op} ? AND hidden = 0 AND +year BETWEEN ? AND ? ORDER BY id LIMIT ${GH_N}`
  ).bind(pivot, year - 40, year - 1).all();
  let { results } = await pick('>=');
  if (results.length < GH_N) {   // When it reaches the end, continue from the start
    // 11-23: in year ranges where pairs are rare, scanning from the start in id order read most of the table (tens of thousands of rows, 0.5~0.8 s) and blocked D1.
    // Estimate the total from the count found in the segment after the pivot (f); if rare, read only that year range via the year index
    const f = 1 - parseInt(pivot.slice(1, 9), 16) / 2 ** 32, est = f > 0.02 ? results.length / f : 0;
    const rest = est < 3000
      ? await env.DB.prepare(`SELECT id, dev, data FROM ghosts INDEXED BY ghosts_year WHERE year BETWEEN ? AND ? AND id < ? AND hidden = 0 ORDER BY id LIMIT ${GH_N}`)
          .bind(year - 40, year - 1, pivot).all()
      : await pick('<');
    results = results.concat(rest.results).slice(0, GH_N);
  }
  GH_POOL.delete(year); GH_POOL.set(year, { at: now, list: results });
  while (GH_POOL.size > GH_KEYS) GH_POOL.delete(GH_POOL.keys().next().value);   // Evict the least recently used years first
  return results;
}

async function getGhost(request, url, env) {
  if (await slowDown(env, request, 'q')) return SLOW();
  const year = int(Number(url.searchParams.get('year')), 1900, 2140);
  const dev = str(url.searchParams.get('dev'), ID) || '-';
  if (!year) return json({ ok: false, error: 'bad_year' }, 400);
  await ensureSchema(env);
  // 11-25: keep candidates (GH_N = 12) per year in this server's (isolate's) memory for 1 minute and pick 4 from them, excluding one's own pairs
  //   (formerly: each request read 12 from the DB — 1.12 million times a day, 32% of D1 execution time)
  const pool = await ghostPool(env, year);
  const cand = pool.filter(r => r.dev !== dev);
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const list = cand.slice(0, 4).map(r => ({ id: r.id, ...JSON.parse(r.data) }));
  return json({ ok: true, list });
}

async function ghostShown(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 500);
  const id = str(b && b.id, ID), dev = str(b && b.dev, ID);
  if (!id || !dev) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  // The same pair is counted only once per device
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO ghost_seen (id, dev, ts) SELECT id, ?, ? FROM ghosts WHERE id = ?`).bind(dev, Date.now(), id).run();
  if (r.meta && r.meta.changes > 0) await env.DB.prepare(`UPDATE ghosts SET shown = shown + 1 WHERE id = ?`).bind(id).run();
  return json({ ok: true });
}

async function withdrawGhost(request, env) {
  if (await slowDown(env, request, 'w')) return SLOW();
  const b = await readJson(request, 500);
  const id = str(b && b.id, ID), dev = str(b && b.dev, ID);
  if (!id || !dev) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  const r = await env.DB.prepare(`DELETE FROM ghosts WHERE id = ? AND dev = ?`).bind(id, dev).run();
  return json({ ok: true, removed: (r.meta && r.meta.changes) || 0 });
}

// Mix the client address with a random value only the server knows into a short irreversible value (for duplicate report checks)
// (Only the value is remembered — for the same reason as ensureSchema above, requests do not share waiting on a promise)
let saltV = null;
const salt = async env => {
  if (saltV) return saltV;
  const rnd = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare(`INSERT OR IGNORE INTO meta (k, v) VALUES ('salt', ?)`).bind(rnd).run();
  const row = await env.DB.prepare(`SELECT v FROM meta WHERE k = 'salt'`).first();
  return (saltV = row.v);
};
async function whoKey(env, request) {
  const data = new TextEncoder().encode((await salt(env)) + '|' + ipOf(request));
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return [...h.slice(0, 8)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function reportGhost(request, env) {
  if (await slowDown(env, request, 'r')) return SLOW();
  const b = await readJson(request, 500);
  const id = str(b && b.id, ID), dev = str(b && b.dev, ID);
  if (!id || !dev) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  const who = await whoKey(env, request);
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO ghost_flags (id, who, dev, ts) SELECT id, ?, ?, ? FROM ghosts WHERE id = ?`).bind(who, dev, Date.now(), id).run();
  if (r.meta && r.meta.changes > 0) {
    // Hide once reports come from 3 different client addresses
    await env.DB.prepare(`UPDATE ghosts SET reports = (SELECT COUNT(*) FROM ghost_flags WHERE ghost_flags.id = ghosts.id),
                            hidden = CASE WHEN (SELECT COUNT(*) FROM ghost_flags WHERE ghost_flags.id = ghosts.id) >= 3 THEN 1 ELSE hidden END
                          WHERE id = ?`).bind(id).run();
  }
  return json({ ok: true });
}

// Result of the war that pair cut into. Only devices that actually met the pair (ghost_seen) can send it, once per pair.
const RESULT_ENDS = new Set(['win', 'shared', 'alive', 'out']);
async function ghostResult(request, env) {
  if (await slowDown(env, request, 'x')) return SLOW();
  const b = await readJson(request, 800);
  const id = str(b && b.id, ID), dev = str(b && b.dev, ID);
  if (!id || !dev || !RESULT_ENDS.has(b.end)) return json({ ok: false, error: 'bad_fields' }, 400);
  const year = int(b.year, 1900, 2140), join = int(b.join, 1, 14);
  const out = b.end === 'out', day = out ? int(b.day, 1, 14) : null;
  if (!year || !join || (out && (!day || day < join))) return json({ ok: false, error: 'bad_fields' }, 400);
  const tod = out && ['낮', '밤', '새벽'].includes(b.tod) ? b.tod : null;
  const by = out && ['me', 'other', 'none'].includes(b.by) ? b.by : null;
  const city = typeof b.city === 'string' && CITIES.has(b.city) ? b.city : '';
  await ensureSchema(env);
  const g = await env.DB.prepare(`SELECT g.dev AS owner, g.year AS year, g.data AS data FROM ghosts g JOIN ghost_seen s ON s.id = g.id AND s.dev = ? WHERE g.id = ?`).bind(dev, id).first();
  if (!g) return json({ ok: false, error: 'not_seen' }, 404);
  if (year <= g.year || year > g.year + 40) return json({ ok: false, error: 'bad_fields' }, 400);
  const d = JSON.parse(g.data);
  await env.DB.prepare(`INSERT OR IGNORE INTO ghost_results (id, dev, owner, ts, year, city, join_day, ending, out_day, tod, by_who, ally, name, hero, cls, sent_year, sent_city)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, dev, g.owner, Date.now(), year, city, join, b.end, day, tod, by, b.ally ? 1 : 0, d.name, d.hero, d.cls, d.year, d.city || '').run();
  return json({ ok: true });
}

// The sending device fetches news of its pairs. The device number is taken in the body so it does not stay in the URL.
async function ghostNews(request, env) {
  if (await slowDown(env, request, 'n')) return SLOW();
  const b = await readJson(request, 300);
  const dev = str(b && b.dev, ID);
  if (!dev) return json({ ok: false, error: 'bad_fields' }, 400);
  // Also news of pairs sent by linked devices (up to 8 device numbers)
  const devs = [...new Set([dev, ...(Array.isArray(b.devs) ? b.devs : []).map(d => str(d, ID)).filter(Boolean)])].slice(0, 8);
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    `SELECT id, ts, year, city, join_day, ending, out_day, tod, by_who, ally, name, hero, cls, sent_year, sent_city
       FROM ghost_results WHERE owner IN (${devs.map(() => '?').join(',')}) ORDER BY ts DESC LIMIT 200`).bind(...devs).all();
  const list = results.map(r => ({ id: r.id, ts: r.ts, year: r.year, city: r.city || '', join: r.join_day, end: r.ending, day: r.out_day, tod: r.tod,
    by: r.by_who, ally: !!r.ally, name: r.name, hero: r.hero, cls: r.cls, sentYear: r.sent_year, sentCity: r.sent_city || '' }));
  return json({ ok: true, list });
}

// Pairs not yet withdrawn by the sending device (and linked devices, up to 8). Even if past-life records are pushed off the device, they can be withdrawn via this list.
async function ghostMine(request, env) {
  if (await slowDown(env, request, 'm')) return SLOW();
  const b = await readJson(request, 300);
  const dev = str(b && b.dev, ID);
  if (!dev) return json({ ok: false, error: 'bad_fields' }, 400);
  const devs = [...new Set([dev, ...(Array.isArray(b.devs) ? b.devs : []).map(d => str(d, ID)).filter(Boolean)])].slice(0, 8);
  await ensureSchema(env);
  const { results } = await env.DB.prepare(
    `SELECT id, dev, created, hidden, data FROM ghosts WHERE dev IN (${devs.map(() => '?').join(',')}) ORDER BY created DESC LIMIT 300`).bind(...devs).all();
  const list = results.map(r => { let d = {}; try { d = JSON.parse(r.data) || {}; } catch (e) {}
    return { id: r.id, dev: r.dev, at: r.created, hidden: !!r.hidden, name: d.name || '', hero: d.hero, cls: d.cls, year: d.year, city: d.city || '', n: d.n || null }; });
  return json({ ok: true, list, max: 30 });
}

// ---- Device link ----
const SYNC_KEY = /^[A-Za-z0-9_-]{32,64}$/, SYNC_DATA = /^[zj]:/, SYNC_MAX = 1_400_000, SYNC_DEVS = 5;
const SYNC_ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // Leave out the confusing 0 · O · 1 · I · L
const SYNC_TTL = 180 * 864e5, CODE_TTL = 10 * 60e3;
const b64u = a => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function gidOf(key) { const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))); return b64u(h); }
function syncCode() { const out = []; while (out.length < 8) { const r = crypto.getRandomValues(new Uint8Array(16)); for (const x of r) if (x < 248 && out.length < 8) out.push(SYNC_ABC[x % 31]); } return out.join(''); }
const syncData = z => (typeof z === 'string' && SYNC_DATA.test(z) && z.length <= SYNC_MAX ? z : null);
// 11-25: if the pass (dk) is given too, that device's row is read in the same query (dj) — formerly the bundle lookup · device lookup were 2 separate queries (5 million each per day)
async function syncLite(env, key, dk) { if (!str(key, SYNC_KEY)) return null; const gid = await gidOf(key);
  if (!str(dk, SYNC_DK)) return await env.DB.prepare(`SELECT gid, ver, seen, devs FROM sync_groups WHERE gid = ?`).bind(gid).first(); // Without the record bundle (data)
  const r = await env.DB.prepare(`SELECT g.gid, g.ver, g.seen, g.devs, d.did, d.pid, d.lbl, d.seen AS dseen FROM sync_groups g LEFT JOIN sync_devs d ON d.did = ? AND d.gid = g.gid WHERE g.gid = ?`).bind(await gidOf(dk), gid).first();
  if (!r) return null;
  return { gid: r.gid, ver: r.ver, seen: r.seen, devs: r.devs, dj: { dk, d: r.did ? { did: r.did, pid: r.pid, lbl: r.lbl, seen: r.dseen } : null } }; }
async function syncGroup(env, key) { if (!str(key, SYNC_KEY)) return null; const gid = await gidOf(key); const g = await env.DB.prepare(`SELECT gid, ver, seen, devs, data FROM sync_groups WHERE gid = ?`).bind(gid).first(); return g; }
const SYNC_DK = /^[A-Za-z0-9_-]{32}$/;
const devTxt = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n) : '');
async function devAdd(env, gid, lbl, now) {
  const dk = b64u(crypto.getRandomValues(new Uint8Array(24)));
  await env.DB.prepare(`INSERT INTO sync_devs (did, gid, pid, name, lbl, first, seen) VALUES (?, ?, ?, '', ?, ?, ?)`)
    .bind(await gidOf(dk), gid, b64u(crypto.getRandomValues(new Uint8Array(6))), devTxt(lbl, 40), now, now).run();
  return dk;
}
const devCount = async (env, gid) => ((await env.DB.prepare(`SELECT COUNT(*) AS n FROM sync_devs WHERE gid = ?`).bind(gid).first()) || {}).n || 0;
// Device check. If a pass (dk) is given, that device row must exist (otherwise the device was disconnected).
// No pass means a device linked before the update: accepted only while unconfirmed slots (devs − device row count) remain.
//   With reg (new client) that slot is turned into a pass; without reg (old client) it is accepted as is without a pass.
//   If there is no slot: 'kicked' for new clients, 'gone' for old clients (old clients delete the link on gone)
async function syncAuth(env, b, g) {
  const now = Date.now();
  if (b.dk !== undefined) {
    if (!str(b.dk, SYNC_DK)) return { err: 'kicked' };
    const d = g.dj && g.dj.dk === b.dk ? g.dj.d   // Device row syncLite already read in the same query
      : await env.DB.prepare(`SELECT did, pid, lbl, seen FROM sync_devs WHERE did = ? AND gid = ?`).bind(await gidOf(b.dk), g.gid).first();
    if (!d) return { err: 'kicked' };
    const lbl = devTxt(b.lbl, 40);
    if (now - d.seen > 36e5 || (lbl && lbl !== d.lbl)) await env.DB.prepare(`UPDATE sync_devs SET seen = ?, lbl = CASE WHEN ? <> '' THEN ? ELSE lbl END WHERE did = ?`).bind(now, lbl, lbl, d.did).run();
    return { d };
  }
  if (g.devs - await devCount(env, g.gid) <= 0) return { err: b.reg ? 'kicked' : 'gone' };
  if (b.reg) return { dk: await devAdd(env, g.gid, b.lbl, now) };
  return {};
}
const authFail = a => json({ ok: false, error: a.err }, a.err === 'kicked' ? 403 : 404);
async function syncTouch(env, g) { const now = Date.now(); if (now - g.seen > 864e5) await env.DB.prepare(`UPDATE sync_groups SET seen = ? WHERE gid = ?`).bind(now, g.gid).run(); }

// 11-25: cleanup of old bundles · codes · disconnected device rows only once an hour (formerly: on every new link — 5 thousand times a day, each holding D1 for 0.1 ~ 0.18 s so other requests backed up and failed)
// Only the one request that first claims the sync_clean time in meta deletes. If this server (isolate) already checked within the hour, it does not even look at the DB
const SYNC_CLEAN = 36e5; let syncCleanAt = 0;
async function syncClean(env, now) {
  if (now - syncCleanAt < SYNC_CLEAN) return; syncCleanAt = now;
  const c = await env.DB.prepare(`INSERT INTO meta (k, v) VALUES ('sync_clean', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) < ?`).bind(String(now), now - SYNC_CLEAN).run();
  if (!(c.meta && c.meta.changes > 0)) return;
  await env.DB.batch([env.DB.prepare(`DELETE FROM sync_groups WHERE seen < ?`).bind(now - SYNC_TTL), env.DB.prepare(`DELETE FROM sync_codes WHERE exp < ?`).bind(now),
    env.DB.prepare(`DELETE FROM sync_devs WHERE gid NOT IN (SELECT gid FROM sync_groups)`)]);
}
async function syncNew(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 1_500_000); const z = syncData(b && b.z);
  if (!z) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  const now = Date.now();
  await syncClean(env, now);
  const key = b64u(crypto.getRandomValues(new Uint8Array(24))), gid = await gidOf(key);
  await env.DB.prepare(`INSERT INTO sync_groups (gid, ver, ts, seen, devs, size, data) VALUES (?, 1, ?, ?, 1, ?, ?)`).bind(gid, now, now, z.length, z).run();
  const dk = await devAdd(env, gid, b.lbl, now);
  return json({ ok: true, key, dk, ver: 1, devs: 1 });
}
async function syncMakeCode(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 400);
  await ensureSchema(env);
  const g = await syncLite(env, b && b.key, b && b.dk);
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  const a = await syncAuth(env, b, g); if (a.err) return authFail(a);
  if (g.devs >= SYNC_DEVS) return json({ ok: false, error: 'full' }, 409);
  const now = Date.now();
  await env.DB.batch([env.DB.prepare(`DELETE FROM sync_codes WHERE gid = ? OR exp < ?`).bind(g.gid, now)]);
  for (let i = 0; i < 4; i++) {
    const code = syncCode();
    const r = await env.DB.prepare(`INSERT OR IGNORE INTO sync_codes (code, gid, key, exp) VALUES (?, ?, ?, ?)`).bind(code, g.gid, b.key, now + CODE_TTL).run();
    if (r.meta && r.meta.changes > 0) return json({ ok: true, code, exp: now + CODE_TTL, ...(a.dk ? { dk: a.dk } : {}) });
  }
  return json({ ok: false, error: 'server' }, 500);
}
async function syncJoin(request, env) {
  if (await slowDown(env, request, 'j')) return SLOW();
  const b = await readJson(request, 200);
  const code = typeof (b && b.code) === 'string' ? b.code.toUpperCase().replace(/[^0-9A-Z]/g, '') : '';
  if (code.length !== 8 || [...code].some(c => !SYNC_ABC.includes(c))) return json({ ok: false, error: 'bad_code' }, 404);
  await ensureSchema(env);
  const now = Date.now();
  const c = await env.DB.prepare(`SELECT gid, key, exp FROM sync_codes WHERE code = ?`).bind(code).first();
  if (!c || c.exp < now) return json({ ok: false, error: 'bad_code' }, 404);
  await env.DB.prepare(`DELETE FROM sync_codes WHERE code = ?`).bind(code).run(); // Only once
  const g = await env.DB.prepare(`SELECT gid, ver, devs, data FROM sync_groups WHERE gid = ?`).bind(c.gid).first();
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  if (g.devs >= SYNC_DEVS) return json({ ok: false, error: 'full' }, 409);
  await env.DB.prepare(`UPDATE sync_groups SET devs = devs + 1, seen = ? WHERE gid = ?`).bind(now, g.gid).run();
  const dk = await devAdd(env, g.gid, b.lbl, now);
  return json({ ok: true, key: c.key, dk, ver: g.ver, z: g.data, devs: g.devs + 1 });
}
async function syncPull(request, env) {
  if (await slowDown(env, request, 'p')) return SLOW();
  const b = await readJson(request, 400);
  await ensureSchema(env);
  const g = await syncLite(env, b && b.key, b && b.dk);
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  const a = await syncAuth(env, b, g); if (a.err) return authFail(a);
  await syncTouch(env, g);
  const dk = a.dk ? { dk: a.dk } : {};
  if (Number.isInteger(b.have) && b.have === g.ver) return json({ ok: true, same: true, ver: g.ver, devs: g.devs, ...dk });
  const full = await env.DB.prepare(`SELECT ver, devs, data FROM sync_groups WHERE gid = ?`).bind(g.gid).first();
  if (!full) return json({ ok: false, error: 'gone' }, 404);
  return json({ ok: true, ver: full.ver, z: full.data, devs: full.devs, ...dk });
}
async function syncPush(request, env) {
  if (await slowDown(env, request, 'u')) return SLOW();
  const b = await readJson(request, 1_500_000); const z = syncData(b && b.z);
  if (!z || !Number.isInteger(b.base) || !str(b.key, SYNC_KEY)) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  const g0 = await syncLite(env, b.key, b.dk);
  if (!g0) return json({ ok: false, error: 'gone' }, 404);
  const a = await syncAuth(env, b, g0); if (a.err) return authFail(a);
  const gid = g0.gid, now = Date.now(), dk = a.dk ? { dk: a.dk } : {};
  // Overwrite only when the last version received (base) is the server's latest. If another device uploaded meanwhile, return the latest so the device merges it
  const r = await env.DB.prepare(`UPDATE sync_groups SET ver = ver + 1, data = ?, size = ?, ts = ?, seen = ? WHERE gid = ? AND ver = ?`).bind(z, z.length, now, now, gid, b.base).run();
  if (r.meta && r.meta.changes > 0) return json({ ok: true, ver: b.base + 1, ...dk });
  const g = await env.DB.prepare(`SELECT ver, devs, data FROM sync_groups WHERE gid = ?`).bind(gid).first();
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  return json({ ok: false, error: 'conflict', ver: g.ver, z: g.data, devs: g.devs, ...dk }, 409);
}
async function syncLeave(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 400);
  if (!str(b && b.key, SYNC_KEY)) return json({ ok: false, error: 'bad_fields' }, 400);
  await ensureSchema(env);
  const g = await syncLite(env, b.key);
  if (!g) return json({ ok: true });
  const gid = g.gid;
  // Even when a disconnected device (no pass row) or an old device without a slot leaves, the remaining device count is not reduced
  let mine = false;
  if (str(b.dk, SYNC_DK)) { const r = await env.DB.prepare(`DELETE FROM sync_devs WHERE did = ? AND gid = ?`).bind(await gidOf(b.dk), gid).run(); mine = !!(r.meta && r.meta.changes > 0); }
  else if (b.dk === undefined) mine = g.devs - await devCount(env, gid) > 0;
  if (!mine) return json({ ok: true });
  await env.DB.batch([env.DB.prepare(`UPDATE sync_groups SET devs = devs - 1 WHERE gid = ?`).bind(gid), env.DB.prepare(`DELETE FROM sync_groups WHERE gid = ? AND devs <= 0`).bind(gid), env.DB.prepare(`DELETE FROM sync_codes WHERE gid = ?`).bind(gid),
    env.DB.prepare(`DELETE FROM sync_devs WHERE gid = ? AND NOT EXISTS (SELECT 1 FROM sync_groups WHERE gid = ?)`).bind(gid, gid)]);
  return json({ ok: true });
}

// Linked device list: only devices with a pass can see it. unk = number of devices that have not received a pass yet (linked before the update)
async function syncDevList(env, g, me) {
  const { results } = await env.DB.prepare(`SELECT pid, name, lbl, first, seen FROM sync_devs WHERE gid = ? ORDER BY first`).bind(g.gid).all();
  return { ok: true, me, list: results.map(r => ({ id: r.pid, name: r.name, lbl: r.lbl, first: r.first, seen: r.seen })), unk: Math.max(0, g.devs - results.length), devs: g.devs, max: SYNC_DEVS };
}
async function syncDevs(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 400);
  await ensureSchema(env);
  const g = await syncLite(env, b && b.key, b && b.dk);
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  if (!str(b.dk, SYNC_DK)) return json({ ok: false, error: 'kicked' }, 403);
  const a = await syncAuth(env, b, g); if (a.err) return authFail(a);
  return json(await syncDevList(env, g, a.d.pid));
}
// Disconnect another device: id = device to disconnect, unk = disconnect only unconfirmed devices.
// Either way unconfirmed slots are removed too (so a disconnected device cannot drop its pass and come back pretending to be an old device)
async function syncKick(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 400);
  await ensureSchema(env);
  const g = await syncLite(env, b && b.key, b && b.dk);
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  if (!str(b.dk, SYNC_DK)) return json({ ok: false, error: 'kicked' }, 403);
  const a = await syncAuth(env, b, g); if (a.err) return authFail(a);
  const id = typeof b.id === 'string' && /^[A-Za-z0-9_-]{8}$/.test(b.id) ? b.id : null;
  if (!id && !b.unk) return json({ ok: false, error: 'bad_fields' }, 400);
  if (id === a.d.pid) return json({ ok: false, error: 'self' }, 400);
  const st = [];
  if (id) st.push(env.DB.prepare(`DELETE FROM sync_devs WHERE gid = ? AND pid = ?`).bind(g.gid, id));
  st.push(env.DB.prepare(`UPDATE sync_groups SET devs = (SELECT COUNT(*) FROM sync_devs WHERE gid = ?) WHERE gid = ?`).bind(g.gid, g.gid));
  st.push(env.DB.prepare(`DELETE FROM sync_codes WHERE gid = ?`).bind(g.gid)); // Also revoke link codes the disconnected device made in advance
  await env.DB.batch(st);
  return json(await syncDevList(env, await syncLite(env, b.key), a.d.pid));
}
// Rename this device (empty reverts to the device kind)
async function syncName(request, env) {
  if (await slowDown(env, request, 's')) return SLOW();
  const b = await readJson(request, 500);
  await ensureSchema(env);
  const g = await syncLite(env, b && b.key, b && b.dk);
  if (!g) return json({ ok: false, error: 'gone' }, 404);
  if (!str(b.dk, SYNC_DK)) return json({ ok: false, error: 'kicked' }, 403);
  const a = await syncAuth(env, b, g); if (a.err) return authFail(a);
  await env.DB.prepare(`UPDATE sync_devs SET name = ? WHERE did = ?`).bind(devTxt(b.name, 24), a.d.did).run();
  return json(await syncDevList(env, g, a.d.pid));
}

// Black Grail aggregates: rows grouped by ending × side that defeated the boss × my servant's end × number of pairs fighting alongside, plus per-class run counts · number I defeated
const cxQ = (env, W, B) => [
  env.DB.prepare(`SELECT cx_end, by_who, fate, comp, mode, COUNT(*) AS n, SUM(tries) AS tr FROM cx_lives WHERE ${W} GROUP BY cx_end, by_who, fate, comp, mode`).bind(...B),
  env.DB.prepare(`SELECT cls, mode, COUNT(*) AS n, SUM(by_who = 'me') AS me, SUM(fate = 'alive') AS alive FROM cx_lives WHERE ${W} GROUP BY cls, mode`).bind(...B),
];
const cxOut = (rows, cls) => ({
  n: rows.results.reduce((a, r) => a + r.n, 0),
  rows: rows.results.map(r => [r.cx_end, r.by_who, r.fate, r.comp, r.n, r.tr || 0, r.mode || 'nat']),
  cls: cls.results.filter(r => r.cls).map(r => [r.cls, r.n, r.me || 0, r.alive || 0, r.mode || 'nat']),
});

// New servants (2026.10.30) — reference point for 'since new servants' on the stats page
const NEW_HEROES = ['baobhan','barghest','melusine','muramasa','ishtar','ereshkigal','lanling','habetrot','quetzalcoatl','kama','sheba','asclepius','constantine','huyan','lilith','yuyoku','nameless'];
const tsArg = v => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1e14 ? Math.floor(n) : null; };
// 11-22: counting global stats each time with GROUP BY over lives (about 680 thousand rows) · dev_ach (about 11.7 million rows) took 15~20 s per run,
// and since D1 processes queries one at a time, every other request backed up meanwhile and failed with 'D1 DB is overloaded' (7429) (about 30% of requests).
// → triggers add to running counts (c_*) when rows go in, and global stats read only the running counts.
// First fill: ① while creating the triggers, write that moment's MAX(rowid) to meta (one batch = one transaction, so later rows are counted by the triggers)
//              ② add up to that rowid in chunks (CNT_STEP rows). Each chunk writes its progress in the same batch, so counting resumes even if interrupted.
// Until fully filled, return the previous snapshot as is.
const CNT = {
  lives: {
    step: 100000,
    setup: [
      `DELETE FROM c_tot`, `DELETE FROM c_hero`, `DELETE FROM c_end`, `DELETE FROM c_cup`,
      `CREATE TRIGGER IF NOT EXISTS c_lives_ins AFTER INSERT ON lives BEGIN
         INSERT INTO c_tot (k, v) VALUES ('lives', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1;
         INSERT INTO c_tot (k, v) SELECT 'war', 1 WHERE NEW.hero IS NOT NULL ON CONFLICT(k) DO UPDATE SET v = v + 1;
         INSERT INTO c_tot (k, v) SELECT 'agesum', NEW.age WHERE NEW.age IS NOT NULL ON CONFLICT(k) DO UPDATE SET v = v + excluded.v;
         INSERT INTO c_tot (k, v) SELECT 'agecnt', 1 WHERE NEW.age IS NOT NULL ON CONFLICT(k) DO UPDATE SET v = v + 1;
         INSERT INTO c_hero (hero, n, g) SELECT NEW.hero, 1, NEW.ending IN ('victor', 'shared') WHERE NEW.hero IS NOT NULL ON CONFLICT(hero) DO UPDATE SET n = n + 1, g = g + excluded.g;
         INSERT INTO c_end (ending, n) VALUES (NEW.ending, 1) ON CONFLICT(ending) DO UPDATE SET n = n + 1;
         INSERT INTO c_cup (cup, n) SELECT NEW.cup, 1 WHERE NEW.cup IS NOT NULL ON CONFLICT(cup) DO UPDATE SET n = n + 1;
       END`,
      // /api/life/fix: when filling the servant into lives whose servant field was empty (skip old rows not yet counted by a chunk, since that chunk will count the fixed value)
      `CREATE TRIGGER IF NOT EXISTS c_lives_fix AFTER UPDATE OF hero ON lives
         WHEN OLD.hero IS NULL AND NEW.hero IS NOT NULL AND (NEW.rowid <= (SELECT CAST(v AS INTEGER) FROM meta WHERE k = 'cnt_lives_at')
                                                         OR NEW.rowid > (SELECT CAST(v AS INTEGER) FROM meta WHERE k = 'cnt_lives_max')) BEGIN
         INSERT INTO c_tot (k, v) VALUES ('war', 1) ON CONFLICT(k) DO UPDATE SET v = v + 1;
         INSERT INTO c_hero (hero, n, g) VALUES (NEW.hero, 1, NEW.ending IN ('victor', 'shared')) ON CONFLICT(hero) DO UPDATE SET n = n + 1, g = g + excluded.g;
       END`,
    ],
    chunk: [
      `INSERT INTO c_tot (k, v) SELECT 'lives', COUNT(*) FROM lives WHERE rowid > ?1 AND rowid <= ?2 ON CONFLICT(k) DO UPDATE SET v = v + excluded.v`,
      `INSERT INTO c_tot (k, v) SELECT 'war', COUNT(*) FROM lives WHERE rowid > ?1 AND rowid <= ?2 AND hero IS NOT NULL ON CONFLICT(k) DO UPDATE SET v = v + excluded.v`,
      `INSERT INTO c_tot (k, v) SELECT 'agesum', COALESCE(SUM(age), 0) FROM lives WHERE rowid > ?1 AND rowid <= ?2 ON CONFLICT(k) DO UPDATE SET v = v + excluded.v`,
      `INSERT INTO c_tot (k, v) SELECT 'agecnt', COUNT(age) FROM lives WHERE rowid > ?1 AND rowid <= ?2 ON CONFLICT(k) DO UPDATE SET v = v + excluded.v`,
      `INSERT INTO c_hero (hero, n, g) SELECT hero, COUNT(*), SUM(ending IN ('victor', 'shared')) FROM lives WHERE rowid > ?1 AND rowid <= ?2 AND hero IS NOT NULL GROUP BY hero
         ON CONFLICT(hero) DO UPDATE SET n = n + excluded.n, g = g + excluded.g`,
      `INSERT INTO c_end (ending, n) SELECT ending, COUNT(*) FROM lives WHERE rowid > ?1 AND rowid <= ?2 GROUP BY ending ON CONFLICT(ending) DO UPDATE SET n = n + excluded.n`,
      `INSERT INTO c_cup (cup, n) SELECT cup, COUNT(*) FROM lives WHERE rowid > ?1 AND rowid <= ?2 AND cup IS NOT NULL GROUP BY cup ON CONFLICT(cup) DO UPDATE SET n = n + excluded.n`,
    ],
  },
  ach: {
    step: 500000,
    setup: [
      `DELETE FROM c_ach`,
      `CREATE TRIGGER IF NOT EXISTS c_ach_ins AFTER INSERT ON dev_ach BEGIN
         INSERT INTO c_ach (ach, n) VALUES (NEW.ach, 1) ON CONFLICT(ach) DO UPDATE SET n = n + 1;
       END`,
    ],
    chunk: [
      `INSERT INTO c_ach (ach, n) SELECT ach, COUNT(*) FROM dev_ach WHERE rowid > ?1 AND rowid <= ?2 GROUP BY ach ON CONFLICT(ach) DO UPDATE SET n = n + excluded.n`,
    ],
  },
};
CNT.cx = {
  step: 100000,
  setup: [
    `DELETE FROM c_cxr`, `DELETE FROM c_cxc`,
    `CREATE TRIGGER IF NOT EXISTS c_cx_ins AFTER INSERT ON cx_lives BEGIN
       INSERT INTO c_cxr (cx_end, by_who, fate, comp, mode, n, tr) VALUES (NEW.cx_end, NEW.by_who, NEW.fate, COALESCE(NEW.comp, -1), COALESCE(NEW.mode, ''), 1, COALESCE(NEW.tries, 0))
         ON CONFLICT(cx_end, by_who, fate, comp, mode) DO UPDATE SET n = n + 1, tr = tr + excluded.tr;
       INSERT INTO c_cxc (cls, mode, n, me, alive) VALUES (COALESCE(NEW.cls, ''), COALESCE(NEW.mode, ''), 1, NEW.by_who = 'me', NEW.fate = 'alive')
         ON CONFLICT(cls, mode) DO UPDATE SET n = n + 1, me = me + excluded.me, alive = alive + excluded.alive;
     END`,
  ],
  chunk: [
    `INSERT INTO c_cxr (cx_end, by_who, fate, comp, mode, n, tr) SELECT cx_end, by_who, fate, COALESCE(comp, -1), COALESCE(mode, ''), COUNT(*), COALESCE(SUM(tries), 0)
       FROM cx_lives WHERE rowid > ?1 AND rowid <= ?2 GROUP BY 1, 2, 3, 4, 5 ON CONFLICT(cx_end, by_who, fate, comp, mode) DO UPDATE SET n = n + excluded.n, tr = tr + excluded.tr`,
    `INSERT INTO c_cxc (cls, mode, n, me, alive) SELECT COALESCE(cls, ''), COALESCE(mode, ''), COUNT(*), SUM(by_who = 'me'), SUM(fate = 'alive')
       FROM cx_lives WHERE rowid > ?1 AND rowid <= ?2 GROUP BY 1, 2 ON CONFLICT(cls, mode) DO UPDATE SET n = n + excluded.n, me = me + excluded.me, alive = alive + excluded.alive`,
  ],
};
const TBL = { lives: 'lives', ach: 'dev_ach', cx: 'cx_lives' };
class NotReady extends Error {}
// true if running counts are ready. Otherwise count more chunks within budget (ms) and return false. Only called by the request that claimed the turn to recount global stats (one at a time)
async function cntReady(env, budget) {
  const t0 = Date.now(), M = {};
  const keys = Object.keys(CNT).flatMap(n => [`cnt_${n}`, `cnt_${n}_max`, `cnt_${n}_at`]);
  const { results } = await env.DB.prepare(`SELECT k, v FROM meta WHERE k IN (${keys.map(() => '?').join(', ')})`).bind(...keys).all();
  for (const r of results) M[r.k] = r.v;
  let ready = true;
  for (const name of Object.keys(CNT)) {
    if (M[`cnt_${name}`] === '1') continue;
    const C = CNT[name];
    if (M[`cnt_${name}_max`] == null) {
      await env.DB.batch([...C.setup.map(q => env.DB.prepare(q)),
        env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) SELECT 'cnt_${name}_max', CAST(COALESCE(MAX(rowid), 0) AS TEXT) FROM ${TBL[name]}`),
        env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES ('cnt_${name}_at', '0')`)]);
      const r = await env.DB.prepare(`SELECT v FROM meta WHERE k = ?`).bind(`cnt_${name}_max`).first();
      M[`cnt_${name}_max`] = r.v; M[`cnt_${name}_at`] = '0';
    }
    const max = +M[`cnt_${name}_max`]; let at = +M[`cnt_${name}_at`];
    for (let first = true; at < max && (first || Date.now() - t0 < budget); first = false) {   // Count at least one chunk
      const hi = Math.min(max, at + C.step);
      await env.DB.batch([...C.chunk.map(q => env.DB.prepare(q).bind(at, hi)),
        env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)`).bind(`cnt_${name}_at`, String(hi))]);
      at = hi;
    }
    if (at >= max) await env.DB.prepare(`INSERT OR REPLACE INTO meta (k, v) VALUES (?, '1')`).bind(`cnt_${name}`).run();
    else ready = false;
  }
  return ready;
}

// Stats snapshot: keep the combined result as one row in stats_snap; after 10 minutes only one request recounts.
// (Formerly cached for 10 minutes in the Cache API, but it is per data center, so it recounted everything almost every time)
// While recounting, other requests receive the previous result. Wait only on the first run when there is no previous result.
const SNAP_TTL = 10 * 60000, SNAP_LOCK = 2 * 60000;
// 11-23: period stats (since/until) GROUP BY lives over the period and hold D1 for 3~5 s each time, so recount only once an hour
const snapTtl = key => (key === 'all' ? SNAP_TTL : 60 * 60000);
// 11-25: keep the received snapshot in this server's (isolate's) memory for 1 minute (formerly: stats_snap was read on every stats request — 610 thousand times a day)
const SNAP_MEM = 60e3, snapMem = new Map();
async function snapStats(env, ctx, key, build) {
  const now = Date.now();
  const m = snapMem.get(key); if (m && now - m.at < SNAP_MEM) return m.body;
  const row = await env.DB.prepare(`SELECT at, body FROM stats_snap WHERE k = ?`).bind(key).first();
  if (row && row.body && now - row.at < snapTtl(key)) { snapMem.set(key, { at: now, body: row.body }); if (snapMem.size > 64) snapMem.delete(snapMem.keys().next().value); return row.body; }
  // Claim the recount turn: only one request claims it, only if busy is empty or too old
  const claim = await env.DB.prepare(
    `INSERT INTO stats_snap (k, at, busy, body) VALUES (?, 0, ?, '') ON CONFLICT(k) DO UPDATE SET busy = excluded.busy WHERE stats_snap.busy < ?`
  ).bind(key, now, now - SNAP_LOCK).run();
  const mine = !!(claim.meta && claim.meta.changes);
  const redo = async () => {
    try {
      const body = JSON.stringify(await build({ old: !!(row && row.body) }));
      await env.DB.batch([
        env.DB.prepare(`UPDATE stats_snap SET at = ?, busy = 0, body = ? WHERE k = ?`).bind(Date.now(), body, key),
        env.DB.prepare(`DELETE FROM stats_snap WHERE k != 'all' AND at < ? AND busy < ?`).bind(now - 86400000, now - SNAP_LOCK),   // Delete period stats unused for over a day
      ]);
      return body;
    } catch (e) {
      // 11-22: even on failure the turn (busy) is not released right away — releasing it made the next request recount immediately and heavy queries piled up. It can be claimed again after SNAP_LOCK (2 minutes).
      // If running counts are being filled in chunks (NotReady), release so the next request continues counting
      if (e instanceof NotReady) await env.DB.prepare(`UPDATE stats_snap SET busy = 0 WHERE k = ?`).bind(key).run().catch(() => {});
      throw e;
    }
  };
  if (row && row.body) {               // If there is a previous result, return it right away; if the turn was claimed, recount in the background
    if (mine) ctx.waitUntil(redo().catch(e => { if (!(e instanceof NotReady)) console.error('stats redo', e && e.message); }));
    return row.body;
  }
  return mine ? redo() : JSON.stringify(await build());   // First time: no previous result, so count
}
const statsRes = body => new Response(body, {
  status: 200,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600', 'x-content-type-options': 'nosniff' },
});

// Combine for a set period. Times are aligned to the minute, and the same period shares one snapshot row.
async function getStatsRange(request, env, ctx, url) {
  const sRaw = url.searchParams.get('since'), uRaw = url.searchParams.get('until');
  await ensureSchema(env);
  let since = sRaw === 'new' ? null : tsArg(sRaw), until = tsArg(uRaw);
  if (sRaw === 'new') {
    const r = await env.DB.prepare(`SELECT MIN(ts) AS t0 FROM lives WHERE hero IN (${NEW_HEROES.map(() => '?').join(',')})`).bind(...NEW_HEROES).first();
    since = (r && r.t0) || null;
  }
  const M = 60000; since = since ? Math.floor(since / M) * M : 0; until = until ? Math.ceil(until / M) * M : 0;
  const W = `ts >= ?${until ? ' AND ts < ?' : ''}`, B = until ? [since, until] : [since];
  const q = (sql) => env.DB.prepare(sql).bind(...B);
  const body = await snapStats(env, ctx, `r:${since}:${until}`, async () => {
    const [tot, heroes, cls, ends, cxr, cxc] = await env.DB.batch([
      q(`SELECT COUNT(*) AS lives, COUNT(DISTINCT dev) AS players, MIN(ts) AS first, MAX(ts) AS last, ROUND(AVG(age), 1) AS avgAge,
                SUM(hero IS NOT NULL) AS warLives, SUM(hero IS NOT NULL AND ending IN ('victor', 'shared')) AS wins FROM lives WHERE ${W}`),
      q(`SELECT hero, COUNT(*) AS n, SUM(ending IN ('victor', 'shared')) AS g FROM lives WHERE ${W} AND hero IS NOT NULL GROUP BY hero`),
      q(`SELECT cls, COUNT(*) AS n, SUM(ending IN ('victor', 'shared')) AS g FROM lives WHERE ${W} AND hero IS NOT NULL GROUP BY cls`),
      q(`SELECT ending, COUNT(*) AS n FROM lives WHERE ${W} GROUP BY ending`),
      ...cxQ(env, W, B),
    ]);
    const t = tot.results[0] || {};
    return {
      ok: true, at: Date.now(), range: { since, until: until || null },
      lives: t.lives || 0, players: t.players || 0, warLives: t.warLives || 0, wins: t.wins || 0,
      first: t.first || null, last: t.last || null, avgAge: t.avgAge || null,
      heroes: Object.fromEntries(heroes.results.map(r => [r.hero, [r.n, r.g || 0]])),
      cls: Object.fromEntries(cls.results.filter(r => r.cls).map(r => [r.cls, [r.n, r.g || 0]])),
      ends: Object.fromEntries(ends.results.map(r => [r.ending, r.n])),
      cx: cxOut(cxr, cxc),
    };
  });
  return statsRes(body);
}

async function getStats(request, env, ctx) {
  if (await slowDown(env, request, 't')) return SLOW();
  const url = new URL(request.url);
  if (url.searchParams.has('since') || url.searchParams.has('until')) return getStatsRange(request, env, ctx, url);
  await ensureSchema(env);
  const body = await snapStats(env, ctx, 'all', async ({ old }) => {
    // 11-22: read from running counts. If still filling, keep the previous snapshot (counting at most 3 s at a time); if there is none, count to the end
    if (!(await cntReady(env, old ? 3000 : Infinity))) throw new NotReady();
    const [tot, heroes, ends, cups, ach, cxr, cxc] = await env.DB.batch([
      env.DB.prepare(`SELECT (SELECT v FROM c_tot WHERE k = 'lives') AS lives, (SELECT COUNT(*) FROM devices) AS players,
                             (SELECT MIN(ts) FROM lives) AS since,
                             (SELECT ROUND(1.0 * (SELECT v FROM c_tot WHERE k = 'agesum') / NULLIF((SELECT v FROM c_tot WHERE k = 'agecnt'), 0), 1)) AS avgAge,
                             (SELECT v FROM c_tot WHERE k = 'war') AS warLives`),
      env.DB.prepare(`SELECT hero, n, g FROM c_hero WHERE n > 0`),
      env.DB.prepare(`SELECT ending, n FROM c_end WHERE n > 0`),
      env.DB.prepare(`SELECT cup, n FROM c_cup WHERE n > 0`),
      env.DB.prepare(`SELECT ach, n FROM c_ach WHERE n > 0`),
      // 11-23: Black Grail aggregates also from running counts (a full GROUP BY over cx_lives held D1 for 0.2~0.3 s each time)
      env.DB.prepare(`SELECT cx_end, by_who, fate, NULLIF(comp, -1) AS comp, NULLIF(mode, '') AS mode, n, tr FROM c_cxr WHERE n > 0`),
      env.DB.prepare(`SELECT NULLIF(cls, '') AS cls, NULLIF(mode, '') AS mode, n, me, alive FROM c_cxc WHERE n > 0`),
    ]);
    const t = tot.results[0] || {};
    return {
      ok: true,
      at: Date.now(),
      lives: t.lives || 0,
      players: t.players || 0,
      warLives: t.warLives || 0,
      since: t.since || null,
      avgAge: t.avgAge || null,
      heroes: Object.fromEntries(heroes.results.map(r => [r.hero, [r.n, r.g || 0]])),
      ends: Object.fromEntries(ends.results.map(r => [r.ending, r.n])),
      cups: Object.fromEntries(cups.results.map(r => [r.cup, r.n])),
      ach: Object.fromEntries(ach.results.map(r => [r.ach, r.n])),
      cx: cxOut(cxr, cxc),
    };
  });
  return statsRes(body);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/health') return json({ ok: true, time: new Date().toISOString(), db: !!env.DB });
      if (url.pathname === '/api/life') {
        if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, { allow: 'POST' });
        return await postLife(request, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/life/fix') return await fixLives(request, env);
      if (url.pathname === '/api/stats') {
        if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405, { allow: 'GET' });
        return await getStats(request, env, ctx);
      }
      if (url.pathname === '/api/ghost') {
        if (request.method === 'POST') return await postGhost(request, env);
        if (request.method === 'GET') return await getGhost(request, url, env);
        return json({ ok: false, error: 'method' }, 405);
      }
      if (request.method === 'POST' && url.pathname === '/api/ghost/shown') return await ghostShown(request, env);
      if (request.method === 'POST' && url.pathname === '/api/ghost/withdraw') return await withdrawGhost(request, env);
      if (request.method === 'POST' && url.pathname === '/api/ghost/report') return await reportGhost(request, env);
      if (request.method === 'POST' && url.pathname === '/api/ghost/result') return await ghostResult(request, env);
      if (request.method === 'POST' && url.pathname === '/api/ghost/news') return await ghostNews(request, env);
      if (request.method === 'POST' && url.pathname === '/api/ghost/mine') return await ghostMine(request, env);
      if (request.method === 'POST' && url.pathname.startsWith('/api/sync/')) {
        const f = { new: syncNew, code: syncMakeCode, join: syncJoin, pull: syncPull, push: syncPush, leave: syncLeave, devs: syncDevs, kick: syncKick, name: syncName }[url.pathname.slice(10)];
        if (f) return await f(request, env);
      }
      if (url.pathname.startsWith('/api/coop/')) return await coopRoute(request, env, url, { slowDown, badName }); // co-op M2
      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'not_found' }, 404);
    } catch (e) {
      if (e instanceof TooBig) return json({ ok: false, error: 'too_big' }, 413);
      console.error(`${request.method} ${url.pathname} — ${(e && e.name) || 'Error'}: ${(e && e.message) || e}`, e && e.stack);
      return json({ ok: false, error: 'server' }, 500);
    }
    return env.ASSETS.fetch(request);
  },
};
