"""11-25: 검은 수육의 마지막 — 「검은 수육 사건 시안」 9번 2판 (사용자 결정 11-25: 섞는다 · 늙는 쪽에도 감정선 사건 · 두 길이 갈리는 사건 하나)
- 갈림 「멈춘 얼굴」 sd_fork (수육 5 ~ 9년째, 무게 8): 같이 늙자 → 늙는 몸 / 지금 그대로 → 무너지는 몸 / 네가 정해 → 서번트가 (악 · 광은 무너지는 몸)
  이 사건 전에 정화를 받았거나 끝내 나오지 않으면 늙는 몸(예전 그대로). 무너지는 몸에서 정화를 받으면 그해부터 늙는 몸.
- 늙는 몸: 「흰 것과 검은 것」 sd_age_hair (10년 이후) · 「그날의 몸으로」 sd_age_voice (노환 연작의 넘어짐 뒤, 또는 70세 이후 · 받아들이라고 해도 서번트가 거절)
  떠나는 장면(먼저 가는 길 · 기록으로 떠남) 끝에 「검은 것은 끝내 따라오지 않았다…」 (정화받았으면 「그림자는 마지막까지 하나였다.」)
- 무너지는 몸: 늙는 사건(함께 먹는 나이 · 눈가의 선 · 서로의 머리에 흰 것 문장)과 노환 연작은 나오지 않는다.
  「손끝」 sd_crumble · 「빗질」 sd_crumble2: 해마다 나이에 비례한 확률(손끝 45 → 65세 0 → 100% · 빗질 52 → 72세, 손끝 3년 뒤부터). 에필로그 사건 자리가 다 지난 뒤에도 같은 확률로 굴린다(sdLate)
- 원한의 수육(B, keyRemain)의 마지막(11-25 사용자 결정): 노환 연작 · 진흙으로 자리에 「원한을 돌려주러」(웃으며 헤어진다) · 기록으로 떠나는 해 · 마지막 밤도 B판 문장 · 노환 연작 자리에 「진흙으로」 · 기록으로 떠나는 해에도 흙이 되어
  마스터가 먼저(마지막 밤): 「그 겨울과 같은 얼굴이었다. 손끝만 조금 짧아져 있었다.」 · 숨이 멎은 뒤 그림자가 하나로 돌아와 빛이 되어 흩어진다.
사용: python3 darkend_apply.py <game.html>  (darkstay_apply.py 뒤)"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'sdMud=' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

# 도우미: 함께 사는 생 판정 바로 옆 (같은 자리에서 보인다)
rp("  const stayHome=()=>!!S.flags.stay&&!S.flags.stayAway&&!S.flags.stayDied&&!!S.hero;",
   "  const stayHome=()=>!!S.flags.stay&&!S.flags.stayAway&&!S.flags.stayDied&&!!S.hero;\n"
   "  const sdMud=()=>!!(S&&S.flags&&S.flags.stayDark&&S.flags.sdFork==='mud');   // 11-25: 검은 수육의 「무너지는 몸」 (늙지 않는다)\n"
   "  const sdNoAge=()=>!!(S&&S.flags&&S.flags.stayDark&&S.flags.sdFork!=='age');   // 갈림 전 · 무너지는 몸: 늙는 사건 · 문장을 쓰지 않는다\n"
   "  const sdB=()=>!!(S&&S.flags&&S.flags.stayDark&&S.flags.keyRemain);   // 원한의 수육: 마지막은 원한을 안고 웃으며 헤어진다\n"
   "  const sdA3=h=>S.flags.stayDark&&!sdMud()?nf(S.flags.sdPurged?'그림자는 마지막까지 하나였다.':'검은 것은 끝내 따라오지 않았다. {N은} 사람으로 늙어, 사람으로 떠났다.',h):'';")
# 무너지는 몸: 늙는 사건은 나오지 않는다
rp("  const epiBlock=id=>(id==='survivor'&&!!S.flags.kgEnd)||",
   "  const epiBlock=id=>(sdNoAge()&&id==='stay_agegap')||(id==='survivor'&&!!S.flags.kgEnd)||")
rp("    if(e.id==='b_room'&&S.flags.relNight) return false;",
   "    if(e.id==='b_room'&&S.flags.relNight) return false;\n    if(e.id==='c_line'&&sdNoAge()) return false;   // 11-25: 검은 수육은 갈림(멈춘 얼굴)에서 늙는 몸을 고르기 전까지 늙지 않는다")
rp("return (kgCtx()==='t'&&/수육한 서번트|머리에 흰 것/.test(j))||",
   "return (kgCtx()==='t'&&/수육한 서번트|머리에 흰 것/.test(j))||(sdNoAge()&&/머리에 흰 것|흰 것이 한 올|눈가에 선/.test(j))||")
# 노환 연작 자리: 무너지는 몸은 「진흙으로」, 늙는 몸은 넘어짐 뒤 「그날의 몸으로」
rp("    if(S.flags.oldFall){ if(!step(ri(1,3))) return true; return go('old_place'); }",
   "    if(S.flags.oldFall){ if(!step(ri(1,3))) return true; if(S.flags.stayDark&&!sdMud()&&!S.flags.sdPurged&&!(E.used||[]).includes('sd_age_voice')){ (E.used=E.used||[]).push('sd_age_voice'); sdAgeVoice(); return true; } return go('old_place'); }")
rp("return go('old_fall'); }", "return sdB()?(sdBye(),true):sdMud()?(sdEnd(),true):go('old_fall'); }")
# 떠나는 장면
rp("    const l=m?'':svl(h,x[0],x[1]); log(l?`${h.name}: ${l}`:nf(x[2],h),'voice'); stayDie(); }",
   "    const l=m?'':svl(h,x[0],x[1]); log(l?`${h.name}: ${l}`:nf(x[2],h),'voice'); { const a3=sdA3(h); if(a3) log(a3,'n'); } stayDie(); }")
rp("  function stayFirstLog(){ const h=H_BY[S.hero],",
   "  function stayFirstLog(){ if(sdB()){ log(nf('그해 봄, {N은} 원한을 안고 좌로 돌아갔다. 웃으며 손을 흔들었다.',H_BY[S.hero]),'loss'); stayDie(); return; } if(sdMud()){ log(nf('그해 겨울, {N이} 먼저 떠났다. 그 겨울의 얼굴 그대로, 고운 흙이 되어 흩어졌다.',H_BY[S.hero]),'loss'); stayDie(); return; } const h=H_BY[S.hero],")
rp("stayDie(); return jn(l,nf('{N은} 그날 밤을 넘기지 못했다. 이 세계에서 얻은 몸이 조용히 식어 갔다.',h)); }},",
   "const a3=sdA3(h); stayDie(); return jn(l,nf('{N은} 그날 밤을 넘기지 못했다. 이 세계에서 얻은 몸이 조용히 식어 갔다.',h),a3); }},")
rp("{t:'그 겨울 이야기를 해 준다',k:'loss',f:()=>{ stayDie(); add({bond:2}); return nf('당신은 그 겨울 이야기를 처음부터 했다. {N은} 끝까지 듣다가 잠들었고, 다시 깨지 않았다.',h); }}",
   "{t:'그 겨울 이야기를 해 준다',k:'loss',f:()=>{ const a3=sdA3(h); stayDie(); add({bond:2}); return jn(nf('당신은 그 겨울 이야기를 처음부터 했다. {N은} 끝까지 듣다가 잠들었고, 다시 깨지 않았다.',h),a3); }}")
# 마지막 밤 (마스터가 먼저)
rp("    log(nf('침대 곁에 {N이} 앉아 있다. 함께 늙은 얼굴이었다.',h),'voice');",
   "    log(nf(sdMud()?'침대 곁에 {N이} 앉아 있다. 그 겨울과 같은 얼굴이었다. 손끝만 조금 짧아져 있었다.':'침대 곁에 {N이} 앉아 있다. 함께 늙은 얼굴이었다.',h),'voice');\n"
   "    if(sdB()) log(svl(h,'{N이} 당신 손을 잡고 웃었다. “먼저 가. 이건 내가 좌까지 들고 갈게. 거기서는 무겁지 않아.”','{N이} 당신 손을 잡고 웃었다. “먼저 가세요. 이건 제가 좌까지 들고 갈게요. 거기서는 무겁지 않아요.”','{N이} 당신 손을 잡고 웃었다. 그 겨울 이후 가장 가벼운 얼굴이었다.'),'voice');")
rp("choices:[{t:'남기고 보내 주기',auto:true,f:()=>die(causeFor())}]});",
   "choices:[{t:'남기고 보내 주기',auto:true,f:()=>{ if(stayHome()&&sdB()) log(nf('당신이 떠난 아침, {N}도 현관을 나섰다. 웃는 얼굴이었다고, 이웃이 나중에 말했다.',H_BY[S.hero]),'voice'); else if(stayHome()&&sdMud()) log(nf('당신의 숨이 멎자 {N}의 그림자가 하나로 돌아왔다. 검은 것이 빠져나간 자리에서 {N은} 처음으로 사람처럼 울었다. 그리고 빛이 되어 흩어졌다. 진흙은 남지 않았다.',H_BY[S.hero]),'voice'); die(causeFor()); }}]});")
# 정화를 받으면 늙는 몸으로
rp("S.flags.sdPurged=1; if(hi){ add({will:4,trust:3}); return nf('{N은} 교회 지하에서 사흘을 보냈다. 돌아온 {N}의 그림자는 하나였다. 대신 몸이 쉽게 지쳤다.',h); }",
   "S.flags.sdPurged=1; const ag=S.flags.sdFork==='mud'?(S.flags.sdFork='age','정화받은 몸은 그해부터 나이를 먹기 시작했다.'):(S.flags.sdFork=S.flags.sdFork||'age',''); if(hi){ add({will:4,trust:3}); return jn(nf('{N은} 교회 지하에서 사흘을 보냈다. 돌아온 {N}의 그림자는 하나였다. 대신 몸이 쉽게 지쳤다.',h),ag); }")
rp("add({will:2,trust:-3}); return nf('{N은} 당신을 한 번 보고 대행자를 따라나섰다. 사흘 뒤 돌아온 {N은} 한동안 당신과 눈을 마주치지 않았다.',h); }},",
   "add({will:2,trust:-3}); return jn(nf('{N은} 당신을 한 번 보고 대행자를 따라나섰다. 사흘 뒤 돌아온 {N은} 한동안 당신과 눈을 마주치지 않았다.',h),ag); }},")

HELP = r"""  // 11-25: 검은 수육의 마지막 — 그날의 몸으로(늙는 몸) · 진흙으로(무너지는 몸)
  const sdAgeVoice=()=>{ const {h,m,ev,B}=sdX();
    const body=m?nf('{N}의 주름진 손등 위로 검은 것이 한 번 번졌다가 물러갔다. {N은} 그것을 당신에게 보여 주었다.',h)
      :jn(nf('밤에 {N이} 당신을 깨웠다.',h),B?svl(h,'“원한이 말해. 다시 그날처럼 늙지 않게 해 주겠대.”','“원한이 말해요. 다시 그날처럼 늙지 않게 해 주겠대요.”'):svl(h,'“잔이 또 말해. 그 겨울의 몸으로 돌려주겠대.”','“잔이 또 말해요. 그 겨울의 몸으로 돌려주겠대요.”'));
    decide({title:'그날의 몸으로',body,choices:[
      {t:'같이 늙자고 한다',auto:true,f:()=>{ add({trust:5,will:3}); return jn(svl(h,'“…그래. 그 말이 듣고 싶었어.”','“…네. 그 말씀이 듣고 싶었어요.”','{N은} 당신 손을 오래 쥐고 있었다.'),'그 뒤로 그 목소리는 다시 들리지 않았다.'); }},
      {t:'네가 정하라고 한다',f:()=>{ add({trust:3}); return ev?jn(svl(h,'{N은} 웃었다. “…조금은 아깝네.”','{N은} 웃었다. “…조금은 아깝네요.”','{N은} 웃으며 고개를 저었다.'),'그래도 그 목소리에 답하지는 않았다.')
        :svl(h,'{N은} 한참 창밖을 보다가 말했다. “너만 늙게 두는 건 싫어.”','{N은} 한참 창밖을 보다가 말했다. “당신만 늙게 두는 건 싫어요.”','{N은} 한참 창밖을 보다가 고개를 저었다.'); }},
      {t:'받아들이라고 한다',f:()=>{ add({trust:-2,bond:2}); return svl(h,'{N은} 고개를 저었다. “그럼 너를 혼자 늙게 두는 거잖아.”','{N은} 고개를 저었다. “그럼 당신을 혼자 늙게 두는 거잖아요.”','{N은} 고개를 저었다. 오래, 천천히.'); }}]}); };
  const sdBye=()=>{ const {h,m}=sdX();
    const body=m?nf('어느 봄날, {N은} 현관에 서서 손을 내밀었다. 손바닥에 검은 것이 고여 있었다. 그리고 웃었다. 처음 보는 얼굴이었다.',h)
      :jn(nf('어느 봄날, {N이} 현관에 섰다. 짐은 없었다. 해마다 몸 안의 것이 무거워졌다고 했다.',h),svl(h,'“이제 이걸 가지고 돌아갈 때야. 여기 더 두면 네 마당까지 검게 물들 거야.”','“이제 이것을 가지고 돌아갈 때예요. 여기 더 두면 당신의 마당까지 검게 물들 거예요.”'));
    decide({title:'원한을 돌려주러',body,choices:[
      {t:'웃으며 배웅한다',auto:true,k:'loss',f:()=>{ stayDie(); add({will:4}); return jn('“그 겨울엔 내가 울었지.”',svl(h,'{N이} 웃었다. “그러니까 이번엔 웃으면서 가기로 했어.”','{N이} 웃었다. “그러니까 이번엔 웃으면서 가기로 했어요.”','{N이} 웃었다.'),nf('문이 닫히기 전, {N은} 한 번 손을 흔들었다. 그 손은 끝까지 검지 않았다.',h)); }},
      {t:'같이 걷는다',k:'loss',f:()=>{ stayDie(); add({bond:3}); return jn(nf('둘이 동네 끝까지 걸었다. 갈림길에서 {N이} 걸음을 멈췄다.',h),svl(h,'“여기서부터는 혼자 갈게.” 당신은 손을 놓았다.','“여기서부터는 혼자 갈게요.” 당신은 손을 놓았다.','{N은} 당신 손을 한 번 쥐었다가 놓았다.'),'돌아보지 않는 등이 그 겨울보다 가벼워 보였다.'); }},
      {t:'같이 들게 해 달라고 한다',k:'loss',f:()=>{ stayDie(); add({trust:3}); return jn(svl(h,'{N은} 웃으며 고개를 저었다. “이건 원래 내 몫이야. 네 덕분에 잠깐 내려놓고 살았을 뿐이야.”','{N은} 웃으며 고개를 저었다. “이건 원래 제 몫이에요. 당신 덕분에 잠깐 내려놓고 살았을 뿐이에요.”','{N은} 웃으며 고개를 저었다. 그리고 제 가슴을 두 번 두드렸다.'),nf('{N}의 윤곽이 봄볕 속으로 옅어졌다.',h)); }}]}); };
  const sdEnd=()=>{ const {h,m}=sdX();
    const body=m?nf('{N은} 늙지 않았다. 대신 어느 해부터 손끝이 조금씩 무너졌다. 아침마다 이불에 검은 흙이 묻어났다. {N은} 마지막까지 소리를 내지 않았다.',h)
      :jn(nf('{N은} 늙지 않았다. 대신 어느 해부터 손끝이 조금씩 무너졌다. 아침마다 이불에 검은 흙이 묻어났다.',h),svl(h,'“사람처럼 늙고 싶었는데. 나는 이렇게 끝나나 봐.”','“사람처럼 늙어 보고 싶었어요. 저는 이렇게 끝나나 봐요.”'));
    decide({title:'진흙으로',body,choices:[{t:'그 손을 잡는다',auto:true,k:'loss',f:()=>{ stayDie();
      return m?nf('흩어지기 직전, {N은} 당신 손바닥에 손가락으로 무언가를 썼다. 그리고 고운 흙이 되어 흩어졌다. 그 흙에서 이듬해 봄 꽃이 피었다.',h)
        :nf('마지막 날, {N은} 당신 손을 잡은 채 고운 흙이 되어 흩어졌다. 그 흙에서 이듬해 봄 꽃이 피었다.',h); }}]}); };
  const EPI_POOL=["""
rp("  const EPI_POOL=[", HELP)

EV = r"""    {id:'sd_fork',w:8,c:()=>sdOn()&&!S.flags.sdFork&&!S.flags.sdPurged&&relYrs()>=5&&relYrs()<=9,f:()=>{const {h,m,ev,B,t}=sdX();
      const say=w=>svl(h,`“이 몸은 그 겨울에 멈춰 있어. ${w}이 붙잡고 있는 거야. 놓게 하면 나도 너처럼 늙을 거야. 대신 이것도 같이 빠져나가겠지.”`,`“이 몸은 그 겨울에 멈춰 있어요. ${w}이 붙잡고 있는 거예요. 놓게 하면 저도 당신처럼 늙을 거예요. 대신 이것도 함께 빠져나가겠지요.”`);
      const body=jn(nf('수육한 날이 돌아와 사진을 찍었다. 다섯 해 전 사진과 나란히 놓자, 당신만 달라져 있었다. {N은} 그 겨울의 얼굴 그대로였다.',h),
        m?nf('{N은} 사진 속 제 얼굴을 손끝으로 짚고, 당신의 얼굴을 짚었다. 그리고 당신을 보았다.',h):t==='불신'?nf('{N은} 사진을 엎어 놓고 방으로 들어갔다.',h):say(B?'원한':'잔'));
      const age=()=>{ S.flags.sdFork='age'; add({trust:4,will:2}); return nf('그날 밤 {N은} 오래 앓았다. 그해 겨울, {N}의 눈가에 처음으로 잔주름이 생겼다.',h); };
      const mud=()=>{ S.flags.sdFork='mud'; add({bond:3}); return nf('{N은} 고개를 끄덕였다. 그 겨울의 얼굴로 곁에 남기로 했다. 그것이 무엇과 바꾸는 일인지, 그때는 둘 다 몰랐다.',h); };
      decide({title:'멈춘 얼굴',body,choices:[
        {t:'같이 늙자고 한다',auto:true,f:age},
        {t:'지금 그대로 있어 달라고 한다',f:mud},
        {t:'네가 정하라고 한다',f:()=>ev?jn(svl(h,'“붙잡고 있는 건 나야. 놓을 생각 없어.”','“붙잡고 있는 건 저예요. 놓을 생각 없어요.”','{N은} 사진을 서랍 깊이 넣었다.'),mud())
          :jn(svl(h,'“너와 같은 걸음으로 걷고 싶어.”','“당신과 같은 걸음으로 걷고 싶어요.”','{N은} 당신 손을 잡아 제 눈가에 대었다.'),age())}]});}},
    {id:'sd_age_hair',w:2,c:()=>sdOn()&&!sdMud()&&!S.flags.sdPurged&&relYrs()>=10,f:()=>{const {h,m,hi}=sdX();
      const body=jn(nf('{N}의 머리에 흰 것이 섞이기 시작했다. 이상한 일이었다. 흰 것이 늘수록 {N}의 그림자는 옅어졌다.',h),
        m?nf('{N은} 거울 앞에서 흰 머리카락 한 올을 손끝에 감고, 거울 속 머리와 발치의 그림자를 번갈아 보았다.',h):hi?svl(h,'“늙는 만큼 그게 빠져나가는 것 같아.”','“나이를 먹는 만큼, 그것이 빠져나가는 것 같아요.”'):'');
      decide({title:'흰 것과 검은 것',body,choices:[
        {t:'같이 거울을 본다',auto:true,f:()=>{ add({bond:3,trust:2}); return '거울 속 두 사람 다 머리가 희끗했다.'; }},
        {t:'흰머리를 뽑아 준다',f:()=>{ add({trust:3}); return svl(h,'“뽑지 마. 이게 내가 사람이라는 증거야.”','“뽑지 마세요. 이게 제가 사람이라는 증거예요.”','{N이} 당신 손을 막고 고개를 저었다.'); }},
        {t:'염색약을 사 온다',f:()=>{ add({will:1}); return nf('{N은} 상자를 한참 보다가 서랍에 넣었다. 끝내 열지 않았다.',h); }}]});}},
    {id:'sd_age_voice',w:3,c:()=>sdOn()&&!sdMud()&&!S.flags.sdPurged&&S.age>=70,f:()=>sdAgeVoice()},
    {id:'sd_crumble',get w(){ return 40*sdP1(S.age); },c:()=>sdOn()&&sdMud()&&sdP1(S.age)>0&&relYrs()>=12,f:()=>{const {h,m,hi}=sdX(); S.flags.sdCrA=S.age;
      const body=jn(nf('{N}의 얼굴은 그 겨울 그대로였다. 당신만 늙었다. 어느 아침, {N}의 손끝이 찻잔 손잡이에 검은 흙을 남겼다.',h),
        m?nf('{N은} 흙이 묻은 손끝을 오래 내려다보다가 장갑을 끼었다.',h):hi?svl(h,'“늙지 않는 대신 이렇게 되는 건가 봐.”','“늙지 않는 대신, 이렇게 되나 봐요.”'):'');
      decide({title:'손끝',body,choices:[
        {t:'그 손을 잡는다',auto:true,f:()=>{ add({trust:4,will:-2}); return '손바닥에 흙이 묻었다. 당신은 손을 닦지 않았다.'; }},
        {t:'고칠 길을 찾아다닌다',f:()=>{ add({wealth:-5,bond:3}); return nf('몇 해를 다녔다. 의사도 신부도 고개를 저었다. {N은} 매번 따라와 주었다.',h); }},
        {t:'아무 말 하지 않는다',f:()=>{ add({will:-1}); return nf('그날부터 {N은} 장갑을 끼고 차를 마셨다.',h); }}]});}},
    {id:'sd_crumble2',get w(){ return 40*sdP2(S.age); },c:()=>sdOn()&&sdMud()&&sdP2(S.age)>0&&((S.epi&&S.epi.used)||[]).includes('sd_crumble'),f:()=>{const {h,m,t}=sdX();
      const body=jn(nf('{N이} 당신의 흰머리를 빗겨 주었다. 빗 사이로 검은 흙이 조금 떨어졌다. 당신 것이 아니었다.',h),
        m?nf('{N은} 빗을 내려놓고, 당신의 흰머리에 제 이마를 오래 대고 있었다.',h):t!=='불신'?svl(h,'“너는 늙어 가는구나. 나는 줄어드는데.”','“당신은 늙어 가시네요. 저는 줄어드는데요.”'):'');
      decide({title:'빗질',body,choices:[
        {t:'같은 데로 가는 거라고 한다',auto:true,f:()=>{ add({trust:4}); return nf('{N은} 대답 대신 빗질을 마저 했다. 아주 천천히.',h); }},
        {t:'이번엔 내가 빗겨 준다고 한다',f:()=>{ add({bond:4,will:-1}); return nf('{N}의 머리카락은 그 겨울처럼 검고 부드러웠다. 빗에 흙이 묻어 나오지 않을 때까지 오래 빗었다.',h); }}]});}},
    {id:'sd_rain',w:2,"""
rp("    {id:'sd_rain',w:2,", EV)

# 갈림은 거의 반드시: 열 해(C) 구간에서 수육 5년째가 되면 그해 바로 · 그 뒤(예전 방식)에서는 무게를 크게
rp("    E.cy++; E.k++;\n    // 결혼한 뒤의 아이",
   "    E.cy++; E.k++;\n"
   "    if(sdOn()&&!S.flags.sdFork&&!S.flags.sdPurged&&relYrs()>=5&&!E.arc&&!E.relNext&&!(E.used||[]).includes('sd_fork')){ passYears(1); if(S.dead) return true; const x=EPI_POOL.find(x=>x.id==='sd_fork'); if(x&&x.c()){ (E.used=E.used||[]).push('sd_fork'); ep2YrLine(); x.f(); } return true; }   // 11-25: 검은 수육의 갈림 「멈춘 얼굴」\n"
   "    // 결혼한 뒤의 아이")
rp("{id:'sd_fork',w:8,c:()=>sdOn()&&!S.flags.sdFork&&!S.flags.sdPurged&&relYrs()>=5&&relYrs()<=9,",
   "{id:'sd_fork',w:30,c:()=>sdOn()&&!S.flags.sdFork&&!S.flags.sdPurged&&relYrs()>=5&&relYrs()<=14,")

# 무너지는 몸의 「손끝」(55세) · 「빗질」(65세)은 에필로그 사건 자리(5 ~ 7번)가 다 지난 뒤에도 그 나이에 꼭 온다 (노환 연작 · 진흙으로보다 먼저)
rp("    if(E.i===EPI_START.length+E.n&&!E.arc&&relLate()) return;",
   "    if(E.i===EPI_START.length+E.n&&!E.arc&&sdLate()) return;   // 11-25: 검은 수육 · 무너지는 몸의 늦은 사건\n"
   "    if(E.i===EPI_START.length+E.n&&!E.arc&&relLate()) return;")
rp("  const sdEnd=()=>{",
   "  // 해마다 나올 확률: 손끝 45세 0 → 55세 50% → 65세 100% · 빗질 52세 0 → 62세 50% → 72세 100% (손끝에서 3년 뒤부터)\n"
   "  const sdP1=a=>Math.max(0,Math.min(1,(a-45)/20)), sdP2=a=>S.flags.sdCrA!=null&&a>=S.flags.sdCrA+3?Math.max(0,Math.min(1,(a-52)/20)):0;\n"
   "  const sdLate=()=>{ const E=S.epi; if(!sdMud()||!stayHome()||S.pending) return false; const u=E.used||(E.used=[]);\n"
   "    const go=(id,age)=>{ const due=age-S.age; if(due>0){ passYears(due); if(S.dead||!stayHome()) return true; } u.push(id); const x=EPI_POOL.find(x=>x.id===id); if(x&&x.c()) x.f(); return true; };\n"
   "    const roll=p=>{ for(let a=S.age+1;a<=104;a++) if(ch(p(a))) return a; return null; };   // 해마다 나이에 비례한 확률로 굴린 것과 같다\n"
   "    if(!u.includes('sd_crumble')){ const a=roll(sdP1); return a!=null&&go('sd_crumble',a); }\n"
   "    if(!u.includes('sd_crumble2')){ const a=roll(sdP2); return a!=null&&go('sd_crumble2',a); }\n"
   "    return false; };\n"
   "  const sdEnd=()=>{")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
from darkend_tr import DICT, TPL
s, nd, nt = i18n.add(s, DICT, TPL)
open(P, 'w', encoding='utf-8').write(s)
print('darkend 적용', nd, nt)
