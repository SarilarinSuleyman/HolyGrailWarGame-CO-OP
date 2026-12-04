# co-op room protocol — version 1 (M2, life phase M3, shared war M4.1, live battles M4.2, shared post-war life M5)

The M2 protocol covers rooms only. It handles creating and joining rooms, seats, connection status, reconnecting, leaving and closing.
Gameplay is not included yet: no event decisions, simulation pausing, decision queues, battles or state sync. Those come in M3/M4.

## Architecture

- One room is one Durable Object (`CoopRoom`, binding `COOP_ROOM`, in `src/coop/room.js`). Its SQLite-backed storage is accessed through the KV API.
- The Worker (`src/worker.js`) sends only paths under `/api/coop/` to `coopRoute()`. Every other `/api/*` route keeps its existing behavior.
- The DO is addressed with `idFromName(rid)`, where `rid = base64url(SHA-256("coop-room:" + CODE))`.
  - The WebSocket URL carries the room id, never the room code.
  - Room ids that don't exist write nothing to storage.
- WebSockets use the Hibernation API: `state.acceptWebSocket`, `webSocketMessage`, `webSocketClose` and `webSocketError`.
  - Per-socket state lives in `serializeAttachment`, so a DO can sleep between messages without losing who is who.
- D1 is not used. The existing `env.RL` rate limiter is reused, with new keys `coop_create`, `coop_join` and `coop_ws`.
- The server is the only source of truth for membership, seats, host status and connection status.
  - The client never sends a player ID, seat or host flag. Any such field is rejected as `unknown_field`.
  - Connection status is computed from live sockets each time it is reported, never read from storage.

### Persisted state (storage key `room`)

```
{ v, rid, code, status: 'open'|'closed', created, touched, closedAt, closeReason, hostId, seq,
  players: { [playerId]: { seat, name, th /* SHA-256 of token */, joined, lastSeen, ever } } }
```

Raw tokens are never stored. `seq` is a room-wide event counter. It is persisted, so it keeps increasing across restarts.

## HTTP

Every coop route returns 503 `coop_disabled` if the `COOP_ROOM` binding is missing. If a request carries an `Origin` header, it must match the request host; otherwise the server returns 403 `bad_origin`.

Request bodies must be JSON with `v: 1`, at most 1 KB. Unknown fields are rejected.

Names are 1–20 characters, drawn from the same character set as the existing name rules. They also pass the existing `badName` word filter.

| Route | Body | Success | Errors |
|---|---|---|---|
| `POST /api/coop/rooms` | `{v:1, name}` | 201 `room_created` | 400 `bad_request`/`bad_version`/`unknown_field`/`bad_name`, 413 `too_big`, 429 `slow_down`, 503 `busy` |
| `POST /api/coop/rooms/join` | `{v:1, code, name}` | 200 `joined` | 400 `bad_code`/…, 404 `no_room`, 409 `room_full`, 410 `room_closed`, 429 |
| `GET /api/coop/ws?rid=…` | (upgrade: websocket) | 101 | 400 `bad_room`, 404 `no_room`, 410 `room_closed`, 426 `upgrade_required`, 429, 503 `busy` (more than 32 sockets in the room) |

Success body for both create and join:

```
{ ok:true, v:1, t:'room_created'|'joined', code, rid, playerId, seat, host, token, max:7, seq, room }
```

- The `token` appears only in this one response, sent to the player it belongs to. Keep it to reconnect.
- `code` is 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31^8 possibilities).
  - When joining, case, spaces and `-` are ignored.
- A new player gets the lowest free seat. The host is always seat 0.
- Every successful `join` creates a new player. Use the token to rejoin, not the code.

## WebSocket

The first message must be `hello`.

- Before `hello`, only `ping` is accepted. Anything else closes the socket with 4003.
- A malformed message before `hello` closes the socket with 4004.
- With no `hello` within 15 s, the server closes the socket with 4008.

### Client → server

Every message is a JSON text frame of at most 4096 characters, with `v: 1` and a type `t`.

The optional `id` field (`[A-Za-z0-9_-]{1,32}`) is echoed back as `re`. If an authenticated player resends an id that was already processed, the server replies `{t:'ack', re:id, dup:true}` instead of running it again. This uses the last 32 ids per player, kept in memory, so it is best effort; every M2 action is idempotent anyway.

