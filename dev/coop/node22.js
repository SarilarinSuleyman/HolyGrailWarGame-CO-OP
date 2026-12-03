// wrangler 4는 Node 22.12 이상이 필요하다. 시스템 Node가 더 낮을 때 쓸 Node 22를 찾는다.
//   1) 환경 변수 COOP_NODE22 (node.exe 경로)  2) 지금 Node가 22.12 이상이면 그것
//   3) %LOCALAPPDATA%\cupnight-coop-tools\node-v22.*-win-x64\node.exe (README의 M2.1 설치 방법)
'use strict';
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const ok = v => { const [a, b] = v.replace(/^v/, '').split('.').map(Number); return a > 22 || (a === 22 && b >= 12); };
function node22() {
  const cand = [];
  if (process.env.COOP_NODE22) cand.push(process.env.COOP_NODE22);
  if (ok(process.versions.node)) return process.execPath;
  const tools = path.join(process.env.LOCALAPPDATA || '', 'cupnight-coop-tools');
  try { for (const d of fs.readdirSync(tools).filter(d => /^node-v22\./.test(d)).sort().reverse()) cand.push(path.join(tools, d, process.platform === 'win32' ? 'node.exe' : 'bin/node')); } catch (e) {}
  for (const c of cand) {
    try { const r = spawnSync(c, ['-v'], { encoding: 'utf8' }); if (r.status === 0 && ok(r.stdout.trim())) return c; } catch (e) {}
  }
  return null;
}
module.exports = { node22 };
