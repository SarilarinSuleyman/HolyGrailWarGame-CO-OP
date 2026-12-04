// co-op M2 test harness: copies the real src/worker.js · src/known.js · src/coop/room.js unchanged into a temp folder (ESM), loads them,
// and sends HTTP · WebSocket requests on the fakecf runtime. Project files are not modified.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { pathToFileURL } = require('url');
const cf = require('./fakecf');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = 'https://cupnight.test';

let MOD = null, TMP = null;
async function loadWorker() {
  if (MOD) return MOD;
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cupnight-m2-'));
  for (const f of ['src/worker.js', 'src/known.js', 'src/coop/room.js', 'src/coop/epi.js', 'src/coop/combat.gen.js']) {
    fs.mkdirSync(path.join(TMP, path.dirname(f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(TMP, f));
  }
  // run_m2.js --selftest: deliberately plants one bug in the room.js copy
  if (process.env.M2_MUTANT) {
    const [from, to, file] = JSON.parse(process.env.M2_MUTANT), f = path.join(TMP, file || 'src/coop/room.js'); // co-op M5: a mutant may target src/coop/epi.js
    const src = fs.readFileSync(f, 'utf8').split(String.fromCharCode(13, 10)).join(String.fromCharCode(10)); // CRLF after a Windows checkout
    if (!src.includes(from)) throw new Error('mutant target not found: ' + from);
    fs.writeFileSync(f, src.replace(from, to));
  }
  fs.writeFileSync(path.join(TMP, 'package.json'), '{"type":"module"}');
  MOD = await import(pathToFileURL(path.join(TMP, 'src/worker.js')).href);
  return MOD;
}
function cleanup() { if (TMP) try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) {} }

const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };

async function boot(opt = {}) {
  const rt = cf.runtime(); cf.install(rt);
  const mod = await loadWorker();
  const env = {
    RL: rt.rateLimiter(opt.limit),
    ASSETS: { fetch: async r => new Response('ASSET ' + new URL(r.url).pathname, { status: 200 }) },
    __COOP_NOW: () => rt.clock.t,
    ...(process.env.COOP_BT_MODE ? { COOP_BT_MODE: process.env.COOP_BT_MODE } : {}),   // C12: 'rt' = the real-time battles of C2
  };
  if (!opt.noCoop) env.COOP_ROOM = rt.namespace(mod.CoopRoom, env);
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const sockets = [];
  const w = {
    rt, env, mod, sockets,
    async http(method, p, body, headers = {}) {
      const init = { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers } };
      if (body !== undefined) init.body = typeof body === 'string' ? body : JSON.stringify(body);
      const r = await mod.default.fetch(new Request(BASE + p, init), env, ctx);
      await rt.idle();
      let j = null; try { j = await r.clone().json(); } catch (e) {}
      return { status: r.status, j, r };
    },
    create: (name = 'Host', extra = {}) => w.http('POST', '/api/coop/rooms', { v: 1, name, ...extra }),
    join: (code, name = 'P', extra = {}) => w.http('POST', '/api/coop/rooms/join', { v: 1, code, name, ...extra }),
    // Open the socket only (before hello)
    async open(rid, headers = {}) {
      const r = await mod.default.fetch(new Request(`${BASE}/api/coop/ws?rid=${encodeURIComponent(rid)}`, { headers: { upgrade: 'websocket', ...headers } }), env, ctx);
      await rt.idle();
      if (r.status !== 101) { let j = null; try { j = await r.json(); } catch (e) {} return { status: r.status, j }; }
      const c = r.webSocket; sockets.push(c);
      c.msgs = () => c.received.map(parse);
      c.of = t => c.msgs().filter(m => m && m.t === t);
      c.last = () => c.msgs()[c.received.length - 1];
      c.say = async m => { c.send(typeof m === 'string' ? m : JSON.stringify(m)); await rt.idle(); };
      return { status: 101, c };
    },
    // Open and hello
    async connect(rid, token, id) {
      const o = await w.open(rid);
      if (o.status !== 101) throw new Error('ws open failed ' + o.status + ' ' + JSON.stringify(o.j));
      await o.c.say({ v: 1, t: 'hello', token, ...(id ? { id } : {}) });
      return o.c;
    },
    // One room + host connected + n players joined · connected
    async room(n = 0) {
      const h = await w.create('Host');
      if (h.status !== 201) throw new Error('create failed ' + JSON.stringify(h.j));
      const host = { ...h.j, c: await w.connect(h.j.rid, h.j.token) };
      const ps = [];
      for (let i = 0; i < n; i++) {
        const j = await w.join(h.j.code, 'P' + (i + 1));
        if (j.status !== 200) throw new Error('join failed ' + JSON.stringify(j.j));
        ps.push({ ...j.j, c: await w.connect(j.j.rid, j.j.token) });
      }
      return { host, ps, code: h.j.code, rid: h.j.rid };
    },
    obj: rid => env.COOP_ROOM.obj(rid),
    async advance(ms) { rt.clock.t += ms; await env.COOP_ROOM.runAlarms(); },
  };
  return w;
}

module.exports = { boot, loadWorker, cleanup, parse, BASE };