| t | fields | who | effect |
|---|---|---|---|
| `hello` | `token` | not yet authenticated | authenticates and returns `welcome` |
| `ping` | | anyone | returns `pong` (the exact frame `{"v":1,"t":"ping"}` may be answered by the runtime auto-response without waking the DO) |
| `sync` | | member | returns `room_state` |
| `leave` | | member, not host | frees the seat, invalidates the token, broadcasts `player_left`, closes 4000 |
| `close` | | host only | closes the room, broadcasts `room_closed`, closes every socket with 4002 |

Rejections:
- Unknown fields, wrong types, other versions and unknown types each get an `error`.
- Five protocol errors on one socket close it with 4004.
- More than 40 messages in 10 s on one socket closes it with 4004 (`rate_limited`).
- Binary frames get `bad_message`.

### Server → client

Every message has the form `{ v:1, seq, t, … }`.

Broadcast events also carry `room`, a full snapshot, so a client never has to merge partial state:

```
room = { code, status, max:7, hostId, players: [ { playerId, seat, name, host, status: 'connected'|'disconnected'|'reserved' } ], closeReason? }
```

| t | when | to |
|---|---|---|
| `welcome` | after a valid `hello` | that socket: `{you:{playerId, seat, host}, room}` |
| `room_state` | reply to `sync` | that socket |
| `player_joined` | someone joined over HTTP and holds a reserved seat | all members |
| `player_connected` | a player's first connection | others |
| `player_reconnected` | a player who had connected before comes back | others |
| `player_disconnected` | a player's last socket closed (cleanly or not) | others |
| `host_changed` | the host stayed disconnected for 45 s while others are online; the role moves to the connected player with the lowest seat (players still in the war first). `{ playerId, from, reason: 'host_away', room }` | everyone |
| `player_left` | `reason: 'left'` (left) or `'expired'` (joined but never connected within 120 s) | all, including the leaver |
| `room_closed` | `reason: 'host_closed'` or `'host_absent'` (host never connected within 120 s) | all |
| `error` | `{code, re?}` | that socket |
| `pong` / `ack` | | that socket |

Error codes:
- **Message format:** `bad_json`, `bad_message`, `bad_version`, `unknown_type`, `unknown_field`, `bad_field`, `bad_id`, `too_big`, `rate_limited`
- **Authentication and membership:** `bad_token`, `not_authenticated`, `already_authenticated`, `not_member`
- **Permissions and room state:** `forbidden`, `host_cannot_leave`, `replaced`, `room_closed`, `auth_timeout`
- **Other:** `server`

WebSocket close codes:

| Code | Meaning |
|---|---|
| 4000 | left |
| 4001 | replaced by a newer connection with the same token |
| 4002 | room closed |
| 4003 | authentication failed |
| 4004 | protocol violation or rate limit |
| 4008 | authentication timeout |
| 4010 | no longer a member, or room deleted |

## Lifecycle

1. **Create.** The host receives a code and a token. Seat 0 is reserved for the host. If the host does not connect within 120 s, the room closes with `host_absent`.
2. **Join.** Up to 7 players in total; the 8th gets 409 `room_full`. A seat is `reserved` until its first connection. If no connection arrives within 120 s, the seat is freed (`player_left` with reason `expired`).
3. **Connect, disconnect, reconnect.**
   - A socket that closes, whether cleanly or with 1006, marks its player `disconnected`.
   - The seat and token are kept until the player leaves or the room is closed or deleted. There is no time limit while the room is open.
   - `hello` with the same token restores the same player ID, seat and host status, and the server broadcasts `player_reconnected`.
4. **Duplicate connections.** A second socket that sends `hello` with the same token wins.
   - The old socket gets `error replaced` and is closed with 4001.
   - Nobody else is told anything, because the player never left.
   - If several sockets authenticate at the same moment, exactly one stays open.
5. **Leave.** Only non-hosts can leave. The host cannot leave because there is no host migration; the host closes the room instead.
6. **Close.** The host closes the room. All tokens are invalidated, and new joins and sockets get 410.
   - The closed room is kept as a tombstone for 24 h and then deleted. After that, its code returns 404.
7. **Idle.** An open room with no connected player for 24 h is deleted.
8. **Restart.** A DO restart (eviction or deploy) drops every socket. The persisted room is unchanged, so clients reconnect with their tokens and everyone appears `disconnected` until they do. A hibernation wake keeps sockets and attachments as they were.

