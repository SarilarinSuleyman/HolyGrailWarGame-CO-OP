"""11-25 커뮤니티 문의
- 봉인지정 집행자 사건(x26) 「몸을 낮춘다」의 결과 「며칠 동안 마술을 쓰지 않았다」: 전쟁은 하루 단위로 흐르는데 고른 즉시 며칠이 지난 것처럼 읽힌다
  → 「그날은 마술을 쓰지 않았다」
- 검귀 결투(마스터 대 서번트): 「말을 건다」를 고른 합에도 서번트는 평소처럼 공격하는데, 그 피해를 알리는 줄이 없어
  「건강 −N」만 찍혀 이유 없이 체력이 떨어지는 것처럼 보였다 → 피해가 들어가면 한 줄로 알린다 (수치는 그대로)
- 비기를 쓴 합: 서번트의 평소 공격이 닿지 않는다(보구만 닿는다). 예전에는 크게 진 합(d ≤ −8)과 승부가 안 난 합(2~5)에 맞았다 (사용자 결정 11-25)
- 아처 저격 사건도 다친 NPC의 습격 기준(바닥 체력 · 다쳐도 습격할 확률)을 따른다: 물러난 아처가 같은 밤 바로 저격해 오던 것
사용: python3 bug1125_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'BUG1125' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

rp("xExp(-10); return '며칠 동안 마술을 쓰지 않았다. 집행자는 다른 골목을 뒤졌다.'; }},",
   "xExp(-10); return '그날은 마술을 쓰지 않았다. 집행자는 다른 골목을 뒤졌다.'; /* BUG1125: 전쟁은 하루 단위 */ }},")
# 아처 저격 사건(우리를 노림)도 「다친 NPC의 물러남 · 습격 기준」을 따른다: 바닥 체력 아래면 나서지 않고, 다친 상태면 확률로만
#   예전: 첫날 밤 싸움에서 크게 다쳐 물러난 아처가 같은 밤 바로 저격해 왔다 (암습 · 거처 습격 등에는 이미 들어가 있던 규칙)
SN = "p.cls==='bow'&&p.master&&!p.ally"
rp("x.title==='snipe'? 1.2*Math.max(0,...alivePairs().filter(p=>" + SN + ")",
   "x.title==='snipe'? 1.2*Math.max(0,...alivePairs().filter(p=>" + SN + "&&raidOk(p))")
rp("{w:0,title:'snipe',c:()=>alivePairs().some(p=>" + SN + "),f:()=>{const w=W();const p=wpick(alivePairs().filter(p=>" + SN + "),p=>SNIPE[p.hero]??1);",
   "{w:0,title:'snipe',c:()=>alivePairs().some(p=>" + SN + "&&raidOk(p)),f:()=>{const w=W();const p=wpick(alivePairs().filter(p=>" + SN + "&&raidOk(p)),p=>SNIPE[p.hero]??1);if(!npcWillRaid(p)) return;")
# 검귀 결투: 말을 건 합 · 비기 합에 서번트의 칼이 닿으면 이유를 한 줄로
rp("      if(np) D.mhp-=duelNpDmg(h,M.soy); else if(d<=-8) hitMe(Math.max(1,Math.round((6+(-d)*.3)*inM))); else if(d<8) hitMe(ri(2,5)); }",
   "      if(np) D.mhp-=duelNpDmg(h,M.soy); else if(!wallOn&&d<=-8){ hitMe(Math.max(1,Math.round((6+(-d)*.3)*inM))); log(`말을 건네는 사이에도 ${n}의 칼은 멈추지 않았다.`,'loss'); } else if(!wallOn&&d<8){ hitMe(ri(2,5)); log(`${n}의 칼끝이 당신을 스쳤다.`,'war'); } }")
rp("        if(!(D.wallM>=D.r)){ if(d<=-8) hitMe(Math.max(1,Math.round((6+(-d)*.3)*inM))); else if(d<8) hitMe(ri(2,5)); } } }",
   "        /* 11-25: 비기를 쓴 합에는 서번트의 평소 공격이 닿지 않는다 — 보구만 닿는다(위) */ } }")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('그날은 마술을 쓰지 않았다. 집행자는 다른 골목을 뒤졌다.',
     'You used no magecraft that day. The Enforcer searched other alleys.',
     'その日は魔術を使わなかった。執行者は別の路地を探っていった。'),
]
TPL = [
    ('말을 건네는 사이에도 {0}의 칼은 멈추지 않았다.', "Even as you spoke, {0}'s blade did not stop.", '言葉をかける間も、{0}の刃は止まらなかった。'),
    ('{0}의 칼끝이 당신을 스쳤다.', "{0}'s blade grazed you.", '{0}の刃先があなたをかすめた。'),
]
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('bug1125 적용', nd, nt)
