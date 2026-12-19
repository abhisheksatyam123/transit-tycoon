# Combat damage matrix

> **Generated file. Do not edit by hand.** Regenerate with `bun tools/combat/damage-matrix.mjs`.
> Every damage number is measured by running the real `tickCivCombat` (js/simulation/civCombat.js) for that pair.
> How the numbers come about is explained in [COMBAT_SYSTEM.md](COMBAT_SYSTEM.md).

**Baseline for every number:** no technologies, Recruit (0 kills), no General or Monk nearby, unit is supplied,
units 1 tile apart, game speed 1× = 40 ticks per second. Time-to-kill (TTK) assumes the attacker hits
every cooldown with nothing else interfering: TTK = (hits − 1) × cooldown + time of the first hit.

**Cell format:** `damage per hit · time to kill one full-HP defender`. `–` = cannot damage it.

Civilian units with an `attack` value (Villager, General, Spy, Iron Smith) never look for fights: they only hit back at
the unit that hit them, or attack on a player Attack order. Their rows assume they are fighting. Civilians with no attack
(Monk, carts, wagons, Scholar, …) appear only as defenders.

## 1. Stone Age (the units in the current game)

| Attacker → Defender | Counter | Damage / hit | Hits to kill | Cooldown | Time to kill | With *Tribal Spears* (×1.1 attack) |
|---|---|---|---|---|---|---|
| Villager → Villager (40 HP) | ×1 | 3 | 14 | 30 ticks (0.8s) | 9.8s | 3 dmg, 14 hits, 9.8s |
| Villager → Clubman (55 HP) | ×1 | 3 | 19 | 30 ticks (0.8s) | 13.5s | 3 dmg, 19 hits, 13.5s |
| Villager → Spearman (70 HP) | ×1 | 2 | 35 | 30 ticks (0.8s) | 25.5s | 2 dmg, 35 hits, 25.5s |
| Clubman → Villager (40 HP) | ×1.25 | 9 | 5 | 24 ticks (0.6s) | 2.4s | 10 dmg, 4 hits, 1.8s |
| Clubman → Clubman (55 HP) | ×1 | 7 | 8 | 24 ticks (0.6s) | 4.2s | 8 dmg, 7 hits, 3.6s |
| Clubman → Spearman (70 HP) | ×1 | 6 | 12 | 24 ticks (0.6s) | 6.6s | 7 dmg, 10 hits, 5.4s |
| Spearman → Villager (40 HP) | ×1 | 9 | 5 | 24 ticks (0.6s) | 2.4s | 10 dmg, 4 hits, 1.8s |
| Spearman → Clubman (55 HP) | ×1 | 9 | 7 | 24 ticks (0.6s) | 3.6s | 10 dmg, 6 hits, 3.0s |
| Spearman → Spearman (70 HP) | ×1 | 8 | 9 | 24 ticks (0.6s) | 4.8s | 9 dmg, 8 hits, 4.2s |

Villagers only fight back against the unit that hit them (or on an Attack order), and give up if it gets more than 6 tiles away.
*Tribal Spears* is required to train the Spearman, so any faction that has Spearmen also has ×1.1 attack on **all** its units.

Stone Age defensive buildings against Stone Age units (per volley, no garrison):

| Building | Villager | Clubman | Spearman |
|---|---|---|---|
| Civic Center | 2 × 16 | 2 × 16 | 2 × 15 |
| Watch Tower | 1 × 14 | 1 × 14 | 1 × 13 |

## 2. Same-era matrices

Rows attack, columns defend. Cross-era pairs are in the CSV.

### Stone Age

| Attacker ↓ / Defender → | Villager (40 HP, 0 armor) | Clubman (55 HP, 0 armor) | Spearman (70 HP, 1 armor) |
|---|---|---|---|
| **Villager** (3 atk, 0.8s cd) | 3 · 9.8s | 3 · 13.5s | 2 · 25.5s |
| **Clubman** (7 atk, 0.6s cd) | 9 · 2.4s | 7 · 4.2s | 6 · 6.6s |
| **Spearman** (9 atk, 0.6s cd) | 9 · 2.4s | 9 · 3.6s | 8 · 4.8s |

### Bronze Age

