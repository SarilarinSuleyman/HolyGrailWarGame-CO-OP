// Builds the server allow list (src/known.js) from game data.
// When servants · achievements · origins · cities are added, rerun this script so the server accepts the new values.
// Some achievements (Mystic Eyes etc.) are created when the game runs, so the game is opened in a headless browser and read directly from Sim (requires Playwright).
//   node tools/known.js          → rewrites src/known.js
//   node tools/known.js --check  → reports values missing from the current src/known.js and exits with failure (1)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  await p.goto('file://' + path.join(root, 'public/index.html'));
  await p.waitForFunction(() => typeof Sim === 'object' && Sim.HEROES && Sim.ACH);
  const known = await p.evaluate(() => ({
    heroes: Object.fromEntries(Sim.HEROES.map(h => [h.id, h.cls])),
    ach: Sim.ACH.map(a => a.id),
    origins: Sim.ORIGINS.map(o => o.id).sort(),
  }));
  await b.close();
  // Cities are read from the in-game city list (the name n sent to the server)
  const src = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
  const m = /\n([ \t]*)const CITIES\s*=\s*\[/.exec(src);
  const end = src.indexOf(`\n${m[1]}];`, m.index + m[0].length);
  known.cities = [...src.slice(m.index, end).matchAll(/\{n:'([^']+)'/g)].map(x => x[1]);
  for (const [k, v] of Object.entries(known)) if (!Object.keys(v).length) throw new Error(`${k} 목록이 비었습니다`);

  const out = path.join(root, 'src/known.js');
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    const old = cur ? JSON.parse(cur.slice(cur.indexOf('{'), cur.lastIndexOf('}') + 1)) : { heroes: {}, ach: [], origins: [], cities: [] };
    const miss = {
      heroes: Object.keys(known.heroes).filter(h => old.heroes[h] !== known.heroes[h]),
      ach: known.ach.filter(a => !old.ach.includes(a)),
      origins: known.origins.filter(o => !old.origins.includes(o)),
      cities: known.cities.filter(c => !old.cities.includes(c)),
    };
    if (Object.values(miss).some(v => v.length)) { console.error('src/known.js에 빠진 값:', JSON.stringify(miss)); console.error('node tools/known.js 로 다시 만드세요.'); process.exit(1); }
    console.log('src/known.js가 게임 데이터와 맞습니다.');
  } else {
    fs.writeFileSync(out, `// tools/known.js가 게임 데이터에서 자동으로 만든 파일입니다. 직접 고치지 마세요.\nexport const KNOWN = ${JSON.stringify(known)};\n`);
    console.log(`src/known.js: 서번트 ${Object.keys(known.heroes).length} · 업적 ${known.ach.length} · 출신 ${known.origins.length} · 도시 ${known.cities.length}`);
  }
})().catch(e => { console.error(e.message || e); process.exit(1); });
