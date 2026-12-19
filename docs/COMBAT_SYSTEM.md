# Combat system: how units find enemies, hit, and take damage

This document describes what the code **does today** (commit after `4720c25`), not what it was meant to do.
Every rule cites the source line. Numbers that depend on the unit pair are in the generated
[COMBAT_DAMAGE_MATRIX.md](COMBAT_DAMAGE_MATRIX.md) (all 3050 pairs: [combat-damage-matrix.csv](combat-damage-matrix.csv)).

Short version for the Stone Age game:

- A Clubman hits for **7**, a Spearman for **9**, and a Villager **never hits back**.
- A Spearman's 1 armor turns a Clubman's 7 into **6**.
- One Spearman beats one Clubman with about half its HP left (probe: 34 of 70 HP left).
- A soldier attacks the **nearest** enemy within about **7 tiles** and walks to it.
  Melee damage lands the moment the swing starts. Arrows land 0.175 s later.

---

## 1. Where the code is and what runs each tick

| Step (per tick) | Code |
|---|---|
| Move units, gather, separate | `js/simulation/civTick.js:62-65` |
| **Combat**: auras, targeting, attacks, tower volleys, projectiles | `tickCivCombat`, `js/simulation/civCombat.js:651` (called at `civTick.js:67`) |
| Naval (transports, submarine stealth) | `js/simulation/civNaval.js` |
| Strategic missiles, air sorties | `js/simulation/civAirMissile.js` |
| Supply state and attrition (every 20 ticks) | `js/simulation/civSupply.js:292` |
| Rival AI decisions (every 20 ticks) | `js/simulation/civRivalAi.js:1036` |

`tickCivRts` runs once per game step (`js/simulation/game.js:445`). All unit stats are in
`js/config/civUnits.js` (`CIV_UNIT_TYPES`, 61 units; buildings in `CIV_BUILDINGS`).

## 2. Time: ticks and seconds

The game runs **40 ticks per second at 1× speed** (`BASE_TPS = 40`, `js/ui/loop.js:8`).
Every cooldown and timer in combat is in ticks:

| Value | Ticks | Seconds at 1× |
|---|---|---|
| Clubman / Spearman attack cooldown | 24 | 0.6 s |
| Villager cooldown (used only for hunting) | 30 | 0.75 s |
| Archer cooldown | 28 | 0.7 s |
| Tower volley interval | 24 | 0.6 s |
| Dead unit removed from simulation | 60 | 1.5 s (`civUnits.js:44`) |

Some comments in the code assume 20 ticks per second. See §12, item 6.

## 3. Who can fight

The combat loop (`civCombat.js:772-780`) skips a unit when any of these is true:

- its `role` is `'civilian'`. This covers Villager, Monk, General, Spy, carts, wagons, Scholar and Iron Smith;
- it is dead, inside a building, riding transit, or embarked on a ship;
- its config `attack` is 0 or missing.

So a **Villager never fights back**, even though its config says `attack: 3`.
The Villager's attack is used only for hunting deer (`civGathering.js:564`).
The same applies to the General (`attack: 12`) and the Spy (`attack: 14`). See §12, item 7.

Any unit can be a **target**: civilians, soldiers, ships and aircraft alike. There is no land/air/sea restriction,
so a Clubman can club a fighter jet if it is within reach (§12, item 13).

## 4. How a unit searches for an enemy

Every tick, for each eligible unit (`civCombat.js:801-841`):

1. **Explicit unit target** (set by a player *Attack* order, `civUnits.js:384`). It is kept if the target is
   alive, hostile, not inside a building, and not a stealthed submarine. Otherwise it is cleared.
2. **Explicit building target**, if it is alive and hostile.
3. Otherwise **auto-search**. The unit takes the **nearest hostile living unit** within its *aggro radius*
   (`findNearestEnemyUnit`, `civCombat.js:301`). The search uses the spatial hash, so only nearby grid cells are checked.
4. If no unit is found, it looks for the **nearest hostile building**, but only when the unit is idle,
   on attack-move, or not under a player order (`civCombat.js:831`).
   - The building search range is the unit's own attack range, or the full aggro radius on attack-move.
   - Distance to a building is measured to its edge, treating the footprint as a circle of radius `max(w,h)/2` (`civCombat.js:259`).

**Aggro radius** depends on stance (`civCombat.js:791-797`):

