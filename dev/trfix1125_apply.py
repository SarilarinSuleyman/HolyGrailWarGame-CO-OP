"""11-25 외국어 미번역 제보(X) 정리 — 영어 75생 전수 점검(문장 17,176개)에서 남은 한국어 6줄의 원인
1) 「(지문) 대사」 꼴로만 사전에 있던 서번트 대사가 화면에서는 「지문 이름: “대사”」로 갈라져 나온다 → 지문 · 대사를 따로도 사전에(유익의 하산 등 25줄)
2) 보구 이름이 짧게(「 - 」 뒤만) 나오는 곳: 짧은 이름이 사전에 없던 것(언리미티드 로스트 웍스 등)
3) 「A · B」 꼴로만 사전에 있던 설명의 뒷조각이 다른 앞조각과 붙어 나오는 것(들키면 모든 조가 우리를 치러 온다 등)
4) 모르간처럼 왕 말투의 일인칭을 '나'로 바꿔 말하는 대사(meSw): 사전에는 '짐' 꼴만 있다 → '여'처럼 '짐'으로 되돌려 찾는다(일본어 私 · 중국어 我)
중국어 · 러시아어는 dev/zh · dev/ru done.json에 같은 규칙으로 미리 넣어 둔다(trfix1125_tr.py)
사용: python3 trfix1125_apply.py <game.html>  (zh_apply · ru_apply 앞)"""
import sys, os, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import i18n
P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if 'TRFIX1125' in s: print('이미 적용됨'); sys.exit(0)

def parts(D):
    """사전 D(ko→번역)에서 더할 조각 (ko, 번역) 목록"""
    out = {}
    for k, v in D.items():
        a = re.match(r'^\(([^()]+)\) (.+)$', k); b = re.match(r'^[（(]([^()（）]+)[)）]\s*(.+)$', v or '')
        if a and b:
            for kk, vv in ((a.group(1), b.group(1)), (a.group(2), b.group(2))):
                if kk not in D: out[kk] = vv
        if ' - ' in k and len(k) < 60:
            sk = k.split(' - ')[-1]; sv = v.split(' - ')[-1] if ' - ' in v else v
            if sk and sk not in D and re.search('[가-힣]', sk): out.setdefault(sk, sv)
        if ' · ' in k and ' · ' in (v or ''):
            ks, vs = k.split(' · '), v.split(' · ')
            if len(ks) == len(vs) == 2 and re.match(r'^(노출|정체가 드러난다|재산|건강|마력|신뢰|관계|정신|지식)', ks[0]):
                if ks[1] not in D and re.search('[가-힣]', ks[1]) and len(ks[1]) > 6: out.setdefault(ks[1], vs[1])
    return out

m, Dall = i18n._blk(s, 'I18N_DICT')
pe, pj = parts(Dall['en']), parts(Dall['ja'])
items = [(k, pe[k], pj.get(k, pe[k])) for k in pe]
s, nd, nt = i18n.add(s, items, [])

# 4) '나' 일인칭 → '짐'으로 되돌려 찾기
o = "  if(!nosplit){ const v=_trSplit(t); if(v!=null&&(!part||!HANGUL.test(v))) return lead+v+trail; }\n  return part||s;"
if s.count(o) != 1: print('못 찾음 nosplit', s.count(o)); sys.exit(1)
s = s.replace(o, """  // 모르간처럼 왕 말투의 일인칭을 '나'로 바꿔 말하는 대사(meSw): '짐'으로 되돌려 찾는다 (TRFIX1125)
  if(/(내가|나는|나를|나의|나도|나에게|나와|나보다|나만|나였)/.test(t)&&!t.includes('짐')){ const k=t.replace(/내가/g,'짐이').replace(/나는/g,'짐은').replace(/나를/g,'짐을').replace(/나의/g,'짐의').replace(/나도/g,'짐도').replace(/나에게/g,'짐에게').replace(/나와/g,'짐과').replace(/나보다/g,'짐보다').replace(/나만/g,'짐만').replace(/나였/g,'짐이었'); if(k!==t){ const q=tr(k); if(!HANGUL.test(q)) return lead+(LANG==='ja'?q.replace(/[朕余]/g,'私'):ZH?q.replace(/[朕余]/g,'我'):q)+trail; } }
""" + o)
# 5) 「{0}{1}의 보구: …」처럼 맨 앞 {0}이 앞 문장을 받는 틀: {0}은 비었거나 문장 끝(. 」 ” 등 + 빈칸)이어야 한다
#    예전: 「다카하시 이즈미가 보구까지 알려 주었다. 버서커(…)의 보구: …」 → {0}=「다카하시 」로 잘려 「Takahashi Noble Phantasm of Izumi …」
for o, n in [("L.map(([k,v,x])=>{ const toks=[];", "L.map(([k,v,x])=>{ const toks=[]; toks.pre=/^\\{0\\}\\{1\\}(의 (보구|정체|스킬)| 무엇을 빌 것인가)/.test(k);"),
             ("const m=_tplMatch(T.toks,t,T.x); if(!m) continue;", "const m=_tplMatch(T.toks,t,T.x); if(!m) continue;"),
             ("function _tplMatch(toks,s,one){", "function _tplMatch(toks,s,one){ const pre=!!toks.pre;"),
             ("      if(one&&i===0&&/[.!?…”」)]\\s/.test(v)) continue;", "      if(one&&i===0&&/[.!?…”」)]\\s/.test(v)) continue;\n      if(pre&&i===0&&v&&!/[.!?…”」)]\\s*$/.test(v)) continue;   // TRFIX1125: 앞 문장을 받는 {0}")]:
    if s.count(o) != 1: print('못 찾음', o[:50], s.count(o)); sys.exit(1)
    s = s.replace(o, n)
open(P, 'w', encoding='utf-8').write(s)
print('trfix1125 적용', nd)
