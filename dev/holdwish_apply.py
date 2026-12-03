"""11-25 (사용자 요청): 성배에 소원을 비는 장면은 자동 결정이 켜져 있어도 저절로 고르지 않는다
- 대상: 마지막 성배(「성배」 — 동맹과 함께 서는 경우 포함, 「본성 속 진심」도 이 목록) · 검은 성배(보스를 쓰러뜨린 뒤 「검은 성배」)
- 자동 결정은 끄지 않는다: 이 장면만 기다리고, 고른 뒤에는 그대로 자동으로 이어진다 (첫 만남 같은 manual 장면은 자동 결정을 꺼 버린다)
- 자동 결정이 켜져 있을 때 안내 한 줄: 「이 장면은 직접 고릅니다. 고르고 나면 다시 자동으로 진행합니다.」
사용: python3 holdwish_apply.py <game.html>  (zh_apply · ru_apply 앞)"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'd.hold' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:70], s.count(o))); return
    s = s.replace(o, n)
H = '이 장면은 직접 고릅니다. 고르고 나면 다시 자동으로 진행합니다.'
rp("const noAuto=d=>!!d&&(d.input==='last'||!!d.manual);",
   "const noAuto=d=>!!d&&(d.input==='last'||!!d.manual||!!d.hold);   // hold: 자동 결정은 켠 채 이 장면만 기다린다 (성배에 소원을 빌 때, 11-25)")
rp("n.textContent=man?'이 장면은 직접 고릅니다. 자동 결정은 쓸 수 없습니다.':'자동 결정이 켜져 있습니다. 잠시 뒤 자동으로 고릅니다.';",
   "n.textContent=man?'이 장면은 직접 고릅니다. 자동 결정은 쓸 수 없습니다.':d&&d.hold?'" + H + "':'자동 결정이 켜져 있습니다. 잠시 뒤 자동으로 고릅니다.';")
rp("decide({title:'성배',body:`${shared?",
   "decide({hold:true,title:'성배',body:`${shared?")
rp("decide({title:'검은 성배',body:`보스는 쓰러졌다",
   "decide({hold:true,title:'검은 성배',body:`보스는 쓰러졌다")
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
s, nd, nt = i18n.add(s, [(H, 'You choose this scene yourself. Auto-decide resumes once you have chosen.',
                          'この場面はご自分で選びます。選んだあとは自動決定に戻ります。')], [])
open(P, 'w', encoding='utf-8').write(s)
print('holdwish 적용', nd)
