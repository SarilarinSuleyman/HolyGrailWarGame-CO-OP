"""러시아어(ru)를 게임에 넣는다 (11-25). 번역: 러시아어 사용자 커뮤니티의 팬 번역(v2.02 기준) + 이후 추가분.
- 사전은 게임 파일에 넣지 않고 public/assets/i18n/ru.js로 따로 둔다(러시아어를 고른 사람만 받는다). 없는 문장은 영어로.
  원본: dev/ru/done.json ({한국어: 러시아어}, 문장 · 문장 틀 함께). 새 문장은 dev/ru/rutool.py로.
- 엔진: 언어 목록 · 로딩 · 사전 합치기 · 언어 표(en 옆에 ru) · 이름 · 대명사 · 복수형 {год|года|лет} ·
  마스터 성별 {м:пришёл|ж:пришла} · 따옴표 «» · 계절/연도 · 달 이름 · 글꼴 · 배치.
- 공개 전(RU_ON=false): 언어 창에 없고 브라우저 언어로 고르지 않는다. 주소 ?lang=ru로만 켠다.
- build.sh 맨 끝(다른 apply 스크립트 뒤)에 둔다: 그 뒤에 붙는 언어 표에는 ru가 없어 영어로 보인다.
사용: python3 dev/ru/ru_apply.py <game.html> [--on]"""
import sys, os, re, json, hashlib
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import jsscan as J
from ru_data import EXTRA, PRON_RU, MON_RU

args = [a for a in sys.argv[1:] if not a.startswith('--')]; ON = '--on' in sys.argv
P = args[0]
s = open(P, encoding='utf-8').read()
if 'const RU_ON=' in s: print('이미 적용됨'); sys.exit(0)
miss = []
def rp(o, n, c=1):
    global s
    k = s.count(o)
    if k != c: miss.append((o[:100], k)); return
    s = s.replace(o, n)
def jq(x): return "'" + x.replace('\\', '\\\\').replace("'", "\\'") + "'"

# ---- ① 사전 파일 ----
done = json.load(open(os.path.join(HERE, 'done.json'), encoding='utf-8'))
D = json.loads(re.search(r'const I18N_DICT=(\{.*?\});\n', s, re.S).group(1))
T = json.loads(re.search(r'const I18N_TPL=(\{.*?\});\n', s, re.S).group(1))
d = {k: done[k] for k in D['en'] if k in done}
t = [[x[0], done[x[0]]] + x[2:] for x in T['en'] if x[0] in done]
body = '/* 성배가 차는 밤 — 러시아어 사전 (dev/ru/ru_apply.py가 만든다 · 번역: 러시아어 팬 번역 + 추가분) */\nwindow.I18N_RU=' + json.dumps({'d': d, 't': t}, ensure_ascii=False, separators=(',', ':')) + ';\n'
out_dir = os.path.join(ROOT, 'public', 'assets', 'i18n'); os.makedirs(out_dir, exist_ok=True)
open(os.path.join(out_dir, 'ru.js'), 'w', encoding='utf-8').write(body)
ver = hashlib.md5(body.encode('utf-8')).hexdigest()[:8]
print('ru 사전', len(d), '/', len(D['en']), '틀', len(t), '/', len(T['en']), f'{len(body.encode())/1e6:.1f}MB', ver)

# ---- ② 언어 표: en 옆에 ru (사전 · 문장 틀 JSON은 건너뛴다) ----
CS = {x['en']: x['ru'] for x in json.load(open(os.path.join(HERE, 'code-strings.json'), encoding='utf-8'))}
CS.update(EXTRA)
PATCH = [(x['find'], x['replace']) for x in json.load(open(os.path.join(HERE, 'code-patches.json'), encoding='utf-8'))]
LIT = re.compile(r"'((?:[^'\\\n]|\\.)*)'")
left = set()
def ru_lit(raw):
    if raw in CS: return jq(CS[raw].replace("\\'", "'")) if "\\'" in raw or "'" in CS[raw] else "'" + CS[raw] + "'"
    if re.search(r'[A-Za-z]{2}', re.sub(r'<[^>]+>|TYPE-MOON', '', raw)) and not re.search('[А-яЁё]', raw) and not re.fullmatch(r'[\w\-]+-[A-Z]{2}|[a-z]{2}(-\w+)?', raw): left.add(raw)
    return "'" + raw + "'"