| Stance | Aggro radius | Clubman (range 1.2) | Archer (range 5) |
|---|---|---|---|
| `aggressive` (default) | `max(range + 4, 7)` | 7 tiles | 9 tiles |
| `defensive` | `max(range, 5)` | 5 tiles | 5 tiles |
| `stand_ground` | `range` | 1.2 tiles | 5 tiles |

Measured with the real sim (probe `aggro_*`): a Clubman reacts to a villager 6.9 tiles away but not 7.1;
on defensive it reacts at 4.9 but not 5.1.

Important details:

- **Hostile** means a different faction with **no** `peace` or `alliance` entry in `state.civDiplomacy`.
  Factions with no diplomacy entry at all are hostile (`civCombat.js:168-198`).
- An **auto-found target is not remembered**. Each tick the unit re-picks the nearest enemy, so it switches
  as enemies move. In the probe, a new enemy appearing closer took all the hits.
  Focus fire only happens with an explicit Attack order.
- **Stealth**: only submarines can be hidden (`civNaval.js:291`). They are revealed for 45 ticks after firing.
- Units are processed in list order, so in a perfectly even duel the unit spawned first strikes first and wins.
  In the Clubman-vs-Clubman probe the first-spawned unit won with 6 HP.

## 5. Chasing, stances and orders

If the target is **farther than the unit's attack range** (`civCombat.js:867-897`):

- `stand_ground`: does nothing and waits.
- `defensive`: chases only while both the target and the unit stay within **5 tiles of its post**.
  Otherwise it drops the target and walks back to the post. An idle defensive unit more than 0.75 tiles from its post
  also walks back (`civCombat.js:843`).
- `aggressive`: faces the target and walks to it (it sets `targetX/targetY` to the target position each tick).

The **post** is set by a Move or Attack-move order, or when the stance is changed (`civUnits.js:1102`).

Orders (`applyOrderToUnit`, `civUnits.js:313-460`):

| Order | Effect on combat |
|---|---|
| Move | Clears targets. **Still diverts to any enemy within aggro range.** There is no "force move" (§12, item 9). |
| Attack (unit/building) | Sets the explicit target. An aggressive unit follows it anywhere until it dies, becomes invalid, or a new order arrives (defensive and stand-ground stances still limit the chase as above). |
| Attack-move | Walks to the point and engages anything on the way, including buildings within aggro radius. |
| Stance | `aggressive`, `defensive` or `stand_ground` (`UNIT_STANCES`, `civUnits.js:39`). |

## 6. The attack: cooldown, melee and projectiles

When the target is in range (`civCombat.js:899-1003`):

1. The unit turns to face it. The cooldown counts down by 1 every tick.
2. When the cooldown reaches 0, the unit sets `action = 'attack'`, stops, and resets the cooldown to its config `attackCooldown`.
   A fresh unit (cooldown 0) strikes on the very first tick in range.
3. Damage is computed **once, at that moment** (formula in §7).
4. **Melee** (no `projectileType`): damage is applied **immediately**, with a yellow spark or an orange explosion effect.
5. **Ranged** (`projectileType` set): a projectile is created carrying the damage. It moves a fixed fraction of
   the path per tick, so its flight time **does not depend on distance** (`projectileSpeedForType`, `civCombat.js:232`):

| Projectile | Progress per tick | Flight time |
|---|---|---|
| arrow (and anything unknown) | 0.15 | 7 ticks (0.175 s) |
| javelin | 0.16 | 7 ticks |
| cannonball | 0.18 | 6 ticks |
| artillery_shell | 0.14 | 8 ticks |
| tank_shell | 0.28 | 4 ticks |
| bullet | 0.35 | 3 ticks |
| laser | 0.45 | 3 ticks |

- Projectiles **home** on a unit target, following it every tick (`civCombat.js:1020`). There is **no miss chance**.
- If the target dies before impact, the projectile is discarded and nothing is re-targeted.
- Buildings are hit at their centre.
- Kill credit goes to the shooter if it still exists.

## 7. The damage formula

For a unit attacking a unit (`civCombat.js:905-943`):

```
raw     = attack × techAttack × militaryTier × counter × supply × generalAura × veterancy
damage  = max(1, round( (raw − armor) / defenderTierArmor ))
if the defender stands in its own General's aura:  damage = max(1, round(damage × 0.75))   (civCombat.js:442)
```

