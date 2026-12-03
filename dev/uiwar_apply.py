"""11-25 영어권 문의 두 가지 — 전투 화면 (사용자 결정 11-25: 시안대로)
① 서번트 창이 길어 마스터 상태를 보려면 한참 내려야 한다
  - 성배전쟁 동안 위쪽 막대(이름 줄)에 마스터의 여섯 수치(마력 · 지식 · 정신 · 관계 · 건강 · 재산)를 고정
    PC: 작은 막대 + 숫자 / 폰(900px 이하): 이름 줄 아래 숫자 한 줄(30 미만은 붉게)
  - 폰 「상태」 탭 맨 위에 「서번트 · 일곱 조 · 마스터」 바로 가기
② 합이 끝난 뒤 전투 기록이 뭉쳐 보인다
  - 전투 창 「이번 전투」 칸을 합마다 한 칸으로: 머리 줄(몇 합 · 상대 · 양쪽 상태) → 선택마다 한 단(마스터 · 서번트 · 령주 표지 + 고른 것)
    → 그 뒤의 일(들여 쓴 줄기) → 판정 · 결과 칩. 마스터 단의 칩은 그 단 안에. 지난 합은 접고(누르면 펼침) 마지막 합만 펼친다
  - 선택 기록(q)에 g(선택지 묶음: master · seal …)를 남긴다. 마스터끼리의 승부 창은 mstep으로 표시
  - 왼쪽 생애 기록: 전투 선택 줄에 같은 표지, 고른 것 글씨를 키움
사용: python3 uiwar_apply.py <game.html>  (zh_apply · ru_apply 앞)"""
import os
sys_path_dir = os.path.dirname(os.path.abspath(__file__))
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'recapRounds' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:70], s.count(o))); return
    s = s.replace(o, n)

# --- 시뮬레이션: 선택 기록에 묶음(g) ---
rp("if(!d.input && !d.silent) log(d.qbody||d.body,'q',{title:d.title,pick:c.t});",
   "if(!d.input && !d.silent) log(d.qbody||d.body,'q',{title:d.title,pick:c.t,...((c.grp||d.mstep)?{g:c.grp||'master'}:{})});   // g: 전투 기록에서 마스터 · 령주 · 서번트 단을 가른다 (uiwar 11-25)")
rp("decide({title:`${pName(e)} · ${b.round}합`,body:`${e.mname}${J(e.mname,과)} 마주 섰다. 어떻게 맞설 것인가.`,war:true,battle:true,choices:[",
   "decide({mstep:true,title:`${pName(e)} · ${b.round}합`,body:`${e.mname}${J(e.mname,과)} 마주 섰다. 어떻게 맞설 것인가.`,war:true,battle:true,choices:[")
rp("decide({title:`${pName(e)} · ${b.round}합`,body:`${e.mname}${J(e.mname,이)} 서번트를 제쳐 두고 당신에게 다가온다.`,war:true,battle:true,choices:[",
   "decide({mstep:true,title:`${pName(e)} · ${b.round}합`,body:`${e.mname}${J(e.mname,이)} 서번트를 제쳐 두고 당신에게 다가온다.`,war:true,battle:true,choices:[")

rp("  function log(t,k='n',x){",
   "  function qTag(v){ for(let i=S.log.length-1,j=0;i>=0&&j<60;i--,j++){ if(S.log[i].k==='q'){ S.log[i].ea=v; return; } } }   // 상대가 고른 행동을 그 합의 선택 기록에 (uiwar 11-25)\n  function log(t,k='n',x){")
rp("b.eK=eK;", "b.eK=eK; qTag(enNP?'보구를 해방한다':({round:'정면으로 맞선다',magic:'마술로 공격한다',burst:'마력을 방출하며 공격한다'})[eK]||'');")
rp("ek=npcMDPick(e), my=MD[mine], en=MD[ek];", "ek=npcMDPick(e), my=MD[mine], en=MD[ek]; qTag(en.n);")

