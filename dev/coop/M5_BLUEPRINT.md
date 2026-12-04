# M5 blueprint — shared post-war life (for a fork contributor)

This is a work order for building **M5** in a fork of this repository, so it can later be merged back with as few conflicts as possible.
While M5 is built in the fork, the main repository keeps working on **M4.2** (live human-vs-human battles) and **M4.3** (special scenarios in co-op).
Read this whole page before you start. Base commit: `main` at `361297f` ("Merge co-op M4.1 into main").

## 0. Read first

| file | why |
|---|---|
| `README.md` | what the game is |
| `dev/coop/README.md` | every co-op milestone so far, how to run the tests, how to play locally |
| `src/coop/PROTOCOL.md` | the room protocol: envelope, life phase (M3), shared war (M4.1) |
| `public/index.html` `<script id="sim">` | the engine (`makeSim()`); search for `co-op M3` and `co-op M4.1` to see how co-op code is fenced off |
| `src/coop/room.js` | the room server (one Durable Object per room) |
| `public/coop/bridge.js`, `lobby-core.js`, `life-core.js` | the game page ↔ room glue |

Setup (Windows, macOS or Linux): Node **22.12+**, then `npm install` in the repo root (installs `wrangler` for the local Cloudflare runtime; nothing is deployed, no Cloudflare account is used).
Play locally with two browser tabs: `node dev/coop/serve.js` → `http://127.0.0.1:8787/coop`.

## 1. Where things stand

1. **Life (async, M3):** each player lives their own life until the war invitation, then waits at READY.
2. **War (sync, M4.1):** one shared war on a room clock. The host's page computes the NPC pairs' nights; every player reports at dawn.
   When a player's war ends (won, lost, sheltered, dead), their engine calls `warOver()` → `startEpilogue()` and **continues alone**, at its own speed. That is the gap M5 closes.
3. **Not done yet (main repo, in parallel):** M4.2 human-vs-human battles (incl. a final between humans), M4.3 Black Grail / Beast / King's Game in co-op.

## 2. M5 goal (decided by the repo owner — do not change without asking)

After the war, the surviving players live on **together**:

- **Shared time.** Post-war life runs on a room clock. The **host sets the time speed**; it applies to everyone (same as the war, see `war_cfg`).
- **Time limit on decisions.** Every event decision has a time limit (default 15 s, host-configurable); when it runs out the engine's automatic choice is taken (`Sim.autoChoice`).
- **Servant rules after the war:**
  - **Grail winner:** may incarnate the servant → romance, marriage, children. This already exists in the engine (`S.flags.stay`, `stayHome()`, `EP_REL` events `lv_wed`, `lv_child`, …). Keep it as is.
  - **Lost but survived with a living servant:** keeps the servant **only while supplying mana** (new). Romance is allowed if the relationship is high enough, but **no marriage and no children** (the servant is still a spirit).
  - Everyone else: the original epilogue (servant gone, `gone()`), on the shared clock.
- **Players can interact** with each other in this phase (see §4.4).

## 3. Ground rules (these keep the later merge easy)

1. **Single-player must not change.** Every engine change sits behind a co-op check (`S.coop` / your new `S.epi.cx` state). These must stay green and **unchanged**: `node dev/coop/run_all.js` (golden tests, old saves, resume, isolation, dt) and the M2/M3/M4 suites. Never update `golden.base.json` / `golden.prod.base.json`.
2. **Do not touch the war code.** M4.2/M4.3 rewrite it in parallel. Off limits: `battle`, `npcNight*`, `threat`, `dayStart`, `dayDecision`, `nightDecision`, `finalNight`, `checkEnd`, `finale`, `npcWin`, every `cw*` function, the `war_*` server messages, the war part of `bridge.js`. If you need something from them, add a hook call of **one line** and mark it `// co-op M5`; describe it in your PR.
3. **Fence your code.**
   - Engine: put the M5 module in **one new block** `/* ---------- co-op M5: shared post-war life ---------- */` directly **after** the M4.1 block (after `coopWarStart`, before `function coopView()`). Hooks into existing functions are single lines marked `// co-op M5`.
   - Engine API: add your functions on a **new line** of the `return {…}` object of `makeSim`, after the line marked `// co-op M4.1`. Do not edit that line.
   - Server: new file `src/coop/epi.js` with the handlers. In `room.js` only: `SHAPE` entries on their own line, one dispatch line per message in `onMessage`, the phase switch (§4.2), one line in `view()`.
   - Client: new headless file `public/coop/epi-core.js` (works in Node and the browser, like `life-core.js`); `bridge.js` only gets a few wiring lines; the game page loads the new script in the existing `for(const f of [...])` loader line.
   - Tests: `dev/coop/m5/`. Docs: a new section in `src/coop/PROTOCOL.md` and `dev/coop/README.md`.
