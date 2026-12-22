# Combat system: how units find enemies, hit, and take damage

This document describes what the code does today. Every rule cites its source line.
Numbers that depend on the unit pair are in the generated [COMBAT_DAMAGE_MATRIX.md](COMBAT_DAMAGE_MATRIX.md).
All 3294 attacker/defender pairs are in [combat-damage-matrix.csv](combat-damage-matrix.csv).

Short version for the Stone Age game:

- A Clubman hits for **7**, a Spearman for **9**. A Villager hits back for **3**, but only at the unit that hit it.
- A Spearman's 1 armor turns a Clubman's 7 into **6**.
- A soldier attacks the **nearest** enemy within about **7 tiles** and walks to it.
  - Melee damage lands the moment the swing starts. Arrows land 0.175 s later.
  - When nothing is left to fight, the soldier goes idle.
  - A **Move** order is a force move: the unit ignores enemies until it arrives.
- Unit stats, counter bonuses and tower volleys all come from one file: `js/config/civ/civUnits.js`.

---

## 1. Where the code is and what runs each tick

| Step (per tick) | Code |
|---|---|
| Move units, gather, separate | `js/simulation/civ/world/civTick.js:62-65` |
| **Combat**: auras, targeting, attacks, tower volleys, projectiles | `tickCivCombat`, `js/simulation/civ/combat/civCombat.js` (called at `civTick.js:67`) |
| Naval (transports, submarine stealth) | `js/simulation/civ/combat/civNaval.js` |
| Strategic missiles, air sorties | `js/simulation/civ/combat/civAirMissile.js` |
| Supply state and attrition (every 20 ticks) | `js/simulation/civ/combat/civSupply.js:292` |
| Rival AI decisions (every 20 ticks) | `js/simulation/civ/ai/civRivalAi.js:1036` |

`tickCivRts` runs once per game step (`js/simulation/core/game.js:445`).
Unit and building stats are in `js/config/civ/civUnits.js`: `CIV_UNIT_TYPES` (61 units) and `CIV_BUILDINGS`.

## 2. Time: ticks and seconds

The game runs **40 ticks per second at 1× speed** (`BASE_TPS = 40`, `js/ui/core/loop.js:8`).
Every cooldown and timer in combat is in ticks:

| Value | Ticks | Seconds at 1× |
|---|---|---|
| Clubman / Spearman attack cooldown | 24 | 0.6 s |
| Villager cooldown | 30 | 0.75 s |
| Archer cooldown | 28 | 0.7 s |
| Tower volley interval (`attackCooldown` of the building) | 24 | 0.6 s |
| Flinch (hit animation) after taking damage | 16 | 0.4 s |
| Dead unit removed from simulation | 60 | 1.5 s (`civUnits.js:44`) |

Some comments in the code assume 20 ticks per second. See §12, item 6.

## 3. Who can fight

The combat loop (`civCombat.js:790-807`) skips a unit that is dead, inside a building, riding transit, or embarked on a ship.
It also skips a unit whose config `attack` is 0 or missing (Monk, carts, wagons, Scholar).

**Soldiers** (any role other than `civilian`) search for enemies on their own (§4).

**Civilians with an attack** (Villager 3, General 12, Spy 14, Iron Smith 4) never look for fights. They fight only:

- **Back at the unit that just hit them.** `maybeStartRetaliation` (`civCombat.js:495`) is called from `applyUnitDamage` when the civilian survives the hit.
  This does not happen if the civilian is already fighting, is on a Move order (fleeing), or is inside a building, vehicle or ship.
- **On a player Attack order.**

A civilian's fight ends when the target dies or becomes invalid, or, when fighting back, when the attacker gets more than
**6 tiles** away (`CIVILIAN_RETALIATE_LEASH`, `civCombat.js:49, 922`).
It then goes idle (`endCivilianFight`, `civCombat.js:510`) and resumes its job.
While fighting, gathering is paused (`civGathering.js:426`), but the job target (resource or construction site) is kept.
Civilians never attack buildings.

Any unit can be a **target**: civilians, soldiers, ships and aircraft alike. There is no land/air/sea restriction (§12, item 13).