# --- ① 위쪽 막대의 마스터 수치 ---
rp('<span class="chip" id="gPhase">삶</span></div>',
   '<span class="chip" id="gPhase">삶</span><div class="mstrip hidden" id="mStrip" aria-label="마스터 상태"></div></div>')
rp('<div class="card"><h3>상태 <small id="circ"></small></h3>', '<div class="card" id="statCard"><h3>상태 <small id="circ"></small></h3>')
rp('<div class="card herocard hidden" id="servCard"></div>',
   '<div class="jumpbar hidden" id="jumpBar" role="group" aria-label="바로 가기"><button type="button" data-j="servCard">서번트</button><button type="button" data-j="pairsCard">일곱 조</button><button type="button" data-j="statCard">마스터</button></div>\n        <div class="card herocard hidden" id="servCard"></div>')
rp("  $('#stats').innerHTML=Object.entries(ST_LABEL).map(([k,l])=>bar(l,S.st[k],k)).join('')+bar('재산',S.wealth||0,'wealth');",
   "  $('#stats').innerHTML=Object.entries(ST_LABEL).map(([k,l])=>bar(l,S.st[k],k)).join('')+bar('재산',S.wealth||0,'wealth');\n  mStripRender(S,war); jbSync();")
rp("function bar(lb,v,cls){",
   """// 성배전쟁 동안 위쪽 막대에 마스터 수치 (uiwar 11-25): PC는 작은 막대, 폰은 숫자 한 줄
function mStripRender(S,war){ const el=$('#mStrip'), jb=$('#jumpBar'); if(!el) return; el.classList.toggle('hidden',!war); if(jb) jb.classList.toggle('hidden',!war); if(!war) return;
  const L=[...Object.entries(ST_LABEL).map(([k,l])=>[k,l,S.st[k]]),['wealth','재산',S.wealth||0]];
  const key=L.map(x=>Math.round(x[2])).join(','); if(el.dataset.k===key) return; el.dataset.k=key;
  el.innerHTML=L.map(([k,l,v])=>{ v=Math.round(v); return `<div class="ms${v<30?' lo':''}"><span class="ml">${l}</span><b class="mono">${v}</b><span class="track ${k}"><i style="width:${Math.max(0,Math.min(100,v))}%"></i></span></div>`; }).join(''); }
const jbOff=()=>(($('#game .bar')||{}).offsetHeight||0)+(($('#jumpBar')||{}).offsetHeight||0)+10;
$('#jumpBar')&&$('#jumpBar').addEventListener('click',ev=>{ const b=ev.target.closest('button[data-j]'); if(!b) return; const t=$('#'+b.dataset.j); if(!t||t.classList.contains('hidden')) return;
  window.scrollTo({top:t.getBoundingClientRect().top+window.scrollY-jbOff()+2,behavior:'smooth'}); });
// 바로 가기 띠는 위쪽 막대 바로 아래에 붙어 따라온다: 막대 높이를 --barh로 · 지금 보고 있는 칸에 불
function jbSync(){ const jb=$('#jumpBar'); if(!jb||jb.classList.contains('hidden')) return; const bar=$('#game .bar'); if(bar) document.documentElement.style.setProperty('--barh',bar.offsetHeight+'px');
  const y=jbOff(); let cur='servCard'; for(const id of ['servCard','pairsCard','statCard']){ const t=$('#'+id); if(t&&!t.classList.contains('hidden')&&t.getBoundingClientRect().top<=y+4) cur=id; }
  jb.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.j===cur)); }
window.addEventListener('scroll',()=>requestAnimationFrame(jbSync),{passive:true}); window.addEventListener('resize',jbSync);
function bar(lb,v,cls){""")

# --- ② 전투 기록: 합마다 한 칸 ---
rp("items=items.slice(-24); if(d.recap) items=d.recap.slice(-24);",
   "items=items.slice(d.battle?-80:-24); if(d.recap) items=d.recap.slice(-24);")
