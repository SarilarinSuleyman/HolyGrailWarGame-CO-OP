"""령주 칩 표기 통일 (11-25): 선택지의 [령주 n획 · 남은 m획] → [잔여 령주 m획 · 령주 n획 소모]
- 괄호 안 「령주 n획」 칩이 있으면 「잔여 령주 m획」(남은 칩이 없으면 지금 령주 수)을 앞에, 「령주 n획 소모」를 뒤에 둔다
- 「령주 1획 · 반드시 버틴다 · 남은 m획」처럼 괄호 없이 쓴 것도 같은 꼴로
사용: python3 sealchip_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]; s = open(P, encoding='utf-8').read()
if 'SEALCHIP' in s: print('이미 적용됨'); sys.exit(0)
o = "for(const c of d.choices||[]){ c.t=fixQ(c.t); c.d=fixQ(c.d); }"
assert s.count(o) == 1, s.count(o)
s = s.replace(o, "for(const c of d.choices||[]){ c.t=fixQ(c.t); c.d=sealChipD(fixQ(c.d)); }")
FN = r"""  /* SEALCHIP: 령주 칩 표기 — 잔여 령주 m획 · 령주 n획 소모 (11-25) */
  function sealChipD(d){ if(!d||!S||!S.war||!/령주 \d+획/.test(d)) return d;
    const q=d.match(/^령주 (\d+)획 · (.+) · 남은 (\d+)획$/); if(q) return `${q[2]} [잔여 령주 ${q[3]}획 · 령주 ${q[1]}획 소모]`;
    const m=d.match(/\s*\[([^\]]+)\]\s*$/); if(!m) return d; const it=m[1].split(' · '), k=it.findIndex(x=>/^령주 \d+획$/.test(x)); if(k<0) return d;
    let left=null; const rest=[]; it.forEach((x,i)=>{ if(i===k) return; const r=x.match(/^남은 (\d+)획$/); if(r) left=r[1]; else rest.push(x); });
    if(left==null) left=Math.max(0,S.war.seals|0);
    return `${d.slice(0,m.index)} [잔여 령주 ${left}획 · ${it[k]} 소모${rest.length?' · '+rest.join(' · '):''}]`; }
"""
o2 = "  function decide(d){"
assert s.count(o2) == 1
s = s.replace(o2, FN + o2)
o3 = "left=g==='seal'?` [남은 ${Sim.S.war.seals}획]`"
assert s.count(o3) == 1, s.count(o3)
s = s.replace(o3, "left=g==='seal'?` [잔여 령주 ${Sim.S.war.seals}획]`")
open(P, 'w', encoding='utf-8').write(s)
print('sealchip 적용')
