# Combat C1 — the foundation of the new battle system

The user's design is in [`dev/coop/COMBAT_DESIGN.md`](../coop/COMBAT_DESIGN.md). C1 laid its foundation as a **standalone test
arena**. Since C2 the co-op war uses it: the room server runs every battle between players with this core, and the arena page is the
battle window (`index.html?live=1`, see `dev/coop/README.md` → C2). The single-player game does not use it.

```powershell
node dev/combat/serve.js        # http://127.0.0.1:8795/combat/  (static server, no wrangler)
node dev/combat/core_test.js    # 25 checks: determinism, all 135 kits, orders, reaction window, distance, seals, obedience, mana
node dev/combat/build_heroes.js # regenerate public/combat/heroes.js after the game's HEROES table changes
node dev/combat/build_server.js # regenerate src/coop/combat.gen.js (the server's copy) after any change in public/combat/*.js
```

| File | What it is |
|---|---|
| `public/combat/core.js` | The battle rules. Pure and deterministic (no DOM, no clock, no `Math.random`; RNG state lives in the battle state), so the same file can later run inside the room server as the authority. `create(setup)` → `push(st, cmd)` → `step(st)` (one tick = 0.1 s) → events in `st.ev`. |
| `public/combat/kits.js` | Every servant's Noble Phantasm (type · rank · kind · flags), up to three active skills, passives and Magic Resistance, after the Fate lore. About 60 skills and 16 passives. |
| `public/combat/heroes.js` | Generated from the game's servant table: names, classes, parameter ranks, NP names, traits. |
| `public/combat/index.html` + `arena.js` | The arena page: setup → battle (portraits only, sprites come later) → result. The page owns no rules; every button is a `push` command. `window.CombatArena.run(n)` runs ticks from the console. |

## How a battle unfolds, step by step

1. **Setup.** Each side brings a master (magic circuits → HP, mana pool, mana regeneration; up to three magecraft branches; 3 Command
   Seals; a starting distance) and a servant. The servant's numbers come from its ranks: STR → normal damage, AGI → speed, hit and
   evasion, END → HP, MANA → NP and magecraft damage, LUCK → crits, dodging sure-hit NPs and resisting instant death. Class gives
   reach, behaviour and class skills (Riding, Independent Action, Territory Creation, Presence Concealment, Mad Enhancement, Avenger).
2. **Real time (10 ticks a second).** Servants act on their own: they walk to their preferred distance and attack when in reach. A
   melee servant wants to be close, an archer or caster keeps its range. Upkeep drains the servant's mana every second (a berserker
   costs double), and the master's link refills it at the chosen rate (save · normal · full). The master's own mana regenerates.
3. **The master commands.** Orders (attack · close in · keep distance · defend · auto · retreat), a target (the enemy servant or the
   enemy **master**), a skill, the NP. Each order reaches the servant after a delay that depends on the master's distance, and the
   servant **may answer differently**:
   - **obeys** right away;
   - **obeys grudgingly**, 1.5 s later;
   - **refuses**.

   The obedience chance comes from trust, compatibility, the master's distance and whether the master is wounded. It also depends
   on the servant's nature:
   - a knight of honour will not run or strike a defenceless master;
   - a berserker barely understands complex orders;
   - the loyal obey more.

   There are never two refusals in a row. Every answer is a line in the servant's own voice.
4. **The master's position.** Near / mid / far from the servant:

   | Position | Order delay | Obedience | Magecraft | Enemy hits on the master |
   |---|---|---|---|---|
   | Near | 0.1 s | +8% | +20% | ×1.35 |
   | Mid | 0.4 s | ±0 | ±0 | ×1 |
   | Far | 0.9 s | −10% | −25% | ×0.55 |

   A servant may step in front of a blow aimed at its master (30%, or 70% when ordered to defend).
5. **Magecraft and mana.** The master casts its branches:
   - reinforcement;
   - healing (blocked by wounds that do not close);
   - Gandr (weakens a servant or wounds a master);
   - a binding spell;
   - a ward.

   A spell's success depends on the master's circuits, distance and wounds, and on the target's Magic Resistance. **Mana
   injection** pours 20 of the master's mana into the servant at once. A wounded master gives only 60% of the link. A servant
   with no mana weakens and then starts to fade.