## 4. How a soldier searches for an enemy

Every tick, for each soldier (`civCombat.js:829-873`):

1. **Force move**: if the unit is walking a Move order, it does not look for targets at all (`civCombat.js:803`). See §5.
2. **Explicit unit target**, set by a player Attack order. It is kept while the target is alive, hostile,
   not inside a building, and not a stealthed submarine. Otherwise it is cleared.
3. **Explicit building target**, if it is alive and hostile.
4. Otherwise **auto-search**: the **nearest hostile living unit** within the *aggro radius*
   (`findNearestEnemyUnit`, `civCombat.js:293`). The search uses the spatial hash, so only nearby grid cells are checked.
5. If no unit is found, the **nearest hostile building**, but only when the unit is idle, on attack-move,
   or not under a player order (`civCombat.js:864`).
   - Search range: the unit's attack range, or the full aggro radius on attack-move.
   - Distance to a building is measured to its edge, treating the footprint as a circle of radius `max(w,h)/2` (`civCombat.js:251`).

**Aggro radius** depends on stance (`civCombat.js:819`):

| Stance | Aggro radius | Clubman (range 1.2) | Archer (range 5) |
|---|---|---|---|
| `aggressive` (default) | `max(range + 4, 7)` | 7 tiles | 9 tiles |
| `defensive` | `max(range, 5)` | 5 tiles | 5 tiles |
| `stand_ground` | `range` | 1.2 tiles | 5 tiles |

Measured with the real simulation: a Clubman reacts to an enemy 6.9 tiles away but not 7.1.
On defensive it reacts at 4.9 but not 5.1.

Details:

- **Hostile** means a different faction with **no** `peace` or `alliance` entry in `state.civDiplomacy`.
  Factions with no diplomacy entry at all are hostile (`civCombat.js:160`).
- **An auto-found target is not remembered.** Each tick the unit re-picks the nearest enemy, so it switches as enemies move.
  Focus fire only happens with an explicit Attack order (§12, item 10).
- **Stealth**: only submarines can be hidden (`civNaval.js:291`). They are revealed for 45 ticks after firing.
- **Ties**: units are processed in list order, so in a perfectly even duel the unit spawned first strikes first and wins.

## 5. Chasing, stances, orders, and what happens after a kill

If the target is **farther than the attack range** (`civCombat.js:921-960`):

- **Leash**: a civilian fighting back gives up beyond 6 tiles (§3).
- **`stand_ground`**: waits.
- **`defensive`**: chases only while both the target and the unit stay within **5 tiles of its post**.
  Otherwise it drops the target and walks back to the post.
- **`aggressive`**: faces the target and walks to it. When the chase goal changes, the old order's path waypoints
  are dropped so the unit really turns towards the enemy (`civCombat.js:949`).

**When no target is left** (`civCombat.js:876`):

- An **attack-move** unit resumes walking to the point it was ordered to.
- Any other unit that was attacking goes **idle**.
- An idle **defensive** unit more than 0.75 tiles from its post walks back to it (`civCombat.js:897`).

The **post** is set by a Move or Attack-move order, or when the stance is changed (`setUnitStance`, `civUnits.js:1109`).

**Orders** (`applyOrderToUnit`, `civUnits.js:309-460`):

| Order | Effect on combat |
|---|---|
| Move | **Force move.** Clears targets and sets `forceMove` (`civUnits.js:326`). The unit ignores enemies, and a civilian does not hit back. `forceMove` is cleared on arrival (`civUnits.js:2036`) or by any other order. |
| Attack (unit/building) | Explicit target. An aggressive unit follows it until it dies, becomes invalid, or a new order arrives. Defensive and stand-ground stances still limit the chase. |
| Attack-move | Walks to the point and fights anything on the way, including buildings within aggro radius, then continues to the point. |
| Stance | `aggressive`, `defensive` or `stand_ground` (`UNIT_STANCES`, `civUnits.js:39`). |

## 6. The attack: cooldown, melee and projectiles

When the target is in range (`civCombat.js:962`):