4. **Keep the style:** English comments, the file's own formatting, no reformatting, no renaming of existing code. Line endings: let git handle them (`core.autocrlf`); do not convert whole files.
5. **Never commit** `.vs/`, `node_modules/`, `.wrangler/`, any `.env`.
6. **Do not deploy** anything and do not connect a Cloudflare account. Local only (`wrangler dev`, Quick Tunnel only if the owner agrees).
7. Small commits with messages like `co-op M5: …`.

## 4. Design

### 4.1 What the engine has today (read these functions)

- `warOver()` → `startEpilogue()`: `S.phase='epi'`, `S.epi={i:0}`.
- `epiTick(sp)`: every `epiGap()*ep2Gap()` seconds one **step**. A step usually calls `passYears(n)` (1–5 years at once: age, family, health, death roll) and then shows one event (`EPI_START`, `EPI_POOL`, `EP_REL` bond events, series `ARC`, `EPI_END`, then `finalYears()`).
- Sub-year stages inside the first year: `ep2Step()` (servant stayed: 14 days, then months), `ep3Step()` (servant left), `kgEpStep()` (King's Game).
- Servant at your side: `stayHome()` = `S.flags.stay && !stayAway && !stayDied`. Bonds: `relOf()`, `relGain()`, `relTick()`, `relHome()`; romance events in `EP_REL` (`lv_wed` needs `stayHome()`, `lv_child` needs `S.flags.relWed`).
- `S.flags.war` at the end of the war: `victor` / `survived` / `lost` / `withdrew` / `dead` / … ; `S.war.heroAlive`.
- Saves: `snapshot()` / `load()`; the co-op page saves to its own key. An exact save point is needed wherever the engine waits for the room.

### 4.2 Room phases and the year clock

```
life → war_ready → war → epi_ready → epi → (room closed)
```

- **`war` → `epi_ready`:** when every player is `done` in the war (`r.war.done` holds everyone). This is the one line you add next to `warAdvance()` (or call your function from it).
- **Waiting room:** a player whose war ended early reaches `startEpilogue()` and **holds** (like `coopHold` at READY): no ticks, exact save point, a banner "the war is still going on for others". Dead players (`S.dead`) are spectators: they are `done` and never block a clock.
- **`epi_ready` → `epi`:** the server opens year 1 when every living player sent `epi_ready` (their engine is at the hold). Each living player's entry: `{name, age, year, hero, keep: 'stay'|'mana'|'none', alive}`.
- **Year barrier (the clock):** a player's engine may live **inside** year `Y` at its own pace (ep2 days/months, events), but before it **starts year `Y+1`** it waits until the room opened it. The room opens `Y+1` when every living, connected-or-not, not-done player reported the end of year `Y` (`epi_report {year, report}`). Same rules as the war day clock: leaving / kick / death moves the clock.
  - Engine detail: `passYears(n)` passes several years in one call. In co-op, do not pass them in one go: keep the remaining years in `S.epi.cx.left` and pass **one year per tick**, each after `H.coopGate('year', S.year+1)` is true. Wrap `passYears` the way `dayStart` is wrapped (see the M1 wrappers near the end of `makeSim`), so single-player still calls the original.
  - Calendar: players have different birth years. The clock counts **epilogue years** (`S.epi.cx.y`, 1, 2, …), not calendar years.
- **Death and the end:** a player who dies reports `done` and leaves the clock. When no living player is left, the room moves to `over`.
- **Host:** the host only sets speed/timer and owns the per-year "world" (§4.4). If the host dies, a living player must take over the host role for the epilogue (the server picks the lowest seat still alive) — implement this small host hand-over **only for phase `epi`**; general host migration is M6.

### 4.3 Mana upkeep (lost, survived, servant alive)

- Applies when the war ended **without** winning the Grail, the player is alive and `S.war.heroAlive` is true. Today the original path lets the servant go at `warOver()`. In co-op M5 the player gets a choice at the start of the epilogue: **keep the servant (mana contract)** or **let them return**.
- New state, e.g. `S.flags.manaKeep = heroId`, with `keepHome()` = kept and not faded. Do **not** set `S.flags.stay` (that would unlock marriage, children, papers, name changes).
- **Upkeep each epilogue year:** a mana cost paid from the master (suggested: `S.st.mana` must stay ≥ a threshold that rises with years; pay `health` when short; after 2 short years the servant fades → a farewell event, `manaKeep` ends, bond stage stays for `relMeet()` at the end of life). Put the numbers in one constant object (`MK_*`) so the owner can tune them.
- **Bonds:** `relHome()` must also return true for `keepHome()`, so `relGain` / `relTick` / `relScene` keep working. Filter `EP_REL`: allowed are friendship events and romance up to stage 3 **without** `lv_wed`, `lv_child`, `lv_parent` and the `stay_*` events that need a body (papers, name, family). Use an allow-list like `KG_REL_OK` (search it) — explicit ids, reviewed by the owner.
- Single-player is untouched: all of this only when `S.coop`.

### 4.4 Player interaction (minimum for M5)

Keep it small and deterministic:

1. **Who is around:** the room panel lists every player with age, alive/dead, servant at their side (`stay`/`mana`/`none`) and the year.
2. **Meetings:** once per epilogue year the **host's engine** rolls which pairs of living players meet (seeded RNG, e.g. 30% per pair, at most one meeting per player per year) and publishes it with the year (`epi_world {year, meets:[[pidA,pidB,kind]]}`). Both engines then show a **shared event** (new data table `COOP_MEET` in your block; e.g. old rivals, allies, the servants meet, a favour, a quarrel).
3. **Joint decision:** both players choose; each choice goes to the room (`epi_choice {year, meet, i}`), the server relays it; each engine applies the result when it has both choices or when the time limit runs out (missing choice = `autoChoice`). The outcome may change both lives (bond, will, wealth, an alliance flag shown later). Results must be computed the same way on both pages from the two choices — no random numbers after the choices, or use a seed from the world.
4. Optional, only if time allows: short canned messages between players (no free text → no moderation needed).

### 4.5 Server messages (new, all in `src/coop/epi.js`)

| message | who | effect |
|---|---|---|
| `epi_ready {entry:o}` | everyone, at the hold | checked + whitelisted like `cleanEntry`; when all living players are ready → phase `epi`, year 1, `epi_started {roster}` |
| `epi_report {year:n, report:o}` | everyone | end of epilogue year `year` (`{me:{alive,dead,age,keep,done}}`); `me.done` = dead → leaves the clock. All reported → `epi_year {year}` |
| `epi_world {year:n, world:o}` | host | that year's meetings (and anything else shared) → relayed to the others |
| `epi_choice {year:n, meet:n, i:n}` | the two players of a meeting | relayed to the other one |
| `epi_cfg {speed:n, timer:n}` | host | same clamps as `war_cfg` |
| `epi_sync` | everyone | full state after a (re)connect |

Rules to keep: message size limits (raise for `epi_*` like `WAR_T` if needed), rate limit, `ack`/`re` replies, unknown fields rejected, storage in separate keys (`epi:…`) and pruned, the room view gets `epi {year, done, cfg}`. Write the matching section in `PROTOCOL.md`.

### 4.6 Client

- `public/coop/epi-core.js` (headless): epilogue state from the room, outbox for reports/choices (resend until acked, survives a refresh — copy the pattern of the war outbox in `bridge.js`), engine hooks `coopGate('year'|'epi', n)`, `coopEpiWorld(y)`, `coopEpiChoice(y, meet)`, `coopSend('epi_report'|'epi_world'|'epi_choice', …)`.
- `lobby-core.js`: new message cases + request helpers (copy the `war_*` ones; add, don't edit them).
- Timer + speed in the epilogue: the war already has both in `bridge.js` (`warClock`). Do not edit `warClock`; add an `epiClock` with the same behaviour for `S.phase==='epi'` (or a tiny shared helper if the owner agrees in review).
- Lobby page: show the phase "post-war life · year N".

## 5. Tests (required — follow the existing pattern)

| test | what it must check |
|---|---|
| `dev/coop/m5/epi.js` | several real engines (play life → READY → war through the fake room of `dev/coop/m4/war.js` → epilogue) on a fake epi room: no one stuck · no engine starts a year the room has not opened · dead players leave the clock · mana-kept servants never reach `lv_wed`/`lv_child` · upkeep can make a servant fade · meetings show on both sides and both apply the same result · a snapshot taken at every year gate loads back to the same state |
| `dev/coop/m5/server.js` (+ `--selftest`) | every `epi_*` message: who may send it, phase checks, bad fields, clock, leave/kick, host hand-over, pruning, persistence across a DO restart; **at least 8 planted bugs (mutants), all caught** (copy `dev/coop/m4/server.js`) |
| `dev/coop/m21/run_real.js` R18 | continue R17's 7 engines into the epilogue on real workerd until everyone has died of old age (or a year cap) |
| `dev/coop/run_all.js` | add the m5 engine suite after `m4war` (GATE index 10) and 2–3 engine mutants (e.g. year gate removed, upkeep not charged, wedding allowed for mana-kept servants) |

Everything that passes today must still pass: `run_all` (13/13 + yours), M2 15/15, M3 9/9, M4 11/11, client 6/6, run_real 16/16 (+R18), and every `--selftest`.
Also try it in a browser with two tabs (`serve.js`), including a page refresh in the middle of the epilogue.

## 6. Definition of done

- [ ] A war that ends for one player early leaves them waiting at a hold, not running ahead.
- [ ] Everyone alive starts the epilogue together; years open only when all living players finished the previous one.
- [ ] Host speed and the decision timer work in the epilogue; auto-pick on timeout.
- [ ] Winner: incarnation path unchanged. Loser with a living servant: mana contract, upkeep, fading, romance without marriage/children. Others: original epilogue.
- [ ] At least one kind of player meeting with a joint decision works end to end.
- [ ] Refresh / reconnect in the epilogue loses nothing (outbox + exact save points at the gates).
- [ ] All tests of §5 pass; single-player golden tests unchanged.
- [ ] `PROTOCOL.md` and `dev/coop/README.md` updated; this blueprint's open questions answered in the PR.

## 7. Git workflow (fork → main)

The repository is public: fork it on GitHub (Fork button) and work in your fork. No collaborator access is needed; changes come back through a pull request.

```bash
# once
git clone https://github.com/<you>/HolyGrailWarGame-CO-OP.git
cd HolyGrailWarGame-CO-OP
git remote add upstream https://github.com/SarilarinSuleyman/HolyGrailWarGame-CO-OP.git
git checkout -b coop/m5-epilogue upstream/main

# often (at least weekly, and before opening the PR): take M4.2 / M4.3 from main
git fetch upstream
git merge upstream/main          # merge, do not rebase a branch others have seen
# run the tests after every merge from upstream

# when done
git push -u origin coop/m5-epilogue
# open a pull request: <you>:coop/m5-epilogue → SarilarinSuleyman:main
```

PR description: what you built, test results (paste the summary lines), the open questions below with your answers, and any line you had to change outside your fenced blocks (with the reason).

## 8. Open questions (decide with the owner before building them)

1. Upkeep numbers: threshold, cost growth per year, how many short years until the servant fades.
2. Meeting kinds and how often (the 30% above is a placeholder).
3. Can a mana-kept servant ever be incarnated later (e.g. a rare event)? Default: no.
4. Dead players: spectate only, or a small "ghost" view of the others' lives? Default: spectate (panel only).
5. Year cap for the shared epilogue (e.g. 60 years after the war) before the rest is summarised like `finalYears()`.
