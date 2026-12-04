// co-op M5: shared post-war life — the page's part, without a screen (works in the browser and in Node, like life-core.js).
// - engine hooks: coopGate('epi'|'year', n) · coopEpiMeets(year) · coopEpiChoice(year, meet) · send(t, n, x) for epi_ready · epi_report · epi_choice
// - an outbox kept in the tab's sessionStorage until the room acks, so a dropped connection or a refresh loses nothing
// - absent players: when this engine waits on a meeting and the other player never chooses, ask the room to fill their choice
//   (at once when they are off the clock or out of the room, otherwise after the decision time)
// The room's state comes from lobby-core (client.state.epi, client.state.room); the engine's from Sim.coopEpi().
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.CoopEpi = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const T = new Set(['epi_ready', 'epi_report', 'epi_choice']);

  function createEpi(o) {
    const client = o.client, store = o.storage || null, key = 'cupnight.coop.epiq.' + (o.key || ''), now = o.now || (() => Date.now());
    let outbox = []; try { outbox = (store && JSON.parse(store.getItem(key) || '[]')) || []; } catch (e) {}
    const saveQ = () => { try { store && store.setItem(key, JSON.stringify(outbox)); } catch (e) {} };
    const E = () => client.state.epi;
    const room = () => client.state.room;
    const me = () => client.state.you && client.state.you.playerId;
    let flushing = false;
    async function flush() {
      if (flushing || client.state.phase !== 'open' || !outbox.length) return;
      flushing = true;
      try {
        while (outbox.length && client.state.phase === 'open') {
          const q = outbox[0];
          const r = q.t === 'epi_ready' ? await client.epiReady(q.x) : q.t === 'epi_report' ? await client.epiReport(q.n, q.x) : await client.epiChoice(q.n, q.x.meet, q.x.i, '');
          if (!r.ok && (r.code === 'network' || r.code === 'timeout' || r.code === 'rate_limited')) break;   // try again later
          // too early (e.g. epi_ready before my last war report reached the room): keep it and try again later
          if (!r.ok && r.code === 'wrong_phase' && !(room() && room().phase === 'over')) break;
          outbox.shift(); saveQ();
        }
      } finally { flushing = false; }
    }
    function send(t, n, x) { if (!T.has(t)) return false; outbox.push({ t, n, x }); saveQ(); flush(); return true; }
    const hooks = {
      coopGate: (k, n) => {
        const e = E(), r = room(); if (!e || !r) return false;
        if (k === 'epi') return (r.phase === 'epi' || r.phase === 'over') && e.year >= 1;
        if (k === 'year') return e.year >= n;
        return null;   // not an epilogue gate
      },
      coopEpiMeets: y => { const e = E(); if (!e || e.year < y) return null; const L = e.meets[y]; return Array.isArray(L) ? JSON.parse(JSON.stringify(L)) : null; },
      coopEpiChoice: (y, k) => { const e = E(), Y = e && e.ch[y], K = Y && Y[k]; return K ? JSON.parse(JSON.stringify(K)) : {}; },
    };
    // Absent player in a meeting this engine waits on (v = Sim.coopEpi())
    const seenAt = {}, askedAt = {};
    function fill(v) {
      const q = v && v.wait, e = E(), r = room(), my = me();
      if (!q || q.k !== 'meet' || !q.o || !e || !r || !my || client.state.phase !== 'open') return;
      const K = (e.ch[q.y] || {})[q.m] || {}, id = q.y + '|' + q.m, t = now();
      if (K[q.o] !== undefined || K[my] === undefined || t - (askedAt[id] || 0) < 4000) return;
      const info = r.epi || {}, gone = !r.players.some(p => p.playerId === q.o) || (info.done || []).includes(q.o) || (info.dead || []).includes(q.o);
      if (!seenAt[id]) seenAt[id] = t;
      if (!gone && t - seenAt[id] < (((e.cfg && e.cfg.timer) || 15) + 9) * 1000) return;
      askedAt[id] = t; client.epiChoice(q.y, q.m, -1, q.o);
    }
    return { hooks, send, flush, fill, outbox: () => outbox.slice() };
  }
  return { createEpi };
});
