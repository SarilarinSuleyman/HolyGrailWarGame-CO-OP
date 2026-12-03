"""묶인 잔 · 대마력 (11-25 상세안 · 사용자 결정 반영)
- 대마력 A 이상 서번트도 령주를 겹쳐 쓰면 묶인 잔으로 갈 수 있다: 기본 A 2획 · EX 3획 (A 미만은 1획 그대로)
- 서번트가 약해진 만큼 덜 든다: 건강 · 마력 · 결심 · 인연 단계를 0~1로 바꾼 평균(약해짐 %) → 30% 이상 −1획 · 55% 이상 −2획 (최소 1획)
    건강 70 → 0, 10 → 1 / 마력 60 → 0, 0 → 1 / 결심 60 → 0, 30 → 1 / 인연 단계 0 → 0, 3 → 1
- 마지막 밤(③ 결심 35~59)에서도, 결투(① · ③에서 넘어간 결투, kind kg1) 중 서번트 건강 40 이하에서도 「령주: 함께 이 소원을 이뤄라」
- 연출: 대마력 방벽이 깨지는 갈래(v:'break') · 숨겨진 업적 「겹쳐진 령주」
사용: python3 kgbind_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'KGBIND' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:70], s.count(o))); return
    s = s.replace(o, n)

# ① 마지막 밤: 첫 선택지를 kgSealCh(h)로
OLD = """      {t:'령주로 명한다',seal:true,d:`“함께 이 소원을 이뤄라.” 서번트를 묶는다 [령주 1획 · 남은 ${w.seals}획]`,f:()=>{ const mr=kgMR(h); useSeal('함께 이 소원을 이뤄라',mr?{t:'kgmr',id:h.id,rank:((SK[h.id]||[]).find(x=>/^대마력/.test(x[0]))||[])[1]||'A',i:Math.min(2,w.seals-1)}:undefined);
        if(mr){ log(`${h.name}${J(h.name,이)} 령주의 빛을 몸으로 받아 냈다. 대마력이 명령을 버텨 냈다.`,'war'); w.queue.push(()=>kgDuel(g.R)); return '령주는 서번트를 묶지 못했다.'; }
        g.bound=true; const l=kgSV(h,3); if(l) log(l,'voice'); w.queue.push(()=>kgTogether(true)); return `${h.name}${J(h.name,은)} 따랐다. 그 뒤로 입을 열지 않았다.`; }},
