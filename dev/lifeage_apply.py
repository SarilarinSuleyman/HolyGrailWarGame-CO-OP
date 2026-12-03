"""11-25: 결과 카드의 생몰 줄 「1984 – 2070 · 86세」
- 예전: 문장 틀 「{0}세 → Age {0}」가 앞부분 전체를 나이로 삼켜 영어 「Age 1984 – 2070 · 86」, 러시아어 「Возраст 1984 – 2070 · 86」.
- 이제 언어마다 그 문화권에서 흔한 꼴로 직접 만든다: 영어 「· aged 86」, 러시아어 「· 86 лет」(1 год · 2 года · 5 лет),
  일본어 「· 86歳」, 중국어 「· 86岁 / 86歲」, 한국어 「· 86세」 (일본어 · 중국어 · 한국어는 예전과 같다)
사용: python3 lifeage_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'lifeAge=' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

rp("// 「기록 복사」 문구: 화면 언어를 따른다 (11-21)\nfunction shareText(r){",
   "// 결과 카드 생몰 줄의 나이: 언어마다 흔한 꼴 (11-25)\n"
   "const lifeAge=a=>{ const L=typeof LANG==='string'?LANG:'ko'; if(L==='en') return `aged ${a}`;\n"
   "  if(L==='ru'){ const n=a%10, h=a%100; return a+' '+(n===1&&h!==11?'год':n>=2&&n<=4&&(h<10||h>=20)?'года':'лет'); }\n"
   "  return a+({ja:'歳',zhs:'岁',zht:'歲'}[L]||'세'); };\n"
   "// 「기록 복사」 문구: 화면 언어를 따른다 (11-21)\nfunction shareText(r){")
rp('<div class="rd">${r.born} – ${r.died} · ${r.age}세</div>', '<div class="rd">${r.born} – ${r.died} · ${lifeAge(r.age)}</div>')

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
open(P, 'w', encoding='utf-8').write(s)
print('lifeage 적용')
