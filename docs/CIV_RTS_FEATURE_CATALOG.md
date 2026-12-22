# Singularity: Civilization & RTS Evolution — Master Feature Catalog & Implementation Blueprint

**Target Mode:** `civRtsMode` (Blended Age of Empires + Rise of Nations + Singularity)
**Progression Span:** Stone Age (8000 BCE) → AI Age & The Singularity (2075+ CE)  
**Target Codebase:** `singularity` (Lively Living-World Simulation + 100% Procedural JavaScript Canvas/SVG Animation)

---


## Implemented Snapshot (Waves 1–24 Verified Counts)

All core Civ-RTS, 3-Layer Hybrid World, and AoE/RoN strategic systems across **Waves 1–24** are now implemented and verified against the live codebase:

| Subsystem | Verified Count / Metric | Source Module(s) |
| :--- | :--- | :--- |
| **Eras & Tech Tree** | **8 Eras**, **74 Technologies**, **8 Core Resources** | `js/config/civ/civRtsEras.js` |
| **Trainable Units** | **57 Trainable Units** (land, naval, submarine, air, missile, support) | `js/config/civ/civUnits.js` |
| **Buildings & Wonders** | **31 Buildings** (**6 World Wonders**, **2 fortifications** — Watchtower & Castle — plus AA Turret & Missile Silo) | `js/config/civ/civUnits.js`, `js/simulation/civ/economy/civWonders.js` |
| **Unit Models & Gear (sprite atlases)** | Unit rendering uses sprite atlases (legacy procedural vector unit-model fallback removed); **5-slot Unit Gear Catalog** (62 entries / 61 equippable items, expanded from initial 46-item baseline, across `weapon`, `headgear`, `armor`, `offhand`, `pack`) | `js/renderer/civ/civSprites.js`, `js/renderer/civVectorUnits.js`, `js/config/civ/civUnitInventory.js` |
| **Procedural Web Audio SFX** | **30 Procedural SFX** (`MAX_CIV_VOICES = 24`) | `js/audio/civSfx.js` |
| **3-Layer Hybrid World** | Layer 1 tile terrain/territory, Layer 2 cubic Bézier spline roads/rail + live citizen boarding, Layer 3 continuous steering + **`48/tick` A* budget** + **WebGPU unit batching** | `splineNet.js`, `civTransitBridge.js`, `civPathfinder.js`, `civSteering.js`, `civWorldLayer.js` |
| **Skirmish & Mass War** | **4 Skirmish Presets** (`continental_divide`, `archipelago_straits`, `highland_crossroads`, `mass_war_arena`) + **500 vs 500 Mass War & Analytics** | `civSkirmishPresets.js`, `civWarScenario.js`, `civWarStats.js` |

---

## 0. Architectural Alignment & Existing System Unification

This blueprint evolves **Singularity** into a unified civilization-building, real-time strategy, living-citizen, and logistics simulation without contradicting or breaking existing Classic, Republic, Nation Mode, or 10,000-Year History modes. Every new system builds directly on five existing static configuration modules (`nationEras.js`, `history10k.js`, `history10kTechs.js`, `singularity.js`, `techTree.js`).

### 0.1 Unification Matrix Across Existing Configs

