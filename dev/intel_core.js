  /* ---------- 정보 · 노출 통일 · 지명도 (intel_apply, 11-23 상세안 6판) ----------
     모든 조는 다른 조에 대해 거처(L) · 마스터(M) · 서번트(S) · 동향(T) 네 정보를 0~100으로 가진다.
       우리 → NPC: p.iL · p.iM · p.intel(서번트) · p.iT   NPC → 우리: p.k={L,M,S,T} (p.kMax: 지금까지 가장 높았던 값 = 연 단계)
       NPC → NPC: a.know[b] (한 값)   노출(w.exposure) = 살아 있는 NPC 조가 우리에 대해 아는 정도(네 정보 평균)의 평균
     위기 존재(검은 성배 · BB · 키아라)는 정보를 쌓지 않고 존재의 성격대로 본다(cxK). */
  const FAME=__FAME__;
  const FAME_F={EX:100,A:80,B:60,C:40,D:20,E:0};
  const fameGr=h=>FAME[(h&&h.id)||h]||'C';
  const fameF=h=>FAME_F[fameGr(h)];
  const fameP=h=>11*Math.pow(fameF(h)/100,1.5);         // 전투력 보정 EX +11 · A +7.9 · B +5.1 · C +2.8 · D +1 · E 0 (11-23: 8 → 11, 4,000생에서 EX가 예전 대비 −2.3%p라서)
  const fameX=h=>.3+1.4*fameF(h)/100;                    // 「알고 있다」 배율 EX ×1.7 ~ E ×0.3
  const fameG=h=>.7+.6*fameF(h)/100;                     // 서번트 정보가 오르는 속도 EX ×1.3 ~ E ×0.7
  const fameNm=h=>95-30*fameF(h)/100;                    // 진명 · 보구 단계 EX 65 · B 77 · E 95
  const FAME_TXT={EX:'이름이 널리 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다',A:'이름이 널리 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다',B:'이름이 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다',C:'이름이 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다',D:'이름이 덜 알려져 힘은 덜 받지만, 정체가 새어도 약점이 잘 드러나지 않는다',E:'이름이 덜 알려져 힘은 덜 받지만, 정체가 새어도 약점이 잘 드러나지 않는다'};
  const skHas=(h,n)=>!!h&&skillsOf(h).some(x=>x.n===n);
  const skR=(h,n)=>{ if(!h) return 0; const x=skillsOf(h).find(s=>s.n===n); if(!x) return 0; const v=RANKV[x.r]; return isFinite(v)?v:4; };
  const mukan=h=>skHas(h,'무관의 무예');
  // 서번트 스킬: 이 서번트에 대해 상대가 얻는 정보를 줄인다 (sit: caught 들킴 · seen 거리에서 보임 · np 보구 · fight 싸움 · raid 습격 · talk 대화 · pub 소문)
  function hideF(h,t,sit){ if(!h) return 1; let f=1;
    if(t==='S'){ if(['caught','seen','np'].includes(sit)) f*=Math.max(0,Math.min(1-.08*skR(h,'기척차단'),1-.04*Math.max(skR(h,'인술'),skR(h,'환술'),skR(h,'5월의 왕'))));
      if(skHas(h,'스스로의 영광을 위해서가 아니라')||skHas(h,'부정을 숨기는 투구')) f*=.7;
      if(sit==='caught'&&skHas(h,'변화(잠입 특화)')) f*=.5; }
    if((t==='S'||t==='M')&&(sit==='fight'||sit==='raid')&&skHas(h,'정보 말소')) f*=.2;
    return Math.max(0,f); }
  // 마안: 우리(S.gift) 또는 NPC 마스터(p.gift)
  const eyeG=g=>g?GIFT_F[g.gr]*(g.ctl!=null?[.7,1,1.3][g.ctl||0]:1):0;
  function eyeHide(g,t,sit){ if(!g) return 1; const G=eyeG(g); let f=1;
    if((sit==='caught'||sit==='talk')&&g.id==='charm'&&t==='M') f*=1-.05*G;
    if(sit==='caught'&&g.id==='bind') f*=1-.04*G;
    if(sit==='caught'&&g.id==='compel'&&(t==='M'||t==='S')) f*=1-.06*G;
    if(sit==='duel'&&g.id==='flame'&&t==='M') f*=1+.04*G;
    return f<1?Math.max(.5,f):f; }
  const eyeTalk=g=>!g?0:g.id==='charm'?2*eyeG(g):g.id==='compel'?3*eyeG(g):0;
  function npcGiftRoll(p){ const m=['exec','noble','fallen'].includes(p.aid)?1.5:1; if(!ch(.03*m)) return null;
    const ks=Object.keys(GIFTS).filter(k=>k!=='blood'||['executor','burial','priest'].includes(p.aid)); const id=wpick(ks,k=>GIFTS[k].w||1)||'charm'; const [g0,g1]=GIFTS[id].g; return {id,gr:ri(g0,g1),ctl:1}; }
  // NPC가 우리에 대해 가진 값
  // 감독관 통지: 이름이 실린 조의 동향을 모두가 얻는다 (+15)
  function kNotice(t){ const w=W(); if(!w||!w.pairs||typeof t!=='string') return;
    for(const p of w.pairs){ if(!p.alive||p.cx) continue; const c=cn(p); if(!c||c.includes('???')) continue;
      if(t.includes(c+' 조')||t.includes(c+'(')) addIntel(p,15,'allyT'); }
    if(t.includes('당신')) kAdd('T',15,'all','pub'); }
  // 상대 마스터의 마안 (마스터 결투): 슬롯이 맞으면 결투 점수, 쓰는 모습을 보면 마스터 정보 +10
  const npcGiftDuel=(e,k)=>{ const g=e&&e.gift; if(!g) return 0; const G_=GIFTS[g.id]; return (((G_.slot&&G_.slot[k])||0)+(G_.all||0))*eyeG(g); };
  // 마안을 쓰는 모습은 보이지만, 종류는 그 마스터 정보가 70 이상일 때만 안다
  const EYE_TH=70;
  function npcEyeShow(e,ek){ const g=e.gift; if(!g||npcGiftDuel(e,ek)<=0) return false; e.eyeSeen=1; addIntel(e,10,'raidM');
    log((e.iM||0)>=EYE_TH?`${e.mname}의 눈이 빛났다. 「${GIFTS[g.id].n}」.`:`${e.mname}의 눈이 빛났다.`,'enemy'); return true; }
  function kInit(p){ if(!p) return {L:0,M:0,S:0,T:0}; if(p.cx) return {L:cxK(p,'L'),M:cxK(p,'M'),S:cxK(p,'S'),T:cxK(p,'T')};
    if(!p.k){ const w=W(), b=Math.min(60,w.exposure||0); p.k={L:b,M:b,S:b,T:0}; p.kMax={...p.k}; }
    if(p.iL===undefined){ const v=p.intel||0; p.iL=p.known?Math.max(30,v):Math.min(29,v); p.iM=p.wishKnown?Math.max(50,v):p.known?Math.min(49,v):Math.min(29,v); p.iT=0; }
    if(p.gift===undefined) p.gift=npcGiftRoll(p);
    return p.k; }
  const kOf=(p,t)=>p&&p.cx?cxK(p,t):kInit(p)[t]||0;
  const kMaxOf=(p,t)=>p&&p.cx?cxK(p,t):(kInit(p),p.kMax[t]||0);
  const kn=p=>{ const k=p&&p.cx?{L:0,M:cxK(p,'M'),S:cxK(p,'S'),T:0}:kInit(p); return (k.L+k.M+k.S+k.T)/4; };
  function cxK(u,t){ const w=W(), base=w.exposure||0;
    if(u.bx||u.cx==='sent'||u.aid==='kiara'){ if(t==='M') return 100; if(t!=='S') return 0; let v=base; for(const p of w.pairs||[]) if(p.alive&&p.k) v=Math.max(v,p.k.S||0); return v; }   // 키아라: 마스터는 다 알고, 서번트는 센티넬 · 수녀가 각 조에서 모은 것 중 가장 높은 값
    if(u.cx==='bb'){ let v=base; for(const p of w.pairs||[]) if(p.alive&&p.k) v=Math.max(v,p.k[t]||0); return t==='L'||t==='T'?0:v; } // BB: 기록을 열람한다
    let v=base; for(const p of w.pairs||[]) if(!p.alive&&p.k) v=Math.max(v,p.k[t]||0); return t==='L'||t==='T'?0:v; }   // 검은 성배: 삼켜진 조의 기억
  function kRecalc(){ const w=W(); if(!w||!w.pairs) return; const L=w.pairs.filter(p=>p.alive&&!p.cx); if(!L.length) return;
    w.exposure=Math.round(L.reduce((a,p)=>a+kn(p),0)/L.length); }
  const kLoc=p=>!!p&&!p.cx&&(kMaxOf(p,'L')>=30||(W().exposure||0)>=60);
  // 상대 p가 우리에 대해 v만큼 얻는다
  function kGain(p,t,v,sit){ if(!p||p.cx||!p.alive) return 0; const k=kInit(p), h=hero();
    if(v>0){ if(t==='S'){ v*=fameG(h)*hideF(h,'S',sit); }
      if(t==='M'&&(sit==='fight'||sit==='raid')) v*=hideF(h,'M',sit);
      const g=giftOn(); v*=eyeHide(g,t,sit); if(sit==='caught'&&g&&g.id==='future'&&ch(.03*giftF())) v=0;
      const l0=p.kMax.L; k[t]=clamp(k[t]+v); p.kMax[t]=Math.max(p.kMax[t]||0,k[t]);
      if(t==='L'&&l0<30&&p.kMax.L>=30&&p.known&&W().heroAlive) log(`${pName(p)} 조가 아군의 거처 정보를 획득한 것 같다.`,'war'); }
    else k[t]=clamp(k[t]+v);
    return v; }
  function kAdd(t,v,to,sit){ const w=W(); if(!w||!w.pairs||!v) return; let T=null;
    if(typeof to==='function'){ try{ T=to(); }catch(e){ T=null; } if(T&&!Array.isArray(T)) T=[T]; if(T) T=T.filter(x=>x&&x.alive&&!x.cx); if(!T||!T.length) to='near'; }
    if(!T){ const L=w.pairs.filter(p=>p.alive&&!p.cx); T=to==='near'?shuffle(L).slice(0,ri(1,2)):L; }
    for(const p of T) for(const x of (t==='A'?['L','M','S','T']:[t])) kGain(p,x,v,sit);
    kRecalc(); }
  function kMove(){ const w=W(); for(const p of w.pairs||[]) if(p.alive&&!p.cx){ kInit(p); p.k.L=Math.min(p.k.L,29); p.kMax.L=Math.min(p.kMax.L,29); } kRecalc(); if(w.heroAlive) log('옮긴 거처는 아직 아무도 모른다.','n'); }
  function kAltar(v){ const w=W(); for(const p of w.pairs||[]) if(p.alive&&!p.cx){ kInit(p); p.k.L=Math.max(p.k.L,50); p.kMax.L=Math.max(p.kMax.L,p.k.L); kGain(p,'L',v,'pub'); } kRecalc(); log('성배가 내려앉을 자리다. 이제 모든 조가 이곳을 안다.','war'); }
  function kRecon(v){ const w=W(); for(const p of w.pairs||[]) if(p.alive&&!p.cx){ kInit(p); p.k.S=v; p.kMax.S=v; } w.exposure=v; kRecalc(); }
  // 상대가 우리를 정찰한다 (정찰 · 라이더 탈것 · 고지): 거처 +20 · 서번트 +10 · 동향 +15
  function kScoutBy(p,how){ if(!p||!p.alive) return; const w=W(), ph=H_BY[p.hero], c=skR(ph,'천리안')*2, hid=w.hid?.5:1;
    kGain(p,'L',(20+c)*hid,'scout'); kGain(p,'S',10*hid,'seen'); kGain(p,'T',15+c,'scout');
    const g=p.gift; let d=.2+Math.min(w.fort||0,60)*.004+SV(hero(),'insight')*.02+(artLv('astro')>=2?.1:0)+(giftIs('jinx')?.03*giftF():0)-(g&&g.id==='future'?.03*eyeG(g):0);
    if(how!=='rider'&&w.heroAlive&&ch(Math.max(.05,Math.min(.8,d)))){ log(p.known?`${pName(p)} 조가 거처를 엿보고 간 것 같다. 기척이 남아 있었다.`:'누군가 거처를 엿보고 간 것 같다. 기척이 남아 있었다.','war');
      addIntel(p,Math.round(10*eyeHide(g,'S','caught')),'sight'); }
    kRecalc(); }
  // NPC의 밤: 우리 거처를 모르는 조일수록 우리를 찾아 나선다
  function kScoutNight(){ const w=W(); if(!w.heroAlive||w.ended) return;
    for(const p of contracted()){ if(p.ally||p.truce||(p.truceN>0)||(p.halt>0)||p.cx||p.bxNun) continue; kInit(p);
      const q=Math.min(.8,2*(.06+w.day*.012+({hunter:.08,cunning:.08,reckless:.04,proud:.03}[p.tac]||0)+(['rider','shadow'].includes(p.cls)?.06:0))*(p.kMax.L<30?1.6:.6));
      if(ch(q)) kScoutBy(p,'night'); } }
  // 싸움이 끝나면 서로 알게 된다 (endBattle)
  function kFight(b){ const e=b.e; if(!e||e.cx) return; const h=hero(), raid=!!(b.ctx.defend||b.ctx.attack||b.ctx.ambushed);
    kGain(e,'S',20,'fight'); kGain(e,'T',20,'fight'); if((b.artN||0)>0) kGain(e,'S',25,'fight'); if(raid) kGain(e,'M',10,'raid');
    addIntel(e,20+(SV(h,'reveal')?3*SV(h,'reveal'):0),'fight'); if(raid) addIntel(e,10,'raidM'); kRecalc(); }
  // 마스터 결투에서 드러나는 것
  function kDuel(e,mine){ const g=giftOn(); kGain(e,'M',mine==='gun'?10:5,'duel'); if(mine==='gun') kAdd('M',10,'near','duel');
    if(g&&giftDuel(mine)>0){ kGain(e,'M',10,'pub'); e.kEye=1; if(g.id==='stone') kAdd('M',5,'all','pub'); } kRecalc(); }
  // 하루가 바뀔 때: 동향은 낡는다 · 동맹은 서로를 안다
  function kDay(){ const w=W(); for(const p of w.pairs||[]){ if(!p.alive||p.cx) continue; kInit(p);
      p.k.T=Math.max(0,p.k.T-10); p.iT=Math.max(0,(p.iT||0)-10);
      if(p.ally&&!p.kAl){ p.kAl=1; for(const x of ['L','M','S','T']) kGain(p,x,30,'ally'); addIntel(p,30,'ally'); }
      if(p.ally||p.truce){ kGain(p,'T',10,'ally'); addIntel(p,10,'allyT'); } }
    kRecalc(); }
  // NPC끼리: 아는 만큼 싸움에서 유리하다(서번트 정보와 같은 식)
  const npcKB=(a,b)=>{ if(!a||!b||b.cx) return 0; const v=npcKnow(a,b); return v>=30?v*.11*fameX(H_BY[b.hero]):0; };
  // 「알고 있다」 보정: 서번트 정보 30 이상부터 정보 × 0.11 × 지명도 배율
  const kBon=(v,h)=>v>=30?v*.11*fameX(h)*(mukan(h)?.7:1):0;
  const kVsMe=e=>kBon(kOf(e,'S'),hero());
  const kNP=e=>kMaxOf(e,'S')>=fameNm(hero());
  // 정보가 오르는 갈래: 행동마다 어느 정보가 오르는가
  const INFO_SPLIT={trace:{L:1,M:.25,T:.25},talk:{M:1,T:.25},btalk:{S:1},sight:{S:1},fight:{S:1,T:1},watch:{S:1,T:1},raid:{S:1,M:.6},raidM:{M:1},ally:{L:1,M:1,S:1,T:1},allyT:{T:1},def:{L:1,M:1,S:1,T:.5}};
  const INFO_SIT={watch:'seen',sight:'fight',fight:'fight',raid:'raid',raidM:'raid',talk:'talk',btalk:'talk'};
  function kView(p){ if(!p) return null; const k=p.cx?{L:0,M:cxK(p,'M'),S:cxK(p,'S'),T:0}:kInit(p); return {L:Math.round(k.L),M:Math.round(k.M),S:Math.round(k.S),T:Math.round(k.T),kn:Math.round(kn(p)),loc:kLoc(p),cx:!!p.cx}; }
  function iSync(p){ if(!p||p.cx) return; if(p.known&&(p.iL||0)<30) p.iL=30; if(p.wishKnown&&(p.iM||0)<50) p.iM=50; }   // 다른 길로 거처 · 소원을 알게 된 경우
  function iView(p){ if(!p) return null; kInit(p); iSync(p); const th=H_BY[p.hero]; return {L:Math.round(p.iL||0),M:Math.round(p.iM||0),S:Math.round(p.intel||0),T:Math.round(p.iT||0),nm:Math.round(fameNm(th)),snap:p.iSnap||null,eye:p.gift&&(p.iM||0)>=EYE_TH?GIFTS[p.gift.id].n:p.gift&&p.eyeSeen?'?':'',day:W().day}; }
  function kTop(){ const w=W(); const L=(w.pairs||[]).filter(p=>p.alive&&!p.cx); if(!L.length) return null; const p=L.slice().sort((a,b)=>kn(b)-kn(a))[0]; return {i:p.i,name:cn(p),S:Math.round(kOf(p,'S')),kn:Math.round(kn(p))}; }
  function addIntel(t,g,why){ if(!t) return;
    if(t.cx){ t.intel=clamp(t.intel+g); if(t.intel>=45) clsReveal(t,'모은 단서를 맞춰 보았다. '); kReveal(t,why); return; }
    kInit(t); iSync(t); const D=INFO_SPLIT[why]||INFO_SPLIT.def, th=H_BY[t.hero], h=hero(), sit=INFO_SIT[why]||'';
    if(g>0){
      if(D.L) t.iL=clamp((t.iL||0)+g*D.L+(why==='trace'?2*skR(h,'천리안')+(giftIs('past')?2*giftF():0):0));
      if(D.M) t.iM=clamp((t.iM||0)+g*D.M+(why==='talk'?eyeTalk(giftOn()):0)+(why==='trace'&&giftIs('past')?2*giftF():0));
      if(D.S) t.intel=clamp(t.intel+g*D.S*fameG(th)*hideF(th,'S',sit)*(sit==='seen'||sit==='talk'?eyeHide(t.gift,'S','caught'):1));
      if(D.T){ t.iT=clamp((t.iT||0)+Math.min(why==='talk'?10:99,g*D.T)+((why==='trace'||why==='watch')&&giftIs('future')?2*giftF():0));
        if(t.iT>=30) t.iSnap={d:W().day,hp:t.hp,seals:t.iT>=50?(t.seals??null):null,rel:t.iT>=70?(t.ally?'동맹':t.truce?'휴전':'없음'):null}; }
      if(why==='talk'&&t.alive){ kGain(t,'M',g*D.M+eyeTalk(t.gift),'talk'); kGain(t,'T',Math.min(10,g*D.T),'talk'); kRecalc(); }
      if(why==='btalk'&&t.alive){ kGain(t,'S',g,'talk'); kRecalc(); }
    } else if(g<0) t.intel=clamp(t.intel+g);
    if(t.intel>=45) clsReveal(t,'모은 단서를 맞춰 보았다. ');
    if(!t.known&&(t.iL||0)>=30){ t.known=true; log(`${cn(t)} 조의 거처를 알아냈다. ${t.arche}, ${t.mname}.`,'war'); ghostIntro(t); }
    const wishOk=!['raid','raidM','trace','sight','btalk','watch','fight','allyT'].includes(why);
    if(wishOk&&(!t.wishKnown||t.bxNun&&!t.bxWishTrue)&&(t.iM||0)>=50){ t.wishKnown=true; if(t.bxNun) t.bxWishTrue=1; log(`${t.mname}의 소원은 ‘${AR(t).wish}’이라고 한다.`,'n'); if(t.bxNun&&bxNunLv(t)<2) log("구원을 말하던 수녀의 소원치고는, 그 안에 다른 사람이 없었다.",'n'); }
    kReveal(t,why);
  }
  function kReveal(t,why){
    const T=INTEL_SRC[why==='btalk'?'talk':why==='watch'||why==='raid'||why==='trace'?'trail':why]||INTEL_SRC.def;
    const TH=(typeof globalThis!=='undefined'&&globalThis.__TH)||INTEL_TH, th=H_BY[t.hero];
    if(TH.hint&&t.intel>=TH.hint&&!t.revealed&&!t.hint) giveHint(t,'');
    const nm=hero()&&hero().sp==='judge'?TH.judge:(typeof globalThis!=='undefined'&&globalThis.__TH)?TH.name:fameNm(th);
    if(t.intel>=nm) revealPair(t,pick(T.pair));
    if(t.revealed&&t.intel>=TH.sk&&!t.skDeep&&!mukan(th)){ t.skDeep=true; revealSkills(t,pick(T.sk),2); }
    if(TH.art&&t.revealed&&t.intel>=TH.art) revealArt(t,pick(T.art));
  }
