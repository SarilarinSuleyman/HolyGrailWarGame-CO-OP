"""하베트롯 일본어 1인칭: 私 · わたし → ボク, 마스터를 부르는 あなた → キミ (공식 말투, 커뮤니티 지적 11-25)
- あなた는 대사에서만(한국어에 「당신」이 든 지문 · 서술은 그대로)
- 하베트롯이 하는 말(대사 · 관계 대사 · 검귀 대사 · 라이벌 · 마지막 말 등)의 일본어 사전 · 문장 틀만 고친다
- 지문(「(그녀는 …)」)은 그대로. 다른 서번트와 같이 쓰는 문장은 건드리지 않는다
사용: python3 jaboku_apply.py <game.html>"""
import sys, re, json
P = sys.argv[1]; s = open(P, encoding='utf-8').read()
SID = 'habetrot'
if '/* JABOKU */' in s: print('이미 적용됨'); sys.exit(0)

def val(i):
    c = s[i]
    if c in '"\'':
        j = i + 1
        while s[j] != c: j += 2 if s[j] == '\\' else 1
        return s[i:j + 1]
    if c in '[{':
        d = 0; j = i; q = None
        while True:
            ch = s[j]
            if q:
                if ch == '\\': j += 1
                elif ch == q: q = None
            elif ch in '"\'`': q = ch
            elif ch in '[{': d += 1
            elif ch in ']}':
                d -= 1
                if d == 0: return s[i:j + 1]
            j += 1
    return ''
lines = set()
for m in re.finditer(r'(?:"%s"|\b%s)\s*[:=]\s*|\["%s"\]\s*=\s*(?:Object\.assign\([^,]*,\s*)?' % (SID, SID, SID), s):
    v = val(m.end())
    for q in re.findall(r'"((?:[^"\\]|\\.)*)"', v):
        q = json.loads('"' + q + '"')
        if re.search('[가-힣]', q): lines.add(q)
# 사전 열쇠 후보: 그대로 · {M}→{1}/{0} · 지문 뒤 대사 · RIVAL처럼 「하베트롯: “…”」의 따옴표 안
keys = {}
for k in lines:
    for x in (k, re.sub(r'^\([^)]*\)\s*', '', k)):
        for y in (x, x.replace('{M}', '{1}'), x.replace('{M}', '{0}')): keys[y] = k
    mq = re.match(r'^하베트롯: “(.*)”$', k)
    if mq: keys[mq.group(1)] = k
def boku(t, you):
    t = t.replace('私たち', 'ボクたち').replace('わたしたち', 'ボクたち').replace('私', 'ボク').replace('わたし', 'ボク')
    return t.replace('あなた', 'キミ') if you else t
# 다른 서번트도 쓰는 문장은 빼기: 게임 안에 같은 한국어가 하베트롯 밖에도 나오면 건너뜀
a0 = s.index('const I18N_DICT='); b0 = s.index('\n', s.index('const I18N_TPL=')); SRC = s[:a0] + s[b0:]
def shared(k): return SRC.count(k) > 1   # 원문(사전 밖)에 두 번 이상 = 다른 곳에서도 쓰는 문장
n = 0; skipped = []
for k in sorted(keys):
    kj = json.dumps(k, ensure_ascii=False)
    for m in list(re.finditer(re.escape(kj) + r'(:|,)("(?:[^"\\]|\\.)*")', s)):
        ja = json.loads(m.group(2))
        you = '당신' not in k and '당신' not in keys[k]
        if not re.search('私|わたし' + ('|あなた' if you else ''), ja) or re.search('[가-힣]', ja): continue
        if shared(keys[k]): skipped.append(k); continue
        new = json.dumps(boku(ja, you), ensure_ascii=False)
        s = s[:m.start(2)] + new + s[m.end(2):]; n += 1
s = s.replace('const I18N_DICT=', '/* JABOKU */const I18N_DICT=', 1)
open(P, 'w', encoding='utf-8').write(s)
print('jaboku 적용', n, '· 건너뜀', len(skipped), skipped[:3])
