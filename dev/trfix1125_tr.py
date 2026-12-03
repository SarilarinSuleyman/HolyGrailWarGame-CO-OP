"""trfix1125_apply.py와 같은 규칙으로 중국어(zh/done.json) · 러시아어(ru/done.json)에 조각을 더한다 (한 번 돌리면 됨)"""
import json, re, os
H = os.path.dirname(os.path.abspath(__file__))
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


z = json.load(open(H + '/zh/done.json', encoding='utf-8'))
zs = parts({k: v[0] for k, v in z.items()}); zt = parts({k: v[1] for k, v in z.items()})
nz = 0
for k, v in zs.items():
    if k not in z: z[k] = [v, zt.get(k, v)]; nz += 1
json.dump(z, open(H + '/zh/done.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
r = json.load(open(H + '/ru/done.json', encoding='utf-8'))
rr = parts(r); nr = 0
for k, v in rr.items():
    if k not in r: r[k] = v; nr += 1
json.dump(r, open(H + '/ru/done.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('zh +', nz, 'ru +', nr)
