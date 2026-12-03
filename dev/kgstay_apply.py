"""11-24: 본성 속 진심 ② · ③ — 「함께 사는 생」 일반 사건 열기 · 서번트가 곁에 있는데 혼자인 것처럼 나오던 성향 사건
- 설정(11-24 결정): ② 둘이 이긴 세계 · ③ 묶인 잔의 서번트는 수육이 아니라 마력으로 계속 현현해 있다 → 늙지 않는다.
  그래서 함께 늙는 사건(흰머리 · 같이 늙음 · 누가 먼저 떠날지)은 열지 않는다.
- ②에 여는 사건: 아침(stay_morning) · 말다툼(stay_quarrel) · 처음 하는 부탁(stay_ask, 신뢰) · 밤의 순찰(stay_watch, 보통) · 그 겨울의 밤(stay_night, 유대)
  이상한 이모/삼촌(stay_family)은 이웃 · 아이가 있는 정의 · 금기 세계만.
- ③에 여는 사건: 밤의 순찰 하나만, 서번트가 말하지 않는 문장으로.
- 밤의 순찰의 끝 문장 「동네에 도둑이 사라졌다는 소문」은 이웃이 없는 복수 · 근원 집착 세계(② · ③)에서 다른 문장.
- 그 겨울의 밤: 령주가 남아 있으면 「령주가 남은 손등」 · 「손등에 남은 령주」(일반 함께 사는 생도 같이).
- 버그(커뮤니티 11-24 · 잔혹 결말): 성향 사건 「거울」(혼자 남은 밤) · 「아무도 오지 않는 생일」(늙어서 혼자 맞는 생일)이
  서번트가 곁에 있는 생(함께 사는 생 · ② · ③ 곁)에도 나왔다 → 서번트가 곁에 있으면 나오지 않는다.
사용: python3 kgstay_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'KG_STAY_OPEN' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:90], s.count(o))); return
    s = s.replace(o, n)

T2 = "(stayHome()||kgCtx()==='t')"   # 곁에 사는 서번트: 함께 사는 생 또는 ②
# 조건
rp("{id:'stay_morning',w:3,c:()=>stayHome()&&", "{id:'stay_morning',w:3,c:()=>" + T2 + "&&")
rp("{id:'stay_quarrel',get w(){ const t=tierE(); return t==='유대'?.5:t==='신뢰'?1:3; },c:()=>stayHome(),",
   "{id:'stay_quarrel',get w(){ const t=tierE(); return t==='유대'?.5:t==='신뢰'?1:3; },c:()=>" + T2 + ",")
rp("{id:'stay_ask',w:2,c:()=>stayHome()&&tierE()==='신뢰',", "{id:'stay_ask',w:2,c:()=>" + T2 + "&&tierE()==='신뢰',")
rp("{id:'stay_night',w:2,c:()=>stayHome()&&tierE()==='유대',", "{id:'stay_night',w:2,c:()=>" + T2 + "&&tierE()==='유대',")
rp("{id:'stay_watch',w:2,c:()=>stayHome()&&tierE()==='보통',",
   "{id:'stay_watch',w:2,c:()=>(stayHome()||kgCtx()==='t'||kgCtx()==='b')&&tierE()==='보통',   /* KG_STAY_OPEN 11-24: ② · ③(말 없이)도 */")
rp("{id:'stay_family',w:2,c:()=>stayHome()&&!S.flags.relWed,",
   "{id:'stay_family',w:2,c:()=>(stayHome()||kgCtx()==='t'&&['judge','taboo'].includes(S.flags.kg))&&!S.flags.relWed,")
# 밤의 순찰: ③은 말 없는 문장 · 이웃이 없는 세계의 끝 문장
rp("decide({title:'밤의 순찰',body:jn(nf('{N은} 아직도 밤마다 집 둘레를 돈다. 전쟁은 끝났다고 몇 번을 말해도.',h),svl(h,",
   "decide({title:'밤의 순찰',body:jn(nf('{N은} 아직도 밤마다 집 둘레를 돈다. 전쟁은 끝났다고 몇 번을 말해도.',h),kgCtx()==='b'?nf('창밖으로 {N}의 그림자가 밤새 집을 돌았다.',h):svl(h,")
rp("{t:'내버려 둔다',auto:true,f:()=>{add({will:1});return '동네에 도둑이 사라졌다는 소문이 돌았다.'}}]});}},",
   "{t:'내버려 둔다',auto:true,f:()=>{add({will:1});return (kgCtx()==='t'||kgCtx()==='b')&&['avenger','zeal'].includes(S.flags.kg)?'그 뒤로 이 집의 밤은 조용했다.':'동네에 도둑이 사라졌다는 소문이 돌았다.'}}]});}},")
# 그 겨울의 밤: 령주가 남아 있으면
rp("{t:'령주가 있던 손등을 내민다',f:()=>{add({trust:4,bond:1});return VREG(h)==='mute'?nf('{N은} 령주가 사라진 자리를 손끝으로 짚었다. 오래.',h):jn(nf('{N이} 령주가 사라진 자리를 손끝으로 짚었다.',h),",
   "{t:(WV().seals||0)>0?'령주가 남은 손등을 내민다':'령주가 있던 손등을 내민다',f:()=>{add({trust:4,bond:1}); const sl=(WV().seals||0)>0; return VREG(h)==='mute'?nf(sl?'{N은} 손등에 남은 령주를 손끝으로 짚었다. 오래.':'{N은} 령주가 사라진 자리를 손끝으로 짚었다. 오래.',h):jn(nf(sl?'{N이} 손등에 남은 령주를 손끝으로 짚었다.':'{N이} 령주가 사라진 자리를 손끝으로 짚었다.',h),")
# 버그: 서번트가 곁에 있으면 「혼자」 성향 사건은 나오지 않는다
rp("{id:'af_cr09',w:5,c:()=>(afD('cruel')),", "{id:'af_cr09',w:5,c:()=>(afD('cruel')&&!stayHome()&&!kgSide()),")
rp("{id:'af_cr10',w:5,c:()=>(afD('cruel')&&S.age>=50),", "{id:'af_cr10',w:5,c:()=>(afD('cruel')&&S.age>=50&&!stayHome()&&!kgSide()),")

# ── 11-24 둘째: ② · ③의 서번트는 마력으로 현현해 있다(수육 아님) — 어긋나는 사건 · 문장 고치기 ──
# ① ②에 섞던 「함께 사는 생」 사건 중 수육한 몸이 전제인 8개를 뺀다
KG_NOINC = ['a_hunger', 'a_body', 'a_cut', 'a_hair', 'a_key', 'b_cold', 'b_summer', 'a_scar']
rp("  const kgStayOk=e=>(KGW_STAY.all||[]).concat(KGW_STAY[S.flags.kg]||[]).includes(e.id);",
   "  const KG_NOINC=" + str(KG_NOINC).replace(' ', '') + ";   // 11-24: 수육한 몸이 전제인 사건(배고픔 · 몸 · 베인 손가락 · 머리 · 열쇠 · 감기 · 더위 · 흐려지는 령주)은 ②에 섞지 않는다\n"
   "  const kgStayOk=e=>!KG_NOINC.includes(e.id)&&(KGW_STAY.all||[]).concat(KGW_STAY[S.flags.kg]||[]).includes(e.id);")
# ② 사건은 두고 판(문장) 하나만 빼기: ②에서 「수육한 서번트」 · 「서로의 머리에 흰 것」, 령주가 남았으면 「령주가 사라진 손등」
rp("let B=solF(o.b||(m&&E.bm?E.bm:E.b)); if(!ally()&&Array.isArray(B)){ const nb=B.filter(x=>!/동맹/.test(JSON.stringify(x))); if(nb.length) B=nb; }",
   "let B=solF(o.b||(m&&E.bm?E.bm:E.b)); if(!ally()&&Array.isArray(B)){ const nb=B.filter(x=>!/동맹/.test(JSON.stringify(x))); if(nb.length) B=nb; }"
   " if(Array.isArray(B)){ const bad=x=>{ const j=JSON.stringify(x); return (kgCtx()==='t'&&/수육한 서번트|머리에 흰 것/.test(j))||((WV().seals||0)>0&&/령주가 사라진 손등/.test(j)); }; const nb=B.filter(x=>!bad(x)); if(nb.length) B=nb; }   // 11-24")
# ②: 「전쟁 때는 마력을, 이번엔 돈을」 — 지금도 마력을 받고 있다
rp("const R=solF((o.r&&o.r[c.key])||c.r); let res=rle(h,R,o.rk!=null?o.rk:o.k);",
   "const R=solF((o.r&&o.r[c.key])||c.r); let res=rle(h,R,o.rk!=null?o.rk:o.k); if(kgCtx()==='t'&&typeof res==='string') res=res.replace('전쟁 때는 마력을, 이번엔 돈을.','마력에, 이번엔 돈까지.');")
# ③ 첫 해 열두 달째: 령주가 남아 있으면 「자국이 햇빛 아래서만」 대신
MON12 = '한 해가 지났다. 눈이 녹고, 손등의 자국은 이제 햇빛 아래서만 보였다.'
MON12S = '한 해가 지났다. 눈이 녹았다. 손등의 령주는 그 겨울 그대로 남아 있었다.'
rp("log(ep2N(pick([EP2_MON[E.m]].concat(EP2_MON2[E.m]||[]))),'n');",
   "log(monSeal(ep2N(pick([EP2_MON[E.m]].concat(EP2_MON2[E.m]||[])))),'n');")
rp("return S.epi.kw==='t'?ep2N(EP2_MON[m]||''):(EP3_MON[m]||''); }",
   "return S.epi.kw==='t'?monSeal(ep2N(EP2_MON[m]||'')):(EP3_MON[m]||''); }\n"
   "  function monSeal(t){ return (WV().seals||0)>0&&t==='" + MON12 + "'?'" + MON12S + "':t; }   // 11-24: 령주가 남아 있으면")
# ④ 마스터가 세상을 떠날 때 · ② 곁을 지키다 빛이 되어 흩어짐 · ③ 자리를 비웠다가 돌아와 원망 · 후회 속에 흩어짐
rp("    log(`${S.age}세, ${으로(cause)} 세상을 떠났다.`,'dead',S.war&&S.war.battle&&!S.war.ended?{n:S.war.day,tod:S.war.tod}:undefined);",
   "    log(`${S.age}세, ${으로(cause)} 세상을 떠났다.`,'dead',S.war&&S.war.battle&&!S.war.ended?{n:S.war.day,tod:S.war.tod}:undefined);\n"
   "    if(S.hero&&H_BY[S.hero]&&S.phase==='dead'&&S.flags.kgEnd){ const kc=kgCtx();   // 11-24: 마력으로 현현해 있던 서번트는 마스터와 함께 사라진다\n"
   "      if(kc==='t') log(nf('{N은} 마지막까지 당신 곁을 지켰다. 당신의 숨이 멎자, 이 세계에 서번트를 붙잡아 두던 마력도 멎었다. 맞잡은 손끝부터 빛이 되어 흩어졌다.',H_BY[S.hero]),'n');\n"
   "      else if(kc==='b') log('그날 밤 서번트는 처음으로 문가를 비웠다. 돌아왔을 때 당신은 이미 숨을 거둔 뒤였다. 서번트는 빈자리 곁에 오래 서 있었다. 원망하는 얼굴인지 후회하는 얼굴인지 알 수 없었다. 마력이 끊긴 몸이 발끝부터 빛으로 흩어졌다.','n'); }")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('령주가 남은 손등을 내민다', 'Hold out the hand that still bears the Command Spells', '令呪の残る手の甲を差し出す'),
    ('그 뒤로 이 집의 밤은 조용했다.', 'After that, the nights in this house were quiet.', 'それからというもの、この家の夜は静かだった。'),
    ('한 해가 지났다. 눈이 녹았다. 손등의 령주는 그 겨울 그대로 남아 있었다.', 'A year passed. The snow melted. The Command Spells on the back of your hand remained just as they were that winter.', '一年が過ぎた。雪が解けた。手の甲の令呪は、あの冬のまま残っていた。'),
    ('“마력에, 이번엔 돈까지. 늘 받기만 하네.”', '“Mana, and now money too. All I ever do is take.”', '「魔力に、今度はお金まで。もらってばかりだな」'),
    ('“마력에, 이번엔 돈까지. 늘 받기만 하네요.”', '“Mana, and now money too. All I ever do is take.”', '「魔力に、今度はお金まで。もらってばかりですね」'),
    ('“마력에, 이번엔 돈까지. 늘 받기만 하는군.”', '“Mana, and now money too. All I ever do is take.”', '「魔力に、今度は金まで。受け取ってばかりだな」'),
    ('그날 밤 서번트는 처음으로 문가를 비웠다. 돌아왔을 때 당신은 이미 숨을 거둔 뒤였다. 서번트는 빈자리 곁에 오래 서 있었다. 원망하는 얼굴인지 후회하는 얼굴인지 알 수 없었다. 마력이 끊긴 몸이 발끝부터 빛으로 흩어졌다.',
     'That night, for the first time, the Servant left its post by the door. When it returned, you had already drawn your last breath. The Servant stood beside the empty place for a long time. You could not have told whether its face held resentment or regret. Cut off from your mana, its body scattered into light from the feet up.',
     'その夜、サーヴァントは初めて戸口を離れた。戻ったとき、あなたはすでに息を引き取っていた。サーヴァントは空いた場所のそばに長く立っていた。恨んでいる顔なのか、悔いている顔なのか分からなかった。魔力の途絶えた体が、足先から光となって散っていった。'),
]
TPL = [
    ('{0~은} 손등에 남은 령주를 손끝으로 짚었다. 오래.', '{0} traced the Command Spells left on the back of your hand with a fingertip. For a long time.', '{0}は手の甲に残る令呪を指先でなぞった。長いこと。'),
    ('{0~이} 손등에 남은 령주를 손끝으로 짚었다.', '{0} traced the Command Spells left on the back of your hand with a fingertip.', '{0}が手の甲に残る令呪を指先でなぞった。'),
    ('{0~은} 마지막까지 당신 곁을 지켰다. 당신의 숨이 멎자, 이 세계에 서번트를 붙잡아 두던 마력도 멎었다. 맞잡은 손끝부터 빛이 되어 흩어졌다.',
     '{0} stayed by your side to the very end. When your breath stopped, so did the mana that had held the Servant in this world. Starting from the fingertips still clasped in yours, the Servant scattered into light.',
     '{0}は最後まであなたのそばにいた。あなたの息が止まると、サーヴァントをこの世界につなぎとめていた魔力も止まった。握り合った指先から、光となって散っていった。'),
]
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('kgstay 적용', nd, nt)