1. The unit turns to face it. The cooldown counts down by 1 every tick.
2. When the cooldown reaches 0, the unit sets `action = 'attack'`, stops, and resets the cooldown to its config `attackCooldown`.
   A fresh unit (cooldown 0) strikes on the very first tick in range.
3. Damage is computed **once, at that moment** (§7).
4. **Melee** (no `projectileType`): damage is applied **immediately**, with a yellow spark or an orange explosion effect.
5. **Ranged** (`projectileType` set): a projectile carries the damage.
   - It moves a fixed fraction of the path per tick, so its flight time **does not depend on distance** (`projectileSpeedForType`, `civCombat.js:224`).
   - It **homes** on a unit target. There is **no miss chance**.
   - If the target dies before impact, the projectile is discarded.
   - Buildings are hit at their centre.

| Projectile | Progress per tick | Flight time |
|---|---|---|
| arrow (and anything unknown) | 0.15 | 7 ticks (0.175 s) |
| javelin | 0.16 | 7 ticks |
| cannonball | 0.18 | 6 ticks |
| artillery_shell | 0.14 | 8 ticks |
| tank_shell | 0.28 | 4 ticks |
| bullet | 0.35 | 3 ticks |
| laser | 0.45 | 3 ticks |

## 7. The damage formula

For a unit attacking a unit (`civCombat.js:970-1000`):

```
raw     = attack × techAttack × militaryTier × counter × supply × generalAura × veterancy
damage  = max(1, round( (raw − armor) / defenderTierArmor ))
if the defender stands in its own General's aura:  damage = max(1, round(damage × 0.75))   (civCombat.js:434)
```

| Factor | Value | Source |
|---|---|---|
| `attack` | attacker config `attack` | `js/config/civ/civUnits.js` |
| `techAttack` | product of every unlocked tech's `attackMult` for the attacker's faction. Applies to **all** its units, e.g. Tribal Spears ×1.1 | `getFactionTechMultipliers`, `civUnits.js:1346` |
| `militaryTier` | +12% per unlocked tier tech: `iron_smelting`, `bessemer_steel`, `composite_armor` | `getFactionTechModifiers`, `civRtsEras.js:1391-1419` |
| `counter` | attacker config `bonusVs[defender role]`, see §8 | `getUnitCounterMultiplier`, `civCombat.js:651` |
| `supply` | ×0.75 if the attacker is unsupplied | `civCombat.js:34, 976` |
| `generalAura` | ×1.15 if within 5 tiles of a friendly General | `civCombat.js:36-38, 738` |
| `veterancy` | ×1.0 Recruit (0–2 kills), ×1.15 Veteran (3–7), ×1.30 Elite (8+) | `getUnitVeterancy`, `civCombat.js:374` |
| `armor` | defender config `armor` + defender faction's tech `armorBonus` sum. **0** if the attacker has `armorPiercing: true` in config | `civCombat.js:980` |
| `defenderTierArmor` | +12% per defender military tier tech (divides the result). 1 for armor-piercing attackers | `civCombat.js:980-993` |

Notes:

- Armor is a **flat subtraction** after all the multipliers. Every hit does **at least 1** damage, so nothing is immune.
- **Armor-piercing units** (config flag): Sniper, Rail Sniper, Commando, Anti-Tank Squad.
- **Buildings** have no armor stat. Only the owner's tech `armorBonus` is subtracted.

### Worked Stone Age examples (no techs)

| Fight | Calculation | Damage | Hits to kill | Time to kill |
|---|---|---|---|---|
| Clubman → Villager | 7 × 1.25 (bonus vs civilian) = 8.75 − 0 | 9 | 40 HP → 5 | 2.4 s |
| Clubman → Spearman | 7 × 1 − 1 armor | 6 | 70 HP → 12 | 6.6 s |
| Spearman → Clubman | 9 × 1 − 0 | 9 | 55 HP → 7 | 3.6 s |
| Villager → Clubman (fighting back) | 3 − 0 | 3 | 55 HP → 19 | 13.5 s |
| Villager → Spearman (fighting back) | 3 − 1 | 2 | 70 HP → 35 | 25.5 s |

Every number in the matrix is measured with the real simulation, and `--validate` re-checks every time-to-kill by fighting each pair to the death (§14).