Timers run through one DO alarm, rescheduled after every change. The alarm covers the auth timeout, reserved-seat expiry, host absence, idle deletion and tombstone deletion.

## Life phase (M3)

Each player lives their own life locally, at their own speed (async), until the Holy Grail War invitation (co-op invitation age 16–30, no death and no refusing before it). The room only tracks progress, the summoned class and READY. The shared war is M4.

Room phase (`room.phase`, absent in the lobby): `life` → `war_ready`. Once a phase exists, `POST /api/coop/rooms/join` answers 409 `room_started`.

With a phase, the room snapshot also carries `phase` and `taken` (all claimed classes), and each player carries `life: { age, year, cls, ready }`. In the lobby the snapshot is exactly the M2 one.

Field types are checked per message: `s` string, `n` finite number, `o` plain object.

| t | fields | who | effect |
|---|---|---|---|
| `start_life` | | host, lobby only | drops seats that never connected (`player_left` reason `not_started`), gives every player a private random `seed`, sets `phase:'life'`, sends each socket `life_started` with its own `you.seed` and the room's shared `you.place` (one birthplace for everyone: the engine maps it to a city) |
| `life_progress` | `age:n`, `year:n` | member, `life` phase, not READY | stores and broadcasts `life_progress {playerId, age, year}`. Clients send at most once per second |
| `class_claim` | `cls:s`, `hero:s` | member, `life` phase | first claim wins. Reply `class_result {ok:true, cls}`, or `{ok:false, code:'class_taken', taken}` (classes held by others), or `{ok:false, code:'already_ready', cls}`. Before READY a claim may move to another free class. Others get `class_claimed {playerId, cls}` |
| `life_ready` | `entry:o` | member, `life` phase, with a claim | `entry.cls`/`entry.hero` must equal the claim (else `bad_entry`). The entry is whitelisted (see `cleanEntry` in room.js). Age freezes. Broadcast `player_ready {playerId, cls}`; reply `ack` |
| `kick` | `playerId:s` | host | removes a non-host player (their class becomes free). They get `error kicked` and close 4010; all get `player_left` reason `kicked` |
| `act` | `a:s` (`play` `event` `battle` `npc` `wait`; `npc` = a battle against an NPC pair) | member, any phase | what the player's page is doing now. Kept on the socket (gone when it closes); on a change broadcast `player_act {playerId, a}` and the room view shows `act` on that player's row, so the others see whom they are waiting for. Another value gets `bad_field`. The client sends it only on a change, at most every 1.5 s |

Classes (engine ids): `sword bow lance rider caster shadow berserk` plus the special `avenger judge moon ego`. Every class, special ones included, is unique per room.

When every player is READY (also after the last non-ready player leaves or is kicked) the room moves to `war_ready` and broadcasts `all_ready {npc}`, where `npc` lists the normal classes nobody took (M4 fills them with NPC pairs). After that `life_progress`/`class_claim`/`life_ready` get `wrong_phase`.

New error codes: `not_started`, `wrong_phase`, `already_started`, `bad_entry`, `bad_player`, `kicked`; HTTP `room_started`.

### How a summon gets a unique class (client side, `public/coop/life-core.js`)

The engine picks the servant inside one synchronous decision, so the page cannot ask the server in the middle of it. Instead, before applying a decision that could summon (age ≥ invitation age, no servant yet), the page replays it on a throwaway engine loaded from the current save point (dry run) with the current list of taken classes. If the dry run summons, the page sends `class_claim` and waits (a "summoning…" overlay). On `ok` it applies the real decision with the same taken list, which gives the same servant. On `class_taken` it repeats the dry run with the new list, and the engine picks another servant. If the server cannot be reached the decision is put off and shown again. Tests: `dev/coop/m3/life.js` (dry run = real; races with stale lists) and `dev/coop/m21/run_real.js` R16 (7 real lives on workerd).

## Shared war (M4.1)

Every player keeps playing their own engine (their decisions, their battles, the raids on them). The room is the clock and the post office; the host's page computes the shared world.

