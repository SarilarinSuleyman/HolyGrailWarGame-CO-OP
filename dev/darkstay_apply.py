"""11-25: 검은 수육 — 검은 성배로 수육한 서번트와 함께 사는 생(stayHome() && S.flags.stayDark) 전용 사건 (사용자 결정 11-25)
- 시안: 프로젝트 문서 「검은 수육 사건 시안」. 1 ~ 8 · 10번 (9번 마지막 장면은 따로)
- 두 갈래: A 잔의 수육(S.flags.cxClaim, 도심이 진흙에 잠겼다) · B 원한의 수육(S.flags.keyRemain, 원한을 몸 안에 가라앉혔다)
- sd_rain 검은 빗물(제목 「비 오는 날」은 이미 함께 사는 생 사건에 있다) · sd_malice 들리는 악의 · sd_grey 회색 땅(A) · sd_bereaved 그날을 잃은 사람(A, 이사를 생각하면 이듬해 다시 sd_bereaved2)
  sd_child 무서워하지 않는 아이(우리 아이가 있으면 대신 sd_kid 아이의 그림자) · sd_offer 한 번 더(건강 35 이하)
  sd_anniv1 · 5 · 10 그날의 겨울(수육 1 ~ 3년 · 4 ~ 9년 · 10년 이후) · sd_relic 성배의 잔재
- sd_relic과 봉인지정 이야기의 「두 개의 표본」은 한 생에 하나만 (사용자 결정): 앞의 것이 나오면 뒤의 것은 나오지 않는다.
- 정화를 받았으면(sd_relic, S.flags.sdPurged) 비 오는 날 · 들리는 악의는 더 나오지 않는다.
사용: python3 darkstay_apply.py <game.html>"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'sdOn=' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

HELP = r"""  // 11-25: 검은 수육 사건 도우미 — A 잔의 수육(cxClaim) · B 원한의 수육(keyRemain)
  const sdOn=()=>stayHome()&&!!S.flags.stayDark;
  const sdX=()=>{ const h=H_BY[S.hero], t=tierE(), a=hx(h).a; return {h,t,m:VREG(h)==='mute',hi:t==='유대'||t==='신뢰',ev:a==='악'||a==='광',A:!!S.flags.cxClaim,B:!!S.flags.keyRemain}; };
  const sdKid=()=>((S.fam&&S.fam.kids)||[]).find(k=>k.hero===S.hero&&k.age>=3&&k.age<=12);
  const sdBer=again=>{ const {h,m}=sdX();
    const body=again?(m?nf('한 해가 지났다. 옆집 창에는 오늘도 불이 켜져 있다. {N은} 그 불빛을 오래 보았다.',h):jn('한 해가 지났다. 옆집 창에는 오늘도 불이 켜져 있다.',svl(h,'“아직도 떠나고 싶어?”','“아직도 떠나고 싶으세요?”')))
      :(m?nf('옆집에 새 이웃이 이사 왔다. 인사를 나눈 날 밤, {N은} 밤새 그 집 쪽 벽을 보고 앉아 있었다.',h)
        :jn(nf('옆집에 새 이웃이 이사 왔다. 인사를 나누던 {N이} 굳었다. 나중에 {N이} 말했다.',h),svl(h,'“저 사람, 그날 가족을 잃었어. 나한테서 그 사람 가족 냄새가 나.”','“그분, 그날 가족을 잃으셨어요. 제 안에서 그 가족의 기척이 느껴져요.”')));
    decide({title:'그날을 잃은 사람',body,choices:[
      {t:'말하지 않고 돕는다',auto:true,f:()=>{ add({bond:4,will:-2}); return nf('{N은} 이웃의 짐을 날라 주고, 고장 난 문을 고치고, 눈을 치웠다. 이웃은 {N을} 이 동네에서 가장 친절한 사람이라고 불렀다.',h); }},
      {t:'진실을 털어놓는다',f:()=>{ add({will:-5,trust:4}); return jn('이웃은 오래 아무 말도 하지 않았다. “…그래도, 당신은 살아 있네요.”',nf('그 뒤로 이웃은 {N과} 눈을 마주치지 않았다. 원망하지도 않았다.',h)); }},
      ...(again?[]:[{t:'이사를 생각한다',f:()=>{ add({trust:-3}); S.flags.sdMove=S.year; return jn(svl(h,'“도망치는 거야?”','“도망치는 건가요?”','{N은} 빈 짐 상자를 한참 내려다보았다.'),'당신은 아무 말도 하지 못했다.'); }}])]}); };
  const sdAnniv=n=>{ const {h,m,A}=sdX();
    const body=jn(m?nf('그날이면 {N은} 창가에 앉아 해가 질 때까지 움직이지 않았다.',h)
        :n===1?nf('그날이 오자 {N은} 아침부터 일어나지 못했다. 몸이 진흙처럼 무겁다고 했다.',h)
        :n===5?(A?nf('그날 아침 뉴스는 위령제를 비췄다. {N은} 화면을 끄지 않았다.',h):nf('{N은} 그날만은 아무와도 눈을 마주치지 않았다. 원한이 가장 무거운 날이라고 했다.',h))
        :nf('그날이면 당신이 먼저 따뜻한 차를 끓였다. {N은} 그 찻잔을 두 손으로 감싸 쥐고 하루를 견뎠다.',h),
      S.flags.sdOffer&&n>1?nf('{N은} 그날이면 위령제에 두 번 갔다. 한 번은 그 겨울의 사람들을 위해, 한 번은 이름 모를 한 사람을 위해.',h):'');
    decide({title:'그날의 겨울',body,choices:[
      {t:'곁에 있는다',auto:true,f:()=>{ add({trust:2,will:-1}); return nf('하루 종일 곁에 있었다. 해가 지자 {N}의 어깨가 조금 내려앉았다.',h); }},
      {t:'밖으로 데리고 나간다',f:()=>{ if(n===1){ add({trust:-1}); return nf('{N은} 현관에서 더 걸음을 떼지 못했다. 둘은 다시 안으로 들어왔다.',h); }
        add({will:2,trust:2}); return A?'둘이 위령제 뒤쪽에 서 있다 돌아왔다.':'둘이 그 겨울에 걷던 길을 한 바퀴 걷고 돌아왔다.'; }}]}); };
  const EPI_POOL=["""
rp("  const EPI_POOL=[", HELP)

EV = r"""    {id:'sd_rain',w:2,c:()=>sdOn()&&relYrs()>=1&&!S.flags.sdPurged,f:()=>{const {h,m,hi,B}=sdX();
      const body=m?nf('{N은} 비를 맞으며 제 손바닥을 내려다보고 있었다. 빗물이 손금 사이에서 검게 고였다.',h)
        :hi?nf('갑자기 비가 쏟아졌다. 젖은 {N}의 손목을 타고 검은 물이 흘러내렸다. {N은} 그 손을 등 뒤로 감췄다.',h)
        :nf('우산을 같이 쓰자는 말에 {N은} 고개를 저었다. 집에 돌아와 보니 {N}의 발자국이 현관에서 욕실까지 검게 이어져 있었다.',h);
      decide({title:'검은 빗물',body,choices:[
        {t:'수건으로 닦아 준다',auto:true,f:()=>{ if(!hi){ add({trust:1}); return nf('{N은} 수건을 받아 들고 욕실 문을 닫았다.',h); }
          add({trust:4,will:-1}); return jn(svl(h,'“…닦아도 또 묻어나.”','“…닦아도 또 배어 나와요.”'),nf('그래도 {N은} 손을 빼지 않았다.',h)); }},
        {t:'같이 비를 맞는다',f:()=>{ add({bond:4,health:-2}); return jn(nf('우산을 접었다. 둘 다 흠뻑 젖었다. 당신의 소매에도 검은 얼룩이 번졌다. {N은} 그것을 오래 보다가 처음으로 웃었다.',h),B?svl(h,'“원한이 빗물에 씻겨 나가는 것 같아.”','“원한이 빗물에 씻겨 나가는 것 같아요.”'):''); }},
        {t:'못 본 척한다',f:()=>{ add({will:1}); return nf('우산을 조금 더 {N} 쪽으로 기울였을 뿐, 아무것도 묻지 않았다.',h); }}]});}},
    {id:'sd_malice',w:2,c:()=>sdOn()&&tierE()!=='불신'&&!S.flags.sdPurged,f:()=>{const {h,m,hi,ev,A}=sdX();
      const body=m?nf('인파 한가운데서 {N이} 한 남자를 노려보았다. 그 남자의 품 안에서 칼자루가 보였다.',h)
        :jn(nf('장날 인파 속에서 {N이} 걸음을 멈췄다.',h),svl(h,'“여기 누가 누굴 죽이고 싶어 해.”','“이 안에 누군가를 해치려는 사람이 있어요.”'),hi?svl(h,'“그 잔에 들어 있던 것들이랑 같은 목소리야. 이제 나한테도 들려.”','“잔 속에 있던 것과 같은 목소리예요. 이제 저에게도 들립니다.”'):'');
      decide({title:'들리는 악의',body,choices:[
        {t:'그 사람을 막는다',f:()=>{ add({will:4,trust:2}); lean('judge',1); return jn(nf('{N이} 남자의 손목을 잡았다. 칼이 바닥에 떨어졌다. 아무도 다치지 않았다.',h),A?'그 겨울에 지운 수만 명 중 한 명만큼은, 오늘 갚았다.':''); }},
        {t:'귀를 막게 한다',auto:true,f:()=>{ add({will:-3,trust:2}); return nf('당신은 {N}의 손을 끌고 인파를 빠져나왔다. 그날 밤 뉴스에 시장 칼부림 기사가 짧게 실렸다.',h); }},
        {t:'어떤 목소리인지 더 들어 본다',f:()=>{ add({bond:-2,will:-4}); lean('cruel',1);
          return jn(nf('{N}의 눈이 점점 검어졌다.',h),ev?svl(h,'{N은} 웃으며 말했다. “…좋은 냄새가 나.”','{N은} 웃으며 말했다. “…달콤한 냄새가 나요.”','{N은} 입꼬리를 올린 채 그 남자에게서 눈을 떼지 않았다.')
            :jn(svl(h,'“…좋은 냄새가 나.”','“…달콤한 냄새가 나요.”','{N은} 침을 삼켰다.'),nf(m?'그러고는 제 입을 손으로 막았다.':'그 말을 한 뒤 {N은} 자기 입을 막았다.',h))); }}]});}},
    {id:'sd_grey',w:2,c:()=>sdOn()&&!!S.flags.cxClaim&&(((S.epi&&S.epi.used)||[]).includes('claim_after')||relYrs()>=3),f:()=>{const {h,m,hi,t}=sdX();
      const body=m?nf('울타리 앞에 작은 돌이 줄지어 놓여 있었다. 밤마다 하나씩 늘었다. {N}의 손끝에 흙이 묻어 있었다.',h)
        :jn(nf('밤마다 {N이} 집을 나선다. 따라가 보니 지워진 도심의 울타리 앞이었다. {N은} 철망에 이마를 대고 서 있었다.',h),hi?jn(nf('당신의 발소리를 듣고도 {N은} 돌아보지 않았다.',h),svl(h,'“여기 있던 사람들 몫으로 내가 걷고 있어.”','“여기 있던 분들의 몫으로 제가 숨 쉬고 있어요.”')):'');
      decide({title:'회색 땅',body,choices:[
        {t:'꽃을 두고 온다',auto:true,f:()=>{ add({will:3,trust:3}); return '둘이서 울타리 밑에 꽃을 두었다. 다음 날 아침, 모르는 누군가가 그 옆에 꽃을 하나 더 두고 갔다.'; }},
        {t:'데리고 돌아온다',f:()=>{ add({trust:2}); return jn(m?nf('당신은 {N}의 손을 잡아끌었다.',h):'“집에 가자.”',nf('{N은} 한참 뒤에 고개를 끄덕였다. 그 뒤로 울타리에 가는 밤은 줄었다. 줄었을 뿐이다.',h)); }},
        {t:'혼자 둔다',f:()=>{ if(t==='불신'){ add({trust:-3}); return nf('당신은 먼저 돌아왔다. 그날 밤 {N은} 돌아오지 않았다.',h); }
          add({will:-1,trust:1}); return nf('당신은 먼저 돌아왔다. {N은} 새벽에 들어와 아무 말 없이 당신 곁에 누웠다.',h); }}]});}},
    {id:'sd_bereaved',w:2,c:()=>sdOn()&&!!S.flags.cxClaim&&relYrs()>=3,f:()=>sdBer(false)},
    {id:'sd_bereaved2',w:3,c:()=>sdOn()&&!!S.flags.sdMove&&S.year>S.flags.sdMove,f:()=>sdBer(true)},
    {id:'sd_child',w:2,c:()=>sdOn()&&!((S.fam&&S.fam.kids)||[]).some(k=>k.hero===S.hero),f:()=>{const {h,m,hi}=sdX();
      const body=jn(nf('동네 개들은 {N을} 보면 짖었고, 아이들은 울음을 터뜨렸다. 한 아이만 달랐다. 그 아이는 매일 {N}의 그림자를 밟으며 놀았다.',h),
        m?nf('아이가 {N}의 손을 잡아끌었다. {N}의 손이 한참 공중에서 멈춰 있다가, 천천히 아이의 손을 쥐었다.',h):hi?jn(svl(h,'“무섭지 않아?”','“무섭지 않니?”'),nf('{N이} 묻자 아이가 말했다. “그림자가 둘이라 더 재밌어.”',h)):'');
      decide({title:'무서워하지 않는 아이',body,choices:[
        {t:'같이 놀게 둔다',auto:true,f:()=>{ add({bond:3,trust:2}); return nf('그해 여름 {N}의 그림자는 조금 옅어진 것 같았다.',h); }},
        {t:'아이 부모에게 인사한다',f:()=>{ add({bond:4,wealth:-1}); return '부모는 처음엔 경계했다. 몇 달 뒤 저녁 초대를 받았다.'; }},
        {t:'멀리하게 한다',f:()=>{ add({will:-2,trust:1}); return jn(svl(h,'“저 아이까지 물들면 안 돼.”','“저 아이까지 물들게 할 수는 없어요.”','{N은} 아이의 손을 살며시 떼어 냈다.'),nf('{N은} 다음 날부터 다른 길로 다녔다.',h)); }}]});}},
    {id:'sd_offer',w:3,c:()=>sdOn()&&S.st.health<=35,f:()=>{const {h,m,hi,ev,B}=sdX();
      const body=m?nf('열에 들떠 눈을 떴다. {N}의 그림자 하나가 당신 이마에 손을 얹으려 했다. 다른 그림자가 그 손목을 붙잡고 있었다.',h)
        :B?jn('열에 들떠 눈을 떴다.',svl(h,'“원한이 말해. 너를 이렇게 만든 걸 갚아 주겠대. 병이든 사람이든.”','“원한이 말해요. 당신을 이렇게 만든 것에게 갚아 주겠다고요. 병이든, 사람이든.”'))
        :jn(nf('열에 들떠 눈을 떴다. 침대 곁의 {N이} 두 겹으로 보였다.',h),svl(h,'“잔이 속삭여. 한 번 더 이루어 주겠대. 네가 낫는 대신 이 도시 어딘가의 누군가가 내일을 잃는대.”','“잔이 속삭여요. 한 번만 더 이루어 주겠다고. 당신이 낫는 대신, 이 도시 누군가의 내일이 사라진대요.”'));
      const take=()=>{ add({health:20,will:-10,trust:ev?2:-4}); lean('cruel',2); S.flags.sdOffer=1;
        return jn(ev?nf('{N은} 기꺼이 그 목소리에 답했다.',h):'',nf('아침에 열이 씻은 듯 내렸다. 그날 저녁 뉴스는 보지 않았다. {N}도 보지 않았다.',h)); };
      decide({title:'한 번 더',body,choices:[
        {t:'거절한다',auto:true,f:()=>{ add({will:6,health:-4,trust:5}); return jn(svl(h,'“…그래. 그럴 줄 알았어.”','“…네. 그러실 줄 알았어요.”'),nf('{N은} 밤새 당신 손을 잡고 있었다. 열은 사흘 뒤에 내렸다.',h)); }},
        {t:'받아들인다',f:take},
        {t:nf('{N}에게 맡긴다',h),f:()=>{ if(hi&&!ev){ add({health:-2,trust:6}); return nf('{N은} 그 목소리를 제 안에 눌러 담았다. 그 대가로 그해 겨울 내내 앓았다.',h); } return take(); }}]});}},
    {id:'sd_anniv1',w:2,c:()=>sdOn()&&relYrs()>=1&&relYrs()<4,f:()=>sdAnniv(1)},
    {id:'sd_anniv5',w:2,c:()=>sdOn()&&relYrs()>=4&&relYrs()<10,f:()=>sdAnniv(5)},
    {id:'sd_anniv10',w:2,c:()=>sdOn()&&relYrs()>=10,f:()=>sdAnniv(10)},
    {id:'sd_relic',w:2,c:()=>sdOn()&&relYrs()>=2&&!S.flags.sdSeal&&!(S.epi&&S.epi.arc&&S.epi.arc.id==='sealing'),f:()=>{const {h,m,hi,ev,A}=sdX(); S.flags.sdRelic=1;
      const body=jn('대행자 둘이 현관에 섰다. “그 몸은 성배에서 흘러나온 잔재입니다. 회수하겠습니다.”',A?'“지워진 도심의 일도 조사 중입니다.”':'',m?nf('{N은} 대행자와 당신 사이에 말없이 섰다. 그림자 하나가 문틀까지 길게 뻗었다.',h):'');
      const fight=()=>{ add({bond:-2}); if(chk('마력·건강',S.st.mana+S.st.health+ri(0,40)+30,160)){ add({will:3}); return jn(nf('{N}의 그림자가 현관을 메웠다. 대행자들은 물러났다.',h),'떠나며 한 사람이 말했다. “다음에는 셋이 옵니다.”'); }
        add({health:-15,trust:4}); return nf('대행자의 칼이 당신의 어깨를 꿰뚫었다. 쓰러진 당신 앞을 {N이} 끝까지 막아섰다. 대행자들은 피를 흘리며 돌아갔다.',h); };
      decide({title:'성배의 잔재',body,choices:[
        {t:'함께 맞선다',d:'마력+건강 판정 · 서번트가 곁에 있다',auto:true,f:fight},
        {t:'정화를 받겠다고 한다',f:()=>{ if(ev) return jn(svl(h,'“이것도 나다.”','“이것도 저입니다.”','{N은} 고개를 저었다.'),'대행자들이 무기를 꺼냈다.',fight());
          S.flags.sdPurged=1; if(hi){ add({will:4,trust:3}); return nf('{N은} 교회 지하에서 사흘을 보냈다. 돌아온 {N}의 그림자는 하나였다. 대신 몸이 쉽게 지쳤다.',h); }
          add({will:2,trust:-3}); return nf('{N은} 당신을 한 번 보고 대행자를 따라나섰다. 사흘 뒤 돌아온 {N은} 한동안 당신과 눈을 마주치지 않았다.',h); }},
        {t:'협상한다',d:'재산 −15',f:()=>{ add({wealth:-15,will:2}); return '교회는 기록을 남기는 조건으로 물러났다. 그 뒤로 해마다 신부 하나가 차를 마시러 온다.'; }}]});}},
    {id:'sd_kid',w:3,c:()=>sdOn()&&!!sdKid(),f:()=>{const {h,m,hi}=sdX(), k=sdKid()||((S.fam&&S.fam.kids)||[]).find(k=>k.hero===S.hero); if(!k) return;
      const body=jn(`해 질 녘, ${k.name}의 그림자가 둘로 갈라져 보였다. 다시 보니 하나였다.`,nf('그날 밤 {N이} 아이 방 앞에서 오래 서 있었다.',h),
        m?nf('이윽고 {N은} 문가에 등을 대고 앉아, 아이의 그림자를 지키듯 밤을 새웠다.',h):hi?svl(h,'“나한테서 간 걸까.”','“저에게서 건너간 걸까요.”'):'');
      decide({title:'아이의 그림자',body,choices:[
        {t:'괜찮다고 말해 준다',auto:true,f:()=>{ add({trust:4,bond:2}); return jn('“그림자가 둘이면, 넘어져도 하나가 받쳐 줄 거야.”',nf(m?'{N은} 처음으로 그 말에 소리 없이 웃었다.':'{N은} 처음으로 그 말에 웃었다.',h)); }},
        {t:'교회에 데려가 본다',f:()=>{ add({will:3,wealth:-2}); return jn('신부는 아이를 오래 들여다보고 말했다. “아무것도 없습니다. 그냥 아이예요.”',nf('돌아오는 길에 {N은} 아이를 업고 걸었다.',h)); }},
        ...(k.age>=10?[{t:'아이에게 그날 이야기를 해 준다',f:()=>{ add({will:2,trust:5}); return jn(nf('아이는 다 듣고 나서 {N}에게 안겼다.',h),'“그래도 우리 집에 와 줘서 고마워.”'); }}]:[])]});}},
    {id:'stay_leave',w:3,"""
rp("    {id:'stay_leave',w:3,", EV)

# 봉인지정 이야기 「두 개의 표본」과 성배의 잔재는 한 생에 하나만
rp("if(p.sv&&!p.cap){ if(!stayHome()){ arcEnd(); log('협회는 몇 해 동안 소식이 없었다. 잊은 것인지 기다리는 것인지는 알 수 없었다.','n'); return; }",
   "if(p.sv&&!p.cap){ if(!stayHome()){ arcEnd(); log('협회는 몇 해 동안 소식이 없었다. 잊은 것인지 기다리는 것인지는 알 수 없었다.','n'); return; }\n"
   "        if(S.flags.sdRelic){ arcEnd(); log('협회는 몇 해 동안 소식이 없었다. 교회가 먼저 다녀간 것을 안 모양이었다.','n'); return; } if(S.flags.stayDark) S.flags.sdSeal=1;   // 11-25: 성배의 잔재와 한 생에 하나만")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)

import i18n
from darkstay_tr import DICT, TPL
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('darkstay 적용', nd, nt)
