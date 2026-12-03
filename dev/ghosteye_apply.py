"""11-25: 다른 성배전쟁으로 보낸 조에 마스터의 마안도 함께 보낸다
- 삶 기록(K_HIST)에 깨어난 마안 {id, gr, ctl}을 남긴다(깨어나지 않았으면 null)
- 보낼 때(ghBuild) eye로 싣는다. 이 칸이 없던 예전 기록은 싣지 않는다 → 받는 쪽은 예전처럼 다른 NPC와 같은 3% 무작위
- 받는 쪽(ghostSeat): eye가 있으면 그 마안을 그대로(등급 1~4 · 제어 0~2), null이면 마안 없음
- 령주는 3획에서 자르지 않고 남은 만큼 모두 보낸다(안전 상한 9획)
- 보내기 확인 창의 '함께 가는 것'에 '깨어난 마안'을 더한다
서버(src/worker.js cleanGhost)도 eye를 받아 둔다.
사용: python3 ghosteye_apply.py <game.html>"""
import sys, os, json
D0 = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, D0)
P = sys.argv[1]
s = open(P, encoding='utf-8').read(); miss = []
if 'GHOSTEYE' in s: print('이미 적용됨'); sys.exit(0)
def rp(o, n):
    global s
    if s.count(o) != 1: miss.append((o[:70], s.count(o))); return
    s = s.replace(o, n)

# ① 삶 기록에 깨어난 마안
rp("wd:warDigest(), bx:",
   "wd:warDigest(), gift:S.gift&&S.gift.awake?{id:S.gift.id,gr:S.gift.gr,ctl:S.gift.ctl||0}:null, bx:")
# ② 보낼 때 싣는다 (예전 기록은 gift 칸이 없다 → 싣지 않음)
rp("know:(wd.pairs||[]).filter(p=>p.id).map(p=>({h:p.id,n:p.heroKnown?1:0,a:p.artKnown?1:0,f:p.fought?1:0,k:p.byMe?1:0,al:p.ally?1:0}))}; }",
   "know:(wd.pairs||[]).filter(p=>p.id).map(p=>({h:p.id,n:p.heroKnown?1:0,a:p.artKnown?1:0,f:p.fought?1:0,k:p.byMe?1:0,al:p.ally?1:0})),...(r.gift!==undefined?{eye:r.gift?{id:r.gift.id,gr:r.gift.gr,ctl:r.gift.ctl||0}:null}:{})}; }")
# ③ 받는 쪽: 보낸 마스터의 마안
rp("know:kn,bond:g.bond||50}};\n      return q; }",
   "know:kn,bond:g.bond||50}};\n      if(g.eye!==undefined) q.gift=ghostEye(g.eye); /*GHOSTEYE*/\n      return q; }")
rp("  const gKnow=(p,hid)=>",
   "  // 보낸 마스터의 마안: 종류가 맞을 때만 · 등급 1~4 · 제어 0~2 (null · 모르는 종류면 마안 없음)\n"
   "  function ghostEye(e){ const G=e&&GIFTS[e.id]; return G?{id:e.id,gr:clamp(Math.round(+e.gr||G.g[0]),1,4),ctl:clamp(Math.round(+e.ctl||0),0,2)}:null; }\n"
   "  const gKnow=(p,hid)=>")
# ⑤ 령주: 3획에서 자르지 않고 남은 만큼 모두 보낸다(사건으로 더 받은 령주 포함 · 안전 상한 9획)
rp("seals:Math.min(3,wd.sealsLeft", "seals:Math.min(9,wd.sealsLeft")
rp("seals:clamp(g.seals||0,0,3)", "seals:clamp(g.seals||0,0,9)")
rp("s0:clamp(g.seals||0,0,3)", "s0:clamp(g.seals||0,0,9)")
# ④ 보내기 확인 창
OLD = '마스터 이름, 성별, 그 겨울의 나이와 도시, 서번트, 회로 등급, 신뢰, 격파 수, 남은 령주'
NEW = OLD + ', 깨어난 마안'
rp(f"<dt>함께 가는 것</dt><dd>{OLD}</dd>", f"<dt>함께 가는 것</dt><dd>{NEW}</dd>")
if miss:
    for x in miss: print('못 찾음', x)
    sys.exit(1)
import i18n
T = (NEW,
     "Master's name, sex, age and city that winter, Servant, circuit grade, trust, defeats, remaining Command Spells, awakened Mystic Eyes",
     'マスターの名前、性別、その冬の年齢と街、サーヴァント、回路の等級、信頼、撃破数、残りの令呪、目覚めた魔眼',
     ['御主的名字、性别、那个冬天的年龄与城市、从者、回路等级、信赖、击破数、剩余令咒、觉醒的魔眼',
      '御主的名字、性別、那個冬天的年齡與城市、從者、迴路等級、信賴、擊破數、剩餘令咒、覺醒的魔眼'],
     'Имя Мастера, пол, возраст и город той зимой, Слуга, класс цепей, доверие, число побеждённых, оставшиеся Командные Заклинания, пробуждённые Мистические Глаза')
s, nd, _ = i18n.add(s, dict_items=[T[:3]])
open(P, 'w', encoding='utf-8').write(s)
n = 0
for sub, val in (('zh', T[3]), ('ru', T[4])):
    p = os.path.join(D0, sub, 'done.json'); d = json.load(open(p, encoding='utf-8'))
    if d.get(T[0]) != val:
        d[T[0]] = val; json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=0); n += 1
print('ghosteye 적용 · 사전', nd, '· 중국어/러시아어', n)
