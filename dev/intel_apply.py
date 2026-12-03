"""11-23: 정보 · 노출 통일 + 지명도 보정 (상세안: 프로젝트 「정보 · 노출 통일 상세안」 6판 · 「지명도 보정 상세안」 2판)
- 모든 조가 다른 조에 대해 거처 · 마스터 · 서번트 · 동향 네 정보를 따로 가진다. 노출은 NPC 조들이 우리에 대해 아는 정도의 평균.
- 노출이 바뀌던 84곳을 사건의 성격에 따라 종류 · 받는 쪽으로 나눈다(kAdd). 거처를 아는 조만 습격한다. NPC가 우리를 정찰한다.
- 서번트 스킬(기척차단 등) · 마스터의 마안으로 정보가 줄거나 는다. NPC 마스터도 같은 확률로 마안을 가진다.
- 위기 존재: 검은 성배는 삼켜진 조의 기억, BB는 기록 열람(살아 있는 조 중 최대), 키아라는 마스터를 다 안다.
- 지명도(EX~E): 전투력 +8×(F/100)^1.5, 「알고 있다」 ×(0.3+1.4F), 서번트 정보가 오르는 속도 ×(0.7+0.6F), 진명 단계 95−30F.
사용: python3 intel_apply.py <game.html>"""
import sys, os, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
D = os.path.dirname(os.path.abspath(__file__))
s = open(P, encoding='utf-8').read(); miss = []
if 'function kAdd(' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)
def rpT(o, n, cnt=1):   # 번역 사전 앞(게임 코드)에서만
    global s
    k = s.index('const I18N_DICT='); h = s[:k]
    if h.count(o) != cnt: miss.append(('T ' + o[:80], h.count(o))); return
    s = h.replace(o, n) + s[k:]

# ── ① 엔진 덩어리: addIntel 자리에 넣는다 ──
FAME = json.load(open(os.path.join(D, 'intel_fame.json'), encoding='utf-8'))
core = open(os.path.join(D, 'intel_core.js'), encoding='utf-8').read().replace('__FAME__', json.dumps(FAME, separators=(',', ':')))
m = re.search(r"  function addIntel\(t,g,why\)\{\n.*?\n  \}\n(?=\n  /\* ---------- 하루: 낮 ---------- \*/)", s, re.S)
if not m: miss.append(('addIntel 본문', 0))
else: s = s[:m.start()] + core + s[m.end():]

# ── ② 지명도 · 「알고 있다」 · 보구를 아는가 ──
rp("  const expUp=v=>(S.hero==='lancelot'&&v>0)?Math.round(v*.75):v;", "  const expUp=v=>v;   // 11-23: 랜슬롯 특례는 스킬 규칙(hideF)으로 옮김")
rp("    p+=underdog(h);", "    p+=underdog(h)+fameP(h);")
rp("+(att&&rd===1?ambushEdge(h):0)+underdog(h);", "+(att&&rd===1?ambushEdge(h):0)+underdog(h)+fameP(h);")
rp("+(rd>=2?SV(h,'insight')*.9:0)+underdog(h)", "+(rd>=2?SV(h,'insight')*.9:0)+underdog(h)+fameP(h)")
rp("+(ctx.e?ctx.e.intel*.1:0)+", "+(ctx.e?kBon(ctx.e.intel,H_BY[ctx.e.hero]):0)+")
rp("    if(vsMe) v+=W().exposure*.12+(p.mark==='me'?8:0);", "    if(vsMe) v+=kVsMe(p)+(p.mark==='me'?8:0);")
rp("((b.artN||0)>1||w.exposure>=70||!!b.enKnow)", "((b.artN||0)>1||kNP(b.e)||!!b.enKnow)")
rp("(s.me?(W().exposure>=70||!!b.enKnow):", "(s.me?(kNP(b.e)||!!b.enKnow):")
rp("((b.artN||0)>1||W().exposure>=70)", "((b.artN||0)>1||kNP(b.e))")
rp("h.sp==='leaf'&&w.exposure>=75", "h.sp==='leaf'&&kMaxOf(w.battle&&w.battle.e,'S')>=75")
rp("${w.exposure>=60?' · 우리 정체가 알려져 있다':''}", "${kOf(e,'S')>=60?' · 우리 정체가 알려져 있다':''}")
rp("    if(e.intel>=30) add(M,'정보',e.intel*.1,'이 조에 대해 모아 둔 정보가 많을수록 유리하다','','',`지금 정보 ${Math.round(e.intel)}`);",
   "    if(e.intel>=30) add(M,'정보',kBon(e.intel,H_BY[e.hero]),'이 조에 대해 모아 둔 정보가 많을수록 유리하다','','',`지금 서번트 정보 ${Math.round(e.intel)}`);")
