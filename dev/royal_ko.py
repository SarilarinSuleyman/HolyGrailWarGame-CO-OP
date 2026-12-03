# 11-25: 왕의 말투(짐) 서번트는 svl이 반말 문장을 royalize로 바꾼다 → 같은 번역의 「짐」판 열쇠도 넣는다 (엔진 royalize의 정규식과 같다)
import re
RYJ = {'는':'은','를':'을','도':'도','한테':'에게','랑':'과','보다':'보다','에게':'에게','와':'과','의':'의','만':'만','라는':'이라는','다':'이다'}
_RE = re.compile(r'(^|[\s“…])(?:내가|내(?= )|나(는|를|도|한테|랑|보다|에게|와|의|만|라는|다)(?=[\s.,!?…”]))')
def royal(ko):
    def f(m):
        a, j = m.group(1), m.group(2)
        if j: return a + '짐' + RYJ[j]
        return a + ('짐이' if m.group(0)[len(a):] == '내가' else '짐의')
    return _RE.sub(f, ko)
def with_royal(rows):
    out = list(rows); have = {r[0] for r in rows}
    for r in rows:
        k = royal(r[0])
        if k != r[0] and k not in have: out.append((k,) + tuple(r[1:])); have.add(k)
    return out