rp("""      items.forEach(e=>{ const el=document.createElement('div');
        if(e.k==='q'){ el.className='rl pk'; el.textContent='→ '+(e.pick||''); }""",
   """      if(d.battle&&items.some(e=>e.k==='q'&&/ · \\d+합$/.test(e.title||''))) recapRounds(rc,items); else
      items.forEach(e=>{ const el=document.createElement('div');
        if(e.k==='q'){ el.className='rl pk'; el.textContent='→ '+(e.pick||''); }""")
rp("// 직접 고르는 장면: 마지막 말은 자동으로 고르지 않는다.",
   """// 전투 창 「이번 전투」: 합마다 한 칸 → 선택마다 한 단(표지 + 고른 것) → 그 뒤의 일 → 판정 · 결과 (uiwar 11-25)
const RG_LAB={master:'마스터',eye:'마스터',arcana:'마스터',flee:'마스터',seal:'령주'};
function recapRounds(rc,items){
  const line=e=>{ const el=document.createElement('div'); el.className='rl '+(e.k||''); el.textContent=e.t; const fh=lineFace(e); if(fh) el.insertAdjacentHTML('afterbegin',fh); return el; };
  let rd=null, rno=null, step=null, res=null; const blocks=[];
  const close=()=>{ if(rd&&res&&res.childElementCount) rd.appendChild(res); };
  for(const e of items){
    if(e.k==='q'){ const m=(e.title||'').match(/^(.*) · (\\d+)합$/);
      if(m&&m[2]!==rno){ close(); rno=m[2]; rd=document.createElement('div'); rd.className='rrd'; blocks.push(rd);
        const h=document.createElement('button'); h.type='button'; h.className='rrh';
        const b=document.createElement('b'); b.textContent=e.title;   // 「어새신 · 2합」 그대로 (번역 틀이 제목 꼴로 있다)
        const st=document.createElement('span'); st.className='st'; const tl=String(e.t||'').split(/[.。]\\s+/).pop(); st.textContent=tl.length<=48&&/ · /.test(tl)?tl:'';
        h.append(b,st); const me=rd; h.onclick=()=>me.classList.toggle('shut');   /* 11-26: 그 합의 칸을 (예전엔 마지막 칸만 접히고 펴졌다) */ rd.appendChild(h); rc.appendChild(rd);
        res=document.createElement('div'); res.className='rres'; }
      if(!m&&!rd){ const el=document.createElement('div'); el.className='rl pk'; el.textContent='→ '+(e.pick||''); rc.appendChild(el); step=null; continue; }
      const g=RG_LAB[e.g]?e.g:''; step=document.createElement('div'); step.className='rstep'+(g==='seal'?' sl':g?' m':'');
      const a=document.createElement('div'); a.className='ract'; const k=document.createElement('span'); k.className='k'; k.textContent=RG_LAB[g]||'서번트';
      const v=document.createElement('span'); v.className='v'; v.textContent=e.pick||''; a.append(k,v);
      if(e.ea){ const vs=document.createElement('span'); vs.className='vs'; vs.textContent='↔'; const ek=document.createElement('span'); ek.className='k en'; ek.textContent='상대'; const ev=document.createElement('span'); ev.className='ev'; ev.textContent=e.ea; a.append(vs,ek,ev); }
      step.appendChild(a);
      step._f=document.createElement('div'); step._f.className='rflow'; step.appendChild(step._f); rd.appendChild(step); continue; }
    if(e.k==='delta'||e.k==='check'){ const row=document.createElement('div'); row.className='rrow'; const box=chipBox(e);
      if(step&&step.classList.contains('m')){ row.appendChild(box); step.appendChild(row); }
      else if(rd){ const lab=document.createElement('span'); lab.className='rlab'; lab.textContent=e.k==='check'?'판정':'결과'; row.append(lab,box); res.appendChild(row); }
      else { row.appendChild(box); rc.appendChild(row); } continue; }
    const el=line(e); if(step) step._f.appendChild(el); else (rd||rc).appendChild(el);
  }
  close(); blocks.slice(0,-1).forEach(b=>b.classList.add('shut'));
}
// 직접 고르는 장면: 마지막 말은 자동으로 고르지 않는다.""")