| message | fields | who | effect |
|---|---|---|---|
| `war_start` | `npcs:a` | host, at `war_ready` | the NPC pairs of this war (the host engine's pairs minus every player class; `i` unique, `cls` not held by a player, valid `hero`). The server adds `humans` (`pid`, character `name` from the READY entry, `cls`, `hero`), moves to phase `war`, day 1, and sends everyone `war_started {day, cfg, roster:{npcs, humans}}` |
| `war_report` | `day:n`, `report:o` | everyone | dawn report of night `day` (`1 … open day`): `{me:{alive,hp,dead,out,done,hero,seals}, pairs:{i:{changed fields}}}`. A second report of the same night is merged on top (a player who died after dawn). `me.done` = this player left the shared clock (dead · war over) → `war_out {playerId}` to everyone |
| `war_world` | `day:n`, `kind:'n'\|'f'`, `world:o` | host | the NPC pairs' night (`n`) or final night (`f`): `{pairs, humans, notices}` → relayed as `war_world {key:'<day>'\|'F<day>', world}` to the others |
| `war_cfg` | `speed:n`, `timer:n` | host | time speed (0.25–8) and decision time limit (5–120 s) → `war_cfg {cfg}` to everyone |
| `war_sync` | — | everyone | `war_state {day, cfg, done, roster, worlds, reports (host only)}`; the client sends it by itself after a (re)connect in phase `war` |

The clock: day N+1 opens when every player still in the room and not `done` has reported night N → `war_day {day}` to everyone; the host's copy also carries `reports {night: [{pid, report}]}` for the nights just closed, which the host engine merges into the NPC pairs before it plays the next night. Leaving or being kicked also moves the clock. The room view gets `war {day, done, cfg}`.

Limits: war messages may be up to 16 KB (others stay at 4 KB). Storage: the roster in `war:roster`, reports in `war:r:<day>`, worlds in `war:w:<key>`; only the last 3 days are kept.

Engine side (`public/index.html`, all behind `S.war.cw`, set only by `Sim.coopWarStart`): other humans are kept apart in `w.cw.humans`, so no NPC logic ever picks a human (human vs human battles are M4.2). Non-hosts wait for the host's world before their night goes on; when the host has left the war (`done`) a player plays the NPC night alone so nobody is stuck (host migration is M6). The special scenarios (Black Grail, Beast, King's Game), the Grail-site event and ghosts are off in a co-op war until M4.3.

## Live battles between players (M4.2)

The room stores and relays small values on a **night board** (intents · duel cards · results). Since C2 the fight itself is a real-time battle that the **room server runs** (see "Real-time battles (C2)" below); the engines only put their cards on the board and read the server's result.

| message | fields | who | effect |
|---|---|---|---|
| `war_put` | `day:n`, `slot:s`, `val:v` (string or object, ≤ 2 KB), `as:s` (`''` = my own slot) | everyone | stores `val` under `board[day][slot][player]`. **First write wins**: a second write gets `ack {dup:true, val:<stored>}`. Relayed as `war_put {day, slot, pid, val}` to the others. `war_state` gets `boards {day:{slot:{pid:val}}}` |

Slots: `i` (tonight's intent `{mode:'raid'\|'scout'\|'defend'\|'hide'\|'other'\|'out', target, alive}`), `c:<key>` (a duel card `{hero, hp, sm, seals, trust, fit, circ, mhp, magic:{spell:level 1–4}, body}` — hp · sm · mhp (the master's health) in %, `circ` the master's magic circuits 0–100, `magic` the master's magecraft as battle spells `{spell: level 1–4}` (at most 5; turn battles: `CombatTurn.SPELLS`), `pas` the arts that work by themselves `{agent\|anshou\|sword\|regen\|exorcism: 1–4}`, `body` martial arts 0–4; `kill` the master's mage-killer art `{k:'blackkey'\|'gun'\|'exorcism', lv:1–3}` (turn battles: the only way, besides an Assassin's "Strike the master", to hit the enemy master); `raid: 1` on a raid's cards (the turn battle then lasts `RAID_TURNS` = 15 turns instead of 12); the hero is ignored by the server — or `{down:1}`), `r:<key>` (C2: the battle result, written **only by the server** under the pseudo player `_`; pages get `bad_field`). Slot names `[A-Za-z0-9:._-]{1,40}`, at most 300 slots per night, kept with the last 3 days (`war:b:<day>`).

Filling an absent player's slot (`as` = their player id), so one player cannot hold the others up:
- `'down'` at once for a player already out of the war (`done`) or out of the room;
- `'auto'` only when the writer's own value in the same slot has waited longer than the decision time + 8 s. An `'auto'` card means the absent master's servant fights on its own (60% HP, 50 mana, 1 seal).