def ru_val(v):
    if v.startswith("'"): return ru_lit(LIT.match(v).group(1))
    if re.match(r'\{\s*\w+:\[\[/', v): return '{}'   # 서번트 말투 규칙(영어 정규식) — 러시아어는 번역에 이미 반영
    for f, r in PATCH:
        if f.startswith('en:') and r.startswith('en:') and v.startswith(f[3:3+12]): f, r = f[3:], r[3:]
        if f in v: v = v.replace(f, r)
    return LIT.sub(lambda m: ru_lit(m.group(1)), v)
spans = []
a = s.find('const I18N_DICT='); b = s.find(';\n', a); spans.append((a, b))
a = s.find('const I18N_TPL='); b = s.find(';\n', a); spans.append((a, b))
a = s.find('const LANG_SUB='); b = s.find('};\n', a); spans.append((a, b))
regions = []; p0 = 0
for a, b in sorted(spans): regions.append((p0, a)); p0 = b
regions.append((p0, len(s)))
ins = []
for ra, rb in regions:
    for ea, eb, rest in J.lang_maps(s, ra, rb):
        if any(k == 'ru' for k, _, _ in rest): continue
        if not any(k in ('ja', 'zhs', 'zht') for k, _, _ in rest): continue
        ins.append((eb, ',ru:' + ru_val(s[ea:eb])))
for pos, txt in sorted(ins, reverse=True): s = s[:pos] + txt + s[pos:]
print('언어 표', len(ins), '곳에 ru')
if left:
    print('영어로 남는 글', len(left))
    for x in sorted(left): print('   ', x[:100])

# ---- ③ 로딩 화면: 러시아어 사전 받기 ----
rp("const ZO=true,LS=['ko','en','ja','zhs','zht'];", "const ZO=true,RO=false,LS=['ko','en','ja','zhs','zht','ru'];")
rp("(ZO&&n.startsWith('zh'))?(/hant|tw|hk|mo/.test(n)?'zht':'zhs'):'en'}catch(e){}}window.__LANG=L;",
   "(ZO&&n.startsWith('zh'))?(/hant|tw|hk|mo/.test(n)?'zht':'zhs'):(RO&&n.startsWith('ru'))?'ru':'en'}catch(e){}}window.__LANG=L;")
m = re.search(r" if\(L==='zhs'\|\|L==='zht'\) document\.write\('<script src=\"assets/i18n/'\+L\+'\.js\?v='\+\{zhs:'[0-9a-f]{8}',zht:'[0-9a-f]{8}'\}\[L\]\+'\"><\\/script>'\);\n", s)
if not m: miss.append(('zh 로더', 0))
else: s = s[:m.end()] + " if(L==='ru') document.write('<script src=\"assets/i18n/ru.js?v=" + ver + "\"><\\/script>');\n" + s[m.end():]

# ---- ④ 언어 · 사전 ----
rp("const LANGS=['ko','en','ja','zhs','zht'];", "const LANGS=['ko','en','ja','zhs','zht','ru'];\nconst RU_ON=false;   // 러시아어 공개 전: 언어 창에 없고 자동으로 고르지 않는다(주소 ?lang=ru로만) — ru_apply.py --on으로 켠다")
rp("(ZH_ON&&n.startsWith('zh'))?(/hant|tw|hk|mo/.test(n)?'zht':'zhs'):'en'; })();",
   "(ZH_ON&&n.startsWith('zh'))?(/hant|tw|hk|mo/.test(n)?'zht':'zhs'):(RU_ON&&n.startsWith('ru'))?'ru':'en'; })();")
rp("const ZH=LANG==='zhs'||LANG==='zht', CJK=ZH||LANG==='ja';",
   "const ZH=LANG==='zhs'||LANG==='zht', CJK=ZH||LANG==='ja', RU=LANG==='ru', XL=ZH||RU;   // XL: 영어 위에 덮는 언어(없는 문장은 영어)")
