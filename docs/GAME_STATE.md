# Holy Grail War · Co-op — where the game stands (2026-12-05)

This file gives a fast picture of the game as it is now and lists what is still to be done.
Read it first when you pick the work up in a new repository or session.
More detail lives in `dev/coop/README.md` (milestone by milestone), `dev/coop/TURN_COMBAT.md` (combat design), `src/coop/PROTOCOL.md` (room messages) and `dev/combat/*.md` (balance tables).

---

## 1. What the game is

The project is an unofficial fan game: a Holy Grail War life simulation. It is a fork of the single-player game "성배가 차는 밤", with **online co-op for up to 7 players** added on top.

- **Single player** (the original): you live a life from birth. Through school, work, relationships and magecraft, an invitation to the Holy Grail War may come. You summon a servant, fight the war, and live the epilogue after it. **It must stay unchanged:** every co-op path sits behind `w.cw` / `S.epi.cx` / co-op flags, and the golden tests guard it.
- **Co-op** (`/coop`): a room of up to 7 masters. Everyone lives their own life asynchronously. When all are READY, they fight **one shared war** together. After the war, they live **one shared epilogue**.

Branches: work goes to **`murat`**. `main` changes only when the user says so; it is currently behind murat. `asiltendonu` (formerly tunahan) and `emir` belong to friends: **never touch, rebase or delete them**. The `backup/*` branches are local safety copies.
The GitHub repo is **public**: never commit secrets, `.vs/` or `.claude/`. Never deploy, and never use the Cloudflare account. Local `wrangler dev` and a quick tunnel are fine.

## 2. Layout