| Unified Civ-RTS Era | Timeframe | `nationEras.js` (`NATION_ERAS`) | `history10k.js` (`HISTORY_10K_ERAS`) | `techTree.js` (`TECH_AGES`) | `singularity.js` (`SINGULARITY_STAGES`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Era 0: Stone Age** | 8000 – 3500 BCE | `stone_age` (Index 0) | `neolithic_wilderness` (-8000..-3000) | Pre-Age I | Pre-Stage I (Manual Gathering) |
| **Era 1: Bronze Age** | 3500 – 1200 BCE | `bronze_iron` (Early) | `bronze_iron_age` (Early) | Pre-Age I | Pre-Stage I (Quarrying & Smelting) |
| **Era 2: Iron & Classical Age** | 1200 BCE – 500 CE | `bronze_iron` (Late) | `bronze_iron_age` (Mid) | Pre-Age I | Pre-Stage I (Iron & Masonry) |
| **Era 3: Medieval & Feudal Age** | 500 – 1650 CE | Bridge (`bronze_iron` → `coal_steam`) | `bronze_iron_age` (Late) | Pre-Age I | Pre-Stage I (Guilds & Wind/Water Power) |
| **Era 4: Industrial & Steam Age** | 1650 – 1900 CE | `coal_steam` (Index 2) | `industrial_revolution` (1750..1920) | `steam_foundations` (Age I) & `industrial_rail` (Age II) | `industrial_automation` (Stage I) |
| **Era 5: Modern Oil & Electric Age** | 1900 – 1975 CE | `oil_electric` (Index 3) & `modern_industrial` (Early) | `modern_logistics` (1920..1990) | `electrification_aviation` (Age III) & `modern_logistics` (Age IV) | `precision_machinery` (Stage II) |
| **Era 6: Silicon & Information Age** | 1975 – 2025 CE | `modern_industrial` (Late) & `information_age` (Index 5) | `silicon_robotics` (1990..2040) | `high_tech_republic` (Age V) | `silicon_computing` (Stage III) |
| **Era 7: AI & Singularity Age** | 2025 – 2075+ CE | Extension beyond `information_age` | `singularity_epoch` (2040..2100) | `ai_robotics_age` (Age VI) | `autonomous_robotics_singularity` (Stage IV) & `achieve_singularity` (Stage V) |

### 0.2 Engineering Principles & Living-World Simulation Policy

1. **Relaxed Determinism in `civRtsMode` (Lively Simulation Priority):** Unlike Classic/Republic multiplayer lockstep, **strict bit-for-bit determinism is intentionally relaxed in `civRtsMode`** in favor of a lively, organic, visually rich world. Citizens exhibit natural stride variance, organic idle fidgets, staggered morning/evening commutes, subtle crowd-avoidance jitter, and live flickering campfires/torches. Baseline Classic and Republic scenarios remain untouched behind the opt-in `civRtsMode` flag.
2. **100% Procedural JavaScript Animations (Canvas 2D / `Path2D` / SVG):** Every citizen, soldier, war chariot, battle tank, bus passenger, campfire, and drone is animated purely in JavaScript using articulated Canvas 2D / `Path2D` / SVG vector geometry (`js/renderer/canvasArt/**`, `js/renderer/nationSpriteCache.js`, `js/renderer/effects/particles.js`, `js/renderer/effects/timeOfDayGrade.js`)—zero external raster sprite sheets required.
3. **Zero Layer Violations:** `js/config/**` holds pure static data; `js/simulation/**` updates entity/world state (no DOM); `js/renderer/**` reads state and executes procedural animations; `js/ui/**` dispatches player commands. Verified via `node tools/check-imports.js`.
4. **Every Entity Has Real Identity & Gameplay Purpose:** No decorative crowds or fake traffic. Every citizen has a real `entityId`, an assigned home (`homeBuildingId`), an assigned workplace or gather task, a daily Day/Night schedule, and—when riding buses or trains—a real seat in the vehicle's `passengerManifest`.

---

## 1. Core Gameplay Loop (AoE + RoN + Singularity Blend)

The gameplay loop fuses **Age of Empires** micro-economy and unit tactics, **Rise of Nations** borders and epoch scaling, **living-town Day/Night routines**, and **Singularity** physical freight & individual passenger transit.

### 1.1 Opening State (8000 BCE — Stone Age)

- **Map Generation:** Uses `WILDERNESS_MAP_CONFIG` (`history10k.js`): ~74% dense forest/jungle coverage, ≤6% sparse geological mineral deposits (Stone, Copper, Iron, Coal, Oil, Uranium), fertile river valleys, and a `startingClearingRadius: 4` tiles around each faction's starting camp.
- **Starting Assets per Faction:**
  - 1 **Civic Center** (`civic_center`, 3×3 footprint, serves as initial resource drop-off, villager trainer, central hearth, and territory anchor).
  - 1–2 **Huts** (`hut`, capacity 5 residents each; starting citizens are immediately assigned to these specific huts).
  - 5–6 **Villagers / Citizens** (`villager`, spawned outside their assigned huts ready for gathering/building).
  - **Starting Stockpile:** `150 Wood`, `150 Food`, `50 Stone`, `0 Gold`.
  - **Initial Territory Radius:** 8 tiles around the Civic Center (visible via faction border glow).

### 1.2 Individual Home Assignment & Day/Night Cycle

Every citizen is a persistent individual with a specific home and daily rhythm synchronized with `js/renderer/effects/timeOfDayGrade.js`:

- **Specific House Assignment (`homeBuildingId`):**
  - Each Hut/House/Apartment/Arcology tracks `residentIds[]` up to its `housingCapacity` (Hut: `5`, Cottage: `8`, Townhouse: `14`, Brick Apartments: `25`, Courtyard Apts: `35`, Highrise: `45`, Sky Residences: `80`, Mega Tower: `110`, Arcology Spire: `150`).
  - Newly trained or born citizens automatically claim an open slot in the nearest residential building; if a house is destroyed, displaced residents seek another open house or suffer a `-25%` rested-stamina penalty until rehoused.
  - Clicking any Hut or House highlights its assigned residents and shows live occupancy (`4 / 5 inside — Resting` at night or `0 / 5 inside — Working` by day).
- **Day/Night Schedule (24-Hour Game Clock):**
  - **Dawn (`05:30–07:00`):** Doors open, hearth smoke thins, and citizens emerge from their assigned homes to walk or commute via bus/train to their workplaces, farms, forests, or quarries.
  - **Daytime (`07:00–19:00`):** Full productivity—woodcutting, foraging, farming, quarrying, mining, building, factory shifts, and daytime rush-hour transit.
  - **Dusk (`19:00–20:30`):** Dusk horn/bell sounds; gatherers finish their current carry load, deposit at the nearest stockpile, and head home (walking or catching the evening bus/train).
  - **Night (`20:30–05:30`):** Citizens enter their assigned `homeBuildingId` to rest and recover stamina. Occupied huts/houses glow with **warm amber lit windows**, **crackling village campfires**, and **flickering doorway torches** (evolving into gas streetlamps in Era 4 and warm/cool LED streetlamps + lit skyscraper windows in Eras 5–7 via `lightPoles.js`). Military guards and late-shift couriers carry glowing torches/lanterns or switch on vehicle headlights.

### 1.3 Villager Gathering, Hauling & Real Individual Passenger Transit FSM

Every citizen runs a unified finite-state machine (FSM) spanning resource gathering, building, daily rest, and real individual transit:

1. `RESTING_AT_HOME` — Inside assigned `homeBuildingId` during night hours (building emits warm window glow / campfire embers); exits at dawn.
2. `IDLE` — Standing near home or Civic Center awaiting assignment; increments HUD Idle Villager badge.
3. `MOVE_TO_NODE` — Walks (or initiates a transit trip if distance > 10 tiles and a bus/train line serves the corridor) to targeted Tree, Berry Bush, Farm, Quarry, Ore Vein, or Workplace.
4. `GATHER` / `WORK` — Plays procedural JS work animation (`chop`, `forage`, `farm`, `mine`), filling `carryAmount` up to `carryCap` (`10` base → `25` with Handcarts).
5. `MOVE_TO_DROPOFF` → `DEPOSIT` — Hauls visible resource bundle back to Civic Center, Lumber Camp, Granary, Quarry, or Freight Depot, spawning a floating `+10 Wood` popup and returning to the node until dusk or depletion.
6. `BUILD` / `REPAIR` — Hammers unfinished (`stage < 3`) or damaged buildings with diminishing multi-builder stacking (`1 + 0.5*(n-1)`).
7. **Real Individual Passenger Transit States (`citizenTransitSim.js`):**
   - `WALK_TO_STOP` — Citizen physically walks from home or workplace to the nearest boarding bus stop, tram stop, train station, or vertiport.
   - `QUEUE_ON_PLATFORM` — Citizen joins the station's visible `waitingQueue[]`, standing in neat staggered rows on the platform/shelter and turning toward approaching vehicles.
   - `BOARDING` — When a matching bus/train stops and opens doors, queued citizens step forward one by one and are appended to `vehicle.passengerManifest` (storing `{ citizenId, homeBuildingId, targetBuildingId, alightStopId, boardedTick }`).
   - `RIDING_VEHICLE` — Citizen travels physically inside the vehicle (world position synced to vehicle coordinates; visible as silhouettes inside lit bus/train windows at dusk/night).
   - `DISEMBARKING` — At `alightStopId`, citizens exit the vehicle manifest onto the destination platform.
   - `WALK_TO_DESTINATION` — Citizen walks the final stretch from the destination stop to their workplace, Civic Center, or assigned home (`homeBuildingId`).
8. `GARRISON` — Shelters inside Civic Center, Watchtower, or Bunker during raids, adding defensive fire.

### 1.4 National Borders, Attrition, Research & Victory Paths

- **Multi-Settlement Expansion & Borders (RoN Layer):** Founding new Civic Centers (≥18 tiles apart) expands national borders and creates organic inter-city commuter & freight demand. Enemy units inside foreign borders take continuous attrition (`1.5% HP/sec`) unless supported by a **Supply Wagon**, **Logistics Truck**, or **Supply Drone**.
- **Research & Era Advancement:** Research Points (`RP`) accrue from Elder Huts → Scribe Halls → Schools → Universities → Research Labs → Tech Campuses → AI Data Centers (`NATION_RESEARCH_YIELDS` & `RESEARCH_BUILDING_YIELDS`). Advancing an era requires ≥3 techs in the current era and the Era Advancement upgrade at the Civic Center.
- **City Capture & 4 Victory Paths:** Reducing an enemy Civic Center to 0 HP triggers a 15-second RoN-style assimilation capture (preserving houses, stations, and rail links). Victory paths: **Conquest**, **Singularity Core Completion** (`SINGULARITY_STAGES` I–V), **Economic Hegemony**, or **Territory Dominance** (≥70% map control).

---

## 2. Exhaustive Procedural JavaScript Animation & Visual Feedback Catalog

All animations are authored in **pure procedural JavaScript (Canvas 2D / `Path2D` / SVG)** inside `js/renderer/` using articulated limb transforms, velocity-coupled wheel/tread rotation, and particle emitters (`js/renderer/effects/particles.js`). Because strict determinism is relaxed in `civRtsMode`, per-entity jitter, micro-pauses, and natural flicker make crowds and towns feel genuinely alive.

### 2.1 Villager & Citizen Procedural JS Animations (11 States)

| # | Animation State | Cycle / Timing | Procedural JS Kinematic & Visual Specification | Particle / VFX & Audio Cue |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Idle Breathing & Fidget** | 60 ticks (2.0s) | Subtle torso vertical scale (`1.00 → 1.04 → 1.00`), gentle shoulder rise, occasional organic head glance (±15°) and hand shift. | None (calm baseline). |
| 2 | **Directional Walking** | 16 ticks/stride | 8-way isometric facing (N, NE, E, SE, S, SW, W, NW) with 4-phase bipedal stride: alternating leg swing (±25°), counter-swinging arms (±18°), 1.5 px vertical bob, slight per-citizen stride-speed variance (`±6%`). | Tiny dirt footstep puffs on `dirt_road` and wilderness tiles. |
| 3 | **Woodcutting** | 24 ticks/chop | Two-beat axe cycle: wind-up overhead (arms -110°, torso lean -8°), rapid downward cleave (+45°), follow-through recoil. | 3–5 flying wood-chip triangles bursting at impact; tree trunk notch decal + ±4° canopy sway; 85° timber-fall + leaf scatter on depletion. |
| 4 | **Foraging & Farming** | 28 ticks/cycle | **Foraging:** Crouching torso bend (30°), alternating hands picking into woven basket. **Farming:** Rhythmic hoe-chop or wide scythe-sweep arc (±40°) stepping along furrows. | Berry bush rustle & shrinking berry dots; wheat stalks ripple in a wave ahead of the scythe. |
| 5 | **Mining & Quarrying** | 26 ticks/strike | Two-handed pickaxe raised overhead, forceful arc strike onto rock face, damped handle recoil. | 4–6 bright yellow-white spark streaks + grey stone dust chips; rock vein cycles through 3 fracture decals. |
| 6 | **Building & Repairing** | 20 ticks/strike | Upright stance facing structure; forearm hammer swing (-70° to +20°) at steady cadence with occasional kneeling nail-drive. | White/ochre dust puffs at contact; procedural hammer tap in `soundscape.js`. |
| 7 | **Carrying & Hauling** | 20 ticks/stride | Heavier stride (0.8× walk speed), 10° forward lean, arms supporting a **visible resource bundle**: stacked brown logs (`Wood`), woven grain/berry sack (`Food`), chiseled grey block (`Stone`), ore basket/ingot crate (`Iron`/`Gold`). Handcart upgrade switches to two-handed push with rotating wheel. | Subtle wheel dust trail; triggers floating `+N Resource` popup on drop-off. |
| 8 | **Platform Queuing & Waiting** | 45 ticks/idle | Citizens stand in staggered platform queues at bus stops/train stations, subtly shifting weight, stepping forward as the queue advances, and turning heads toward approaching vehicles. | Tiny ticket/waiting pip on hover; warm shelter light reflection at dusk/night. |
| 9 | **Boarding & Disembarking** | 12 ticks/step | Stepping up into open bus/train/eVTOL door with brief door-slide animation and smooth entry fade into vehicle interior; reverse step-down onto destination platform on disembark. | Subtle hydraulic bus-door hiss / train whistle cue; passenger count badge increments/decrements live. |
| 10 | **Nighttime Homeward Walk & Torch Carry** | 16 ticks/stride | At dusk/night, walking citizens carry a **flickering warm torch** (Eras 0–3), **oil lantern** (Era 4), or **soft flashlight/phone glow** (Eras 5–7), casting a small warm radial light pool on nearby ground before stepping inside their home doorway. | Dynamic orange-amber flame flicker + trailing warm ember micro-sparks. |
| 11 | **Dying & Collapse** | 24 ticks + 120 fade | Stagger backward 4 px, drop tool/bundle, rotate 90° onto ground plane with soft bounce, fade alpha `1.0 → 0.0` over 120 ticks. | Brief red hit-flash on fatal blow; ground dust puff on collapse. |

### 2.2 Military & Vehicle Procedural JS Animations (12 Profiles)

| # | Unit Class / Era | Key Animation States | Procedural JS Mechanical & Visual Breakdown | Projectiles, Impacts & Audio |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Ancient & Medieval Melee** (Clubman, Spearman, Swordsman, Pikeman) | March, Attack, Shield Block, Death | Formation stride; **Clubman** overhead two-hand smash; **Spearman/Pikeman** horizontal +6 px thrust lunge; **Swordsman** diagonal slash arc with silver blade trail + off-hand **shield bash** snap. | Curved slash arc overlay; metallic clang sparks vs. armor; wooden thud vs. unarmored. |
| 2 | **Ranged Foot** (Slinger, Archer, Crossbowman) | March, Draw/Aim, Release, Reload | **Slinger:** 3-loop overhead sling spin. **Archer:** 45° sideways torso twist, flexing bow limbs drawn to cheek (14 ticks), snap release (2 ticks). **Crossbowman:** Level aim, trigger kick, crank reload. | Parabolic arrow/bolt arc aligned to velocity tangent, white fletching trail, arrows sticking briefly in terrain on miss. |
| 3 | **War Chariot** (Bronze / Iron Age) | Gallop, Turn, Skirmish Fire, Wreck | **Twin Horses:** 4-phase out-of-phase galloping legs, bobbing heads, streaming manes. **Chariot:** Rotating 6/8-spoke bronze-rimmed wheels synced to ground travel (`wheelAngle += dist / r`), bouncing suspension, leaning driver, rear warrior firing bow/javelins. | Continuous twin-wheel ochre dust wake; arcing javelins/arrows; splintering wheel debris on destruction. |
| 4 | **Cavalry & Knights** (Horseman, Lancer, Cuirassier) | Trot, Gallop, Charge, Rear-Up | Smooth trot-to-gallop transition; fluttering faction cape/pennant; **Charge** lowers lance with speed streaks; sharp halt triggers horse rear-up frame. | Hoofbeat dirt clods; shock ring on lance impact. |
| 5 | **Gunpowder Infantry** (Musketeer, Rifleman) | March, Kneel/Aim, Fire, Reload | Kneeling/standing aim stance, crisp shoulder recoil kick on fire, followed by ramrod or bolt-action reload cycle. | Orange-yellow muzzle flash cone, expanding drifting white/grey powder smoke cloud, fast tracer line. |
| 6 | **Siege & Field Artillery** (Catapult, Bombard, Field Artillery) | Limber, Unlimber, Fire/Recoil, Reload | **Catapult:** Rotating torsion arm snaps 130° against crossbar. **Artillery:** Barrel recoils 5 px along carriage rails, spoked wheels roll back 3 px and settle forward, crew swabs barrel. | High-arcing flaming boulder or iron shell with dark smoke tail; persistent **impact crater decal**, dirt fountain, fireball bloom, screen micro-shake. |
| 7 | **Battle Tank & Armored Vehicles** (Modern / Silicon Age) | Drive, Turret Track, Fire, Destroyed | **Independent Hull & Turret:** Hull aligns to terrain heading while turret rotates smoothly (`90°/s`) to track targets. **Moving Treads:** Segmented steel track cleats scroll continuously proportional to velocity (counter-rotating on pivot turns). **Fire:** Barrel slides back 6 px into mantlet recoil; hull pitches backward slightly. | Bright muzzle flash + ground dust blast ring, glowing shell tracer, billowing gunsmoke, reactive-armor hit sparks, burning wreck on destruction; dual headlights at night. |
| 8 | **Rocket Artillery & APC** (Modern Age) | Deploy, Salvo Fire, Unload | Stabilizer jacks extend on stop; launch rack elevates 35°; staggered salvo launch every 4 ticks with rear backblast flare; APC rear ramp drops open for infantry deployment. | Spiraling white rocket smoke trails; multi-point saturation blasts. |
| 9 | **Naval Warships** (War Canoe, Galley, Frigate, Destroyer) | Row/Sail, Turn, Broadside/Turret Fire, Sink | **Galley:** Synchronized bank of 6–8 dipping oars with white splashes. **Frigate:** Billowing canvas sails + broadside smoke. **Destroyer:** Rotating dual turrets + foaming V-wake (reusing `shipAnim.js`). | Water splash plumes on missed shells; listing hull + oil slick on sink. |
| 10 | **Air Power** (Fighter Jet, Heavy Bomber) | Takeoff, Banked Turn, Strafe/Bomb | Aircraft bank proportionally to yaw rate with offset altitude shadow; bombing bay opens during run. | Wingtip contrails, strafing tracers, falling bomb silhouettes, fiery mid-air smoke spiral on shootdown. |
| 11 | **Autonomous Mech & Combat Drone** (Silicon / AI Age) | Hover Bob, Servo Stride, Beam/EMP Fire, Shield Ripple | **Combat Drone:** Sinusoidal hover bob (`±2.5 px`), glowing cyan/amber thruster cones & micro-rotors, velocity-banked tilt. **Assault Mech:** Articulated hydraulic biped stride with torso twist and glowing core visor. | Continuous/pulsed cyan **laser beam** with scorch spark; expanding blue-violet **EMP arc ring**; translucent **hexagonal energy shield ripple** on hit. |
| 12 | **Singularity Vanguard / Orbital Support** (Singularity Age) | Phase Glide, Charge, Orbital Strike | Floating obsidian-and-gold nanite lattice with orbiting ring segments; inward luminous particle charge-up before discharge. | Vertical plasma/orbital beam column + concentric golden-cyan shockwave ring. |

### 2.3 World, Day/Night, Transit & UI Visual Polish (16 Feedback Systems)

1. **Selection Rings & Marquee:** Crisp isometric ellipses (emerald friendly, amber neutral, crimson hostile) + translucent drag-select box.
2. **Hover Outlines & Context Cursors:** 1.5 px silhouette rim glow + context cursor (Axe, Pickaxe, Sword, Wrench, Board/Inspect).
3. **Health, Shield & Progress Bars:** Green→amber→red HP bar, cyan Shield bar on AI-era units, blue training/research progress bar under active buildings.
4. **Rally Point Flags:** Animated waving pennant + dashed Bezier path from Civic Center/Barracks/Factory; auto-tints green/gold when rallied onto resource nodes.
5. **Floating Resource Popups:** Rising, fading `+10 Wood`, `+15 Food`, `+8 Stone`, `+12 Iron`, `+25 Gold`, `+5 Compute` badges tinted to semantic resource colors.
6. **Construction Scaffolding Stages:** 4 visual build stages (`stage 0..3`): staked foundation → timber/steel scaffolding → partial walls/roof → completed sprite with dust puff.
7. **Warm Nighttime Architecture & Campfire Glow:** Driven by `timeOfDayGrade.js`—occupied Huts/Cottages glow with flickering hearth amber through windows and doorway torches; village centers feature animated **crackling campfires** (layered orange/yellow flames + rising embers); modern cities illuminate streetlamps (`lightPoles.js`), skyscraper windows, and station canopies.
8. **Visible Transit Platform Queues & Lit Vehicle Windows:** Bus stops and train stations render individual waiting citizens standing on platforms; moving buses, trams, and passenger trains display warm interior window silhouettes and live occupancy pips (`18/24`).
9. **Territory Border Glow:** Smooth translucent faction-tinted frontier ribbon pulsing red along contested/attrition zones.
10. **Era-Transition Fanfare:** Radial golden/cyan wave from Civic Center, architectural silhouette upgrade, chronicle broadsheet banner (`TECH_AGES` style), and procedural chord in `soundscape.js`.
11. **Resource Node Depletion States:** Thinning forest canopy → stumps; shrinking berry dots; deepening terraced quarries/mines.
12. **Fog of War & Vision Shroud:** Unexplored shroud, explored dimmed terrain, and active vision radii (enhanced by Watchtowers & Radar).
13. **Supply Line Tethers:** Subtle animated dotted logistics lines linking Supply Wagons/Depots/Drones to frontline armies.
14. **Damage Fire & Smoke States:** Light smoke below 60% HP; flickering flames + embers below 30% HP.
15. **Tactical Minimap Lens:** Extends `minimapLenses.js` with territory colors, unit/commuter activity, battle flares, and `Alt+Click` pings.
16. **Actionable HUD Alerts:** Click-to-center corner pills for **Idle Villagers**, **Homeless Citizens**, **Pop Cap Reached**, **Under Attack**, and **Research Complete**.

---

## 3. Complete Era & Industrial Technology Tree (8 Eras, 48 Technologies)

Every technology maps cleanly onto existing Singularity configs where applicable, extending `NATION_TECH_TREE` (18 techs), `HISTORY_10K_TECHS` (15 techs), `TECH_TREE` (14 techs), and `SINGULARITY_STAGES` (5 stages) into one cohesive **48-technology** spine (6 technologies per era).

### Era 0: Stone Age (8000 – 3500 BCE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `flint_tools` | **Flint Tools** | None | 40 Food | `lumber_camp`, `clubman` | +15% wood & stone gather rate | `nationEras.foraging_stone` |
| `fire_and_kilns` | **Fire & Kilns** | None | 40 Wood | `elder_hut`, `granary`, Jungle Clearing, Village Campfires | +25% jungle clear speed, +10% food yield, warm night morale | `history10k.slash_and_burn` |
| `domestication_foraging` | **Domestication & Farming** | `fire_and_kilns` | 60 Food | `grain_farm`, `slinger` | +20% farm output, enables permanent fields | `history10k.domestication_and_plow` |
| `timber_carpentry` | **Timber & Carpentry** | `flint_tools` | 60 Wood, 20 RP | `wooden_bridge`, `watchtower_wood`, `warehouse` | +10% build speed, +5 villager carry cap | `nationEras.carpentry_timber` |
| `river_rafts` | **River Navigation** | `timber_carpentry` | 70 Wood, 25 RP | `raft_dock`, `war_canoe` | Unlocks river freight & fishing | `nationEras.river_navigation` |
| `wheel_and_tracks` | **The Wheel & Dirt Tracks** | `domestication_foraging` | 80 Food, 30 RP | `dirt_road`, `handcart`, `ox_cart` | +20% citizen walk speed on roads, +5 carry cap | `history10k.wheel_and_dirt_track` |

### Era 1: Bronze Age (3500 – 1200 BCE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `bronze_metallurgy` | **Bronze Metallurgy** | `fire_and_kilns` | 100 Food, 60 Stone, 40 RP | `copper_mine`, `bronze_foundry`, `spearman` | +15% mining yield, +2 melee attack | `nationEras.bronze_smelting` / `history10k.bronze_metallurgy` |
| `wheel_and_chariotry` | **Wheel & Chariotry** | `wheel_and_tracks`, `bronze_metallurgy` | 120 Food, 100 Wood, 50 RP | `chariot_stable`, `war_chariot`, `horse_wagon` | Unlocks high-speed War Chariots & horse freight | `history10k.horse_harness_and_wagons` |
| `writing_and_ledgers` | **Writing & Accounting** | `bronze_metallurgy` | 100 Food, 50 Gold, 45 RP | `scribe_hall`, `village_market` | +15% RP generation, enables resource trading | `nationEras.bronze_smelting` |
| `composite_bow` | **Composite Bow** | `timber_carpentry` | 90 Wood, 60 Gold, 40 RP | `archer`, `archery_range` | +1 ranged attack, +1 archer range | New (AoE/RoN military) |
| `stone_quarrying` | **Ashlar Quarrying** | `bronze_metallurgy` | 110 Wood, 80 Stone, 50 RP | `stone_quarry`, `cottage`, `stone_wall` | +20% stone gather, +25% building HP | `history10k.bronze_metallurgy` |
| `bronze_galley` | **Oared Galleys & Trade** | `river_rafts`, `writing_and_ledgers` | 120 Wood, 80 Gold, 55 RP | `harbor`, `war_galley`, `trade_barge` | +15% trade revenue, coastal control | New (Naval/Transit) |

### Era 2: Iron & Classical Age (1200 BCE – 500 CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `iron_smelting` | **Iron Smelting** | `bronze_metallurgy` | 160 Food, 120 Stone, 75 RP | `iron_mine`, `swordsman`, `iron_tools` | +20% all gathering, +2 armor on infantry | `nationEras.iron_forging` |
| `masonry_and_aqueducts` | **Masonry & Aqueducts** | `stone_quarrying` | 180 Stone, 100 Gold, 80 RP | `stone_road`, `aqueduct`, `city_hall`, `stone_tower` | +20% city growth, +30% wall/tower HP, border +2 | `nationEras.masonry_roads` |
| `classical_cavalry` | **Stirrup & Cavalry** | `wheel_and_chariotry`, `iron_smelting` | 160 Food, 120 Gold, 80 RP | `horseman`, `supply_wagon` | Unlocks Supply Wagons (negates border attrition) | New (RoN logistics/military) |
| `siege_engineering` | **Torsion Siegecraft** | `masonry_and_aqueducts` | 180 Wood, 140 Stone, 90 RP | `siege_workshop`, `catapult` | +50% siege damage vs. buildings | New (AoE/RoN siege) |
| `coinage_and_taxation` | **Coinage & Taxation** | `writing_and_ledgers` | 150 Food, 150 Gold, 85 RP | `mint`, `townhouse` | +20% Gold tax income, +15% market rate | New (Civ economy) |
| `iron_plow` | **Iron Plowshare** | `iron_smelting`, `domestication_foraging` | 140 Food, 100 Iron, 75 RP | Upgraded Farms | +30% farm output, frees surplus labor | `history10k.iron_plow_and_crop_rotation` |

### Era 3: Medieval & Feudal Age (500 – 1650 CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `crop_rotation` | **Three-Field Crop Rotation** | `iron_plow` | 220 Food, 120 Wood, 110 RP | `windmill_granary` | +40% food yield, +10% pop growth | `history10k.iron_plow_and_crop_rotation` |
| `heavy_chivalry` | **Plate Armor & Pikemen** | `classical_cavalry`, `iron_smelting` | 240 Food, 180 Iron, 120 RP | `knight`, `pikeman`, `castle_fort` | +3 cavalry/infantry armor, Fort border +4 | New (AoE/RoN military) |
| `printing_press` | **Printing Press** | `coinage_and_taxation` | 200 Wood, 200 Gold, 130 RP | `school`, `guild_hall` | +25% RP generation, -15% tech costs | New (RoN civic/science) |
| `black_powder` | **Gunpowder & Arquebus** | `siege_engineering`, `iron_smelting` | 220 Gold, 180 Iron, 140 RP | `musketeer`, `bombard_cannon` | Unlocks armor-piercing gunpowder units | New (AoE/RoN military) |
| `ocean_navigation` | **Compass & Caravels** | `bronze_galley`, `printing_press` | 240 Wood, 200 Gold, 135 RP | `frigate`, `merchant_galleon` | +25% naval speed, +25% sea trade | New (Naval/Transit) |
| `macadam_and_canals` | **Macadam Roads & Canals** | `masonry_and_aqueducts` | 240 Stone, 180 Gold, 125 RP | `gravel_road`, `canal_lock`, `stagecoach` | All-weather 50 km/h roads & early passenger coach stops | `history10k.macadam_gravel_roads` |

### Era 4: Industrial & Steam Age (1650 – 1900 CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `steam_engine` | **Coal & Steam Engine** | `macadam_and_canals`, `black_powder` | 300 Iron, 250 Gold, 180 RP | `coal_mine`, `coal_power_plant`, `steam_rail`, `steam_locomotive`, `train_station` | +25% factory output, unlocks freight & passenger railways | `nationEras.coal_mining_steam` / `history10k.coal_and_steam_engine` |
| `bessemer_steel` | **Bessemer Steel** | `steam_engine` | 350 Iron, 300 Gold, 220 RP | `steel_mill`, `concrete_plant`, `steel_bridge`, `brick_apartments`, `ironclad` | +30% industrial output, unlocks Steel (`STEL`) | `nationEras.bessemer_steel` / `history10k.bessemer_steel` / `techTree.industrial_metallurgy` |
| `telegraph` | **Telegraph & Rail Signaling** | `printing_press`, `steam_engine` | 250 Iron, 280 Gold, 200 RP | `rail_signal_box`, `post_office` | +20% rail throughput, +20% vision & headway dispatch | New (Transit + RoN intel) |
| `rifled_artillery` | **Rifling & Field Artillery** | `black_powder`, `bessemer_steel` | 300 Steel, 260 Gold, 210 RP | `rifleman`, `field_artillery`, `armored_train` | +25% ranged accuracy, unlocks troop/armored rail | New (RoN military + Transit) |
| `industrial_automation_1` | **Mechanized Factories** | `bessemer_steel` | 350 Steel, 350 Gold, 240 RP | `construction_office`, `goods_factory`, `border_customs_house` | +15% factory mult, Stage I Singularity gate | `singularity.industrial_automation` |
| `urban_sanitation` | **Urban Planning & Utilities** | `bessemer_steel` | 260 Wood, 260 Gold, 190 RP | `sewage_plant`, `hospital`, `courtyard_apts`, `streetlamps` | +20% pop cap efficiency, night street lighting, -15% noise | `techTree.urban_planning` |

### Era 5: Modern Oil & Electric Age (1900 – 1975 CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `internal_combustion` | **Internal Combustion & Oil** | `bessemer_steel` | 400 Steel, 350 Gold, 300 RP | `oil_derrick`, `oil_refinery`, `paved_road`, `bus_stop`, `city_bus`, `diesel_truck`, `logistics_truck` | Unlocks Oil/Fuel (`FUEL`), urban passenger buses, 80 km/h trucks | `nationEras.internal_combustion` / `history10k.internal_combustion_and_asphalt` |
| `assembly_line` | **Assembly Line & Armor** | `internal_combustion`, `rifled_artillery` | 450 Steel, 250 Oil, 340 RP | `tank_factory`, `car_factory`, `battle_tank`, `mech_infantry` | +25% vehicle/tank build speed, unlocks Battle Tanks | `techTree.automotive_engineering` |
| `haber_bosch` | **Haber-Bosch Fertilizers** | `internal_combustion`, `crop_rotation` | 350 Oil, 300 Gold, 310 RP | `chemical_plant`, `greenhouse_farm` | +50% farm food yield, eliminates famine bottlenecks | `techTree.mechanized_farming` |
| `grid_electrification` | **Grid Electrification** | `industrial_automation_1` | 420 Steel, 400 Gold, 360 RP | `university`, `electric_rail`, `tram_stop`, `power_substation`, `highrise_res` | +25% RP, +30% factory output, electric commuter rail & trams | `nationEras.electrification` / `history10k.electrification_grid` |
| `aviation` | **Aviation & Airfields** | `internal_combustion`, `grid_electrification` | 450 Steel, 350 Oil, 380 RP | `airport`, `airfield`, `fighter_jet`, `heavy_bomber`, `aluminum_smelter` | Unlocks air power & cargo/passenger airlift | `nationEras.commercial_aviation` / `techTree.bauxite_refining` |
| `intermodal_highways` | **Expressways & Containers** | `assembly_line`, `grid_electrification` | 480 Steel, 400 Gold, 400 RP | `highway`, `logistics_hub`, `rocket_artillery`, `destroyer` | +25% road speed, +30% export trade margin | `nationEras.interstate_highways` / `history10k.border_customs_trade` |

### Era 6: Silicon & Information Age (1975 – 2025 CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `semiconductors_photolitho` | **Semiconductors & Photolithography** | `grid_electrification`, `aviation` | 600 Steel, 500 Gold, 550 RP | `electronics_fab`, `research_lab`, `tech_campus`, `nuclear_power_plant` | Unlocks Electronics (`ELEC`) & Compute generation | `nationEras.semiconductor_fab` / `history10k.semiconductor_cleanrooms` / `techTree.semiconductors` |
| `internet_and_gps` | **Internet, GPS & Precision** | `semiconductors_photolitho` | 550 Gold, 300 Compute, 620 RP | `data_center`, `stealth_fighter`, `precision_artillery`, `radar_station` | Reveals map radar, +25% transit routing & weapon accuracy | `nationEras.computing_networks` |
| `maglev_corridors` | **Maglev & Smart Transit** | `internet_and_gps`, `intermodal_highways` | 700 Steel, 400 Compute, 720 RP | `maglev_rail`, `sky_residences`, `mega_tower` | +35% commuter/freight rail speed, +20% build speed | `nationEras.maglev_propulsion` / `techTree.automation_robotics` |
| `uav_drone_warfare` | **UAVs & Tactical Drones** | `internet_and_gps`, `aviation` | 600 Gold, 450 Compute, 680 RP | `drone_hangar`, `recon_drone`, `combat_drone` | Low-manpower autonomous air recon & strike | New (Modern/Info military) |
| `clean_energy_grid` | **Renewables & Arcology Foundations** | `semiconductors_photolitho` | 650 Steel, 500 Gold, 660 RP | `solar_wind_farm`, `recycling_plant`, `electric_fleet` | -30% pollution, -25% noise, +20% energy output | `nationEras.sustainable_future` / `techTree.green_metropolis` |
| `precision_automation` | **CNC & Industrial Robotics** | `semiconductors_photolitho`, `assembly_line` | 750 Steel, 500 Compute, 750 RP | `robotics_plant`, `supply_drone` | -25% factory labor, Stage III Singularity gate | `singularity.silicon_computing` |

### Era 7: AI & Singularity Age (2025 – 2075+ CE)

| ID | Technology | Prereqs | Cost | Unlocks (Buildings / Units / Transit) | Key Effects | Existing Config Anchor |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `transformer_neural_nets` | **Transformer Neural Nets** | `internet_and_gps`, `precision_automation` | 1000 Compute, 950 RP | `ai_data_center`, `autonomous_fleet` | +40% RP, +30% Compute yield, -15% fleet upkeep | `techTree.neural_compute_grid` |
| `autonomous_robotics_fabs` | **Autonomous Robotics Fabs** | `transformer_neural_nets`, `precision_automation` | 1200 Steel, 1200 Compute, 1150 RP | `robotics_factory`, `assault_mech`, `autonomous_builder` | -40% workforce need, +50% factory & build speed, Stage IV gate | `history10k.autonomous_industrial_robotics` / `techTree.autonomous_robotics` |
| `evtol_arcologies` | **eVTOL Mobility & Arcologies** | `maglev_corridors`, `clean_energy_grid` | 1000 Steel, 1000 Compute, 1100 RP | `vertiport`, `arcology_spire`, `cargo_evtol`, `laser_turret` | Zero-congestion aerial commuter & cargo pods, +150 pop spires | `techTree.aerial_smart_mobility` |
| `fusion_power` | **Fusion Power** | `clean_energy_grid`, `transformer_neural_nets` | 1400 Steel, 1500 Compute, 1400 RP | `fusion_reactor`, `energy_shield_gen` | Unlimited clean power, +30% unit shield HP | New (Endgame power) |
| `self_improving_agi` | **Self-Improving AGI** | `transformer_neural_nets`, `autonomous_robotics_fabs` | 2500 Compute, 1800 RP | `orbital_uplink`, `singularity_vanguard` | +100% RP & Compute rate, unlocks Orbital Strike | `singularity.autonomous_robotics_singularity` |
| `singularity_core` | **The Singularity Core** | `fusion_power`, `self_improving_agi`, `evtol_arcologies` | 4000 Compute, 2500 RP + Stage V Goods (`MACH`, `ELEC`, `ROBO`) | `singularity_core_monument` | Triggers Singularity Victory countdown; +100% all outputs | `history10k.singularity_core_synthesis` / `singularity.achieve_singularity` |

---

## 4. Unit, Building & Resource Matrix

### 4.1 Core Resource Matrix (8 Resources + Freight Cargo Bridge)

| Resource | Era Available | Primary Extraction Node | Transit Cargo Bridge (`singularity.js`) | Storage / Drop-Off | Primary Gameplay Sinks |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wood** | Era 0 (Stone) | Forest / Jungle Tiles (`jungleClearTimberYield: 12`) | `WOOD` → `BORD` (Lumber) | Civic Center, Lumber Camp, Warehouse | Huts, early buildings, ships, archers, chariots, bridges |
| **Food** | Era 0 (Stone) | Berry Bushes, Game, Grain Farms, Greenhouses | `GRAI` / `LVST` → `FOOD` | Civic Center, Granary, Food Plant | Villagers, infantry, cavalry, population upkeep, early techs |
| **Stone** | Era 0 (Stone) | Surface Boulders, Stone Quarries | `STON` → `BMAT` (Bricks/Concrete) | Civic Center, Quarry, Storage Yard | Masonry roads, walls, towers, aqueducts, castles, civic halls |
| **Gold / Coin** | Era 1 (Bronze) | Gold Veins, Markets, Tax Revenue, Passenger Fares & Freight Profit | Trade revenue / `GOOD` exports | Market, Mint, Border Customs | Advanced units, tech funding (`wealthCost`), transit upkeep |
| **Iron / Steel** | Era 2 (Iron) / Era 4 (Steel) | Iron Ore Mines → Blast Furnace / Steel Mill | `IORE` → `STEL` → `MACH` | Mining Camp, Steel Mill, Freight Depot | Heavy armor, rails, bridges, artillery, tanks, warships |
| **Oil / Fuel** | Era 5 (Modern) | Oil Derricks → Oil Refinery | `OIL` → `FUEL` / `jet_fuel` | Oil Refinery, Fuel Station, Pipeline Hub | Buses, trucks, tanks, aircraft, diesel trains, Haber-Bosch |
| **Knowledge / Science (RP)** | Era 0 (Stone) | Elder Hut → Scribe Hall → School → University → Lab | Driven by Education + `WEALTH_PER_BASE_RP` | Global Civilization Pool | Unlocking all 48 technologies and advancing eras |
| **Compute / AI** | Era 6 (Silicon) | Electronics Fab → Data Center → AI Data Center | `ELEC` → `ROBO` + Power Grid | Data Center, AI Data Center | Era 6–7 techs, Autonomous Drones/Mechs, AGI, Singularity Core |

### 4.2 Building Matrix by Category & Era (44 Structures)

| Category | Era 0–1 (Stone–Bronze) | Era 2–3 (Iron–Medieval) | Era 4–5 (Industrial–Modern) | Era 6–7 (Silicon–Singularity) |
| :--- | :--- | :--- | :--- | :--- |
| **Civic & Command** | Civic Center (`civic_center`) | City Hall (`city_hall`), Mint (`mint`) | Construction Office (`construction_office`) | Singularity Core (`singularity_core_monument`) |
| **Housing (Assigned Homes)** | Hut (5 residents), Cottage (8) | Townhouse (14) | Brick Apartments (25), Courtyard Apts (35), Highrise (45) | Sky Residences (80), Mega Tower (110), Arcology Spire (150) |
| **Resource & Industry** | Lumber Camp, Granary, Grain Farm, Copper Mine, Bronze Foundry | Stone Quarry, Iron Mine, Windmill Granary, Brickworks | Coal Mine, Steel Mill, Concrete Plant, Oil Derrick, Oil Refinery, Chemical Plant, Aluminum Smelter | Electronics Fab, Robotics Factory, Solar/Wind Farm, Nuclear Plant, Fusion Reactor |
| **Commerce & Research** | Elder Hut (2 RP), Scribe Hall (4 RP), Village Market | Guild Hall, School (5 RP) | Post Office, Border Customs, University (12 RP) | Research Lab (18 RP), Tech Campus (28 RP), AI Data Center (28 RP + Compute) |
| **Military Production** | Barracks (`barracks`), Archery Range, Chariot Stable | Siege Workshop, Cavalry Stable, Harbor | Tank Factory (`tank_factory`), Airfield (`airfield`), Naval Dockyard | Drone Hangar (`drone_hangar`), Robotics Foundry, Orbital Uplink |
| **Defense & Borders** | Wooden Watchtower, Palisade | Stone Tower, Stone Wall, Castle Fort | Concrete Bunker, AA Flak Battery | Radar Station, Laser Turret, Energy Shield Generator |
| **Transit & Passenger Stops** | Dirt Road, Wooden Bridge, Raft Dock | Stone Road, Canal Lock, Stagecoach Post | Gravel/Paved Road, Bus Stop, Tram Stop, Train Station, Rail Depot, Highway, Airport | Maglev Station, Logistics Hub, Vertiport (`vertiport`) |

### 4.3 Military Unit Roster & Counter Matrix (27 Units)

| Era | Unit | Building | Cost | HP | Atk | Range | Speed | Armor | Role & Explicit Counter Relationships |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 0 | **Clubman** | Barracks | 50 Food, 20 Wood | 55 | 6 | 1 | 1.0 | 0 | Early militia; raids villagers, weak to towers/slingers. |
| 0 | **Slinger** | Barracks | 40 Food, 30 Stone | 40 | 5 | 4 | 1.05 | 0 | Early ranged skirmisher; counters Clubmen, weak to melee close-in. |
| 0 | **War Canoe** | Raft Dock | 60 Wood, 30 Food | 70 | 6 | 3 | 1.2 | 0 | River raider & scout; controls river crossings. |
| 1 | **Spearman** | Barracks | 55 Food, 30 Wood | 75 | 8 | 1 | 1.0 | 1 | Anti-mounted infantry; **+100% bonus vs. Chariots & Cavalry**, weak to Archers. |
| 1 | **Archer** | Archery Range | 45 Food, 45 Wood | 50 | 7 | 5 | 1.0 | 0 | Core ranged DPS; **counters Spearmen/Infantry**, weak to Chariots/Cavalry. |
| 1 | **War Chariot** | Chariot Stable | 80 Food, 70 Wood, 30 Gold | 115 | 11 | 4 | 1.65 | 1 | Fast skirmish-shock; **counters Archers & Villagers**, countered by Spearmen. |
| 1 | **War Galley** | Harbor | 110 Wood, 40 Gold | 160 | 12 | 4 | 1.3 | 2 | Coastal warship; counters transports, vulnerable to shore towers. |
| 2 | **Swordsman** | Barracks | 65 Food, 40 Iron | 105 | 12 | 1 | 0.95 | 3 | Heavy line infantry; **counters Spearmen & Buildings**, weak to Archers/Cavalry. |
| 2 | **Horseman** | Cavalry Stable | 85 Food, 45 Gold | 120 | 12 | 1 | 1.7 | 2 | Flanking raider; **counters Archers & Siege**, countered by Spearmen/Pikemen. |
| 2 | **Catapult** | Siege Workshop | 120 Wood, 80 Stone | 110 | 28 | 7 | 0.65 | 1 | Anti-building siege; **+150% vs. Buildings**, very weak to Cavalry. |
| 2 | **Supply Wagon** | Civic / Stable | 80 Wood, 60 Food | 90 | 0 | 0 | 1.15 | 0 | RoN logistics unit; **negates border attrition** in 7-tile aura, speeds reload +15%. |
| 3 | **Pikeman** | Barracks | 65 Food, 45 Iron | 115 | 11 | 1 | 0.95 | 3 | Heavy anti-cavalry; **+125% vs. Knights/Cavalry**, weak to Musketeers/Archers. |
| 3 | **Knight** | Cavalry Stable | 100 Food, 70 Iron, 60 Gold | 175 | 18 | 1 | 1.6 | 5 | Heavy shock cavalry; **crushes Archers, Musketeers & Siege**, countered by Pikemen. |
| 3 | **Musketeer** | Barracks | 70 Food, 60 Gold, 30 Iron | 85 | 18 | 5 | 0.95 | 1 | Armor-piercing gunpowder; **counters Pikemen & Knights at range**, weak to Artillery. |
| 3 | **Bombard Cannon** | Siege Workshop | 120 Iron, 100 Gold | 140 | 45 | 8 | 0.6 | 2 | Heavy siege cannon; **shatters Stone Walls & Castles**, vulnerable to Cavalry flanks. |
| 3 | **Frigate** | Harbor | 160 Wood, 100 Gold | 260 | 22 | 6 | 1.35 | 4 | Ocean warship; broadside naval dominance & coastal bombardment. |
| 4 | **Rifleman** | Barracks | 75 Food, 65 Gold, 35 Steel | 110 | 22 | 6 | 1.0 | 2 | Modern line infantry; versatile garrison & anti-infantry, weak to Tanks/Artillery. |
| 4 | **Field Artillery** | Siege Workshop | 140 Steel, 120 Gold | 150 | 55 | 9 | 0.7 | 2 | Long-range indirect fire; **counters massed Infantry & Bunkers**, weak to Cavalry/Tanks. |
| 4 | **Armored Train** | Rail Depot | 250 Steel, 150 Gold | 480 | 42 | 7 | 1.8 | 8 | Rail-bound mobile fortress; protects rail corridors and transports 12 infantry. |
| 5 | **Battle Tank** | Tank Factory | 180 Steel, 100 Oil, 120 Gold | 340 | 48 | 6 | 1.35 | 9 | Mainline armor; **counters Infantry, Artillery & Light Vehicles**, weak to Air/AT/Mechs. |
| 5 | **Mech Infantry / APC** | Tank Factory | 110 Steel, 60 Oil, 80 Gold | 210 | 26 | 5 | 1.45 | 5 | Fast infantry + anti-tank rockets; **counters Tanks & Air (MANPADS)**, captures cities. |
| 5 | **Rocket Artillery** | Tank Factory | 160 Steel, 90 Oil, 140 Gold | 160 | 38×3 | 10 | 1.0 | 2 | Area saturation barrage; **devastates clustered armies & supply depots**, fragile. |
| 5 | **Fighter Jet** | Airfield | 160 Steel, 120 Oil, 160 Gold | 180 | 36 | 7 | 3.2 | 3 | Air superiority; **counters Bombers, Helis & Drones**, countered by AA/SAMs. |
| 5 | **Heavy Bomber** | Airfield | 200 Steel, 150 Oil, 200 Gold | 280 | 85 | 5 | 2.2 | 4 | Strategic strike; **destroys Factories, Railheads & Tanks**, vulnerable to Fighters/AA. |
| 6 | **Combat Drone** | Drone Hangar | 80 Steel, 100 Compute, 80 Gold | 135 | 32 | 7 | 2.5 | 3 | Autonomous hover strike; **EMP disables Tanks/Artillery**, countered by AA/Laser Turrets. |
| 7 | **Assault Mech** | Robotics Foundry | 220 Steel, 240 Compute, 150 Gold | 520 | 72 | 7 | 1.3 | 11 (+120 Shield) | Apex frontline walker; **counters Tanks & Infantry**, vulnerable to massed EMP/Air. |
| 7 | **Singularity Vanguard** | Orbital Uplink | 300 Steel, 450 Compute, 300 Gold | 750 | 110 | 9 | 1.9 | 14 (+250 Shield) | Endgame apex unit; nanite self-repair, counters all conventional arms. |

---

## 5. Singularity Integration (Freight & Real Individual Passenger Transit)

Singularity's core identity—building physical road, rail, and air networks—serves as both the **economic freight spine** and the **daily commuter circulatory system** for individual citizens.

### 5.1 Eight-Era Logistics & Passenger Transit Evolution

| Era | Local Gathering & Foot Commute | Inter-Settlement Trunk Freight | Individual Passenger Transit | Military Supply & Mobilization |
| :--- | :--- | :--- | :--- | :--- |
| **0: Stone** | Foot villagers (`cap 10`) | Foot porters & handcarts on `dirt_road` | Foot paths between Huts & Civic Center | Foot march near Civic Center |
| **1: Bronze** | Villagers → Lumber Camp / Granary | Ox carts & river rafts (`raft_dock`) | River ferry rafts across waterways | Chariot raids; river canoe crossings |
| **2: Iron** | Villagers → Quarry / Iron Mine | Horse wagons on `stone_road` | Paved footways & bridge crossings | **Supply Wagons** project attrition-free aura |
| **3: Medieval** | Villagers → Windmill Granary | Stagecoaches & canal barges | **Stagecoach Posts** (4–6 individual passengers) | Siege trains along macadam roads |
| **4: Industrial** | Automated Mine/Mill output | **Steam Freight Trains** (`steam_rail`) | **Steam Commuter Trains** (platforms + visible queues) | **Armored Trains** & troop railcars |
| **5: Modern** | Mechanized extractors & farms | **Diesel Trucks**, **Electric Rail**, **Oil Pipelines** | **City Buses**, **Trams**, **Electric Commuter Rail** | **Logistics Trucks** refuel Tanks & Airfields |
| **6: Silicon** | Smart depots & intermodal yards | **High-Speed / Maglev Rail**, **Cargo Jets** | **Maglev Commuters** & high-frequency headway buses | **Supply Drones** & precision radar artillery |
| **7: AI & Singularity** | Autonomous builder/harvester bots | **Autonomous Maglev**, **Cargo eVTOLs**, **Drone Swarms** | **Autonomous eVTOL Pods** (`vertiport` direct hops) | Instant aerial resupply feeding **Singularity Core** |

### 5.2 Real Individual Passenger Transit Mechanics (`citizenTransitSim.js`)

1. **Physical Walk → Queue → Board → Ride → Disembark Loop:** When a citizen's assigned workplace, Civic Center, or `homeBuildingId` is farther than `10` tiles and a bus stop, tram stop, or train station lies within `6` tiles of both origin and destination, the citizen automatically chooses transit over walking. They walk to the boarding stop, join its visible `waitingQueue[]` on the platform, board the arriving vehicle into `vehicle.passengerManifest`, ride to their target stop, disembark onto the destination platform, and walk the remaining tiles to their building.
2. **Real Economic Impact of Commuting:** Faster commutes via buses, trams, and trains dramatically cut travel time between residential districts and factories/mines—giving each citizen more productive daytime work hours before the dusk return-home bell, directly boosting factory throughput and fare revenue (`Gold`).
3. **Rush-Hour & Evening Return Dynamics:** Because citizens follow the Day/Night cycle, platforms fill visibly at **Dawn (`06:00–08:30`)** as workers head out to mines/factories and again at **Dusk (`18:30–20:30`)** as workers ride home to their lit houses—making Singularity's existing auto-headway spacing (`headwaySpacing.js`) directly visible in citizen crowd flow.
4. **Freight Chains & Army Supply Lines:** Alongside passenger commuters, freight vehicles haul `WOOD`, `IORE`, `STEL`, `FUEL`, `ELEC`, and `ROBO` via `supplyFreightBridge.js` to feed factories, advanced military production (Tanks, Drones, Mechs), and the Stage V **Singularity Core**. Cutting an enemy's rail line or road convoy triggers RoN border attrition and halves armored fire rate.
5. **3-Layer Hybrid World & Active Trade Carts (`splineNet.js`, `civTransitBridge.js`):** Modern roads and railways run on continuous cubic Bézier splines (Layer 2) decoupled from the Layer 1 terrain grid, while active Market-to-Market **Trade Carts** physically traverse road/spline routes to generate distance-scaled Gold revenue and respond to Diplomacy trade pacts.

---

## 6. Implementation Status: Completed Waves 1–24 & Post-Wave 24 Roadmap

### Completed Waves 1–24 (Shipped & Verified)

| Wave Group | Delivered Features & Systems | Primary Modules |
| :--- | :--- | :--- |
| **Waves 1–6: Living-Town Core, Home Assignment & Day/Night** | Opt-in `civRtsMode`, 8 Eras, initial tech/building/unit catalogs, specific house assignment (`homeBuildingId`), 24-hour Day/Night cycle with warm lit windows/torches/campfires, villager gather/build/haul FSM, and procedural JS Canvas/SVG animations (`civAnim.js`, `civSprites.js`). | `civRtsEras.js`, `civUnits.js`, `civBootstrap.js`, `civGathering.js`, `civTick.js` |
| **Waves 7–12: 3-Layer Hybrid World, Spline Transit & Live Boarding** | Layer 1 discrete terrain/territory grid (`civTerritory.js`), Layer 2 cubic Bézier spline roads/rail (`splineNet.js`, `splineVehicles.js`), Layer 3 continuous float unit space with string-pulling & RVO/Boids separation (`civSteering.js`, `civSpatialHash.js`), live citizen stop-to-vehicle boarding (`civTransitBridge.js`), and `48/tick` A* budget (`civPathfinder.js`). | `splineNet.js`, `civTransitBridge.js`, `civPathfinder.js`, `civSteering.js`, `civSpatialHash.js` |
| **Waves 13–18: AoE/RoN Combat, Auras, Wonders, Diplomacy & Spy Ops** | Expanded to **57 trainable units**, **74 techs**, **31 buildings** (**6 World Wonders** + Watchtower/Castle fortifications + AA/Missile Silo), **61 unit model IDs**, **5-slot unit gear catalog** (62 entries / 61 equippable), General/Monk/Supply Wagon auras (`civSupply.js`), border attrition, unit counters, City Capture assimilation, Wonder Victory (`civWonders.js`), Diplomacy & Tribute + Spy ops (`civDiplomacy.js`). | `civCombat.js`, `civSupply.js`, `civWonders.js`, `civDiplomacy.js`, `civUnitInventory.js` (units render via sprite atlases) |
| **Waves 19–24: Naval/Air/Missile Warfare, Trade Carts, Mass War & Polish** | Naval Transport & Submarine Stealth (`civNaval.js`), Active Trade Carts, Air & Missile Warfare with AA interception & carrier sorties (`civAirMissile.js`), Rival AI (`civRivalAi.js`), **30 procedural Web Audio SFX** (`civSfx.js`), **WebGPU unit batching** (`civWorldLayer.js`), **4 Skirmish Presets** (`civSkirmishPresets.js`), **500 vs 500 Mass War & Analytics** (`civWarScenario.js`, `civWarStats.js`), Tactical Minimap, and Objectives & Victory Summary (`civVictory.js`). | `civNaval.js`, `civAirMissile.js`, `civRivalAi.js`, `civSfx.js`, `civWorldLayer.js`, `civSkirmishPresets.js`, `civWarScenario.js`, `civWarStats.js`, `civVictory.js` |

### Post-Wave 24 Backlog (Optional Future Expansion)

- **Multiplayer Lockstep Civ-RTS:** Integrate Civ-RTS diplomacy, Wonder timers, and territory scores with `mpVictory.js` and `mpScoreboard.js`.
- **Scenario Editor Brushes:** Add Civ-RTS faction-spawn, Wonder, and resource-cluster brushes inside `scenarioEditor.js`.
- **Extended Worker Offloading:** Move large-crowd flow-fields and 500v500 separation passes into `spatialWorker` / `pathWorker` for 1000+ unit battles.