6. **Noble Phantasm.** When an NP is ordered (or a Command Seal forces it), the servant pays the mana and starts charging. Everyone
   sees it coming. If the NP reaches a human player's servant or master, **the battle freezes and a reaction window opens**:
   - it shows "DANGER — 「NP name」" and the same countdown for every player in its path (5 s by default);
   - it never closes early; the other battles in co-op keep running;
   - **defend** cuts the damage in half (a sure-hit NP: to 65%);
   - **dodge** can avoid it completely with high AGI (wide or sure-hit NPs only partly; luck matters there);
   - **counter** — if close and faster, the servant cuts the release short and strikes back; if it fails, it takes the blow head on;
   - **Command Seal: evade** spends a seal and jumps out of the way (an anti-world NP still hits partly).

   With no answer, the servant decides by itself. An NPC side always answers by itself without a window.
7. **Release.** The NP works by its type, after the lore:
   - **beam** — Excalibur · Enuma Elish;
   - **pierce** — Gáe Bolg leaves wounds that do not close;
   - **multi** — Gate of Babylon · Nine Lives;
   - **charge** — Bucephalus knocks the enemy back;
   - **aoe** — magecraft that Magic Resistance weakens;
   - **bind** — Enkidu, stronger against divinity;
   - **curse** — Circe's pig transformation cripples attack;
   - **kill** — Zabaniya: instant death against luck and Magic Resistance; Jack is stronger against women at night;
   - **field** — Reality Marbles: Unlimited Blade Works turns every attack into a rain of swords, Ionioi Hetairoi raises the army;
   - **guard** — Lord Camelot · Thermopylae;
   - **heal**;
   - **buff**;
   - **revenge** — returns damage taken.

   Kind decides who is hit: anti-unit (one target), anti-army (around the target), anti-fortress and anti-world (everyone). Special
   rules:
   - Arash and Solomon die with their NP;
   - Karna gives up Kavacha for Vasavi Shakti;
   - Gawain is stronger by day;
   - Heracles' God Hand revives him once;
   - Achilles' heel only fears divinity;
   - Siegfried's Armor of Fafnir shrugs off small blows, but dragon-slaying NPs hit him harder.
8. **Command Seals (3, never refilled).** Each is one short, absolute order:
   - **give it everything** — all stats up, mana restored;
   - **release your NP** — no mana, faster, stronger;
   - **come back** — leaves the battle;
   - **endure** — survives one fatal blow;
   - **obey me** — 30 s of full obedience. Magic Resistance weakens this long, vague order; a berserker cannot resist it.
9. **The end.** A side is out when no servant of its own is left on the field (dead, faded, escaped). A fallen master does not end the
   battle at once: the servant keeps fighting on its remaining mana and fades when it runs out. There is a time limit of 240 s.

## Ideas for the next stages

- **C2 — into the co-op war. Done:** the room server runs the battle (lockstep, 10 steps a second); pages send commands only.
- **Life → battle. Done in C3** (see `dev/coop/README.md` → C3). Take the master's numbers from the life phase:
  - magic circuits and magecraft branches (`ARTS`);
  - trust and compatibility (`w.trust`);
  - remaining Command Seals (`w.seals`);
  - servant HP and mana from the war.

  After the battle, write the wounds, the seals spent and the mana back.
- **Group battles. Done in C4:** teams in the core, raid allies, the final night as one battle of every master (see `dev/coop/README.md` → C4).
- **Noble Phantasm clash. Done in C10:** the reaction window's "Noble Phantasm" answer; scale and current strength decide (see `dev/coop/README.md` → C10).
- **Visuals. Done in C8:** sprites for all 135 servants on the battlefield (44 hand-made, 91 generated) and a Noble Phantasm cut-in (see `dev/coop/README.md` → C8).
- **Balance. Done in C9:** a win-rate table of all 135 servants and tuned power factors (see `dev/combat/BALANCE.md`).
- **Smarter servants. Done in C5** (see `dev/coop/README.md` → C5):
  - read the enemy's NP charge and reposition;
  - use skills at good moments (Instinct before an NP, Battle Continuation at low HP);
  - choose personal targets by personality (Gilgamesh "punishes" fakers, Lancelot hunts Artoria);
  - remember their master's earlier orders (trust rises or falls with good or bad orders).
