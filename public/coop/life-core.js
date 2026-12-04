// co-op M3: life phase on the game page — the part without a screen (shared by browser · Node tests).
// Each player lives their own life locally (async). The room server only learns: age/year (progress), the summoned class (claim)
// and the READY entry. Two players must never summon the same class, so before a decision that could summon is applied for real,
// the same decision is played on a throwaway copy of the engine (dry run). If it summons, the class is claimed on the server first;
// only when the server says ok is the real decision applied (with the same 'taken' list, so it summons the same servant).
// If another player got that class first, the dry run is repeated with the updated list and the engine picks someone else.
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.CoopLife = m;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const NOOP = () => {};
  const UI_HOOKS = ['log', 'decide', 'change', 'end', 'save', 'phase', 'ach', 'sfx', 'coopReady'];
  const CLASSES = ['sword', 'bow', 'lance', 'rider', 'caster', 'shadow', 'berserk', 'avenger', 'judge', 'moon', 'ego'];

  // Play decision i of the current pending decision on a fresh engine loaded from the current save point.
  // Returns { hero, cls } if it summons, null if it does not, { unknown:true } if the copy could not reproduce the decision.
  function dryResolve(Sim, makeSim, i, txt, taken) {
    const snap = Sim.snapshot && Sim.snapshot();
    const P = Sim.S && Sim.S.pending;
    if (!snap || !P) return { unknown: true };
    const d = makeSim(), base = Sim.hooks ? Sim.hooks() : {}, h = {};
    for (const k of Object.keys(base)) if (typeof base[k] === 'function') h[k] = base[k];   // scn · bias (pure reads)
    for (const k of UI_HOOKS) h[k] = NOOP;                                                  // no screen · no save · no network
    h.coopTaken = () => taken.slice();
    d.setHooks(h);
    d.load(JSON.parse(JSON.stringify(snap)));
    for (let g = 0; g < 8 && d.S && !d.S.pending && !d.S.dead; g++) d.tick(0);   // tick(0): only re-shows the saved decision
    const Q = d.S && d.S.pending;
    if (!Q || Q.title !== P.title || (Q.choices || []).length !== (P.choices || []).length) return { unknown: true };
    d.resolve(i, txt);
    if (!d.S || !d.S.hero) return null;
    const v = d.coop && d.coop();
    return { hero: d.S.hero, cls: v && v.cls };
  }

  // o: { Sim, makeSim, claim(cls, hero) → Promise<{ ok, taken?, code? }>, progress(age, year), ready(entry), onBusy(bool), now() }
  function createLife(o) {
    const Sim = o.Sim, now = o.now || (() => Date.now());
    const st = { taken: [], frozen: null, mine: null, busy: false, sentAge: -1, sentAt: 0, readySent: false, server: null, conflicts: 0, dry: 0, warn: null };
    const realResolve = Sim.resolve;
    const coop = () => (Sim.coop ? Sim.coop() : null);
    const setBusy = b => { st.busy = b; if (o.onBusy) try { o.onBusy(b); } catch (e) {} };

    // Classes held by OTHER players (from the room view). While a summon is being applied the list is frozen
    // so the real engine sees exactly what the dry run saw.
    function setTaken(list) { st.taken = (Array.isArray(list) ? list : []).filter(c => typeof c === 'string' && c !== st.mine); }
    const hooks = {
      coopTaken: () => (st.frozen || st.taken).slice(),
      coopReady: entry => { st.readySent = false; sendReady(entry); },
    };

    function sendReady(entry) {
      if (!entry || st.readySent) return;
      st.readySent = true;
      // A failed send is retried by poll() once the room view shows we are not READY there
      Promise.resolve().then(() => o.ready(entry)).then(r => { if (r && r.ok === false) st.readySent = false; }, () => { st.readySent = false; });
    }

    // Could the pending decision summon? Only from the invitation on (age ≥ warAge) and while no servant is bound yet
    function mightSummon() {
      const S = Sim.S, v = coop();
      return !!(S && v && !v.summoned && S.pending && S.phase === 'life' && S.age >= S.warAge);
    }

    // Wrapped resolve: same signature as Sim.resolve. Returns a promise (resolved when the decision is really applied)
    async function resolve(i, txt) {
      if (st.busy) return false;
      if (!mightSummon()) { realResolve(i, txt); return true; }
      setBusy(true);
      try {
        for (let round = 0; round < 12; round++) {
          const taken = st.taken.slice();
          st.dry++;
          let dr;
          try { dr = dryResolve(Sim, o.makeSim, i, txt, taken); } catch (e) { dr = { unknown: true }; }
          if (dr && dr.unknown) { st.warn = 'dry_failed'; break; }       // fall through: apply for real and claim afterwards
          if (!dr) { st.frozen = taken; realResolve(i, txt); st.frozen = null; return true; }
          const res = await o.claim(dr.cls, dr.hero).catch(() => ({ ok: false, code: 'network' }));
          if (res && res.ok) {
            st.mine = dr.cls;
            st.frozen = taken; realResolve(i, txt); st.frozen = null;
            const v = coop();
            if (v && v.cls !== dr.cls) { st.warn = 'dry_mismatch'; await claimAfter(); }
            return true;
          }
          if (res && res.code === 'class_taken' && Array.isArray(res.taken)) { st.conflicts++; setTaken(res.taken); continue; }
          // Offline / server error: wait and try again (the decision stays on screen)
          st.warn = (res && res.code) || 'claim_failed';
          return false;
        }
        st.frozen = st.taken.slice(); realResolve(i, txt); st.frozen = null;
        await claimAfter();
        return true;
      } finally { st.frozen = null; setBusy(false); }
    }

    // The servant came without a pre-claim (dry run unavailable, or a save made before joining): claim what we have
    async function claimAfter() {
      const v = coop(); if (!v || !v.summoned || !v.cls) return;
      const res = await o.claim(v.cls, v.hero).catch(() => ({ ok: false }));
      if (res && res.ok) st.mine = v.cls; else st.warn = 'class_clash';
    }

    // Called on every screen change and every room update: progress (throttled) · re-sync after reconnect
    function poll(force) {
      const v = coop(); if (!v) return;
      const t = now();
      if (v.age !== st.sentAge && (force || t - st.sentAt >= 1000)) { st.sentAge = v.age; st.sentAt = t; try { o.progress(v.age, v.year); } catch (e) {} }
      const sv = st.server;
      if (sv && !st.busy) {
        if (v.summoned && (!sv.cls || sv.cls !== v.cls) && !st.claiming) { st.claiming = true; claimAfter().finally(() => { st.claiming = false; }); }
        else if (v.ready && sv.cls === v.cls && !sv.ready) sendReady(v.entry);
      }
    }
    // My row of the room view (life: { age, year, ready, cls })
    function server(me) { st.server = me || null; if (me && me.cls) st.mine = me.cls; }

    return { st, hooks, resolve, poll, setTaken, server, mightSummon };
  }

  return { createLife, dryResolve, CLASSES };
});
