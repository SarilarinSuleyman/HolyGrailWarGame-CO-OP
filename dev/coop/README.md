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

```sh
git show c604f85:public/index.html > /tmp/base.html          # 원래 엔진
node dev/coop/golden.js public/index.html --check dev/coop/golden.base.json
node dev/coop/saves.js /tmp/base.html --write /tmp/saves.json && node dev/coop/saves.js public/index.html --check /tmp/saves.json
node dev/coop/iso.js public/index.html
node dev/coop/resume.js public/index.html
```

## 남은 한계 (M1에서 고치지 않음)
- 전쟁 큐(`w.queue`)는 함수라 저장되지 않는다. 낮 · 밤 결정이 아닌 곳(사건 · 전투 중)에서 저장하면 엔진이 설계대로 그날 체크포인트로 되감는다.
- 엔진 안(클로저)에 생을 넘어 남는 값: `TIP_SEEN` · `pairNoRival` · `KNOWN_MEET` · `BX_VS` · `BX_COMP` · `CLS_AVG`. 한 인스턴스로 여러 생을 돌리면 앞 생의 흔적이 섞인다(싱글 플레이에서도 원래 그렇다).
- `tipOnce`는 엔진 안에서 `localStorage('cupnight.tips')`를 쓴다 — 브라우저에서 인스턴스끼리 나눠 쓰는 유일한 저장(안내 문구 한 번 보이기만).
- 시험용 손잡이(`globalThis.__FORCE_HERO` 등)는 전역이라 인스턴스가 함께 본다(시험 전용).
- 데이터 표는 인스턴스마다 다시 만들어지지만 한 개에 힙 약 1.3MB · 23ms라 7개도 가볍다(옮기지 않음).
