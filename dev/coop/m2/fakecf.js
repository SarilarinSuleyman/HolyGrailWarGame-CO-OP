// For co-op M2 tests: a Cloudflare runtime emulated inside Node (Durable Object · WebSocket Hibernation · storage · alarm).
// Not the real workerd — it exists to run without installing wrangler/miniflare. Differences are listed in the M2 section of the README.
//   const cf = require('./fakecf'); const rt = cf.runtime(); env.COOP_ROOM = rt.namespace(CoopRoom, env);
'use strict';

// ---- Response: accepts 101 + webSocket like workers (Node's Response only accepts 200~599)
const NodeResponse = globalThis.Response;
class CfResponse extends NodeResponse {
  constructor(body, init = {}) {
    const ws = init && init.webSocket;
    const st = init && init.status;
    super(st === 101 ? null : body, st === 101 ? { ...init, status: 200 } : init);
    if (st === 101) Object.defineProperty(this, 'status', { value: 101 });
    if (ws) Object.defineProperty(this, 'webSocket', { value: ws });
  }
}

const clone = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

function runtime() {
  const rt = { clock: { t: 1_800_000_000_000 }, pending: 0, errors: [], namespaces: [] };
  const track = p => { rt.pending++; return p.catch(e => { rt.errors.push(e); }).finally(() => { rt.pending--; }); };
  rt.track = track;
  // Until all in-flight deliveries finish
  rt.idle = async () => { for (let i = 0; i < 10000; i++) { await new Promise(r => setImmediate(r)); if (!rt.pending) { await new Promise(r => setImmediate(r)); if (!rt.pending) return; } } throw new Error('runtime never idle'); };

  // ---- A WebSocket pair
  class Sock {
    constructor() { this.readyState = 1; this.peer = null; this.att = undefined; this.listeners = { message: [], close: [] }; this.chain = Promise.resolve(); this.side = ''; }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    serializeAttachment(v) { const s = JSON.stringify(v); if (s.length > 2048) throw new Error('attachment too large'); this.att = s; }
    deserializeAttachment() { return this.att === undefined ? null : JSON.parse(this.att); }
    accept() {}
  }
  rt.WebSocketPair = function WebSocketPair() {
    const c = new Sock(), s = new Sock();
    c.side = 'client'; s.side = 'server'; c.peer = s; s.peer = c;
    // Server side (used by the DO)
    s.send = data => {
      if (s.readyState !== 1) throw new Error('send on closed socket');
      if (typeof data !== 'string') throw new Error('fake: text only');
      if (c.readyState === 1) { c.received.push(data); for (const f of c.listeners.message) f({ data }); }
    };
    s.close = (code = 1000, reason = '') => {
      if (s.readyState >= 2) return;
      s.readyState = 3;
      if (c.readyState === 1) { c.readyState = 3; c.closed = { code, reason }; for (const f of c.listeners.close) f({ code, reason }); }
      // When the client returns a close frame the runtime calls webSocketClose (even if the server closed first) — emulates the stricter behavior
      if (s.dobj) s.dobj.deliver(s, 'close', code, reason, true);
    };
    // Client side (used by the tests)
    c.received = []; c.closed = null;
    c.send = data => {
      if (c.readyState !== 1) throw new Error('client send on closed socket');
      if (s.dobj) s.dobj.deliver(s, 'message', data);
    };
    c.close = (code = 1000, reason = '') => { // Normal close
      if (c.readyState !== 1) return;
      c.readyState = 3; c.closed = { code, reason, local: true };
      if (s.readyState === 1) { s.readyState = 3; if (s.dobj) s.dobj.deliver(s, 'close', code, reason, true); }
    };
    c.drop = () => { // Sudden drop (network loss · tab closed)
      if (c.readyState !== 1) return;
      c.readyState = 3; c.closed = { code: 1006, reason: '', local: true };
      if (s.readyState === 1) { s.readyState = 3; if (s.dobj) s.dobj.deliver(s, 'close', 1006, '', false); }
    };
    this[0] = c; this[1] = s;
  };

  // ---- One Durable Object (name → storage · sockets persist even when the instance changes)
  class DObj {
    constructor(ns, name) { this.ns = ns; this.name = name; this.store = new Map(); this.alarmAt = null; this.sockets = new Set(); this.inst = null; this.ready = null; this.instances = 0; }
    state() {
      const d = this;
      const storage = {
        async get(k) { return clone(d.store.get(k)); },
        async put(k, v) { d.store.set(k, clone(v)); },
        async delete(k) { return d.store.delete(k); },
        async deleteAll() { d.store.clear(); d.alarmAt = null; },
        async list() { return new Map([...d.store].map(([k, v]) => [k, clone(v)])); },
        async getAlarm() { return d.alarmAt; },
        async setAlarm(t) { d.alarmAt = +t; },
        async deleteAlarm() { d.alarmAt = null; },
      };
      return {
        id: { name: d.name, toString: () => 'id:' + d.name },
        storage,
        blockConcurrencyWhile(fn) { const p = Promise.resolve().then(fn); d.ready = p; return p; },
        acceptWebSocket(ws) { if (ws.side !== 'server') throw new Error('accept server side only'); ws.dobj = d; d.sockets.add(ws); },
        getWebSockets() { return [...d.sockets].filter(s => s.readyState === 1); },
        setWebSocketAutoResponse() {},
      };
    }
    async instance() {
      if (!this.inst) { this.ready = null; this.inst = new this.ns.Cls(this.state(), this.ns.env); this.instances++; }
      if (this.ready) await this.ready;
      return this.inst;
    }
    // Socket events: ordered per socket, concurrent across sockets (they can interleave at await, like the real thing)
    deliver(s, kind, a, b, c) {
      const run = async () => {
        const inst = await this.instance();
        if (kind === 'message') return inst.webSocketMessage(s, a);
        this.sockets.delete(s);
        return inst.webSocketClose(s, a, b, c);
      };
      s.chain = track(s.chain.then(run));
    }
    hibernate() { this.inst = null; this.ready = null; } // Only memory is lost. Sockets · storage stay
    restart() { // Process restart: sockets drop (the DO is not notified), storage · alarms remain
      this.inst = null; this.ready = null;
      for (const s of this.sockets) { s.readyState = 3; const c = s.peer; if (c.readyState === 1) { c.readyState = 3; c.closed = { code: 1006, reason: 'restart' }; for (const f of c.listeners.close) f({ code: 1006 }); } }
      this.sockets.clear();
    }
  }

  rt.namespace = (Cls, env) => {
    const objs = new Map();
    const ns = {
      Cls, env, objs,
      idFromName(name) { return { name: String(name), toString() { return 'id:' + name; } }; },
      get(id) {
        return {
          fetch: (req, init) => track((async () => {
            const r = req instanceof Request ? req : new Request(req, init);
            const d = ns.obj(id.name);
            const inst = await d.instance();
            return inst.fetch(r);
          })()),
        };
      },
      obj(name) { if (!objs.has(name)) objs.set(name, new DObj(ns, name)); return objs.get(name); },
      async runAlarms() { // Fire alarms whose time has passed
        for (const d of objs.values()) {
          if (d.alarmAt != null && d.alarmAt <= rt.clock.t) { d.alarmAt = null; await track((async () => { const inst = await d.instance(); await inst.alarm(); })()); }
        }
        await rt.idle();
      },
    };
    rt.namespaces.push(ns);
    return ns;
  };

  // Rate limit emulation (env.RL)
  rt.rateLimiter = (limit = 1e9) => { const n = new Map(); return { counts: n, async limit({ key }) { const c = (n.get(key) || 0) + 1; n.set(key, c); return { success: c <= limit }; } }; };
  return rt;
}

// Global install: names that exist in workers
function install(rt) {
  globalThis.Response = CfResponse;
  globalThis.WebSocketPair = rt.WebSocketPair;
  if (!globalThis.crypto || !globalThis.crypto.subtle) globalThis.crypto = require('crypto').webcrypto;
}

module.exports = { runtime, install, CfResponse };
