"""11-25: 패치 노트 2.03 「지명도 보정 추가, 개선 및 수정」(사용자 확정 문구) (영 · 일 · 중 · 러 번역, 번체는 OpenCC)
사용: python3 patch203_apply.py <game.html>  (zh_apply · ru_apply 앞)"""
import sys, os, json
D0 = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, D0)
import i18n
try:
    from opencc import OpenCC; CC = OpenCC('s2tw')
except ImportError: CC = None

P = sys.argv[1]
s = open(P, encoding='utf-8').read()
if "n:'2.03'" in s: print('이미 적용됨'); sys.exit(0)
VER, DATE = '2.03', '2026.11.25'

# (한국어, 영어, 일본어, 간체, 러시아어) — 번체는 간체에서 OpenCC · 11-25 사용자 확정 문구
T = {
 'title': ('지명도 보정 추가, 개선 및 수정', 'Fame Modifiers, Improvements, and Fixes', '知名度補正の追加、改善と修正', '新增知名度修正、改进与修复', 'Модификатор Известности, улучшения и исправления'),
 # 언어와 기기
 'g1': ('언어와 기기', 'Language and Devices', '言語と端末', '语言与设备', 'Язык и устройства'),
 'a1': ('러시아어가 추가됩니다.', 'Russian has been added.', 'ロシア語が追加されます。', '新增了俄语。', 'Добавлен русский язык.'),
 'a2': ('진행 중인 삶은 5분마다 기기 연결에 저장되게 변경됩니다.', 'A life in progress is now saved to Device link every 5 minutes.', '進行中の人生は、5分ごとに端末連携へ保存されるように変更されます。', '进行中的人生改为每5分钟保存到设备连接一次。', 'Текущая жизнь теперь сохраняется в связи устройств раз в 5 минут.'),
 'a2a': ('플레이하던 기기에서 종료하지 않고 다른 기기에서 이어 하면 최대 5분 전 상태부터 이어질 수 있습니다.',
         'If you continue on another device without closing the game on the device you were playing on, you may resume from up to 5 minutes earlier.',
         'プレイしていた端末で終了せずに別の端末で続きを遊ぶと、最大5分前の状態から再開されることがあります。',
         '若未在原本游玩的设备上退出，就在其他设备上继续，可能会从最多5分钟前的状态开始。',
         'Если продолжить на другом устройстве, не закрыв игру на прежнем, игра может начаться с состояния до 5 минут назад.'),
 'a3': ('화면을 내리거나 게임을 나갈 때는 지금처럼 바로 저장됩니다.', 'As before, the game saves right away when you minimize the screen or leave the game.', '画面を閉じたりゲームを離れたりしたときは、これまでどおりすぐに保存されます。', '最小化画面或离开游戏时，仍会像以前一样立即保存。', 'При сворачивании экрана или выходе из игры сохранение, как и раньше, происходит сразу.'),
 # 본성 속 진심
 'g2': ('본성 속 진심', 'The Truth Beneath Your Nature', '本性に潜む本心', '本性深处的真心', 'Истина, скрытая в натуре'),
 'b1': ('대마력이 A 이상인 서번트도 령주를 겹쳐 쓰면 「묶인 잔」에 닿을 수 있게 변경됩니다.',
        'Servants with Magic Resistance A or higher can now also reach “The Bound Cup” if you layer your Command Spells.',
        '対魔力がA以上のサーヴァントでも、令呪を重ねて使えば「縛られた杯」に辿り着けるように変更されます。',
        '对魔力达到A以上的从者，只要叠加使用令咒，也能抵达「被束缚的杯」。',
        'Слуги с Сопротивлением Магии A и выше теперь тоже могут прийти к «Скованной чаше», если наложить Командные Заклинания друг на друга.'),
 'b1a': ('A는 2획, EX는 3획이 필요합니다.', 'Rank A takes 2 Seals, and EX takes 3.', 'Aは2画、EXは3画が必要です。', 'A需要2划，EX需要3划。', 'Для ранга A нужно 2 черты, для EX — 3.'),
 'b1b': ('서번트가 지쳤거나(건강, 마력) 마음이 기울었으면(결심, 인연) 필요한 령주가 줄어듭니다. 최소 1획은 필요로 합니다.',
         'If your Servant is worn down (Health, Mana) or their heart has wavered (Resolve, Ties), fewer Seals are needed. At least 1 is always required.',
         'サーヴァントが疲れていたり（健康、魔力）、心が傾いていたりすると（決意、縁）、必要な令呪が減ります。最低でも1画は必要です。',
         '若从者已经疲惫（健康、魔力）或心意已有所动摇（决心、羁绊），所需的令咒会减少。最少也需要1划。',
         'Если Слуга измотан (Здоровье, мана) или его сердце дрогнуло (Решимость, Узы), черт нужно меньше. Минимум — 1 черта.'),
 'b2': ('결투 중 서번트가 지치면 령주로 묶어 결투를 끝내고 「묶인 잔」 엔딩을 진행할 수 있습니다.',
        'During a duel, once your Servant is worn down, you can bind them with Command Spells to end the duel and proceed to “The Bound Cup” ending.',
        '決闘中にサーヴァントが疲れたら、令呪で縛って決闘を終わらせ、「縛られた杯」の結末へ進めます。',
        '决斗中当从者疲惫时，可以用令咒束缚从者，结束决斗并进入「被束缚的杯」结局。',
        'Когда Слуга выбьется из сил во время дуэли, его можно сковать Командными Заклинаниями, закончить дуэль и перейти к концовке «Скованная чаша».'),
 'b3': ('숨겨진 업적 1종이 추가됩니다.', '1 hidden achievement has been added.', '隠し実績が1種追加されます。', '新增了1项隐藏成就。', 'Добавлено 1 скрытое достижение.'),
 'b4': ('결투에서 비기를 쓴 합에는 서번트의 평소 공격이 닿지 않도록 변경됩니다.',
        'In a duel, your Servant’s normal attacks no longer reach you in an exchange where you use a secret art.',
        '決闘で秘技を使った合では、サーヴァントの通常攻撃が届かないように変更されます。',
        '决斗中使用秘技的回合，从者的普通攻击将不会命中你。',
        'В дуэли обычные атаки Слуги больше не достают вас в раунде, когда вы применяете тайное искусство.'),
 'b4a': ('서번트가 보구를 사용한 경우는 제외합니다.', 'This does not apply when the Servant uses a Noble Phantasm.', 'サーヴァントが宝具を使った場合は除きます。', '从者使用宝具时除外。', 'Это не касается случаев, когда Слуга применяет Благородный Фантазм.'),
 'b5': ('결투에서 말을 건넨 합에 서번트의 공격이 닿아도 기록에 표시되지 않던 현상이 수정됩니다.',
        'Fixed your Servant’s attack not being shown in the log when it landed in a duel exchange where you talked to them.',
        '決闘で話しかけた合にサーヴァントの攻撃が当たっても、記録に表示されなかった現象が修正されます。',
        '修复了决斗中在搭话的回合里，从者的攻击命中却未显示在记录中的问题。',
        'Исправлено: если в дуэли атака Слуги попадала в раунде, когда вы заговорили с ним, это не отображалось в записях.'),
 # 검은 수육
 'g3': ('검은 수육', 'Black Incarnation', '黒い受肉', '黑色受肉', 'Чёрное воплощение'),
 'c1': ('검은 성배로 수육한 서번트와 보내는 에필로그에 사건과 마지막 장면이 추가됩니다.',
        'New events and final scenes have been added to the epilogue spent with a Servant incarnated by the Black Grail.',
        '黒い聖杯で受肉したサーヴァントと過ごすエピローグに、イベントと最後の場面が追加されます。',
        '与通过黑色圣杯受肉的从者共度的尾声中，新增了事件与最后的场景。',
        'В эпилог со Слугой, воплотившимся через Чёрный Грааль, добавлены события и финальные сцены.'),
 # 성배전쟁
 'g4': ('성배전쟁', 'Holy Grail War', '聖杯戦争', '圣杯战争', 'Война Святого Грааля'),
 'd1': ('상대 조에 대한 정보가 거처/마스터/서번트/동향 네 가지로 나뉘게 변경됩니다.',
        'Information about other teams is now split into four kinds: Base, Master, Servant, and Movements.',
        '相手の組についての情報が、拠点／マスター／サーヴァント／動向の4つに分かれるように変更されます。',
        '关于对方组的情报改为分成据点／御主／从者／动向四种。',
        'Сведения о других командах теперь делятся на четыре вида: Убежище / Мастер / Слуга / Передвижения.'),
 'd1a': ('거처: 상대 조의 거처를 알아야만 습격할 수 있습니다. 우리가 거처를 옮기면 다른 조는 다시 우리 거처를 모르게 됩니다.',
         'Base: You can only raid a team whose Base you know. If you move your Base, other teams lose track of it again.',
         '拠点：相手の組の拠点を知っていなければ襲撃できません。自分たちが拠点を移すと、他の組は再びこちらの拠点が分からなくなります。',
         '据点：必须知道对方组的据点才能发动袭击。我方转移据点后，其他组会再次不知道我方据点的位置。',
         'Убежище: напасть можно только на команду, чьё Убежище вам известно. Если вы смените Убежище, другие команды снова перестанут знать, где оно.'),
 'd1b': ('마스터: 해당 조의 마스터와 관련된 정보를 파악할 수 있는 값입니다.', 'Master: How much you know about that team’s Master.', 'マスター：その組のマスターに関する情報をどれだけ把握しているかを示す値です。', '御主：表示对该组御主相关情报的掌握程度。', 'Мастер: насколько хорошо вы знаете Мастера этой команды.'),
 'd1c': ('서번트: 해당 조의 서번트와 관련된 정보를 파악할 수 있는 값입니다.', 'Servant: How much you know about that team’s Servant.', 'サーヴァント：その組のサーヴァントに関する情報をどれだけ把握しているかを示す値です。', '从者：表示对该组从者相关情报的掌握程度。', 'Слуга: насколько хорошо вы знаете Слугу этой команды.'),
 'd1d': ('동향: 해당 조의 최근 상태 (남은 령주, 체력 등)에 관련된 정보를 파악할 수 있는 값입니다.', 'Movements: How much you know about that team’s recent state (remaining Command Spells, health, etc.).', '動向：その組の最近の状態（残りの令呪、体力など）に関する情報をどれだけ把握しているかを示す値です。', '动向：表示对该组近况（剩余令咒、体力等）相关情报的掌握程度。', 'Передвижения: насколько хорошо вы знаете недавнее состояние этой команды (оставшиеся Командные Заклинания, здоровье и т. п.).'),
 'd2': ('기존에 제공하는 정보 이벤트들이 이벤트의 성격에 따라 정보 카테고리가 재배정되었습니다.', 'Existing information events have been reassigned to information categories according to their nature.', '既存の情報イベントは、イベントの性質に応じて情報のカテゴリーが再割り当てされました。', '现有的情报事件已按事件性质重新分配到各情报类别。', 'Существующие события, дающие сведения, распределены по категориям сведений в соответствии с их характером.'),
 'd3': ('플레이어 조의 ‘노출’ 값을 더 이상 모든 NPC조가 공유하지 않습니다.', 'Your team’s “Exposure” is no longer shared by all NPC teams.', 'プレイヤーの組の「露見」値を、すべてのNPCの組が共有することはなくなりました。', '玩家组的「暴露」值不再由所有NPC组共享。', '«Раскрытие» вашей команды больше не общее для всех команд NPC.'),
 'd3a': ('NPC조 또한 각각의 조마다 정보를 수집하도록 변경됩니다.', 'Each NPC team now gathers information on its own.', 'NPCの組も、それぞれの組ごとに情報を集めるように変更されます。', 'NPC组也改为各自收集情报。', 'Каждая команда NPC теперь собирает сведения самостоятельно.'),
 'd3a1': ('다만, 기존과 같은 전투 비중을 유지하기 위해 별도의 보정이 적용됩니다.', 'However, a separate adjustment is applied to keep the amount of combat the same as before.', 'ただし、これまでと同じ戦闘の頻度を保つため、別途補正が適用されます。', '不过，为了维持与以往相同的战斗比重，会另外施加修正。', 'Однако, чтобы сохранить прежнюю частоту боёв, применяется отдельная поправка.'),
 'd3b': ('플레이어 조의 ‘노출’ 값은 다른 조가 아군에 대해 획득한 정보값의 평균을 안내합니다.', 'Your team’s “Exposure” now shows the average of the information other teams have gathered about you.', 'プレイヤーの組の「露見」値は、他の組がこちらについて得た情報値の平均を示します。', '玩家组的「暴露」值显示其他组获得的我方情报值的平均。', '«Раскрытие» вашей команды теперь показывает среднее значение сведений, собранных о вас другими командами.'),
 'd4': ('NPC 마스터도 확률에 따라 마안을 보유하며, 결투에서 마안을 사용하게 변경됩니다.', 'NPC Masters can now have Mystic Eyes by chance, and use them in duels.', 'NPCのマスターも確率で魔眼を持ち、決闘で魔眼を使うように変更されます。', 'NPC御主也会按概率拥有魔眼，并在决斗中使用。', 'Мастера NPC теперь с некоторой вероятностью обладают Мистическими Глазами и применяют их в дуэлях.'),
 'd5': ('공동전선 중 감독관 토벌령의 대상 마스터를 암살해 끝내도 령주를 받습니다.',
        'During a joint front, you now receive a Command Spell even if you end the Overseer’s subjugation order by assassinating the target Master.',
        '共同戦線の最中に、監督役の討伐令の対象マスターを暗殺して終わらせても、令呪を受け取れます。',
        '共同战线期间，即使通过暗杀监督者讨伐令的目标御主来结束，也能获得令咒。',
        'Во время общего фронта Командное Заклинание теперь выдаётся, даже если завершить приказ Наблюдателя об истреблении убийством целевого Мастера.'),
 'd6': ('「달로 간 잔」 결말을 본 적이 있으면 BB가 인연 소환 목록에 추가됩니다.',
        'If you have seen the “The Cup That Went to the Moon” ending, BB is added to the Bond Summoning list.',
        '「月へ行った杯」の結末を見たことがあれば、BBが縁の召喚の一覧に追加されます。',
        '若曾看过「去往月亮的杯」结局，BB会被加入缘之召唤的列表。',
        'Если вы видели концовку «Чаша, ушедшая на Луну», BB добавляется в список призыва по узам.'),
 'd7': ('성배에 소원을 빌 때는 자동 결정이 켜져 있어도 기다립니다.',
        'When making a wish on the Grail, the game now waits for you even if Auto is on.',
        '聖杯に願いをかけるときは、オートがオンでも選ぶまで待ちます。',
        '向圣杯许愿时，即使开启了自动决定也会等待你选择。',
        'Когда вы загадываете желание Граалю, игра теперь ждёт вашего выбора, даже если включено «Авто».'),
 # 지명도 보정
 'g5': ('지명도 보정', 'Fame Modifiers', '知名度補正', '知名度修正', 'Модификатор Известности'),
 'f1': ('지명도 보정이 추가됩니다.', 'Fame modifiers have been added.', '知名度補正が追加されます。', '新增了知名度修正。', 'Добавлен модификатор Известности.'),
 'f2': ('서번트들에게 지명도 랭크가 추가되며, 지명도 랭크에 따라 전투력에 보너스가 추가됩니다.', 'Servants now have a Fame rank, and gain a combat bonus based on it.', 'サーヴァントに知名度ランクが追加され、知名度ランクに応じて戦闘力にボーナスが付きます。', '从者新增了知名度等级，并会根据知名度等级获得战斗力加成。', 'У Слуг появился ранг Известности, и в зависимости от него они получают бонус к боевой силе.'),
 'f3': ('상대가 아군 서번트에 대한 정보를 많이 가지고 있는 경우, 지명도 랭크에 비례하여 패널티를 받습니다.', 'If an opponent knows a lot about your Servant, you take a penalty in proportion to its Fame rank.', '相手がこちらのサーヴァントについて多くの情報を持っている場合、知名度ランクに比例してペナルティを受けます。', '若对方掌握了大量我方从者的情报，会按知名度等级比例受到惩罚。', 'Если противник много знает о вашем Слуге, вы получаете штраф, пропорциональный его рангу Известности.'),
 'f4': ('지명도 B 이상인 서번트는 전투에서 보구를 본 순간 진명이 드러납니다. 우리 서번트도 마찬가지입니다.',
        'For Servants with Fame B or higher, their True Name is revealed the moment their Noble Phantasm is seen in battle. The same goes for your own Servant.',
        '知名度B以上のサーヴァントは、戦闘で宝具を見た瞬間に真名が明らかになります。自分のサーヴァントも同じです。',
        '知名度在B以上的从者，在战斗中宝具被看到的瞬间，真名就会暴露。你的从者也一样。',
        'У Слуг с Известностью B и выше Истинное имя раскрывается в тот миг, когда в бою видят их Благородный Фантазм. С вашим Слугой — так же.'),
 'f5': ('지명도 B 미만의 서번트는 기존과 같이 해당 서번트에 대한 정보를 쌓아야 알 수 있습니다.', 'Servants with Fame below B can only be identified by building up information about them, as before.', '知名度B未満のサーヴァントは、これまでどおりそのサーヴァントの情報を積み重ねなければ分かりません。', '知名度低于B的从者，仍需像以前一样累积其情报才能知晓。', 'Слуг с Известностью ниже B, как и раньше, можно распознать, только собрав о них сведения.'),
 'f5a': ('역사, 전승 속 인물이 아닌 서번트(에미야, BB, 멜트릴리스, 패션립 등)는 보구를 직접 봐야만 알 수 있습니다.',
         'For Servants who are not figures of history or legend (EMIYA, BB, Meltryllis, Passionlip, etc.), you can only learn their Noble Phantasm by seeing it yourself.',
         '歴史、伝承の人物ではないサーヴァント（エミヤ、BB、メルトリリス、パッションリップなど）は、宝具を直接見なければ分かりません。',
         '并非历史或传说人物的从者（卫宫、BB、Meltryllis、Passionlip等），只有亲眼见到宝具才能知晓。',
         'Благородный Фантазм Слуг, которые не являются фигурами истории или легенд (ЭМИЯ, BB, Мельтлилит, Пэшнлип и др.), можно узнать, только увидев его своими глазами.'),
 'f6': ('마스터와 서번트의 결투에서 서로를 알고 있는 만큼 보정을 받습니다.', 'In duels between a Master and a Servant, both sides get a bonus for how well they know each other.', 'マスターとサーヴァントの決闘で、互いを知っている分だけ補正を受けます。', '御主与从者的决斗中，双方会根据对彼此的了解程度获得修正。', 'В дуэлях Мастера со Слугой обе стороны получают бонус в зависимости от того, насколько хорошо знают друг друга.'),
 # 화면
 'g6': ('화면', 'Interface', '画面', '画面', 'Интерфейс'),
 'e1': ('전투 화면이 개편됩니다.', 'The battle screen has been redesigned.', '戦闘画面が刷新されます。', '战斗画面进行了改版。', 'Экран боя переработан.'),
 'e1a': ('위쪽 막대에 마스터 능력치가 표시됩니다.', 'The top bar now shows your Master’s stats.', '上部のバーにマスターの能力値が表示されます。', '顶部栏会显示御主的能力值。', 'На верхней панели теперь показываются характеристики Мастера.'),
 'e1b': ('휴대폰 상태 탭에 바로 가기 띠가 생깁니다.', 'The Status tab on phones now has a shortcut bar.', 'スマホのステータスタブにショートカットの帯ができます。', '手机的状态分页新增了快捷栏。', 'На вкладке состояния на телефонах появилась панель быстрого перехода.'),
 'e1c': ('전투 기록을 합마다 나눠 보여 주고, 상대가 고른 행동도 함께 표시합니다.', 'The battle log is now split by exchange and also shows the action your opponent chose.', '戦闘の記録を合ごとに分けて表示し、相手が選んだ行動も一緒に表示します。', '战斗记录按回合分开显示，并一并显示对方选择的行动。', 'Записи боя теперь разбиты по раундам и показывают также действие, выбранное противником.'),
 'e2': ('결과 화면에서 「이 삶의 기록」을 바로 볼 수 있습니다.', 'You can now open “Record of this life” directly from the result screen.', '結果画面から「この人生の記録」をすぐに見られます。', '可以在结果画面直接查看「这一生的记录」。', '«Записи этой жизни» теперь можно открыть прямо с экрана итогов.'),
 'e2a': ('방금 끝난 삶의 기록은 이 기기에 남아, 다시 켜도 볼 수 있습니다.', 'The record of the life you just finished stays on this device, so you can still see it after restarting.', '終わったばかりの人生の記録はこの端末に残り、もう一度開いても見られます。', '刚结束的人生的记录会保留在本设备上，重新打开后仍可查看。', 'Записи только что завершённой жизни остаются на этом устройстве и доступны после перезапуска.'),
 'e2b': ('마지막 말이 기록 끝에 남고, 텍스트로 저장할 수 있습니다.', 'Your last words now remain at the end of the record, and you can save the record as text.', '最後の言葉が記録の最後に残り、テキストで保存できます。', '临终之言会留在记录末尾，并可保存为文本。', 'Последние слова теперь остаются в конце записей, а сами записи можно сохранить как текст.'),
 'e2c': ('※ 용량 문제로 진행 중인 삶과 직전에 끝난 삶 하나만 이 기기에 남습니다(기기 연결로는 옮겨지지 않습니다).',
         '※ Due to storage limits, only the life in progress and the one you just finished are kept on this device (they are not carried over by Device link).',
         '※ 容量の都合上、進行中の人生と直前に終わった人生ひとつだけがこの端末に残ります（端末連携では引き継がれません）。',
         '※ 由于容量限制，本设备只保留进行中的人生与刚结束的一段人生（不会通过设备连接同步）。',
         '※ Из-за ограничения объёма на этом устройстве хранятся только текущая жизнь и одна только что завершённая (связь устройств их не переносит).'),
 'e3': ('령주 선택지의 표기가 「잔여 령주 n획 · 령주 n획 소모」로 통일됩니다.', 'Command Spell choices now consistently show “Command Seals left n · Uses n Command Seal(s).”', '令呪の選択肢の表記が「残りの令呪 n画・令呪 n画消費」に統一されます。', '令咒选项的标记统一为「剩余令咒 n划 · 消耗令咒 n划」。', 'Варианты с Командными Заклинаниями теперь единообразно показывают «Осталось Заклинаний: n · Расход Заклинаний: n».'),
 'e4': ('결과 카드의 나이 표기가 언어에 맞게 바뀝니다.', 'Ages on the result card are now written in the natural form for each language.', '結果カードの年齢表記が言語に合わせて変わります。', '结果卡片上的年龄标记会依语言调整。', 'Возраст на карточке итогов теперь записывается так, как принято в каждом языке.'),
 # 수정
 'g7': ('수정', 'Fixes', '修正', '修复', 'Исправления'),
 'h1': ('결전에서 이긴 뒤 iPhone · iPad에서 게임이 꺼지거나 마지막 날로 되돌아가던 문제를 수정했습니다.', 'Fixed the game crashing or rolling back to the last day on iPhone and iPad after winning the final battle.', '決戦に勝った後、iPhone・iPadでゲームが落ちたり最終日に戻ったりしていた問題を修正しました。', '修复了在决战获胜后，iPhone、iPad上游戏崩溃或退回到最后一天的问题。', 'Исправлено: после победы в решающей битве на iPhone и iPad игра вылетала или откатывалась к последнему дню.'),
 'h2': ('함께 싸우던 아라쉬가 스텔라를 쏜 뒤에도 남아 있던 문제를 수정했습니다.', 'Fixed an allied Arash remaining after firing Stella.', '共に戦っていたアーラシュが、ステラを放った後も残っていた問題を修正しました。', '修复了并肩作战的阿拉什在射出Stella后仍然留存的问题。', 'Исправлено: Араш, сражавшийся на вашей стороне, оставался после выстрела Стеллы.'),
 'h3': ('탈락한 마스터가 살아 있는 것처럼 나오던 문제를 수정했습니다.', 'Fixed eliminated Masters appearing as if they were still alive.', '脱落したマスターが生きているかのように出てくる問題を修正しました。', '修复了已淘汰的御主像仍然活着一样出现的问题。', 'Исправлено: выбывшие Мастера появлялись так, будто они ещё живы.'),
 'h4': ('싸움에서 물러난 아처가 같은 밤 바로 저격해 오던 문제를 수정했습니다.', 'Fixed an Archer who had retreated from a fight sniping you right away that same night.', '戦いから退いたアーチャーが、同じ夜にすぐ狙撃してくる問題を修正しました。', '修复了从战斗中撤退的弓兵当晚立刻发动狙击的问题。', 'Исправлено: Арчер, отступивший из боя, сразу же открывал снайперский огонь в ту же ночь.'),
 'h5': ('일부 대사 · 보구 이름 · 한 글자 이름이 번역되지 않던 문제를 수정했습니다.', 'Fixed some lines, Noble Phantasm names, and one-character names not being translated.', '一部の台詞・宝具名・一文字の名前が翻訳されていなかった問題を修正しました。', '修复了部分台词、宝具名称与单字名字未被翻译的问题。', 'Исправлено: некоторые реплики, названия Благородных Фантазмов и имена из одного слога не переводились.'),
 'h6': ('일본어에서 수녀의 가명 표기를 「吉祥院」으로 수정했습니다.', 'Corrected the nun’s alias in Japanese to “吉祥院.”', '日本語で、シスターの偽名の表記を「吉祥院」に修正しました。', '修正了日语中修女化名的写法，改为「吉祥院」。', 'В японской версии псевдоним монахини исправлен на «吉祥院».'),
 'h7': ('봉인지정 집행자 사건과 BB 문 셀 설명의 일부 문장을 수정했습니다.', 'Revised some sentences in the Sealing Designation Enforcer event and the BB Moon Cell description.', '封印指定執行者のイベントと、BBのムーンセルのバックアップの説明の一部の文章を修正しました。', '修正了封印指定执行者事件与BB的Moon Cell说明中的部分语句。', 'Исправлены некоторые фразы в событии с Карателем по Указу о запечатывании и в описании Лунной клетки BB.'),
 'h8': ('일본어에서 하베트롯의 말투를 원작에 맞게 수정했습니다(1인칭 「ボク」, 마스터를 부르는 말 「キミ」).',
        'Adjusted Habetrot’s speech in Japanese to match the original (first person “ボク,” calling the Master “キミ”).',
        '日本語版で、ハベトロットの口調を原作に合わせて修正しました（一人称「ボク」、マスターへの呼びかけ「キミ」）。',
        '日语版中，按照原作修正了哈贝特洛特的口吻（第一人称「ボク」、对御主的称呼「キミ」）。',
        'В японской версии речь Хабетрот приведена в соответствие с оригиналом (о себе — «ボク», к Мастеру — «キミ»).'),
}
K = lambda k: T[k][0]
G = [
 ['g1', 'a1', ['a2', ['a2a']], 'a3'],
 ['g2', ['b1', ['b1a', 'b1b']], 'b2', 'b3', ['b4', ['b4a']], 'b5'],
 ['g3', 'c1'],
 ['g4', ['d1', ['d1a', 'd1b', 'd1c', 'd1d']], 'd2', ['d3', [['d3a', ['d3a1']], 'd3b']], 'd4', 'd5', 'd6', 'd7'],
 ['g5', 'f1', 'f2', 'f3', 'f4', ['f5', ['f5a']], 'f6'],
 ['g6', ['e1', ['e1a', 'e1b', 'e1c']], ['e2', ['e2a', 'e2b', 'e2c']], 'e3', 'e4'],
 ['g7', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h8'],
]
def item(x):
    return [K(x[0]), [item(y) for y in x[1]]] if isinstance(x, list) else K(x)
entry = {'v': DATE, 'n': VER, 't': K('title'), 'g': [[K(g[0]), [item(x) for x in g[1:]]] for g in G]}
js = json.dumps(entry, ensure_ascii=False, separators=(',', ':'))
js = js.replace('"v":', 'v:', 1).replace(f',"n":"{VER}"', f",n:'{VER}'", 1).replace(',"t":', ',t:', 1).replace(',"g":', ',g:', 1)
R0 = "xs.map(x=>Array.isArray(x)?'<li>'+esc(x[0])+'<ul>'+x[1].map(y=>'<li>'+esc(y)+'</li>').join('')+'</ul></li>':'<li>'+esc(x)+'</li>').join('')"
if s.count(R0) == 1:
    s = s.replace(R0, "xs.map(function pnLi(x){ return Array.isArray(x)?'<li>'+esc(x[0])+'<ul>'+x[1].map(pnLi).join('')+'</ul></li>':'<li>'+esc(x)+'</li>'; }).join('')")
else: print('패치 노트 목록 그리기 못 찾음', s.count(R0)); sys.exit(1)
o = 'const PATCH=[\n'
if s.count(o) != 1: print('못 찾음 PATCH'); sys.exit(1)
s = s.replace(o, o + ' ' + js + ',\n')
s, nd, _ = i18n.add(s, dict_items=[(a, b, c) for a, b, c, _d, _r in T.values()])
open(P, 'w', encoding='utf-8').write(s)
zp = os.path.join(D0, 'zh', 'done.json'); Z = json.load(open(zp, encoding='utf-8')); n = 0
rp = os.path.join(D0, 'ru', 'done.json'); R = json.load(open(rp, encoding='utf-8')); m = 0
for a, _b, _c, d, r in T.values():
    if a not in Z:
        if CC is None: raise SystemExit('OpenCC 없음')
        Z[a] = [d, CC.convert(d).replace('“', '「').replace('”', '」').replace('聖盃', '聖杯')]; n += 1
    if a not in R: R[a] = r; m += 1
if n: json.dump(Z, open(zp, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
if m: json.dump(R, open(rp, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print('patch203 적용 · 사전', nd, '· 중국어', n, '· 러시아어', m)
