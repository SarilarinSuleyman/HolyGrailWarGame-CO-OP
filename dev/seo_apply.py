"""11-25: 검색 노출 — 「聖杯が満ちる夜」로 검색해도 안 나온다는 지적 (사용자 결정: 첫 화면에 모든 언어를 담는 방식)
- 첫 화면 글은 파일 안에 한국어뿐이고, 다른 언어는 게임이 열린 뒤 사전으로 바꿔 끼운다 → 검색 엔진은 일본어 · 중국어 첫 화면을 볼 일이 없었다
- 첫 화면에 영어 · 일본어 · 중국어 간체 · 번체의 제목 · 한 줄 소개 · 소개 두 문단을 숨긴 묶음으로 넣는다 (사람에게 보이는 화면은 그대로)
- 머리에 Google Search Console 소유 확인 메타 태그 (11-25)
- 머리에 검색 엔진용 사이트 별칭(JSON-LD alternateName)과 미리보기 카드의 다른 언어(og:locale:alternate)
- 러시아어: 공개(RU_ON, v2.03)와 함께 넣음. robots.txt · sitemap.xml은 public/에 따로 둔다
사용: python3 seo_apply.py <game.html>  (build.sh 맨 끝)"""
import sys, json
P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if 'id="seoML"' in s: print('이미 적용됨'); sys.exit(0)
URL = 'https://holygrailwargame.cupnight.workers.dev/'
L = [
 ('en', 'The Night the Grail Fills', 'An unofficial fan-made Holy Grail War simulation',
  "Beneath a certain city sleeps the Holy Grail, an omnipotent wish-granting device. Once every sixty years, when the Grail fills with mana, red Command Spells appear on the backs of seven Masters' hands. They summon heroes of myth and history and wage a fourteen-day war for the Grail.",
  'You are born at random in that city. It might be Seoul, Prague or Nagasaki. You cannot choose what family you are born into, when the Command Spells will appear, or who will answer your call. In your one and only life, you face the Holy Grail War to come.'),
 ('ja', '聖杯が満ちる夜', '非公式ファンメイド聖杯戦争シミュレーション',
  'とある街の地の底には、願いを叶えるという万能の願望機、聖杯が眠っている。六十年に一度、聖杯に魔力が満ちると、七人のマスターの手の甲に赤い令呪が浮かび上がる。彼らは神話と歴史の英雄を召喚し、十四日のあいだ聖杯を奪い合う戦いを続ける。',
  'あなたはその街に無作為に生まれる。ソウルかもしれないし、プラハかもしれないし、長崎かもしれない。どんな家の子になるのか、令呪がいつ浮かぶのか、誰が呼びかけに応えるのかは選べない。ただ一度きりの人生で、やがて来る聖杯戦争を迎える。'),
 ('zh-Hans', '圣杯满溢之夜', '非官方同人圣杯战争模拟',
  '某座城市的地底，沉睡着据说能实现愿望的万能许愿机——圣杯。每隔六十年，当圣杯中注满魔力时，七名御主的手背上便会浮现出赤红的令咒。他们召唤神话与历史中的英雄，在十四天里为了争夺圣杯而持续战斗。',
  '你会随机降生在那座城市。可能是首尔，可能是布拉格，也可能是长崎。生在什么样的家庭、令咒何时浮现、谁会响应召唤，都无法选择。在仅有一次的人生中，迎接即将到来的圣杯战争。'),
 ('zh-Hant', '聖杯滿溢之夜', '非官方同人聖杯戰爭模擬',
  '某座城市的地底，沉睡著據說能實現願望的萬能許願機——聖杯。每隔六十年，當聖杯中注滿魔力時，七名御主的手背上便會浮現出赤紅的令咒。他們召喚神話與歷史中的英雄，在十四天裡為了爭奪聖杯而持續戰鬥。',
  '你會隨機降生在那座城市。可能是首爾，可能是布拉格，也可能是長崎。生在什麼樣的家庭、令咒何時浮現、誰會響應召喚，都無法選擇。在僅有一次的人生中，迎接即將到來的聖杯戰爭。'),
 ('ru', 'Ночь, когда наполняется Грааль', 'Неофициальный фанатский симулятор Войны Святого Грааля',
  'Под землёй одного города спит Святой Грааль — всемогущий исполнитель желаний. Раз в шестьдесят лет, когда Грааль наполняется маной, на тыльной стороне ладоней семи Мастеров проступают алые Командные Заклинания. Они призывают героев мифов и истории и четырнадцать дней ведут войну за Грааль.',
  'Вы рождаетесь в этом городе по воле случая. Это может быть Сеул, Прага или Нагасаки. Нельзя выбрать ни семью, в которой вы родитесь, ни час, когда проступят Командные Заклинания, ни того, кто откликнется на ваш зов. В своей единственной жизни вы встретите грядущую Войну Святого Грааля.'),
]
esc = lambda x: x.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
blk = ''.join(f'<section lang="{lg}"><h2>{esc(t)}</h2><p>{esc(tg)}</p><p>{esc(a)}</p><p>{esc(b)}</p></section>' for lg, t, tg, a, b in L)
seo = f'\n<div id="seoML" hidden aria-hidden="true" data-notr><!-- 검색 엔진용: 첫 화면의 다른 언어판 (seo_apply 11-25) -->{blk}</div>'
o = '<p class="tagline">비공식 팬 제작 성배전쟁 시뮬레이션</p>'
if s.count(o) != 1: print('못 찾음 tagline', s.count(o)); sys.exit(1)
# 소개 두 문단(.lede) 뒤에 둔다
i = s.index(o); j = s.index('</div>', s.index('<div class="lede">', i)) + len('</div>')
s = s[:j] + seo + s[j:]
ld = {"@context": "https://schema.org", "@type": "WebSite", "name": "성배가 차는 밤",
      "alternateName": [x[1] for x in L], "url": URL, "inLanguage": ["ko", "en", "ja", "zh-Hans", "zh-Hant", "ru"],
      "description": "비공식 팬 제작 성배전쟁 시뮬레이션 · " + " · ".join(x[2] for x in L)}
head = ('<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False) + '</script>\n'
        + ''.join(f'<meta property="og:locale:alternate" content="{c}">\n' for c in ('en_US', 'ja_JP', 'zh_CN', 'zh_TW', 'ru_RU'))
        + '<meta name="google-site-verification" content="nW602lFbIP07lRUnZjJe4i6ang_YXH5O-j5SEojO_4w">\n')   # Google Search Console 소유 확인 (11-25)
t = '<title>성배가 차는 밤</title>'
if s.count(t) != 1: print('못 찾음 title', s.count(t)); sys.exit(1)
s = s.replace(t, t + '\n' + head.rstrip('\n'))
open(P, 'w', encoding='utf-8').write(s)
print('seo 적용')
