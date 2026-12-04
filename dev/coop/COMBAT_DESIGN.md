# Combat redesign — the user's design (2026-12-04) + technical notes

Status: **C1 — foundation built** (branch `coop/c1-combat-core`): a standalone test arena with the deterministic combat core,
lore kits for all 135 servants, the command panel, master distance and the reaction window. See
[`dev/combat/README.md`](../combat/README.md) for how to run it, how a battle unfolds and the next stages.
**C2 — in the co-op war** (branch `coop/c2-live-combat`): the room server runs every battle between players with this core and both
pages show it live; the M4.2 round duel is gone. The user decided: infrastructure first (M4.2), then combat.
**C3** life → battle and back · **C4** group battles (raid allies, the final night all together) · **C5** smarter servants (NP reading,
skills at the right moment, lore prey, trust that follows the orders) — see [`dev/coop/README.md`](README.md).

## 1. The user's design

### Hybrid combat: half real-time, half turn-based
Two layers:
- **Real-time layer:** servants move, attack, defend, keep their distance and clash on their own.
- **Command layer:** the master can give tactical commands at any time. In special situations the battle stops briefly and the masters get a choice.

Example: Saber meets Lancer → Saber closes in and attacks on its own → the master orders defence → Lancer charges a strong
attack and a special decision window opens → the master orders dodge or counter → the servant carries it out; the result
depends on the battle conditions. **The player is never asked to confirm each attack** — the battle must not become menus opening and closing.

### Master command panel (in the game's existing look)
| Command | Servant behaviour |
|---|---|
| Attack | attacks, raises pressure |
| Defend | takes a defensive stance |
| Position | changes distance / position |
| Skill | uses the chosen special skill |
| Noble Phantasm | uses the NP when conditions allow |
| Retreat | tries to get away |

Plus **target selection** (with three enemy servants, the master picks which one Saber attacks).

### Servant combat AI (the most important part)
The servant is not a puppet. On an attack order it judges distance, picks a suitable attack, watches the enemy's attacks,
defends or dodges when needed, considers its skills and prioritises the master's target.
- Every **class** has its own behaviour.
- Servants carry out orders according to the **relationship**, the servant's **alignment** and the **compatibility** with the master,
  and the master's competence. Not every servant reacts the same way to the same order, but this must **not** mean constant disobedience.
- Servants **answer orders in writing, in their own voice** (different per personality).

### Hybrid time
- **Normal time:** servants fight at normal speed, players can give commands, the battle does not stop.
- **Tactical decision:** the master opens the panel; the battle does not stop; the servant keeps its current behaviour until the command is chosen.
- **Special reaction window:** on an important attack or danger (e.g. the enemy charging a Noble Phantasm) a short decision time
  opens: `DANGER – Noble Phantasm · critical attack · 05.0 s`, with defend / dodge / counter / Command Spell.
  When the time ends the choices are applied; players who did not answer have their servants act on the AI.

Multiplayer rules: the window is tied to **the same battle event for everyone**; one player answering does **not** close the
others' window early. One player opening a menu must **not** stop the other six players' battles.

### Mana and the master–servant link
- Keeping the servant manifested costs mana. Normal attacks cost little, magical attacks and skills more, the NP a lot.
- If the master's mana capacity is not enough, the servant's performance drops.
- The master can manage mana transfer by hand: save up for a strong attack or keep the fight going.

### Command Spells
Three per master. Far stronger than normal commands. Their effect is interpreted per servant, in line with the Fate rules.
Spending them is a serious decision; spent ones do **not** come back on their own.

### Noble Phantasm
Flow: master orders the NP → servant checks mana and conditions → charge-up animation → enemies can notice it →
a defend / counter chance opens → the NP fires and applies its effect to the field.
NPs are not just damage: some create a zone, some restrict movement, some pierce defence; a Reality Marble changes the rules of the battle.

### The master is in danger too
Master HP and defence; the master can be targeted directly; the servant can protect the master; a wounded master
transfers mana and commands worse; a dead master endangers the servant's mana source. The magecraft branches learned
before the war can be used in battle: strengthen the own servant, weaken the enemy servant, target the enemy master.

### Multiplayer architecture
Every player's servant is run by its own AI; the whole battle happens in **one synchronised world** (A orders Saber to attack,
B orders Archer back, C charges Rider's NP — all at once on the same field). The **server** checks the real state, damage,
mana and results; clients only draw and send commands.

### First playable version
| Feature | v1 |
|---|---|
| Real-time movement | required |
| Automatic servant AI | required |
| Master command panel | required |
| Attack and defence | required |
| HP and mana | required |
| Special skills | required |
| Noble Phantasm | required |
| Command Spells | required |
| Servant personality AI | later |
| Hidden identity and analysis | later |
| Reality Marble zones | later |
| Advanced cinematic animation | later |

## 2. Technical notes (Claude)

- **One pure combat module** (e.g. `src/combat/sim.js`): fixed tick (10 Hz), seeded RNG, no DOM. Input = the servants' stats,
  stances, commands; output = the new state + events. The same file runs in the room server and in the browser, so single-player
  can use it offline and the co-op server can run it as the authority.
- **Authority in co-op:** a battle with at least one human runs **inside the room's Durable Object**; it receives commands
  (`cmd {battle, tick, order, target}`) and broadcasts small state frames (~10/s: position, HP, mana, stance, action, events).
  Clients interpolate and play the sprites. This meets "the server checks everything" and replaces the M4.1 rule
  "the host's browser is the authority" for battles. NPC-vs-NPC fights nobody watches keep the abstract `npcFight`.
- **Independent battles:** each battle is its own instance in the room; a reaction window **freezes only that battle**
  (its participants see the same server-timed countdown), other battles keep running. Choices are applied when the
  window ends, never early.
- **Field for v1:** a side view with one distance axis (lane: melee / mid / long range) fits the existing sprite sheets
  (idle / attack / hit / dodge / guard / ultimate / down, 44 servants, `manifest.json` timings). A 2D field can come later.
- **Obedience:** obey chance from trust (`w.trust`), alignment vs order type, compatibility and master tier (`masterTier`).
  A refusal becomes partial compliance or the servant's own choice, with a cap so it never chains. Reply lines per servant
  × command × (obeys / reluctant / refuses) extend the existing voice-line system (`voiceLine`, `pairL`).
- **Mana:** master pool (capacity from the master's stats) → transfer (manual or automatic) → servant reserve; upkeep per
  second; low reserve lowers the servant's stats. Command Spells use the existing `w.seals` count, never refilled.
- **Master on the field:** master HP / defence and the magecraft branches (`ARTS`, `br`) the player learned in life become
  battle actions (buff own servant, debuff the enemy servant, attack the enemy master).
- **Single-player and the golden tests:** if single-player switches to the new combat, the golden / save / resume baselines
  change on purpose and must be re-recorded once, with the user's approval. Until then the new combat sits behind a flag.

## 3. Open decisions (the user's)
1. **When:** build it now as the M4.2 battle (the meeting system — raid targets, chance meetings, final bracket — is needed
   either way) or keep the simple duel for now and build combat after all co-op milestones.
2. **Single-player too?** Does the original single-player game also switch to the new combat?
3. **Group battles:** can more than two servants be in one battle in v1 (allies in a raid, the final night all together)?
