"""11-25: 키아라 루트의 「달로 간 잔」 결말에서 BB가 성배를 가져가는 걸 본 생이 있으면 BB를 인연 소환 목록에 올린다 (사용자 결정)
- 대상: 다른 조의 BB가 가져감(live) · 뒤늦은 BB(nobb) · 목소리만(voice). 내 BB가 가져간 결말(me)은 이미 계약한 인연이라 원래 규칙
- 멜트 · 립의 「풀어 준 조각」과 같은 표시(_free_bb): 계약한 적이 없으니 인연 소환 30%, 한 번 계약하면 원래 규칙(10 ~ 60%, 성배를 쥐었으면 반드시)
- 「달의 약속」(_bbmoon, 보름 가로채기 2배)은 그대로
사용: python3 bbbond_apply.py <game.html>  (moon_apply.py 뒤)"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if "mk('_free_bb')" in s: print('이미 적용됨'); sys.exit(0)
o = "if(F&&F.bxEnd) ch2|=mk('_bbmoon');"
if s.count(o) != 1: print('못 찾음', s.count(o)); sys.exit(1)
s = s.replace(o, o + " if(F&&F.bxEnd&&['live','nobb','voice'].includes(F.bxEndV)) ch2|=mk('_free_bb');")
open(P, 'w', encoding='utf-8').write(s)
print('bbbond 적용')
