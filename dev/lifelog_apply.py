"""11-24: 결과 화면에서 「이 삶의 기록」을 처음부터 끝까지 다시 본다
- 게임 기록(S.log)은 세이브 크기 때문에 500줄까지만 남는다. 전체 기록을 메모리에 따로 모으고(LOGALL),
  이어하기 저장과 함께(30줄마다) · 생이 끝날 때 이 기기에만 한 칸 남긴다(cupnight.lifelog.v1, 동기화 안 함). 새 생이 저장되면 덮어쓴다.
  껐다 켜도 「지난 생」 맨 위(방금 끝난 생) 결과 화면에서 다시 볼 수 있고, 이어하기로 돌아오면 이어서 모은다.
- 결과 화면: 「다시 태어나기」를 빼고 「이 삶의 기록 보기」를 가장 앞 · 강조 단추로(지난 생 목록에서 연 결과 화면에는 없음 → 「처음으로」를 강조)
- 기록 창: 게임 생애 기록과 같은 칸, 옛날 → 최근 순, 「삶 · 성배전쟁 · 이후」로 바로 이동
사용: python3 lifelog_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'LOGALL' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

# ① 엔진: 전체 기록을 메모리에만 (세이브 · 동기화에는 들어가지 않는다)
rp("S.log.push(e);if(S.log.length>500)S.log.shift();H.log(e);}",
   "S.log.push(e);logKeep(e);if(S.log.length>500)S.log.shift();H.log(e);}")
rp("for(const e of b){ S.log.push(e); H.log(e); } }",
   "for(const e of b){ S.log.push(e); logKeep(e); H.log(e); } }")
rp("  function flushBuf(head){",
   "  // 11-24: 이 생의 전체 기록(메모리에만). 다른 생(S)으로 바뀌면 그 생의 남은 기록부터 다시 모은다\n"
   "  let LOGALL=null, LOGALL_S=null;\n"
   "  function logKeep(e){ if(LOGALL_S!==S){ LOGALL_S=S; LOGALL=(S.log||[]).filter(x=>x!==e); } LOGALL.push(e); }\n"
   "  function flushBuf(head){")
rp("alName:id=>alName(id),", "alName:id=>alName(id), logAll:()=>!S?[]:LOGALL_S===S&&LOGALL?LOGALL:(S.log||[]), logSeed:a=>{ if(S&&Array.isArray(a)){ LOGALL_S=S; LOGALL=a.slice(); } },")

# ② 결과 화면 단추
rp('<div class="actions"><button class="btn primary" id="againBtn">다시 태어나기</button><button class="btn" id="copyBtn">기록 복사</button><button class="btn" id="capBtn">캡처하기</button><button class="btn" id="homeBtn">처음으로</button></div>',
   '<div class="actions">${LL?\'<button class="btn primary" id="lifeLogBtn">이 삶의 기록 보기</button>\':\'\'}<button class="btn" id="copyBtn">기록 복사</button><button class="btn" id="capBtn">캡처하기</button><button class="btn${LL?\'\':\' primary\'}" id="homeBtn">처음으로</button>${LL?\'<p class="ll-hint">새 생을 시작하면 이 기록은 사라진다</p>\':\'\'}</div>')
rp("  $('#againBtn').onclick=birth;", "  if($('#lifeLogBtn')) $('#lifeLogBtn').onclick=()=>openLifeLog(LL,r&&r.name,r);")

# ③ 기록 창
UI = r"""
// 11-24: 결과 화면 · 이 삶의 기록
// 지금 하는 생 · 방금 끝난 생 하나의 전체 기록을 이 기기에만 남긴다(동기화하지 않음). 새 생이 저장되면 덮어쓴다
const K_LIFELOG='cupnight.lifelog.v1'; let llLastN=0;
function lifeLogSave(force,done){ try{ const S=Sim.S; if(!S||!Sim.logAll) return; const L=Sim.logAll(); if(!L.length) return; if(!force&&L.length-llLastN<30) return; llLastN=L.length;
  const sid=saveSid(S), o=store.get(K_LIFELOG); store.set(K_LIFELOG,{sid,done:!!done||!!(o&&o.sid===sid&&o.done),L}); }catch(e){} }
function lifeLogRestore(){ try{ const o=store.get(K_LIFELOG), S=Sim.S; llLastN=0; if(!o||!S||o.sid!==saveSid(S)||!Array.isArray(o.L)) return; const last=S.log[S.log.length-1]; if(!last) return;
  const key=e=>e&&`${e.t}|${e.a}|${e.n||0}|${e.k}`; let i=-1; for(let j=o.L.length-1;j>=0;j--){ if(key(o.L[j])===key(last)){ i=j; break; } } if(i<0) return; Sim.logSeed(o.L.slice(0,i+1)); llLastN=i+1; }catch(e){} }
