// co-op: play with friends over the internet — local server (wrangler dev, see serve.js) + a Cloudflare Quick Tunnel.
//   node dev/coop/share.js              # prints a https://xxxx.trycloudflare.com/coop address to send to friends
//   node dev/coop/share.js --port 8790
// Quick Tunnel needs no Cloudflare account and deploys nothing: it only forwards to this PC while this command runs
// (the address changes on every start). Stop: Ctrl+C (stops both).
// cloudflared: env CLOUDFLARED, else %LOCALAPPDATA%\cupnight-coop-tools\cloudflared\cloudflared.exe, else 'cloudflared' on PATH
// (official signed build: https://github.com/cloudflare/cloudflared/releases).
'use strict';
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http');
const args = process.argv.slice(2);
const port = +(args[args.indexOf('--port') + 1] || 0) || 8787;
// Where cloudflared may be: env CLOUDFLARED, the tools folder (found from LOCALAPPDATA or, when a shell does not pass it, from the home folder),
// a copy next to this project (tools\cloudflared.exe), the usual install folders, else 'cloudflared' on PATH
const os = require('os');
const tried = [process.env.CLOUDFLARED, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'cupnight-coop-tools', 'cloudflared', 'cloudflared.exe'),
  path.join(os.homedir(), 'AppData', 'Local', 'cupnight-coop-tools', 'cloudflared', 'cloudflared.exe'), path.join(__dirname, '..', '..', 'tools', 'cloudflared.exe'),
  path.join('C:/Program Files (x86)', 'cloudflared', 'cloudflared.exe'), path.join('C:/Program Files', 'cloudflared', 'cloudflared.exe')].filter(Boolean);
const cfd = tried.find(p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || 'cloudflared';
const kids = [];
const stop = code => { for (const k of kids) try { k.kill(); } catch (e) {} process.exit(code); };
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => stop(0));

const up = () => new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1500 }, x => { x.resume(); res(x.statusCode === 200); }); r.on('error', () => res(false)); r.on('timeout', () => { r.destroy(); res(false); }); });
(async () => {
  if (await up()) console.log(`server already running on port ${port} — reusing it`);
  else {
    const srv = spawn(process.execPath, [path.join(__dirname, 'serve.js'), '--port', String(port)], { stdio: ['ignore', 'ignore', 'inherit'] });
    kids.push(srv); srv.on('exit', c => { console.log('server stopped'); stop(c || 1); });
    const t0 = Date.now();
    while (!(await up())) { if (Date.now() - t0 > 90000) { console.log('server did not start'); stop(1); } await new Promise(r => setTimeout(r, 500)); }
    console.log(`server ready: http://127.0.0.1:${port}/coop`);
  }
  const tun = spawn(cfd, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  kids.push(tun);
  tun.on('error', e => { console.log('cloudflared not found (' + e.message + '). Looked in: ' + tried.join(' · ') + ' and on PATH. Put cloudflared.exe in one of these places (see the header of this file).'); stop(1); });
  console.log('tunnel: ' + cfd);
  tun.on('exit', c => { console.log('tunnel stopped'); stop(c || 1); });
  let shown = false;
  const scan = b => {
    const m = String(b).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && !shown) {
      shown = true;
      console.log('\n  Send this to your friends:  ' + m[0] + '/coop');
      console.log('  (works while this window stays open; the address changes on every start)\n  stop: Ctrl+C\n');
    }
  };
  tun.stdout.on('data', scan); tun.stderr.on('data', scan);
})();
