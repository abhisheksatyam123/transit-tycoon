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
| [Mirror match (fairness check)](#stone-mirror) | 60 Clubman, 40 Spearman | 60 Clubman, 40 Spearman | 3–1–0 | 32.3 s | 11.3 |
| [Spearmen vs Clubmen](#stone-spear-vs-club) | 100 Spearman | 100 Clubman | 4–0–0 | 19.9 s | 76.3 |
| [Clubmen raid 100 Villagers](#stone-raid-villagers) | 100 Clubman | 100 Villager | 4–0–0 | 17.1 s | 99.0 |
| [Pikemen vs Knights](#pikes-vs-knights) | 100 Pikeman | 100 Armored Knight | 0–4–0 | 12.1 s | 92.3 |
| [Archers vs Champions](#archers-vs-champions) | 100 Archer | 100 Champion | 0–4–0 | 15.4 s | 71.0 |
| [Classical combined arms](#classical-combined) | 40 Pikeman, 30 Archer, 20 Camel Rider, 10 War Elephant | 30 Elite Skirmisher, 30 Camel Archer, 25 Pikeman, 15 War Elephant | 0–4–0 | 13.9 s | 76.3 |
| [Medieval combined arms](#medieval-combined) | 30 Pikeman, 30 Crossbowman, 25 Armored Knight, 10 Champion, 5 Mangonel | 40 Champion, 30 Hussar, 20 Crossbowman, 10 War Elephant | 0–4–0 | 19.2 s | 35.5 |
| [Muskets and cannon vs knights](#gunpowder-vs-medieval) | 60 Musketeer, 25 Dragoon, 15 Field Cannon | 40 Armored Knight, 30 Champion, 30 Crossbowman | 4–0–0 | 15.8 s | 54.8 |
| [Armour vs anti-armour infantry](#modern-combined) | 20 Main Battle Tank, 30 Mechanized Infantry, 30 Machine Gunner, 10 Anti-Air Flak Gun, 10 Precision Artillery | 30 Anti-Tank Rocket Squad, 20 Attack Helicopter, 20 Sniper, 30 Commando | 4–0–0 | 17.2 s | 10.5 |
| [Built-in Mass War at 100 per side](#mass-war-100) | 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter | 7 Pikeman, 7 swordsman, 7 Champion, 7 Elite Skirmisher, 5 Archer, 5 Crossbowman, 4 Musketeer, 4 Rifleman, 4 Sniper, 4 Machine Gunner, 4 Flamethrower, 4 Horse Archer, 4 Armored Knight, 4 Dragoon, 3 Mounted Rifleman, 3 War Elephant, 3 Main Battle Tank, 3 Mechanized Infantry, 3 Trebuchet, 3 Bombard Cannon, 3 Anti-Air Flak Gun, 3 General, 2 Monk, 2 Supply Wagon, 2 Attack Helicopter | 0–2–0 | 16.7 s | 20.0 |

<a id="stone-mirror"></a>
## Stone Age: Mirror match (fairness check)

Identical armies. A lopsided result means bias in the simulation, not unit strength.

Live: `?battle=stone_mirror`

- **Blue** (100 units, cost 6800): 60 Clubman, 40 Spearman
- **Red** (100 units, cost 6800): 60 Clubman, 40 Spearman

| Run | Winner | Survivors (Blue v Red) | Winner HP left | First blood | Duration |
|---|---|---|---|---|---|
| Blue left, Blue spawned first | Blue | 6 v 0 | 2% | 5.2 s | 35.7 s |
| Blue right, Red spawned first | Blue | 16 v 0 | 10% | 5.1 s | 30.1 s |
| Blue left, Red spawned first | Red | 0 v 18 | 10% | 5.2 s | 29.0 s |
| Blue right, Blue spawned first | Blue | 5 v 0 | 3% | 5.1 s | 34.5 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Clubman | 60.0 | 0.5 | 38.8 | 2533 | 3298 | 42.2 |
| Blue | Spearman | 40.0 | 6.3 | 56.8 | 3479 | 2638 | 87.0 |
| Red | Clubman | 60.0 | 0.8 | 38.0 | 2547 | 3291 | 42.4 |
| Red | Spearman | 40.0 | 3.8 | 55.3 | 3389 | 2721 | 84.7 |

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
| Blue left, Blue spawned first | Blue | 76 v 0 | 69% | 5.1 s | 20.0 s |
| Blue right, Red spawned first | Blue | 77 v 0 | 67% | 5.0 s | 19.9 s |
| Blue left, Red spawned first | Blue | 76 v 0 | 70% | 5.1 s | 19.4 s |
| Blue right, Blue spawned first | Blue | 76 v 0 | 68% | 5.0 s | 20.2 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Spearman | 100.0 | 76.3 | 100.0 | 5500 | 2348 | 55.0 |
| Red | Clubman | 100.0 | 0.0 | 23.8 | 2348 | 5500 | 23.5 |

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
| Blue left, Blue spawned first | Blue | 100 v 0 | 92% | 5.4 s | 17.4 s |
| Blue right, Red spawned first | Blue | 97 v 0 | 88% | 5.3 s | 16.2 s |
| Blue left, Red spawned first | Blue | 100 v 0 | 92% | 5.4 s | 17.9 s |
| Blue right, Blue spawned first | Blue | 99 v 0 | 88% | 5.3 s | 16.8 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Clubman | 100.0 | 99.0 | 100.0 | 4000 | 687 | 40.0 |
| Red | Villager | 100.0 | 0.0 | 1.0 | 687 | 4000 | 6.9 |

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
| Blue left, Blue spawned first | Red | 0 v 92 | 86% | 3.8 s | 12.0 s |
| Blue right, Red spawned first | Red | 0 v 92 | 87% | 3.8 s | 12.2 s |
| Blue left, Red spawned first | Red | 0 v 93 | 86% | 3.8 s | 12.1 s |
| Blue right, Blue spawned first | Red | 0 v 92 | 87% | 3.8 s | 12.2 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Pikeman | 100.0 | 0.0 | 7.8 | 3339 | 9500 | 33.4 |
| Red | Armored Knight | 100.0 | 92.3 | 100.0 | 9500 | 3339 | 95.0 |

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
| Blue left, Blue spawned first | Red | 0 v 71 | 67% | 3.9 s | 15.3 s |
| Blue right, Red spawned first | Red | 0 v 70 | 66% | 3.9 s | 15.5 s |
| Blue left, Red spawned first | Red | 0 v 71 | 65% | 3.9 s | 15.5 s |
| Blue right, Blue spawned first | Red | 0 v 72 | 66% | 3.9 s | 15.4 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Archer | 100.0 | 0.0 | 29.0 | 5260 | 5000 | 52.6 |
| Red | Champion | 100.0 | 71.0 | 100.0 | 5000 | 5260 | 50.0 |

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
| Blue left, Blue spawned first | Red | 0 v 76 | 73% | 4.5 s | 14.0 s |
| Blue right, Red spawned first | Red | 0 v 77 | 74% | 4.5 s | 13.8 s |
| Blue left, Red spawned first | Red | 0 v 76 | 72% | 4.5 s | 13.9 s |
| Blue right, Blue spawned first | Red | 0 v 76 | 73% | 4.5 s | 13.9 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Archer | 30.0 | 0.0 | 4.5 | 682 | 981 | 22.7 |
| Blue | Camel Rider | 20.0 | 0.0 | 7.0 | 637 | 2013 | 31.9 |
| Blue | Pikeman | 40.0 | 0.0 | 4.5 | 933 | 2838 | 23.3 |
| Blue | War Elephant | 10.0 | 0.0 | 7.3 | 1252 | 4158 | 125.2 |
| Red | Camel Archer | 30.0 | 30.0 | 32.8 | 3183 | 0 | 106.1 |
| Red | Pikeman | 25.0 | 1.3 | 8.3 | 1311 | 2119 | 52.5 |
| Red | Elite Skirmisher | 30.0 | 30.0 | 18.5 | 2525 | 0 | 84.2 |
| Red | War Elephant | 15.0 | 15.0 | 38.0 | 2971 | 1385 | 198.0 |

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
| Blue left, Blue spawned first | Red | 0 v 35 | 32% | 4.2 s | 19.2 s |
| Blue right, Red spawned first | Red | 0 v 33 | 32% | 4.3 s | 19.7 s |
| Blue left, Red spawned first | Red | 0 v 36 | 35% | 4.2 s | 19.2 s |
| Blue right, Blue spawned first | Red | 0 v 38 | 38% | 4.3 s | 18.6 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Champion | 10.0 | 0.0 | 6.3 | 809 | 810 | 80.9 |
| Blue | Crossbowman | 30.0 | 0.0 | 29.8 | 4660 | 1505 | 155.3 |
| Blue | Armored Knight | 25.0 | 0.0 | 21.5 | 4191 | 5077 | 167.6 |
| Blue | Mangonel | 5.0 | 0.0 | 6.5 | 912 | 463 | 182.4 |
| Blue | Pikeman | 30.0 | 0.0 | 0.5 | 558 | 2850 | 18.6 |
| Red | Champion | 40.0 | 6.0 | 33.5 | 4155 | 5263 | 103.9 |
| Red | Crossbowman | 20.0 | 20.0 | 21.8 | 1716 | 0 | 85.8 |
| Red | Hussar | 30.0 | 0.3 | 12.0 | 2470 | 4190 | 82.3 |
| Red | War Elephant | 10.0 | 9.3 | 32.8 | 2364 | 1676 | 236.4 |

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
| Blue left, Blue spawned first | Blue | 60 v 0 | 66% | 2.8 s | 15.3 s |
| Blue right, Red spawned first | Blue | 50 v 0 | 57% | 2.8 s | 16.3 s |
| Blue left, Red spawned first | Blue | 58 v 0 | 66% | 2.8 s | 15.5 s |
| Blue right, Blue spawned first | Blue | 51 v 0 | 58% | 2.8 s | 16.2 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Dragoon | 25.0 | 23.8 | 47.8 | 5084 | 488 | 203.3 |
| Blue | Field Cannon | 15.0 | 15.0 | 17.0 | 1773 | 0 | 118.2 |
| Blue | Musketeer | 60.0 | 16.0 | 35.3 | 8196 | 3940 | 136.6 |
| Red | Champion | 30.0 | 0.0 | 1.5 | 116 | 4350 | 3.9 |
| Red | Crossbowman | 30.0 | 0.0 | 14.5 | 1586 | 2256 | 52.9 |
| Red | Armored Knight | 40.0 | 0.0 | 29.3 | 2726 | 8446 | 68.1 |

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
| Blue left, Blue spawned first | Blue | 15 v 0 | 9% | 1.5 s | 15.5 s |
| Blue right, Red spawned first | Blue | 6 v 0 | 3% | 1.5 s | 18.9 s |
| Blue left, Red spawned first | Blue | 15 v 0 | 9% | 1.5 s | 15.5 s |
| Blue right, Blue spawned first | Blue | 6 v 0 | 3% | 1.5 s | 18.9 s |

Per unit type, averaged over the 4 runs:

| Side | Unit | Fielded | Survived | Kills | Damage dealt | Damage taken | Damage dealt per unit |
|---|---|---|---|---|---|---|---|
| Blue | Anti-Air Flak Gun | 10.0 | 4.0 | 22.0 | 2739 | 1703 | 273.9 |
| Blue | Precision Artillery | 10.0 | 6.5 | 8.0 | 931 | 1048 | 93.1 |
| Blue | Main Battle Tank | 20.0 | 0.0 | 0.5 | 1893 | 8400 | 94.6 |
| Blue | Machine Gunner | 30.0 | 0.0 | 24.5 | 3397 | 4060 | 113.2 |
| Blue | Mechanized Infantry | 30.0 | 0.0 | 45.0 | 7157 | 9535 | 238.6 |
| Red | Anti-Tank Rocket Squad | 30.0 | 0.0 | 13.0 | 3343 | 3750 | 111.4 |
| Red | Attack Helicopter | 20.0 | 0.0 | 15.5 | 8280 | 5822 | 414.0 |
| Red | Commando | 30.0 | 0.0 | 40.5 | 7877 | 4615 | 262.6 |
| Red | Sniper | 20.0 | 0.0 | 20.5 | 5246 | 1928 | 262.3 |

![units alive over time](battle-sim/modern_combined-timeline.svg)

![positions in run 1: start, when 40% of units are down, end](battle-sim/modern_combined-positions.svg)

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

Simulated 38 battles (wall time printed by the tool).