## 8. Counters (who is strong against whom)

The multiplier is the attacker's config `bonusVs`, keyed by the **defender's role** (`civCombat.js:651`).
Roles are `civilian`, `infantry`, `ranged`, `cavalry`, `siege`, `armor`, `air_ai` and `naval`; buildings count as `building`.
If the role is not listed, the multiplier is ×1.0. There are no hard-coded exceptions.

Stone Age counters:

- **Clubman** ×1.25 vs civilians.
- **Spearman** ×1.6 vs cavalry. No Stone Age unit is cavalry.

Notable later values:

- Pikeman ×1.8 vs cavalry.
- Skirmisher ×1.85 vs ranged.
- AA Gun ×2.2 vs air.
- Flamethrower, Battering Ram, Trebuchet, Mangonel and Bombard Cannon ×2.0 vs buildings.

## 9. Taking damage: death, veterancy, healing, splash, flinch

- **HP** starts at config `hp`. At 0 or below the unit gets `action = 'dead'`.
  - It stops, is removed from its home, and is deleted from the simulation after 60 ticks.
  - The renderer keeps the corpse visible for about 3.65 s (`civUnitSprites.js:114-122`).
- **Flinch**: every hit records `lastHitTick` and `lastAttackerId` on the target (`civCombat.js:442`).
  - The renderer plays the body's `hit` clip for 16 ticks, then returns to the normal pose (`flinchPhase`, `civUnitSprites.js:591`).
  - Bodies without a `hit` clip keep their normal pose. Today only the Spearman has one in game; Clubman and villager sheets have none.
- **Kill credit** (`awardUnitKill`, `civCombat.js:391`): the killer's `kills` goes up by 1.
  - At 3 kills the unit becomes Veteran (+15% max HP); at 8 kills, Elite (+30%). The max HP gained is also healed.
  - The killer's faction gets `battlesWon + 1`.
  - War Elephant splash kills and tower kills give no unit credit.
- **General aura**: friendly units within 5 tiles of a General, including the General itself, take ×0.75 damage and deal ×1.15.
- **Monk healing**: injured friendly units within 4.5 tiles gain 0.3 HP per tick, i.e. 12 HP/s at 40 ticks per second (`civCombat.js:41, 756`).
- **War Elephant splash**: other hostile units within 1.4 tiles of its target take 35% of the hit (`civCombat.js:535`).
- **Versailles wonder**: heals 5 HP every 20 ticks (`civSupply.js:20, 406`).

## 10. Buildings

**Being attacked** (`applyBuildingDamage`, `civCombat.js:579`):

- Soldiers only go for buildings when no enemy unit is in reach (§4).
- A destroyed building is removed from the map. Units inside are ejected and idle.
- A **Civic Center is captured instead of destroyed**: it changes owner, its training queue is cleared, and its HP is reset to 35% of max (`civCombat.js:584`).

**Defensive volleys** (`tickDefensiveBuildingVolleys`, `civCombat.js:1149`).
A completed, non-sabotaged building fires arrows if its config has `volleyArrows`.
Every value comes from its config `attack`, `attackRange`, `volleyArrows` and `attackCooldown`:

| Building | Range | Arrows per volley | Damage per arrow (before armor) | Interval |
|---|---|---|---|---|
| Civic Center | 7.5 | 2 | 16 | 24 ticks |
| Watch Tower (`watch_tower`, Stone Age) | 7.0 | 1 | 14 | 24 ticks |
| Watchtower (`watchtower`) | 7.0 | 1 | 14 | 24 ticks |
| Gatehouse | 7.5 | 2 | 18 | 24 ticks |
| Castle | 9.0 | 3 | 22 | 24 ticks |

- **Garrison bonus**: each friendly Villager or ranged unit within 3.5 tiles adds arrows: +1 for 1–2 units, +2 for 3 or more (`civCombat.js:1224`).
- **Targeting**: enemies are sorted nearest-first. Arrow *n* goes to the *n*-th nearest enemy, wrapping around, so a lone enemy takes every arrow.
- **Damage per arrow**: `max(1, round(attack × techAttack − armor))`. There is no counter multiplier, no military tier, and no tier armor divisor.
- **No volleys**: the Missile Silo and the Air Defense Turret have no `volleyArrows`. The silo strikes only with missiles (§11); the turret works in `civAirMissile.js`.