"""
NEW = """      kgSealCh(h),
"""
FN = r"""
  /* KGBIND: 묶인 잔 · 대마력 — 령주를 겹쳐 대마력을 넘는다 (11-25) */
  const kgRank=h=>((SK[h.id]||[]).find(x=>/^대마력/.test(x[0]))||[])[1]||'';
  function kgBindBase(h){ const r=kgRank(h); return !r?1:RANKV[r]>=RANKV.EX?3:RANKV[r]>=RANKV.A?2:1; }
  // 서번트가 약해진 정도(0~100) → 줄어드는 획수
  function kgBindNeed(o,base){ const c=x=>Math.max(0,Math.min(1,x));
    const weak=Math.round((c((70-o.hp)/60)+c((60-o.sm)/60)+c((60-o.R)/30)+Math.min(3,o.st||0)/3)/4*100);
    const cut=weak>=55?2:weak>=30?1:0; return {weak,cut,need:Math.max(1,base-cut)}; }
  function kgBindSt(h,B,base){ return [...(base>1?[{l:'대마력',v:kgRank(h)}]:[]),{l:'약해짐',v:B.weak+'%'},{l:'필요한 령주',v:B.need+'획'}]; }
  // 령주 n획을 한꺼번에 쓴다 (대마력이면 방벽이 깨지는 연출)
  function kgBindSeal(h,n){ const w=W(), mr=kgBindBase(h)>1, after=Math.max(0,w.seals-n), word='함께 이 소원을 이뤄라';
    for(let k=1;k<n;k++){ w.seals--; (w.sealLog=w.sealLog||[]).push({d:w.day,tod:w.tod,word}); }
    useSeal(word,mr?{t:'kgmr',id:h.id,rank:kgRank(h)||'A',i:Math.min(2,after),v:'break',n}:undefined); if(mr) S.flags.kgBindMR=1; }
  function kgSealCh(h){ const w=W(), g=w.kg, base=kgBindBase(h);
    if(base<=1) return {t:'령주로 명한다',seal:true,adv:'up',advTxt:'묶인 잔',d:`“함께 이 소원을 이뤄라.” 서번트를 묶는다 [잔여 령주 ${w.seals}획 · 령주 1획 소모]`,f:()=>{ useSeal('함께 이 소원을 이뤄라');
        g.bound=true; const l=kgSV(h,3); if(l) log(l,'voice'); w.queue.push(()=>kgTogether(true)); return `${h.name}${J(h.name,은)} 따랐다. 그 뒤로 입을 열지 않았다.`; }};
    const B=kgBindNeed({hp:w.hp,sm:w.sm,R:g.R,st:kgSt()},base), st=kgBindSt(h,B,base);
    if(w.seals>=B.need) return {t:B.need>1?'령주를 겹쳐 명한다':'령주로 명한다',seal:true,st,stL:'령주',adv:'up',advTxt:'묶인 잔',d:`“함께 이 소원을 이뤄라.” 대마력을 넘어 서번트를 묶는다 [잔여 령주 ${w.seals}획 · 령주 ${B.need}획 소모]`,f:()=>{ kgBindSeal(h,B.need);
        log(B.need>1?`겹쳐진 령주의 빛이 ${h.name}의 몸을 감쌌다. 대마력이 끝내 버티지 못했다.`:`령주의 빛이 지친 ${h.name}의 몸을 감쌌다. 대마력이 끝내 버티지 못했다.`,'war');
        g.bound=true; const l=kgSV(h,3); if(l) log(l,'voice'); w.queue.push(()=>kgTogether(true)); return `${h.name}${J(h.name,은)} 따랐다. 그 뒤로 입을 열지 않았다.`; }};
    // 령주가 모자라면: 한 획은 대마력에 막히고 결투로
    return {t:'령주로 명한다',seal:true,st,stL:'령주',adv:'down',advTxt:'결투',d:`“함께 이 소원을 이뤄라.” 령주 한 획으로는 대마력에 막힌다 [잔여 령주 ${w.seals}획 · 령주 1획 소모]`,f:()=>{ useSeal('함께 이 소원을 이뤄라',{t:'kgmr',id:h.id,rank:kgRank(h)||'A',i:Math.min(2,w.seals-1)});
        log(`${h.name}${J(h.name,이)} 령주의 빛을 몸으로 받아 냈다. 대마력이 명령을 버텨 냈다.`,'war'); w.queue.push(()=>kgDuel(g.R)); return '령주는 서번트를 묶지 못했다.'; }}; }
  // 결투(kg1) 중: 지친 서번트를 령주로 묶는다
  function kgBindOpt(cs,D){ const w=W(), h=hero(); if(!D||!D.ctx||D.ctx.kind!=='kg1'||!w.kg||w.kg.done||D.shp<=0||w.seals<1) return;
    const base=kgBindBase(h), B=kgBindNeed({hp:D.shp,sm:D.sm,R:D.R,st:D.ctx.stage},base);
    const early=D.shp>40, short=w.seals<B.need;   // 서번트 건강 40 이하부터 쓸 수 있다 (표기에는 숫자를 쓰지 않는다)
    cs.push({grp:'seal',t:'령주: 함께 이 소원을 이뤄라',seal:true,off:early||short,...(early?{}:short?{adv:'down',advTxt:`령주 ${B.need-w.seals}획 부족`}:{adv:'up',advTxt:'묶인 잔'}),st:kgBindSt(h,B,base),stL:'령주',
      d:`${early?'서번트가 지치면 쓸 수 있다 · 결투를 끝내고 묶인 잔으로 간다':'지친 서번트를 령주로 묶는다 · 결투는 거기서 끝나고 묶인 잔으로 간다'} [잔여 령주 ${w.seals}획 · 령주 ${B.need}획 소모]`,f:()=>kgBindDuel(h,B.need,base>1)}); }
  function kgBindDuel(h,n,mr){ const w=W(), D=w.duel, g=w.kg; kgBindSeal(h,n);
    log(n>1?'칼끝이 내려간 틈에 겹쳐진 령주의 빛이 쏟아졌다.':'칼끝이 내려간 틈에 령주의 빛이 쏟아졌다.','seal');
    if(mr) log('이번에는 대마력이 버티지 못했다.','war');
    log(`${h.name}${J(h.name,은)} 무기를 내렸다.`,'war'); S.flags.kgBindDuel=1; D.res='bind';
    soon(()=>{ const D2=w.duel; if(!D2) return; S.st.health=Math.max(1,Math.min(100,D2.mhp)); w.hp=Math.max(1,D2.shp); w.sm=D2.sm;
      w.duelLast={kind:D2.ctx.kind,res:'bind',r:D2.r,R:Math.round(D2.R)}; w.duel=null; g.bound=true;
      decide({title:`${h.name} · 결투 종료`,body:'령주가 서번트를 묶었다.',war:true,silent:true,choices:[{t:'닫기',auto:true,f:()=>{ const l=kgSV(h,3); if(l) log(l,'voice'); kgTogether(true); return null; }}]}); });
    return ''; }
