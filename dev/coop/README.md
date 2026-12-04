# co-op M1 — engine factory · determinism tests

The stage that, while leaving single-player as is, runs several engine instances in one process and makes save → load continue the same life.
No network · Durable Objects · multiplayer screen yet (from M2 on).

## Engine changes (`public/index.html`, `<script id="sim">`)
- `const Sim = (() => {…})()` → `function makeSim(){…}` + `const Sim = makeSim()`. The screen still uses a single `Sim` as before.
  Each call to `makeSim()` creates an instance with its own S · RNG · pending decision · war queue · checkpoints (PRE · LASTWAR).
- `get()` on `mulberry` (reads the RNG state). The sequence drawn is the same.
- Saves (`serial` · `snapshot`) carry `rng` (the current RNG state) and, for war day · night · night-alone checkpoints, `rngB` (the state when that decision started being built).
- `load`: if `rng` is present, continue from there (rebuild the decision with `rngB`, then restore `rng`). **If absent (old save), the old way as is.**
- Wall clock `nowMs()` — can be replaced via the hook `H.now` (default `Date.now`). Used for pickup periods · result record timestamps.

## Tests
| Script | Checks |
|---|---|
| `golden.js <html> --write/--check <json>` | 5 batches × 60 fixed-seed lives (normal · Black Grail · Beast · past/female/40 · future/male) to the end → fingerprint. Baseline: `golden.base.json` (original engine `c604f85`) |
| `saves.js <base.html> --write <json>` / `<html> --check <json>` | Whether the new engine loads saves made by the original engine (160 across life · war · epilogue) and ends exactly like the original engine |
| `iso.js <html>` | Running two instances alternately equals running each alone · operations on one do not leak into the other's S · pending decision · queue · checkpoints · RNG |
| `resume.js <html>` | Share of save → load that continues the same life (exact save points / checkpoint rewinds counted separately) |

### Tests added in M1.1 (engine unchanged)
| Script | Checks |
|---|---|
| `golden_prod.js <html> --write/--check <json>` | Real play conditions: no forced crises (natural occurrence) · screen-like `bias` (servants not contracted in the codex) · `scn` (nat/always/off) hooks · non-auto choices · text input · focus changes. 3 batches × 40 lives. Baseline: `golden.prod.base.json` (c604f85). Also fails if coverage (natural crises · input · focus …) is insufficient |
| `resume.js <html>` | exit 1 if even one exact save point diverges (expected · actual output). `--measure` only measures |
| `resume_kinds.js <html>` | Exactness per resume-point kind (war:day/night/outnight/meet · life:EV/GROW/FOCUS/ART/GIFT/WAR · epi:EP2). Also fails if a kind that must appear is missing |
| `dt.js <html>` | Whether slicing tick(dt) as 1 · 0.25 · random frames · 2 gives the same result apart from time accumulators |
| `run_all.js [html] [--selftest] [--quick]` | All of the above + the `dev/sim.js` smoke test. exit 1 if any fail. `--selftest` plants 6 bugs in an engine copy and checks the responsible tests really fail |

```sh
node dev/coop/run_all.js                 # all tests (the original engine · old save bundle are created automatically in a temp folder)
node dev/coop/run_all.js --selftest      # whether the tests catch bugs
```

To run individually:
```sh
git show c604f85:public/index.html > /tmp/base.html          # original engine
node dev/coop/golden.js public/index.html --check dev/coop/golden.base.json
node dev/coop/saves.js /tmp/base.html --write /tmp/saves.json && node dev/coop/saves.js public/index.html --check /tmp/saves.json
node dev/coop/iso.js public/index.html
node dev/coop/resume.js public/index.html
node dev/coop/resume_kinds.js public/index.html
node dev/coop/dt.js public/index.html
node dev/coop/golden_prod.js public/index.html --check dev/coop/golden.prod.base.json
```

Places classified as rewinds (ckpt) and not tested: in-war events · battles (the queue · battle state are functions and are not saved), and in life:EV the case where `advanceYear`
sets `growNext` after showing the decision (5971). Both are M3/M4 tasks that require engine changes.

