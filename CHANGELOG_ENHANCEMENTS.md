# Transit Tycoon — Enhancement Changelog

All structural and gameplay enhancements were tracked incrementally via Git commits and verified across 26 real test suites (**208 passed, 0 failed**), import integrity (**OK: 932 files**), strict DAG/layer checks (**0 circular dependencies**, **0 layer violations**), and headless city simulation determinism (**MATCH**).

## Architecture & Quality Metrics (Before → After)
- **Circular dependencies (SCCs > 1):** `2 clusters (25 files + 3 files)` → **`0 clusters` (strict DAG across all 442 JS files)**
- **Cross-layer boundary violations (`renderer → ui`):** `1` → **`0`**
- **Module import/export check (`tools/check-imports.js`):** **`OK: 932 files`** (Bun + Node compatible)
- **World-hash & regression suite (26 suites):** **`208 passed, 0 failed`** (`tools/world-hash.js` updated to `node:crypto` for Bun + Node compatibility)
- **Headless city simulation (`tools/simulate-city.js --seed 1 --years 1`):** `error=0`, invariants `all ok`, 30-day save/load determinism **`MATCH`**

## Tracked Enhancements & Gap Fixes

### 1. Structural & Architectural Refactoring
- **Eliminated all circular dependencies (0 SCCs across 442 JS files):**
  - Extracted pure zero-import leaf modules: `js/simulation/cheatFlags.js`, `js/simulation/disasterState.js`, `js/simulation/orderGroupState.js`, and `js/simulation/condOrderSpec.js` (re-exported by their original modules for 100% backward compatibility).
  - Moved `isBuoyStation` into `js/simulation/state.js` and `LOCAL_AUTHORITY_DIST` / `localAuthorityDist()` into `js/simulation/settings.js`.
- **Eliminated the `renderer → ui` layer violation:**
  - Removed `ui/a11yPrefs.js` import from `js/renderer/vehicleFx.js` and added `setReduceMotion()` / `isReduceMotion()`, synced from `js/ui/a11yPrefs.js`.

### 2. Gameplay Enhancement 1 — Transit-to-Traffic Mode-Shift Loop
- **Setting:** `transitModeShift` (default `false`; **Settings → Environment**).
- **Files:** `js/config/traffic.js`, `js/simulation/traffic.js`, `js/ui/windows/traffic.js`, `tests/transitModeShift.test.js`.
- **Details:** Towns with active, well-rated passenger transit shift up to 65% of private car spawns onto public transit (`transitModeShiftShare`), visibly relieving road congestion and reporting **Shifted to transit** in the Traffic Monitor.

### 3. Gameplay Enhancement 2 — Dynamic City & Industry Contracts
- **Setting:** `contracts` (default `false`; **Settings → Economy**).
- **Files:** `js/simulation/contracts.js`, `js/simulation/prices.js` (`generalAmount`), `js/simulation/orders.js`, `js/simulation/loco/gameLoop.js`, `js/simulation/game.js`, `js/ui/windows/contracts.js`, `js/ui/windows/index.js`, `js/ui/toolbar.js`, `js/ui/hotkeys.js`, `tests/contracts.test.js`.
- **Details:** Timed cargo-delivery and civic congestion-relief contracts using an isolated monthly PRNG stream, with `game.acceptContract(id)` / `game.listContracts()`, inflation-adjusted cash rewards/penalties, town authority rating bonuses (`+100`) and breach penalties (`-50`), and a dedicated **Contracts** window accessible from the Stats flyout or `'` hotkey.

### 4. Gameplay Enhancement 3 — AI Rival Archetypes & Agile Pruning
- **Setting:** `aiArchetypes` (default `false`; **Settings → Companies**).
- **Files:** `js/simulation/aiCompanies.js`, `js/ui/windows/companies.js`, `tests/aiArchetypes.test.js`.
- **Details:** Differentiates AI competitors into deterministic `freight`, `airline`, and `commuter` archetypes (`rivalArchetype`) with specialized expansion strategies, faster 6-month unprofitable-vehicle pruning for agile `commuter`/`airline` rivals, and archetype metadata on `companyRows()`.

### 5. UX & Construction Polish — Bottleneck Lens Overlay & Smart Auto-Tunnel
- **Bottleneck Lens (`js/renderer/layers/bottlenecks.js`, `renderer.js`, `main.js`, `toolbar.js`, `hotkeys.js`, `tests/bottlenecks.test.js`):** Toggleable map overlay (Stats menu or `;` hotkey, synced in `toolbar.js` `refresh()`) highlighting overcrowded/low-rating stations, jammed roads, and lost/broken/loss-making vehicles directly on the isometric map.
- **Smart Auto-Tunnel (`js/simulation/cmdTrack.js`, `game.js`, `docs/ARCHITECTURE.md`, `tests/autoTunnel.test.js`):** Added `planAutoTunnel(state, x0, y0, dx, dy, opts)` (and `game.planAutoTunnel(...)`) to automatically find matching far-side exit portals across hills, and synced `docs/ARCHITECTURE.md`.

### 6. Construction Manager & Job-Animated Construction Vehicle Sprites
- **Setting:** `stagedConstruction` (default `false`; **Settings → Construction**).
- **Files:** `js/config/constructionVehicles.js`, `js/simulation/constructionManager.js`, `js/renderer/sprites/construction.js`, `js/renderer/layers/construction.js`, `js/ui/windows/constructionManager.js`, `js/ui/windows/index.js`, `js/ui/toolbar.js`, `js/ui/hotkeys.js`, `tests/constructionManager.test.js`.
- **Details:** Manages queued/active **Road**, **Rail**, **Bridge**, **Flyover**, and **Tunnel** build jobs with 7 specialized construction vehicle types (`paver`, `roller`, `crane`, `pile_driver`, `track_layer`, `tamper`, `excavator`), multi-frame isometric job animations (swinging girder crane, reciprocating pile hammer, articulating excavator bucket, rolling steamroller drum, rail track-laying gantry, vibrating tamper sparks, flashing amber beacons), map work-zone overlays + progress bars, and full UI controls (filter by category, Go, Pause/Resume, Rush, Cancel).

