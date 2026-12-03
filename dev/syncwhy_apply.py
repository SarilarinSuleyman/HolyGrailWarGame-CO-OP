"""11-25: 기기 맞추기 요청이 왜 나갔는지 주소에 붙여 센다 (사용자 결정: 재서 확인한 뒤 고친다)
- 받기 · 올리기 주소 뒤에 ?why=… — 서버는 주소의 경로만 보므로 서버 코드는 그대로다. 관찰 가능성 로그에서 why=timer 등으로 검색해 센다.
  why: timer(게임 중 5분) · check(게임 중 1분 확인) · hide(화면 내림) · show(화면 다시 켬) · end(생이 끝남) · lobby(첫 화면) · cont(이어하기)
       claim(이 기기가 삶을 이어 감) · pick(기록 고르기) · manual(지금 맞추기) · link(연결) · devs(기기 목록) · leave(연결 끊기) · again(맞추는 사이 또 바뀜)
- 올리기에는 so=1(이어하기 저장만 바뀜) · kb(올린 크기, KB)도 붙인다
사용: python3 syncwhy_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'why=' in s and "sapi(path,body,keep,q)" in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)
rp("async function sapi(path,body,keep){", "async function sapi(path,body,keep,q){")
rp("fetch('/api/sync/'+path,{", "fetch('/api/sync/'+path+(q?'?'+q:''),{")
rp("const r=await sapi('pull',{...sk(st),have:st.ver});", "const r=await sapi('pull',{...sk(st),have:st.ver},false,'why='+(o.why||'etc'));")
rp("const pu=await sapi('push',{...sk(st),base:ver,z},o.keep&&z.length<60000);",
   "const pu=await sapi('push',{...sk(st),base:ver,z},o.keep&&z.length<60000,'why='+(o.why||'etc')+'&so='+(S({...cur,save:null})===S({...(base||{}),save:null})?1:0)+'&kb='+Math.ceil(z.length/1024));")
W = [("Promise.race([syncRun({})", "Promise.race([syncRun({why:'cont'})"),
     ("scnSync(); if(syncSt()) syncRun({})", "scnSync(); if(syncSt()) syncRun({why:'lobby'})"),
     ("if(SY_AGAIN){ SY_AGAIN=false; setTimeout(()=>syncRun({})", "if(SY_AGAIN){ SY_AGAIN=false; setTimeout(()=>syncRun({why:'again'})"),
     ("SY_TIMER=setTimeout(()=>syncRun({})", "SY_TIMER=setTimeout(()=>syncRun({why:'timer'})"),
     ("syncRun({pushOnly:true,keep:true})", "syncRun({pushOnly:true,keep:true,why:'hide'})"),
     ("if(!document.hidden&&syncSt()&&inGame()) syncRun({})", "if(!document.hidden&&syncSt()&&inGame()) syncRun({why:'show'})"),
     ("syncRun({check:true})", "syncRun({check:true,why:'check'})"),
     ("tok:PLAY_TOK}); if(syncSt()) syncRun({})", "tok:PLAY_TOK}); if(syncSt()) syncRun({why:'claim'})"),
     ("closeInfo(); syncRun({}); done();", "closeInfo(); syncRun({why:'pick'}); done();"),
     ("SYUI.manual=true; const r=await syncRun({})", "SYUI.manual=true; const r=await syncRun({why:'manual'})"),
     ("syncUI('on',{msg:'다른 기기와 연결되었습니다.'}); syncRun({})", "syncUI('on',{msg:'다른 기기와 연결되었습니다.'}); syncRun({why:'link'})"),
     ("const res=await syncRun({})", "const res=await syncRun({why:'link'})"),
     ("if(st.dk) syDevLoad(); else syncRun({})", "if(st.dk) syDevLoad(); else syncRun({why:'devs'})"),
     ("closeInfo(); if(!st) return; await syncRun({})", "closeInfo(); if(!st) return; await syncRun({why:'leave'})"),
     ("showEnding(r,false); if(syncSt()) setTimeout(()=>syncRun({})", "showEnding(r,false); if(syncSt()) setTimeout(()=>syncRun({why:'end'})")]
for a, b in W: rp(a, b)
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
left = s.count('syncRun({})')
open(P, 'w', encoding='utf-8').write(s)
print('syncwhy 적용 · 이유 없는 syncRun 남음', left)