function lifeLogFor(r,fromHistory){ if(!fromHistory&&Sim.S&&Sim.S.dead&&Sim.logAll&&Sim.logAll().length) return Sim.logAll();
  const o=store.get(K_LIFELOG); return o&&o.done&&r&&o.sid===`${r.seed}|${r.name}`&&Array.isArray(o.L)&&o.L.length?o.L:null; }
document.addEventListener('visibilitychange',()=>{ if(document.hidden&&Sim.S&&!Sim.S.dead) lifeLogSave(true); });
function openLifeLog(L,nm,r){ if(!L||!L.length) return; closeLifeLog();
  // 마지막 말은 결과(r)에만 있다 → 기록 맨 끝에 한 줄로(마지막 줄과 같은 때 · 같은 칸)
  if(r&&r.last){ const z=L[L.length-1]; L=L.concat([{y:z.y,a:z.a,n:z.n,tod:z.tod,kd:z.kd,k:'voice',lastW:1,t:r.lastTo?`${r.lastTo}에게 남긴 마지막 말: “${r.last}”`:`마지막 말: “${r.last}”`}]); }
  const fW=L.findIndex(e=>e.tod&&!e.lastW), lW=fW<0?-1:L.length-1-[...L].reverse().findIndex(e=>e.tod&&!e.lastW);
  const ph=i=>L[i].lastW&&i>0?ph(i-1):fW<0||i<fW?'life':i<=lW?'war':'epi', PN={life:'삶',war:'성배전쟁',epi:'이후'};
  const has=new Set(L.map((e,i)=>ph(i)));
  const box=document.createElement('div'); box.className='dlg'; box.id='lifeLog'; box.setAttribute('role','dialog'); box.setAttribute('aria-modal','true');
  box.innerHTML=`<div class="sheet info ll-sheet"><h2>이 삶의 기록</h2><div class="ll-n"><span>${L.filter(e=>e.k!=='check'&&e.k!=='delta').length}줄</span> · <span>${esc(nm||'')}</span></div><div class="ll-tabs">${['life','war','epi'].filter(k=>has.has(k)).map((k,i)=>`<button type="button" data-p="${k}" class="${i?'':'on'}">${PN[k]}</button>`).join('')}</div><div class="ll-body"><div class="feed"><div id="llFeed"></div></div></div><div class="choices" style="margin-top:12px"><button class="choice" id="llClose" type="button"><span class="ct">닫기</span></button></div></div>`;
  document.body.appendChild(box);
  const f=box.querySelector('#llFeed'); let cur=null, last=null, frag=document.createDocumentFragment();
  L.forEach((e,i)=>{ const P=ph(i);
    if(e.k==='check'||e.k==='delta'){ const host=last&&last.querySelector('.b'); if(host) host.appendChild(chipBox(e)); return; }
    if(P!==cur){ cur=P; const h=document.createElement('div'); h.className='ll-sec'; h.dataset.p=P; h.textContent=PN[P]; frag.appendChild(h); }
    const d=document.createElement('div'); d.className='entry '+e.k; d.innerHTML='<span class="t mono"></span><span class="b"></span>';
    d.querySelector('.t').textContent=e.kd?`진심${e.kd}${e.tod?' '+e.tod:''}`:e.n?`${e.n}일${e.tod?' '+e.tod:''}`:`${e.a}세`;
    const b=d.querySelector('.b');
    if(e.k==='q'){ const qt=document.createElement('span');qt.className='qt';qt.textContent=e.title||''; const qb=document.createElement('span');qb.className='qb';qb.textContent=e.t; const pk=document.createElement('span');pk.className='pk';pk.textContent=e.pick||''; b.append(qt,qb,pk); }
    else { userLine(b,e.t); const fh=lineFace(e); if(fh) b.insertAdjacentHTML('afterbegin',fh); }
    frag.appendChild(d); last=d; });
  f.appendChild(frag);
  const body=box.querySelector('.ll-body');
  box.querySelectorAll('.ll-tabs button').forEach(bt=>bt.onclick=()=>{ const h=f.querySelector(`.ll-sec[data-p="${bt.dataset.p}"]`); if(h) body.scrollTop=h.offsetTop-body.offsetTop; box.querySelectorAll('.ll-tabs button').forEach(x=>x.classList.toggle('on',x===bt)); });
  body.addEventListener('scroll',()=>{ let on=null; f.querySelectorAll('.ll-sec').forEach(h=>{ if(h.offsetTop-body.offsetTop<=body.scrollTop+8) on=h.dataset.p; }); if(on) box.querySelectorAll('.ll-tabs button').forEach(x=>x.classList.toggle('on',x.dataset.p===on)); },{passive:true});
  box.querySelector('#llClose').onclick=closeLifeLog; box.addEventListener('click',ev=>{ if(ev.target===box) closeLifeLog(); });
  setTimeout(()=>{ try{ box.querySelector('#llClose').focus({preventScroll:true}); }catch(_){} },0); }