# --- 왼쪽 생애 기록: 전투 선택 줄의 표지 ---
rp("""const pk=document.createElement('span');pk.className='pk';pk.textContent=e.pick||'';
    b.append(qt,qb,pk); group=b; groupKey=key;""",
   """const pk=document.createElement('span');pk.className='pk';pk.textContent=e.pick||'';
    if(/ · \\d+합$/.test(e.title||'')){ const kg=document.createElement('span'); kg.className='kg'+(e.g==='seal'?' sl':RG_LAB[e.g]?' m':''); kg.textContent=RG_LAB[e.g]||'서번트'; pk.classList.add('bt'); pk.prepend(kg); feedQ={e,pk}; feedEa(); }
    b.append(qt,qb,pk); group=b; groupKey=key;""")

rp("function addEntry(e){",
   """// 상대가 고른 행동(ea)은 선택 기록이 찍힌 뒤에 붙는다: 다음 줄이 들어올 때 그 선택 줄 옆에 단다 (uiwar 11-25)
let feedQ=null; function feedEa(){ const q=feedQ; if(!q||!q.e.ea||q.done) return; q.done=1; const vs=document.createElement('span'); vs.className='vs'; vs.textContent='↔'; const k=document.createElement('span'); k.className='kg en'; k.textContent='상대'; const ev=document.createElement('span'); ev.className='ev'; ev.textContent=q.e.ea; q.pk.append(vs,k,ev); }
function addEntry(e){ feedEa();""")

