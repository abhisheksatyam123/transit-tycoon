# Hybrid World Architecture

Singularity + Civ RTS runs on a **3-Layer Hybrid World Architecture** that separates discrete landscape storage from continuous transport networks and continuous unit motion. Across **Waves 1–24**, all three layers have been implemented and unified with live Age of Empires / Rise of Nations mechanics, WebGPU rendering, and a **500 vs 500 Mass War** scenario. Unit movement, AI and combat (`tickCivRts`) run on the main thread; only Battle Lab battles (unless opened with `?simworker=0`) step in a worker (see SPEC_THREADING_ARCHITECTURE.md). GPU rendering does not speed them up.

| Layer | Spatial Representation | Responsibility | Primary Modules |
| :--- | :--- | :--- | :--- |
| **Layer 1: World & Territory** | Discrete integer tile grid (`map.width * map.height`) | Terrain, elevation, biomes, resource deposits, national territory borders, Wonders, and skirmish map presets | `map.js`, `heightmap.js`, `deposits.js`, `civTerritory.js`, `civWonders.js`, `civSkirmishPresets.js` |
| **Layer 2: Transport Graph** | Continuous world-space nodes + cubic Bézier splines | Arbitrary-angle roads, highways, railways, live citizen stop-to-vehicle boarding, and active Trade Carts | `splineNet.js`, `splinePathfinder.js`, `splineVehicles.js`, `splineNetLayer.js`, `splineBuildTool.js`, `civTransitBridge.js` |
| **Layer 3: Continuous Unit Space** | Floating-point `(x, y)` coordinates + spatial hash | Any-angle movement, 48/tick A* pathing, string-pulling, local separation, combat/auras, and 500v500 rendering | `civSteering.js`, `civPathfinder.js`, `civSpatialHash.js`, `factionGrid.js`, `sepGrid.js`, `buildingIndex.js`, `friendlyQueries.js`, `civUnits.js`, `civCombat.js`, `civWorldLayer.js`, `civSprites.js` |

---

## Layer 1: Discrete Tile Grid (Terrain, Biomes, Resources & Territory)

The integer tile grid (`state.map.tiles`) is strictly limited to slowly changing spatial fields:

- **Terrain & Elevation**: Land, water, heightmap slopes, and biome classification (`tile.terrain`, `tile.height`).
- **Resource Deposits**: Forests, stone quarries, gold/iron veins, and oil fields anchored to tile coordinates (`civGathering.js`).
- **Territory Ownership & Borders**: `state.civTerritory` stores a flat `Array<number>` of length `map.width * map.height` (`0` = unowned, otherwise owning `factionId`) computed by `civTerritory.js` from completed buildings (`31` total buildings including `6` World Wonders, `2` classic fortifications — `watchtower`, `castle` — plus `air_defense_turret` and `missile_silo`) and era `borderBonus`, producing crisp Rise-of-Nations border edge segments (`getTerritoryBorderSegments`) and driving hostile border attrition.
- **Skirmish Presets (`civSkirmishPresets.js`)**: Four authored multi-faction layouts (`continental_divide`, `archipelago_straits`, `highland_crossroads`, `mass_war_arena`) bootstrap balanced starting terrain, territory, and supply routes.

Keeping Layer 1 strictly for landscape and territory prevents grid quantization artifacts from leaking into vehicle curves or RTS unit movement.

---

## Layer 2: Continuous Node + Cubic Bézier Spline Graph & Live Citizen Boarding

Classic tile-based transit games suffer from 4-bit / 8-way cardinal bitmask restrictions (90°/45° kinks, awkward diagonals, and rigid junctions). Layer 2 models roads and railways as a continuous geometric graph floating over Layer 1 and couples it directly to living citizens and trade:

- **`splineNet.js`**: Stores continuous world-space nodes `(x, y)` and directed/undirected **cubic Bézier** segments with explicit tangent handles and arc-length lookup tables.
- **`splinePathfinder.js`**: Runs graph shortest-path routing over spline nodes and edges rather than individual map tiles.
- **`splineVehicles.js`**: Advances buses, trams, and trains smoothly along arc-length parameterized cubic Bézier curves (`t ∈ [0, 1]`), deriving continuous heading tangents and curvature-aware speeds.
- **Live Citizen Boarding (`civTransitBridge.js`)**: Individual citizens walk from homes/workplaces to bus stops and train stations, queue visibly on platforms, board spline vehicles into tracked passenger manifests, ride to destination stops, disembark, and walk to their target building.
- **Active Trade Carts**: Market-to-Market trade carts traverse road/spline links to generate live Gold revenue proportional to route distance and trade treaties.
- **`splineNetLayer.js` & `splineBuildTool.js`**: Render anti-aliased multi-lane roadways/tracks with lane markings and provide interactive free-form node/handle placement with automatic snapping and junction splitting.

