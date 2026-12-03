"""11-25: 지명도 B 이상 서번트는 전투에서 보구를 보는 순간 진명까지 열린다
- 계기(커뮤니티 문의): 첫날 트리스탄의 보구를 봤는데 정체가 밝혀지지 않아 첫날이 헛수고가 되었다.
- 예전: 상대의 보구를 보면 보구 · 힌트 · 서번트 정보 +25(라이브는 +45)만, 진명은 정보 단계(B 77)에서.
- 이제: 상대 서번트의 지명도가 B 이상(F ≥ 60)이면 그 자리에서 진명. 「보구의 이름이 곧 정체였다.」
  C 이하 · 역사 속 인물이 아닌 서번트(E)는 예전 그대로.
- 걸리는 곳: 전투 중 상대의 보구 해방(보통 · 미래시로 미리 본 해방).
- 거꾸로도 같다: 우리 서번트가 B 이상이면, 전투에서 우리 보구를 본 상대 조는 그 자리에서 우리 서번트 정보가 진명 단계(95 − 30F)까지 오른다
  → 그 조는 우리 보구를 알고 대비한다(kNP). 「상대도 그 보구의 이름에서 이쪽의 정체를 알아챈 듯했다.」
- NPC끼리는 서로 아는 정도가 한 값뿐이고 진명 · 보구 단계가 없어 이 규칙을 걸 자리가 없다(정보 통일 기록 3장 1번, 보류).
사용: python3 famenp_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'npFameReveal' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

RV = "npFameReveal(e); revealArt(e,'');"
rp("if(b.e) b.e.sawMyNP=1;", "if(b.e){ b.e.sawMyNP=1; npFameKnown(b.e); }", 2)
rp("log(`${pre} “${ea.n}.” ${FORESEE[h.id]}`,'war'); revealArt(e,''); return 2; }",
   "log(`${pre} “${ea.n}.” ${FORESEE[h.id]}`,'war'); " + RV + " return 2; }")
rp("log(`${pre} “${ea.n}.” ${ea.d.replace(/\\.$/,'')}.`,'war'); revealArt(e,''); return 1; }",
   "log(`${pre} “${ea.n}.” ${ea.d.replace(/\\.$/,'')}.`,'war'); " + RV + " return 1; }")
rp("  function revealArt(t,why){",
   "  // 11-25: 지명도 B 이상이면 보구를 보는 순간 진명까지 (그 이름을 모르는 사람이 없다)\n"
   "  function npFameReveal(t){ if(t&&!t.revealed&&!t.cx&&fameF(H_BY[t.hero])>=60) revealPair(t,'보구의 이름이 곧 정체였다. '); }\n"
   "  // 거꾸로: 우리 서번트가 B 이상이면 우리 보구를 본 상대는 진명 단계까지 (같은 행동에 같은 규칙)\n"
   "  function npFameKnown(e){ const h=hero(); if(!e||e.cx||!e.alive||!h||FICT.has(h.id)||fameF(h)<60) return; kInit(e); const n=fameNm(h); if((e.kMax.S||0)>=n) return;\n"
   "    e.k.S=Math.max(e.k.S||0,n); e.kMax.S=Math.max(e.kMax.S||0,n); kRecalc(); if(W().heroAlive) log(`${pName(e)} 조도 그 보구의 이름에서 이쪽의 정체를 알아챈 듯했다.`,'war'); }\n"
   "  function revealArt(t,why){")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
TPL = [
    ('{0} 조도 그 보구의 이름에서 이쪽의 정체를 알아챈 듯했다.',
     'The {0} team seemed to have recognized who we were from the name of that Noble Phantasm, too.',
     '{0}陣営も、その宝具の名からこちらの正体に気づいたようだった。'),
]
DICT = [
    ('보구의 이름이 곧 정체였다.',
     'The name of that Noble Phantasm gave away who it was.',
     'その宝具の名が、そのまま正体を物語っていた。'),
]
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('famenp 적용', nd, nt)