# --- 스타일 ---
CSS = r"""
/* uiwar 11-25: 위쪽 막대의 마스터 수치 · 폰 바로 가기 · 전투 기록 합 칸 */
#game.war .who{flex-wrap:wrap;row-gap:4px}
.mstrip{display:flex;align-items:center;gap:14px;flex:1 1 100%;margin:2px 0 0}
.mstrip .ms{display:grid;grid-template-columns:auto auto;align-items:baseline;column-gap:5px;row-gap:3px;min-width:54px}
.mstrip .ml{font-size:11px;color:var(--dim);letter-spacing:.02em}
.mstrip b{font-size:12px;font-weight:500;color:var(--text);text-align:right}
.mstrip .ms.lo b{color:#e58b93}
.mstrip .track{grid-column:1/-1;height:3px;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden;display:block}
.mstrip .track i{display:block;height:100%}
.mstrip .track.lore i{background:#c9b37a}.mstrip .track.will i{background:#c9a35a}.mstrip .track.bond i{background:#c58aa0}
.jumpbar{display:none}
@media (max-width:900px){
  .mstrip{flex:1 1 100%;margin:2px 0 0;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:2px;padding:4px 4px;border:1px solid rgba(196,164,104,.25);border-radius:4px;background:rgba(6,8,16,.55)}
  .mstrip.hidden{display:none}
  .mstrip .ms{grid-template-columns:1fr;justify-items:center;min-width:0;row-gap:0}
  .mstrip .ml{font-size:10px}.mstrip b{font-size:12px;text-align:center}
  .mstrip .track{display:none}
  .jumpbar{display:flex;gap:6px;margin:0 0 10px;padding:8px 0;position:sticky;top:var(--barh,104px);z-index:15;background:linear-gradient(180deg,rgba(9,12,24,.97),rgba(9,12,24,.9));border-bottom:1px solid rgba(196,164,104,.18);backdrop-filter:blur(6px)}.jumpbar.hidden{display:none}
  .jumpbar button{flex:1;padding:6px 0;border:1px solid var(--line);border-radius:999px;background:rgba(6,8,16,.6);color:var(--dim);font-size:12.5px}
  .jumpbar button.on{color:#0b0e1a;background:var(--gold);border-color:var(--gold);font-weight:600}
}
#dlg .recent .rrd{border:1px solid rgba(196,164,104,.2);border-left:3px solid var(--gold);border-radius:4px;background:linear-gradient(180deg,rgba(224,178,92,.05),transparent 50%);margin:4px 0 6px}
#dlg .recent .rrh{display:flex;align-items:baseline;gap:8px;width:100%;padding:6px 10px;background:none;border:0;border-bottom:1px solid rgba(196,164,104,.16);color:var(--dim);font:500 12px var(--f-ui);text-align:left;cursor:pointer}
#dlg .recent .rrh b{font-family:var(--f-story);font-size:14px;color:var(--gold2)}
#dlg .recent .rrh .st{margin-left:auto;font-size:11.5px;text-align:right}
#dlg .recent .rrh::after{content:'▾';font-size:10px;color:var(--faint);margin-left:4px}
#dlg .recent .rrd.shut .rrh{border-bottom:0}#dlg .recent .rrd.shut .rrh::after{content:'▸'}
#dlg .recent .rrd.shut>:not(.rrh){display:none}
#dlg .recent .rstep{padding:7px 10px 3px}
#dlg .recent .rstep+.rstep{border-top:1px solid rgba(196,164,104,.1)}
#dlg .recent .ract{display:flex;align-items:baseline;gap:8px}
#dlg .recent .ract .k,#feed .pk .kg{flex:none;font:600 10.5px var(--f-ui);letter-spacing:.06em;color:#0b0e1a;background:var(--gold);padding:0 6px;border-radius:2px}
#dlg .recent .rstep.m .ract .k,#feed .pk .kg.m{background:#8fa3e8}
#dlg .recent .rstep.sl .ract .k,#feed .pk .kg.sl{background:#e07a85}
#dlg .recent .ract .v{font:700 15px var(--f-story);color:var(--gold2)}
#dlg .recent .ract{flex-wrap:wrap;row-gap:3px}
#dlg .recent .ract .vs{color:var(--faint);font-size:12px;margin:0 2px}
#dlg .recent .ract .k.en{background:#d9707a}
#dlg .recent .ract .ev{font:600 14px var(--f-story);color:#f0b8bd}
#dlg .recent .rflow{margin:4px 0 4px 5px;padding-left:11px;border-left:1px solid rgba(224,178,92,.25);display:grid;gap:2px}
#dlg .recent .rflow:empty{display:none}
#dlg .recent .rstep>.rrow{margin:3px 0 2px 5px}
#dlg .recent .rres{display:grid;gap:4px;padding:6px 10px 8px;border-top:1px dashed rgba(196,164,104,.22)}
#dlg .recent .rrow{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;gap:8px}
#dlg .recent .rstep>.rrow{grid-template-columns:minmax(0,1fr)}
#dlg .recent .rrow .delta{margin-top:0}
#dlg .recent .rlab{min-width:30px;padding-top:3px;font:600 11.5px var(--f-ui);color:var(--dim);text-align:right}
#feed .entry.q .pk.bt{display:flex;align-items:baseline;gap:7px;font-size:15px;font-weight:600}
#feed .entry.q .pk.bt::before{content:none}
#feed .entry.q .pk.bt{flex-wrap:wrap;row-gap:3px}#feed .pk .vs{color:var(--faint);font-size:12px;font-weight:400}#feed .pk .kg.en{background:#d9707a}#feed .pk .ev{color:#f0b8bd;font-weight:600}
@media (max-width:900px){#dlg .recent .ract .vs,#feed .pk .vs{flex-basis:100%;height:0;overflow:hidden;margin:0;font-size:0}}
@media (max-width:900px){#dlg .recent .rflow{margin-left:3px;padding-left:8px}#dlg .recent .rrh .st{display:none}#dlg .recent .ract .v{font-size:14.5px}}
"""
i = s.index('</style>')
s = s[:i] + CSS + s[i:]
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
sys.path.insert(0, sys_path_dir)
import i18n
s, nd, nt = i18n.add(s, [('상대', 'Enemy', '相手')], [])
open(P, 'w', encoding='utf-8').write(s)
print('uiwar 적용')