m = re.search(r"\n    add\(E,'우리를 알고 있다',w\.exposure\*\.12,[^\n]*\n", s)
if not m: miss.append(('우리를 알고 있다', 0))
else:
    s = s[:m.start()] + "\n    { const kv=kOf(e,'S'), fg=fameGr(hero()); add(E,'우리를 알고 있다',kVsMe(e),kNP(e)?'우리 정체가 알려져, 상대가 우리 보구까지 알고 대비한다':fg==='EX'||fg==='A'?'이름난 영웅이라 정체가 새면 전승 속 약점까지 알려진다':fg==='D'||fg==='E'?'정체가 새어도 상대가 무엇을 대비해야 할지 잘 모른다':'우리 서번트의 정체가 새어 나갈수록 상대가 대비해 온다','','',`이 조의 서번트 정보 ${Math.round(kv)}`); }\n" + s[m.end():]

# ── ③ 습격 · 포위 · 암살 · 결투 ──
rp("const foes=contracted().filter(p=>!p.ally&&!p.truce&&!(p.halt>0)&&!p.rest&&p.reconD!==w.day&&raidOk(p)&&!(w.nf||[]).some(f=>f.includes(p.i)));",
   "const foes=contracted().filter(p=>!p.ally&&!p.truce&&!(p.halt>0)&&!p.rest&&p.reconD!==w.day&&raidOk(p)&&kLoc(p)&&!(w.nf||[]).some(f=>f.includes(p.i)));   // 11-23: 거처를 아는 조만")
rp("*(w.hunted&&['executor','burial'].includes(f.aid)?4:1));\n    if(!npcWillRaid(e)) return;",
   "*(w.hunted&&['executor','burial'].includes(f.aid)?4:1)*(1+kn(f)/50)*(kOf(f,'T')>=30&&w.hp<50?1.5:1)*(kOf(f,'T')>=50&&w.seals===0?1.3:1));\n    if(!npcWillRaid(e)) return;")