### 7. Unified City-Building & Traffic-Management Construction Hub UI
- **Files:** `js/ui/windows/constructionManager.js`, `js/ui/tools/road.js`, `js/ui/tools/rail.js`, `tests/constructionHubUi.test.js`.
- **Details:** Upgraded the Construction Manager window into a 5-tab Construction Hub (`Roads & Traffic`, `Rail & Trains`, `City & Civic`, `Water & Air`, `Active Crews`) covering 37 build tools with one-click activation, live **Staged Crews / Instant Build** toggle, **Traffic Heat** and **Bottleneck Lens** quick-toggles, and direct drag-to-queue integration in the Road and Rail tools.

### 8. Trafficity-Inspired Traffic Engineering Suite
- **Files:** `js/simulation/trafficInfra.js`, `js/simulation/traffic.js`, `js/simulation/game.js`, `js/renderer/layers/trafficControl.js`, `js/renderer/renderer.js`, `js/ui/tools/trafficInfra.js`, `js/ui/tools/index.js`, `js/ui/windows/constructionManager.js`, `tests/trafficity.test.js`.
- **Details:** Added one-click **4-Lane Highway Upgrade** (doubling lane capacity), **3x3 Roundabout** prefab (with landscaped island, auto-stitching, and extra throughput), **5x5 Highway Diamond Interchange** prefab (with slip-ramps and signalized center), and **Traffic Lights / Priority** junction controls with live red/green signal rendering and Construction Hub integration.

### 9. Complex City & Rail/Road Builder UI Upgrade
- **Files:** `js/ui/tools/lineDrag.js`, `js/ui/windows/constructionManager.js`, `js/ui/toolbar.js`, `css/windows.css`, `tests/constructionHubUi.test.js`.
- **Details:** Added clickable `getOptions()` / `setOption()` controls on line-drag tools and a live **Build Options Bar** in the Construction Hub (`Ground / Bridge / Tunnel`, `L-Turn / Diagonal / Curve / Circle`, `2-Lane / 4-Lane Hwy`, `Rail / Electric / Monorail / Maglev`), a 2-column `.build-grid` card layout with instant search filtering, and `Road+` toolbar flyout integration for Trafficity tools.

## Round 6 — Trafficity-Grade Building & Traffic Engineering Parity
- **Real Traffic-Light Physics & Junction Inspector** (`js/simulation/trafficSignals.js`, `js/ui/windows/junctionInspector.js`, `js/simulation/traffic.js`, `js/renderer/layers/trafficControl.js`, `tests/trafficSignals.test.js`):
  - Wired `canCrossJunction` into `moveCar` in `js/simulation/traffic.js` so cars physically stop and queue at red lights and respect protected left-turn phases and N–S / E–W priority rules.
  - Added per-junction customizable N–S/E–W phase durations (`8–96` ticks), protected left-turn phases (`0–32` ticks), phase offset, and BFS green-wave corridor synchronization (`syncTrafficLightCorridor`).
  - Added interactive **Junction Inspector** tool/window (`openJunctionInspector`) and live cyan protected-left indicator lamps in `trafficControl.js`.
- **Congestion-Aware Routing, Multi-Size Prefabs & Build Undo** (`js/simulation/trafficRouting.js`, `js/simulation/trafficPrefabs.js`, `js/simulation/buildUndo.js`, `js/simulation/trafficTrips.js`, `tests/trafficRoutingPrefabsUndo.test.js`):
  - Added opt-in `congestionRouting` (deterministic A* weighted by live tile congestion, road speed, signal delay, one-way flags, and junction turn restrictions).
  - Added 3 roundabout sizes (`2×2` Mini, `3×3` Standard, `5×5` Grand Highway), `7×7` Cloverleaf Highway Interchange, and `5×5` rotatable (`R`) Trumpet T-Interchange.
  - Added 30-entry deterministic tile+cash **Build Undo Stack** (`undoLastBuild`, hotkey `U` / Construction Hub button) with exact tile restoration and cash refund.
- **Per-Tile Lane Control, Turn Rules & Noise/Pollution Engine** (`js/simulation/laneControl.js`, `js/simulation/environment.js`, `js/renderer/layers/environmentOverlay.js`, `js/simulation/townGrowth.js`, `tests/lanesAndEnvironment.test.js`):
  - Added individual lane editing (`addRoadLane` / `removeRoadLane`, `1–6` lanes per tile, auto-upgrading to highway speed at `4+` lanes) and per-approach junction turn restrictions (`N/E/S/W` Left/Straight/Right masks).
  - Added deterministic road-noise & industrial-pollution map (`computeEnvironmentMap`), monthly town environment growth reports (`trafficEnvironment` setting), and a viewport-culled isometric heatmap overlay (`environmentOverlay.js`, hotkey `'`).