rp("const _ZHD=ZH&&typeof window!=='undefined'&&window.I18N_ZH||null;",
   "const _ZHD=ZH&&typeof window!=='undefined'&&window.I18N_ZH||null, _RUD=RU&&typeof window!=='undefined'&&window.I18N_RU||null, _XD=ZH?_ZHD:_RUD;")
rp("const I18N_D=ZH?Object.assign({},(typeof I18N_DICT!=='undefined'&&I18N_DICT.en)||{},_ZHD?_ZHD.d:{}):",
   "const I18N_D=XL?Object.assign({},(typeof I18N_DICT!=='undefined'&&I18N_DICT.en)||{},_XD?_XD.d:{}):")
rp("const L=ZH?(()=>{ const z=_ZHD?_ZHD.t:[],", "const L=XL?(()=>{ const z=_XD?_XD.t:[],")

# ---- ⑤ tr(): 복수형 · 마스터 성별 · 따옴표 (캐시에는 표기 그대로 두고 꺼낼 때 고른다) ----
rp("function tr(s){\n  if(LANG==='ko'||!s||!HANGUL.test(s)) return s;\n  const hit=_trc.get(s); if(hit!==undefined) return hit;\n  { const dc=_trcD.get(s); if(dc&&dc[0]<=_tplDepth) return dc[1]; }",
   "// 러시아어: 숫자 뒤 복수형 {год|года|лет} · 마스터 성별 {м:пришёл|ж:пришла} · 따옴표 «»\n"
   "function _ruSex(){ try{ return typeof Sim!=='undefined'&&Sim.S&&Sim.S.sex==='f'; }catch(e){ return false; } }\n"
   "function _ruFin(r){ if(typeof r!=='string') return r;\n"
   "  if(r.indexOf('|')>=0){ r=r.replace(/(\\d+)(\\s*)\\{([^|{}]+)\\|([^|{}]+)\\|([^|{}]+)\\}/g,(m,n,sp,a,b,c)=>{ n=+n; return n+sp+(n%10==1&&n%100!=11?a:n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?b:c); });\n"
   "    if(r.indexOf('{м:')>=0){ const f=_ruSex(); r=r.replace(/\\{м:([^|{}]*)\\|ж:([^|{}]*)\\}/g,(m,a,b)=>f?b:a); } }\n"
   "  if(/[“”]/.test(r)) r=r.replace(/“/g,'«').replace(/”/g,'»');\n"
   "  return r; }\n"
   "function tr(s){\n  if(LANG==='ko'||!s||!HANGUL.test(s)) return s;\n  const hit=_trc.get(s); if(hit!==undefined) return RU?_ruFin(hit):hit;\n  { const dc=_trcD.get(s); if(dc&&dc[0]<=_tplDepth) return RU?_ruFin(dc[1]):dc[1]; }")
rp("_trcD.set(s,[d0,r]); } } return r;\n}", "_trcD.set(s,[d0,r]); } } return RU?_ruFin(r):r;\n}")

# 화면 글: 한글이 없는 글(직접 쓴 말 · 이미 옮긴 글)의 따옴표도 «»
rp("    const v=root.nodeValue, r=tr(v); if(r!==v) root.nodeValue=r; return; }",
   "    const v=root.nodeValue; let r=tr(v); if(RU&&/[“”]/.test(r)) r=_ruFin(r); if(r!==v) root.nodeValue=r; return; }")
rp("  while(n){ if(n.nodeType===3){ const v=n.nodeValue; if(HANGUL.test(v)){ const r=tr(v); if(r!==v) n.nodeValue=r; } }",
   "  while(n){ if(n.nodeType===3){ const v=n.nodeValue; if(HANGUL.test(v)){ const r=tr(v); if(r!==v) n.nodeValue=r; } else if(RU&&/[“”]/.test(v)) n.nodeValue=_ruFin(v); }")

# ---- ⑥ 대명사 · 첫 글자 대문자 ----
rp("const _PRON={'그':{he:'he',him:'him',his:'his',He:'He',His:'His',ja:'彼',zh:'他'},'그녀':{he:'she',him:'her',his:'her',He:'She',His:'Her',ja:'彼女',zh:'她'}};",
   "const _PRON={'그':{he:'he',him:'him',his:'his',He:'He',His:'His',ja:'彼',zh:'他',ru:" + json.dumps(PRON_RU['그'], ensure_ascii=False) + "},'그녀':{he:'she',him:'her',his:'her',He:'She',His:'Her',ja:'彼女',zh:'她',ru:" + json.dumps(PRON_RU['그녀'], ensure_ascii=False) + "}};")