"""
rp(OLD, NEW)
rp("  function kgSealAsk(){ const w=W(), g=w.kg, h=hero();", FN.lstrip('\n') + "  function kgSealAsk(){ const w=W(), g=w.kg, h=hero();")
rp("{t:'그대로 둔다',auto:true,d:'서번트가 스스로 정하게 둔다'",
   "{t:'그대로 둔다',auto:true,...(g.R>=55?{adv:'down',advTxt:'결투'}:g.R>=45?{adv:'even',advTxt:'갈림'}:{adv:'up',advTxt:'함께 간다'}),advEst:true,d:'서번트가 스스로 정하게 둔다'")
# 결과 예상 배지: 갈림(◆) 추가
o="(c.adv==='up'?'▲ ':'▼ ')"
if s.count(o)!=3: miss.append((o,s.count(o)))
else: s=s.replace(o,"(c.adv==='up'?'▲ ':c.adv==='even'?'◆ ':'▼ ')")
rp(".adv.est{border-style:dashed}", ".adv.est{border-style:dashed}\n.adv.even{color:#b9b3c8;border-color:rgba(185,179,200,.45);background:rgba(185,179,200,.08)}")
# ② 결투 중 선택지
rp("return duelPre('령주: 멈춰라'); }}); }", "return duelPre('령주: 멈춰라'); }}); kgBindOpt(cs,D); }")
# ③ 연출: 방벽이 깨지는 갈래
rp("kgTxtH(`${tr('대마력')} ${fx.rank||''}`.trim(),'령주가 닿지 못했다.',tr('서번트가 강렬한 의지로 저항했다.'))",
   "kgTxtH(`${tr('대마력')} ${fx.rank||''}`.trim(),fx.v==='break'?'령주가 대마력을 넘었다.':'령주가 닿지 못했다.',tr(fx.v==='break'?((fx.n||1)>1?'겹쳐진 령주가 서번트를 묶었다.':'령주가 지친 서번트를 묶었다.'):'서번트가 강렬한 의지로 저항했다.'))")
rp("lit[si]=Math.min(1,burn);", "for(let k=0;k<(fx.v==='break'?(fx.n||1):1);k++) lit[Math.min(2,si+k)]=Math.min(1,burn);")
rp("const sh=seg(t,1.42,1.55)*(1-seg(t,3.1,4.0))", "const BRK=fx.v==='break', sh=seg(t,1.42,1.55)*(1-(BRK?seg(t,C1,C1+.3):seg(t,3.1,4.0)))")
rp("P.wave(px,py,seg(t,C1,C1+.9),Math.max(W,H)*.65,'170,210,255',12,1); P.kick(t,C1,9,.4); P.flash(pulse(t,C1+.02,.06)*.35,'200,225,255');",
   "P.wave(px,py,seg(t,C1,C1+.9),Math.max(W,H)*.65,BRK?'255,110,125':'170,210,255',12,1); P.kick(t,C1,BRK?12:9,.4); P.flash(pulse(t,C1+.02,.06)*(BRK?.5:.35),BRK?'255,205,212':'200,225,255');")
rp("let SP=null, BK=[];", "let SP=null, BK=[], BS2=null;")
rp("P.sparks(SP,dt,1,'255,120,130'); c.restore();",
   "P.sparks(SP,dt,1,'255,120,130'); if(BRK){ if(!BS2){ BS2=[]; for(let k=0;k<14;k++){ const a=k/14*Math.PI*2; BS2.push(...P.burst(4,px+Math.cos(a)*BR,py+Math.sin(a)*BR,120,340,0,91+k,.6,1.2,160).map(e=>{ e.vx+=Math.cos(a)*160*D; e.vy+=Math.sin(a)*160*D; return e; })); } } P.sparks(BS2,dt,1,'170,210,255'); } c.restore();")
# ④ 숨겨진 업적
rp("    {id:'kg_calm',cat:'숨겨진 업적'", "    {id:'kg_mr',cat:'숨겨진 업적',h:1,n:'겹쳐진 령주',d:'대마력으로 버티는 서번트를 령주를 겹쳐 묶고, 묶인 잔에 닿았다',t:()=>!!S.flags.kgBindMR&&S.flags.kgEnd==='b'},\n    {id:'kg_calm',cat:'숨겨진 업적'")
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
D = [
 ('령주를 겹쳐 명한다', 'Command with layered Seals', '令呪を重ねて命じる'),
 ('령주: 함께 이 소원을 이뤄라', 'Command Spell: Fulfill this wish with me', '令呪：共にこの願いを叶えよ'),
 ('령주가 대마력을 넘었다.', 'The Command Spells overcame Magic Resistance.', '令呪が対魔力を越えた。'),
 ('겹쳐진 령주가 서번트를 묶었다.', 'Layered Command Spells bound your Servant.', '重ねた令呪が、サーヴァントを縛った。'),
 ('령주가 지친 서번트를 묶었다.', 'The Command Spell bound your weary Servant.', '令呪が、疲れ果てたサーヴァントを縛った。'),
 ('칼끝이 내려간 틈에 겹쳐진 령주의 빛이 쏟아졌다.', 'In the instant the blade dipped, the light of layered Command Spells poured down.', '切っ先が下がった隙に、重ねた令呪の光が降り注いだ。'),
 ('칼끝이 내려간 틈에 령주의 빛이 쏟아졌다.', "In the instant the blade dipped, the Command Spell's light poured down.", '切っ先が下がった隙に、令呪の光が降り注いだ。'),
 ('이번에는 대마력이 버티지 못했다.', 'This time, Magic Resistance could not hold.', '今度ばかりは、対魔力も耐えきれなかった。'),
 ('령주가 서번트를 묶었다.', 'The Command Spells bound your Servant.', '令呪がサーヴァントを縛った。'),
 ('약해짐', 'Weakened', '弱り'),
 ('필요한 령주', 'Seals needed', '必要な令呪'),
 ('겹쳐진 령주', 'Layered Command Spells', '重ねた令呪'),
 ('“함께 이 소원을 이뤄라.” 서번트를 묶는다', '“Fulfill this wish with me.” Bind your Servant', '「共にこの願いを叶えよ」サーヴァントを縛る'),
 ('“함께 이 소원을 이뤄라.” 대마력을 넘어 서번트를 묶는다', '“Fulfill this wish with me.” Overcome Magic Resistance and bind your Servant', '「共にこの願いを叶えよ」対魔力を越えてサーヴァントを縛る'),
 ('“함께 이 소원을 이뤄라.” 령주 한 획으로는 대마력에 막힌다', '“Fulfill this wish with me.” A single Seal will be stopped by Magic Resistance', '「共にこの願いを叶えよ」令呪一画では対魔力に阻まれる'),
 ('지친 서번트를 령주로 묶는다 · 결투는 거기서 끝나고 묶인 잔으로 간다', 'Bind your weary Servant with Command Spells · The duel ends there and leads to The Bound Cup', '疲れ果てたサーヴァントを令呪で縛る · 決闘はそこで終わり、縛られた杯へ向かう'),
 ('서번트가 지치면 쓸 수 있다 · 결투를 끝내고 묶인 잔으로 간다', 'Usable once your Servant is worn down · Ends the duel and leads to The Bound Cup', 'サーヴァントが疲れれば使える · 決闘を終え、縛られた杯へ向かう'),
 ('갈림', 'Could go either way', '五分五分'),
 ('◆ 갈림', '◆ Could go either way', '◆ 五分五分'),
 ('▲ 묶인 잔', '▲ The Bound Cup', '▲ 縛られた杯'),
 ('▼ 결투', '▼ Duel', '▼ 決闘'),
 ('▲ 함께 간다', '▲ Go together', '▲ 一緒に行く'),
 ('대마력으로 버티는 서번트를 령주를 겹쳐 묶고, 묶인 잔에 닿았다', 'Layered Command Spells to bind a Servant whose Magic Resistance held, and reached The Bound Cup', '対魔力で耐えるサーヴァントを令呪を重ねて縛り、縛られた杯に辿り着いた'),
]
T = [
 ('겹쳐진 령주의 빛이 {0}의 몸을 감쌌다. 대마력이 끝내 버티지 못했다.', 'The light of layered Command Spells wrapped around {0}. Their Magic Resistance finally gave way.', '重ねた令呪の光が{0}の体を包んだ。対魔力はついに耐えきれなかった。'),
 ('령주의 빛이 지친 {0}의 몸을 감쌌다. 대마력이 끝내 버티지 못했다.', "The Command Spell's light wrapped around the weary {0}. Their Magic Resistance finally gave way.", '令呪の光が、疲れ果てた{0}の体を包んだ。対魔力はついに耐えきれなかった。'),
 ('{0~은} 무기를 내렸다.', '{0} lowered their weapon.', '{0}は武器を下ろした。'),
 ('대마력 {0}', 'Magic Resistance {0}', '対魔力 {0}'),
 ('약해짐 {0}', 'Weakened {0}', '弱り {0}'),
 ('필요한 령주 {0}획', 'Seals needed {0}', '必要な令呪 {0}画'),
 ('잔여 령주 {0}획', 'Command Seals left {0}', '残りの令呪 {0}画'),
 ('령주 {0}획 소모', 'Uses {0} Command Seal(s)', '令呪 {0}画消費'),
 ('령주 {0}획 부족', '{0} Command Seal(s) short', '令呪 {0}画不足'),
 ('▲ 령주 {0}획 부족', '▲ {0} Command Seal(s) short', '▲ 令呪 {0}画不足'),
 ('▼ 령주 {0}획 부족', '▼ {0} Command Seal(s) short', '▼ 令呪 {0}画不足'),
]
s, nd, nt = i18n.add(s, D, T)
open(P, 'w', encoding='utf-8').write(s)
print('kgbind 적용', nd, nt)
