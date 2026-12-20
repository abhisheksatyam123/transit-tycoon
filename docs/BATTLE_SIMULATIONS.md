# 100 v 100 battle simulations

> **Generated file.** Regenerate with `bun tools/combat/battle-sim.mjs`. Every battle runs on the real game simulation
> (`tickCivRts`: movement, combat, projectiles, supply, auras, everything). Rules: [COMBAT_SYSTEM.md](COMBAT_SYSTEM.md).

**Watch any of these live:** open the game with `?battle=<id>` (e.g. `?battle=stone_spear_vs_club`; add `&swap=1` for the swapped run).
The page builds the same battle as the first run below. The banner has speed buttons, restart, swap and a battle picker.

**Setup (Battle Lab scenarios, js/simulation/civBattleLab.js):**
- The Stone Age map (seed 1) flattened to grass. Two 100-unit blocks start 16 tiles apart: melee/armour in front, ranged behind, siege at the back.
- Both sides are supplied (3 barracks behind each block), have no techs, and are Recruits.
- Both sides are player-controlled, so the rival AI stays out. Both get an attack-move to the enemy rear; every 5 s idle units are re-sent towards the enemy centre.
- A battle ends when one side has no units left, or after 5 game minutes. Times are game seconds at 1× speed (40 ticks/s).
- Each scenario runs 4 times: Blue on the left/right × Blue spawned first/second. The sim processes units in spawn order, so swapping cancels out first-mover advantage.
- Unit counts are equal, not resource cost. Army cost (sum of training costs) is shown for context.

**Damage and kill credit** go to the unit that landed the hit (`lastAttackerId`). War Elephant splash is credited to the last direct hitter.

## Summary