| Attacker ↓ / Defender → | War Chariot (110 HP, 2 armor) | War Galley (160 HP, 2 armor) | Horse Archer (95 HP, 1 armor) | Bullock Cart (85 HP, 1 armor) | Scholar (55 HP, 0 armor) |
|---|---|---|---|---|---|
| **War Chariot** (14 atk, 0.7s cd) | 12 · 6.5s | 12 · 9.3s | 13 · 5.1s | 13 · 4.4s | 14 · 2.3s |
| **War Galley** (14 atk, 0.7s cd) | 12 · 6.5s | 15 · 7.2s | 13 · 5.1s | 13 · 4.4s | 14 · 2.3s |
| **Horse Archer** (11 atk, 0.7s cd) | 9 · 8.0s | 9 · 11.2s | 10 · 6.0s | 13 · 4.1s | 14 · 2.1s |

### Iron / Classical

| Attacker ↓ / Defender → | Archer (50 HP, 0 armor) | Pikeman (95 HP, 2 armor) | Elite Skirmisher (65 HP, 3 armor) | Camel Rider (145 HP, 3 armor) | Camel Archer (125 HP, 2 armor) | War Elephant (460 HP, 8 armor) | General (240 HP, 6 armor) | Iron Smith (75 HP, 2 armor) |
|---|---|---|---|---|---|---|---|---|
| **Archer** (12 atk, 0.7s cd) | 12 · 3.0s | 14 · 4.4s | 9 · 5.1s | 9 · 11.4s | 10 · 8.6s | 4 · 80.0s | 5 · 33.1s | 10 · 5.1s |
| **Pikeman** (12 atk, 0.6s cd) | 12 · 2.4s | 10 · 5.4s | 9 · 4.2s | 19 · 4.2s | 20 · 3.6s | 14 · 19.2s | 5 · 28.2s | 10 · 4.2s |
| **Elite Skirmisher** (9 atk, 0.7s cd) | 17 · 1.5s | 7 · 8.6s | 14 · 2.8s | 6 · 15.8s | 7 · 11.2s | 1 · 298.5s | 2 · 77.5s | 7 · 6.7s |
| **Camel Rider** (18 atk, 0.6s cd) | 18 · 1.1s | 16 · 2.8s | 15 · 2.2s | 32 · 2.2s | 33 · 1.7s | 27 · 9.4s | 9 · 14.3s | 16 · 2.2s |
| **Camel Archer** (17 atk, 0.6s cd) | 17 · 1.4s | 19 · 2.6s | 14 · 2.6s | 25 · 3.2s | 26 · 2.6s | 20 · 13.4s | 8 · 17.6s | 15 · 2.6s |
| **War Elephant** (44 atk, 0.8s cd) | 44 · 0.8s | 64 · 0.8s | 41 · 0.8s | 54 · 1.6s | 55 · 1.6s | 49 · 7.2s | 29 · 6.4s | 42 · 0.8s |
| **General** (12 atk, 0.7s cd) | 14 · 2.0s | 12 · 4.6s | 11 · 3.3s | 11 · 8.5s | 12 · 6.5s | 6 · 49.4s | 6 · 25.4s | 12 · 3.9s |
| **Iron Smith** (4 atk, 0.8s cd) | 4 · 9.0s | 2 · 35.3s | 1 · 48.0s | 1 · 108.0s | 2 · 46.5s | 1 · 344.3s | 1 · 179.3s | 2 · 27.8s |

### Medieval

