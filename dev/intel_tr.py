"""정보 · 노출 통일 · 지명도 (11-23): 새 문장의 영어 · 일본어 (intel_apply.py가 부른다)"""
G = {'거처': ('base', '拠点'), '마스터': ('Master', 'マスター'), '서번트': ('Servant', 'サーヴァント')}
DICT = [
    # 로그
    ('누군가 거처를 엿보고 간 것 같다. 기척이 남아 있었다.', 'Someone seems to have spied on our base. A trace of presence lingered.', '誰かが拠点を覗いていったようだ。気配が残っていた。'),
    ('옮긴 거처는 아직 아무도 모른다.', 'No one knows our new base yet.', '移した拠点はまだ誰も知らない。'),
    ('성배가 내려앉을 자리다. 이제 모든 조가 이곳을 안다.', 'This is where the Grail will descend. Every team now knows this place.', '聖杯が降り立つ場所だ。今やすべての陣営がここを知っている。'),
    # 칩 · 설명
    ('모든 조가 거처 정보를 획득한다', 'Every team gains intel on our base', '全陣営がこちらの拠点の情報を得る'),
    ('모든 조가 마스터 정보를 획득한다', 'Every team gains intel on our Master', '全陣営がこちらのマスターの情報を得る'),
    ('모든 조가 서번트 정보를 획득한다', 'Every team gains intel on our Servant', '全陣営がこちらのサーヴァントの情報を得る'),
    ('모든 조의 마스터 정보가 흐려진다', "Every team's intel on our Master fades", '全陣営が持つマスターの情報が薄れる'),
    ('모든 조의 서번트 정보가 흐려진다', "Every team's intel on our Servant fades", '全陣営が持つサーヴァントの情報が薄れる'),
    ('모든 조가 거처 정보를 잃는다', 'Every team loses intel on our base', '全陣営が拠点の情報を失う'),
    ('들키면 상대 조가 마스터 정보를 획득한다', 'If spotted, that team gains intel on our Master', '見つかれば相手の陣営がマスターの情報を得る'),
    ('서번트가 남은 전쟁 동안 강해진다', 'Your Servant grows stronger for the rest of the war', 'サーヴァントが残りの戦争の間強くなる'),
    ('서번트가 남은 전쟁 동안 강해진다. 대신 신뢰가 깎이고, 모든 조가 서번트 정보를 획득한다', 'Your Servant grows stronger for the rest of the war. In exchange, trust drops and every team gains intel on our Servant', 'サーヴァントが残りの戦争の間強くなる。代わりに信頼が削られ、全陣営がサーヴァントの情報を得る'),
    ('매일 서번트 마력 회복 증가', 'Servant Mana recovers more each day', '毎日サーヴァントの魔力回復が増える'),
    ('모든 조의 정보를 흐리게 하고, 다른 조 하나의 단서를 읽어 낸다', "Blurs every team's intel on us and reads a clue on one other team", '全陣営が持つこちらの情報を薄め、他の陣営ひとつの手がかりを読み取る'),
    ('상대가 마스터 정보를 얻지 못한다', 'The opponent gains no intel on our Master', '相手はマスターの情報を得られない'),
    ('상대와 근처 조가 마스터 정보를 크게 획득한다', 'The opponent and nearby teams gain much intel on our Master', '相手と近くの陣営がマスターの情報を大きく得る'),
    ('목격자의 기억을 대가 없이 지우고 서번트 정보를 흐리게 한다', "Erases witnesses' memories at no cost and blurs intel on our Servant", '目撃者の記憶を代償なしで消し、サーヴァントの情報を薄める'),
    # 전투 보정 설명
    ('우리 정체가 알려져, 상대가 우리 보구까지 알고 대비한다', 'Our identity is known; they know our Noble Phantasm and prepare for it', 'こちらの正体が知られ、相手は宝具まで知って備えている'),
    ('이름난 영웅이라 정체가 새면 전승 속 약점까지 알려진다', 'A famed hero: once the identity leaks, the weaknesses in the legend are known too', '名高い英雄ゆえ、正体が漏れれば伝承の弱点まで知られる'),
    ('정체가 새어도 상대가 무엇을 대비해야 할지 잘 모른다', 'Even if the identity leaks, they hardly know what to prepare for', '正体が漏れても、相手は何に備えればいいかよく分からない'),
    # 지명도
    ('지명도', 'Fame', '知名度'),
    ('이름이 널리 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다', 'Its name is widely known, which makes it strong, but once its identity leaks, so do its weaknesses', '名が広く知られるほど強いが、正体が露見すれば弱点も知られる'),
    ('이름이 알려진 만큼 강하지만, 정체가 드러나면 약점도 알려진다', 'Its name is known, which makes it stronger, but once its identity leaks, so do its weaknesses', '名が知られるほど強いが、正体が露見すれば弱点も知られる'),
    ('이름이 덜 알려져 힘은 덜 받지만, 정체가 새어도 약점이 잘 드러나지 않는다', 'Its name is little known, so it draws less power, but even if its identity leaks, its weaknesses stay hidden', '名があまり知られず力は得にくいが、正体が漏れても弱点が表に出にくい'),
    # 화면
    ('아군에 대한 첩보 수준이 가장 높은 조', 'Team with the most intel on us', 'こちらの諜報を最も掴んでいる陣営'),
    ('노출은 모든 조가 아군에 대해 가진 첩보 수준의 평균이다', 'Exposure is the average of how much every team knows about us', '露見は全陣営がこちらについて持つ諜報の平均だ'),
    ('아군에 대한 정보 파악', 'Intel on us', 'こちらの情報の把握'),
    ('우리가 아는 것', 'What we know', 'こちらが知っていること'),
    ('해당 조의 아군에 대한 첩보 수준', "This team's intel on us", 'この陣営のこちらに対する諜報'),
    ('짐작', 'Estimate', '推測'),
    ('거처', 'Base', '拠点'), ('동향', 'Movements', '動向'),
    ('위치', 'Location', '位置'), ('결계의 틈', 'Gaps in the barrier', '結界の綻び'), ('얼굴', 'Face', '顔'),
    ('힌트', 'Hint', 'ヒント'), ('버릇', 'Habits', '癖'), ('다친 정도', 'Injuries', '負傷の程度'), ('맺은 관계', 'Pacts', '結んだ関係'),
    ('모른다', 'Unknown', '知らない'), ('낌새만', 'Only hints', '気配だけ'), ('조금 안다', 'Knows a little', '少し知っている'), ('꽤 안다', 'Knows a lot', 'かなり知っている'), ('거의 다 안다', 'Knows nearly all', 'ほとんど知っている'),
    ('동향 (오늘)', 'Movements (today)', '動向（今日）'),
    ('동맹 중', 'Allied', '同盟中'), ('휴전 중', 'Under truce', '休戦中'), ('맺은 관계 없음', 'No pacts', '結んだ関係なし'),
    ('마스터의 마안', "Master's Mystic Eyes", 'マスターの魔眼'),
    ('종류 모름', 'Type unknown', '種類不明'),
    ('이 조는 아군의 거처를 안다. 오늘 밤 습격해 올 수 있다.', 'This team knows our base. They may raid us tonight.', 'この陣営はこちらの拠点を知っている。今夜襲撃してくるかもしれない。'),
]
TPL = [
    ('{0} 조가 아군의 거처 정보를 획득한 것 같다.', 'The {0} team seems to have gained intel on our base.', '{0}陣営がこちらの拠点の情報を得たようだ。'),
    ('{0} 조가 거처를 엿보고 간 것 같다. 기척이 남아 있었다.', 'The {0} team seems to have spied on our base. A trace of presence lingered.', '{0}陣営が拠点を覗いていったようだ。気配が残っていた。'),
    ('동향 ({0}일 전)', 'Movements ({0} days ago)', '動向（{0}日前）'),
    ('이 조의 서번트 정보 {0}', "This team's intel on our Servant {0}", 'この陣営のサーヴァント情報 {0}'),
    ('지금 서번트 정보 {0}', 'Servant intel now {0}', '現在のサーヴァント情報 {0}'),
    ('령주 {0}획', '{0} Command Spells', '令呪{0}画'),
    ('{0}의 눈이 빛났다.', "{0}'s eyes flashed.", '{0}の目が光った。'),
    ('{0}의 눈이 빛났다. 「{1}」.', "{0}'s eyes flashed. {1}.", '{0}の目が光った。「{1}」。'),
    ('당신은 {0}의 시선에 묶여 숨을 쉬기도 버거웠다.', "Bound by {0}'s gaze, you could barely breathe.", 'あなたは{0}の視線に縛られ、息をするのもやっとだった。'),
]