rp("    if(!e.known){e.known=true;e.intel=Math.max(e.intel,30);}\n", "")
rp(".15+e.pw*.004+w.exposure*.003", ".15+e.pw*.004+kOf(e,'L')*.003")
rp("const P=.13+w.exposure*.003+w.day*.011", "const P=.13+Math.max(0,...foes.map(f=>kOf(f,'S')))*.003+w.day*.011")   # 습격 확률: 거처를 아는 조 중 우리 서번트 정보가 가장 높은 조
rp("intel:w.exposure}", "intel:kOf(e,'M')}")
rp("Math.min(100,e.intel||0)*ASN_T.intel+amb", "Math.min(100,e.iM??e.intel??0)*ASN_T.intel+amb")
rp("(e.intel||0)*.12+8)", "(e.iM??e.intel??0)*.12+8)")
rp("const known=e.mDueled||e.intel>=60||", "const known=e.mDueled||(e.iM??e.intel??0)>=60||")
rp("const stage=p.mDueled||p.intel>=60||", "const stage=p.mDueled||(p.iM??p.intel??0)>=60||")
rp("addIntel(t,45,'sight'); }", "addIntel(t,25,'sight'); }   // 11-23: 싸움 +20(kFight) · 보구 +25")
rp("    else if(k in {hp:1,trust:1,exposure:1,fort:1})", "    else if(k==='exposure') kAdd(v>0?'S':'M',v,'all',v>0?'seen':'');\n    else if(k in {hp:1,trust:1,exposure:1,fort:1})")
rp("w.exposure=e.revealed?50:20", "kRecon(e.revealed?50:20)")
rp("function endBattle(){ const w=W(); const b=w.battle; if(b) b.fx=[];", "function endBattle(){ const w=W(); const b=w.battle; if(b) b.fx=[]; if(b&&b.e&&!b.kDone){ b.kDone=1; kFight(b); }")
rp("w.boost=0;\n    mark('war');", "w.boost=0;\n    mark('war'); kDay();")
rp("    if(!truce) npcClassNight();", "    if(!truce){ npcClassNight(); kScoutNight(); }")
rp("const pw=x=>{ let v=npcPower(x.p,false,r,x===A&&init)+", "const pw=x=>{ let v=npcPower(x.p,false,r,x===A&&init)+npcKB(x.p,x.o.p)+")
rp("alName:id=>alName(id),", "alName:id=>alName(id), kView:p=>S&&S.war?kView(p):null, iView:p=>S&&S.war?iView(p):null, kTop:()=>S&&S.war?kTop():null, fameGr:id=>fameGr(id), fameTxt:id=>FAME_TXT[fameGr(id)],")

# 감독관 통지 → 동향 +15 · 상대 마스터의 마안(결투) · 동향 70으로 암습을 미리 알아챔 (11-23 2차)
rp("  function log(t,k='n',x){ t=fixQ(t);", "  function log(t,k='n',x){ t=fixQ(t); if(k==='notice'&&S&&S.war&&S.phase==='war') kNotice(t);")
rp("  function npcMDScore(e,k){ let v=e.pw*.8+MGRP_B[mGrp(e)]+npcKitDuel(e,k);", "  function npcMDScore(e,k){ let v=e.pw*.8+MGRP_B[mGrp(e)]+npcKitDuel(e,k)+npcGiftDuel(e,k);")
rp("    log(MD_E[ek](e.mname),'enemy'); kitReveal(e);", "    log(MD_E[ek](e.mname),'enemy'); kitReveal(e); const eyeE=npcEyeShow(e,ek);")
rp("    if(t<=-1&&mine==='trick') e.bluffed=true;", "    if(t<=-1&&mine==='trick') e.bluffed=true;\n    if(t<=-1&&eyeE&&['bind','compel'].includes(e.gift.id)){ add({health:-5}); log(`당신은 ${eN}의 시선에 묶여 숨을 쉬기도 버거웠다.`,'loss'); }")
rp("+(giftIs('future')?8:0)+(artLv('astro')>=2||artLv('necro')>=2?4:0), cut=", "+(giftIs('future')?8:0)+(artLv('astro')>=2||artLv('necro')>=2?4:0)+((p.iT||0)>=70?(p.iT||0)*.1:0), cut=")

