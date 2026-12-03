"""11-24: 기기 연결 — 진행 중인 삶은 5분에 한 번 올린다 (서버 D1 부담 줄이기)
- 예전: 플레이 중 저장마다 1분(전쟁 중 낮 · 밤이 바뀌면 15초) 뒤 맞춤 + 45초마다 맞춤(받기 · 올리기 모두)
  → 저장이 몇 초마다 바뀌어 사실상 45초마다 이어하기 묶음 전체를 올렸다.
- 이제:
  · 1분마다 「확인」만: 받아 와서 다른 기기가 이 삶을 넘겨받았는지 본다. 이어하기 저장만 바뀐 것은 올리지 않는다
    (생이 끝남 · 업적처럼 이어하기 밖의 변화는 그대로 올린다).
  · 진행 중인 삶(이어하기)은 마지막으로 올린 뒤 5분이 지나면 올린다(전쟁 · 삶 · 에필로그 모두).
  · 화면을 내리거나(탭 숨김) 게임을 나갈 때는 예전처럼 바로 올린다.
- 화면: 연결 칸 설명 · 안내 상자 · 도움말 「맞추는 때」 (11-23 시안 그대로)
사용: python3 sync5_apply.py <game.html>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'SY_LASTP' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n, cnt=1):
    global s
    if s.count(o) != cnt: miss.append((o[:80], s.count(o))); return
    s = s.replace(o, n)

# ① 마지막으로 「올린」 때를 따로 기억한다 (확인만 한 맞춤은 치지 않는다)
rp("let SY_BUSY=null, SY_AGAIN=false, SY_LAST=0, SY_TIMER=0;",
   "let SY_BUSY=null, SY_AGAIN=false, SY_LAST=0, SY_LASTP=0, SY_TIMER=0;   // SY_LASTP: 마지막으로 이어하기까지 올린 맞춤(11-24)")
rp("SY_BUSY=null; SY_LAST=Date.now();", "SY_BUSY=null; SY_LAST=Date.now(); if(!o.check) SY_LASTP=SY_LAST;")
# ② 확인만 하는 맞춤: 플레이 중 이어하기 저장만 다르면 올리지 않는다
rp("if(S(cur)!==S(base)){ const z=await syncEnc(cur);",
   "if(o.check&&inGame()?S({...cur,save:null})!==S({...base,save:null}):S(cur)!==S(base)){ const z=await syncEnc(cur);")
# ③ 저장 훅: 5분 (마지막으로 올린 때부터)
rp("function syncSoon(gap){ if(!syncSt()) return; clearTimeout(SY_TIMER); const w=Math.max(0,(gap||60e3)-(Date.now()-SY_LAST));",
   "function syncSoon(gap){ if(!syncSt()) return; clearTimeout(SY_TIMER); const w=Math.max(0,(gap||300e3)-(Date.now()-SY_LASTP));")
rp("syncSoon(sv.phase==='war'?15e3:60e3)", "syncSoon(300e3)")
# ④ 1분마다 확인만 (예전 45초 · 받기와 올리기 모두)
rp("setInterval(()=>{ if(syncSt()&&inGame()&&!document.hidden&&!SY_BUSY&&!$('#playTk')) syncRun({}).then(syncAfter); },45e3);",
   "setInterval(()=>{ if(syncSt()&&inGame()&&!document.hidden&&!SY_BUSY&&!$('#playTk')) syncRun({check:true}).then(syncAfter); },60e3);")
rp("화면이 다시 보일 때 바로, 게임 중에는 45초마다 확인한다", "화면이 다시 보일 때 바로, 게임 중에는 1분마다 확인한다(올리기는 5분마다)")

# ⑤ 화면 문구 (11-23 시안)
rp("['맞추는 때',['로비를 열 때, 이어하기를 누를 때, 한 생이 끝날 때, 게임을 나갈 때','플레이 중에는 1분에 한 번','인터넷이 끊겨 있으면 다음 기회에 맞춥니다.']]",
   "['맞추는 때',['로비를 열 때, 이어하기를 누를 때, 한 생이 끝날 때, 게임을 나가거나 화면을 내릴 때','플레이 중에는 다른 기기가 이 삶을 이어 가는지 1분에 한 번 확인하고, 진행 중인 삶은 5분에 한 번 올립니다.','다른 기기로 옮겨 이어 할 때는 하던 기기에서 게임을 나가거나 화면을 내려 주세요. 켜 둔 채로 옮기면 최대 5분 전 진행에서 이어질 수 있습니다.','인터넷이 끊겨 있으면 다음 기회에 맞춥니다.']]")
rp('<p>시작 화면을 열 때, 한 생이 끝날 때, 게임을 나갈 때 자동으로 맞춥니다. 연결을 끊어도 이 기기의 기록은 그대로 남습니다. <button class="set-more" type="button" data-h="sync">자세히</button></p>',
   '<p>시작 화면을 열 때, 한 생이 끝날 때, 게임을 나가거나 화면을 내릴 때 자동으로 맞춥니다. 연결을 끊어도 이 기기의 기록은 그대로 남습니다.</p><p class="sy-tip">다른 기기로 옮겨 이어 할 때는 하던 기기에서 게임을 나가거나 화면을 내려 주세요. 켜 둔 채로 옮기면 최대 5분 전 진행에서 이어질 수 있습니다. <button class="set-more" type="button" data-h="sync">자세히</button></p>')
rp("</head>", "<style>/* 11-24 기기 연결 안내 */.sy-tip{margin-top:6px;padding:7px 10px;border-left:2px solid rgba(217,191,134,.6);background:rgba(217,191,134,.07);font-size:.92em}</style></head>")

if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
DICT = [
    ('로비를 열 때, 이어하기를 누를 때, 한 생이 끝날 때, 게임을 나가거나 화면을 내릴 때',
     'When you open the lobby, press Continue, finish a life, exit a game, or switch away from the screen',
     'ロビーを開いたとき、「続きから」を押したとき、人生が終わったとき、ゲームを抜けたとき、画面を閉じたとき'),
    ('플레이 중에는 다른 기기가 이 삶을 이어 가는지 1분에 한 번 확인하고, 진행 중인 삶은 5분에 한 번 올립니다.',
     'While playing, it checks once a minute whether another device has taken over this life, and uploads the life in progress once every 5 minutes.',
     'プレイ中は、ほかの端末がこの人生を引き継いでいないかを1分に1回確認し、進行中の人生は5分に1回アップロードします。'),
    ('다른 기기로 옮겨 이어 할 때는 하던 기기에서 게임을 나가거나 화면을 내려 주세요. 켜 둔 채로 옮기면 최대 5분 전 진행에서 이어질 수 있습니다.',
     'When you move to another device to keep playing, exit the game or switch away from the screen on the device you were using first. If you leave it open, you may continue from up to 5 minutes earlier.',
     'ほかの端末に移って続けるときは、遊んでいた端末でゲームを抜けるか画面を閉じてください。開いたまま移ると、最大5分前の進行から続くことがあります。'),
    ('시작 화면을 열 때, 한 생이 끝날 때, 게임을 나가거나 화면을 내릴 때 자동으로 맞춥니다. 연결을 끊어도 이 기기의 기록은 그대로 남습니다.',
     "Syncs automatically when you open the title screen, when a life ends, and when you exit a game or switch away from the screen. Unlinking keeps this device's records as they are.",
     'タイトル画面を開いたとき、人生が終わったとき、ゲームを抜けたときや画面を閉じたときに自動で同期します。連携を解除しても、この端末の記録はそのまま残ります。'),
]
s, nd, nt = i18n.add(s, DICT, [])
open(P, 'w', encoding='utf-8').write(s)
print('sync5 적용', nd, nt)