| Attacker ↓ / Defender → | Heavy Cavalry (155 HP, 4 armor) | Hand Cannoneer (75 HP, 1 armor) | Armored Knight (210 HP, 7 armor) | Battering Ram (290 HP, 8 armor) | Mangonel (130 HP, 2 armor) | Trebuchet (185 HP, 3 armor) | Champion (145 HP, 5 armor) | Crossbowman (75 HP, 2 armor) | Monk (60 HP, 1 armor) | Trade Cart (95 HP, 1 armor) | Hussar (140 HP, 3 armor) | Paladin (280 HP, 9 armor) | Fire Ship (210 HP, 5 armor) | Transport Ship (240 HP, 4 armor) | Spy (85 HP, 1 armor) | Supply Wagon (160 HP, 3 armor) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Heavy Cavalry** (22 atk, 0.6s cd) | 18 · 4.8s | 34 · 1.2s | 15 · 7.8s | 25 · 6.6s | 31 · 2.4s | 30 · 3.6s | 17 · 4.8s | 33 · 1.2s | 21 · 1.2s | 21 · 2.4s | 19 · 4.2s | 13 · 12.6s | 17 · 7.2s | 18 · 7.8s | 21 · 2.4s | 19 · 4.8s |
| **Hand Cannoneer** (22 atk, 0.9s cd) | 22 · 6.4s | 21 · 2.8s | 19 · 10.0s | 14 · 18.1s | 20 · 5.5s | 19 · 8.2s | 27 · 4.6s | 20 · 2.8s | 21 · 1.9s | 21 · 3.7s | 23 · 5.5s | 17 · 14.5s | 17 · 10.9s | 18 · 11.8s | 21 · 3.7s | 19 · 7.3s |
| **Armored Knight** (28 atk, 0.7s cd) | 24 · 3.9s | 45 · 0.7s | 21 · 5.9s | 35 · 5.2s | 41 · 2.0s | 40 · 2.6s | 30 · 2.6s | 44 · 0.7s | 27 · 1.3s | 27 · 2.0s | 25 · 3.3s | 19 · 9.1s | 23 · 5.9s | 24 · 5.9s | 27 · 2.0s | 25 · 3.9s |
| **Battering Ram** (38 atk, 1.1s cd) | 34 · 4.2s | 37 · 2.1s | 31 · 6.3s | 45 · 6.3s | 51 · 2.1s | 50 · 3.2s | 33 · 4.2s | 36 · 2.1s | 37 · 1.1s | 37 · 2.1s | 35 · 3.2s | 29 · 9.5s | 33 · 6.3s | 34 · 7.4s | 37 · 2.1s | 35 · 4.2s |
| **Mangonel** (52 atk, 1.4s cd) | 48 · 4.3s | 75 · 0.1s | 45 · 5.8s | 44 · 8.6s | 50 · 3.0s | 49 · 4.3s | 73 · 1.6s | 75 · 0.1s | 51 · 1.6s | 51 · 1.6s | 49 · 3.0s | 43 · 8.6s | 47 · 5.8s | 48 · 5.8s | 51 · 1.6s | 49 · 4.3s |
| **Trebuchet** (110 atk, 1.9s cd) | 106 · 2.0s | 75 · 0.1s | 103 · 3.9s | 157 · 2.0s | 130 · 0.1s | 162 · 2.0s | 105 · 2.0s | 75 · 0.1s | 60 · 0.1s | 95 · 0.1s | 107 · 2.0s | 101 · 3.9s | 105 · 2.0s | 106 · 3.9s | 85 · 0.1s | 107 · 2.0s |
| **Champion** (23 atk, 0.6s cd) | 19 · 4.4s | 22 · 1.7s | 16 · 7.2s | 15 · 10.5s | 21 · 3.3s | 20 · 5.0s | 26 · 2.8s | 21 · 1.7s | 22 · 1.1s | 22 · 2.2s | 20 · 3.3s | 14 · 10.5s | 18 · 6.1s | 19 · 6.6s | 22 · 1.7s | 20 · 3.9s |
| **Crossbowman** (19 atk, 0.7s cd) | 18 · 5.8s | 18 · 3.0s | 15 · 9.3s | 11 · 18.4s | 17 · 5.1s | 16 · 7.9s | 23 · 4.4s | 17 · 3.0s | 18 · 2.3s | 18 · 3.7s | 19 · 5.1s | 13 · 14.9s | 14 · 10.0s | 15 · 10.7s | 18 · 3.0s | 16 · 6.5s |
| **Hussar** (20 atk, 0.5s cd) | 16 · 4.5s | 34 · 1.0s | 13 · 8.0s | 25 · 5.5s | 31 · 2.0s | 30 · 3.0s | 15 · 4.5s | 33 · 1.0s | 27 · 1.0s | 27 · 1.5s | 17 · 4.0s | 11 · 12.5s | 15 · 6.5s | 16 · 7.0s | 27 · 1.5s | 25 · 3.0s |
| **Paladin** (34 atk, 0.6s cd) | 30 · 3.0s | 53 · 0.6s | 27 · 4.2s | 43 · 3.6s | 49 · 1.2s | 48 · 1.8s | 41 · 1.8s | 52 · 0.6s | 33 · 0.6s | 33 · 1.2s | 31 · 2.4s | 25 · 6.6s | 29 · 4.2s | 30 · 4.2s | 33 · 1.2s | 31 · 3.0s |
| **Fire Ship** (18 atk, 0.3s cd) | 14 · 3.9s | 17 · 1.5s | 11 · 6.7s | 10 · 9.9s | 16 · 2.9s | 15 · 4.3s | 13 · 3.9s | 16 · 1.5s | 17 · 1.1s | 17 · 1.8s | 15 · 3.2s | 9 · 10.9s | 28 · 2.5s | 29 · 2.9s | 17 · 1.5s | 15 · 3.6s |
| **Spy** (14 atk, 0.6s cd) | 10 · 9.0s | 13 · 3.0s | 7 · 17.4s | 6 · 28.8s | 12 · 6.0s | 11 · 9.6s | 9 · 9.6s | 12 · 3.6s | 24 · 1.2s | 24 · 1.8s | 11 · 7.2s | 5 · 33.0s | 9 · 13.8s | 10 · 13.8s | 24 · 1.8s | 22 · 4.2s |

