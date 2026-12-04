// C9: tunes the per-servant power factors (BAL in public/combat/kits.js) against the win-rate table.
//   node dev/combat/tune.js [rounds=8] [opponents=40]
// Target win rate of each servant: its untuned win rate pulled toward 50% (the order of the legends stays, the spread narrows).
// Each round runs dev/combat/balance.js and nudges every factor toward its target; the factors are written into kits.js.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..'), KITS = path.join(ROOT, 'public/combat/kits.js'), TMP = path.join(require('os').tmpdir(), 'cupnight-bal.json');
const [ROUNDS = 8, N = 40] = process.argv.slice(2).map(Number), PULL = 0.35;   // target = 50% + (untuned − 50%) × PULL
const write = bal => { const src = fs.readFileSync(KITS, 'utf8'), body = Object.keys(bal).sort().map(k => `${k}: ${bal[k].toFixed(3)}`).join(', ');
  fs.writeFileSync(KITS, src.replace(/(\/\/ BAL-BEGIN\r?\n)[\s\S]*?(\r?\n\s*\/\/ BAL-END)/, `$1  const BAL = { ${body} };$2`)); };
const table = () => { execFileSync(process.execPath, [path.join(__dirname, 'balance.js'), String(N), '--json', TMP], { stdio: 'inherit' }); return JSON.parse(fs.readFileSync(TMP, 'utf8')); };
write({}); const base = table(), bal = {}, target = {}, best = { err: 1e9 };
for (const [id, wr] of Object.entries(base)) { bal[id] = 1; target[id] = 0.5 + (wr - 0.5) * PULL; }
let prev = { ...bal };
for (let r = 1; r <= ROUNDS; r++) {
  const wr = r === 1 ? base : table();
  let err = 0; for (const id of Object.keys(bal)) { const d = target[id] - wr[id]; err += d * d; bal[id] = Math.min(1.8, Math.max(0.55, bal[id] * (1 + 0.6 * d / Math.sqrt(r)))); }
  console.log(`round ${r}: rms error ${(Math.sqrt(err / Object.keys(bal).length) * 100).toFixed(1)} points`);
  if (err < best.err) Object.assign(best, { err, bal: { ...prev } });   // the factors that produced this table
  prev = { ...bal }; write(bal);
}
const fin = table(); let err = 0; for (const id of Object.keys(bal)) err += (target[id] - fin[id]) ** 2;
if (err > best.err) { write(best.bal); err = best.err; }   // keep the best round
console.log(`final rms error ${(Math.sqrt(err / Object.keys(bal).length) * 100).toFixed(1)} points`);