rp("if(p) return LANG==='ja'?p.ja:ZH?p.zh:(p[f]||q); }", "if(p) return LANG==='ja'?p.ja:ZH?p.zh:RU?(p.ru[f]||q):(p[f]||q); }")
rp("    if(LANG==='en'){ const o2=out.replace(/^(\\W*)([a-z])/,(_,a,b)=>a+b.toUpperCase()); if(o2!==out) _autoCap.set(o2,out); out=o2; }",
   "    if(LANG==='en'){ const o2=out.replace(/^(\\W*)([a-z])/,(_,a,b)=>a+b.toUpperCase()); if(o2!==out) _autoCap.set(o2,out); out=o2; }\n"
   "    if(RU){ const o2=out.replace(/^([^0-9A-Za-zА-яЁё]*)([а-яё])/,(_,a,b)=>a+b.toUpperCase()); if(o2!==out) _autoCap.set(o2,out); out=o2; }")

# ---- ⑦ 사람 이름(5번째 칸) ----
NR = json.load(open(os.path.join(HERE, 'names.json'), encoding='utf-8'))
m = re.search(r'const I18N_NAMES=(\{.*?\});\n', s)
N = json.loads(m.group(1))
for k, v in N.items():
    assert len(v) == 5, (k, v); v.append(NR[k])
s = s[:m.start(1)] + json.dumps(N, ensure_ascii=False, separators=(',', ':')) + s[m.end(1):]
zs = NR['_ZH_SUR']
rp("const _ZH_SUR={'장':['Zhang','張','z','张','張'],'류':['Liu','劉','z','刘','劉']};",
   "const _ZH_SUR={'장':['Zhang','張','z','张','張'," + jq(zs['장']) + "],'류':['Liu','劉','z','刘','劉'," + jq(zs['류']) + "]};")
rp("const L=LANG==='ja'?1:LANG==='zhs'?3:LANG==='zht'?4:0", "const L=LANG==='ja'?1:LANG==='zhs'?3:LANG==='zht'?4:RU?5:0", 2)
rp("    if(L&&(kinds.has('j')||kinds.has('z'))) return out.join('');\n    return out.join(L?'・':' ');",
   "    if(RU) return out.join(' ');\n    if(L&&(kinds.has('j')||kinds.has('z'))) return out.join('');\n    return out.join(L?'・':' ');")
rp("return ZH?es[L]+eg[L]:L?es[1]+'・'+eg[1]:es[0]+' '+eg[0]; }", "return ZH?es[L]+eg[L]:RU?es[L]+' '+eg[L]:L?es[1]+'・'+eg[1]:es[0]+' '+eg[0]; }")
rp("const k=LANG==='ja'?1:LANG==='zhs'?3:LANG==='zht'?4:0;", "const k=LANG==='ja'?1:LANG==='zhs'?3:LANG==='zht'?4:RU?5:0;")

# ---- ⑧ 판정 칩 · 따옴표 · 연도 · 달 ----
rp("  const L=CJK?LANG:'en'; let ok=true;", "  const L=CJK||RU?LANG:'en'; let ok=true;")
rp("ZH?(q.length<3?q.join('和'):q.slice(0,-1).join('、')+'和'+q[q.length-1]):q.length<3?q.join(' and ')",
   "ZH?(q.length<3?q.join('和'):q.slice(0,-1).join('、')+'和'+q[q.length-1]):RU?(q.length<3?q.join(' и '):q.slice(0,-1).join(', ')+' и '+q[q.length-1]):q.length<3?q.join(' and ')")
