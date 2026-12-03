"""11-25: 마스터 대 서번트 결투에도 「알고 있다」 보정을 양쪽에 (사용자 결정)
- 계기: 11-23 지명도 전투력 보정(EX +11 ~ E 0)이 결투에서 서번트에게만 붙어, 결투가 라이브보다 어려워졌다
  (같은 시험 도구 · 기준 마스터 결심 30/60/90: 라이브 35/24/10% → wip 22/15/6%).
- 마스터는 자기 서번트의 진명 · 보구 · 전승을 모두 안다 → 서번트 정보 100의 「알고 있다」 보정 = 100 × 0.11 × 지명도 배율(kBon)
  EX +18.7 · A +15.6 · B +12.5 · C +9.5 · D +6.4 · E +3.3 (카르나 무관의 무예 ×0.7은 kBon 그대로)
- 서번트도 마스터를 안다. 마스터는 전승이 없는 사람이라 지명도 E(×0.3)로 본다 → +3.3
- 결투 카드의 상황 보정에 「서번트를 안다」 · 「마스터를 안다」로 보인다.
사용: python3 duelknow_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'DUEL_KNOW' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

rp("    const P=heroBase(M.P,D.mhp)+M.gi+(P0.pow||0)+(rnd()*36-18)-oddPen-chk-(kind==='magic'&&h.cls!=='caster'?mr*1.2:0);",
   "    const P=heroBase(M.P,D.mhp)+M.gi+duelKnowM(h)+(P0.pow||0)+(rnd()*36-18)-oddPen-chk-(kind==='magic'&&h.cls!=='caster'?mr*1.2:0);")
rp("    const E=duelSPow(D)-(hes?DUEL_K.hP:0)",
   "    const E=duelSPow(D)+DUEL_KNOW-(hes?DUEL_K.hP:0)")
rp("  function duelView(){",
   "  // 11-25: 결투의 「알고 있다」 — 마스터는 자기 서번트를 다 알고(정보 100 × 지명도 배율), 서번트도 마스터를 다 안다(전승 없는 사람 = E ×0.3)\n"
   "  const DUEL_KNOW=100*.11*.3, duelKnowM=h=>kBon(100,h);\n"
   "  function duelView(){")
rp("    mods.en.push({n:'마스터 지원 없음',v:-6,d:'마스터가 보태던 몫 없이, 서번트 혼자의 힘으로 싸운다'});",
   "    mods.en.push({n:'마스터 지원 없음',v:-6,d:'마스터가 보태던 몫 없이, 서번트 혼자의 힘으로 싸운다'});\n"
   "    mods.me.push({n:'서번트를 안다',v:Math.round(duelKnowM(h)*10)/10,d:'자기 서번트의 진명 · 보구 · 전승을 모두 안다. 이름난 영웅일수록 약점도 잘 알려져 있다',x:`지명도 ${fameGr(h)}`});\n"
   "    mods.en.push({n:'마스터를 안다',v:Math.round(DUEL_KNOW*10)/10,d:'서번트도 마스터의 마술과 버릇을 안다. 다만 전승이 없는 사람이라 약점이 크게 드러나지는 않는다'});")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('서번트를 안다', 'Knows the Servant', 'サーヴァントを知る'),
    ('마스터를 안다', 'Knows the Master', 'マスターを知る'),
    ('자기 서번트의 진명 · 보구 · 전승을 모두 안다. 이름난 영웅일수록 약점도 잘 알려져 있다',
     "You know your own Servant's True Name, Noble Phantasm, and legend. The more famous the hero, the better known their weaknesses",
     '自分のサーヴァントの真名・宝具・伝承をすべて知っている。名高い英雄ほど弱点もよく知られている'),
    ('서번트도 마스터의 마술과 버릇을 안다. 다만 전승이 없는 사람이라 약점이 크게 드러나지는 않는다',
     "Your Servant knows your magecraft and habits too. But you have no legend, so your weaknesses are not laid bare",
     'サーヴァントもマスターの魔術と癖を知っている。ただし伝承のない人間なので、弱点が大きく暴かれることはない'),
]
TPL = [('지명도 {0}', 'Fame {0}', '知名度 {0}')]
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('duelknow 적용', nd, nt)