Flow:
1. **Intents.** Every engine still in the war puts its intent when its night reaches the NPC night. The host waits until every player still on the clock has one (`coopGate('intents')`).
2. **Pairing (host).** Raids on other masters first (a hiding target slips away 40% of the time, a defender gets the first-round bonus), then two scouts meet 35% of the time; one duel per master per night. The duels go into tonight's world: `world.pvp [{key:'<day>.<k>', d, a, b, seed, kind:'raid'\|'meet', atk, def}]`.
3. **The first world of a night wins** (`war_world` for a key that exists gets `ack {dup:true, world:<stored>}` and is not relayed), so a host page that replays the night gets the duels everybody already has.
4. **Duel.** Each side puts its card; the server runs the battle (C2) and puts the result in `r:<key>`. A servant that fell = the usual servant-loss path; a servant that retreated or a time-out = both live on. That night has no NPC raid or war event for the two masters.
5. **Final night.** Every master of the roster is in one bracket, in an order every engine computes alike from the roster and the day (no host needed). A master without a servant shows a `down` card; on the final night there is no retreat (`noEscape`) and a time-out goes to the side with more HP. The last master standing meets the last NPC pair.

## Real-time battles (C2)

C4: every engine's card (a `{down:1}` card too) carries `with` — the sorted player ids of the meeting (2–7) — and, for a raid with allies,
`team: {pid: '1'|'2'}`. When every player on that list has a card on the board, the room server starts a battle of the ones not `down`
(side ids `a`–`g` by the sorted list; a final-night key `F…` means no retreat). With fewer than two servants able to fight there is no
battle: `res = {win, winners, none:1}` at once. Results carry `winners` (the player ids of the winning team) and `team`.

When the cards of `c:<key>` are on the board, the room server starts a battle with the combat core
(`src/coop/combat.gen.js`, generated from `public/combat/` by `node dev/combat/build_server.js`). The server is the authority; the pages
run the same core in **lockstep** to show it.