- **Lore duels. Done in C6** (see `dev/coop/README.md` → C6): special interactions between pairs.
  - Emiya vs Gilgamesh: Unlimited Blade Works counters the Gate of Babylon.
  - Karna vs Arjuna, Achilles vs Hector, Artoria vs Mordred.

  Also Rho Aias as a defend answer for Emiya, and Avalon as a perfect block for Artoria if the master is Kiritsugu-like.
- **The master's own actions:** hide, run, use mystic codes, call for a temporary alliance, flee with a seal; Assassin-class master
  hunting while the servants fight.
- **Terrain and time:** night or day, city or forest; a Territory for casters prepared in advance (their workshop); civilians
  nearby (secrecy).
- **Balance:** a win-rate table over all 135 servants (the test already measures it). Today the sword, avenger and berserker
  classes average 0.6–0.7 and casters and assassins 0.2–0.3 in a straight duel, which fits Fate. The master and seals should still
  let a weak servant win.
- **Presentation:** the 44 servants with sprite sheets use their idle, attack, hit, dodge, guard, ultimate and down animations; the
  rest keep portraits. NP cut-ins, sounds, a 2D field.

## Turn battles — cards, class abilities, master attacks (2026-12)

- **Cards are rock-paper-scissors:** Quick beats Arts, Arts beats Buster, Buster beats Quick. All three are equally strong; the
  winner of a clash strikes ×1.3 and first, the loser ×0.7. The AI counters the card you played last turn about half the time.
- **Every attack fills the Noble Phantasm gauge:** a hit +15, taking a hit +6 (+8 when guarding), a dodge +4.
- **Damage is halved** (`DMG = 0.5`) for cards and Noble Phantasms, so one battle rarely kills a full-health servant; more battles
  reach the turn limit.
- **Masters cannot simply be attacked.** Only an Assassin's "Strike the master" or a master's mage-killer art (Black Keys of the
  Church executor, the gunfight of the magus killer, the exorcist's body arts) reaches them. The chance is 50% at equal agility,
  moved by luck, 20–80%, shown on the button; a servant with a sensing skill or more agility notices more often and covers — it
  takes the blow itself. A master loses at most 10 HP per blow.
- **Class abilities** (`ABIL` in `public/combat/turn.js`; active ones are a toggle beside a card, then a cooldown):
  Rider Charge (every 2 turns: advance and play a card) · Archer Parting shot (play a card, then step back) and Independent Action
  (fights on 2 turns after its master falls) · Caster Barrier (guard and play a card; shields its master each turn) · Assassin
  Presence Concealment (cannot be targeted on turn 1) and Strike the master · Alter Ego Split self (two cards, the better one is
  played) · Saber Riposte and Ruler Judgment (a lost clash becomes a draw; Ruler also halves the first Noble Phantasm against it)
  · Lancer Hold the line (strikes first at an enemy that advances or retreats) · Avenger Revenge (returns 30% of a hit) · Moon
  Cancer Moon drain (steals 15% gauge) · Berserker Frenzy (wins drawn clashes, cannot guard or step back).
- **Magecraft** (`SPELLS` · `PASSIVE` in `public/combat/turn.js`; `ART_SP` · `ART_PAS` in `public/index.html`): every art learned in
  life is its own battle spell — Element → Gandr · Jewel → Jewel Barrage (once) · Rune → Rune Ward · Enhancement → Reinforcement ·
  Barrier → Bounded Field (also makes attacks on the master less likely) · Healing · Mind → Suggestion (random card) · Curse ·
  Alchemy → Transmutation · Familiar → Familiar Scout (intel) · Necromancy → Life Drain · Puppet → Puppet Decoy · Astrology →
  Foresight · Baptism → Baptism Rite · Black Keys → Shadow Pin · Charm eye → Charm Gaze · Latent eye → Mystic Eyes (once) ·
  Bajiquan (once, face to face). A master carries the 5 strongest. A spell is **cast at once** while choosing (`CombatTurn.cast`,
  the room's `bt_cast`), one a turn, apart from the master action (Command Seal or master art). Arts that work by themselves:
  Executor body arts (master takes less), Hidden weapons (master art gets through more), Swordsmanship (parries the first blow),
  Regeneration (master heals), Exorcism (more against an Avenger).
