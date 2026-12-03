// co-op local server: runs the game + /api/coop/* with wrangler dev (real workerd). No deploy · no account connection.
//   node dev/coop/serve.js            # this computer only: http://127.0.0.1:8787/coop
//   node dev/coop/serve.js --lan      # also other computers on the same router (LAN): http://<this PC's LAN IP>:8787/coop
//   node dev/coop/serve.js --port 8790
// Rooms · D1 records stay in .wrangler/state (gitignored). To delete them, stop the server and delete that folder.
'use strict';
const { spawn } = require('child_process');
const os = require('os'), path = require('path'), fs = require('fs');
const { node22 } = require('./node22');
const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const LAN = args.includes('--lan');
const port = +(args[args.indexOf('--port') + 1] || 0) || 8787;
const n = node22();
if (!n) { console.error('Node 22.12+ not found. See dev/coop/README.md (M2.1).'); process.exit(1); }
const bin = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js');
if (!fs.existsSync(bin)) { console.error('wrangler is not installed. See dev/coop/README.md (M2.1): npm install with Node 22.'); process.exit(1); }
const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
console.log(`co-op dev server (wrangler dev, local only — nothing is deployed)`);
console.log(`  this PC:  http://127.0.0.1:${port}/coop`);
if (LAN) for (const ip of ips) console.log(`  LAN:      http://${ip}:${port}/coop`);
console.log('  stop: Ctrl+C\n');
const p = spawn(n, [bin, 'dev', '--ip', LAN ? '0.0.0.0' : '127.0.0.1', '--port', String(port), '--show-interactive-dev-session=false'],
  { cwd: ROOT, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
p.on('exit', c => process.exit(c == null ? 0 : c));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { try { p.kill(s); } catch (e) {} });