### Gunpowder

| Attacker ↓ / Defender → | Musketeer (85 HP, 2 armor) | Field Cannon (140 HP, 2 armor) | Steam Frigate (340 HP, 6 armor) | Dragoon (150 HP, 4 armor) | Bombard Cannon (165 HP, 4 armor) | Grenadier (120 HP, 4 armor) | Cannon Galleon (290 HP, 4 armor) |
|---|---|---|---|---|---|---|---|
| **Musketeer** (24 atk, 0.8s cd) | 22 · 2.6s | 22 · 5.2s | 18 · 15.4s | 26 · 4.3s | 20 · 6.9s | 20 · 4.3s | 20 · 12.0s |
| **Field Cannon** (48 atk, 1.4s cd) | 46 · 1.5s | 63 · 2.9s | 42 · 11.2s | 44 · 4.3s | 61 · 2.9s | 44 · 2.9s | 44 · 8.4s |
| **Steam Frigate** (36 atk, 0.9s cd) | 34 · 2.0s | 45 · 3.0s | 43 · 6.8s | 32 · 4.0s | 43 · 3.0s | 32 · 3.0s | 45 · 5.8s |
| **Dragoon** (27 atk, 0.8s cd) | 36 · 1.6s | 33 · 3.1s | 21 · 12.1s | 32 · 3.1s | 31 · 3.8s | 34 · 2.3s | 23 · 9.1s |
| **Bombard Cannon** (82 atk, 1.5s cd) | 80 · 1.6s | 140 · 0.1s | 76 · 6.2s | 78 · 1.6s | 144 · 1.6s | 78 · 1.6s | 78 · 4.7s |
| **Grenadier** (38 atk, 0.8s cd) | 36 · 1.9s | 36 · 2.7s | 32 · 8.7s | 34 · 3.5s | 34 · 3.5s | 34 · 2.7s | 34 · 7.0s |
| **Cannon Galleon** (74 atk, 1.6s cd) | 72 · 1.7s | 116 · 1.7s | 68 · 6.3s | 70 · 3.3s | 114 · 1.7s | 70 · 1.7s | 70 · 6.3s |

### Industrial

| Attacker ↓ / Defender → | Rifleman (105 HP, 3 armor) | Mounted Rifleman (165 HP, 4 armor) |
|---|---|---|
| **Rifleman** (32 atk, 0.7s cd) | 37 · 1.5s | 28 · 3.6s |
| **Mounted Rifleman** (34 atk, 0.6s cd) | 46 · 1.2s | 40 · 2.3s |

### Modern

