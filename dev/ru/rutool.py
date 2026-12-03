"""러시아어 번역 작업 도구 — 사용법은 dev/ru/README.md
  python3 dev/ru/rutool.py todo [game.html]     지금 빌드에서 아직 러시아어가 없는 문장 · 문장 틀을 dev/ru/todo.json에 뽑는다 (한국어 ko · 영어 en)
  python3 dev/ru/rutool.py ingest <파일.json>   {한국어: 러시아어} 묶음을 검사해 done.json에 넣는다
  python3 dev/ru/rutool.py stats [game.html]    진행 현황
검사: 한글이 남지 않았는지 · 자리표시({0} {1}…)가 원문과 같은지 · 복수형 {год|года|лет} · 성별 {м:…|ж:…} 표기가 바른지"""
import sys, os, re, json
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
DONE = os.path.join(HERE, 'done.json'); TODO = os.path.join(HERE, 'todo.json')
GAME = os.path.join(ROOT, 'dev', 'build', 'game.html')

def blk(s, name):
    m = re.search(r"(?:const|var|let)\s+" + name + r"\s*=\s*(\{.*?\});\n", s, re.S); return json.loads(m.group(1))
def load_done(): return json.load(open(DONE, encoding='utf-8'))
def save_done(d):
    tmp = DONE + '.tmp'; json.dump(d, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True); os.replace(tmp, DONE)
def game(path):
    s = open(path or GAME, encoding='utf-8').read(); return blk(s, 'I18N_DICT')['en'], blk(s, 'I18N_TPL')['en']
idx = lambda t: sorted(set(re.findall(r'\{(\d+)', t)))

def todo(path):
    D, T = game(path); done = load_done()
    rows = [{'ko': k, 'en': v} for k, v in D.items() if k not in done] + [{'ko': x[0], 'en': x[1], 'tpl': 1} for x in T if x[0] not in done]
    json.dump(rows, open(TODO, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('러시아어가 없는 것', len(rows), '→', os.path.relpath(TODO, ROOT))

def check(ko, ru, en):
    bad = []
    if re.search('[가-힣]', ru): bad.append('한글이 남음')
    if en is not None and idx(en) != idx(ru): bad.append(f'자리표시 {idx(en)} ≠ {idx(ru)}')
    for m in re.finditer(r'\{([^{}]*\|[^{}]*)\}', ru):
        b = m.group(1)
        if b.startswith('м:'):
            if not re.fullmatch(r'м:[^|{}]*\|ж:[^|{}]*', b): bad.append('성별 표기: ' + m.group(0))
        elif b.count('|') != 2: bad.append('복수형은 세 갈래: ' + m.group(0))
        elif not re.search(r'\d\s*$|\}\s*$', ru[:m.start()]): bad.append('복수형 앞에 숫자 자리가 없음: ' + m.group(0))
    return bad

def ingest(f):
    D, T = game(None); en = dict(D); en.update({x[0]: x[1] for x in T})
    A = json.load(open(f, encoding='utf-8')); done = load_done(); ok = 0; err = 0
    for ko, ru in A.items():
        b = check(ko, ru, en.get(ko))
        if b: err += 1; print('✗', ko[:60], '|', '; '.join(b)); continue
        done[ko] = ru; ok += 1
    save_done(done); print('넣음', ok, '문제', err)

def stats(path):
    D, T = game(path); done = load_done()
    print('문장', sum(1 for k in D if k in done), '/', len(D), '· 틀', sum(1 for x in T if x[0] in done), '/', len(T))

if __name__ == '__main__':
    a = sys.argv[1:]
    if not a: print(__doc__); sys.exit(0)
    if a[0] == 'todo': todo(a[1] if len(a) > 1 else None)
    elif a[0] == 'ingest': ingest(a[1])
    elif a[0] == 'stats': stats(a[1] if len(a) > 1 else None)
    else: print(__doc__)