## 11. Other ways units lose HP, and how the AI picks fights

| Source | Rule | Code |
|---|---|---|
| Attrition | An unsupplied land unit on hostile territory loses 1.5 HP every 20 ticks (3 HP/s at 1×), never below 1 HP. ×1.5 next to a Colosseum owner. Scouts, Spies and Supply Wagons are immune. | `civSupply.js:21-27, 489-502` |
| Supplied? | On own or friendly territory, or within 6.5 tiles of a friendly Supply Wagon, or within 12 tiles of a friendly Civic Center, Barracks or Watchtower | `civSupply.js:421-461` |
| Strategic missile | 260 damage, 3.6-tile radius, falloff to 45% at the edge | `civAirMissile.js:31-32, 302` |
| Spy sabotage | Building loses `max(40, 25% of max HP)`, never below 1, and is stunned | `civDiplomacy.js:521` |
| Transport sunk | Passengers are put ashore if land is within 4 tiles, otherwise they die | `civNaval.js:405` |
| Hunting | Villagers hit deer for `attack × techAttack` within 1.8 tiles | `civGathering.js:39, 566` |

**Rival AI** (`civRivalAi.js`, every 20 ticks):

- It picks the hostile Civic Center nearest its own capital as the raid target (`:1332`).
- With **4 or more idle** land/air soldiers, it sends them on an **attack-move** there (`:1373-1399`).
- On the way they fight anything within aggro range (§4), then continue to the target.
- Transport boarding uses Move orders, so units walking to a boat do not stop to fight.

## 12. Known issues

Fixed on 2026-12-20:

| # | Issue | Now |
|---|---|---|
| 1, 2 | Hard-coded counters overrode config `bonusVs`, and the Pikeman ×1.8 hit every `mounted` unit (tanks, carts, Generals) | Config `bonusVs` only. The values that were really used in game moved into config; Pikeman ×1.8 now applies to cavalry only |
| 3 | Armor piercing came from a hard-coded list (Sniper, Rail Sniper, Commando) while config flagged Rail Sniper and Anti-Tank Squad | Config flag only. All four pierce |
| 4 | Tower volley values differed from building config | Config holds the in-game values; volleys read them |
| 5 | The Missile Silo shot 180-damage arrows at range 18 | No `volleyArrows`, so no arrows |
| 7 | Civilians never fought back | They hit back at their attacker, or attack on order (§3) |
| 8 | The winner kept playing its attack animation after its last kill | It goes idle; attack-move continues to its point |
| 9 | Move orders were diverted by any enemy in aggro range | A Move order is a force move |
| 11 | The `hit` animation never played | It plays for 0.4 s after each hit, on bodies that have the clip |
| — | Attack-move units walked past enemies, because the old order's path waypoints kept steering them | The chase drops stale waypoints |

The Skirmisher's special rule gave it ×1.6 against Archers and Crossbowmen, less than its ×1.85 against every other ranged unit.
It was removed, so the Skirmisher now has ×1.85 against all ranged units.

Still open:

6. **Tick-rate comments** assume 20 ticks per second, but the game runs at 40, so Monk healing is 12 HP/s and attrition 3 HP/s.
   The behaviour is unchanged; only the comments are misleading.
10. **Auto-targets are re-picked every tick** (§4), so armies spread damage instead of focusing.
12. **The attack animation is not synced to hits**: it loops on a fixed 1.0 s cycle (`civUnitSprites.js:109`), while a Clubman hits every 0.6 s.
13. **No domain restrictions**: melee land units can damage aircraft and ships.

## 13. What the player sees