| Attacker ↓ / Defender → | Armored Car (210 HP, 6 armor) | Main Battle Tank (420 HP, 12 armor) | Precision Artillery (220 HP, 5 armor) | Dreadnought Battleship (780 HP, 16 armor) | Fighter Jet (210 HP, 4 armor) | Stealth Bomber (320 HP, 8 armor) | Sniper (95 HP, 2 armor) | Machine Gunner (135 HP, 4 armor) | Rail Sniper (140 HP, 5 armor) | Mechanized Infantry (310 HP, 9 armor) | Hover Cavalry (320 HP, 10 armor) | Anti-Tank Rocket Squad (125 HP, 4 armor) | Commando (150 HP, 5 armor) | Flamethrower (145 HP, 4 armor) | Anti-Air Flak Gun (210 HP, 6 armor) | Attack Helicopter (290 HP, 7 armor) | Aircraft Carrier (1150 HP, 14 armor) | Merchant Cargo Truck (160 HP, 4 armor) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Armored Car** (28 atk, 0.5s cd) | 22 · 4.6s | 16 · 13.1s | 23 · 4.6s | 12 · 32.1s | 24 · 4.1s | 20 · 7.6s | 40 · 1.1s | 38 · 1.6s | 37 · 1.6s | 19 · 8.1s | 18 · 8.6s | 38 · 1.6s | 37 · 2.1s | 38 · 1.6s | 22 · 4.6s | 21 · 6.6s | 14 · 41.1s | 24 · 3.1s |
| **Main Battle Tank** (62 atk, 1.0s cd) | 78 · 2.1s | 72 · 5.1s | 82 · 2.1s | 46 · 16.1s | 58 · 3.1s | 54 · 5.1s | 60 · 1.1s | 58 · 2.1s | 57 · 2.1s | 75 · 4.1s | 52 · 6.1s | 58 · 2.1s | 57 · 2.1s | 58 · 2.1s | 81 · 2.1s | 55 · 5.1s | 48 · 23.1s | 58 · 2.1s |
| **Precision Artillery** (88 atk, 1.6s cd) | 108 · 1.8s | 102 · 6.4s | 127 · 1.8s | 72 · 15.7s | 84 · 3.3s | 80 · 4.8s | 86 · 1.8s | 84 · 1.8s | 83 · 1.8s | 105 · 3.3s | 78 · 6.4s | 84 · 1.8s | 83 · 1.8s | 84 · 1.8s | 126 · 1.8s | 81 · 4.8s | 74 · 23.4s | 84 · 1.8s |
| **Dreadnought Battleship** (82 atk, 1.2s cd) | 105 · 1.4s | 99 · 5.0s | 77 · 2.6s | 107 · 8.6s | 78 · 2.6s | 74 · 5.0s | 80 · 1.4s | 78 · 1.4s | 77 · 1.4s | 102 · 3.8s | 72 · 5.0s | 78 · 1.4s | 77 · 1.4s | 78 · 1.4s | 76 · 2.6s | 75 · 3.8s | 109 · 12.2s | 78 · 2.6s |
| **Fighter Jet** (34 atk, 0.5s cd) | 35 · 2.3s | 29 · 6.4s | 29 · 3.2s | 18 · 19.4s | 50 · 1.9s | 46 · 2.8s | 32 · 1.0s | 30 · 1.9s | 29 · 1.9s | 32 · 4.1s | 24 · 5.9s | 30 · 1.9s | 29 · 2.3s | 30 · 1.9s | 28 · 3.2s | 47 · 2.8s | 20 · 25.7s | 30 · 2.3s |
| **Stealth Bomber** (95 atk, 1.3s cd) | 151 · 1.5s | 145 · 2.8s | 138 · 1.5s | 79 · 11.9s | 91 · 2.8s | 87 · 4.1s | 93 · 1.5s | 91 · 1.5s | 90 · 1.5s | 148 · 2.8s | 85 · 4.1s | 91 · 1.5s | 90 · 1.5s | 91 · 1.5s | 137 · 1.5s | 88 · 4.1s | 81 · 18.4s | 91 · 1.5s |
| **Sniper** (78 atk, 1.4s cd) | 78 · 2.8s | 78 · 6.8s | 78 · 2.8s | 78 · 12.2s | 78 · 2.8s | 78 · 5.5s | 95 · 0.1s | 125 · 1.4s | 125 · 1.4s | 78 · 4.1s | 78 · 5.5s | 125 · 0.1s | 125 · 1.4s | 125 · 1.4s | 78 · 2.8s | 78 · 4.1s | 78 · 19.0s | 78 · 2.8s |
| **Machine Gunner** (26 atk, 0.3s cd) | 20 · 2.6s | 14 · 7.3s | 21 · 2.6s | 10 · 19.3s | 22 · 2.3s | 18 · 4.3s | 33 · 0.6s | 31 · 1.1s | 30 · 1.1s | 17 · 4.6s | 28 · 2.8s | 31 · 1.1s | 30 · 1.1s | 31 · 1.1s | 20 · 2.6s | 19 · 3.8s | 12 · 23.8s | 22 · 1.8s |
| **Rail Sniper** (125 atk, 1.4s cd) | 210 · 0.1s | 213 · 1.5s | 194 · 1.5s | 125 · 8.8s | 125 · 1.5s | 125 · 3.0s | 95 · 0.1s | 125 · 1.5s | 125 · 1.5s | 213 · 1.5s | 125 · 3.0s | 125 · 0.1s | 125 · 1.5s | 125 · 1.5s | 194 · 1.5s | 125 · 3.0s | 125 · 13.1s | 125 · 1.5s |
| **Mechanized Infantry** (42 atk, 0.5s cd) | 47 · 1.9s | 41 · 4.6s | 37 · 2.3s | 26 · 13.1s | 38 · 2.3s | 34 · 4.1s | 61 · 0.5s | 59 · 1.0s | 58 · 1.0s | 44 · 3.2s | 32 · 4.1s | 59 · 1.0s | 58 · 1.0s | 59 · 1.0s | 36 · 2.3s | 35 · 3.7s | 28 · 18.5s | 38 · 1.9s |
| **Hover Cavalry** (64 atk, 0.5s cd) | 87 · 1.1s | 81 · 2.6s | 94 · 1.1s | 48 · 8.1s | 60 · 1.6s | 56 · 2.6s | 62 · 0.6s | 60 · 1.1s | 59 · 1.1s | 84 · 1.6s | 54 · 2.6s | 60 · 1.1s | 59 · 1.1s | 60 · 1.1s | 93 · 1.1s | 57 · 2.6s | 50 · 11.1s | 60 · 1.1s |
| **Anti-Tank Rocket Squad** (68 atk, 1.1s cd) | 163 · 1.3s | 163 · 2.4s | 122 · 1.3s | 68 · 12.3s | 68 · 3.5s | 68 · 4.6s | 68 · 1.3s | 68 · 1.3s | 68 · 2.4s | 163 · 1.3s | 68 · 4.6s | 68 · 1.3s | 68 · 2.4s | 68 · 2.4s | 122 · 1.3s | 68 · 4.6s | 68 · 17.8s | 68 · 2.4s |
| **Commando** (64 atk, 0.8s cd) | 64 · 2.3s | 64 · 4.6s | 96 · 1.6s | 64 · 9.1s | 64 · 2.3s | 64 · 3.1s | 64 · 0.8s | 64 · 1.6s | 64 · 1.6s | 64 · 3.1s | 64 · 3.1s | 64 · 0.8s | 64 · 1.6s | 64 · 1.6s | 96 · 1.6s | 64 · 3.1s | 64 · 12.8s | 64 · 1.6s |
| **Flamethrower** (44 atk, 0.4s cd) | 38 · 2.1s | 32 · 5.3s | 39 · 2.1s | 28 · 10.9s | 40 · 2.1s | 36 · 3.3s | 42 · 0.9s | 40 · 1.3s | 39 · 1.3s | 35 · 3.3s | 34 · 3.7s | 40 · 1.3s | 39 · 1.3s | 40 · 1.3s | 38 · 2.1s | 37 · 2.9s | 30 · 15.3s | 40 · 1.3s |
| **Anti-Air Flak Gun** (38 atk, 0.5s cd) | 32 · 2.8s | 26 · 7.3s | 33 · 2.8s | 22 · 15.8s | 80 · 1.0s | 76 · 1.9s | 36 · 1.0s | 34 · 1.4s | 33 · 1.9s | 29 · 4.6s | 28 · 5.0s | 34 · 1.4s | 33 · 1.9s | 34 · 1.9s | 32 · 2.8s | 77 · 1.4s | 24 · 21.2s | 34 · 1.9s |
| **Attack Helicopter** (58 atk, 0.6s cd) | 122 · 0.8s | 116 · 1.9s | 97 · 1.3s | 42 · 10.1s | 54 · 1.9s | 50 · 3.5s | 56 · 0.8s | 54 · 1.3s | 53 · 1.3s | 119 · 1.3s | 48 · 3.5s | 54 · 1.3s | 53 · 1.3s | 54 · 1.3s | 96 · 1.3s | 51 · 3.0s | 44 · 14.5s | 54 · 1.3s |
| **Aircraft Carrier** (72 atk, 0.8s cd) | 66 · 2.6s | 60 · 5.2s | 67 · 2.6s | 85 · 7.7s | 111 · 0.9s | 107 · 1.8s | 70 · 0.9s | 68 · 0.9s | 67 · 1.8s | 63 · 3.5s | 62 · 4.3s | 68 · 0.9s | 67 · 1.8s | 68 · 1.8s | 66 · 2.6s | 108 · 1.8s | 87 · 11.1s | 68 · 1.8s |