| Factor | Value | Source |
|---|---|---|
| `attack` | attacker config `attack` | `js/config/civUnits.js` |
| `techAttack` | product of every unlocked tech's `attackMult` for the attacker's faction (e.g. Tribal Spears ×1.1, applies to **all** its units) | `getFactionTechMultipliers`, `civUnits.js:1346` |
| `militaryTier` | +12% per unlocked tier tech: `iron_smelting`, `bessemer_steel`, `composite_armor` | `getFactionTechModifiers`, `civRtsEras.js:1391-1419` |
| `counter` | rock-paper-scissors multiplier, see §8 | `getUnitCounterMultiplier`, `civCombat.js:619` |
| `supply` | ×0.75 if the attacker is unsupplied | `civCombat.js:34, 913` |
| `generalAura` | ×1.15 if within 5 tiles of a friendly General | `civCombat.js:36-38, 720` |
| `veterancy` | ×1.0 Recruit (0–2 kills), ×1.15 Veteran (3–7), ×1.30 Elite (8+) | `getUnitVeterancy`, `civCombat.js:382` |
| `armor` | defender config `armor` + defender faction's tech `armorBonus` sum. **0 if the attacker is armor-piercing** (sniper, rail_sniper, commando) | `civCombat.js:56, 917-926` |
| `defenderTierArmor` | +12% per defender military tier tech (divides the result). 1 for armor-piercing attackers | `civCombat.js:929` |

Notes:

- Armor is a **flat subtraction** after all the multipliers. Every hit does **at least 1** damage, so nothing is immune.
- Buildings have **no armor stat**. Only the owner's tech `armorBonus` is subtracted.

### Worked Stone Age examples (no techs)

| Fight | Calculation | Damage | Hits to kill | Time to kill |
|---|---|---|---|---|
| Clubman → Villager | 7 × 1.25 (bonus vs civilian) = 8.75 − 0 | 9 | 40 HP → 5 | 2.4 s |
| Clubman → Spearman | 7 × 1 − 1 armor | 6 | 70 HP → 12 | 6.6 s |
| Spearman → Clubman | 9 × 1 − 0 | 9 | 55 HP → 7 | 3.6 s |
| Spearman → Spearman | 9 − 1 | 8 | 70 HP → 9 | 4.8 s |
| Clubman → Clubman, with Tribal Spears | 7 × 1.1 = 7.7 | 8 | 55 HP → 7 | 3.6 s |

