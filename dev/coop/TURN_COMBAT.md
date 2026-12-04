# Turn-based combat (C12) — design

Replaces the real-time hybrid combat (C1–C10): players died without seeing why. FGO-like turns make every step readable.
Decisions by the user (2026-12-04) are marked **[user]**; the rest are defaults that can change after play-testing.

## A turn
Every side chooses **at the same time** **[user]**; the turn then resolves step by step on screen.
- PvP: 30 s to choose; on time-out the servant chooses for itself **[user]**. Against an NPC pair: no time limit.
- At most **12 turns** — then both sides withdraw (no winner) **[user]**.

Per turn a side gives **[user]**:
1. **One command** to the servant: **Quick · Arts · Buster · Guard**, or a **move** instead of attacking (Advance · Retreat · Escape) **[user]**,
   or the **Noble Phantasm** when its gauge is full.
2. **One servant skill** (its 3 skills, true to Fate lore) if it is ready and the servant has the mana **[user]**.
3. **One master action** — magecraft learned in the life phase (heal · reinforce · gandr · ward · bind …) or a Command Seal **[user]**.

## The commands
| command | what it does |
|---|---|
| **Quick** | Strikes first, **whatever the speed** **[user]**. Light hit, a good crit chance, a little NP gauge. **Both sides Quick → the blades clash** at the same moment **[user]**: the stronger (agility + strength, current buffs) lands half its hit; close → both parried. |
| **Arts** | A normal hit that **fills the NP gauge** **[user]** (+25 %). Order by **speed** **[user]**. Partly pierces Guard. |
| **Buster** | The **heavy** hit **[user]** (×1.5). Order by speed, a little slower than Arts. **Risky: may leak information about your servant** to the opponent **[user]** (35 % per use, less with high Luck; +15 intel, accumulating). |
| **Guard** | No attack. Incoming hits ×0.5, Buster ×0.35, Arts ×0.7. A Noble Phantasm without a reaction window: ×0.6. |
| **Advance / Retreat** | Change the distance one step (close · mid · far) instead of attacking **[user]**. Melee classes need *close*; Archers and Casters hit from *mid*/*far* and fight worse at *close*. |
| **Escape** | From *far*: tries to leave the battle (Agility and Luck). |
| **Noble Phantasm** | Gauge 100 % (or a Command Seal). **Reveals your servant's identity to the other side** **[user]**. Resolves after Quick, before Arts/Buster. |

Order inside a turn: master actions → skills → moves → Quick → Noble Phantasms → Arts/Buster (fastest first; a servant that falls before
its turn does not strike) → end of turn (poison, regeneration, cooldowns, buffs run down, mana).

## Intel and the reaction window **[user]**
Each side knows a value 0–100 about every other servant (from the life/war phase: scouting, rumours, earlier battles — the engine's intel;
in battle: Buster leaks, a revealed Noble Phantasm).
When an enemy releases its Noble Phantasm at you, **a reaction window opens only if you know enough about that servant**:
| what you know | window |
|---|---|
| nothing (< 45, class unknown) | **no window** — the NP lands on whatever you chose this turn (Guard helps) |
| its **class** (≥ 45) | **Block** or **Dodge** (Command Seal: evade, if seals are left) |
| its **true identity** (≥ 80 or revealed) | also **answer with your own Noble Phantasm** (gauge full) → the two clash: scale (Anti-World > Fortress > Army > Unit) and current strength decide; lore pairs meet as equals (C10 rules) |
PvP window: 10 s. The AI uses the same rules with what its side knows.

## Kept from the real-time combat
Heroes and stats, kits (3 skills + NP per servant, durations converted to turns), the C9 balance factors (re-tuned), lore matchups and
rivals (C6), terrain and the Caster workshop (C7), secrecy of magecraft (C7), NP clash rules (C10), sprites (C8), the NP cut-in and chants.

## Build order (branch `murat`)
1. `public/combat/turn.js`: the deterministic turn core (create · choose · resolve · ai · summary) + `dev/combat/turn_test.js`.
2. ✅ The arena in turn mode (`public/combat/tarena.js`, solo against the AI): command panel, turn timer, step-by-step playback with sprites, the reaction window; an unknown enemy is a silhouette until its true name is known.
3. ✅ Co-op NPC battles in the window (C11 path, switched on, `TurnArena.solo`). Intel goes in both ways: what you know about the NPC servant
   (its class is seen unless it is an extra class; its true name once revealed) and what it knows about yours; afterwards Buster glimpses and released
   Noble Phantasms stay known (class / true name revealed in the engine). The final night has no escape. Magecraft toned down; an NPC master casts two spells at level 1–3 by its power (three from power 80).
4. ✅ PvP: the room server collects every side's choice per turn (hidden until the turn resolves; 30 s, then the servant decides), answers in
   reaction windows (10 s), resolves with the turn core and sends the inputs (`bt_pick` · `bt_react` · `bt_chosen` · `bt_turn`, src/coop/PROTOCOL.md);
   pages replay them (`TurnArena.live`). Duel cards carry what each master knows; afterwards it stays known. Tests: dev/coop/m4/tbattle.js.
5. ✅ Balance: `dev/combat/turn_balance.js` (table in dev/combat/TURN_BALANCE.md). Class traits for turns: a Caster strikes with its magecraft
   (max STR · MANA) and charges faster through Arts; an Assassin is harder to hit and finds critical gaps; a Rider is faster and a little evasive;
   a Ruler's defence; Berserker deals ×1.2 and takes ×1.4. Then one round of per-servant factors (`KIT.TBAL`, HP and attack in turn battles):
   spread 19.7 → 7.9 points, class averages 42–54 %, the legends keep their order (Heracles first). The suite fails above 10 points.