### AI Singularity

| Attacker ↓ / Defender → | Autonomous Drone (260 HP, 8 armor) | Singularity Mech (950 HP, 20 armor) |
|---|---|---|
| **Autonomous Drone** (54 atk, 0.5s cd) | 46 · 2.3s | 34 · 12.2s |
| **Singularity Mech** (135 atk, 0.7s cd) | 161 · 0.8s | 149 · 4.3s |

## 3. Damage to buildings

Buildings have no armor stat; only the owner's tech `armorBonus` is subtracted (0 at baseline).
A destroyed Civic Center is **captured** instead (owner flips, HP restored to 35%).

| Attacker | Counter vs building | Damage / hit | Hits: Barracks (650) | Hits: Civic Center (1500) |
|---|---|---|---|---|
| Clubman | ×1 | 7 | 93 | 215 |
| Spearman | ×1 | 9 | 73 | 167 |
| War Chariot | ×1 | 14 | 47 | 108 |
| War Galley | ×1 | 14 | 47 | 108 |
| Horse Archer | ×1 | 11 | 60 | 137 |
| Archer | ×1 | 12 | 55 | 125 |
| Pikeman | ×1 | 12 | 55 | 125 |
| Elite Skirmisher | ×1 | 9 | 73 | 167 |
| Camel Rider | ×1 | 18 | 37 | 84 |
| Camel Archer | ×1 | 17 | 39 | 89 |
| War Elephant | ×1.9 | 84 | 8 | 18 |
| Heavy Cavalry | ×1 | 22 | 30 | 69 |
| Hand Cannoneer | ×1 | 22 | 30 | 69 |
| Armored Knight | ×1 | 28 | 24 | 54 |
| Battering Ram | ×2 | 76 | 9 | 20 |
| Mangonel | ×2 | 104 | 7 | 15 |
| Trebuchet | ×2 | 220 | 3 | 7 |
| Champion | ×1.3 | 30 | 22 | 50 |
| Crossbowman | ×1 | 19 | 35 | 79 |
| Hussar | ×1 | 20 | 33 | 75 |
| Paladin | ×1 | 34 | 20 | 45 |
| Fire Ship | ×1 | 18 | 37 | 84 |
| Musketeer | ×1 | 24 | 28 | 63 |
| Field Cannon | ×1 | 48 | 14 | 32 |
| Steam Frigate | ×1 | 36 | 19 | 42 |
| Dragoon | ×1 | 27 | 25 | 56 |
| Bombard Cannon | ×2 | 164 | 4 | 10 |
| Grenadier | ×1.75 | 67 | 10 | 23 |
| Cannon Galleon | ×2.6 | 192 | 4 | 8 |
| Rifleman | ×1 | 32 | 21 | 47 |
| Mounted Rifleman | ×1 | 34 | 20 | 45 |
| Armored Car | ×1 | 28 | 24 | 54 |
| Main Battle Tank | ×1 | 62 | 11 | 25 |
| Precision Artillery | ×1 | 88 | 8 | 18 |
| Dreadnought Battleship | ×1.4 | 115 | 6 | 14 |
| Fighter Jet | ×1 | 34 | 20 | 45 |
| Stealth Bomber | ×1.85 | 176 | 4 | 9 |
| Sniper | ×1 | 78 | 9 | 20 |
| Machine Gunner | ×1 | 26 | 25 | 58 |
| Rail Sniper | ×1 | 125 | 6 | 12 |
| Mechanized Infantry | ×1 | 42 | 16 | 36 |
| Hover Cavalry | ×1 | 64 | 11 | 24 |
| Anti-Tank Rocket Squad | ×1.5 | 102 | 7 | 15 |
| Commando | ×1.85 | 118 | 6 | 13 |
| Flamethrower | ×2 | 88 | 8 | 18 |
| Anti-Air Flak Gun | ×1 | 38 | 18 | 40 |
| Attack Helicopter | ×1 | 58 | 12 | 26 |
| Aircraft Carrier | ×1.5 | 108 | 7 | 14 |
| Autonomous Drone | ×1 | 54 | 13 | 28 |
| Singularity Mech | ×1 | 135 | 5 | 12 |