| Simulation state | Pose / effect |
|---|---|
| `action: 'walk'` | walk cycle |
| `action: 'attack'` | attack clip, looping every 1.0 s, independent of the cooldown |
| just took damage (`lastHitTick` within 16 ticks) | `hit` clip, if the body has one |
| melee hit / projectile impact | yellow `hit_spark`, or orange `explosion` for explosive units and shells (`js/renderer/civ/civBattleVfx.js`) |
| `action: 'dead'` | death clip (0.8 s fall, 0.8 s hold, 2.05 s fade) |
| Veteran / Elite promotion | floating "★ Veteran!" / "★★ Elite!" text |
| Civic Center captured | blue ring effect and "Civic Center Captured!" text |

## 14. Regenerating

```
bun tools/combat/battle-sim.mjs                # 100 v 100 Battle Lab battles -> docs/BATTLE_SIMULATIONS.md (watch live: ?battle=<id>)
```

- The damage matrix in `docs/COMBAT_DAMAGE_MATRIX.md` / `docs/combat-damage-matrix.csv` is a snapshot measured by running the real `tickCivCombat` for each pair (attacker unkillable, 1 tile apart). Its generator script has been removed; treat the matrix as a point-in-time snapshot, not a live check.

---

## Stone Age roles, Shaman/Chief auras, and attack classification

> Current behaviour summary (no line citations — verify in `js/config/civ/civUnits.js` and `js/simulation/civ/combat/civCombat.js`). Unit stats live in `civUnits.js`; combat runs in `civCombat.js` at 40 ticks/sec.

### Melee contact by role
- **Clubman / Old Man / Chieftain (Crush):** close brawlers — they walk into contact (centre distance at the shared brawler range) before striking. Damage is instant on the swing.
- **Spearman (Pierce):** longer reach than a brawler (spear range > brawler range) — thrusts from just outside club range; visually the long spear + thrust cue. Still melee, still instant.
- **Archer (Pierce):** true ranged — fires real projectiles at range 5 tiles from behind the line; arrows travel and land after a flight delay. No runtime glow/streak cue is drawn; the baked bow/arrow frames plus projectiles show the shot.

### Shaman — support, stays back, gradual regen
- The Shaman positions behind/away from contact (support AI) and keeps healing allies without charging in.
- **Aura:** injured friendly units within 4.5 tiles (`SHAMAN_HEALING_PULSE.healRadius`) slowly regain health: +1 HP every 20 ticks — 2 HP/s at the game's 40 ticks/sec.
- **Non-stacking:** a patient locked by one Shaman's interval is not healed again by another Shaman (or the Monk aura) during that interval. There is no burst heal and no cooldown-gated pulse.
- The Recover/cast gesture is cosmetic feedback for a healing interval, not a cast with a hit moment.
- Shaman attack itself is short staff strikes (Crush label).

### Chieftain — command aura
- Friendly units within 5 tiles (`GENERAL_AURA_RADIUS`) of a Chieftain (or General) gain the command aura (`GENERAL_DAMAGE_DEALT_MULT` / `GENERAL_DAMAGE_TAKEN_MULT` in config): **+15% attack, −25% damage taken**.
- The aura is a passive radius effect; the Chieftain also fights at brawler range (Crush).

### Attack types (Hack / Pierce / Crush)
- The selected-unit stats show the unit's attack type, e.g. `⚔ 7 · 🛡 0 · ➶ 0.7 · Crush attack`, via `getUnitDamageType(def)` in `civUnits.js`: an explicit `damageType` wins, otherwise the type is inferred from the projectile (arrows/javelins/bullets pierce; cannon/artillery crush; plain melee crushes). Units that don't attack show no type.
- Attack type does not by itself change damage — there is no per-type armor resistance yet. Actual damage still comes from `attack`, `armor`, `bonusVs` counters, tech multipliers, supply, and aura multipliers. Don't read Pierce/Hack/Crush as "effective against" categories until a resistance matrix exists.

### Stone Age quick reference
| Unit | Label (`damageType`) | Role in fight |
|---|---|---|
| Clubman, Old Man | Crush | Close brawler, contact range |
| Spearman | Pierce | Longer melee reach, thrust |
| Archer | Pierce | Ranged 5, projectiles |
| Shaman | Crush | Back-line support; nearby allies regain +2 HP/s within 4.5 tiles, non-stacking |
| Chieftain | Crush | Brawler + command aura (5 tiles): allies +15% attack, −25% damage taken |
