"""11-25 커뮤니티 제보: 외자 이름(중국식 이름 징 · 칭 · 청)으로 불리는 마스터의 대사가 번역되지 않던 것
- 서번트가 {M}(이름)으로 부르는 대사는 문장 틀로 옮기는데, 이름 한 글자는 이름 사전에서 찾지 않아(2글자 이상만) 틀이 맞지 않았다
- 이름 생성기의 외자 이름(징 · 칭 · 청)만 한 글자로도 이름으로 옮긴다 (성 한 글자는 그대로 — 흔한 낱말과 겹치지 않게)
사용: python3 name1_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if '_NM1=' in s: print('이미 적용됨'); sys.exit(0)
o = "  if(t.length>=2&&_NM[t]) return _NM[t][L];   // 이름만(성 없이) 부를 때"
if s.count(o) != 1: print('못 찾음', s.count(o)); sys.exit(1)
s = s.replace(o, o + "\n  if(t.length===1&&_NM1.has(t)&&_NM[t]) return _NM[t][L];   // 외자 이름(징 · 칭 · 청)으로 부를 때 (11-25)")
o2 = "const _NM=(typeof I18N_NAMES!=='undefined')?I18N_NAMES:{};"
if s.count(o2) != 1: print('못 찾음2', s.count(o2)); sys.exit(1)
s = s.replace(o2, o2 + " const _NM1=new Set(['징','칭','청']);")
open(P, 'w', encoding='utf-8').write(s)
print('name1 적용')