rp("return LANG==='en'?`${n} ${y}`:LANG==='ja'?", "return RU?`${n} ${y} года`:LANG==='en'?`${n} ${y}`:LANG==='ja'?")
rp("const MON=['January',", "const MON=RU?" + json.dumps(MON_RU, ensure_ascii=False) + ":['January',")
rp("function relQ(n){ const t=tr(n); return LANG==='ja'?`「${t}」`:LANG==='ko'?`‘${t}’`:`“${t}”`; }",
   "function relQ(n){ const t=tr(n); return LANG==='ja'?`「${t}」`:LANG==='ko'?`‘${t}’`:RU?`«${t}»`:`“${t}”`; }")
rp("q.textContent=(LANG==='ja'||LANG==='zht'?'「'+m[2]+'」':'“'+m[2]+'”');", "q.textContent=(LANG==='ja'||LANG==='zht'?'「'+m[2]+'」':RU?'«'+m[2]+'»':'“'+m[2]+'”');")
rp("return /[가-힣]/.test(q)&&LANG!=='ko'?(LANG==='ja'||LANG==='zht'?'「'+tr(w)+'」':'“'+tr(w)+'.”'):q; };",
   "return /[가-힣]/.test(q)&&LANG!=='ko'?(LANG==='ja'||LANG==='zht'?'「'+tr(w)+'」':RU?'«'+tr(w)+'.»':'“'+tr(w)+'.”'):q; };")
rp("return LANG==='ja'||LANG==='zht'?'「'+q+'」':'“'+q+'”'; }", "return LANG==='ja'||LANG==='zht'?'「'+q+'」':RU?'«'+q+'»':'“'+q+'”'; }")
# 기록 복사(결과 글)
rp("cj=LANG!=='en', C=cj?'：':': ';", "cj=LANG!=='en'&&!RU, C=cj?'：':': ';")
rp("wt=LANG==='en'&&r.hero&&/^[A-Z][a-z]/.test(wt0)?wt0[0].toLowerCase()+wt0.slice(1):wt0;",
   "wt=(LANG==='en'&&r.hero&&/^[A-Z][a-z]/.test(wt0))||(RU&&r.hero&&/^[А-ЯЁ][а-яё]/.test(wt0))?wt0[0].toLowerCase()+wt0.slice(1):wt0;")
rp("const head=LANG==='en'?`${nm} (${r.born}–${r.died}, age ${r.age})`:", "const head=RU?`${nm} (${r.born}–${r.died}, возраст ${r.age})`:LANG==='en'?`${nm} (${r.born}–${r.died}, age ${r.age})`:")
rp("const withH=!r.hero?'':LANG==='en'?`with ${hc} ${hn}, `:", "const withH=!r.hero?'':RU?`вместе со Слугой (${hc} ${hn}), `:LANG==='en'?`with ${hc} ${hn}, `:")
rp("const q=x=>LANG==='ja'||LANG==='zht'?'「'+x.replace(/。$/,LANG==='ja'?'':'。')+'」':'“'+x+'”';",
   "const q=x=>LANG==='ja'||LANG==='zht'?'「'+x.replace(/。$/,LANG==='ja'?'':'。')+'」':RU?'«'+x+'»':'“'+x+'”';")
rp("const to=!r.lastTo?'':LANG==='en'?`To ${T(r.lastTo)}: `:", "const to=!r.lastTo?'':RU?`${T(r.lastTo)}: `:LANG==='en'?`To ${T(r.lastTo)}: `:")
rp("[...tr('진심')].join(LANG==='en'?'':'  ')", "[...tr('진심')].join(LANG==='en'||RU?'':'  ')")

# ---- ⑨ 글꼴 · 언어 창 · 로비 ----
rp("  if(ZH){ const f=LANG==='zht'?'TC':'SC', l=document.createElement('link');",
   "  if(RU){ const l=document.createElement('link'); l.rel='stylesheet'; l.href='https://fonts.googleapis.com/css2?family=PT+Serif:ital,wght@0,400;0,700;1,400&family=PT+Sans:wght@400;700&family=Cormorant+Garamond:wght@500;600&display=swap'; document.head.appendChild(l); }\n"
   "  if(ZH){ const f=LANG==='zht'?'TC':'SC', l=document.createElement('link');")