- **Verification**:
  - Static architecture audit: **458 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js`: **OK: 954 files**.
  - All 17 core + enhancement test suites passed (0 failures); 120-day live integrated E2E playthrough passed with **1,476 completed car trips**, exact undo refund, and **30-day save/load SHA-256 determinism `MATCH`**.

## Round 8 — Lively Industry (Auto, Food, Farming, Logistics, Tech) & Diverse Homes/Apartments
- **Expanded 27-Building Catalog** (`js/config/cityBuildings.js`, `tests/industryAndHousingDiversity.test.js`):
  - **Industries & Agriculture**: Auto Workshop (`1×1`), Auto Assembly Plant (`3×2`), Artisan Bakery (`1×1`), Food Processing Plant (`2×2`), Urban Greenhouse (`2×1`), Grain & Dairy Farm (`3×3`, road-free), Logistics Warehouse (`3×2`), and Electronics & Robotics Fab (`2×2`).
  - **Diverse Homes & Apartments**: Suburban Villa (`1×1`), Twin Duplexes (`2×1`), Courtyard Apartments (`2×2`), Terraced Condos (`2×2`), and Twin-Tower Skyline Residences (`3×2`), alongside existing cottages, townhouses, mid-rises, and residential towers.
- **Custom Architectural Styles & Animated Details** (`js/renderer/layers/buildingStyles.js`, `js/renderer/layers/cityBuildings.js`, `tests/buildingStylesRenderer.test.js`):
  - Added 13 distinct isometric silhouettes: red barn + cylindrical grain silo + crop furrows (`farm`), arched glass roof ribs (`greenhouse`), sawtooth roof + animated rising smoke puffs + parked car staging yard (`factory_auto`), twin stainless food silos + steam (`factory_food`), corrugated dock warehouse (`warehouse`), solar-panel cleanroom fab (`tech_fab`), garage workshop & striped-awning bakery (`workshop`/`bakery`), pitched-roof villas & duplexes (`villa`/`duplex`), green inner courtyard block (`courtyard`), stepped balcony condos (`terraced`), and glass-skybridge twin towers (`sky_res`).
- **Live Zoning, Environment & Construction Hub Polish** (`js/simulation/zoning.js`, `js/simulation/environment.js`, `js/ui/windows/constructionManager.js`):
  - Expanded R/C/I organic zoning pools across all new housing and industry types; wired placed city building `noiseDelta`/`pollutionDelta` into `computeEnvironmentMap`; added category filter pills (`All | Homes | Shops | Industry | Farms | Office | Civic`) to the Construction Hub Lot picker.
- **Verification**:
  - Static architecture audit: **465 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js`: **OK: 966 files**, all **22 test suites passing**.

## Round 9 — Raw-Material Supply Chains, Mines, Smelters, Education, Universities & 4-Tier Tech Tree
- **Raw-Material Supply Chain Engine** (`js/config/supplyChain.js`, `js/simulation/supplyChain.js`, `tests/supplyChain.test.js`):
  - Full 3-tier vertical production loop running daily (`24` ticks): **Mines & Farms** (Iron Ore, Bauxite, Coal, Crops) → **Smelters & Plants** (Steel, Aluminum, Building Materials, Microchips, Packaged Food) → **Finished Goods** (Cars & Vehicles, Consumer Goods) with live bottleneck/shortage detection, wholesale export revenue, and material-accelerated construction (`consumeBuildingMaterials`).
- **Education, Research Facilities & 4-Tier Tech Tree** (`js/config/techTree.js`, `js/simulation/techTree.js`, `tests/techTree.test.js`):
  - Schools, Universities, Research Institutes, and Innovation & R&D Campuses generate daily Research Points (RP) and city Education Level (`0–100%`) to research an 11-technology, 4-tier prerequisite tree (`Industrial Metallurgy`, `Mechanized Agriculture`, `Urban Planning`, `Aluminum Smelting`, `Higher Education`, `Adaptive Traffic`, `Automotive Engineering`, `Semiconductors`, `High-Rise Engineering`, `Automation & Robotics`, `Green Metropolis`).
- **9 New Scaled Buildings, Custom Styles & Dashboard UI** (`js/config/supplyBuildings.js`, `js/config/cityBuildings.js`, `js/renderer/layers/buildingStyles.js`, `js/ui/windows/supplyChain.js`, `js/ui/windows/constructionManager.js`, `tests/supplyChainUi.test.js`):
  - Added Iron/Bauxite/Coal Mines, Steel Plant, Aluminum Smelter, Building Materials Plant, City University, Research Institute, and Innovation & R&D Campus (**36 total scaled buildings**), each with custom isometric rendering (quarry headframes, blast furnaces with animated smoke, red-brick university clock tower, observatory labs).
  - Added **Supply Chain & Tech Tree** dashboard window (`Stats` menu & Construction Hub **Supply & Tech** button) plus an **Edu & R&D** category filter pill in the Construction Hub.
- **Verification**:
  - Static architecture audit: **471 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js`: **OK: 975 files**, all **25 test suites passing**.
  - Live Round 9 E2E playthrough verified full Mines → Steel/Aluminum/Microchips → Cars production chain, University + Research Lab auto-unlocking `industrial_metallurgy`, and **30-day save/load SHA-256 determinism `MATCH`**.

## Round 10 — Multi-Worker Parallel City Simulation Engine
- **Parallel Web Worker Thread Pool** (`js/workers/simKernels.js`, `js/workers/simWorker.js`, `js/workers/simPool.js`, `tests/simWorkerPool.test.js`):
  - Implemented ES-module Web Workers (`new Worker(url, { type: 'module' })`) with zero-copy Transferable `ArrayBuffer` returns, least-busy task scheduling, hot thread-count resizing (`1–8` workers), and automatic single-thread fallback when Web Workers are unavailable.
  - Parallelizes row-striped road-noise & industrial-pollution heatmaps (`computeEnvironmentParallel`, **byte-for-byte identical** to single-threaded `computeEnvironmentMap` across `1, 2, 4, 6` threads), congestion-aware A* routing batches (`routeBatchParallel`), and town environment evaluations (`evaluateTownsParallel`).
  - Verified with real OS multi-threading via Node `node:worker_threads` executing bands concurrently with bit-exact parity.
- **Non-Blocking Main Loop & Parallel Workers Monitor UI** (`js/main.js`, `js/renderer/renderer.js`, `js/ui/windows/simWorkers.js`, `js/ui/windows/index.js`, `js/ui/toolbar.js`, `js/ui/windows/constructionManager.js`, `tests/simWorkersUi.test.js`):
  - Wired `app.simPool` into `js/main.js` for non-blocking background environment map refreshes cached directly into `renderer.overlay.envMap` so the 60 FPS canvas never stalls.
  - Added the **Parallel City Workers** monitor window (`Stats` → **Workers** or Construction Hub **Workers** button) with live per-worker utilization/latency bars, `1/2/4/6/8` thread-count controls, and a live **Run Parallel Benchmark** button.
- **Verification**:
  - Static architecture audit: **475 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js`: **OK: 981 files**, all **27 test suites passing**.