# ── ④ 노출이 바뀌던 84곳 ──
# (종류, 받는 쪽, 상황). 종류 A=네 가지 모두. 받는 쪽: 'all' · 'near' · JS 식. 특수: MOVE(거처 이동) · ALTAR(성배 자리) · DUEL · RIDER
SITES = [
 ('M','all','pub'),('S','all','seen'),'ALTAR',('S','all','pub'),('M','all','pub'),('S','all','pub'),('S','all','pub'),('L','all','pub'),
 ('S','all','seen'),('S','all','seen'),('S','all','seen'),('S','all',''),('S','all','seen'),('S','all',''),('S','all','seen'),('S','near','seen'),
 ('M','near','seen'),('S','all',''),('S','all','seen'),('S','all','pub'),('M','all',''),('S','all','seen'),('M','()=>p','caught'),('S','all','pub'),
 ('S','all','pub'),('S','all',''),('L','all','pub'),('L','()=>p','pub'),('L','all','pub'),('L','all',''),('M','all','seen'),('S','all','seen'),
 ('M','all','talk'),('M','all','seen'),'MOVE','MOVE',('L','all','pub'),('M','all','pub'),('M','all','pub'),('M','all',''),
 ('M','all','pub'),('S','all','word'),('S','all','seen'),('S','all','seen'),('M','all','pub'),'MOVE',('L','all','pub'),('S','()=>e','seen'),
 ('S','()=>e','caught'),('M','()=>e','caught'),('L','all','pub'),('S','all','seen'),('S','()=>e','caught'),('S','()=>e','caught'),('M','()=>[a,b]','talk'),('A','all',''),
 ('S','all','seen'),('M','()=>t','caught'),('M','()=>t','caught'),('L','()=>t',''),('M','()=>t','caught'),('M','()=>t','caught'),('M','all',''),('S','()=>x','talk'),
 ('M','()=>e','caught'),('M','all','pub'),('L','()=>p','pub'),('M','()=>p','caught'),'DUEL',('S','all','np'),('S','all','np'),('S','()=>W().battle&&W().battle.e','seen'),
 ('M','()=>e','caught'),('M','()=>e','caught'),('M','all','pub'),'RIDER',('S','all',''),('S','all',''),('S','all','pub'),('S','all','seen'),
 ('M','all',''),('M','all','pub'),('M','()=>p','caught'),('L','all','pub'),
]
assert len(SITES) == 84, len(SITES)
a0 = s.index('<script id="sim">'); b0 = s.index('</script>', a0)
js = s[a0:b0]
pat = re.compile(r"(W\(\)|w)\.exposure=clamp\(\s*(?:W\(\)|w)\.exposure\s*([+-])")
def close(t, i):
    d = 0; j = i
    while j < len(t):
        c = t[j]
        if c == '(': d += 1
        elif c == ')':
            if d == 0: return j
            d -= 1
        j += 1
out = []; last = 0; n = 0
for mm in pat.finditer(js):
    j = close(js, mm.end())
    dl = js[mm.end():j].strip()
    sign = mm.group(2)
    spec = SITES[n]; n += 1
    if 'Math.max(15,30-SV(h' in dl: dl = 'expUp(30)'   # 보구: 기척차단은 hideF가 줄인다
    v = dl if sign == '+' else '-' + dl
    if spec == 'MOVE': rep = 'kMove()'
    elif spec == 'ALTAR': rep = f'kAltar({dl})'
    elif spec == 'DUEL': rep = 'kDuel(e,mine)'
    elif spec == 'RIDER': rep = 'kScoutBy(a,\'rider\')'
    else:
        t, to, sit = spec
        tos = f"'{to}'" if to in ('all', 'near') else to
        rep = f"kAdd('{t}',{v},{tos},'{sit}')"
    out.append(js[last:mm.start()]); out.append(rep); last = j + 1
out.append(js[last:])
if n != 84: miss.append(('노출 자리 수', n))
s = s[:a0] + ''.join(out) + s[b0:]
if 'exposure=clamp(' in s[a0:s.index('</script>', a0)]: miss.append(('남은 노출 대입', 1))

