// Servant sprites in the battle window (C8). Reads the hand-made sheets (assets/sprites/manifest.json) and the generated ones
// (assets/sprites/gen/manifest.json) and plays their actions: idle · attack · hit · dodge · guard · ultimate · down.
//   CombatSprites.load() → Promise<db>      CombatSprites.mount(el, heroId, { scale, ground, flip }) → { play(action), flip(bool) } | null
'use strict';
(function (root) {
  const BASE = (root.COMBAT_SPRITES_BASE || '../assets/sprites/');
  let DB = null;
  const get = url => fetch(url).then(r => (r.ok ? r.json() : { assets: [] })).catch(() => ({ assets: [] }));
  function load() {
    if (!DB) DB = Promise.all([get(BASE + 'manifest.json'), get(BASE + 'gen/manifest.json')]).then(([a, b]) => {
      const m = {};
      for (const [man, gen] of [[a, 0], [b, 1]]) for (const x of man.assets || []) if (x.kind === 'servant' && !(x.id in m && gen)) m[x.id] = { ...x, top: man };
      return m;
    });
    return DB;
  }
  // The sheet an action draws from: { file, w, h, cw, ch, cols, ground }
  function sheet(a, act) {
    const file = act.file || a.file, sh = Object.values(a.sheets || {}).find(s => s.file === file);
    const s = sh || { file, width: a.width, height: a.height, columns: a.columns, rows: a.rows, cell: a.cell || a.cellSize, groundY: a.groundY };
    let cell = act.cell || s.cell || (a.top && a.top.cellSize); if (!Array.isArray(cell)) cell = cell ? [cell, cell] : [s.width / s.columns, s.height / s.rows];
    const cols = s.columns || Math.round(s.width / cell[0]);
    const ground = s.groundY || (cell[1] >= 500 ? 496 : (a.groundY || (a.top && a.top.groundY) || 240));
    return { file, w: s.width, h: s.height || cell[1] * Math.ceil((s.frames || cols) / cols), cw: cell[0], ch: cell[1], cols, ground };
  }
  const live = new Set();
  let timer = null;
  function tick() {
    const now = performance.now();
    for (const c of live) {
      if (!c.el.isConnected) { live.delete(c); continue; }
      const A = c.act; if (!A || A.hold) continue;
      if (now - c.t0 < (A.dur[c.i] || 300)) continue;
      c.t0 = now; c.i++;
      if (c.i >= A.frames.length) { if (A.holdLast) { c.i = A.frames.length - 1; A.hold = 1; } else if (c.name === 'idle') c.i = 0; else { c.set('idle'); continue; } }
      c.draw();
    }
  }
  function mount(el, id, db, o = {}) {
    const a = db && db[id]; if (!a || !a.actions) return null;
    const k = o.scale || 0.5, ground = o.ground == null ? 150 : o.ground;
    const box = document.createElement('div'); box.className = 'spr'; el.appendChild(box);
    const c = { el: box, name: '', act: null, i: 0, t0: 0, flip: !!o.flip };
    c.draw = () => {
      const A = c.act, f = A.frames[c.i], g = A.g, col = f % g.cols, row = Math.floor(f / g.cols);
      const st = box.style;
      st.width = g.cw * k + 'px'; st.height = g.ch * k + 'px';
      st.left = -g.cw * k / 2 + 'px'; st.top = ground - g.ground * k + 'px';
      st.backgroundImage = `url(${BASE}${g.file})`; st.backgroundSize = `${g.w * k}px ${g.h * k}px`;
      st.backgroundPosition = `${-col * g.cw * k}px ${-row * g.ch * k}px`;
      st.transform = c.flip ? 'scaleX(-1)' : '';
    };
    c.set = name => {
      const act = a.actions[name] || a.actions.idle; if (!act) return;
      if (c.name === 'down' && c.act && c.act.hold && name !== 'idle_force') return;   // a fallen servant stays down
      c.name = a.actions[name] ? name : 'idle';
      c.act = { frames: act.frames, dur: act.durationMs || [], holdLast: !!act.holdLast, hold: 0, g: sheet(a, act) };
      c.i = 0; c.t0 = performance.now(); c.draw();
    };
    c.set('idle'); live.add(c);
    if (!timer) timer = setInterval(tick, 40);
    return { play: n => c.set(n), flip: v => { c.flip = !!v; c.draw(); }, get action() { return c.name; } };
  }
  root.CombatSprites = { load, mount: (el, id, o) => (DB ? DB.then(db => mount(el, id, db, o)) : load().then(db => mount(el, id, db, o))) };
})(typeof window !== 'undefined' ? window : globalThis);
