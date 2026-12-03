# co-op M1 — 엔진 공장 · 결정론 시험

싱글 플레이를 그대로 둔 채, 한 프로세스 안에서 엔진 인스턴스 여럿을 돌리고 저장 → 불러오기가 같은 생을 잇도록 만든 단계.
네트워크 · Durable Objects · 멀티플레이 화면은 아직 없다(M2부터).

## 엔진 변경 (`public/index.html`, `<script id="sim">`)
- `const Sim = (() => {…})()` → `function makeSim(){…}` + `const Sim = makeSim()`. 화면은 예전처럼 `Sim` 하나만 쓴다.
  `makeSim()`을 부를 때마다 S · 난수 · 대기 결정 · 전쟁 큐 · 체크포인트(PRE · LASTWAR)가 따로인 인스턴스가 생긴다.
- `mulberry`에 `get()`(난수 상태 읽기). 뽑히는 수열은 같다.
- 저장(`serial` · `snapshot`)에 `rng`(지금 난수 상태)와 전쟁 낮 · 밤 · 홀로 밤 체크포인트의 `rngB`(그 결정을 만들기 시작할 때의 상태)를 싣는다.
- `load`: `rng`가 있으면 그 자리부터 잇는다(`rngB`로 결정을 다시 만든 뒤 `rng`로 되돌림). **없으면(예전 저장) 예전 방식 그대로.**
- 벽시계 `nowMs()` — 훅 `H.now`로 바꿀 수 있다(기본 `Date.now`). 픽업 기간 · 결과 기록 시각에 쓴다.

## 시험
| 스크립트 | 확인 |
|---|---|
| `golden.js <html> --write/--check <json>` | 시드 고정 생 5묶음 × 60(보통 · 검은 성배 · 비스트 · 과거/여성/40 · 미래/남성)을 끝까지 → 지문. 기준: `golden.base.json`(원래 엔진 `c604f85`) |
| `saves.js <base.html> --write <json>` / `<html> --check <json>` | 원래 엔진이 만든 저장(삶 · 전쟁 · 에필로그 160개)을 새 엔진이 불러 원래 엔진과 똑같이 끝내는지 |
| `iso.js <html>` | 인스턴스 둘을 번갈아 돌려도 각자 혼자 돌린 결과와 같음 · 한쪽 조작이 다른 쪽 S · 대기 결정 · 큐 · 체크포인트 · 난수에 새지 않음 |
| `resume.js <html>` | 저장 → 불러오기 뒤 같은 생이 이어지는 비율(정확한 저장 지점 / 체크포인트 되감기 따로) |

### M1.1에서 더한 시험 (엔진은 그대로)
| 스크립트 | 확인 |
|---|---|
| `golden_prod.js <html> --write/--check <json>` | 실제 플레이 조건: 위기 강제 없음(자연 발생) · 화면 같은 `bias`(도감 미계약 서번트) · `scn`(nat/always/off) 훅 · 자동이 아닌 선택 · 글 입력 · 초점 바꾸기. 3묶음 × 40생. 기준: `golden.prod.base.json`(c604f85). 덮는 범위(자연 위기 · 입력 · 초점 …)가 모자라도 실패 |
| `resume.js <html>` | 정확한 저장 지점이 하나라도 어긋나면 exit 1(기대 · 실제 출력). `--measure`는 재기만 |
| `resume_kinds.js <html>` | 재개 지점 종류(war:day/night/outnight/meet · life:EV/GROW/FOCUS/ART/GIFT/WAR · epi:EP2)마다 정확한지. 꼭 나와야 할 종류가 빠져도 실패 |
| `dt.js <html>` | tick(dt)를 1 · 0.25 · 무작위 프레임 · 2로 잘라도 시간 누적값 말고는 같은지 |
| `run_all.js [html] [--selftest] [--quick]` | 위 모든 시험 + `dev/sim.js` 연기 시험. 하나라도 실패하면 exit 1. `--selftest`는 엔진 사본에 버그 6개를 심어 담당 시험이 정말 실패하는지 확인 |

```sh
node dev/coop/run_all.js                 # 모든 시험 (원래 엔진 · 옛 저장 묶음은 임시 폴더에 자동으로 만든다)
node dev/coop/run_all.js --selftest      # 시험이 버그를 잡는지
```

개별로 돌릴 때:
```sh
git show c604f85:public/index.html > /tmp/base.html          # 원래 엔진
node dev/coop/golden.js public/index.html --check dev/coop/golden.base.json
node dev/coop/saves.js /tmp/base.html --write /tmp/saves.json && node dev/coop/saves.js public/index.html --check /tmp/saves.json
node dev/coop/iso.js public/index.html
node dev/coop/resume.js public/index.html
node dev/coop/resume_kinds.js public/index.html
node dev/coop/dt.js public/index.html
node dev/coop/golden_prod.js public/index.html --check dev/coop/golden.prod.base.json
```

되감기(ckpt)로 분류되어 시험하지 않는 곳: 전쟁 중 사건 · 전투(큐 · 전투 상태가 함수라 저장 안 됨), life:EV에서 `advanceYear`가
결정을 띄운 뒤 `growNext`를 정하는 경우(5971). 둘 다 엔진을 고쳐야 하는 M3/M4 과제.