## Round 12 — Purposeful Traffic Economy (Zero Useless Traffic)
- **Every Vehicle Has a Real Purpose** (`js/config/trafficPurposes.js`, `js/simulation/purposefulTraffic.js`, `js/simulation/trafficTrips.js`, `js/simulation/traffic.js`, `tests/purposefulTraffic.test.js`):
  - Eliminated aimless traffic: every car, van, and truck spawned on the road is assigned one of 6 explicit purposes (`commute_work`, `shop`, `education`, `freight_supply`, `delivery_goods`, `service_visit`) tied to its real origin and destination.
  - Real arrival outcomes & jam penalties: **Supply Trucks** (`freight_supply`) physically drive along roads between mines, smelters, and factories carrying real cargo (`iron_ore`, `steel`, `aluminum`, `crops`, `electronics`) and deposit it into `state.supplyChain.stockpile` on arrival; **Students & R&D** (`education`) add bonus RP directly to active research; **Commuters**, **Shoppers**, and **Delivery Vans** generate local economic activity — while vehicles stuck/aborted in traffic jams record missed deliveries and grant zero rewards.
- **Visual Supply Trucks & Purpose Monitor** (`js/renderer/layers/traffic.js`, `js/ui/windows/traffic.js`, `js/simulation/game.js`):
  - Rendered distinct cargo-colored road trucks (`kind: 'truck'`) in `renderer/layers/traffic.js` and added a live **Traffic by Purpose** breakdown (active, arrived, jammed, cargo delivered, RP earned) in the Traffic Monitor window.
- **Verification**:
  - Static architecture audit: **483 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js`: **OK: 993 files**, all **31 test suites passing** (`uselessCount === 0` verified).

## Round 13 — Moscow Scenario Underground Metro Fix & High-Visibility Metro Lines
- **Fixed Moscow Underground Metro Tunnel Routing** (`js/simulation/scenarios/moscowRoute.js`, `js/simulation/scenarios/moscowMetro.js`, `tests/moscowMetro.test.js`):
  - Allowed deep underground metro tunnels (`geo != null`) to pass beneath surface landmarks (Kremlin, Moscow City, MSU, VDNKh, Luzhniki), industries, and metro interchanges without demolishing surface houses above the tunnel.
  - Eliminated all **40 failed metro segments** across Moscow: **17/17 metro lines** now connect cleanly (`0 failed`), restoring **Circle Line (Line 5)** from `4/11` to **12/12 stations**, **Kaluzhsko-Rizhskaya (Line 6)** from `4/24` to **24/24 stations**, **262 metro stations**, **5,122 colored tunnel edges**, and **111 active vehicles**.
- **Metro Lines Visible by Default & High-Contrast Rendering** (`js/renderer/layers/metro.js`, `js/renderer/renderer.js`, `js/ui/toolbar.js`, `js/ui/windows/constructionManager.js`):
  - Auto-enabled `renderer.showMetro = true` whenever loading or starting any map with metro lines (such as Moscow) and invalidated the metro cache on `setGame`.
  - Upgraded `drawMetroOverlay` with a crisp dark casing halo underneath all 17 vivid metro line colors, dark-outlined white station rings, readable pill-backed station labels, and bright white-core glowing train capsules.
  - Added a **Metro Lines (`J`)** toggle button to both the **Stats** toolbar menu and the **Construction Hub** header bar.
- **Verification**:
  - `check-imports.js`: **OK: 994 files**, all **32 test suites passing** (`exitCode = 0`).

## Round 14 — Moscow Scenario Gap Fixes (Zero Missing Stations, Zero Lost Trains, Live Traffic & Ecosystem)
- **Gap 1 — Restored All 6 Missing Iconic Metro Stations** (`js/simulation/scenarios/moscowRoute.js`, `moscowMetro.js`): Allowed underground metro stations on forest tiles (e.g., *Bittsevskiy park*) and widened fallback snap search (`tl(18)`), eliminating all 6 missing stops (*Okhotnyy Ryad*, *Borovitskaya*, *Kuznetskiy Most*, *Prospekt Vernadskogo*, *Ramenki*, *Bittsevskiy park*; **292 stations total**, **0 missing**).
- **Gap 2 — Eliminated All Lost Moscow Metro Trains** (`js/simulation/scenarios/moscow.js`, `moscowRoute.js`): Fixed `clearLandmarkLinks()` so it preserves deep underground metro tunnels (`t.tunnel === 1`) running beneath surface landmarks (Kremlin, MID, etc.) and prevented cross-line tunnels from cutting perpendicularly through station platforms — bringing lost vehicles from **7–8** down to **0 out of 111** over 30 full days.
- **Gap 3 — Enabled Purposeful Road Traffic by Default** (`js/simulation/scenarios/moscow.js`): Enabled `townTraffic`, `transitModeShift`, and `congestionRouting` on Moscow so the Garden Ring, TTK, and MKAD come alive with **700 purposeful vehicles** (`uselessCount === 0`).
- **Gap 4 — Seeded Moscow Supply Chain, University & Civic Ecosystem** (`js/simulation/scenarios/moscow.js`, `js/simulation/cityBuildings.js`): Deterministically seeded 13 authentic Moscow facilities (University, Research Lab, Hospital, Central Park, Iron/Coal/Bauxite Mines, Steel Plant, Aluminum Smelter, Electronics Fab, Auto Plant, Food Plant, Grain Farm) with fast `skipEnv` seeding so Moscow immediately runs a live supply chain (**17 RP/day**, **45 vehicles produced** in 15 days, **+$2,100/day** revenue).
- **Verification**: `check-imports.js`: **OK: 993 files**, all **32 test suites passing** (`exitCode = 0`).

## Round 15 — Moscow Scenario Deep Polish (District Services, Arterial Signals & Modern Campaign Goals)
- **District Services & Happiness Balancer** (`js/simulation/scenarios/moscowServices.js`, `tests/moscowServices.test.js`): Deterministically distributes up to 36 regional civic services (hospitals, clinics, schools, central & pocket parks) across spaced Moscow district hubs (`>= 18` tiles apart) to lift Moscow's starting happiness out of `36% Unhappy` while leaving room to grow to `Thriving (80%+)`.
- **Arterial Traffic Signals & Green-Wave Corridors** (`js/simulation/scenarios/moscowTraffic.js`, `tests/moscowTraffic.test.js`): Installs balanced traffic signals (`28/28` + `6`-tick protected lefts) on up to 36 well-spaced major Moscow 4-way arterial intersections (`>= 12` tiles apart) and synchronizes up to 6 green-wave corridors around the Garden Ring and TTK.
- **Modern Moscow Campaign Goals** (`js/simulation/scenarios/moscowGoals.js`, `js/simulation/goals.js`, `tests/moscowGoals.test.js`): Added 4 progressive scenario goals tying Moscow's campaign to the Tech Tree (*MSU Breakthrough*), Supply Chain (*Moscow Auto Industry*), Citizen Happiness (*Thriving Metropolis*), and Road Speed (*Green-Wave Capital*) — **11 total staged goals**.
- **Verification**: Static audit **486 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js` **OK: 999 files**, all **35 test suites passing**.

