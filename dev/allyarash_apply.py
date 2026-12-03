"""11-25 커뮤니티 제보(X 중국어권): 함께 싸우는 아군이 아라쉬처럼 쏘면 소멸하는 보구(스텔라)를 써도 소멸하지 않음
- 함께 싸우는 조(검은 성배 · 비스트 위기 · 공동전의 동행)의 보구에 아라쉬 예외가 없었다 → 쏘면 그 자리에서 소멸(defeatNpc '스스로')
- 검귀 결투에서 서번트 편으로 끼어든 동맹 조도 같게
- 이 앞에 이미 되던 곳: 우리 아라쉬 · 상대 아라쉬(우리와의 전투) · NPC끼리의 전투
사용: python3 allyarash_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'ALLYARASH' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:60], s.count(o))); return
    s = s.replace(o, n)
L1 = '화살이 손을 떠나는 순간, 함께 싸우던 아처의 몸이 빛이 되어 부서졌다. 한 발과 맞바꾼 목숨이었다.'
rp("""          log(`보구 해방 — ${pN}의 「${an}」. ${eN}${J(eN,이)} 빛에 휩쓸렸다.`,'allynp');
          if(!p.revealed) revealPair(p,'그 보구로 진명을 알았다. '); revealArt(p,'');
          continue; } }""",
   """          log(`보구 해방 — ${pN}의 「${an}」. ${eN}${J(eN,이)} 빛에 휩쓸렸다.`,'allynp');
          if(!p.revealed) revealPair(p,'그 보구로 진명을 알았다. '); revealArt(p,'');
          if(ph.id==='arash'){ log('""" + L1 + """','war'); out.push(i); defeatNpc(p,'스스로'); if(p.ally) log(`동맹 ${p.mname}의 조가 무너졌다.`,'loss'); }   /* ALLYARASH: 스텔라는 쏘는 자의 몸과 바꾼다 */
          continue; } }""")
rp("D.mhp-=v; log(`보구 해방 — ${pN}의 「${artOf(ph).n}」. 당신이 빛에 휩쓸렸다.`,'allynp'); return; }",
   "D.mhp-=v; log(`보구 해방 — ${pN}의 「${artOf(ph).n}」. 당신이 빛에 휩쓸렸다.`,'allynp'); if(ph.id==='arash'){ log('화살이 손을 떠나는 순간, 상대 아처의 몸이 빛이 되어 부서졌다. 한 발과 맞바꾼 목숨이었다.','war'); D.compOut=true; defeatNpc(p,'스스로'); } return; }")
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
s, nd, nt = i18n.add(s, [(L1, "The moment the arrow left his hand, the Archer fighting beside you broke apart into light. A life traded for a single shot.", '矢が手を離れた瞬間、共に戦っていたアーチャーの体が光となって砕けた。一射と引き換えにした命だった。')], [])
open(P, 'w', encoding='utf-8').write(s)
print('allyarash 적용', nd)
