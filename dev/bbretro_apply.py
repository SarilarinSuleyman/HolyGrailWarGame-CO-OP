"""11-25: 「달로 간 잔의 인연」(_free_bb) 소급 적용 (사용자 요청)
bbbond(11-25) 전에 달로 간 잔을 본 생도 BB를 인연 소환 목록에 올린다. 도감을 불러올 때마다 확인한다(올리기만 한다).
- 지난 생 기록(최근 40생): 결말이 달로 간 잔(r.bx==='moon')이고, 내 BB가 살아서 가져간 생(me)이 아니면
- 업적(기기 연결로 옮겨진 것 포함): 달로 간 잔 · 남이 끝낸 겨울 · 차오른 잔 — 모두 BB가 잔을 가져가는 결말에서만 얻는다
  (내 BB가 가져간 경우가 섞일 수 있지만, 그때는 이미 BB와 계약한 인연이라 bondChance가 원래 규칙을 쓴다 → 차이 없음)
사용: python3 bbretro_apply.py <game.html>  (bbbond_apply.py 뒤)"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if 'BBRETRO' in s: print('이미 적용됨'); sys.exit(0)
o = "  // 성유물 기록 되살리기:"
if s.count(o) != 1: print('못 찾음', s.count(o)); sys.exit(1)
add = ("  // 달로 간 잔의 인연 소급(11-25): 예전에 달로 간 잔을 본 생이 있으면 BB를 인연 소환 목록에 /*BBRETRO*/\n"
       "  if(!c.ach['_free_bb']){ const r=(store.get(K_HIST)||[]).find(r=>r.bx==='moon'&&!(r.wd&&r.wd.my&&r.wd.my.id==='bb'&&r.wd.my.alive)), a=['bxmoon','bxother','bxnobb'].map(k=>c.ach[k]).find(Boolean);\n"
       "    if(r||a){ c.ach['_free_bb']=r?{t:r.ts||Date.now(),n:r.n||0}:{t:a.t||Date.now(),n:a.n||0}; store.set(K_CODEX,c); } }\n")
s = s.replace(o, add + o)
open(P, 'w', encoding='utf-8').write(s)
print('bbretro 적용')