# ── ⑤ 선택지 문구: 노출 → 어떤 정보가 누구에게 ──
G = lambda t: f'모든 조가 {t} 정보를 획득한다'
rpT("물러나는 조가 생길 수 있다 [노출 +5]", f"물러나는 조가 생길 수 있다 [{G('마스터')}]")
rpT("[신뢰가 깎인다 · 정신 −4 · 노출 +8]", f"[신뢰가 깎인다 · 정신 −4 · {G('서번트')}]")
rpT("d:'결계 +25 · 노출 +15 · 성배의 자리를", f"d:'결계 +25 · {G('거처')} · 성배의 자리를")
rpT("대신 신뢰가 깎이고 노출이 오른다'", "대신 신뢰가 깎이고, 모든 조가 서번트 정보를 획득한다'")
rpT("d:'서번트가 남은 전쟁 동안 강해진다. 신뢰 −8, 노출 +10'", f"d:'서번트가 남은 전쟁 동안 강해진다 · 신뢰 −8 · {G('서번트')}'")
rpT("`노출 +12 · 들키면 모든 조가 우리를 치러 온다`", f"`{G('거처')} · 들키면 모든 조가 우리를 치러 온다`")
rpT("{l:'노출 ↑',c:'dn'}", f"{{l:'{G('서번트')}',c:'dn'}}", 2)
rpT("{l:'노출 −6',c:'up'}", "{l:'모든 조의 마스터 정보가 흐려진다',c:'up'}")
rpT("d:'들키면 노출이 오른다'", "d:'들키면 상대 조가 마스터 정보를 획득한다'")
rpT("d:'매일 서번트 마력 회복 증가, 노출 +12'", f"d:'매일 서번트 마력 회복 증가 · {G('거처')}'")
rpT("d:'관계↑ · 노출↑ · 친구가 숨을 곳을 마련해 준다'", f"d:'관계↑ · {G('마스터')} · 친구가 숨을 곳을 마련해 준다'")
rpT("d:'신뢰↑ · 노출↑↑'", f"d:'신뢰↑ · {G('서번트')}'")
rpT("d:'관계↑↑ · 노출↑ · 형제가 이 전쟁에 가까워진다'", f"d:'관계↑↑ · {G('마스터')} · 형제가 이 전쟁에 가까워진다'")
rpT("d:'정신↑ · 노출↑'", f"d:'정신↑ · {G('마스터')}'")
rpT("습격을 피한다 · 노출 −15'", "습격을 피한다 · 모든 조가 거처 정보를 잃는다'")
rpT("d:'재산 +30, 노출 +25'", f"d:'재산 +30 · {G('서번트')}'")
rpT("[노출 +12 · 서번트 마력 −8]", f"[{G('서번트')} · 서번트 마력 −8]")
rpT("'노출을 지우고, 다른 조 하나의 단서를 읽어 낸다 · 사흘에 한 번'", "'모든 조의 정보를 흐리게 하고, 다른 조 하나의 단서를 읽어 낸다 · 사흘에 한 번'")
rpT("크게 지지도 크게 이기지도 않는다 · 노출되지 않는다'", "크게 지지도 크게 이기지도 않는다 · 상대가 마스터 정보를 얻지 못한다'")
rpT("· 크게 노출된다 · 전쟁에서 한 번'", "· 상대와 근처 조가 마스터 정보를 크게 획득한다 · 전쟁에서 한 번'")
rpT("'목격자의 기억을 대가 없이 지우고 노출을 줄인다'", "'목격자의 기억을 대가 없이 지우고 서번트 정보를 흐리게 한다'")
rpT("'정신 간섭 · 노출 −5'", "'정신 간섭 · 모든 조의 서번트 정보가 흐려진다'")
rpT("d:'건강 −4 · 노출 −8'", "d:'건강 −4 · 모든 조의 서번트 정보가 흐려진다'")
# 칩: 정보 문구는 칩으로, 얻으면 붉은색 · 흐려지면 금색
rp("chips.push({h:esc(x),c:/\\+\\d/.test(x)&&!/^노출/.test(x)?'up':'dn'});", "chips.push({h:esc(x),c:/흐려진다|잃는다/.test(x)?'up':/\\+\\d/.test(x)&&!/^노출/.test(x)?'up':'dn'});")
rp("  for(let si=0;si<segs.length;si++){ let sg=segs[si].trim(); if(!sg) continue;",
   "  for(let si=0;si<segs.length;si++){ let sg=segs[si].trim(); if(!sg) continue;\n    if((CH_LF||CH_WE||CH_WM)&&/^(모든 조|상대 조|근처 조|상대와 근처 조)(가|의|와) .*정보/.test(sg)){ chips.push({h:esc(sg),c:/흐려진다|잃는다/.test(sg)?'up':'dn'}); ch=true; continue; }")

