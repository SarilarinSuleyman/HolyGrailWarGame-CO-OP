// co-op M2 room server tests.  node dev/coop/m2/run_m2.js [part of a name] [--selftest]
// PASS/FAIL per test, exit 1 if any fail. Does not connect to real Cloudflare (fakecf).
// --selftest: plants bugs one at a time in a copy of src/coop/room.js (temp folder) and checks the tests really fail. exit 1 if any is not caught.
'use strict';
const { spawnSync } = require('child_process');

const MUTANTS = [
  ['non-host can close the room', "if (pid !== r.hostId) return this.send(ws, { t: 'error', code: 'forbidden'", "if (false) return this.send(ws, { t: 'error', code: 'forbidden'"],
  ['8th player admitted', 'if (taken.size >= MAX_PLAYERS)', 'if (taken.size > MAX_PLAYERS)'],
  ['any token accepted', 'r.players[k].th === th);', 'r.players[k].th === th || true);'],
  ['unknown fields accepted', "for (const k of Object.keys(m)) if (!allow.includes(k)) return { err: 'unknown_field', id };", ''],
  ['replacement announced as reconnect', 'const ev = olds.length ? null :', 'const ev ='],
  ['room not persisted', "async save() { await this.state.storage.put('room', this.room); }", 'async save() {}'],
  ['token hash exposed in room view', 'name: p.name, host:', 'name: p.name, th: p.th, host:'],
  ['no auth timeout', "a.st === 'anon' && now - a.at >= TIMES.auth", "false && now - a.at >= TIMES.auth"],
  ['leave keeps the seat', 'delete r.players[pid]; this.recent.delete(pid);', 'this.recent.delete(pid);'],
  ['disconnect not broadcast', "this.broadcast({ t: 'player_disconnected'", "void ({ t: 'player_disconnected'"],
];

if (process.argv.includes('--selftest')) {
  let missed = 0;
  for (const [name, from, to] of MUTANTS) {
    const r = spawnSync(process.execPath, [__filename], { encoding: 'utf8', env: { ...process.env, M2_MUTANT: JSON.stringify([from, to]) } });
    const out = (r.stdout || '') + (r.stderr || '');
    const fails = out.split('\n').filter(l => l.startsWith('FAIL')).map(l => l.slice(6).trim());
    const ok = r.status === 1 && fails.length > 0 && !/mutant target not found|RUNNER ERROR/.test(out);
    if (!ok) missed++;
    console.log(`${ok ? 'CAUGHT' : 'MISSED'}  ${name}${ok ? '  ← ' + fails.join(', ') : '\n' + out.split('\n').slice(-6).join('\n')}`);
  }
  console.log(`\nM2 selftest: ${MUTANTS.length - missed}/${MUTANTS.length} mutants caught`);
  process.exit(missed ? 1 : 0);
}

const tests = require('./tests');
const { cleanup } = require('./harness');
(async () => {
  const only = process.argv.slice(2).find(a => !a.startsWith('--'));
  const list = only ? tests.filter(t => t.name.includes(only)) : tests;
  let fail = 0;
  const origErr = console.error; // Error logs left by the DO show up separately in the test output
  for (const t of list) {
    const t0 = Date.now(), logged = [];
    console.error = (...a) => logged.push(a.join(' '));
    try {
      await t.fn();
      console.error = origErr;
      console.log(`PASS  ${t.name}  (${Date.now() - t0}ms)`);
      if (logged.length) console.log('      (server logged) ' + logged[0].split('\n')[0]);
    } catch (e) {
      console.error = origErr;
      fail++;
      console.log(`FAIL  ${t.name}`);
      console.log(String((e && e.stack) || e).split('\n').slice(0, 8).map(l => '      ' + l).join('\n'));
      if (logged.length) console.log('      (server logged) ' + logged.join('\n      '));
    }
  }
  cleanup();
  console.log(`\nM2: ${list.length - fail}/${list.length} passed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('RUNNER ERROR: ' + ((e && e.stack) || e)); cleanup(); process.exit(1); });
