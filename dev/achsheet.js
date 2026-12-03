// 업적 목록 → 구글 시트 「이벤트 모음」의 「업적 목록」 탭 (11-25)
// node dev/achsheet.js <game.html>          : 시트에 넣을 행을 dev/ach_sheet.json에 쓴다 (시트를 갱신한 뒤 커밋)
// node dev/achsheet.js <game.html> --check  : 지금 업적이 dev/ach_sheet.json(마지막으로 시트에 넣은 것)과 다르면 알린다 (build.sh 끝)
const fs=require('fs'),vm=require('vm'),path=require('path');
const [P,flag]=process.argv.slice(2); const src=fs.readFileSync(P,'utf8');
const a=src.indexOf('<script id="sim">')+17,b=src.indexOf('</script>',a);
const ctx={console};ctx.globalThis=ctx;ctx.window=ctx;vm.createContext(ctx);vm.runInContext(src.slice(a,b)+';globalThis.Sim=Sim;',ctx);
const A=ctx.Sim.ACH, cats=[...new Set(A.map(x=>x.cat))];
const rows=[]; let n=0;
for(const c of cats) for(const x of A.filter(y=>y.cat===c)) rows.push([++n,x.id,c,x.n,x.d,x.h?'숨김':'',x.meta?'여러 생에 걸쳐':'']);
const OUT=path.join(__dirname,'ach_sheet.json');
if(flag==='--check'){
  let old=[]; try{ old=JSON.parse(fs.readFileSync(OUT,'utf8')); }catch(e){}
  const key=r=>r.slice(1).join('\t'), o=new Set(old.map(key)), nw=new Set(rows.map(key));
  const add=rows.filter(r=>!o.has(key(r))), gone=old.filter(r=>!nw.has(key(r)));
  if(add.length||gone.length) console.log(`업적 시트 갱신 필요: 바뀐/새 ${add.length} · 빠진 ${gone.length} (node dev/achsheet.js build/game.html 뒤 시트 「업적 목록」 탭에 반영) — ${add.slice(0,5).map(r=>r[1]).join(', ')}`);
  else console.log('업적 시트: 그대로 ('+rows.length+'개)');
} else { fs.writeFileSync(OUT,JSON.stringify(rows,null,0).replace(/\],\[/g,'],\n[')); console.log('업적',rows.length,'· 분류',cats.join(' / ')); }