## Round 16 — Final Moscow Scenario Completion (Scaled Happiness, Moskva River Ferries, Tight Freight Corridors, Concrete Plant, Roundabouts & Live Systems)
- **Map-Scaled Service Radii & Landmark Park Coverage** (`js/simulation/cityServices.js`, `tests/cityServicesAndInspector.test.js`): Added proportional radius scaling (`radiusScale = clamp(maxDim / 128, 1, 3.5)`) for large maps like Moscow (`457×663`) while keeping `<= 128` maps identical (`1.0`), and recognized major park & campus landmarks (*Gorky Park*, *VDNKh*, *Luzhniki*, *MSU*) for Recreation and Education coverage.
- **Moskva River Ferries & Ring-Road Roundabouts** (`js/simulation/scenarios/moscowRiverAndPlazas.js`, `tests/moscowRiverAndPlazas.test.js`): Placed **4 Moskva River piers**, **1 ship depot**, and **2 active `ship_ferry` passenger ferries** on the Moskva River, plus **5 ring-road `3×3` roundabouts** cleanly stitched into Moscow's arterial network.
- **Road-Linked Supply Corridors, Concrete Plant, Starter Zones & Live Systems** (`js/simulation/scenarios/moscowEcosystem.js`, `js/simulation/scenarios/moscow.js`, `tests/moscowEcosystem.test.js`): Clustered Steel+Concrete+Auto, Aluminum+Tech, and Food+University complexes along shared local road networks (`<= 28` tiles) so road-bound `freight_supply` trucks complete deliveries and `concrete` accumulates for `1.35×` construction speedups; painted 4 starter `R/C/I` development zones; selected starter research `industrial_metallurgy`; enabled `contracts`, `rushHourTraffic`, and `trafficEnvironment` by default in Moscow.
- **Verification**: Static audit **488 JS files, 0 layer violations, 0 circular dependencies**, `check-imports.js` **OK: 1003 files**, all **37 test suites passing**.

## Round 18 — Supply-Chain Rail Bridge, Async Worker Car Router, Minimap Lenses & Procedural Soundscape
- **Supply-Chain Rail & Freight Bridge** (`js/simulation/supplyFreightBridge.js`, `tests/supplyFreightBridge.test.js`): Maps all 11 supply-chain resources to native freight cargo IDs (`IORE`, `COAL`, `GRAI`, `STEL`, `BMAT`, `FOOD`, `GOOD`). `syncSupplyStations(state)` pushes completed factory/mine outputs onto nearby rail/truck stations (within 6 tiles, capped at 240 waiting) and `onStationSupplyDelivery(state, station, cargoId, amount)` credits delivered freight back into `state.supplyChain.stockpile`. Wired into `game.js` and `orders.js`.
- **Async Multi-Worker Car Pathfinding Pipeline** (`js/workers/trafficRouteQueue.js`, `tests/asyncTrafficRouter.test.js`): `AsyncTrafficRouter` wraps `SimWorkerPool.routeBatchParallel` with a bounded deterministic route cache (`TTL = 48` ticks, `MAX_CACHE_ENTRIES = 512`), prefetching congestion-aware A* car route batches off the main thread in `main.js`.
- **Interactive Minimap Lenses & Alert Pins** (`js/ui/minimapLenses.js`, `tests/minimapLenses.test.js`, `js/renderer/minimap.js`, `css/polish.css`): Adds a `Map | Metro | Traffic | Zones | Env` lens switcher bar below the minimap plus pulsing shortage (`#f59e0b`) and traffic jam (`#ef4444`) alert pins via a zero-violation renderer callback hook.
- **Procedural City Soundscape & Milestone Audio** (`js/ui/soundscape.js`, `tests/soundscape.test.js`): Synthesizes Web Audio weather ambience (filtered pink noise for rain/wind/snow), zoom/traffic-scaled city hum, and 4 musical milestone chimes (`tech_unlock`, `supply_milestone`, `building_complete`, `goal_complete`), wired into `main.js` with full mute sync and safe headless no-op behavior.

