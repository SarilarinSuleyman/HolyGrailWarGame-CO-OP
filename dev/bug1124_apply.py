"""11-24 커뮤니티 버그 (버그 리스트 「신규」 확인)
- 감독관 토벌령: 공동전선에서 대상 조의 마스터를 쓰러뜨려 끝내도 령주 보상(교회 의뢰와 같은 기준)
- 죽은 마스터가 살아 있는 것처럼 나옴
  · npcStayAlone: 마스터가 이미 죽은 조(주인 잃은 서번트)가 쓰러져도 「서번트를 잃은 마스터」(lone)가 되어
    「서번트를 잃은 마스터가 교회로도 가지 못하고 다리 밑에서…」 · 「마술사 ○○은 성당교회로 가지 않았다」 등에 나왔다 → 마스터가 없으면 lone이 되지 않는다
  · 「마스터까지 끝낸다」 · NPC끼리 마스터를 노려 쓰러뜨린 길이 mDied를 남기지 않아, 에필로그의 다른 마스터 소식(other_master) ·
    동맹 편지(ally)에 살아 있는 사람처럼 나올 수 있었다 → mDied
  · 성배를 나눈 동맹의 소원이 이루어지며 세상을 떠난 경우(사도 · 늙은 연구자 · 지난 전쟁의 생존자)에도
    「반쪽의 소원」에서 연락이 왔다 → 그 동맹은 mDied, 「반쪽의 소원」 · 동맹 편지가 나오지 않는다
사용: python3 bug1124_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'BUG1124' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:90], s.count(o))); return
    s = s.replace(o, n)

rp("function npcStayAlone(p){ if(!(p.seals>0)) return false;",
   "function npcStayAlone(p){ if(!(p.seals>0)||p.master===false||p.mDied) return false;   /* BUG1124: 마스터가 없는 조는 「서번트를 잃은 마스터」가 되지 않는다 */")
rp("{t:'마스터까지 끝낸다',r:{야망:6,명예:-6,연민:-6},al:{악:5,선:-6},tg:'무자비',f:()=>{ p.lone=false; p.master=false; S.flags.killedMaster=1;",
   "{t:'마스터까지 끝낸다',r:{야망:6,명예:-6,연민:-6},al:{악:5,선:-6},tg:'무자비',f:()=>{ p.lone=false; p.master=false; p.mDied=true; p.byMe=true; S.flags.killedMaster=1;")
rp("if(ch(.7)) makeStray(lose); else { lose.master=false; lose.alive=false; pairOut(lose,'마스터를 잃고 흩어졌다',win); }",
   "if(ch(.7)) makeStray(lose); else { lose.master=false; lose.mDied=true; lose.alive=false; pairOut(lose,'마스터를 잃고 흩어졌다',win); }")
rp("    const a=AR(shared), pure=W().cupPure;\n    log(`${shared.mname}${J(shared.mname,이)} 빌었다. ‘${a.wish}’. ${pure?a.pure:a.dark}`, pure?'n':'loss');",
   "    const a=AR(shared), pure=W().cupPure;\n    log(`${shared.mname}${J(shared.mname,이)} 빌었다. ‘${a.wish}’. ${pure?a.pure:a.dark}`, pure?'n':'loss');\n"
   "    if(pure&&['apostle','elder','veteran'].includes(shared.aid)){ shared.mDied=true; S.flags.sharedDead=1; }   // 소원이 이루어지며 세상을 떠났다(재가 됨 · 눈을 감음)")
rp("{id:'shared_half',w:3,c:()=>S.flags.war==='shared'&&!!S.flags.sharedWith,",
   "{id:'shared_half',w:3,c:()=>S.flags.war==='shared'&&!!S.flags.sharedWith&&!S.flags.sharedDead,")
# 감독관 토벌령: 공동전선에서 대상 조의 마스터를 쓰러뜨려 끝내도 토벌 완료(령주 한 획) — 교회 의뢰와 같은 기준.
#   예전: 결과가 「승리」일 때만 보상 → 암살로 서번트가 흩어지면 보상 없음, 떠돌이로 남으면 다른 조가 마지막 일격과 령주를 가져갔다
rp("    if(!e.alive){ if(b.res==='win'){ w.seals++; log('며칠 뒤 감독관의 사자가 찾아와 당신 손등에 령주 한 획을 그려 주었다.','seal'); } }",
   "    if(!e.alive||b.res==='asn'){ if(b.res==='win'||b.res==='asn'){ w.seals++; log('며칠 뒤 감독관의 사자가 찾아와 당신 손등에 령주 한 획을 그려 주었다.','seal'); } }")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
open(P, 'w', encoding='utf-8').write(s)
print('bug1124 적용')
