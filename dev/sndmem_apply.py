"""11-25 커뮤니티 제보: 결전에서 이긴 뒤(성배 앞 · 결말) 게임이 멈추거나 iPhone Safari가 페이지를 닫음 — 배경음악을 끄면 괜찮다
- 원인(추정): 배경음악을 풀어 둔 소리(디코딩된 PCM)를 곡마다 끝까지 메모리에 남겨 두었다. 한 곡 1 ~ 2분 = 30 ~ 50MB.
  한 생 동안 로비 · 삶 · 낮 · 밤 · 전투 · 결전 · 위기 곡이 쌓이고, 결말에서 결말 곡 · 결말 연출음을 새로 풀면서 폰의 메모리 한도를 넘는다
- 배경음악은 지금 곡과 넘어가는 중인 앞 곡만 남기고 나머지는 놓는다(다시 나오면 브라우저 캐시에서 다시 푼다)
- 4초 넘는 연출음(소환 · 결말 등)은 울린 뒤 놓는다(울리는 동안은 재생 중인 소리가 붙잡고 있다)
사용: python3 sndmem_apply.py <game.html>"""
import sys
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'SNDMEM' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:60], s.count(o))); return
    s = s.replace(o, n)
rp("load(k).then(L=>{ if(cur!==me||!on()) return; const m=SND_M[k], s=c.createBufferSource(), g=c.createGain(); s.buffer=L.b;",
   "load(k).then(L=>{ if(cur!==me||!on()) return; for(const x in buf){ if(x!==k&&!(old&&old.k===x)&&SND_M[x]&&SND_M[x].ls!=null) delete buf[x]; }   /* SNDMEM: 풀어 둔 배경음악은 지금 곡 · 넘어가는 곡만 */\n      const m=SND_M[k], s=c.createBufferSource(), g=c.createGain(); s.buffer=L.b;")
rp("s.start(st,L.off+(o.off||0)+late); track(s);",
   "s.start(st,L.off+(o.off||0)+late); track(s); if(d>4&&!o.loop&&!/^(u_|f_|m_|a_)/.test(k)) delete buf[k];")
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
open(P, 'w', encoding='utf-8').write(s)
print('sndmem 적용')