## Round 19 — Full Telemetry Wiring, Clickable Minimap Alerts, Live Moscow Freight Train & Ambient Volume Slider
- **UI Telemetry Readouts** (`js/ui/windows/supplyChain.js`, `js/ui/windows/simWorkers.js`): Added live **Rail & Freight Bridge** KPIs (`bridgedStations`, `totalLoadedToRail`, `totalDeliveredFromRail`) to the Supply & Tech window and **Async Traffic Router** KPIs (`batchesRun`, `routesCached`, `cacheHits/Misses`, `lastBatchMs`) to the Parallel City Workers monitor.
- **Clickable Minimap Alert Pins** (`js/ui/minimapLenses.js`, `js/renderer/minimap.js`, `js/main.js`): Exported `hitTestMinimapAlert` and wired a zero-violation `minimap.alertHitTest` hook so clicking a pulsing shortage or traffic-jam pin jumps the camera straight to that factory or congested junction with a toast notification.
- **Live Moscow Freight Rail Shuttle** (`js/simulation/scenarios/moscowEcosystem.js`, `js/simulation/scenarios/moscow.js`): Seeded a deterministic surface freight shuttle (`eng_comet` with `STEL`, `IORE`, `GOOD` wagons, 2 stations within `BRIDGE_RADIUS`, 1 depot, 0 failed track tiles, 0 lost vehicles) bridging 6 stations with 41 cargo units loaded on day 0 (369 after 2 days). Fixed `game.step()` in `tests/moscowRiverAndPlazas.test.js`.
- **Soundscape Chimes & Ambient Volume Slider** (`js/main.js`, `js/ui/toolbar.js`, `css/polish.css`): Wired `goal_complete` and `supply_milestone` chimes and added a persistent glassmorphic `.tb-vol-slider` ambient volume slider next to the toolbar Sound button.

## Round 20 — Save/Load Hardening, Live Worker Route Cache Consumption, Auto-Headway Spacing & City Analytics
- **Save/Load Round-Trip Hardening** (`js/simulation/save.js`, `tests/saveRoundTripModern.test.js`): Added `cars-col-v2` columnar packing/unpacking for modern purposeful traffic cars (keeping legacy `cars-col-v1` byte-identical) and defensive `migrate()` normalization for `cityBuildings`, `supplyChain`, `supplyFreight`, `research`, and `hasZones`. Verified full lossless round-trips including the full Moscow scenario with 0 lost vehicles.
- **Live Worker Route Cache Consumption** (`js/simulation/trafficRouting.js`, `js/main.js`, `tests/routeCacheConsumption.test.js`): Added a zero-dependency `setExternalRouteCache` hook in `trafficRouting.js` wired to `app.trafficRouter.getCachedRoute` in `main.js` so `findCongestionAwareRoute` consumes prefetched worker routes before falling back to main-thread A*.
- **Metro & Bus Auto-Headway Spacing** (`js/simulation/headwaySpacing.js`, `js/simulation/game.js`, `tests/headwaySpacing.test.js`): Detects bunched transit lines (`bunchingRatio > 0.45`) and applies graduated station holds (`<= 60` ticks) via `game.autoSpaceLine()` and `game.autoSpaceAllBunchedLines()` without teleporting or losing vehicles.
- **City Analytics & SVG Trend Charts** (`js/simulation/cityAnalytics.js`, `js/ui/windows/cityAnalytics.js`, `js/ui/windows/index.js`, `js/ui/toolbar.js`, `tests/cityAnalytics.test.js`): Records rolling 60-month city KPIs (`treasury`, `profit`, `happiness`, `modeSharePct`, `trafficFlowPct`, `freightDelivered`, `activeCars`, `population`) and renders inline SVG sparklines plus a one-click **Auto-Space Bunched Lines** button in the new **Analytics** window under the Stats menu.

## Round 21 — Dynamic City Events, Ctrl+K Command Palette, Telemetry CSV/JSON Export & Per-Line Headway Inspector
- **Dynamic City Events Engine** (`js/simulation/cityEvents.js`, `js/simulation/game.js`, `tests/cityEvents.test.js`): Pure deterministic opt-in events (`stadium_match`, `tech_expo`, `heavy_blizzard`, `steel_boom`, `transit_festival`) with passenger demand, road speed, freight payout, and factory output multipliers, preserving zero state mutation when disabled.
- **Glassmorphic Command Palette (`Ctrl+K`)** (`js/ui/commandPalette.js`, `js/main.js`, `css/polish.css`, `tests/commandPalette.test.js`): Instant keyboard launcher indexing windows, minimap lenses, all 36 scaled buildings, and live towns/stations with token scoring and keyboard navigation.
- **City Telemetry Export (CSV & JSON)** (`js/ui/analyticsExport.js`, `js/ui/windows/cityAnalytics.js`, `tests/analyticsExport.test.js`): RFC-4180 CSV exporter and structured JSON report builder wired to **Export CSV** and **Export JSON** buttons inside **Stats → Analytics**.
- **Per-Line Headway & Fleet Health Inspector** (`js/ui/windows/cityAnalytics.js`, `tests/cityAnalytics.test.js`): Interactive line health table displaying each transit line's kind badge, fleet size, bunching ratio, `Bunched`/`Even` badge, per-line **Space** action, and **Follow** lead-vehicle camera jump.

## Round 22 — Live City Events Integration, Toolbar Ctrl+K Launcher, Save Migration Hardening & 600-Tick Moscow Soak
- **Live City Events Gameplay & HUD Integration** (`js/simulation/supplyChain.js`, `js/simulation/traffic.js`, `js/ui/cityHud.js`, `js/simulation/scenarios/moscow.js`, `tests/cityEvents.test.js`): Applied `factoryOutputMul` to supply-chain production and `roadSpeedMul` to traffic movement (`1.0` when inactive), enabled live city events in Moscow, and added a dynamic 6th active-event pill on the floating Live City HUD.
- **Toolbar `Ctrl+K` Launcher & Power Actions** (`js/ui/commandPalette.js`, `js/ui/toolbar.js`, `css/polish.css`, `tests/commandPalette.test.js`): Added a glassmorphic `Ctrl+K` button in the toolbar and four one-click palette actions (**Auto-Space All Bunched Lines**, **Export Analytics CSV**, **Export Analytics JSON**, **Inspect Active City Event**).
- **Round 20–21 Save/Load Hardening** (`js/simulation/save.js`, `tests/saveRoundTripModern.test.js`): Added defensive `migrate()` normalization capping `analyticsHistory` at 60 and `cityEvents.history` at 20 while keeping baseline saves untouched, plus round-trip parity tests for `analyticsHistory`, `cityEvents`, and `headwayHoldTicks`.
- **600-Tick Moscow Soak & Guardrail Test** (`tests/moscowSoak.test.js`): Verified bounded caches, 0 lost vehicles, 0 useless traffic, live freight bridging, and tick-600 save/load round-trip parity across both `miniMoscow` and `seedMoscowEcosystem`.