| message | fields | who | effect |
|---|---|---|---|
| `bt_start` (server) | `key`, `day`, `a`, `b` (player ids, sorted → sides `'a'` · `'b'`), `setup` (core setup: seed, `noEscape` for final-night keys `F…`, sides with the roster's heroes and the cards' HP · mana · seals · trust), `t0`, `ms`, `now` | everyone | a battle begins; step *n* of the core happens at `t0 + n·ms` on the server clock (`ms` = 100, divided by `env.COOP_BT_FAST` in tests; `t0` = now + 3 s) |
| `bt_cmd` (client) | `key:s`, `cmd:o` (`k` ∈ order · skill · np · seal · spell · range · transfer · pump · react; string fields unit · tgt · order · skill · seal · spell · range · mode · choice, ≤ 32 chars) | the two masters of that battle | the server sets `cmd.side` from the sender, stamps it `n` = server step + 2 (never earlier than the last stamp), stores it, acks `{n}` and relays it |
| `bt_cmd` (server) | `key`, `n`, `cmd`, `now` | everyone | a page pushes `cmd` on its core after exactly `n` steps (a page that already passed step `n` replays the battle from the start) |
| `bt_start` (server, C12 turn mode — the default) | as above plus `mode:'turn'`, `inputs:[]`, `chosen:[]`, `dl` (deadline of the first turn: `t0` + 15 s; a turn resolves as soon as every side has chosen); each side of `setup` has `know` (what that master knows about every other servant, 0–100: from the card's `know {pid: n}`, else 45 = the class) | everyone | a turn battle begins (`env.COOP_BT_MODE='rt'` keeps the real-time battles above) |
| `bt_pick` (client) | `key:s`, `pick:o` (`cmd` · `tgt` · `at` · `skill` strings ≤ 32, `master {k:'spell'\|'seal'\|'kill', spell\|seal}`, `ab` true = the class ability, `alt` Alter Ego's second card) | a master of that battle, in the choose phase, after `t0`, once per turn | the turn core validates it (what this side may not do is dropped); kept hidden on the server until the turn resolves; ack · `bt_chosen` to everyone |
| `bt_cast` (client) | `key:s`, `spell:s`, `tgt:s` (an enemy side id, or `''`) | a master of that battle, in the choose phase, after `t0` | a spell cast at once (one a turn; mana, cooldown and once-a-battle checked by the core): it takes effect on the server's state, goes into the record as `[turn, 's', side, {spell, tgt}]` (before that turn's choices) and everyone gets `bt_cast {key, input, now}` · ack |
| `bt_react` (client) | `key:s`, `choice:s` (block · dodge · seal · np), `win:n` (the window's id) | a side in the open reaction window, one of its options, once | kept until the window closes; ack · `bt_chosen` |
| `bt_chosen` (server) | `key`, `side`, `now` | everyone | that side has chosen — never what |
| `bt_turn` (server) | `key`, `inputs [[turn, 'c'\|'r'\|'done', side\|window id, choice, window id?]]`, `dl`, `now` | everyone | every choice is in, or `dl` passed (the servants choose for the rest): the step resolved on the server; a page applies the same inputs to its turn core (`CombatTurn.replay` from the start gives the same state). `dl` = now + 6 s to watch + 30 s (turn) or 10 s (window) |
| `bt_end` (server) | `key`, `res {win: pid\|null, t, turns? (C12), timeout, none?, sides: {pid: {hp, sm, alive, gone, mhp, malive, seals, know?}}}` | everyone | the battle is over; the same `res` is put on the board as `r:<key>` (`war_put` with `pid:'_'`) |

- An `'auto'` card makes that side AI-controlled (`human:false`). An absent human side still fights: the servant follows its last order and picks its own reactions.
- The server keeps each battle in `war:bt:<key>` (`{day, key, a, b, setup, t0, ms, cmds:[[n, cmd]], end}`, at most 800 commands) and its core state only in memory; after a restart it is rebuilt by replay. An alarm every second while battles run checks for the end. `war_state` carries `bts` (with `now`), pruned with the old days.
- A hero the core does not know: no fight, `res.none = 1` at once.

## Shared post-war life (M5)

After the shared war the surviving masters live on together on a **year clock** the room keeps (`src/coop/epi.js`). Each engine still plays its own epilogue (its events, its decisions); the room only says which epilogue year is open, rolls the meetings between players and stores their choices.

Phases: `war` → `epi_ready` (every player is out of the war) → `epi` (every living player's engine reached the start of the epilogue) → `over` (nobody alive is left on the clock). Players who died in the war (`war_report` with `me.dead`) never join the clock and watch the panel.

| message | fields | who | effect |
|---|---|---|---|
| `epi_ready` | `entry:o` | a player out of the war (its last `war_report` with `done` reached the room) | `{name, age, year, hero, keep:'stay'\|'none', alive}`, bounded. Stored once (`ack`), `epi_in {playerId}` to everyone. When every player on the clock is ready: phase `epi`, year 1 → `epi_started {year:1, meets, cfg}` |
| `epi_report` | `year:n`, `report:{me}` | everyone on the clock | end of epilogue year `year` (`1 … open year`): `me {alive, dead, age, keep:'stay'\|'mana'\|'none', done}`. `me.done` = left the clock (died · passed the 60-year cap) → `epi_out {playerId}`. A report from a player already out is acked and ignored |
| `epi_choice` | `year:n`, `meet:n`, `i:n`, `as:s` (`''` = my own) | the two players of that meeting | my choice `0 … 3`. **First write wins** (`ack {dup:true, val}`). Relayed as `epi_choice {year, meet, pid, i}`. Filling the partner (`as` = their id) is only `-1` (= their default): at once when they are out of the room, dead or off the clock, otherwise only after my own choice has waited longer than the decision time + 8 s (`too_early`) |
| `epi_cfg` | `speed:n`, `timer:n` | the epilogue host | time speed (0.25–8) and decision time (5–120 s) → `epi_cfg {cfg}` |
| `epi_sync` | — | everyone (phases `epi_ready` · `epi` · `over`) | `epi_state {year, cfg, meets, ch, room}`; the client sends it by itself after a (re)connect |

- **The clock.** Year Y+1 opens when every player on the clock reported year Y → `epi_year {year, meets}`. Leaving or being kicked also moves it. The room keeps opening years up to 80; the engines leave the clock at 60 (open question 5) and summarise the rest of their life alone.
- **Meetings.** When a year opens the room shuffles every pair of living players and lets each pair meet with 30% chance, at most one meeting per player a year: `meets = [[pidA, pidB, kind]]`, kind ∈ `rivals` · `allies` · `servants` · `favour`. Both engines ask their player, and both compute the same outcome from the two choices (`-1` counts as the default, 0). The room rolls them (not the host's engine), so nobody's page has to stay open for the others.
- **The epilogue host** is the room's host while they are on the clock, else the lowest seat still on it.
- **Storage.** Everything in `room.epi` `{year, cfg, ready, got, done, info, meets, ch, cht}`; meetings and choices only for the last 3 years. The room view gets `epi {year, done, dead, cfg, host, info, ready}`.

Engine side (`public/index.html`, block "co-op M5", all behind `S.epi.cx`, set only in `startEpilogue` after a co-op war): a player whose war ended early waits at a hold; `passYears` never runs past the open year (years it could not pass wait in `cx.left`); each finished year is reported. A master who lost the Grail but kept a living servant may keep it on a **mana contract**: each kept year needs mana ≥ 20 + (year − 1); a short year costs 6 health, and the second short year makes the servant fade. A mana-kept servant has no body: only the reviewed bond events (no wedding, child, papers or name). Client: `public/coop/epi-core.js` (hooks, outbox, filling absent partners), panel in `public/coop/bridge.js`.

## Later (not implemented)

- **Host authority.** `hostId` is fixed for the life of the room, and every message is tied to a server-verified `playerId` and seat. A future host-authoritative simulation can route inputs by `playerId` and run on the host client or in this DO.
- **M4.3 · M6.** The special scenarios in co-op (M4.3) and host migration (M6) are new message types (`t`) on the same envelope: `v`, `seq`, `id`/`re`.
- **Versioning.** Clients and server share the version through `v`. A future version must either accept `v:1` or answer `bad_version`.

## Security notes and known limitations

- **Tokens.** Codes and tokens come from `crypto.getRandomValues`.
  - Tokens are 256-bit, stored only as SHA-256 hashes, and never sent to anyone except their owner.
  - Tokens are bearer secrets and are not rotated. Anyone holding a token can take that seat, and the newest socket wins. A client should keep its token in `sessionStorage` or `localStorage`, not in URLs.
- **Room codes.** The room code is a shareable invitation, not a secret credential. Anyone with the code can take a free seat until the room is full.
  - There is no kick and no password in M2.
  - Repeated joins consume seats until the 120 s reservation expires. This is limited by `env.RL` (20 per minute per IP per kind).
- **Rate limits per IP.** A LAN party behind one IP shares the 20-per-minute budget for creates, joins and socket opens.
- **Origin check.** The `Origin` check stops cross-site browser pages, not scripts that omit the header. Those scripts still need a valid token for everything beyond opening a socket.
- **No host migration.** If the host never returns, the room remains until it has been idle for 24 h.
- **Message-id dedupe.** Deduplication by message `id` is per player and kept in memory, so it resets when the DO hibernates or restarts.
- **Name filtering.** Names use the existing word filter only. Display names are not unique.
- **CSP.** The page's CSP `connect-src 'self'` allows same-origin `wss:` in current browsers. A client UI has not been built yet, so this has not been checked in a browser.

## Browser client (M2.1)

`public/coop/lobby-core.js` implements this protocol unchanged; M2.1 adds no message types or fields.

- **Session.** `{v, rid, code, token, name}` is stored in the tab's `sessionStorage`, under `cupnight.coop.session.v1`.
  - The token is never put in a URL, cookie, `localStorage`, UI state or log.
  - After a page refresh, the client reconnects with `hello`. When the tab closes, the session is gone.
- **Reconnects.** Retries back off at 1, 2, 4, 8 and 10 s. After 6 failures in a row the client stops and shows Retry / Forget.
  - Close codes 4000, 4002, 4003 and 4010 end the session and clear storage.
  - Close code 4001 (`replaced`) does not auto-reconnect. Otherwise two tabs holding the same token would keep taking the seat back from each other.
- **Keepalive.** While connected, the client sends `{"v":1,"t":"ping"}` every 25 s. The runtime auto-response answers it, so the DO does not wake.
- **Gap: why an upgrade failed.** A browser `WebSocket` cannot see the HTTP status of a rejected upgrade (404 `no_room`, 410 `room_closed`, 429). After a refresh into a room that was closed or deleted in the meantime, the client shows "cannot reach the server" after about 35 s instead of "room closed". A small authenticated status route would fix this. It is not added in M2.1.