---

## Layer 3: Continuous Float Unit Space, 48/Tick A* Budget & Unit Rendering

All **57 trainable Civ-RTS units** (villagers, infantry, chariots, battle tanks, naval transports, submarines, aircraft, and drones) live in continuous floating-point world coordinates `(u.x, u.y)` rather than snapping to tile centers:

- **Budgeted Macro Pathfinding (`civPathfinder.js`)**: Bounded 8-way A* over Layer 1 terrain (`'land'`, `'naval'`, `'air'`) enforces a strict **`MAX_ASTAR_PATHS_PER_TICK = 48`** per-tick pathfinding budget paired with an LRU path cache, keeping frame times smooth even during **500 vs 500 Mass War** engagements.
- **String-Pulling Path Smoothing (`civSteering.js`)**: `smoothUnitPath` applies greedy line-of-sight pruning (`hasLineOfSight`, sampling at 0.45-tile intervals against terrain and completed building footprints) to strip grid zigzag corners so units march in clean straight lines at any angle.
- **RVO / Boids Local Separation (`civSteering.js` + `civSpatialHash.js`)**: `computeSeparationVector` queries `civSpatialHash.js` (`CELL_SIZE = 8`) for nearby active units and computes a smooth inverse-distance repulsion vector (clamped to magnitude `1.0`). `applyLocalSeparationPass` nudges active units apart each tick while enforcing domain passability so land units never clip into water, naval units stay on water, and large formations flow organically without stacking.
- **Sprite-atlas Models (`civWorldLayer.js`, `civSprites.js`, `civSpriteCache.js`)**: Units render via sprite atlases — the legacy procedural vector unit-model fallback has been removed — and **5-slot unit gear loadouts** (`civUnitInventory.js`, 62 catalog entries / 61 equippable items) drawn through the WebGPU instancer (`js/gpu2d/worldInstancer.js`, atlas pages in one texture array so sprites batch across pages) with LOD culling.
- **Per-tick spatial indexes** (rebuilt, never saved): enemy search per faction (`factionGrid.js`), separation (`sepGrid.js`), buildings (`buildingIndex.js`) and friendly aura/guard queries (`friendlyQueries.js`).

---

## Completed Waves 1–24 Live Gameplay Systems

| System | Implemented Capabilities | Primary Modules |
| :--- | :--- | :--- |
| **Content & Progression** | 8 Eras, **74 technologies**, **57 trainable units**, **31 buildings** (6 World Wonders + 2 fortifications + AA/Missile Silo), **61 unit model IDs**, **5-slot gear system** (62 catalog entries / 61 equippable), **30 procedural Web Audio SFX** (`MAX_CIV_VOICES = 24`) | `civRtsEras.js`, `civUnits.js`, `civUnitInventory.js`, `civSprites.js`, `civSfx.js` |
| **Tactical Combat & Auras** | Hard/soft unit counters, General (+damage/armor), Monk (heal/conversion), and Supply Wagon (attrition immunity + reload) auras, hostile border attrition, City Capture assimilation | `civCombat.js`, `civSupply.js`, `civTerritory.js` |
| **Strategic & Covert Ops** | Diplomacy & Tribute (War, Peace, Alliance, Trade Pact, resource gifts), Spy infiltration/sabotage/bribe ops, Wonder Victory countdowns, Objectives & Victory Summary | `civDiplomacy.js`, `civWonders.js`, `civVictory.js` |
| **Naval, Air & Missile Warfare** | Naval Transports (embark/disembark land squads), Submarine stealth & detection, Carrier sorties, Fighter/Bomber raids, AA interception, ICBM/Tactical Missile strikes | `civNaval.js`, `civAirMissile.js` |
| **Economy, AI & Mass War** | Active Trade Carts, multi-phase Rival AI, **4 Skirmish Presets**, **500 vs 500 Mass War** scenario & live war analytics, Tactical Minimap with territory/battle overlays | `civRivalAi.js`, `civSkirmishPresets.js`, `civWarScenario.js`, `civWarStats.js`, `minimap.js` |

---

## Architectural Invariants

1. **Pure Simulation Isolation**: All Layer 1–3 simulation modules under `js/simulation/` have **zero DOM**, **zero `performance.now`**, **zero UI/renderer imports**, and **zero circular imports**.
2. **Domain Passability Consistency**: Land, naval, and air domains share a single terrain source of truth (`tile.terrain === 'water'`) across `civPathfinder.js`, `civSteering.js`, and `civNaval.js`.
3. **JSON-Serializable State**: Persistent state containers (`civTerritory`, `civUnits`, `civBuildings`, spline nodes/edges, diplomacy/wonder timers) remain plain JSON-safe arrays and objects; spatial hashes, path caches, and WebGPU sprite batches are ephemeral/non-enumerable.
