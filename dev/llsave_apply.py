"""11-24: 「이 삶의 기록」 창에서 기록 전체를 텍스트 파일로 저장
- 기록 창 아래 「텍스트로 저장」(닫기 옆). PC는 .txt 파일로 받고, 폰은 공유 창(파일 · 메모 · 메신저)으로.
- 내용: 맨 위에 「기록 복사」와 같은 요약, 그 아래 「삶 · 성배전쟁 · 이후」 구분과 기록 창에 보이는 줄 그대로(때 · 본문 · 선택 · 판정 · 변화).
  화면에 옮겨진 글을 그대로 읽으므로 고른 언어로 나온다(직접 쓴 소원 · 마지막 말은 쓴 그대로).
사용: python3 llsave_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'llSaveTxt' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

rp('<div class="choices" style="margin-top:12px"><button class="choice" id="llClose" type="button"><span class="ct">닫기</span></button></div></div>`;',
   '<div class="choices ll-foot" style="margin-top:12px"><button class="choice" id="llSave" type="button"><span class="ct">텍스트로 저장</span></button><button class="choice" id="llClose" type="button"><span class="ct">닫기</span></button></div></div>`;')
rp("  box.querySelector('#llClose').onclick=closeLifeLog; box.addEventListener('click',ev=>{ if(ev.target===box) closeLifeLog(); });",
   "  box.querySelector('#llClose').onclick=closeLifeLog; box.querySelector('#llSave').onclick=()=>llSaveTxt(f,r); box.addEventListener('click',ev=>{ if(ev.target===box) closeLifeLog(); });")
FN = r"""
// 11-24: 기록 창에 보이는 그대로(옮겨진 글) 텍스트로 뽑는다
function llTxtOf(f,r){ const out=[]; try{ if(r) out.push(shareText(r)); }catch(_){}
  const chips=b=>[...b.querySelectorAll('.delta')].map(d=>[...d.children].map(c=>{ const t=c.textContent.trim(); if(c.classList.contains('grp')) return `[${t}]`;
    return d.classList.contains('chk')?({ok:'✓ ',ng:'✗ ',aff:'◆ '}[c.className]||'= ')+t:t; }).join(' · ')).filter(Boolean);
  for(const el of f.children){
    if(el.classList.contains('ll-sec')){ out.push('',`■ ${el.textContent.trim()}`,''); continue; }
    const t=(el.querySelector('.t')||{}).textContent||'', b=el.querySelector('.b'); if(!b) continue; let body;
    if(el.classList.contains('q')){ const g=k=>((b.querySelector(k)||{}).textContent||'').trim(), qt=g('.qt'), qb=g('.qb'), pk=g('.pk'); body=(qt&&qt!==t.trim()?`[${qt}] `:'')+qb+(pk?` → ${pk}`:''); }
    else { const c=b.cloneNode(true); c.querySelectorAll('.delta,.ln-pf,img,svg').forEach(x=>x.remove()); body=c.textContent.replace(/\s+/g,' ').trim(); }
    out.push(`${t.trim()}\t${body}`); chips(b).forEach(x=>out.push(`\t  (${x})`)); }
  return out.join('\n').replace(/\n{3,}/g,'\n\n')+'\n'; }
async function llSaveTxt(f,r){ const txt='﻿'+llTxtOf(f,r).replace(/\n/g,'\r\n');
  const nm=`cupnight_${(r&&r.born)||''}-${(r&&r.died)||''}_${((r&&r.ts)||Date.now()).toString(36).slice(-4)}.txt`;
  const blob=new Blob([txt],{type:'text/plain;charset=utf-8'}), fl=new File([blob],nm,{type:'text/plain'});
  if(navigator.canShare&&navigator.canShare({files:[fl]})&&matchMedia('(pointer:coarse)').matches){ try{ await navigator.share({files:[fl]}); return; }catch(e){ if(e&&e.name==='AbortError') return; } }
  const u=URL.createObjectURL(blob), a=document.createElement('a'); a.href=u; a.download=nm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),4000); toast('텍스트 파일로 저장했습니다'); }
"""
rp("function closeLifeLog(){", FN.lstrip('\n') + "function closeLifeLog(){")
rp("</head>", "<style>/* 11-24 기록 텍스트 저장 */#lifeLog .ll-foot{display:flex;gap:8px}#lifeLog .ll-foot .choice{flex:1;justify-content:center;text-align:center}</style></head>")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('텍스트로 저장', 'Save as text', 'テキストで保存'),
    ('텍스트 파일로 저장했습니다', 'Saved as a text file', 'テキストファイルとして保存しました'),
]
s, nd, nt = i18n.add(s, DICT, [])
open(P, 'w', encoding='utf-8').write(s)
print('llsave 적용', nd, nt)