## Round 23 — City Events Economy & Settings Toggle, Interactive Quick-Start Guide & Tokyo Bay Metropolis Scenario
- **City Events Economy & Settings Toggle** (`js/simulation/settings.js`, `js/simulation/orders.js`, `js/simulation/cargo.js`, `js/simulation/scenarios/moscowEcosystem.js`, `js/ui/windows/settings.js`, `tests/cityEvents.test.js`): Wired `freightPayoutMul` into non-passenger cargo delivery payouts and `passengerDemandMul` into town passenger generation (`1.0` when inactive), exposed **Dynamic City Events** in Settings, and enabled it by default in Moscow.
- **Interactive Quick-Start Onboarding Checklist** (`js/ui/quickStartGuide.js`, `js/main.js`, `css/polish.css`, `tests/quickStartGuide.test.js`): Added a collapsible, dismissible, `localStorage`-persisted 5-step onboarding card guiding players through `Ctrl+K`, Minimap Lenses, Supply & Tech, City Analytics, and Auto-Space Lines.
- **Second Showcase Scenario — Tokyo Bay Metropolis** (`js/simulation/scenarios/tokyo.js`, `js/simulation/scenarios/index.js`, `tests/tokyoScenario.test.js`): Added a deterministic 128×128 Tokyo Bay map featuring 7 iconic wards, a 196-tile Yamanote Commuter Rail Loop (4 stations, 2 active trains, 0 failed track tiles), a coastal industrial & civic cluster with a live freight rail shuttle, 2 roundabouts, 6 signalized arterials, 5 campaign goals, 0 lost vehicles, and 0 useless traffic.