## 남은 한계 (M1에서 고치지 않음)
- 전쟁 큐(`w.queue`)는 함수라 저장되지 않는다. 낮 · 밤 결정이 아닌 곳(사건 · 전투 중)에서 저장하면 엔진이 설계대로 그날 체크포인트로 되감는다.
- 엔진 안(클로저)에 생을 넘어 남는 값은 `TIP_SEEN`뿐이다(한 인스턴스로 여러 생을 돌리면 이미 보인 안내가 다음 생 기록에 안 남는다).
  `pairNoRival` · `KNOWN_MEET` · `BX_VS` · `BX_COMP`는 한 번의 호출 안에서만 쓰고 지우며, `CLS_AVG`는 데이터에서 나온 캐시다.
  (단 `bxNpcVsSent` · `bxNpcVsBB`는 오류가 나면 `BX_VS`를 지우지 못한다 — M3/M4 과제)
- `tipOnce`는 엔진 안에서 `localStorage('cupnight.tips')`를 쓴다 — 브라우저에서 인스턴스끼리 나눠 쓰는 유일한 저장(안내 문구 한 번 보이기만).
- 시험용 손잡이(`globalThis.__FORCE_HERO` 등)는 전역이라 인스턴스가 함께 본다(시험 전용).
- 데이터 표는 인스턴스마다 다시 만들어지지만 한 개에 힙 약 1.3MB · 23ms라 7개도 가볍다(옮기지 않음).

## M2 — 방 서버 (`src/coop/room.js`, 프로토콜: `src/coop/PROTOCOL.md`)
엔진 · 화면은 그대로. 7인 방(만들기 · 코드로 들어오기 · 자리 · 방장 · 접속 상태 · 나가기 · 끊김 · 토큰 재접속 · 중복 접속 · 방 닫기)만.
Durable Object `CoopRoom`(바인딩 `COOP_ROOM`) + WebSocket Hibernation. 경로는 `/api/coop/*`만 새로 생겼다.

```sh
node dev/coop/m2/run_m2.js              # 방 서버 시험 15개 (PASS/FAIL, 실패하면 exit 1)
node dev/coop/m2/run_m2.js --selftest   # room.js 사본에 버그 10개를 심어 시험이 잡는지
```
| 파일 | 내용 |
|---|---|
| `m2/fakecf.js` | Node 안의 Cloudflare 흉내: DO 이름 공간 · storage(KV) · 알람 · WebSocketPair · acceptWebSocket/getWebSockets · 첨부 · 잠들기(hibernate) · 재시작(restart) · 101 응답 |
| `m2/harness.js` | 실제 `src/worker.js` · `known.js` · `coop/room.js`를 임시 폴더에 복사해 ESM으로 불러온다(프로젝트 파일 안 건드림) |
| `m2/tests.js` | 시험 01–14(요구 항목 순서) + 15(기존 `/api/*` · 정적 파일 · 속도 제한 그대로) |

흉내의 한계: 실제 workerd가 아니다(wrangler/miniflare 미설치). 이벤트는 소켓마다 순서대로, 소켓끼리는 await에서 섞이게 했고,
서버가 먼저 닫아도 webSocketClose가 불리게 하는 등 까다로운 쪽으로 흉내 냈다. 실제 런타임 통합 시험은 `wrangler dev`(개발 의존성)가 필요하다.

## M2.1 — 대기실 화면 + 실제 런타임 시험
- 화면: `public/coop.html`(주소 `/coop`) · `public/coop/lobby.js`(그리기) · `public/coop/lobby-core.js`(서버와 이야기하는 부분, 화면 없음 · Node에서도 돈다).
  `public/index.html`(싱글 플레이)은 건드리지 않았다. 대기실에서만 쓰는 페이지다.
- 세션: 재접속 토큰은 **그 탭의 sessionStorage**에만(`cupnight.coop.session.v1`). 새로 고침하면 다시 붙고, 탭을 닫으면 사라지며, 다른 탭과 나누지 않는다
  (그래서 한 브라우저의 탭 두 개 = 플레이어 둘). URL · localStorage · 쿠키에는 넣지 않는다. localStorage에는 마지막으로 쓴 이름만.
- 실제 런타임: wrangler 4.170.0(개발 의존성, 루트 `package.json`)은 **Node 22.12 이상**이 필요하다. 시스템 Node(18)는 그대로 두고
  `%LOCALAPPDATA%\cupnight-coop-tools\node-v22.23.5-win-x64`의 휴대용 Node를 쓴다(`dev/coop/node22.js`가 찾는다. 다른 곳이면 `COOP_NODE22`).

설치(한 번):
```powershell
$env:Path = "$env:LOCALAPPDATA\cupnight-coop-tools\node-v22.23.5-win-x64;$env:Path"; npm install
```
| 명령 | 내용 |
|---|---|
| `node dev/coop/serve.js` | wrangler dev(로컬 workerd)로 게임 + 방 서버. `http://127.0.0.1:8787/coop`. `--lan`이면 같은 공유기의 다른 PC도 |
| `node dev/coop/m21/run_real.js [--long]` | 실제 workerd에서 방 서버 + 대기실 클라이언트 시험(임시 저장 폴더 · 빈 포트). `--long`은 120초 예약 만료까지 |
| `node dev/coop/m21/run_client.js` | 대기실 클라이언트 규칙(재시도 · 닫힘 코드 · 세션 · 토큰 숨김)을 가짜 소켓으로 (Node 18 가능) |

실제 런타임에서 확인하지 못한 것: DO가 정말 잠들었다 깨는지(로컬 workerd에서 강제할 방법이 없다 — 15초 쉬게 한 뒤 소켓 · 신원이 그대로인지만 본다),
실제 Cloudflare 망의 `CF-Connecting-IP`(로컬에서는 클라이언트가 보낸 값을 그대로 믿는다 — 시험은 이것으로 속도 제한을 나눈다).