rp("""concat(LANG==='ja'?["16px 'Noto Serif JP'","16px 'Noto Sans JP'"]:ZH?""", """concat(LANG==='ja'?["16px 'Noto Serif JP'","16px 'Noto Sans JP'"]:RU?["16px 'PT Serif'","16px 'PT Sans'"]:ZH?""")
rp("const LANG_LIST=[['ko','한국어'],['en','English'],['ja','日本語']].concat(ZH_ON||ZH?[['zhs','简体中文'],['zht','繁體中文']]:[]);",
   "const LANG_LIST=[['ko','한국어'],['en','English'],['ja','日本語']].concat(ZH_ON||ZH?[['zhs','简体中文'],['zht','繁體中文']]:[]).concat(RU_ON||RU?[['ru','Русский']]:[]);")
rp("zht:'중국어 (번체)',cur:'사용 중'", "zht:'중국어 (번체)',ru:'러시아어',cur:'사용 중'")
rp("zht:'Chinese (Traditional)',cur:'In use'", "zht:'Chinese (Traditional)',ru:'Russian',cur:'In use'")
rp("zht:'中国語（繁体字）',cur:'使用中'", "zht:'中国語（繁体字）',ru:'ロシア語',cur:'使用中'")
rp("zht:'繁体中文',cur:'使用中',t:'语言',x:'关闭'}", "zht:'繁体中文',ru:'俄语',cur:'使用中',t:'语言',x:'关闭'}")
rp("zht:'繁體中文',cur:'使用中',t:'語言',x:'關閉'}};", "zht:'繁體中文',ru:'俄語',cur:'使用中',t:'語言',x:'關閉'},\n"
   "  ru:{ko:'Корейский',en:'Английский',ja:'Японский',zhs:'Китайский (упрощённый)',zht:'Китайский (традиционный)',ru:'Русский',cur:'Выбран',t:'Язык',x:'Закрыть'}};")
rp("['en','ja','zhs','zht'].includes(LANG)?LANG:'ko'", "['en','ja','zhs','zht','ru'].includes(LANG)?LANG:'ko'", 3)

# ---- ⑩ CSS ----
rp(".lang-en .title{font-size:clamp(40px,6vw,64px)}",
   ".lang-ru{--f-display:'Cormorant Garamond','PT Serif','Gowun Batang',serif;--f-story:'PT Serif','Gowun Batang',serif;--f-ui:'PT Sans','IBM Plex Sans KR',system-ui,sans-serif}\n"
   ".lang-en .title{font-size:clamp(40px,6vw,64px)}\n.lang-ru .title{font-size:clamp(34px,5.4vw,58px)}")
rp(".lang-ja .hname,.lang-zhs .hname,.lang-zht .hname{", ".lang-ja .hname,.lang-zhs .hname,.lang-zht .hname,.lang-ru .hname{")
rp("</head>", "<style>/* 11-25 러시아어: 긴 라벨 배치 */"
   "html.lang-ru body .stat{grid-template-columns:66px minmax(0,1fr) 30px}html.lang-ru body .stat.rlw{grid-template-columns:66px minmax(0,1fr) auto}"
   "html.lang-ru body #gAge{white-space:nowrap}html.lang-ru body .params{grid-template-columns:1fr 1.5fr 1.15fr 1fr 1fr}html.lang-ru body .params small{white-space:nowrap}"
   "html.lang-ru body .vs .pg{grid-template-columns:repeat(5,auto);justify-content:space-between;column-gap:6px}"
   "@media (max-width:560px){html.lang-ru body .bar .who{flex-wrap:wrap;row-gap:4px}}"
   "html.lang-ru body .l2-bond.lock{flex-wrap:wrap}html.lang-ru body .past-item .top{flex-wrap:wrap;row-gap:4px}html.lang-ru body .past-item .top .bx{margin-left:auto}"
   "html.lang-ru body .past-item .no{white-space:nowrap}html.lang-ru body .l2-bond.lock .r{flex-basis:100%;order:3;margin:2px 0 0 34px;white-space:normal}"
   "</style></head>")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
if ON: s = s.replace('const RU_ON=false;', 'const RU_ON=true;').replace('const ZO=true,RO=false,', 'const ZO=true,RO=true,')
open(P, 'w', encoding='utf-8').write(s)
print('러시아어 적용', '(공개)' if ON else '(숨김: ?lang=ru)')