## Remaining limits (not fixed in M1)
- The war queue (`w.queue`) holds functions and is not saved. Saving anywhere other than a day · night decision (during events · battles) rewinds to that day's checkpoint, as the engine was designed.
- The only value inside the engine (closure) that persists across lives is `TIP_SEEN` (when running several lives in one instance, tips already shown are not recorded in the next life's log).
  `pairNoRival` · `KNOWN_MEET` · `BX_VS` · `BX_COMP` are used and cleared within a single call, and `CLS_AVG` is a cache derived from data.
  (However `bxNpcVsSent` · `bxNpcVsBB` cannot clear `BX_VS` if an error occurs — an M3/M4 task)
- `tipOnce` uses `localStorage('cupnight.tips')` inside the engine — the only storage instances share in the browser (only for showing a tip once).
- Test knobs (`globalThis.__FORCE_HERO` etc.) are global, so all instances see them (tests only).
- Data tables are rebuilt per instance, but each is about 1.3MB of heap · 23ms, so even 7 are light (not moved).

## M2 — room server (`src/coop/room.js`, protocol: `src/coop/PROTOCOL.md`)
Engine · screen unchanged. Only the 7-player room (create · join by code · seats · host · connection state · leave · disconnect · token reconnect · duplicate connections · close room).
Durable Object `CoopRoom` (binding `COOP_ROOM`) + WebSocket Hibernation. The only new routes are `/api/coop/*`.

```sh
node dev/coop/m2/run_m2.js              # 15 room server tests (PASS/FAIL, exit 1 on failure)
node dev/coop/m2/run_m2.js --selftest   # plants 10 bugs in a room.js copy and checks the tests catch them
```
| File | Contents |
|---|---|
| `m2/fakecf.js` | Cloudflare emulation in Node: DO namespace · storage (KV) · alarms · WebSocketPair · acceptWebSocket/getWebSockets · attachments · hibernate · restart · 101 responses |
| `m2/harness.js` | Copies the real `src/worker.js` · `known.js` · `coop/room.js` into a temp folder and loads them as ESM (project files untouched) |
| `m2/tests.js` | Tests 01–14 (in requirement order) + 15 (existing `/api/*` · static files · rate limit unchanged) |

Limits of the emulation: it is not the real workerd (wrangler/miniflare not installed). Events are ordered per socket and interleave across sockets at await,
and it emulates the stricter behavior, e.g. webSocketClose is called even when the server closed first. Real-runtime integration tests need `wrangler dev` (a dev dependency).

## M2.1 — lobby screen + real runtime tests
- Screen: `public/coop.html` (path `/coop`) · `public/coop/lobby.js` (drawing) · `public/coop/lobby-core.js` (the part that talks to the server, no screen · also runs in Node).
  `public/index.html` (single-player) was not touched. This page is used only for the lobby.
- Session: the reconnect token lives **only in that tab's sessionStorage** (`cupnight.coop.session.v1`). A refresh reconnects, closing the tab drops it, and it is not shared with other tabs
  (so two tabs in one browser = two players). It is never put in the URL · localStorage · cookies. localStorage holds only the last name used.
- Real runtime: wrangler 4.170.0 (dev dependency, root `package.json`) requires **Node 22.12 or later**. The system Node (18) is left as is and
  the portable Node in `%LOCALAPPDATA%\cupnight-coop-tools\node-v22.23.5-win-x64` is used (`dev/coop/node22.js` finds it; elsewhere, set `COOP_NODE22`).

Install (once):
```powershell
$env:Path = "$env:LOCALAPPDATA\cupnight-coop-tools\node-v22.23.5-win-x64;$env:Path"; npm install
```
| Command | Contents |
|---|---|
| `node dev/coop/serve.js` | Game + room server with wrangler dev (local workerd). `http://127.0.0.1:8787/coop`. With `--lan`, other PCs on the same router too |
| `node dev/coop/m21/run_real.js [--long]` | Room server + lobby client tests on real workerd (temp state folder · free port). `--long` includes the 120 s reservation expiry |
| `node dev/coop/m21/run_client.js` | Lobby client rules (retries · close codes · session · token hiding) with fake sockets (works on Node 18) |

Not verified on the real runtime: whether the DO really hibernates and wakes (there is no way to force it on local workerd — it only checks that sockets · identity survive a 15 s idle),
and the real Cloudflare network's `CF-Connecting-IP` (locally the value the client sends is trusted as is — the tests use it to split rate limits).

## M2.2 — English comments · game title
- Korean code comments in `public/index.html` (1,692), `src/`, `public/coop/`, `public/sw.js`, `public/stats.html`, `wrangler.jsonc`, `tools/known.js`, `dev/coop/` were translated to English.
  Code is unchanged: each file was checked with esbuild (whitespace-minified, comments removed) to be byte-identical before and after.
- In-game text is **not** translated in code: the engine's Korean strings are the keys of the `public/assets/i18n/*.js` dictionaries.
- The visible game title is now "Holy Grail War" per language (ko 성배전쟁 · ja 聖杯戦争 · zh 圣杯战争 / 聖杯戰爭 · ru Война Святого Грааля).
  Internal names were kept so saves and settings survive: `cupnight.*` localStorage keys, the `cupnight-stats` D1 database, the service worker cache name, the `cupnight.workers.dev` address.
- Not translated: the original author's one-off patch scripts and data in `dev/` (outside `dev/coop/`).

## M3 — async life phase online (`coop/m3-async-life`)
Each player lives their own life up to the Holy Grail War invitation, at any speed; the room tracks ages, the summoned class (unique per room) and READY.
When everyone is READY the room is `war_ready` (the shared war is M4). Protocol: `src/coop/PROTOCOL.md` → "Life phase (M3)".

- **Engine** (`<script id="sim">`, all behind `newLife({coop:true})` → `S.coop`; without it nothing changes — `run_all` is identical):
  invitation age 16–30 (one RNG draw, like 17–36) · no death before the summon (health floor 1) · the refusal choices are not offered ·
  `doSummon` skips classes in `H.coopTaken()` (recorded in `S.coop.taken`) for bond, catalyst, special, Moon and random summons ·
  after the first meeting the life holds at READY (`coopHold`: `H.coopReady(entry)`, ticks stop, exact save point) · API `Sim.coop()`, `Sim.hooks()`.
- **Server** (`src/coop/room.js`): `start_life` (host) · `life_progress` · `class_claim` (first wins) · `life_ready` (entry checked + whitelisted) · `kick` (host) · `all_ready {npc}`. Joining after the start → 409 `room_started`.
- **Game page** (`public/index.html` outside the sim): `/?coop=1` opened from the lobby in the same tab → `COOP` (from the tab's lobby session).
  Its own save · life log · save marker · play lock per room and player; no device sync, no stats/ghost API; loads `coop/lobby-core.js`, `coop/life-core.js`, `coop/bridge.js`.
  Single-player (no `?coop=1`) never loads them.
- **Bridge** (`public/coop/bridge.js`): connects with the tab's session, starts the life with the room's seed, wraps `Sim.resolve` (dry run → class claim → real resolve, see PROTOCOL.md), sends progress/READY, draws a small room panel and the READY banner.
- **Lobby**: host "Start lives (everyone)", everyone "Go to my life →", ages/READY per seat, host "Kick" during the life phase.

Tests:

| command | what |
|---|---|
| `node dev/coop/m3/engine.js [html] [N]` | co-op engine: age 16–30 · no death/refusal · taken classes never summoned · READY holds and reloads |
| `node dev/coop/m3/life.js [html] [N]` | life-core: dry run = real summon · 12 rooms × 7 players racing (stale lists force conflicts) → unique classes |
| `node dev/coop/m3/server.js` (`--selftest`) | room server life phase, 9 tests (8 mutants) |
| `node dev/coop/m21/run_real.js` | + R16: 7 real engine lives on wrangler dev race for classes and reach `all_ready` |

Playing with friends:
- over the internet: `node dev/coop/share.js` → prints `https://xxxx.trycloudflare.com/coop` (Cloudflare Quick Tunnel: no account, nothing deployed, works while the command runs, new address each start).
  Needs the official `cloudflared.exe` in `%LOCALAPPDATA%\cupnight-coop-tools\cloudflared\` (or `CLOUDFLARED=<path>`).
- same network: `node dev/coop/serve.js --lan` → `http://<LAN IP>:8787/coop`.

Co-op pages do not load the original game's visit counter (GoatCounter); single-player is unchanged.

 One tab = one player; the session lives in that tab
(closing the tab loses the seat — the host can then kick it so the others are not stuck). Two players can share one browser in two tabs.

## M4.1 — shared Holy Grail War backbone (`coop/m4.1-shared-war`)
When everyone is READY the host's page sends the roster and every page starts the same war. Protocol: `src/coop/PROTOCOL.md` → "Shared war (M4.1)".

- **Engine** (`<script id="sim">`, all behind `S.war.cw`; single-player never sets it — `run_all` is identical):
  `Sim.coopRoster(playerClasses)` (host: its NPC pairs minus player classes) · `Sim.coopWarStart({npcs, humans})` (leave READY, start day 1) ·
  day barrier in `dayStart` (`H.coopGate('day', n)`) · `npcNight` played only by the host and published (`H.coopSend('world')`), the others apply it ·
  dawn report of what this player changed on NPC pairs + their own state (`H.coopSend('report')`, also on death / war end) · the host merges the reports at day start ·
  war end counts other humans (the last standing wins; two humans left → the Grail stays empty until M4.2) · final night: the host fights out the NPC pairs, everyone applies it.
- **Server**: `war_start` · `war_report` (the clock) · `war_world` · `war_cfg` · `war_sync`.
- **Bridge**: engine hooks, an outbox in the tab (resent until the server acks), war start, panel (day · each master's state · NPC pairs left · waiting reason),
  decision time limit set by the host (10/15/30/60 s, auto-pick), the host's time speed for everyone.

Tests:

| command | what |
|---|---|
| `node dev/coop/m4/war.js [html] [rooms] [players]` | several real engines through a fake room: no one stuck · days never run ahead of the room · deaths stick · a kill in a report is in the host's next world |
| `node dev/coop/m4/server.js` (`--selftest`) | room server war phase, 11 tests (9 mutants) |
| `node dev/coop/m21/run_real.js` | + R17: the 7 READY engines of R16 play one war to the end on wrangler dev |
| `node dev/coop/run_all.js --selftest` | + 3 co-op war mutants (day gate · host merge · final report) |

Not yet: the special scenarios / Grail-site event / ghosts in co-op (M4.3), host migration (M6). The shared epilogue is M5 below.

## M4.2 — live battles between players (`coop/m4.2-live-pvp`)
Other masters are raid targets in the night menu (“Raid another master”), two scouting masters may meet, and on the final night every master is in one bracket. A duel is a small symmetric fight (attack · Noble Phantasm · Command Seal · retreat, 5 rounds) that both pages compute alike from the room's night board — a placeholder until the combat redesign ([`COMBAT_DESIGN.md`](COMBAT_DESIGN.md)). Protocol: `src/coop/PROTOCOL.md` → "Live battles between players (M4.2)".

- **Engine** (behind `S.war.cw` and the hook `coopBoard`; single-player and the M4.1 fake room never reach it): intents · host pairing in the NPC night (`world.pvp`) · `pvpSim` (seeded, never the engine RNG) · waits on the board (`cw.wait` kinds `intents` · `pvp` · `pvpb`) · loser → the usual servant-loss path · final bracket.
- **Server**: `war_put` (first write wins · `'auto'` / `'down'` fill for absent players) · `war_world` first world wins · boards in `war_state`.
- **Bridge**: hooks `coopMe` · `coopBoard` · `coopPut` (through the outbox), waiting texts, the absent-player fill after the time limit.

Tests:

| command | what |
|---|---|
| `node dev/coop/m4/pvp.js [html] [rooms] [players]` | real engines through a fake room with network delay and a slow player: nobody stuck · both engines agree on every winner · the loser lost the servant · one duel per master per night · at most one master standing after the final night |
| `node dev/coop/m4/server.js` (`--selftest`) | 15 tests (14 mutants): + board first-write · fills · first world wins · boards pruned |
| `node dev/coop/m21/run_real.js` | R17 now plays raids, duels and the final bracket with 7 engines on wrangler dev |
| `node dev/coop/run_all.js --selftest` | + 4 duel mutants (engine RNG in the duel · loser keeps the servant · bracket skipped · two duels a night) |

Known limits (M4.2): a duel resumes from the night's start after a page reload (the board keeps every move already made, so the replay reaches the same point); if both masters of another final-bracket duel are disconnected (not out of the war), the bracket waits for them.

## C2 — the real-time battle in the co-op war (`coop/c2-live-combat`)
The M4.2 round duel is gone: when both duel cards are on the board, the **room server runs the battle** with the combat core
(`public/combat/core.js`, bundled into `src/coop/combat.gen.js` by `node dev/combat/build_server.js`). Both pages show it in the battle
window (the arena page in a frame, `combat/index.html?live=1`) in lockstep with the server, and orders go to the server as `bt_cmd`.
Protocol: `src/coop/PROTOCOL.md` → "Real-time battles (C2)".

- **Engine**: `pvpCard` · `pvpStep` waits `{k:'combat'}` until `r:<key>` is on the board · `pvpEnd` applies the result (HP · mana · seals; a fallen servant → the usual servant-loss path). The round duel code (`pvpSim` · `pvpAsk` · moves) is removed.
- **Server**: `btStart` (from `warPut`) · `btCmd` (stamping) · `btTick` (alarm, every second while battles run) · `btResult` · battles in `war_state`.
- **Lobby client**: `state.war.bts`, `btCmd(key, cmd)`. **Bridge**: opens and feeds the battle window. **Arena**: `CombatArena.live(rec, opts)` · `feed(rec)`.

Tests:

| command | what |
|---|---|
| `node dev/coop/m4/battle.js` (`--selftest`) | 5 tests (7 mutants): start rules (roster heroes · down cards · auto sides · final night) · command stamping and who may command · lockstep (a page replay = the server result) · restart mid-battle |
| `node dev/coop/m4/pvp.js` | the fake room now runs each battle with the core |
| `node dev/coop/m21/run_real.js` | R17 on wrangler dev with `COOP_BT_FAST=50`: 7 engines, server battles with random orders, every stored battle replays to the server's result |
| `node dev/combat/build_server.js --check` | the server bundle is up to date (also in `run_all.js`) |

## C3 — the master's life in the battle (`coop/c3-life-in-battle`)
The duel card now carries the master's life (`pvpMaster` in the engine):
- **magic circuits** = grade × 15 + mana × 0.4 (5–100) → the master's mana pool and spell power;
- **magecraft branches** (`S.arts`) → the battle's spells with the branch level (1–4): enhance → Reinforcement · heal / baptism → Healing ·
  element / jewel / rune / curse / black keys → Gandr · mind / puppet / necro / charm → Binding Spell · barrier / alchemy / astrology →
  Bounded Field. Each level above 1: +5% success, +15% power. A master without magecraft has no spells in battle (Command Seals only);
- **martial arts** (the `martial` branch) → the master's strength · agility · endurance and +10 HP per level;
- **health** (`S.st.health`) → the master's HP at the start; **trust** and **compatibility** (`w.fit`) → the servant's obedience.

After the battle: the servant's HP and mana, the Command Seals spent, and the master's wounds (health) are written back. A master who
falls in the battle dies (`die`, the usual death path, which also leaves the shared clock).
Tests: `m4/battle.js` 02b (card → setup, clamping) · `m4/pvp.js` counts mage / martial cards and checks that a fallen master is dead.

## C4 — group battles (`coop/c4-group-battles`)
- **Raid allies.** A master whose raid target is already being raided that night joins that raid (at most two allies): the raiders are
  team `'1'`, the raided master team `'2'`. `world.pvp` entries get `al: [player ids]`. One battle per master per night still holds.
- **The final night is one battle** of every master of the roster, each on their own (the M4.2 bracket is gone). Masters without a servant
  show a `down` card and stay off the field. There is no retreat; a time-out goes to the side with the most servant HP still standing, and
  every master outside the winning side loses their servant.
- **Core**: sides may share a `team` (allies never strike each other, army buffs and field NPs reach allies); the battle ends when one team
  is left; `summary` carries each side's team and the winning team. Allies stand together on the field.
- **Server**: the cards' `with` list says who is in the meeting; the battle starts once all of them have a card; side ids `a`–`g` follow
  the sorted player ids; fewer than two servants able to fight → no battle, the one still standing wins (`res.none`). Results carry
  `winners` and `team`.
- **Battle window**: with several enemies, a row of buttons picks the targeted enemy master; allies are listed under TARGET.

Tests: `core_test.js` +4 (allies never hit each other · 2-vs-1 · a 4-side free-for-all ends · team in the summary) · `m4/battle.js` 02c
(raid with an ally) and 02d (final battle, down card, no-fight win), 10 mutants · `m4/pvp.js` counts group battles and raids with allies.

## C5 — smarter servants (`coop/c5-smart-servants`)
- **Reading the enemy NP.** A servant sees an enemy Noble Phantasm charging at it (or a wide one) and answers with a defensive skill
  (evasion, defence, Battle Continuation, a shield, disengage). An NPC servant on `auto` steps away from its allies when an army NP is
  coming, so one blast does not take them all.
- **Skills at the right moment** (NPC sides): defence under a coming NP · recovery when hurt · mana when dry · buffs right before the
  own NP · debuffs on a close target · a dash to close a long gap. The own NP goes off more often on a bound or exposed target or with
  buffs up, less against an evasive or hidden one.
- **Targets by personality and lore** (when the master has not named a live target): a lore rival first (Karna ↔ Arjuna, Gilgamesh →
  Emiya / Enkidu / Artoria, Lancelot and Mordred → Artoria, Achilles ↔ Hector, …) · ambition → the weakest foe · honour → the strongest
  · loyalty → whoever is closest to the master.
- **Initiative.** A player's servant left on `auto` with trust ≥ 60 guards itself on its own (defensive and recovery skills only); the
  battle window shows it.
- **Trust follows the orders.** Good calls raise it: the right reaction in a window (defend, or dodge with high agility), retreat when
  badly hurt, the NP on a bound or exposed foe, a guard against a coming NP. Bad calls lower it: a flood of orders, fleeing a fight
  that is being won (twice as much for an honourable servant), an order to strike the enemy master given to an honourable or merciful
  servant. Trust feeds obedience; the battle result carries it and the war keeps it (`w.trust`).

Tests: `core_test.js` +7 (lore prey · reaction raises trust · cowardly retreat lowers it · order flood · initiative only with trust
· trust in the summary · determinism) · `m4/battle.js` 04 (the result carries trust) · `m4/pvp.js` checks the engine keeps the
battle's trust. Quick mode runs 6 pvp rooms (smarter servants end more raids, so 4 rooms often had no final night).

## C6 — lore matchups (`coop/c6-lore-matchups`)
- **Rivals** (Karna ↔ Arjuna, Achilles ↔ Hector, Artoria ↔ Mordred / Lancelot / Kojirou, Emiya ↔ Gilgamesh, Cú Chulainn ↔ Emiya / Scáthach,
  Siegfried ↔ Mordred, Gilles / Jeanne Alter ↔ Jeanne, Ushiwakamaru ↔ Tamamo): they recognise each other when the battle opens and hit each
  other 15% harder. When one releases its Noble Phantasm while the other is charging its own at it, the two **collide**: both go off and
  each loses half its force.
- **Unlimited Blade Works vs the Gate of Babylon**: inside the Reality Marble the Gate's shots lose 65% of their force (the blades meet
  them in the air) and the Reality Marble's rain of swords hits Gilgamesh 30% harder. Ea (a world-class NP that dispels) tears the
  Reality Marble apart.
- **Rho Aias**: Emiya (or EMIYA Alter) answering a beam, piercing, multi-hit or charging NP with *defend* raises the seven-petalled
  shield once per battle (the hit is cut to a fifth instead of a half).
- **Avalon**: Artoria summoned with her own relic (the sheath fragment) blocks one Noble Phantasm completely when her master answers
  with *defend*. The card carries `relic: 1` when the summon used the servant's own relic; the server passes it to the battle.

Tests: `core_test.js` +6 (rivals meet · UBW blunts the Gate · NP clash · Rho Aias · Avalon with / without the relic) · `m4/battle.js` 02b
(the relic flag).

## C7 — environment (`coop/c7-environment`)
- **Terrain** (`setup.env.terrain`, chosen by the server): a chance meeting happens in a `street`, `park`, `forest` or by the `river`
  (from the battle seed); a raid at the raided master's `hideout`; the final night on the Greater Grail's ground (`grail`).
  - park: ranged shots +4% to hit · forest: −8% · river: riders run 15% faster · grail: every servant regains mana.
- **Caster workshop**: a Caster defending its own hideout fights inside its workshop (`env.workshop` = its side) — +15% defence, +10%
  attack, fast mana regeneration, and the intruders slow down while it stands.
- **Day and night**: battles between players happen at night; `setup.day` (sun-blessed servants stronger, secrecy breaks twice as hard)
  is ready for daytime fights.
- **Secrecy of magecraft**: a wide Noble Phantasm (army / fort / world class) released in a city street has witnesses. The battle
  result carries `breach` per side; the engine raises what the other masters know about that servant (`kAdd('S', …)`) and logs it.
- The battle window names the battlefield (terrain, time, civilians, whose workshop).

Tests: `core_test.js` +7 (default and unknown terrain · workshop · forest vs park · secrecy in the street, none in the forest · grail
mana) · `m4/battle.js` (meeting terrain, raid hideout, final grail).

## C9 — balance (`coop/c9-balance`)
- `node dev/combat/balance.js [opponents]` plays every servant against opponents spread over the roster (NPC against NPC, full health,
  the same master) and prints the win-rate table; `--md` writes [`dev/combat/BALANCE.md`](../combat/BALANCE.md).
- Untuned, the spread was wide: Heracles 100%, Arash 2%, a standard deviation of 26 points; Casters averaged 24%, Avengers 80%.
- Each servant now has a power factor (`BAL` in `public/combat/kits.js`, health and attack). `node dev/combat/tune.js [rounds]
  [opponents]` tunes them: each servant's target is its untuned win rate pulled 65% of the way toward 50%, so the legends keep their
  order (Heracles still first, Andersen near the bottom) while no one is hopeless. After tuning (100 opponents): 21%–77%, standard
  deviation 10.5 points; classes between 40% (Caster) and 59% (Avenger).
- `run_all.js` keeps it that way: the balance gate fails when the spread goes above 14 points.

## C8 — visuals (`coop/c8-visuals`)
- **Sprites on the battlefield.** The battle window (`public/combat/`, also the live co-op window) draws each servant from its sprite
  sheet: the 44 hand-made sheets (`assets/sprites/manifest.json`, untouched) and 91 generated sheets for everyone else
  (`assets/sprites/gen/`, own `manifest.json`). `public/combat/sprites.js` reads both manifests and plays the actions — idle · attack ·
  hit · dodge · guard · ultimate · down (a fallen servant stays lying on the field). The portrait stays as a fallback.
- **Generated sheets** (`dev/combat/gen_sprites.py`): each servant's FGO battle sprite (found by `dev/combat/fgo_find.py`) scaled whole to
  the hand-made sprites' height (natural proportions — an enlarged chibi head looked wrong), 2px blocks, a 26-colour palette, hard
  alpha, a dark outline, facing right. 7 cells: idle · attack ×3 (wind-up, strike with a slash, follow-through) · hit · guard (with a
  ward) · down. Two servants not in FGO (Hassan of the Shadow Peak, the Nameless Assassin) are drawn from their portrait on a hooded
  cloak. Per-servant fixes (head box, a semi-transparent aura) are in `dev/combat/sprite_overrides.json`.
- **Noble Phantasm cut-in.** When a servant starts its Noble Phantasm a band sweeps across the top of the screen: its portrait, the
  line it says before the release (25 servants have one), then the true name, rank and class. It shows above the reaction window.

## C10 — Noble Phantasm clash (`coop/c10-np-clash`)
- **The answer.** In the reaction window, "Cut it off" is replaced by **Noble Phantasm**: the servant answers the enemy Noble Phantasm
  with its own. The button is greyed out, with the reason, when it cannot (not ready · not enough mana · its Noble Phantasm cannot strike
  back, e.g. a shield or a heal · stunned). If the answer turns impossible by the time of the release, the servant braces instead.
- **Who wins.** At the release the two collide. Power = rank × scale × attack (with buffs) × wounds × mana stat × NP buffs (× 1.3 under
  a Command Seal), ±10% luck. Scale: Anti-World 1.5 · Anti-Fortress 1.3 · Anti-Army 1.15 · Anti-Unit 1.
  - **Lore pairs** (the C6 rivals, and Excalibur against Enuma Elish) ignore scale and meet as equals. Unlimited Blade Works may answer
    the Gate (×1.3 against Gilgamesh); Ea tears a Reality Marble (×1.4).
  - Within 6% → **even**: both burn out, both servants take 8% of their HP as backlash.
  - Otherwise the winner's Noble Phantasm lands at 30–100% of its force (the closer the clash, the weaker); the loser's never lands.
- **The AI** answers on its own (an AI servant, or a player who does not choose) when its Noble Phantasm is clearly the stronger one.
- **Screen.** The answer gets its own cut-in ("The answer · rank · scale"); the log says which one broke through.
- **Balance** re-tuned for the answers (`dev/combat/tune.js 8 80`): win-rate spread sd 12.9 → about 10 points (`dev/combat/BALANCE.md`, 100 opponents: 10.5).
- **Lane edges.** A servant pushed to the edge of the battlefield used to be drawn half outside the lane; positions now map inside a margin, so every servant stays fully on screen.
- **Back to the night.** In a live battle the top bar has no buttons, so after "View the field" a player could not leave the finished battle. A "Back to the night" button now stays in the top bar once the result box is closed.
- **Pre-war catalyst per player.** The original game forces an antique-auction catalyst event one year before the war (masters and the wealthy), so in co-op every player saw the same scene. In co-op that year now draws, with the player's own seed, from the auction and the other catalyst scenes the player qualifies for (flea market, museum storage, excavation, a parcel, an inheritance …), and no catalyst is offered for a class another player already holds. Single-player is unchanged. Check: `node dev/coop/m3/relic_variety.js` (old engine: 20 of 20 the same auction, 5 catalysts for taken classes; now 7 scenes, none for a taken class).
- Tests: `dev/combat/core_test.js` (+9: lore clash, UBW against the Gate, not ready, scale, wounds, the three outcomes, the AI's answer).

## C11 — NPC battles in the battle window (built, switched off)
- In co-op an ordinary NPC pair (no special scenario, a master still behind it) can be fought in the battle window: the engine holds the setup
  (`S.war.npcBt`, cw.wait `npcbt`), the page runs the combat core by itself (`CombatArena.solo`), the result comes back through `Sim.coopNpcResult`
  and goes into the original battle end (defeatNpc · myHeroDown · endBattle). If the window cannot run it, the original battle is fought.
- **Off** (`coopNpcBattle: false` in `public/coop/bridge.js`): with the real-time combat the players were overrun (4 rooms × 3 players: dead 1 → 4,
  survivors 4 → 0). It goes on with the turn-based combat that replaces the real-time one. Check: `node dev/coop/m4/war.js public/index.html 4 3 --npc-rt`.

## M5 — shared post-war life (`coop/m5-epilogue`)
After the war the surviving masters live on together, one shared year at a time. Plan: [`M5_BLUEPRINT.md`](M5_BLUEPRINT.md). Protocol: `src/coop/PROTOCOL.md` → "Shared post-war life (M5)".

- **Engine** (`<script id="sim">`, block "co-op M5", all behind `S.epi.cx`; single-player never sets it — golden tests unchanged):
  hold at the start of the epilogue until the room opens it · year barrier in `passYears` (`H.coopGate('year', n)`) · a report per finished year (`H.coopSend('epi_report')`) ·
  mana contract for a master who lost the Grail with a living servant (a Grail winner's servant goes as in single-player) (upkeep, fading, bonds without wedding or children) · player meetings with a joint choice · 60-year cap, then `finalYears()` as before ·
  `Sim.coopEpi()` (the clock view for the panel). One-line hooks outside the block: `gone()`, `relHome()`, the API line.
- **Server** (`src/coop/epi.js`, one dispatch line and three `epiAfter` calls in `room.js`): `epi_ready` · `epi_report` (the clock) · `epi_choice` · `epi_cfg` · `epi_sync`; meetings rolled by the room.
- **Client**: `public/coop/epi-core.js` (engine hooks, outbox in the tab, filling an absent partner) · `lobby-core.js` (`epi_*` messages, `epiReady` · `epiReport` · `epiChoice` · `epiCfg` · `epiSync`) · `bridge.js` (epilogue panel, host speed and decision time, auto-pick).

Answers to the blueprint's open questions:
1. Upkeep (medium): need mana ≥ 20 + 1 per kept year; a short year costs 6 health; the 2nd short year makes the servant fade. In the tests a normal master keeps the servant for about 30–45 years.
2. Meetings: 4 kinds (old rival · familiar face · two who remember · a favour), 30% per pair a year, at most one per player a year.
3. A mana-kept servant is never incarnated later (default).
4. Dead players spectate (panel only).
5. 60 years on the shared clock, then the rest of the life is summarised alone.

Tests:

| command | what |
|---|---|
| `node dev/coop/m5/epi.js [html] [rooms] [players]` | real engines: life → war → epilogue on a fake room: no one stuck · no year past the room · war dead never on the clock, the dead leave it · mana-kept servants only get allow-listed bond events (no wedding · child) · upkeep fades a servant (one player kept at 0 mana) · both sides of a meeting see the same two choices · a snapshot at a year gate loads back identical |
| `node dev/coop/m5/server.js` (`--selftest`) | room server epilogue phase, 10 tests (12 mutants) |
| `node dev/coop/m21/run_real.js` | + R18: the 7 engines of R17 live on together on real workerd (epi-core outboxes, meetings) until everyone has died |
| `node dev/coop/run_all.js --selftest` | + 3 epilogue mutants (year gate · upkeep · mana-kept servant treated as one who stayed) |

Also tried in a browser with two tabs (`serve.js`): the full epilogue to "over", a player dead in the war left off the clock, and a page refresh in year 3 that loads back the same state and plays on. On Windows, if the checkout path is very long, wrangler cannot start `workerd.exe` (MAX_PATH): use a short path (e.g. a `git worktree`).
