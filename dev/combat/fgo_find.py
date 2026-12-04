# Find each missing servant's stage-1 battle sprite on the FGO Fandom wiki; writes fgo_urls.json {id: {title, file, url}}
import json, time, urllib.request, urllib.parse, re, sys, os
D = os.path.dirname(os.path.abspath(__file__))
API = 'https://fategrandorder.fandom.com/api.php?'
TITLE = {'alexander': 'Iskandar', 'lubu': 'Lu Bu Fengxian', 'jalter': "Jeanne d'Arc (Alter)", 'kojiro': 'Sasaki Kojirou', 'emiya_alter': 'EMIYA (Alter)',
         'paracelsus': 'Paracelsus von Hohenheim', 'tamamocat': 'Tamamo Cat', 'kinghassan': 'King Hassan', 'cursedarm': 'Cursed Arm Hassan',
         'hundred': 'Hundred Personality Hassan', 'serenity': 'Serenity', 'hessian': 'Hessian Lobo', 'sanzang': 'Xuanzang Sanzang', 'yuyoku': 'Yuyu Hassan',
         'nameless': 'Nameless (Assassin)'}
def get(q):
    req = urllib.request.Request(API + urllib.parse.urlencode({**q, 'format': 'json'}), headers={'User-Agent': 'Mozilla/5.0 (sprite trial)'})
    return json.load(urllib.request.urlopen(req, timeout=30))
miss = json.load(open(os.path.join(D, 'missing.json'), encoding='utf-8'))
out = json.load(open(os.path.join(D, 'fgo_urls.json'), encoding='utf-8')) if os.path.exists(os.path.join(D, 'fgo_urls.json')) else {}
for h in miss:
    if h['id'] in out and out[h['id']].get('url'): continue
    try:
        title = TITLE.get(h['id'], h['name'])
        EXACT = {'avicebron': 'Avicebron', 'ereshkigal': 'Ereshkigal', 'jalter': "Jeanne d'Arc (Alter)"}
        if h['id'] in ('yuyoku', 'nameless'): out[h['id']] = {'title': None}; continue   # not in FGO: drawn from the portrait instead
        if h['id'] in EXACT: t = EXACT[h['id']]
        else:
            r = get({'action': 'query', 'list': 'search', 'srsearch': title, 'srlimit': 1})
            hits = r['query']['search']; t = hits[0]['title'] if hits else None
        if not t: out[h['id']] = {'title': None}; continue
        imgs = get({'action': 'parse', 'page': t, 'prop': 'images', 'redirects': 1})['parse']['images']
        sp = [i for i in imgs if re.search(r'sprite', i, re.I)]
        pick = next((i for i in sp if re.search(r'Stage ?1', i, re.I) and 'Ver3' in i), None) or next((i for i in sp if re.search(r'Stage ?1|_1\.png', i, re.I)), None) or (sp[0] if sp else None)
        url = None
        if pick:
            ii = get({'action': 'query', 'titles': 'File:' + pick, 'prop': 'imageinfo', 'iiprop': 'url|size'})
            pg = next(iter(ii['query']['pages'].values())); url = pg['imageinfo'][0]['url'] if 'imageinfo' in pg else None
        out[h['id']] = {'title': t, 'file': pick, 'url': url}
        print(h['id'], '->', t, '|', pick, flush=True)
    except Exception as e:
        out[h['id']] = {'err': str(e)}; print(h['id'], 'ERR', e, flush=True)
    time.sleep(0.4)
json.dump(out, open(os.path.join(D, 'fgo_urls.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('done', sum(1 for v in out.values() if v.get('url')), '/', len(miss))