All five match the real simulation (`tasks/2026-12-20-combat-doc/artifacts/duel.log`, and the generator's `--validate` run).

## 8. Counters (who is strong against whom)

`getUnitCounterMultiplier` (`civCombat.js:619-635`) checks **hard-coded rules first**, then the unit's config `bonusVs`:

| Rule (checked in this order) | Multiplier |
|---|---|
| Pikeman vs any `mounted: true` unit or role `cavalry` | ×1.8 |
| Skirmisher vs Archer or Crossbowman | ×1.6 |
| AA Gun vs air-domain unit or role `air_ai` | ×2.2 |
| Flamethrower, Battering Ram, Trebuchet, Mangonel, Bombard Cannon vs a building | ×2.0 |
| otherwise `bonusVs[defender.role]` from config | e.g. Spearman vs cavalry ×1.6 |
| otherwise | ×1.0 |

`bonusVs` is keyed by the **defender's role**: `civilian`, `infantry`, `ranged`, `cavalry`, `siege`, `armor`, `air_ai`, `naval`, or `building`.
Stone Age counters:

- **Clubman** ×1.25 vs civilians.
- **Spearman** ×1.6 vs cavalry. No Stone Age unit is cavalry.

The hard-coded rules override several config values. See §12, items 1 and 2.

## 9. Taking damage: death, veterancy, healing, splash

- **HP** starts at config `hp`. Damage reduces it. At 0 or below the unit gets `action = 'dead'`.
  - It stops moving, is removed from its home, and is deleted from the simulation after 60 ticks (1.5 s).
  - The renderer keeps the corpse visible for about 3.65 s (`civVectorUnits.js:114-122`).
- **Kill credit** (`civCombat.js:399, 477`): the killer's `kills` goes up by 1.
  - At 3 kills the unit becomes Veteran (+15% max HP); at 8 kills, Elite (+30%). The max HP gained is also healed.
  - The killer's faction gets `battlesWon + 1`.
  - War Elephant splash kills and tower kills give no unit credit.
- **General aura**: friendly units within 5 tiles of a General, including the General itself, take ×0.75 damage and deal ×1.15.
- **Monk healing**: injured friendly units within 4.5 tiles gain 0.3 HP per tick, i.e. 12 HP/s at 40 ticks per second (`civCombat.js:41, 738`).
  A unit is healed once per tick even if several Monks are nearby.
- **War Elephant splash**: other hostile units within 1.4 tiles of its target take 35% of the hit (`civCombat.js:43-44, 503`).
- **Versailles wonder**: heals 5 HP per supply tick, every 20 ticks (`civSupply.js:20, 406`).

## 10. Buildings

**Being attacked** (`applyBuildingDamage`, `civCombat.js:547`):

- Units only go for buildings when no enemy unit is in reach (§4).
- A destroyed building is removed from the map. Units inside are ejected and idle.
- A **Civic Center is captured instead of destroyed**: it changes owner, its training queue is cleared, and its HP is reset to 35% of max (`civCombat.js:552`).

**Defensive volleys** (`tickDefensiveBuildingVolleys`, `civCombat.js:1091`). Completed, non-sabotaged buildings shoot arrows:

| Building | Range | Arrows per volley | Damage per arrow (before armor) |
|---|---|---|---|
| Civic Center | 7.5 | 2 | 16 |
| Watch Tower (`watch_tower`, Stone Age) | 7.0 | 1 | 14 |
| Watchtower (`watchtower`) | 7.0 | 1 | 14 |
| Gatehouse | 7.5 | 2 | 18 |
| Castle | 9.0 | 3 | 22 |

- **Rate:** one volley every 24 ticks (0.6 s).
- **Garrison bonus:** each friendly Villager or ranged unit within 3.5 tiles adds arrows: +1 for 1–2 units, +2 for 3 or more (`civCombat.js:1165`).
- **Targeting:** enemies are sorted nearest-first. Arrow *n* goes to the *n*-th nearest enemy, wrapping around, so a lone enemy takes every arrow.
- **Damage per arrow:** `max(1, round(base × techAttack − armor))`. There is no counter multiplier, no military tier, and no tier armor divisor (`civCombat.js:1176`).
- **Example:** a lone Clubman near a Civic Center takes 2 × 16 = 32 in the first volley (probe `civic_center_vs_clubman`).
- These volley values do not match the buildings' config `attack`/`attackRange` (§12, item 4).

## 11. Other ways units lose HP, and how the AI picks fights

| Source | Rule | Code |
|---|---|---|
| Attrition | An unsupplied land unit standing on hostile territory loses 1.5 HP every 20 ticks (3 HP/s at 1×), never below 1 HP. ×1.5 next to a Colosseum owner. Scouts, Spies and Supply Wagons are immune. | `civSupply.js:21-27, 489-502` |
| Supplied? | On own or friendly territory, or within 6.5 tiles of a friendly Supply Wagon, or within 12 tiles of a friendly Civic Center, Barracks or Watchtower | `civSupply.js:421-461` |
| Strategic missile | 260 damage, 3.6-tile radius, falloff to 45% at the edge | `civAirMissile.js:31-32, 302` |
| Spy sabotage | Building loses `max(40, 25% of max HP)`, never below 1, and is stunned | `civDiplomacy.js:521` |
| Transport sunk | Passengers are put ashore if land is within 4 tiles, otherwise they die | `civNaval.js:405-428` |
| Hunting | Villagers hit deer for `attack × techAttack` within 1.8 tiles | `civGathering.js:39, 564` |

**Rival AI** (`civRivalAi.js`, every 20 ticks):

- It picks the hostile **Civic Center nearest its own capital** as the raid target (`:1332`).
- When it has **4 or more idle** land/air soldiers, it sends them all on an **attack-move** there (`:1373-1399`).
- On the way, normal auto-search (§4) makes them fight anything within aggro range.

## 12. Known inconsistencies (found while writing this; not changed)

Each item was confirmed in code and, where marked, with the real simulation.

1. **Hard-coded counters override config `bonusVs`.**
   - Pikeman vs cavalry is ×1.8 (config ×2.2).
   - Skirmisher vs Archer/Crossbowman is ×1.6 (config ×1.85).
   - AA Gun vs air is ×2.2 (config ×2.6).
   - All siege units get ×2.0 vs buildings: Battering Ram config ×2.8, Trebuchet ×3.0, Bombard ×2.5, Flamethrower ×2.3, Mangonel ×1.6. *(probe: `counters`)*
2. **The Pikeman ×1.8 bonus applies to every `mounted: true` unit**: tanks, armored cars, mechanized infantry, Generals, carts. *(probe: Pikeman vs Battle Tank deals 10 instead of 1)*
3. **Armor piercing comes from two different lists.**
   - The code list is `sniper`, `rail_sniper`, `commando` (`civCombat.js:56`).
   - The config flag `armorPiercing: true` is on `rail_sniper` and `anti_tank_squad`.
   - Result: the Anti-Tank Squad does **not** pierce, while Sniper and Commando do, without the flag.
4. **Tower volley values differ from building config.**

   | Building | Volley code | Building config |
   |---|---|---|
   | Civic Center | 16 attack, range 7.5 | 12 attack, range 6 |
   | Castle | 22 attack | 34 attack |
   | Watch Tower / Watchtower | 14 attack | 16 attack |
5. **The Missile Silo acts as a long-range arrow tower.**
   - It has no volley spec and is not marked anti-air, so it fires its config `attack: 180` at `attackRange: 18` every 30 ticks.
   - *(probe: killed a 210-HP Knight 15 tiles away within 60 ticks)*
6. **Tick-rate assumption.** Comments assume 20 ticks per second, but the game runs at 40.
   - Monk healing is really 12 HP/s, not "+6 HP/sec".
   - Attrition is really 3 HP/s, not 1.5.
7. **Civilian-role units never attack.**
   - Villagers cannot defend themselves.
   - The General's 12 attack and the Spy's 14 attack (with a ×1.8 bonus vs civilians) are never used. *(probe: Villager next to a Clubman deals 0)*
8. **The winner keeps attacking the air.** After its last target dies, a unit stays in `action = 'attack'` and keeps playing the attack animation until it gets a new order.
   *(probe through the full `tickCivRts`: still `attack` 400 ticks after the kill)*
9. **Move orders are not "force move".** A moving unit drops its destination and walks to any enemy within aggro range.
   *(probe: a Clubman ordered to (10,40) turned toward a villager at (15,10) on the first tick)*
10. **Auto-targets are re-picked every tick** (§4), so armies spread damage instead of focusing.
11. **The `hit` (flinch) animation is never shown in game.** The simulation never sets a "hit" action; the renderer maps `u.action` to the pose (`civVectorUnits.js:594`).
12. **The attack animation is not synced to hits.** It loops on a fixed 1.0 s cycle (`civVectorUnits.js:109`), while a Clubman hits every 0.6 s, at the start of its swing.
13. **No domain restrictions.** Melee land units can damage aircraft and ships; nothing stops a Clubman hitting a Fighter Jet.

## 13. What the player sees

| Simulation state | Pose / effect |
|---|---|
| `action: 'walk'` toward target | walk cycle |
| `action: 'attack'` | attack clip, looping every 1.0 s, independent of the cooldown |
| melee hit / projectile impact | yellow `hit_spark`, or orange `explosion` for explosive units and shells (`js/renderer/models/civBattleVfx.js`) |
| `action: 'dead'` | death clip (0.8 s fall, 0.8 s hold, 2.05 s fade) |
| Veteran / Elite promotion | floating "★ Veteran!" / "★★ Elite!" text |
| Civic Center captured | blue ring effect and "Civic Center Captured!" text |

## 14. Regenerating and checking the numbers

```
bun tools/combat/damage-matrix.mjs             # rewrite docs/COMBAT_DAMAGE_MATRIX.md + docs/combat-damage-matrix.csv
bun tools/combat/damage-matrix.mjs --check     # fails if those files no longer match the code
bun tools/combat/damage-matrix.mjs --validate  # fights every pair to the death in the real sim and compares time-to-kill
```

- **How the generator works:** it spawns each pair 1 tile apart and runs the real `tickCivCombat`.
  The attacker is made unkillable so return fire cannot stop it.
  It records the first hit; for buildings it counts the arrows actually fired.
- **When to re-run:** after any change to unit stats or combat code. Then commit the regenerated files.