| path | what |
|---|---|
| `public/index.html` | the whole game; the engine is `<script id="sim">` (life, war, epilogue, i18n dictionary, servant lines `RLU`, relationships) |
| `public/coop.html` + `public/coop/lobby.js`, `lobby-core.js` | co-op lobby (create/join room, seats, reconnect) and the WebSocket client state |
| `public/coop/bridge.js` | connects the engine to the room: hooks (`coopHost`, `coopGate`, `coopWorldFor`, `coopSend` …), the outbox, the war/players panel, the battle window, watching battles, NPC-bout replays |
| `public/coop/life-core.js`, `epi-core.js` | co-op life phase (class claims, READY) · shared epilogue client |
| `public/coop/romance.js` | co-op bond-scene lines for all 135 servants (English, in each servant's own voice) |
| `public/combat/turn.js` | **the turn-based combat core** (deterministic; spells, passives, class traits, bonds, AI) |
| `public/combat/tarena.js` + `combat/index.html` | the battle window (solo vs AI, live PvP, spectator, replay) |
| `public/combat/heroes.js`, `kits.js`, `core.js`, `arena.js`, `sprites.js` | servants, stats, 3 skills + NP per servant, sprites; old real-time core (kept for reference and tests) |
| `src/worker.js` | Cloudflare Worker: static files + `/api/coop/*` |
| `src/coop/room.js` | the room Durable Object (`CoopRoom`): seats, tokens, life phase, war clock, night board, server-side battles, host move |
| `src/coop/epi.js` | room server part of the shared epilogue |
| `src/coop/combat.gen.js` | `turn.js` bundled for the server — rebuild with `node dev/combat/build_server.js` (`--check` in tests) |
| `dev/coop/`, `dev/combat/` | tests, harnesses, balance tools, design notes |

## 3. Co-op flow (as built)

1. **Lobby.** A master creates a room (8-character code / invite link). Others join, up to 7. The host starts the lives. Everyone is born in the same city. A short "How a co-op game works" guide is in the lobby.
2. **Async life.** Each player plays their own life at their own speed. Each class can be claimed by only one master. Players who summon while offline get a clash warning. Pressing READY stops your time. The panel shows who is playing, in an event, in battle, or waiting.
3. **Shared war** (`w.cw`). The roster holds the humans plus NPC pairs for the free classes. Each night everyone posts an intent (raid / defend / scout …). The **host's page** computes the NPC night and the pairings and publishes the "world". The room opens day N+1 only when every master still in the war has reported night N. Battles between masters are decided on the room server. The final night ends in a bracket. Dead players and players whose war is over leave the clock.
4. **Battles** (C12, turn-based, FGO-like): see §4. You can watch other masters' battles live. Last night's NPC-vs-NPC fights can be replayed (reconstructed from a seed search; see §6).
5. **Bond scenes.** On war mornings, each servant has its own lines (`romance.js`, scenes in `cwBondDawn`):
   - "For you" / "Back to back" after the bond saved you in battle;
   - "Another servant" / "A worthy rival" after a fight with another servant;
   - "A quiet night" / "Night watch" by chance.
   Each scene happens once per war. The affection route appears only for servants that have a love route in the original.
6. **Shared epilogue** (M5). Survivors live on year by year on one clock, for at most 60 years:
   - a master who lost but kept a living servant keeps it by a mana contract;
   - meetings between players happen with joint choices.
7. **Connection.**
   - The client reconnects by itself (backoff) and resends what is in the outbox. The game page shows "reconnecting / cannot reach (click to retry) / opened in another tab".
   - **Host leaving:** if the host has been disconnected for 45 s while others are online, the room moves the host role to the connected player with the lowest seat (players still in the war come first). It broadcasts `host_changed`. The new host's page fetches the reports (`war_sync`), and if a night's world is missing, computes it itself.
   - **Hand over host:** the host can press "Make host" on any connected seat (`host_give`). Once the war has started the host may also leave; the role then goes to the next player (connected first, then still in the war, then lowest seat). In the lobby the host still cannot leave (`host_cannot_leave`); they can only close the room.
   - **Rejoin:** the lobby keeps your last 5 seats (3 days, `localStorage` `cupnight.coop.recent.v1`). After a closed tab, "Your recent rooms" → Rejoin returns you to the same seat.
8. **Spectator mode.** A master who is dead, or whose war is over, gets a spectator bar: with "Follow battles" on, every live battle opens by itself and closes 6 s after it ends.
9. **Away guard.** A master who lets the battle timer run out twice is marked away: the turn stops waiting for them and their servant acts alone, and everyone is told. This lasts until they choose again. After 3 decisions left to the timer, the next ones wait only 3 s.
10. **War summary.** When a master's war ends, a "War summary" panel (`#coopSum`, `coop/bridge.js`) is built from the war journal (`w.cw.hist`) each engine keeps from the worlds. It lists duels and results, falls, pacts, crisis stages, city news, the overseer's bounties, organisation moves, Spirit Origin records and ally days.
11. **Crises in co-op** (random, like single player). At war start the host rolls `crisisRoll` (Black Grail or Beast III/R, same odds as the original). The crisis state goes out in the host's world (`cx`) and comes back in each report (per-player fields kept; hp and boss damage merged: lowest hp, alive only if all agree, done/boss-down if any says so). Stage notices are English. When the crisis boss (Kiara or the Black Grail) is up, a one-time truce notice shows and all raid intents become scouting: all masters stand together against it.

## 3b. Co-op war systems (behind `w.cw`, added 2026-12-04/05)

The host draws shared things in `cwPair` and sends them in the world. Every engine applies them in `cwWorldIn`, and the host also applies them in `cwNightHost`. Personal things roll on each master's own engine at the start of a war day (`cwDayActs`).
- **Alliances** (`cwAllyPick`, `cwAlIn`). If two masters choose each other on the same night, they get a pact for 3 nights: no raids between them, and each learns the other's servant (intel 60).
  - A raid on an ally is a betrayal: no hiding, no holding ground, and the whole war hears of it.
  - Allies spend days together (`cwAllyDay`): dinner, a joint patrol, sparring, a shared secret. Both engines draw the same scene from a hash of the pact and the day, so no message is needed.
  - Servants from the same story have their own lines (`CW_DUO`; a shared `from` in heroes.js also counts).
  - "Share a base with your ally" is a day action.
- **Zones** (`CW_ZONE`, 7 zones). The night panel lists them under "Zones". A base is chosen as a day action and sent with the intent (`z`). The host tallies `zn`.
  - A base held alone gives mana, intel or a safe rest.
  - An NPC pair in the same zone halves the gift; a rival master takes it away; an ally there raises it (×1.3).
  - On the host: a raid on a master in their base may be noticed (they hold their ground). Rivals sharing a zone may run into each other.
- **Day actions:** Train together, Buy supplies, Listen for rumours, Choose / Move your base, Walk the city together, Cook for your servant, Study magecraft.
  - They sit in one "A day in the city" submenu (`cwDaySub`); its inner menus end the day with `cwDayFin` and go back with `CW_DBACK` (never `BACK`, which is the night menu).
- **Alliance offers** show as a highlighted line and a co-op panel note (`H.coopToast`). The next night menu starts with "Accept X's alliance". Answering last night's offer seals the pact at once.
- **Magic research** (`CW_RES`, `w.cwRes`). A study day costs wealth 2 and servant mana 5. It moves a project forward, faster when the master's arts suit it.
  - New battle spells: Snare Circle (trap), Fortress Field (barrier), Mana Transfer Rite (servant boost), Scrying Circle (detection).
  - New passives: Layered Wards (defence), Circuit Discipline (mana efficiency).
  - Each goes up to level 3. A master can also refine a known spell (+1 level, at most 4).
  - They enter the battle card in `pvpMaster`.
- **World events.** Shared events are rolled by the host (`CW_EV`, `ev`, 1–3 nights):
  - storm: no chance meetings, hiding works better;
  - flaring ley lines: more mana;
  - the winter festival: raids count as fighting in public;
  - blackout: hiding always works, no base warning;
  - blood-red moon: servants heal.

  Personal events (`CW_PEV`): a note with intel, a mana gem, being followed, a kind moment, rain, money.
- **Church overseer** (`cwOvHost` / `cwOvIn`, world `ov`). The violations are:
  - fighting in public: a raid during the festival, or on a master based in the centre or residential streets;
  - hunting a master who lost their servant: a co-op choice in that scene;
  - harming civilians: the original `w.civ`.

  Masters send their counters with the intent (`v`). The first strike is a warning; after that comes a bounty. Everyone learns where that master is (intel 60). Whoever beats that servant gets a Command Seal back, or money. A bounty ends after 4 nights or when the servant is beaten.
- **Secret organisations** (`CW_ORG`, world `org`):
  - Clock Tower observer: intel on one master sold to all;
  - Burial Agency: hunts whoever has a bounty;
  - Atlas predictions: intel for all;
  - mage hunters paid to strike a master: a rest-zone base repels them.

  Personal offers (`CW_ORGP`) appear as a day action while they stand: a research grant, favours for information, a paid prediction, guards for the base.
- **Spirit Origin records** (`w.cwSO`):
  - the Dream: a night with high trust; gives +6 compatibility;
  - the Place: walking the zone that echoes the servant's legend (`CW_SOZ` on the heroes.js `from`); gives +3 servant mana every night;
  - the Bond: relationship stage 2 or trust 78+; gives +3 servant health every night.
- **Daily life** (`cwLifeEv`, `cwCook`). Random home scenes on war days (30% a day): the room, a hobby by class, the festival, a birthday, a shared dream, rain, a stray cat, stars, TV, laundry, a photo, a cold, the market, the park, a shrine (`CW_LIFE_L` lines by speech register, `CW_LIFE_T`).
  - Romance (servant on the love track, `relOf().track==='love'`): a shared umbrella, asleep on your shoulder, hands in the crowd, a kitchen dance; from stage 2 a night on the roof and a letter. They raise trust and `relGain`.
  - Cooking uses each famous servant's own tastes (`CW_TASTE`).
  - Life before the war has co-op events (`cx_l_*`, 18): cooking, the room, a hobby, the festival, a birthday, a dream, a café job, a stray cat, first snow, a letter, a lost wallet, a blackout, a street magician, a lost child, karaoke, fishing, the flu, moving house.
  - The epilogue has dinner at home, a room of your own, the winter festival, a birthday, and a dream of the war.
- **Lobby:** the host can turn crises off (`#cxSel`, `coopNoCrisis`).
- **City news column** (UI, `cnOn`/`cnAdd`): on screens ≥ 1480 px, co-op 'notice' lines during the war and battle news (`cwWatch`, kind 'news') go to a "City news" column left of the board instead of the life record. Narrower screens keep them in the record. The life record dialog still shows everything.
- **NPC battles in a crisis war** go to the turn arena too (`npcRT`); only the crisis's own fights (units, boss, descent, the Nun, `ctx.cx*`) and masterless servants keep the original battle.

## 3c. Co-op-only content (behind `S.coop`)

- **Arts events** (`CX_ART`, 20 events: Clock Tower, fire, runes, jewels, Atlas, Origin, Executor, king, crow familiar, stars, Bajiquan, puppets, lead, the road, healing, plus 5 follow-ups). About 2 per life, 18% a year, each once.
- **5 new dispositions:** Ideal of Justice, Way of the King, Devotion, Wanderlust, Awakened Origin (in `AFFN`/`AFFL`, `fitScore`, `ART_AFF`). The disposition panel shows them (`afKeys`, English `AF_N`/`AF_TIP`).
- **5 new lineages** (`ARTS` time · gravity · imag · projection · spirit; `ART_CHAIN` entries with `req:()=>!!S.coop`, max stage 3). Combat spells via `ART_SP`: Time Alter (`accel`), Gravity Press, Shadow Veil (`shade`), Trace On (`trace`, Projection), Spirit Call (`wisp`).
- **War mornings** (`cxBondMore`): "Tending wounds", "A warm meal", "When it is over" (stage ≥ 2, adults only).
- **Under-18 masters:** no romance. The servant acts as guardian and mentor ("Night guard", "A lesson"). Romance can open only after adulthood (`cx_adult` epilogue scene, from the original `minor` gate).
- **Epilogue** (`CX_EP` pushed into `EP_REL`): a trip together, growing old together (60+), the adult scene, family scenes with the child (first word, school, the legend, grown up), war memories (old comrades, an old ally, a late apology, the broken pact), and daily life (see 3b).

## 4. Combat (turn core, `public/combat/turn.js`)

- Each turn, both sides choose **at the same time**:
  - one command: Quick / Arts / Buster (each beats one card and loses to one), Guard, Advance / Retreat / Escape, or the Noble Phantasm when the gauge is full;
  - plus one of the servant's 3 skills;
  - plus one master action: magecraft, a Command Seal, or **Talk**.
- **Talk / truce** (`talkChance`, `truceEnd`): two-side battles only, never with `noEscape`; then 3 turns of cooldown.
  - Against an NPC pair it works by chance, 5–60%. The chance comes from servant trust, the bond stage, the HP difference and knowing the true name. A Berserker never listens.
  - Against a master it is an offer (`st.offer`). Next turn only, the other side can pick "Accept the truce". The summary and the server result carry `truce`.
- **NPC flight:** a non-human side that is losing (HP < 22%, or < 40% and 30 points behind) retreats to far range, then escapes. Near the end its master may spend the escape Command Seal. This never applies to a Berserker, a player's servant or a `noEscape` battle. A finishing NP still comes first.
- **Damage:** `DMG = 0.75` (a quarter lower than the original numbers).
- Co-op turns last 15 s by default (the host can set the timer). A turn ends early once everyone has chosen. The battle lasts at most 12 turns.
- **Intel 0–100** about the enemy servant decides the reaction window against its NP:
  - nothing known: no window;
  - class known: Block / Dodge;
  - true name known: also answer with your own NP (NP clash: scale and lore pairs).
  - Buster can leak intel. Releasing an NP reveals the true name.
- **Class traits:** Caster magecraft strikes; Assassin evasion and crits; Rider speed; Ruler defence; Berserker ×1.2 dealt / ×1.4 taken, plus a class action per class.
- **Noble Phantasms** (2026-12-05):
  - every NP type has its own side effect: beam, pierce and multi strip buffs; aoe burns; charge tramples; guard wards; heal charges gauges; buff cleanses;
  - famous NPs have lore effects (`NP_LORE`: Gáe Bolg, Excalibur, Bellerophon, Nine Lives, Enuma Elish, …);
  - `npInfo` explains each NP on the button and on the foe card.
- **Reality Marbles** (`MARBLE`: UBW, UBW Alter, Ionioi Hetairoi, Aestus Domus Aurea, Ramesseum Tentyris, Chaos Labyrinthos, Kur Kigal Irkalla) change the battlefield's rules for 3 turns. A foe's Anti-World NP breaks one at once; any other enemy NP shortens it by a turn.
- **Master magecraft:** 20+ spells learned in the life (Gandr, Jewel Barrage, Rune Ward, Reinforcement, Bounded Field, Healing, Suggestion, Curse, Familiar Scout, Puppet Decoy, Foresight, Mystic Eyes, Charm Gaze …) and passives (Bajiquan, Executor arts, Regeneration …). An NPC master casts 2–3 spells by its power.
- **Bond in battle:**
  - love ("For you") saves the servant from a lethal hit once, only if it was above 30% HP;
  - friendship ("Back to back") gives a joint strike.
- **Battle window:**
  - a "✓ CHOSEN" badge and a banner when the other master has chosen;
  - per card: "beats X · loses to Y";
  - a read-out of the foe's cards so far and its last card, with a win/lose hint;
  - the foe's spell this turn shown big;
  - a phone layout (≤ 560 px);
  - spectator and replay modes;
  - a short first-battle guide (once, then via the "?" button);
  - hints "Lancers lean to Quick." / "X favours Arts." once class / name is known.
- **AI card habits:** each class leans to a card (`HABIT`), each servant has a favourite card, and it likes to repeat its last card. This makes intel useful.
- **Balance status:**
  - servants: spread sd 4.8 after the NP revamp (lowest 40%, highest 62%; `dev/combat/TURN_BALANCE.md`). Takeda Shingen was set by hand: the tuner swung him between 32% and 80%;
  - after DMG 0.75: sd 4.7, lowest 38% (Frankenstein), highest 63% (Caligula);
  - spells with real 5-spell masters: about 45.8–54.2% (`dev/combat/spell_balance.js`, 800 battles each). The research spells and the new lineage spells are within 6 points.

## 5. How to run and test

```
start-coop-server.bat             # double-click: server + Quick Tunnel, prints the link for friends
node dev/coop/serve.js            # game + room server on local wrangler dev → http://127.0.0.1:8787/coop  (--lan for other PCs)
node dev/coop/run_all.js          # everything engine-side: golden (single player unchanged), saves, resume, co-op engines, combat, balance
node dev/coop/run_all.js --selftest
node dev/coop/m3/server.js        # room server: life phase           (--selftest: mutants)
node dev/coop/m4/server.js        # room server: shared war + host move (--selftest)
node dev/coop/m4/tbattle.js       # server turn battles
node dev/coop/m4/battle.js        # C2 battle server
node dev/coop/m4/watch.js         # battle news / watching
node dev/coop/m4/bond.js          # bond scenes + line table
node dev/coop/m5/server.js        # epilogue server
WRANGLER_SEND_METRICS=false node dev/coop/m21/run_real.js   # real workerd: 7 engines live, war, battles, epilogue
node dev/combat/turn_test.js · turn_balance.js · spell_balance.js 800
node dev/combat/build_server.js   # after any change to public/combat/turn.js
```
Node 22.12+ is needed for wrangler. `dev/coop/node22.js` finds one. On Windows, keep the checkout path short (MAX_PATH).

## 6. Known limits and what comes next

**Not verified yet**
- No real multi-person playtest: two humans on two machines through a whole war. Two-tab browser tests and 7-engine automated runs pass.
- Host move during the war is covered by server tests and the engine takeover code. It has not been tried live with a host closing the tab mid-night.
- Co-op crises: Black Grail (to stage 3) and Beast III/R (to stage 2) are shared and tested in `m4/war.js --crisis=…`. Kiara's final stage and the truce path were not reached in tests.
- Epilogue family scenes are tested by `m5/epi.js 4 3 --family`, which sets survivors up as married with a newborn. Crisis bosses and the truce are tested by `m4/pvp.js 3 3 --boss=beast|black`.
- The new war systems (zones, research, events, overseer, organisations, Spirit Origin, daily life, ally days) are exercised by `m4/pvp.js`. Its drivers pick the new day actions and it checks each system came up. They were not tried by hand in the browser.
- A non-host page may move a crisis one step locally before the host's world arrives; the host's world then overrides it.

**Known gaps**
- NPC-vs-NPC fight replays are *reconstructions*. The original night uses the old `npcDuel`, and the replay searches turn-core seeds for a fight with the same winner. Draws are often not found (about 122/180 cases match).
- Suggestion stays the weakest spell against the AI, because the AI picks cards almost at random anyway. It should be re-checked with human players.
- While the host role changes, a page that already has the server's world but has not received it yet may compute a second world. The server keeps the first one (first-world-wins), but that page may show its own night once.
- `main` does not have the murat work yet. It needs a merge when the user approves.

**Ideas / next steps**
- A live playtest with friends (quick tunnel or `serve.js --lan`), then tune the turn timer, the spell balance and the bond strength from real games.
- Record real NPC fights through the turn core, so replays are exact instead of reconstructed.
- Tune the new systems from real games: zone gifts, research speed, overseer strictness, event odds.
- Translations: co-op text is English only by rule. The original Korean text and the i18n dictionary stay untouched. Measured: about 98% of co-op war strings pass through `tr()`; the misses are only split chips.

## 7. Rules for whoever continues

- **Text:**
  - all new in-game and dev text is **English only**;
  - the original Korean text and the dictionary are never edited;
  - servant names go through the game's dictionary.
- **Single player:** keep it identical. Golden tests in `run_all.js` must stay green.
- **Combat:** after editing `turn.js`, run `build_server.js`, `turn_test.js`, `turn_balance.js` and `spell_balance.js`.
- **Commits:** end commit messages with the co-author line the project uses. Push to `murat`. Never push the friends' branches.