# ── ⑥ 화면 ──
UI = r"""
// 11-23 정보 · 노출 통일: 5단계 · 상태 칸 한 줄 · 조 목록 · 조 자세히
const kLv=v=>v<20?1:v<40?2:v<60?3:v<80?4:5;
const kDots=v=>{ const n=kLv(v); return '●'.repeat(n)+'○'.repeat(5-n); };
const kWord=v=>['모른다','낌새만','조금 안다','꽤 안다','거의 다 안다'][kLv(v)-1];
function kTopRow(){ const t=Sim.kTop&&Sim.kTop(); if(!t) return ''; return `<p class="hint k-top"><span>아군에 대한 첩보 수준이 가장 높은 조</span> <b>${esc(t.name)} 조</b> <span class="k-dots">${kDots(t.kn)}</span><br><span class="k-sub">노출은 모든 조가 아군에 대해 가진 첩보 수준의 평균이다</span></p>`; }
function kRowHtml(p){ const K=Sim.kView&&Sim.kView(p); if(!K) return ''; return `<small class="k-row"><span>아군에 대한 정보 파악</span> <span class="k-dots">${kDots(K.kn)}</span></small>`; }
function kInfoHtml(p){ const I=Sim.iView&&Sim.iView(p), K=Sim.kView&&Sim.kView(p); if(!I||!K) return '';
  const stL=v=>v>=60?'결계의 틈':v>=30?'위치':'—', stM=v=>v>=70?'약점':v>=50?'소원':v>=30?'얼굴':'—', stS=v=>v>=90?'스킬':v>=I.nm?'진명':v>=75?'약점':v>=60?'힌트':v>=45?'클래스':v>=30?'버릇':'—', stT=v=>v>=70?'맺은 관계':v>=50?'령주':v>=30?'다친 정도':'—';
  const bar=(lb,v,st)=>`<div class="stat rlw"><span class="lb">${lb}</span><span class="track"><i style="width:${v}%"></i></span><span class="v rl-n">${st} <span class="mono">${v}</span></span></div>`;
  const row=(lb,v)=>`<div class="k-r"><span class="lb">${lb}</span><span class="k-dots">${kDots(v)}</span><span class="k-w">${kWord(v)}</span></div>`;
  const sn=I.snap, snap=sn&&!K.cx?`<p class="hint k-sn">${sn.d===I.day?'동향 (오늘)':`동향 (${I.day-sn.d}일 전)`} · ${Sim.hpWord(sn.hp)}${sn.seals!=null?` · 령주 ${sn.seals}획`:''}${sn.rel?` · ${sn.rel==='동맹'?'동맹 중':sn.rel==='휴전'?'휴전 중':'맺은 관계 없음'}`:''}</p>`:'';
  return `<div class="np k-box"><div class="nh"><span>우리가 아는 것</span></div>${K.cx?'':bar('거처',I.L,stL(I.L))+bar('마스터',I.M,stM(I.M))}${bar('서번트',I.S,stS(I.S))}${K.cx?'':bar('동향',I.T,stT(I.T))}${snap}${I.eye?`<p class="hint">마스터의 마안 · ${I.eye==='?'?'종류 모름':esc(I.eye)}</p>`:''}
    <div class="nh k-nh2"><span>해당 조의 아군에 대한 첩보 수준</span><span class="nr">짐작</span></div>${K.cx?row('마스터',K.M)+row('서번트',K.S):row('거처',K.L)+row('마스터',K.M)+row('서번트',K.S)+row('동향',K.T)}${K.loc&&p.alive&&!p.ally?'<p class="hint">이 조는 아군의 거처를 안다. 오늘 밤 습격해 올 수 있다.</p>':''}</div>`; }
"""
rp("function heroAffRows(h,w){", UI + "function heroAffRows(h,w){")
rp("${bar('노출',w.exposure,'mana')}", "${bar('노출',w.exposure,'mana')}${kTopRow()}")
rp("<span class=\"m\">${p.ghost?'<small class=\"gh-mk\">다른 겨울</small> ':''}${nm}</span>", "<span class=\"m\">${p.ghost?'<small class=\"gh-mk\">다른 겨울</small> ':''}${nm}${out?'':kRowHtml(p)}</span>")
rp("<dt>정보</dt><dd class=\"mono\">${Math.round(p.intel)}/100</dd></dl>", "</dl>${kInfoHtml(p)}")
rp("<p class=\"hint\">${cxHint(p)}</p>`;", "<p class=\"hint\">${cxHint(p)}</p>${kInfoHtml(p)}`;")
# 지명도 줄: 나의 서번트 칸 · 나의 정보 · 상대(진명을 알 때) · 도감
rp("<span class=\"af-sub\">${fitWord(w.fit0??w.fit)}</span></div></div>`; }",
   "<span class=\"af-sub\">${fitWord(w.fit0??w.fit)}</span></div><div class=\"af-row\"><span class=\"af-lb\">지명도</span><b class=\"af-ft\">${Sim.fameGr(h.id)}</b><span class=\"af-sub\">${esc(Sim.fameTxt(h.id))}</span></div></div>`; }")
