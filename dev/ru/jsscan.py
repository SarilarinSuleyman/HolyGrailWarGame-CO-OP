"""게임 코드 속 언어 표({ko:…, en:…, ja:…, zhs:…, zht:…})를 찾는 작은 JS 값 읽개.
value_end(s, i): s[i]에서 시작하는 JS 값(문자열 · 템플릿 · 정규식 · 괄호 묶음 · 화살표 함수 등)이 끝나는 자리(최상위 , 또는 } 또는 ] 앞)."""
import re

def _str(s, i, q):
    i += 1
    while s[i] != q:
        if s[i] == '\\': i += 2; continue
        i += 1
    return i + 1

def _tpl(s, i):
    i += 1
    while s[i] != '`':
        if s[i] == '\\': i += 2; continue
        if s.startswith('${', i):
            i = _group(s, i + 1, '{', '}')
            continue
        i += 1
    return i + 1

def _regex(s, i):
    i += 1; cls = False
    while True:
        c = s[i]
        if c == '\\': i += 2; continue
        if cls:
            if c == ']': cls = False
        elif c == '[': cls = True
        elif c == '/': break
        i += 1
    i += 1
    while i < len(s) and s[i].isalpha(): i += 1
    return i

_REGEX_PREV = set('(,=:[!&|?{};+-*%<>~^')

def _prev_sig(s, i):
    j = i - 1
    while j >= 0 and s[j] in ' \t\n\r': j -= 1
    return s[j] if j >= 0 else ''

def _skip(s, i):
    """i의 토큰 하나를 건너뛴다(문자열 · 템플릿 · 정규식 · 주석)."""
    c = s[i]
    if c in '\'"': return _str(s, i, c)
    if c == '`': return _tpl(s, i)
    if c == '/':
        if s.startswith('//', i): return s.index('\n', i)
        if s.startswith('/*', i): return s.index('*/', i) + 2
        p = _prev_sig(s, i)
        if p in _REGEX_PREV or p == '' or re.search(r'(return|typeof|case)\s*$', s[max(0, i - 8):i]):
            return _regex(s, i)
    return i + 1

def _group(s, i, o, c):
    """s[i]==o 인 괄호 묶음의 끝 다음 자리."""
    assert s[i] == o, (s[i], s[i-20:i+20])
    d = 0
    while True:
        ch = s[i]
        if ch in '({[': d += 1; i += 1; continue
        if ch in ')}]':
            d -= 1; i += 1
            if d == 0: return i
            continue
        i = _skip(s, i)

def value_end(s, i):
    d = 0
    while True:
        ch = s[i]
        if d == 0 and ch in ',}]': return i
        if d == 0 and ch == ')': return i
        if ch in '({[': d += 1; i += 1; continue
        if ch in ')}]': d -= 1; i += 1; continue
        i = _skip(s, i)

KEY = re.compile(r"\s*([A-Za-z_$][\w$]*|'[^']*')\s*:")

def obj_keys_after(s, i):
    """i가 어떤 키의 값 끝(, 또는 })일 때, 같은 객체의 뒤쪽 키들과 그 값 범위를 돌려준다."""
    out = []
    while s[i] == ',':
        m = KEY.match(s, i + 1)
        if not m: break
        k = m.group(1).strip("'"); a = m.end()
        while s[a] in ' \t\n': a += 1
        b = value_end(s, a); out.append((k, a, b)); i = b
    return out, i

def lang_maps(s, start=0, end=None):
    """en: 키를 가진 언어 표를 찾는다: (en 값 시작, en 값 끝, 같은 객체 뒤쪽 키 목록)."""
    end = len(s) if end is None else end
    for m in re.finditer(r"(?<=[{,])\s*en\s*:", s[start:end]):
        a = start + m.end()
        while s[a] in ' \t\n': a += 1
        try:
            b = value_end(s, a)
            rest, _ = obj_keys_after(s, b)
        except Exception:
            continue
        keys = [k for k, _, _ in rest]
        if 'ja' in keys:
            yield a, b, rest
