"""11-24: 실제 역사 · 전승 속 인물이 아닌 서번트(에미야 · 에미야〔얼터〕 · BB · 멜트릴리스 · 패션립) 처리
1. 성배전쟁: 정보값만으로는 보구의 정체를 알 수 없다 — 실제로 보구를 본 경우(싸움 · 지켜봄 · 공동전선 · 동맹이 알려 줌 등)만.
   · 우리가 상대를: 정보가 쌓여 보구를 알아내는 길 · 전승(원전 · 사본 · 기록 · 헌책방)으로 알아내는 길 · 진명간파의 「보구까지」를 막는다.
   · 상대가 우리를: 「우리 정체가 알려져 보구까지 대비」(kNP)는 그 조가 우리 보구를 직접 본 뒤에만.
2. 에필로그 · 성배전쟁 사건: 서번트가 영화 · 드라마 · 만화 · 전기 · 전시 · 전설의 땅의 대상이 되는 사건은 나오지 않는다(다른 사건으로 채워진다).
   · 에미야 · 에미야〔얼터〕는 이미 전용 판(now)이 있는 사건(책 속의 이름 · 유리 너머 · 화면 속의 자기 · 먼 길)은 그대로 쓴다.
사용: python3 fict_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'FICT=' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:90], s.count(o))); return
    s = s.replace(o, n)

rp("  const HEROES = [",
   "  // 11-24: 역사 · 전승 속 인물이 아닌 서번트 — 정보만으로 보구를 알 수 없고, 영화 · 전기 · 전시의 대상이 되지 않는다\n"
   "  const FICT=new Set(['emiya','emiya_alter','bb','meltryllis','passionlip']), FICT_NOW=new Set(['emiya','emiya_alter']);\n"
   "  const HEROES = [")
# ── 1. 보구 ──
rp("if(TH.art&&t.revealed&&t.intel>=TH.art) revealArt(t,pick(T.art));",
   "if(TH.art&&t.revealed&&t.intel>=TH.art&&!FICT.has(t.hero)) revealArt(t,pick(T.art));")
rp("{w:2,c:()=>S.st.lore>=40&&alivePairs().some(p=>p.revealed&&!p.artKnown),f:()=>{ const p=pick(alivePairs().filter(p=>p.revealed&&!p.artKnown));",
   "{w:2,c:()=>S.st.lore>=40&&alivePairs().some(p=>p.revealed&&!p.artKnown&&!FICT.has(p.hero)),f:()=>{ const p=pick(alivePairs().filter(p=>p.revealed&&!p.artKnown&&!FICT.has(p.hero)));")
rp("{w:3,c:()=>alivePairs().some(p=>p.revealed&&!p.artKnown),f:()=>{const w=W(),h=hero();const p=pick(alivePairs().filter(p=>p.revealed&&!p.artKnown));",
   "{w:3,c:()=>alivePairs().some(p=>p.revealed&&!p.artKnown&&!FICT.has(p.hero)),f:()=>{const w=W(),h=hero();const p=pick(alivePairs().filter(p=>p.revealed&&!p.artKnown&&!FICT.has(p.hero)));")
rp("else if(k==='artLore'){ const t=alivePairs().find(p=>p.revealed&&!p.artKnown);",
   "else if(k==='artLore'){ const t=alivePairs().find(p=>p.revealed&&!p.artKnown&&!FICT.has(p.hero));")
rp("const t=pick(alivePairs().filter(x=>x!==p&&!x.artKnown));",
   "const t=pick(alivePairs().filter(x=>x!==p&&!x.artKnown&&!(x.revealed&&FICT.has(x.hero))));")
rp("if(r==='great') revealArt(p,'이름과 함께 보구까지 떠올랐다. ');",
   "if(r==='great'&&!FICT.has(p.hero)) revealArt(p,'이름과 함께 보구까지 떠올랐다. ');")
# 상대가 우리 보구를 아는가: 역사 속 인물이 아니면 직접 본 조만
rp("const kNP=e=>kMaxOf(e,'S')>=fameNm(hero());",
   "const kNP=e=>FICT.has(S.hero)?!!(e&&e.sawMyNP):kMaxOf(e,'S')>=fameNm(hero());   // 11-24: 역사 속 인물이 아니면 직접 본 조만")
rp("w.npN=(w.npN||0)+1; kAdd('S',expUp(30),'all','np'); b.artN=(b.artN||0)+1;",
   "w.npN=(w.npN||0)+1; kAdd('S',expUp(30),'all','np'); b.artN=(b.artN||0)+1; if(b.e) b.e.sawMyNP=1;", 2)
# ── 2. 사건 ──
rp("{id:'relicday',f:()=>{", "{id:'relicday',c:()=>!FICT.has(S.hero),f:()=>{")
rp("{id:'homeland',c:()=>S.hero&&S.wealth>=20,", "{id:'homeland',c:()=>S.hero&&S.wealth>=20&&!FICT.has(S.hero),")
rp("{id:'movie',c:()=>S.hero,", "{id:'movie',c:()=>S.hero&&!FICT.has(S.hero),")
rp("outTag('in',h=>`박물관 기념품", "outTag('in,legend',h=>`박물관 기념품")
rp("const outFits=(h,f)=>!(OUT_NO[bodyOf(h)]||[]).some(t=>(f.tag||'').split(',').includes(t));",
   "const outFits=(h,f)=>!(OUT_NO[bodyOf(h)]||[]).some(t=>(f.tag||'').split(',').includes(t))&&!(FICT.has(h.id)&&(f.tag||'').split(',').includes('legend'));")
rp("{t:'영웅의 고향 땅에 묻어 준다',off:S.wealth<15,", "{t:'영웅의 고향 땅에 묻어 준다',off:S.wealth<15||FICT.has(rh.id),")
# 함께 사는 생(RLEP): 서번트가 책 · 전시 · 화면 · 전설의 땅의 대상
rp("function ep2EvOk(e,r){ const E=S.epi, h=H_BY[S.hero], T=ep2Tags(h);",
   "const RL_FICT=['a_book','b_museum','c_screen','c_far','c_write'], rlFictNo=id=>FICT.has(S.hero)&&RL_FICT.includes(id)&&!(FICT_NOW.has(S.hero)&&id!=='c_write');\n"
   "  function ep2EvOk(e,r){ const E=S.epi, h=H_BY[S.hero], T=ep2Tags(h); if(rlFictNo(e.id)) return false;")
rp("  const kgStayOk=e=>!KG_NOINC.includes(e.id)&&", "  const kgStayOk=e=>!KG_NOINC.includes(e.id)&&!rlFictNo(e.id)&&")
# 서번트가 떠난 삶: 서번트의 역사책 · 전설의 땅 · 영웅 영화 · 전설의 다른 판본 · 서번트의 시대 특별전
LB = "['lb08','lb09','lb31','lb41','lb43']"
rp("function ep3Ok(x){ const E=S.epi; if(x.ph!==E.ph||(E.lu||[]).includes(x.id)) return false;",
   "function ep3Ok(x){ const E=S.epi; if(x.ph!==E.ph||(E.lu||[]).includes(x.id)) return false; if(FICT.has(S.hero)&&" + LB + ".includes(x.id)) return false;")
rp("  const kgLoneOk=x=>{ const E=S.epi; if(x.ph!==E.ph||(E.lu||[]).includes(x.id)) return false;",
   "  const kgLoneOk=x=>{ const E=S.epi; if(x.ph!==E.ph||(E.lu||[]).includes(x.id)) return false; if(FICT.has(S.hero)&&" + LB + ".includes(x.id)) return false;")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
open(P, 'w', encoding='utf-8').write(s)
print('fict 적용')