rp("<dt>속성</dt><dd>${esc(Sim.alName(h.id))}</dd>`:''}<dt>궁합</dt>", "<dt>속성</dt><dd>${esc(Sim.alName(h.id))}</dd>`:''}<dt>지명도</dt><dd>${Sim.fameGr(h.id)} · ${esc(Sim.fameTxt(h.id))}</dd><dt>궁합</dt>")
rp("<dt>전투 성향</dt>", "${p.revealed?`<dt>지명도</dt><dd>${Sim.fameGr(p.hero)} · ${esc(Sim.fameTxt(p.hero))}</dd>`:''}<dt>전투 성향</dt>")
rp("<dl class=\"row\"><dt>보구</dt><dd>${esc(x.art.n)} <span class=\"unk\">· ${esc(x.art.d)}</span></dd>", "<dl class=\"row\"><dt>보구</dt><dd>${esc(x.art.n)} <span class=\"unk\">· ${esc(x.art.d)}</span></dd><dt>지명도</dt><dd>${Sim.fameGr(id)} · ${esc(Sim.fameTxt(id))}</dd>")
rp("</head>", "<style>/* 11-23 정보 · 노출 */.k-dots{letter-spacing:1px;color:#d9b46a;white-space:nowrap}.k-top{margin:-2px 0 10px;padding:6px 8px;border:1px solid rgba(196,164,104,.3);border-radius:6px}.k-top .k-sub{opacity:.75;font-size:11.5px}#pairs .pair small.k-row{display:block;opacity:.85;font-size:11px;margin-top:2px;color:#c9b98f}.k-box .nh{margin-bottom:4px}.k-box .k-nh2{margin-top:12px}.k-box .stat{grid-template-columns:76px minmax(0,1fr) auto}.k-r{display:grid;grid-template-columns:76px auto minmax(0,1fr);gap:10px;align-items:center;font-size:13px;margin:4px 0}.k-r .lb{color:var(--dim)}.k-r .k-w{text-align:right;font-size:12.5px}.k-sn{margin:4px 0 0}</style></head>")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n, intel_tr
s, nd, nt = i18n.add(s, intel_tr.DICT, intel_tr.TPL)
print('번역', nd, nt)
open(P, 'w', encoding='utf-8').write(s)
print('intel 적용')