// 직접 쓴 말이 든 줄(소원 · 남긴 생각 · 마지막 말): 앞말만 옮기고, 쓴 말은 그대로 둔다(한글로 쓴 말 때문에 줄 전체가 안 옮겨지던 것)
const USER_LINE=/^(당신의 소원|그날 말한 소원|남긴 생각|마지막 말|[^:“”]{1,40}에게 남긴 마지막 말): “([\s\S]*)”$/;
function userLine(el,t){ const m=USER_LINE.exec(t||''); if(!m){ el.textContent=t; return; } const cj=/^(ja|zhs|zht)$/.test(LANG);
  el.textContent=''; el.append(document.createTextNode(m[1]+':'+(cj?'':' '))); const q=document.createElement('span'); q.setAttribute('data-notr',''); q.textContent=(LANG==='ja'||LANG==='zht'?'「'+m[2]+'」':'“'+m[2]+'”'); el.append(q); }
function closeLifeLog(){ const o=document.getElementById('lifeLog'); if(o) o.remove(); }
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&document.getElementById('lifeLog')){ e.stopPropagation(); closeLifeLog(); } },true);
"""
rp("function showEnding(r,fromHistory){", UI + "function showEnding(r,fromHistory){ closeLifeLog(); const LL=lifeLogFor(r,fromHistory);")
# 저장 시점: 이어하기 저장과 함께(30줄마다) · 생이 끝날 때 · 이어하기로 돌아올 때 되살림
rp("if(sv){ store.set(K_SAVE,sv); saveMark(sv); syncSoon(", "if(sv){ store.set(K_SAVE,sv); saveMark(sv); lifeLogSave(false); syncSoon(")
rp("if(sv){ store.set(K_SAVE,sv); saveMark(sv); } cancelAnimationFrame(raf);", "if(sv){ store.set(K_SAVE,sv); saveMark(sv); lifeLogSave(true); } cancelAnimationFrame(raf);")
rp("store.set(K_HIST,h.slice(0,HIST_MAX)); gsSend(r);", "store.set(K_HIST,h.slice(0,HIST_MAX)); lifeLogSave(true,true); gsSend(r);")
rp("Sim.load(d); ghLoad(); enterGame(false);", "Sim.load(d); lifeLogRestore(); ghLoad(); enterGame(false);")
rp("if(data&&data.save){ Sim.load(data.save); enterGame(false);", "if(data&&data.save){ Sim.load(data.save); lifeLogRestore(); enterGame(false);")
rp("sub.className='sub '+e.k; sub.textContent=e.t;", "sub.className='sub '+e.k; userLine(sub,e.t);")
rp("  } else { b.textContent=e.t; { const fh=lineFace(e);", "  } else { userLine(b,e.t); { const fh=lineFace(e);")
rp("</head>", "<style>/* 11-24 이 삶의 기록 */#lifeLog{z-index:70}#lifeLog .ll-sheet{max-height:88vh;display:flex;flex-direction:column}#lifeLog .ll-n{font-size:12.5px;opacity:.75}#lifeLog .ll-tabs{display:flex;gap:6px;margin:10px 0 8px}#lifeLog .ll-tabs button{flex:1;padding:7px 0;border:1px solid rgba(196,164,104,.35);border-radius:6px;background:transparent;color:#cdbf9c;font:inherit;font-size:13px;cursor:pointer}#lifeLog .ll-tabs button.on{background:rgba(196,164,104,.18);color:#f2e2b4}#lifeLog .ll-body{overflow:auto;flex:1;min-height:0;overscroll-behavior:contain}#lifeLog .ll-sec{margin:14px 0 6px;font-size:12px;letter-spacing:.12em;color:#c9ad72}#ending .actions .ll-hint{flex-basis:100%;width:100%;margin:6px 0 0;text-align:center;font-size:12px;opacity:.7}</style></head>")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('이 삶의 기록 보기', 'View this life’s record', 'この人生の記録を見る'),
    ('이 삶의 기록', 'Record of this life', 'この人生の記録'),
    ('새 생을 시작하면 이 기록은 사라진다', 'This record disappears once you start a new life', '新しい人生を始めるとこの記録は消える'),
    ('당신의 소원:', 'Your wish:', 'あなたの願い：'), ('그날 말한 소원:', 'The wish you spoke that day:', 'あの日口にした願い：'),
    ('남긴 생각:', 'Last thought:', '残した思い：'), ('마지막 말:', 'Last words:', '最後の言葉：'),
    ('삶', 'Life', '人生'), ('성배전쟁', 'Holy Grail War', '聖杯戦争'), ('이후', 'Afterward', 'その後'),
]
TPL = [('{0}줄', '{0} lines', '{0}行'),
       ('{0}에게 남긴 마지막 말:', 'Last words to {0}:', '{0}へ遺した最後の言葉：')]
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('lifelog 적용', nd, nt)