## 4. Defensive building volleys (every unit)

Cell = `arrows per volley × damage per arrow` against a lone target with no garrison bonus. Volleys fire every 24 ticks (0.6 s).
Values come from each building's `attack`, `attackRange`, `volleyArrows` and `attackCooldown` in js/config/civUnits.js.

| Defender | Civic Center | Watch Tower | Watchtower | Gatehouse | Castle |
|---|---|---|---|---|---|
| Villager (0 armor) | 2 × 16 | 1 × 14 | 1 × 14 | 2 × 18 | 3 × 22 |
| Clubman (0 armor) | 2 × 16 | 1 × 14 | 1 × 14 | 2 × 18 | 3 × 22 |
| Spearman (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| War Chariot (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| War Galley (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Horse Archer (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Bullock Cart (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Scholar (0 armor) | 2 × 16 | 1 × 14 | 1 × 14 | 2 × 18 | 3 × 22 |
| Archer (0 armor) | 2 × 16 | 1 × 14 | 1 × 14 | 2 × 18 | 3 × 22 |
| Pikeman (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Elite Skirmisher (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Camel Rider (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Camel Archer (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| War Elephant (8 armor) | 2 × 8 | 1 × 6 | 1 × 6 | 2 × 10 | 3 × 14 |
| General (6 armor) | 2 × 10 | 1 × 8 | 1 × 8 | 2 × 12 | 3 × 16 |
| Iron Smith (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Heavy Cavalry (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Hand Cannoneer (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Armored Knight (7 armor) | 2 × 9 | 1 × 7 | 1 × 7 | 2 × 11 | 3 × 15 |
| Battering Ram (8 armor) | 2 × 8 | 1 × 6 | 1 × 6 | 2 × 10 | 3 × 14 |
| Mangonel (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Trebuchet (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Champion (5 armor) | 2 × 11 | 1 × 9 | 1 × 9 | 2 × 13 | 3 × 17 |
| Crossbowman (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Monk (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Trade Cart (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Hussar (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Paladin (9 armor) | 2 × 7 | 1 × 5 | 1 × 5 | 2 × 9 | 3 × 13 |
| Fire Ship (5 armor) | 2 × 11 | 1 × 9 | 1 × 9 | 2 × 13 | 3 × 17 |
| Transport Ship (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Spy (1 armor) | 2 × 15 | 1 × 13 | 1 × 13 | 2 × 17 | 3 × 21 |
| Supply Wagon (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Musketeer (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Field Cannon (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Steam Frigate (6 armor) | 2 × 10 | 1 × 8 | 1 × 8 | 2 × 12 | 3 × 16 |
| Dragoon (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Bombard Cannon (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Grenadier (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Cannon Galleon (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Rifleman (3 armor) | 2 × 13 | 1 × 11 | 1 × 11 | 2 × 15 | 3 × 19 |
| Mounted Rifleman (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Armored Car (6 armor) | 2 × 10 | 1 × 8 | 1 × 8 | 2 × 12 | 3 × 16 |
| Main Battle Tank (12 armor) | 2 × 4 | 1 × 2 | 1 × 2 | 2 × 6 | 3 × 10 |
| Precision Artillery (5 armor) | 2 × 11 | 1 × 9 | 1 × 9 | 2 × 13 | 3 × 17 |
| Dreadnought Battleship (16 armor) | 2 × 1 | 1 × 1 | 1 × 1 | 2 × 2 | 3 × 6 |
| Fighter Jet (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Stealth Bomber (8 armor) | 2 × 8 | 1 × 6 | 1 × 6 | 2 × 10 | 3 × 14 |
| Sniper (2 armor) | 2 × 14 | 1 × 12 | 1 × 12 | 2 × 16 | 3 × 20 |
| Machine Gunner (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Rail Sniper (5 armor) | 2 × 11 | 1 × 9 | 1 × 9 | 2 × 13 | 3 × 17 |
| Mechanized Infantry (9 armor) | 2 × 7 | 1 × 5 | 1 × 5 | 2 × 9 | 3 × 13 |
| Hover Cavalry (10 armor) | 2 × 6 | 1 × 4 | 1 × 4 | 2 × 8 | 3 × 12 |
| Anti-Tank Rocket Squad (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Commando (5 armor) | 2 × 11 | 1 × 9 | 1 × 9 | 2 × 13 | 3 × 17 |
| Flamethrower (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Anti-Air Flak Gun (6 armor) | 2 × 10 | 1 × 8 | 1 × 8 | 2 × 12 | 3 × 16 |
| Attack Helicopter (7 armor) | 2 × 9 | 1 × 7 | 1 × 7 | 2 × 11 | 3 × 15 |
| Aircraft Carrier (14 armor) | 2 × 2 | 1 × 1 | 1 × 1 | 2 × 4 | 3 × 8 |
| Merchant Cargo Truck (4 armor) | 2 × 12 | 1 × 10 | 1 × 10 | 2 × 14 | 3 × 18 |
| Autonomous Drone (8 armor) | 2 × 8 | 1 × 6 | 1 × 6 | 2 × 10 | 3 × 14 |
| Singularity Mech (20 armor) | 2 × 1 | 1 × 1 | 1 × 1 | 2 × 1 | 3 × 2 |

## 5. Full table

All 3294 attacker/defender pairs: [combat-damage-matrix.csv](combat-damage-matrix.csv).