## Round 24 — Mumbai Suburban & Harbor Scenario, Reactive Quick-Start Hooks & Full Regression Fixes
- **Third Showcase Scenario — Mumbai Suburban & Harbor** (`js/simulation/scenarios/mumbai.js`, `js/simulation/scenarios/index.js`, `tests/mumbaiScenario.test.js`): Added a deterministic 128×128 Mumbai coastal peninsula scenario featuring 7 districts (*Colaba*, *Churchgate*, *Dadar*, *Bandra*, *Andheri*, *Powai*, *Thane*), a 53-tile Western Suburban Rail Trunk (4 stations, 2 active trains), a Mumbai Harbor Ferry line (2 docks, 1 active `ship_ferry`), a Thane industrial & civic cluster with a live freight rail shuttle, 2 roundabouts, 6 signalized arterials, 5 campaign goals, 0 failed track tiles, 0 lost vehicles, and 0 useless traffic.
- **Reactive Quick-Start Auto-Completion** (`js/ui/commandPalette.js`, `js/ui/minimapLenses.js`, `js/ui/windows/supplyChain.js`, `js/ui/windows/cityAnalytics.js`, `tests/quickStartGuide.test.js`): Organic actions (`Ctrl+K`, switching minimap lenses, opening Supply & Tech or Analytics, and auto-spacing lines) now automatically check off the corresponding Quick-Start onboarding steps.
- **Full Regression Sweep Fixes** (`js/ui/hotkeys.js`, `js/ui/settingsGroups.js`): Resolved the default hotkey collision between `win:contracts` (`'`) and `environmentOverlay` (reassigned to `\`) and added `cityEvents` to `settingsGroups.js` so every `DEFAULT_SETTINGS` key belongs to exactly one UI group.

## Round 25 — London Thames & Crossrail Scenario, Ctrl+K Scenario Launchers & Regression Test Hygiene
- **Fourth Showcase Scenario — London Thames & Crossrail** (`js/simulation/scenarios/london.js`, `js/simulation/scenarios/index.js`, `tests/londonScenario.test.js`): Added a deterministic 128×128 Greater London scenario featuring the east–west River Thames, 7 boroughs (*Paddington*, *Camden*, *Westminster*, *City of London*, *Canary Wharf*, *Stratford*, *Greenwich*), a 66-tile Crossrail commuter trunk (4 stations, 2 active trains), a Thames Clipper river ferry line (2 docks, 1 active `ship_ferry`), a Stratford–Thames Gateway industrial & civic cluster with a live freight rail shuttle, 2 roundabouts, 6 signalized arterials, 5 campaign goals, 0 failed track tiles, 0 lost vehicles, and 0 useless traffic.
- **Command Palette Scenario Launchers** (`js/ui/commandPalette.js`, `tests/commandPalette.test.js`): Dynamically indexed all non-random showcase scenarios (`moscow`, `tokyo`, `mumbai`, `london`) inside `Ctrl+K` under `'Scenarios'` for instant switching.
- **Regression Test Hygiene** (`tests/buildingStylesRenderer.test.js`, `tests/industryAndHousingDiversity.test.js`, `tests/moscowScenario.test.js`, `tests/lanesAndEnvironment.test.js`): Aligned stale Round 6–9 test expectations (`22` architectural styles, `'education'` category, extensible scenario registry checks, dynamic map dimensions).

## Round 26 — Lean Surgical Polish (Scenario Goals, Responsive Toolbar & Quick-Start Auto-Collapse)
- **Scenario Display Names & Live Custom Goals** (`js/ui/app.js`, `js/simulation/goals.js`): Updated `announceScenario(game)` to show each scenario's display name from `SCENARIOS` and upgraded `goalSnapshot(state)` / `evaluateGoals(ctx)` to evaluate and render the 5 custom campaign goals for Tokyo, Mumbai, and London while keeping Moscow's 11 goals unchanged.
- **Responsive Toolbar & HUD Spacing** (`css/polish.css`): Enforced single-row `#toolbar` with compact `@media (max-width: 1440px / 1200px / 768px)` rules and clean `#city-hud` clearance so toolbar controls never wrap onto the HUD on laptop screens.
- **Quick-Start Auto-Collapse** (`js/ui/quickStartGuide.js`, `tests/quickStartGuide.test.js`): Auto-collapses the Quick-Start checklist into a compact `Quick Start ✓` header once all 5 steps are completed.

## Round 27 — Playtest Critique Fixes (Day-1 Ridership & Freight Revenue, Starting Happiness & Multi-Scenario Boot UX)
- **Day-1 Active Ridership, Freight Delivery & Balanced Starting Happiness** (`js/simulation/scenarios/tokyo.js`, `mumbai.js`, `london.js`): Seeded Day-1 commuter pools (`60` waiting) and persistent station/pier `PASS` acceptance, aligned freight shuttle stations within `BRIDGE_RADIUS = 6` with complementary `IORE`/`STEL`/`COAL` acceptance, and distributed central-ward civic services (`hospital`, `university`, `civic_park`). At tick 360 across all 3 scenarios: Happiness rose from `34–41%` to `56–63%`, `totalDeliveredFromRail` rose from `0` to `30`, and passenger trains (`$540–$756`), harbor/river ferries (`$216`), and freight trains (`$253–$312`) all generate live Day-1 revenue with `0` lost vehicles and `0` useless traffic.
- **Multi-Scenario Boot & Goals Auto-Open** (`js/ui/goalsAutoOpen.js`, `js/ui/loading.js`, `js/main.js`): Enabled first-boot Goals auto-open for all named scenarios (not just Moscow), added display titles for Tokyo/Mumbai/London in the loading overlay, and merged `SCENARIOS[i].defaults` (`128×128` + era) on `?scenario=` URL boot.

## Round 28 — Enhanced Map Editor UI & Terrain Generator
- **Map Generator Presets & Editor Engine** (`js/simulation/editorGen.js`, `js/simulation/scenarioEditor.js`, `tests/editorGenEnhanced.test.js`): Added 6 curated deterministic terrain presets (`MAP_PRESETS`: *River Valley*, *Archipelago*, *Alpine Pass*, *Tropical Coast*, *River Delta*, *Flat Sandbox*), in-place `regenerateEditorTerrain()`, one-click `connectEditorTowns()`, deterministic `seedEditorStarterZones()`, live `getEditorMapStats()`, and expanded `EDITOR_TOOLS` with `'road'`, `'cityBuilding'`, and `'zone'`.
- **Glassmorphic Map Editor Studio UI** (`js/ui/windows/scenarioEditor.js`, `css/polish.css`): Upgraded `openScenarioSetup()` with 6 one-click preset cards, full generator controls (Climate, Terrain, Sea Level, Rivers, Lakes, Smoothness, Water Borders), and an Auto-Populate toggle; upgraded `openScenarioEditor()` into a 3-tab studio (**Terrain**, **Cities & Industry**, **Publish**) with a live map telemetry ribbon and quick brush launchers.

## Round 29 — Expanded Vehicle Fleet (+24 Player Models) & 3D Road Traffic Sprites (+10 Car/Truck Models)
- **Player Vehicle Fleet** (`js/config/vehicles.js`, `tests/vehicleCatalogExpanded.test.js`): Added `MODERN_FLEET_MODELS` (+24 purchasable models, bringing `ALL_VEHICLE_MODELS` from **100 → 124**): +6 buses (`7 → 13`), +6 specialized trucks (`28 → 34`), +4 trams/light rail (`3 → 7`), +4 locomotives (`19 → 23`), +2 ships (`3 → 5`), and +2 aircraft (`10 → 12`).
- **3D Isometric Road Traffic Vehicles** (`js/renderer/sprites/cars.js`, `tests/carSpritesExpanded.test.js`): Doubled `CAR_TYPES` from **10 → 20** distinct 3D isometric road models by adding `coupe`, `pickup`, `electric_ev`, `microcar`, `limo`, `suv_luxury`, `fire_truck`, `box_truck`, `tanker_truck`, and `city_shuttle` with full 3D geometry and markings.

## Round 30 — Profiled Main-Thread & Renderer Performance Optimizations
- **Track A (`js/simulation/cityServices.js`, `js/main.js`, `tests/perfOptimizations.test.js`)**:
  - Added zero-mutation module-level `WeakMap` caches (`_workerEnvCache` and `_happinessCache`, 24-tick bucket) in `computeCityHappiness()`, plus exported `setCachedEnvMap(state, envMap, tick)` for continuous Web Worker environment map handoff.
  - Updated `frame()` in `js/main.js` to refresh worker `envMap` every 24 ticks (overlay on) or 48 ticks (normal play), cutting Tokyo 128×128 `computeCityHappiness()` from **9.90 ms/call** down to **0.197 ms/call** (50 consecutive calls; **0.004 ms/call** warmed cache hits, **0.159 ms/call** cold call with worker `envMap`).
- **Track B (`js/renderer/layers/livingCity.js`)**:
  - Replaced full-map `O(W×H)` tile scans with a module-level `WeakMap` anchor/corridor cache (`_roadAnchorCache`), viewport-bounded tile fallback, per-pedestrian frustum culling, scratch-point reuse, and lazy `ctx.save()/restore()` — achieving **~3.8× speedup** (`0.0960 → 0.0253 ms/call`) with buildings and **~18.2× speedup** (`0.2764 → 0.0152 ms/call`) on tile-scan fallback.
- **Track C (`js/ui/minimapLenses.js`)**:
  - Added `WeakMap` tick/shortage cache (`_alertsCache`) for `collectMinimapAlerts()` (**~972× speedup**, `0.1720 → 0.00018 ms/call`) and reusable offscreen canvas caching for static minimap lens tile layers (`ctx.drawImage` blit + live pulsing alert rings).
- **Verification**: `node tools/check-imports.js` OK (1039 files), `node --test` 22/22 passing, 0 layer violations, 0 static circular dependencies.