| Scenario | Blue | Red | Wins (Blue–Red–none) | Avg duration | Avg survivors (winner) |
|---|---|---|---|---|---|
| [Mirror match (fairness check)](#stone-mirror) | 60 Clubman, 40 Spearman | 60 Clubman, 40 Spearman | 1–3–0 | 33.4 s | 11.0 |
| [Spearmen vs Clubmen](#stone-spear-vs-club) | 100 Spearman | 100 Clubman | 4–0–0 | 19.1 s | 77.8 |
| [Clubmen raid 100 Villagers](#stone-raid-villagers) | 100 Clubman | 100 Villager | 4–0–0 | 17.1 s | 99.8 |
| [Pikemen vs Knights](#pikes-vs-knights) | 100 Pikeman | 100 Armored Knight | 0–4–0 | 11.5 s | 93.8 |
| [Archers vs Champions](#archers-vs-champions) | 100 Archer | 100 Champion | 0–4–0 | 15.0 s | 72.3 |
| [Classical combined arms](#classical-combined) | 40 Pikeman, 30 Archer, 20 Camel Rider, 10 War Elephant | 30 Elite Skirmisher, 30 Camel Archer, 25 Pikeman, 15 War Elephant | 0–4–0 | 12.1 s | 88.8 |
| [Medieval combined arms](#medieval-combined) | 30 Pikeman, 30 Crossbowman, 25 Armored Knight, 10 Champion, 5 Mangonel | 40 Champion, 30 Hussar, 20 Crossbowman, 10 War Elephant | 0–4–0 | 15.8 s | 60.5 |
| [Muskets and cannon vs knights](#gunpowder-vs-medieval) | 60 Musketeer, 25 Dragoon, 15 Field Cannon | 40 Armored Knight, 30 Champion, 30 Crossbowman | 4–0–0 | 15.4 s | 70.5 |
| [Armour vs anti-armour infantry](#modern-combined) | 20 Main Battle Tank, 30 Mechanized Infantry, 30 Machine Gunner, 10 Anti-Air Flak Gun, 10 Precision Artillery | 30 Anti-Tank Rocket Squad, 20 Attack Helicopter, 20 Sniper, 30 Commando | 4–0–0 | 13.5 s | 28.0 |
| [Every unit type, mirror](#mass-all-mirror) | 12 Clubman, 11 Spearman, 11 Archer, 11 War Chariot, 11 Heavy Cavalry, 11 Musketeer, 11 Field Cannon, 11 Armored Car, 11 Main Battle Tank, 11 Precision Artillery, 11 Autonomous Drone, 11 Singularity Mech, 11 Fighter Jet, 11 Stealth Bomber, 11 Hand Cannoneer, 11 Rifleman, 11 Sniper, 11 Machine Gunner, 11 Rail Sniper, 11 Horse Archer, 11 Armored Knight, 11 Dragoon, 11 Mounted Rifleman, 11 Mechanized Infantry, 11 Hover Cavalry, 11 Battering Ram, 11 Mangonel, 11 Trebuchet, 11 Bombard Cannon, 11 Pikeman, 11 Champion, 11 Elite Skirmisher, 11 Crossbowman, 11 Grenadier, 11 Anti-Tank Rocket Squad, 5 Monk, 11 Hussar, 11 Paladin, 11 Camel Rider, 11 Camel Archer, 11 War Elephant, 5 General, 11 Commando, 5 Supply Wagon, 11 Flamethrower, 11 Anti-Air Flak Gun, 11 Attack Helicopter | 12 Clubman, 11 Spearman, 11 Archer, 11 War Chariot, 11 Heavy Cavalry, 11 Musketeer, 11 Field Cannon, 11 Armored Car, 11 Main Battle Tank, 11 Precision Artillery, 11 Autonomous Drone, 11 Singularity Mech, 11 Fighter Jet, 11 Stealth Bomber, 11 Hand Cannoneer, 11 Rifleman, 11 Sniper, 11 Machine Gunner, 11 Rail Sniper, 11 Horse Archer, 11 Armored Knight, 11 Dragoon, 11 Mounted Rifleman, 11 Mechanized Infantry, 11 Hover Cavalry, 11 Battering Ram, 11 Mangonel, 11 Trebuchet, 11 Bombard Cannon, 11 Pikeman, 11 Champion, 11 Elite Skirmisher, 11 Crossbowman, 11 Grenadier, 11 Anti-Tank Rocket Squad, 5 Monk, 11 Hussar, 11 Paladin, 11 Camel Rider, 11 Camel Archer, 11 War Elephant, 5 General, 11 Commando, 5 Supply Wagon, 11 Flamethrower, 11 Anti-Air Flak Gun, 11 Attack Helicopter | 2–2–0 | 21.7 s | 46.0 |
| [Every unit type: shock army vs fire army](#mass-all-melee-vs-ranged) | 18 Clubman, 18 Spearman, 7 Archer, 7 War Chariot, 18 Heavy Cavalry, 7 Musketeer, 7 Field Cannon, 18 Armored Car, 18 Main Battle Tank, 7 Precision Artillery, 18 Autonomous Drone, 18 Singularity Mech, 18 Fighter Jet, 18 Stealth Bomber, 7 Hand Cannoneer, 7 Rifleman, 7 Sniper, 7 Machine Gunner, 7 Rail Sniper, 7 Horse Archer, 18 Armored Knight, 6 Dragoon, 6 Mounted Rifleman, 18 Mechanized Infantry, 6 Hover Cavalry, 6 Battering Ram, 6 Mangonel, 6 Trebuchet, 6 Bombard Cannon, 18 Pikeman, 18 Champion, 6 Elite Skirmisher, 6 Crossbowman, 6 Grenadier, 6 Anti-Tank Rocket Squad, 3 Monk, 18 Hussar, 18 Paladin, 18 Camel Rider, 6 Camel Archer, 18 War Elephant, 3 General, 6 Commando, 3 Supply Wagon, 6 Flamethrower, 6 Anti-Air Flak Gun, 18 Attack Helicopter | 6 Clubman, 6 Spearman, 15 Archer, 15 War Chariot, 6 Heavy Cavalry, 15 Musketeer, 15 Field Cannon, 6 Armored Car, 6 Main Battle Tank, 15 Precision Artillery, 6 Autonomous Drone, 6 Singularity Mech, 6 Fighter Jet, 6 Stealth Bomber, 15 Hand Cannoneer, 15 Rifleman, 15 Sniper, 15 Machine Gunner, 15 Rail Sniper, 15 Horse Archer, 6 Armored Knight, 15 Dragoon, 15 Mounted Rifleman, 6 Mechanized Infantry, 15 Hover Cavalry, 15 Battering Ram, 15 Mangonel, 15 Trebuchet, 15 Bombard Cannon, 6 Pikeman, 6 Champion, 15 Elite Skirmisher, 15 Crossbowman, 15 Grenadier, 15 Anti-Tank Rocket Squad, 2 Monk, 6 Hussar, 5 Paladin, 5 Camel Rider, 15 Camel Archer, 5 War Elephant, 2 General, 15 Commando, 2 Supply Wagon, 15 Flamethrower, 15 Anti-Air Flak Gun, 5 Attack Helicopter | 4–0–0 | 17.3 s | 143.5 |
| [Ancient and medieval vs gunpowder and modern](#mass-ancient-vs-modern) | 24 Clubman, 24 Spearman, 24 Archer, 24 War Chariot, 24 Heavy Cavalry, 24 Hand Cannoneer, 24 Horse Archer, 24 Armored Knight, 24 Battering Ram, 24 Mangonel, 24 Trebuchet, 24 Pikeman, 24 Champion, 23 Elite Skirmisher, 23 Crossbowman, 9 Monk, 23 Hussar, 23 Paladin, 23 Camel Rider, 23 Camel Archer, 23 War Elephant, 9 General, 9 Supply Wagon | 21 Musketeer, 21 Field Cannon, 21 Armored Car, 21 Main Battle Tank, 21 Precision Artillery, 21 Autonomous Drone, 21 Singularity Mech, 21 Fighter Jet, 21 Stealth Bomber, 21 Rifleman, 21 Sniper, 21 Machine Gunner, 21 Rail Sniper, 21 Dragoon, 21 Mounted Rifleman, 21 Mechanized Infantry, 21 Hover Cavalry, 21 Bombard Cannon, 21 Grenadier, 21 Anti-Tank Rocket Squad, 20 Commando, 20 Flamethrower, 20 Anti-Air Flak Gun, 20 Attack Helicopter | 0–4–0 | 10.9 s | 462.5 |
| [Built-in Mass War at 100 per side](#mass-war-100) | 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter | 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter | 0–2–0 | 16.7 s | 20.0 |

<a id="stone-mirror"></a>
## Stone Age: Mirror match (fairness check)

Identical armies. A lopsided result means bias in the simulation, not unit strength.

Live: `?battle=stone_mirror`

- **Blue** (100 units, cost 6800): 60 Clubman, 40 Spearman
- **Red** (100 units, cost 6800): 60 Clubman, 40 Spearman

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 7 | 3% | 5.3 s | 34.8 s |
| Blue right, Red spawned first | Red | 0 v 8 | 3% | 5.3 s | 34.5 s |
| Blue left, Red spawned first | Red | 0 v 24 | 12% | 5.3 s | 27.7 s |
| Blue right, Blue spawned first | Blue | 5 v 0 | 2% | 5.3 s | 36.9 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Clubman | 60.0 | 1.0 | 44.8 | 2772 | 3305 | 46.2 |
| Blue | Spearman | 40.0 | 0.3 | 45.5 | 3142 | 2843 | 78.5 |
| Red | Clubman | 60.0 | 5.3 | 43.5 | 2749 | 3204 | 45.8 |
| Red | Spearman | 40.0 | 4.5 | 55.3 | 3399 | 2709 | 85.0 |

![units alive over time](battle-sim/stone_mirror-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/stone_mirror-positions.svg)

<a id="stone-spear-vs-club"></a>
## Stone Age: Spearmen vs Clubmen

Spearman: 70 HP, 9 attack, 1 armor. Clubman: 55 HP, 7 attack, 0 armor.

Live: `?battle=stone_spear_vs_club`

- **Blue** (100 units, cost 8000): 100 Spearman
- **Red** (100 units, cost 6000): 100 Clubman

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 80 v 0 | 69% | 5.3 s | 19.0 s |
| Blue right, Red spawned first | Blue | 76 v 0 | 69% | 5.3 s | 19.0 s |
| Blue left, Red spawned first | Blue | 77 v 0 | 68% | 5.3 s | 19.1 s |
| Blue right, Blue spawned first | Blue | 78 v 0 | 69% | 5.3 s | 19.5 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Spearman | 100.0 | 77.8 | 100.0 | 5500 | 2355 | 55.0 |
| Red | Clubman | 100.0 | 0.0 | 22.3 | 2355 | 5500 | 23.6 |

![units alive over time](battle-sim/stone_spear_vs_club-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/stone_spear_vs_club-positions.svg)

<a id="stone-raid-villagers"></a>
## Stone Age: Clubmen raid 100 Villagers

Villagers fight back (3 attack, 40 HP), but only against the unit that hit them.

Live: `?battle=stone_raid_villagers`

- **Blue** (100 units, cost 6000): 100 Clubman
- **Red** (100 units, cost 5000): 100 Villager

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 100 v 0 | 90% | 5.7 s | 17.1 s |
| Blue right, Red spawned first | Blue | 100 v 0 | 90% | 5.6 s | 17.1 s |
| Blue left, Red spawned first | Blue | 99 v 0 | 90% | 5.7 s | 17.1 s |
| Blue right, Blue spawned first | Blue | 100 v 0 | 91% | 5.6 s | 17.2 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Clubman | 100.0 | 99.8 | 100.0 | 4000 | 684 | 40.0 |
| Red | Villager | 100.0 | 0.0 | 0.3 | 684 | 4000 | 6.8 |

![units alive over time](battle-sim/stone_raid_villagers-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/stone_raid_villagers-positions.svg)

<a id="pikes-vs-knights"></a>
## Counter: Pikemen vs Knights

Pikeman x1.8 vs cavalry (95 HP, 2 armor) against Knights (210 HP, 7 armor, 28 attack).

Live: `?battle=pikes_vs_knights`

- **Blue** (100 units, cost 11000): 100 Pikeman
- **Red** (100 units, cost 25500): 100 Armored Knight

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 93 | 87% | 4.0 s | 11.7 s |
| Blue right, Red spawned first | Red | 0 v 93 | 87% | 3.9 s | 11.4 s |
| Blue left, Red spawned first | Red | 0 v 95 | 87% | 4.0 s | 11.5 s |
| Blue right, Blue spawned first | Red | 0 v 94 | 86% | 3.9 s | 11.5 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Pikeman | 100.0 | 0.0 | 6.3 | 3301 | 9500 | 33.0 |
| Red | Armored Knight | 100.0 | 93.8 | 100.0 | 9500 | 3301 | 95.0 |

![units alive over time](battle-sim/pikes_vs_knights-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/pikes_vs_knights-positions.svg)

<a id="archers-vs-champions"></a>
## Counter: Archers vs Champions

Archers (range 5, x1.35 vs infantry) against heavy infantry (145 HP, 5 armor).

Live: `?battle=archers_vs_champions`

- **Blue** (100 units, cost 11000): 100 Archer
- **Red** (100 units, cost 16500): 100 Champion

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 73 | 67% | 4.1 s | 15.0 s |
| Blue right, Red spawned first | Red | 0 v 71 | 67% | 4.1 s | 14.9 s |
| Blue left, Red spawned first | Red | 0 v 72 | 67% | 4.1 s | 15.1 s |
| Blue right, Blue spawned first | Red | 0 v 73 | 66% | 4.1 s | 14.9 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Archer | 100.0 | 0.0 | 27.8 | 5190 | 5002 | 51.9 |
| Red | Champion | 100.0 | 72.3 | 100.0 | 5002 | 5190 | 50.0 |

![units alive over time](battle-sim/archers_vs_champions-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/archers_vs_champions-positions.svg)

<a id="classical-combined"></a>
## Iron / Classical: Classical combined arms

Pike wall + archers + camels + elephants against skirmishers, camel archers, pikes and elephants.

Live: `?battle=classical_combined`

- **Blue** (100 units, cost 14400): 40 Pikeman, 30 Archer, 20 Camel Rider, 10 War Elephant
- **Red** (100 units, cost 16550): 30 Elite Skirmisher, 30 Camel Archer, 25 Pikeman, 15 War Elephant

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 89 | 70% | 3.2 s | 12.2 s |
| Blue right, Red spawned first | Red | 0 v 90 | 70% | 3.2 s | 11.9 s |
| Blue left, Red spawned first | Red | 0 v 89 | 70% | 3.2 s | 12.1 s |
| Blue right, Blue spawned first | Red | 0 v 87 | 70% | 3.2 s | 12.1 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Archer | 30.0 | 0.0 | 1.3 | 351 | 1020 | 11.7 |
| Blue | Camel Rider | 20.0 | 0.0 | 0.3 | 735 | 2482 | 36.7 |
| Blue | Pikeman | 40.0 | 0.0 | 2.0 | 887 | 1695 | 22.2 |
| Blue | War Elephant | 10.0 | 0.0 | 4.0 | 1430 | 4096 | 143.0 |
| Red | Camel Archer | 30.0 | 30.0 | 37.0 | 4483 | 0 | 149.4 |
| Red | Pikeman | 25.0 | 15.0 | 7.8 | 864 | 344 | 34.6 |
| Red | Elite Skirmisher | 30.0 | 30.0 | 4.0 | 639 | 0 | 21.3 |
| Red | War Elephant | 15.0 | 13.8 | 46.5 | 3307 | 3059 | 220.4 |

![units alive over time](battle-sim/classical_combined-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/classical_combined-positions.svg)

<a id="medieval-combined"></a>
## Medieval: Medieval combined arms

Pikes, crossbows, knights and mangonels against champions, hussars, crossbows and elephants.

Live: `?battle=medieval_combined`

- **Blue** (100 units, cost 17450): 30 Pikeman, 30 Crossbowman, 25 Armored Knight, 10 Champion, 5 Mangonel
- **Red** (100 units, cost 17300): 40 Champion, 30 Hussar, 20 Crossbowman, 10 War Elephant

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 60 | 49% | 3.0 s | 16.1 s |
| Blue right, Red spawned first | Red | 0 v 60 | 54% | 3.0 s | 15.7 s |
| Blue left, Red spawned first | Red | 0 v 62 | 54% | 3.0 s | 15.3 s |
| Blue right, Blue spawned first | Red | 0 v 60 | 54% | 3.0 s | 16.2 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Champion | 10.0 | 0.0 | 5.5 | 773 | 891 | 77.3 |
| Blue | Crossbowman | 30.0 | 0.0 | 15.0 | 3153 | 1619 | 105.1 |
| Blue | Armored Knight | 25.0 | 0.0 | 9.3 | 2421 | 4467 | 96.8 |
| Blue | Mangonel | 5.0 | 0.0 | 3.8 | 870 | 584 | 174.0 |
| Blue | Pikeman | 30.0 | 0.0 | 6.0 | 981 | 1051 | 32.7 |
| Red | Champion | 40.0 | 32.5 | 23.5 | 1945 | 1573 | 48.6 |
| Red | Crossbowman | 20.0 | 20.0 | 23.8 | 1191 | 0 | 59.6 |
| Red | Hussar | 30.0 | 0.0 | 10.8 | 2398 | 4205 | 79.9 |
| Red | War Elephant | 10.0 | 8.0 | 37.3 | 3077 | 2419 | 307.7 |

![units alive over time](battle-sim/medieval_combined-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/medieval_combined-positions.svg)

<a id="gunpowder-vs-medieval"></a>
## Gunpowder vs Medieval: Muskets and cannon vs knights

A gunpowder army against a medieval one of the same size.

Live: `?battle=gunpowder_vs_medieval`

- **Blue** (100 units, cost 19125): 60 Musketeer, 25 Dragoon, 15 Field Cannon
- **Red** (100 units, cost 19500): 40 Armored Knight, 30 Champion, 30 Crossbowman

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 69 v 0 | 61% | 2.5 s | 15.7 s |
| Blue right, Red spawned first | Blue | 70 v 0 | 60% | 2.5 s | 15.5 s |
| Blue left, Red spawned first | Blue | 71 v 0 | 59% | 2.5 s | 15.1 s |
| Blue right, Blue spawned first | Blue | 72 v 0 | 63% | 2.5 s | 15.3 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Dragoon | 25.0 | 2.8 | 19.0 | 4504 | 3578 | 180.2 |
| Blue | Field Cannon | 15.0 | 15.0 | 15.8 | 1479 | 0 | 98.6 |
| Blue | Musketeer | 60.0 | 52.8 | 65.3 | 9020 | 872 | 150.3 |
| Red | Champion | 30.0 | 0.0 | 6.3 | 1083 | 4350 | 36.1 |
| Red | Crossbowman | 30.0 | 0.0 | 16.0 | 1996 | 2253 | 66.5 |
| Red | Armored Knight | 40.0 | 0.0 | 7.3 | 1371 | 8400 | 34.3 |

![units alive over time](battle-sim/gunpowder_vs_medieval-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/gunpowder_vs_medieval-positions.svg)

<a id="modern-combined"></a>
## Modern: Armour vs anti-armour infantry

Tanks, IFVs, machine guns, AA and artillery against anti-tank squads, helicopters, snipers and commandos.

Live: `?battle=modern_combined`

- **Blue** (100 units, cost 42800): 20 Main Battle Tank, 30 Mechanized Infantry, 30 Machine Gunner, 10 Anti-Air Flak Gun, 10 Precision Artillery
- **Red** (100 units, cost 40350): 30 Anti-Tank Rocket Squad, 20 Attack Helicopter, 20 Sniper, 30 Commando

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 23 v 0 | 18% | 1.5 s | 14.0 s |
| Blue right, Red spawned first | Blue | 33 v 0 | 23% | 1.5 s | 13.1 s |
| Blue left, Red spawned first | Blue | 23 v 0 | 18% | 1.5 s | 14.0 s |
| Blue right, Blue spawned first | Blue | 33 v 0 | 23% | 1.5 s | 13.1 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Anti-Air Flak Gun | 10.0 | 10.0 | 33.5 | 2785 | 93 | 278.5 |
| Blue | Precision Artillery | 10.0 | 10.0 | 5.5 | 407 | 106 | 40.7 |
| Blue | Main Battle Tank | 20.0 | 0.0 | 7.5 | 2954 | 8400 | 147.7 |
| Blue | Machine Gunner | 30.0 | 7.5 | 28.5 | 4212 | 3073 | 140.4 |
| Blue | Mechanized Infantry | 30.0 | 0.5 | 25.0 | 5651 | 9412 | 188.4 |
| Red | Anti-Tank Rocket Squad | 30.0 | 0.0 | 15.0 | 3409 | 3750 | 113.6 |
| Red | Attack Helicopter | 20.0 | 0.0 | 15.5 | 6371 | 5800 | 318.5 |
| Red | Commando | 30.0 | 0.0 | 19.5 | 5635 | 4523 | 187.8 |
| Red | Sniper | 20.0 | 0.0 | 22.0 | 5670 | 1935 | 283.5 |

![units alive over time](battle-sim/modern_combined-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/modern_combined-positions.svg)

<a id="mass-all-mirror"></a>
## 500 v 500: Every unit type, mirror

Both armies field all 47 land and air unit types from Stone Age to Singularity, in the same numbers.

Live: `?battle=mass_all_mirror`

- **Blue** (500 units, cost 164600): 12 Clubman, 11 Spearman, 11 Archer, 11 War Chariot, 11 Heavy Cavalry, 11 Musketeer, 11 Field Cannon, 11 Armored Car, 11 Main Battle Tank, 11 Precision Artillery, 11 Autonomous Drone, 11 Singularity Mech, 11 Fighter Jet, 11 Stealth Bomber, 11 Hand Cannoneer, 11 Rifleman, 11 Sniper, 11 Machine Gunner, 11 Rail Sniper, 11 Horse Archer, 11 Armored Knight, 11 Dragoon, 11 Mounted Rifleman, 11 Mechanized Infantry, 11 Hover Cavalry, 11 Battering Ram, 11 Mangonel, 11 Trebuchet, 11 Bombard Cannon, 11 Pikeman, 11 Champion, 11 Elite Skirmisher, 11 Crossbowman, 11 Grenadier, 11 Anti-Tank Rocket Squad, 5 Monk, 11 Hussar, 11 Paladin, 11 Camel Rider, 11 Camel Archer, 11 War Elephant, 5 General, 11 Commando, 5 Supply Wagon, 11 Flamethrower, 11 Anti-Air Flak Gun, 11 Attack Helicopter
- **Red** (500 units, cost 164600): 12 Clubman, 11 Spearman, 11 Archer, 11 War Chariot, 11 Heavy Cavalry, 11 Musketeer, 11 Field Cannon, 11 Armored Car, 11 Main Battle Tank, 11 Precision Artillery, 11 Autonomous Drone, 11 Singularity Mech, 11 Fighter Jet, 11 Stealth Bomber, 11 Hand Cannoneer, 11 Rifleman, 11 Sniper, 11 Machine Gunner, 11 Rail Sniper, 11 Horse Archer, 11 Armored Knight, 11 Dragoon, 11 Mounted Rifleman, 11 Mechanized Infantry, 11 Hover Cavalry, 11 Battering Ram, 11 Mangonel, 11 Trebuchet, 11 Bombard Cannon, 11 Pikeman, 11 Champion, 11 Elite Skirmisher, 11 Crossbowman, 11 Grenadier, 11 Anti-Tank Rocket Squad, 5 Monk, 11 Hussar, 11 Paladin, 11 Camel Rider, 11 Camel Archer, 11 War Elephant, 5 General, 11 Commando, 5 Supply Wagon, 11 Flamethrower, 11 Anti-Air Flak Gun, 11 Attack Helicopter

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 56 | 10% | 1.0 s | 20.4 s |
| Blue right, Red spawned first | Blue | 42 v 0 | 7% | 1.0 s | 23.1 s |
| Blue left, Red spawned first | Red | 0 v 55 | 9% | 1.0 s | 20.9 s |
| Blue right, Blue spawned first | Blue | 31 v 0 | 6% | 1.0 s | 22.6 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Anti-Air Flak Gun | 11.0 | 1.3 | 31.0 | 7283 | 2253 | 662.1 |
| Blue | Anti-Tank Rocket Squad | 11.0 | 0.0 | 10.3 | 2371 | 1389 | 215.5 |
| Blue | Archer | 11.0 | 0.0 | 0.3 | 243 | 558 | 22.1 |
| Blue | Armored Car | 11.0 | 0.0 | 3.5 | 639 | 2310 | 58.1 |
| Blue | Precision Artillery | 11.0 | 0.5 | 13.3 | 1734 | 2353 | 157.6 |
| Blue | Attack Helicopter | 11.0 | 0.0 | 10.8 | 3053 | 3212 | 277.5 |
| Blue | Autonomous Drone | 11.0 | 0.0 | 19.3 | 4869 | 2999 | 442.6 |
| Blue | Battering Ram | 11.0 | 0.5 | 0.0 | 0 | 3054 | 0.0 |
| Blue | Main Battle Tank | 11.0 | 0.5 | 13.5 | 3144 | 4634 | 285.8 |
| Blue | Bombard Cannon | 11.0 | 2.0 | 19.0 | 3307 | 1524 | 300.6 |
| Blue | Camel Archer | 11.0 | 0.0 | 2.0 | 836 | 1378 | 76.0 |
| Blue | Camel Rider | 11.0 | 0.0 | 0.0 | 12 | 1595 | 1.0 |
| Blue | Heavy Cavalry | 11.0 | 0.0 | 0.0 | 12 | 1702 | 1.1 |
| Blue | Champion | 11.0 | 0.0 | 0.0 | 9 | 1595 | 0.8 |
| Blue | Clubman | 12.0 | 0.0 | 0.0 | 0 | 660 | 0.0 |
| Blue | Commando | 11.0 | 0.3 | 34.8 | 5786 | 1781 | 526.0 |
| Blue | Crossbowman | 11.0 | 0.0 | 4.5 | 666 | 828 | 60.6 |
| Blue | Dragoon | 11.0 | 0.0 | 6.0 | 824 | 1665 | 74.9 |
| Blue | Field Cannon | 11.0 | 1.0 | 1.0 | 407 | 1403 | 37.0 |
| Blue | Fighter Jet | 11.0 | 0.0 | 4.5 | 1945 | 2310 | 176.8 |
| Blue | Flamethrower | 11.0 | 0.0 | 0.0 | 35 | 1599 | 3.1 |
| Blue | General | 5.0 | 0.0 | 0.0 | 0 | 1204 | 0.0 |
| Blue | Grenadier | 11.0 | 0.0 | 2.0 | 368 | 1329 | 33.4 |
| Blue | Hand Cannoneer | 11.0 | 0.0 | 1.5 | 134 | 828 | 12.2 |
| Blue | Horse Archer | 11.0 | 0.0 | 0.5 | 209 | 1045 | 19.0 |
| Blue | Hover Cavalry | 11.0 | 0.5 | 51.0 | 8005 | 3888 | 727.7 |
| Blue | Hussar | 11.0 | 0.0 | 0.0 | 5 | 1540 | 0.5 |
| Blue | Armored Knight | 11.0 | 0.0 | 0.0 | 0 | 2310 | 0.0 |
| Blue | Machine Gunner | 11.0 | 0.5 | 21.3 | 3966 | 1490 | 360.6 |
| Blue | Mangonel | 11.0 | 0.8 | 3.8 | 477 | 1348 | 43.4 |
| Blue | Mechanized Infantry | 11.0 | 0.0 | 12.8 | 3397 | 3447 | 308.8 |
| Blue | Monk | 5.0 | 0.0 | 0.0 | 0 | 300 | 0.0 |
| Blue | Mounted Rifleman | 11.0 | 0.0 | 6.0 | 2213 | 1847 | 201.2 |
| Blue | Musketeer | 11.0 | 0.0 | 1.0 | 306 | 943 | 27.8 |
| Blue | Paladin | 11.0 | 0.0 | 0.0 | 0 | 3080 | 0.0 |
| Blue | Pikeman | 11.0 | 0.0 | 0.0 | 0 | 1045 | 0.0 |
| Blue | Rail Sniper | 11.0 | 3.5 | 62.0 | 9776 | 1179 | 888.7 |
| Blue | Rifleman | 11.0 | 0.0 | 9.8 | 1704 | 1188 | 154.9 |
| Blue | Singularity Mech | 11.0 | 0.8 | 63.8 | 13783 | 11989 | 1253.0 |
| Blue | Elite Skirmisher | 11.0 | 0.0 | 0.5 | 250 | 722 | 22.8 |
| Blue | Sniper | 11.0 | 2.3 | 34.8 | 5720 | 946 | 520.0 |
| Blue | Spearman | 11.0 | 0.0 | 0.0 | 0 | 770 | 0.0 |
| Blue | Stealth Bomber | 11.0 | 0.0 | 6.5 | 2558 | 3532 | 232.5 |
| Blue | Supply Wagon | 5.0 | 0.0 | 0.0 | 0 | 809 | 0.0 |
| Blue | Trebuchet | 11.0 | 4.0 | 21.3 | 3397 | 1436 | 308.8 |
| Blue | War Chariot | 11.0 | 0.0 | 0.0 | 363 | 1213 | 33.0 |
| Blue | War Elephant | 11.0 | 0.0 | 0.5 | 23 | 5060 | 2.1 |
| Red | Anti-Air Flak Gun | 11.0 | 2.8 | 31.5 | 7093 | 1926 | 644.8 |
| Red | Anti-Tank Rocket Squad | 11.0 | 0.0 | 9.5 | 2338 | 1394 | 212.5 |
| Red | Archer | 11.0 | 0.0 | 0.8 | 224 | 560 | 20.4 |
| Red | Armored Car | 11.0 | 0.0 | 1.5 | 831 | 2310 | 75.5 |
| Red | Precision Artillery | 11.0 | 1.0 | 12.0 | 1985 | 2283 | 180.5 |
| Red | Attack Helicopter | 11.0 | 0.0 | 15.0 | 3911 | 3265 | 355.5 |
| Red | Autonomous Drone | 11.0 | 0.0 | 13.8 | 4291 | 2938 | 390.1 |
| Red | Battering Ram | 11.0 | 0.8 | 0.0 | 0 | 3057 | 0.0 |
| Red | Main Battle Tank | 11.0 | 0.0 | 10.0 | 2883 | 4639 | 262.0 |
| Red | Bombard Cannon | 11.0 | 4.8 | 19.5 | 3002 | 1085 | 272.9 |
| Red | Camel Archer | 11.0 | 0.0 | 3.3 | 1012 | 1391 | 92.0 |
| Red | Camel Rider | 11.0 | 0.0 | 0.0 | 12 | 1595 | 1.0 |
| Red | Heavy Cavalry | 11.0 | 0.0 | 0.5 | 3 | 1705 | 0.2 |
| Red | Champion | 11.0 | 0.0 | 0.5 | 13 | 1595 | 1.1 |
| Red | Clubman | 12.0 | 0.0 | 0.0 | 0 | 660 | 0.0 |
| Red | Commando | 11.0 | 1.0 | 38.8 | 6353 | 1719 | 577.6 |
| Red | Crossbowman | 11.0 | 0.0 | 3.8 | 799 | 835 | 72.6 |
| Red | Dragoon | 11.0 | 0.0 | 7.0 | 860 | 1647 | 78.2 |
| Red | Field Cannon | 11.0 | 1.3 | 1.5 | 388 | 1369 | 35.3 |
| Red | Fighter Jet | 11.0 | 0.0 | 3.0 | 2019 | 2310 | 183.5 |
| Red | Flamethrower | 11.0 | 0.0 | 1.0 | 92 | 1597 | 8.4 |
| Red | General | 5.0 | 0.0 | 0.0 | 0 | 1201 | 0.0 |
| Red | Grenadier | 11.0 | 0.0 | 1.8 | 329 | 1330 | 29.9 |
| Red | Hand Cannoneer | 11.0 | 0.0 | 1.3 | 205 | 827 | 18.6 |
| Red | Horse Archer | 11.0 | 0.0 | 0.8 | 348 | 1046 | 31.7 |
| Red | Hover Cavalry | 11.0 | 0.0 | 44.5 | 7453 | 3973 | 677.6 |
| Red | Hussar | 11.0 | 0.0 | 0.0 | 6 | 1540 | 0.5 |
| Red | Armored Knight | 11.0 | 0.0 | 0.5 | 10 | 2310 | 0.9 |
| Red | Machine Gunner | 11.0 | 0.0 | 22.8 | 3916 | 1567 | 356.0 |
| Red | Mangonel | 11.0 | 1.0 | 2.3 | 577 | 1302 | 52.4 |
| Red | Mechanized Infantry | 11.0 | 0.0 | 17.8 | 3628 | 3535 | 329.8 |
| Red | Monk | 5.0 | 0.3 | 0.0 | 0 | 285 | 0.0 |
| Red | Mounted Rifleman | 11.0 | 0.0 | 10.8 | 2524 | 1848 | 229.5 |
| Red | Musketeer | 11.0 | 0.0 | 0.8 | 311 | 945 | 28.3 |
| Red | Paladin | 11.0 | 0.0 | 0.0 | 0 | 3080 | 0.0 |
| Red | Pikeman | 11.0 | 0.0 | 0.0 | 0 | 1045 | 0.0 |
| Red | Rail Sniper | 11.0 | 5.3 | 71.8 | 10958 | 953 | 996.2 |
| Red | Rifleman | 11.0 | 0.0 | 8.0 | 1544 | 1179 | 140.4 |
| Red | Singularity Mech | 11.0 | 0.0 | 67.0 | 13511 | 12159 | 1228.2 |
| Red | Elite Skirmisher | 11.0 | 0.0 | 1.0 | 294 | 720 | 26.8 |
| Red | Sniper | 11.0 | 4.3 | 32.0 | 6118 | 682 | 556.2 |
| Red | Spearman | 11.0 | 0.0 | 0.0 | 0 | 770 | 0.0 |
| Red | Stealth Bomber | 11.0 | 0.0 | 6.8 | 2193 | 3520 | 199.4 |
| Red | Supply Wagon | 5.0 | 0.0 | 0.0 | 0 | 806 | 0.0 |
| Red | Trebuchet | 11.0 | 5.5 | 19.0 | 3061 | 1053 | 278.3 |
| Red | War Chariot | 11.0 | 0.0 | 0.0 | 182 | 1211 | 16.5 |
| Red | War Elephant | 11.0 | 0.0 | 0.5 | 15 | 5060 | 1.3 |

![units alive over time](battle-sim/mass_all_mirror-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/mass_all_mirror-positions.svg)

<a id="mass-all-melee-vs-ranged"></a>
## 500 v 500: Every unit type: shock army vs fire army

Both armies have every unit type. Blue leans on melee, cavalry and armour (x3); Red on ranged, firearms and siege (x3).

Live: `?battle=mass_all_melee_vs_ranged`

- **Blue** (500 units, cost 176380): 18 Clubman, 18 Spearman, 7 Archer, 7 War Chariot, 18 Heavy Cavalry, 7 Musketeer, 7 Field Cannon, 18 Armored Car, 18 Main Battle Tank, 7 Precision Artillery, 18 Autonomous Drone, 18 Singularity Mech, 18 Fighter Jet, 18 Stealth Bomber, 7 Hand Cannoneer, 7 Rifleman, 7 Sniper, 7 Machine Gunner, 7 Rail Sniper, 7 Horse Archer, 18 Armored Knight, 6 Dragoon, 6 Mounted Rifleman, 18 Mechanized Infantry, 6 Hover Cavalry, 6 Battering Ram, 6 Mangonel, 6 Trebuchet, 6 Bombard Cannon, 18 Pikeman, 18 Champion, 6 Elite Skirmisher, 6 Crossbowman, 6 Grenadier, 6 Anti-Tank Rocket Squad, 3 Monk, 18 Hussar, 18 Paladin, 18 Camel Rider, 6 Camel Archer, 18 War Elephant, 3 General, 6 Commando, 3 Supply Wagon, 6 Flamethrower, 6 Anti-Air Flak Gun, 18 Attack Helicopter
- **Red** (500 units, cost 156845): 6 Clubman, 6 Spearman, 15 Archer, 15 War Chariot, 6 Heavy Cavalry, 15 Musketeer, 15 Field Cannon, 6 Armored Car, 6 Main Battle Tank, 15 Precision Artillery, 6 Autonomous Drone, 6 Singularity Mech, 6 Fighter Jet, 6 Stealth Bomber, 15 Hand Cannoneer, 15 Rifleman, 15 Sniper, 15 Machine Gunner, 15 Rail Sniper, 15 Horse Archer, 6 Armored Knight, 15 Dragoon, 15 Mounted Rifleman, 6 Mechanized Infantry, 15 Hover Cavalry, 15 Battering Ram, 15 Mangonel, 15 Trebuchet, 15 Bombard Cannon, 6 Pikeman, 6 Champion, 15 Elite Skirmisher, 15 Crossbowman, 15 Grenadier, 15 Anti-Tank Rocket Squad, 2 Monk, 6 Hussar, 5 Paladin, 5 Camel Rider, 15 Camel Archer, 5 War Elephant, 2 General, 15 Commando, 2 Supply Wagon, 15 Flamethrower, 15 Anti-Air Flak Gun, 5 Attack Helicopter

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 149 v 0 | 32% | 1.0 s | 16.8 s |
| Blue right, Red spawned first | Blue | 144 v 0 | 33% | 1.0 s | 17.2 s |
| Blue left, Red spawned first | Blue | 144 v 0 | 32% | 1.0 s | 16.8 s |
| Blue right, Blue spawned first | Blue | 137 v 0 | 32% | 1.0 s | 18.6 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Anti-Air Flak Gun | 6.0 | 5.5 | 15.0 | 2111 | 105 | 351.9 |
| Blue | Anti-Tank Rocket Squad | 6.0 | 3.3 | 2.0 | 212 | 344 | 35.4 |
| Blue | Archer | 7.0 | 3.0 | 0.0 | 32 | 200 | 4.6 |
| Blue | Armored Car | 18.0 | 0.0 | 8.3 | 1513 | 3796 | 84.1 |
| Blue | Precision Artillery | 7.0 | 7.0 | 0.0 | 33 | 0 | 4.6 |
| Blue | Attack Helicopter | 18.0 | 1.8 | 29.5 | 5847 | 5198 | 324.8 |
| Blue | Autonomous Drone | 18.0 | 2.0 | 52.5 | 11450 | 4719 | 636.1 |
| Blue | Battering Ram | 6.0 | 6.0 | 0.0 | 0 | 0 | 0.0 |
| Blue | Main Battle Tank | 18.0 | 5.5 | 24.0 | 5009 | 6491 | 278.3 |
| Blue | Bombard Cannon | 6.0 | 6.0 | 0.8 | 109 | 0 | 18.1 |
| Blue | Camel Archer | 6.0 | 0.0 | 2.0 | 304 | 750 | 50.6 |
| Blue | Camel Rider | 18.0 | 0.0 | 0.0 | 0 | 2610 | 0.0 |
| Blue | Heavy Cavalry | 18.0 | 0.0 | 0.0 | 0 | 2790 | 0.0 |
| Blue | Champion | 18.0 | 0.5 | 0.0 | 0 | 2537 | 0.0 |
| Blue | Clubman | 18.0 | 0.5 | 0.0 | 0 | 963 | 0.0 |
| Blue | Commando | 6.0 | 5.8 | 23.0 | 3831 | 101 | 638.5 |
| Blue | Crossbowman | 6.0 | 3.3 | 0.8 | 81 | 207 | 13.4 |
| Blue | Dragoon | 6.0 | 0.0 | 2.5 | 566 | 900 | 94.3 |
| Blue | Field Cannon | 7.0 | 7.0 | 0.0 | 0 | 0 | 0.0 |
| Blue | Fighter Jet | 18.0 | 0.0 | 12.3 | 2635 | 3811 | 146.4 |
| Blue | Flamethrower | 6.0 | 4.0 | 0.0 | 0 | 320 | 0.0 |
| Blue | General | 3.0 | 0.8 | 0.0 | 0 | 579 | 0.0 |
| Blue | Grenadier | 6.0 | 3.5 | 0.0 | 0 | 300 | 0.0 |
| Blue | Hand Cannoneer | 7.0 | 4.5 | 0.0 | 0 | 188 | 0.0 |
| Blue | Horse Archer | 7.0 | 0.0 | 0.3 | 102 | 665 | 14.5 |
| Blue | Hover Cavalry | 6.0 | 4.0 | 30.8 | 5217 | 788 | 869.6 |
| Blue | Hussar | 18.0 | 0.0 | 0.0 | 0 | 2512 | 0.0 |
| Blue | Armored Knight | 18.0 | 0.0 | 0.0 | 0 | 3780 | 0.0 |
| Blue | Machine Gunner | 7.0 | 5.3 | 0.0 | 151 | 247 | 21.6 |
| Blue | Mangonel | 6.0 | 6.0 | 0.0 | 0 | 0 | 0.0 |
| Blue | Mechanized Infantry | 18.0 | 3.3 | 38.0 | 8192 | 5035 | 455.1 |
| Blue | Monk | 3.0 | 3.0 | 0.0 | 0 | 0 | 0.0 |
| Blue | Mounted Rifleman | 6.0 | 1.5 | 11.3 | 1754 | 822 | 292.4 |
| Blue | Musketeer | 7.0 | 4.5 | 0.5 | 79 | 213 | 11.3 |
| Blue | Paladin | 18.0 | 0.0 | 0.0 | 0 | 5040 | 0.0 |
| Blue | Pikeman | 18.0 | 0.0 | 0.0 | 0 | 1713 | 0.0 |
| Blue | Rail Sniper | 7.0 | 7.0 | 30.0 | 4450 | 0 | 635.8 |
| Blue | Rifleman | 7.0 | 5.0 | 1.0 | 352 | 244 | 50.3 |
| Blue | Singularity Mech | 18.0 | 14.0 | 180.5 | 24393 | 6683 | 1355.2 |
| Blue | Elite Skirmisher | 6.0 | 1.8 | 0.0 | 2 | 276 | 0.3 |
| Blue | Sniper | 7.0 | 7.0 | 15.8 | 2020 | 9 | 288.6 |
| Blue | Spearman | 18.0 | 1.5 | 0.0 | 0 | 1155 | 0.0 |
| Blue | Stealth Bomber | 18.0 | 2.0 | 19.5 | 4109 | 5298 | 228.3 |
| Blue | Supply Wagon | 3.0 | 1.5 | 0.0 | 0 | 241 | 0.0 |
| Blue | Trebuchet | 6.0 | 6.0 | 0.0 | 0 | 0 | 0.0 |
| Blue | War Chariot | 7.0 | 0.5 | 0.0 | 5 | 715 | 0.7 |
| Blue | War Elephant | 18.0 | 0.0 | 0.0 | 0 | 8279 | 0.0 |
| Red | Anti-Air Flak Gun | 15.0 | 0.0 | 33.0 | 6277 | 3306 | 418.5 |
| Red | Anti-Tank Rocket Squad | 15.0 | 0.0 | 13.8 | 2922 | 1899 | 194.8 |
| Red | Archer | 15.0 | 0.0 | 0.0 | 265 | 752 | 17.6 |
| Red | Armored Car | 6.0 | 0.0 | 1.0 | 484 | 1260 | 80.6 |
| Red | Precision Artillery | 15.0 | 0.0 | 11.8 | 2294 | 3309 | 153.0 |
| Red | Attack Helicopter | 5.0 | 0.0 | 1.0 | 970 | 1450 | 193.9 |
| Red | Autonomous Drone | 6.0 | 0.0 | 5.8 | 2181 | 1580 | 363.4 |
| Red | Battering Ram | 15.0 | 0.0 | 0.0 | 0 | 4351 | 0.0 |
| Red | Main Battle Tank | 6.0 | 0.0 | 6.8 | 1273 | 2528 | 212.1 |
| Red | Bombard Cannon | 15.0 | 0.0 | 12.5 | 2887 | 2489 | 192.5 |
| Red | Camel Archer | 15.0 | 0.0 | 3.5 | 855 | 1881 | 57.0 |
| Red | Camel Rider | 5.0 | 0.0 | 0.0 | 0 | 725 | 0.0 |
| Red | Heavy Cavalry | 6.0 | 0.0 | 0.0 | 0 | 930 | 0.0 |
| Red | Champion | 6.0 | 0.0 | 0.0 | 0 | 870 | 0.0 |
| Red | Clubman | 6.0 | 0.0 | 0.0 | 0 | 330 | 0.0 |
| Red | Commando | 15.0 | 0.0 | 29.8 | 6525 | 2375 | 435.0 |
| Red | Crossbowman | 15.0 | 0.0 | 4.3 | 1141 | 1131 | 76.0 |
| Red | Dragoon | 15.0 | 0.0 | 6.3 | 926 | 2250 | 61.7 |
| Red | Field Cannon | 15.0 | 0.0 | 3.3 | 829 | 2100 | 55.3 |
| Red | Fighter Jet | 6.0 | 0.0 | 2.5 | 669 | 1260 | 111.4 |
| Red | Flamethrower | 15.0 | 0.0 | 2.0 | 437 | 2175 | 29.1 |
| Red | General | 2.0 | 0.0 | 0.0 | 0 | 481 | 0.0 |
| Red | Grenadier | 15.0 | 0.0 | 3.3 | 601 | 1802 | 40.1 |
| Red | Hand Cannoneer | 15.0 | 0.0 | 1.0 | 305 | 1125 | 20.3 |
| Red | Horse Archer | 15.0 | 0.0 | 0.5 | 197 | 1425 | 13.1 |
| Red | Hover Cavalry | 15.0 | 0.0 | 47.5 | 8343 | 5227 | 556.2 |
| Red | Hussar | 6.0 | 0.0 | 0.0 | 12 | 840 | 2.0 |
| Red | Armored Knight | 6.0 | 0.0 | 0.0 | 0 | 1260 | 0.0 |
| Red | Machine Gunner | 15.0 | 0.0 | 28.0 | 5423 | 2103 | 361.5 |
| Red | Mangonel | 15.0 | 0.0 | 4.5 | 1100 | 1951 | 73.3 |
| Red | Mechanized Infantry | 6.0 | 0.0 | 2.0 | 1400 | 1860 | 233.3 |
| Red | Monk | 2.0 | 0.0 | 0.0 | 0 | 120 | 0.0 |
| Red | Mounted Rifleman | 15.0 | 0.0 | 11.3 | 2757 | 2492 | 183.8 |
| Red | Musketeer | 15.0 | 0.0 | 5.3 | 801 | 1280 | 53.4 |
| Red | Paladin | 5.0 | 0.0 | 0.0 | 0 | 1400 | 0.0 |
| Red | Pikeman | 6.0 | 0.0 | 0.0 | 0 | 570 | 0.0 |
| Red | Rail Sniper | 15.0 | 0.0 | 48.8 | 9876 | 2291 | 658.4 |
| Red | Rifleman | 15.0 | 0.0 | 8.8 | 2108 | 1589 | 140.5 |
| Red | Singularity Mech | 6.0 | 0.0 | 13.8 | 5500 | 5923 | 916.7 |
| Red | Elite Skirmisher | 15.0 | 0.0 | 0.0 | 288 | 977 | 19.2 |
| Red | Sniper | 15.0 | 0.0 | 25.3 | 6042 | 1475 | 402.8 |
| Red | Spearman | 6.0 | 0.0 | 0.0 | 0 | 420 | 0.0 |
| Red | Stealth Bomber | 6.0 | 0.0 | 2.8 | 988 | 1920 | 164.7 |
| Red | Supply Wagon | 2.0 | 0.0 | 0.0 | 0 | 321 | 0.0 |
| Red | Trebuchet | 15.0 | 0.0 | 15.8 | 3584 | 2810 | 238.9 |
| Red | War Chariot | 15.0 | 0.0 | 1.3 | 370 | 1645 | 24.7 |
| Red | War Elephant | 5.0 | 0.0 | 0.0 | 0 | 2300 | 0.0 |

![units alive over time](battle-sim/mass_all_melee_vs_ranged-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/mass_all_melee_vs_ranged-positions.svg)

<a id="mass-ancient-vs-modern"></a>
## 500 v 500: Ancient and medieval vs gunpowder and modern

Blue: every unit type from the Stone Age to the Medieval era (23 types). Red: every type from Gunpowder to Singularity (24 types).

Live: `?battle=mass_ancient_vs_modern`

- **Blue** (500 units, cost 100415): 24 Clubman, 24 Spearman, 24 Archer, 24 War Chariot, 24 Heavy Cavalry, 24 Hand Cannoneer, 24 Horse Archer, 24 Armored Knight, 24 Battering Ram, 24 Mangonel, 24 Trebuchet, 24 Pikeman, 24 Champion, 23 Elite Skirmisher, 23 Crossbowman, 9 Monk, 23 Hussar, 23 Paladin, 23 Camel Rider, 23 Camel Archer, 23 War Elephant, 9 General, 9 Supply Wagon
- **Red** (500 units, cost 222140): 21 Musketeer, 21 Field Cannon, 21 Armored Car, 21 Main Battle Tank, 21 Precision Artillery, 21 Autonomous Drone, 21 Singularity Mech, 21 Fighter Jet, 21 Stealth Bomber, 21 Rifleman, 21 Sniper, 21 Machine Gunner, 21 Rail Sniper, 21 Dragoon, 21 Mounted Rifleman, 21 Mechanized Infantry, 21 Hover Cavalry, 21 Bombard Cannon, 21 Grenadier, 21 Anti-Tank Rocket Squad, 20 Commando, 20 Flamethrower, 20 Anti-Air Flak Gun, 20 Attack Helicopter

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Red | 0 v 461 | 93% | 1.3 s | 10.9 s |
| Blue right, Red spawned first | Red | 0 v 465 | 93% | 1.3 s | 10.9 s |
| Blue left, Red spawned first | Red | 0 v 462 | 93% | 1.3 s | 10.9 s |
| Blue right, Blue spawned first | Red | 0 v 462 | 93% | 1.3 s | 10.9 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Archer | 24.0 | 0.0 | 0.5 | 455 | 1206 | 18.9 |
| Blue | Battering Ram | 24.0 | 0.0 | 0.0 | 0 | 6966 | 0.0 |
| Blue | Camel Archer | 23.0 | 0.0 | 6.3 | 1855 | 2894 | 80.7 |
| Blue | Camel Rider | 23.0 | 0.0 | 0.0 | 74 | 3335 | 3.2 |
| Blue | Heavy Cavalry | 24.0 | 0.0 | 0.5 | 94 | 3720 | 3.9 |
| Blue | Champion | 24.0 | 0.0 | 0.0 | 64 | 3480 | 2.7 |
| Blue | Clubman | 24.0 | 0.0 | 0.0 | 4 | 1320 | 0.2 |
| Blue | Crossbowman | 23.0 | 0.0 | 2.5 | 1262 | 1738 | 54.9 |
| Blue | General | 9.0 | 0.0 | 0.0 | 0 | 2163 | 0.0 |
| Blue | Hand Cannoneer | 24.0 | 0.0 | 1.5 | 398 | 1811 | 16.6 |
| Blue | Horse Archer | 24.0 | 0.0 | 0.0 | 771 | 2292 | 32.1 |
| Blue | Hussar | 23.0 | 0.0 | 0.0 | 99 | 3220 | 4.3 |
| Blue | Armored Knight | 24.0 | 0.0 | 0.5 | 173 | 5040 | 7.2 |
| Blue | Mangonel | 24.0 | 0.0 | 3.5 | 1211 | 3124 | 50.5 |
| Blue | Monk | 9.0 | 0.0 | 0.0 | 0 | 541 | 0.0 |
| Blue | Paladin | 23.0 | 0.0 | 0.3 | 204 | 6440 | 8.8 |
| Blue | Pikeman | 24.0 | 0.0 | 0.0 | 39 | 2280 | 1.6 |
| Blue | Elite Skirmisher | 23.0 | 0.0 | 0.3 | 255 | 1504 | 11.1 |
| Blue | Spearman | 24.0 | 0.0 | 0.0 | 7 | 1680 | 0.3 |
| Blue | Supply Wagon | 9.0 | 0.0 | 0.0 | 0 | 1446 | 0.0 |
| Blue | Trebuchet | 24.0 | 0.0 | 19.5 | 4779 | 4461 | 199.1 |
| Blue | War Chariot | 24.0 | 0.0 | 1.5 | 565 | 2644 | 23.5 |
| Blue | War Elephant | 23.0 | 0.0 | 0.8 | 255 | 10580 | 11.1 |
| Red | Anti-Air Flak Gun | 20.0 | 20.0 | 6.0 | 253 | 0 | 12.7 |
| Red | Anti-Tank Rocket Squad | 21.0 | 21.0 | 0.0 | 17 | 0 | 0.8 |
| Red | Armored Car | 21.0 | 14.0 | 21.8 | 4545 | 2376 | 216.4 |
| Red | Precision Artillery | 21.0 | 21.0 | 0.0 | 0 | 0 | 0.0 |
| Red | Attack Helicopter | 20.0 | 15.0 | 36.3 | 5649 | 2402 | 282.4 |
| Red | Autonomous Drone | 21.0 | 20.5 | 68.3 | 14241 | 772 | 678.1 |
| Red | Main Battle Tank | 21.0 | 21.0 | 16.3 | 2817 | 37 | 134.2 |
| Red | Bombard Cannon | 21.0 | 21.0 | 0.0 | 0 | 0 | 0.0 |
| Red | Commando | 20.0 | 20.0 | 26.0 | 2579 | 0 | 129.0 |
| Red | Dragoon | 21.0 | 17.5 | 10.3 | 1059 | 873 | 50.4 |
| Red | Field Cannon | 21.0 | 21.0 | 0.0 | 0 | 0 | 0.0 |
| Red | Fighter Jet | 21.0 | 7.5 | 24.3 | 5997 | 3303 | 285.6 |
| Red | Flamethrower | 20.0 | 20.0 | 0.0 | 0 | 0 | 0.0 |
| Red | Grenadier | 21.0 | 21.0 | 0.0 | 0 | 0 | 0.0 |
| Red | Hover Cavalry | 21.0 | 21.0 | 57.8 | 6193 | 40 | 294.9 |
| Red | Machine Gunner | 21.0 | 21.0 | 1.5 | 160 | 0 | 7.6 |
| Red | Mechanized Infantry | 21.0 | 21.0 | 33.5 | 6949 | 0 | 330.9 |
| Red | Mounted Rifleman | 21.0 | 21.0 | 23.3 | 2308 | 0 | 109.9 |
| Red | Musketeer | 21.0 | 21.0 | 0.3 | 12 | 0 | 0.6 |
| Red | Rail Sniper | 21.0 | 21.0 | 40.3 | 4197 | 0 | 199.9 |
| Red | Rifleman | 21.0 | 21.0 | 1.5 | 144 | 0 | 6.9 |
| Red | Singularity Mech | 21.0 | 21.0 | 95.0 | 10778 | 0 | 513.2 |
| Red | Sniper | 21.0 | 21.0 | 17.3 | 1644 | 0 | 78.3 |
| Red | Stealth Bomber | 21.0 | 13.0 | 20.8 | 4340 | 2760 | 206.7 |

![units alive over time](battle-sim/mass_ancient_vs_modern-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/mass_ancient_vs_modern-positions.svg)

<a id="mass-war-100"></a>
## In-game scenario: Built-in Mass War at 100 per side

The game's own createMassBattleScenario (js/simulation/civWarScenario.js) with perSide 100: its own layout, bases and towers, and the rival AI driving Red.

- **Blue** (100 units, cost 23180): 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter
- **Red** (100 units, cost 23180): 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| run 1 | Red | 0 v 20 | 22% | 1.2 s | 16.7 s |
| run 2 | Red | 0 v 20 | 22% | 1.2 s | 16.7 s |

Per unit type, averaged over the 2 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Anti-Air Flak Gun | 3.0 | 0.0 | 7.0 | 1201 | 661 | 400.4 |
| Blue | Archer | 5.0 | 0.0 | 1.0 | 174 | 250 | 34.8 |
| Blue | Attack Helicopter | 2.0 | 0.0 | 2.0 | 222 | 580 | 111.0 |
| Blue | Main Battle Tank | 3.0 | 0.0 | 2.0 | 912 | 1282 | 303.9 |
| Blue | Bombard Cannon | 3.0 | 0.0 | 3.0 | 619 | 495 | 206.3 |
| Blue | Champion | 7.0 | 0.0 | 0.0 | 0 | 1015 | 0.0 |
| Blue | Crossbowman | 5.0 | 0.0 | 3.0 | 379 | 375 | 75.9 |
| Blue | Dragoon | 4.0 | 0.0 | 3.0 | 387 | 608 | 96.9 |
| Blue | Flamethrower | 4.0 | 0.0 | 0.0 | 0 | 580 | 0.0 |
| Blue | General | 3.0 | 0.0 | 0.0 | 0 | 720 | 0.0 |
| Blue | Horse Archer | 4.0 | 0.0 | 0.0 | 127 | 382 | 31.8 |
| Blue | Armored Knight | 4.0 | 0.0 | 0.0 | 20 | 840 | 5.0 |
| Blue | Machine Gunner | 4.0 | 0.0 | 11.0 | 1923 | 580 | 480.8 |
| Blue | Mechanized Infantry | 3.0 | 0.0 | 10.0 | 1160 | 1031 | 386.7 |
| Blue | Monk | 2.0 | 0.0 | 0.0 | 0 | 123 | 0.0 |
| Blue | Mounted Rifleman | 3.0 | 0.0 | 6.0 | 568 | 495 | 189.2 |
| Blue | Musketeer | 4.0 | 0.0 | 2.0 | 399 | 340 | 99.7 |
| Blue | Pikeman | 7.0 | 0.0 | 0.0 | 7 | 665 | 1.0 |
| Blue | Rifleman | 4.0 | 0.0 | 5.0 | 874 | 422 | 218.6 |
| Blue | Elite Skirmisher | 7.0 | 0.0 | 0.0 | 167 | 455 | 23.9 |
| Blue | Sniper | 4.0 | 0.0 | 22.0 | 2108 | 436 | 527.1 |
| Blue | Supply Wagon | 2.0 | 0.0 | 0.0 | 0 | 324 | 0.0 |
| Blue | swordsman | 7.0 | 0.0 | 0.0 | 0 | 350 | 0.0 |
| Blue | Trebuchet | 3.0 | 0.0 | 3.0 | 766 | 555 | 255.3 |
| Blue | War Elephant | 3.0 | 0.0 | 0.0 | 49 | 1380 | 16.2 |
| Red | Anti-Air Flak Gun | 3.0 | 3.0 | 10.0 | 1333 | 0 | 444.4 |
| Red | Archer | 5.0 | 0.0 | 0.0 | 82 | 250 | 16.4 |
| Red | Attack Helicopter | 2.0 | 0.0 | 5.0 | 1252 | 641 | 626.1 |
| Red | Main Battle Tank | 3.0 | 1.0 | 5.0 | 1087 | 1004 | 362.4 |
| Red | Bombard Cannon | 3.0 | 3.0 | 2.0 | 406 | 0 | 135.5 |
| Red | Champion | 7.0 | 0.0 | 0.0 | 0 | 1015 | 0.0 |
| Red | Crossbowman | 5.0 | 0.0 | 3.0 | 745 | 379 | 148.9 |
| Red | Dragoon | 4.0 | 0.0 | 4.0 | 422 | 609 | 105.5 |
| Red | Flamethrower | 4.0 | 0.0 | 1.0 | 19 | 580 | 4.8 |
| Red | General | 3.0 | 0.0 | 0.0 | 0 | 720 | 0.0 |
| Red | Horse Archer | 4.0 | 0.0 | 0.0 | 71 | 380 | 17.8 |
| Red | Armored Knight | 4.0 | 0.0 | 0.0 | 0 | 840 | 0.0 |
| Red | Machine Gunner | 4.0 | 3.0 | 21.0 | 2487 | 155 | 621.9 |
| Red | Mechanized Infantry | 3.0 | 2.0 | 13.0 | 2042 | 931 | 680.5 |
| Red | Monk | 2.0 | 0.0 | 0.0 | 0 | 121 | 0.0 |
| Red | Mounted Rifleman | 3.0 | 0.0 | 6.0 | 568 | 547 | 189.5 |
| Red | Musketeer | 4.0 | 0.0 | 1.0 | 490 | 341 | 122.6 |
| Red | Pikeman | 7.0 | 0.0 | 0.0 | 7 | 665 | 1.0 |
| Red | Rifleman | 4.0 | 2.0 | 8.0 | 1201 | 272 | 300.3 |
| Red | Elite Skirmisher | 7.0 | 0.0 | 1.0 | 136 | 455 | 19.4 |
| Red | Sniper | 4.0 | 3.0 | 17.0 | 2420 | 109 | 604.9 |
| Red | Supply Wagon | 2.0 | 0.0 | 0.0 | 0 | 309 | 0.0 |
| Red | swordsman | 7.0 | 0.0 | 0.0 | 0 | 350 | 0.0 |
| Red | Trebuchet | 3.0 | 3.0 | 2.0 | 157 | 0 | 52.4 |
| Red | War Elephant | 3.0 | 0.0 | 1.0 | 18 | 1389 | 6.0 |

![units alive over time](battle-sim/mass_war_100-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/mass_war_100-positions.svg)

---

Simulated 50 battles (wall time printed by the tool).
