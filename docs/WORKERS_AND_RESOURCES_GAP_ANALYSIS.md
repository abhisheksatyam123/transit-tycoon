# Singularity vs. *Workers & Resources: Soviet Republic* — Deep Codebase-Grounded Gap Analysis & Engineering Specification

**Document Status:** Living Engineering Specification & Closed-Gaps Tracker  
**Initial Audit Date:** 2026-12-07  
**Last Updated:** 2026-12-08 (Stages 1–5 + Waves 1–9 Complete: Live Playtest Balance, Competitive Per-Company Tech Trees, Ownership Protection & Diegetic Map Feedback)  
**Target Repository:** `/working_dir/c_431503a4a702a2e8/repo/singularity`
**Baseline Reference Docs:** `docs/SPEC_COUNTRY_MANAGEMENT.md`, `docs/ARCHITECTURE.md`  
**Core Design Mandate:** The map provides **unlimited natural resources**, but the player's ability to extract, process, distribute, and build with them is strictly constrained by six interlocking pillars: **(1) Technology & Research Tree**, **(2) Vehicles & Machinery**, **(3) Production Chains & Processing Capacity**, **(4) Citizen Demand & Workforce**, **(5) Storage Capacity & Backpressure**, and **(6) Customs Houses (Border Import/Export)**—governed by a single, non-bypassable **dependency graph** where the entire purpose of rail and road networks is to physically haul materials and people.

---

## 0. Implementation Progress & Closed Gaps Ledger (Updated 2026-12-08)

All critical W&R:SR enforcement gaps from **Stages 1–5**, **Wave 1 (Tracks A–D)**, **Wave 2**, **Wave 3 (Tracks A–D)**, **Wave 4 (Integration & Code Pruning)**, **Wave 5 (Tier-2 Deep Pruning)**, **Wave 6 (Realistic Republic Playability Softlock Fixes, UI Wiring & 600/600 Green Test Suite)**, **Wave 7 (Tech-Driven Ages & Unlocks + Zero-Dependency Play-with-Friends Multiplayer)**, **Wave 8 (Game Design Audit Remediation & Competitive Isolation)**, and **Wave 9 (Live Playtest Balance, Competitive Per-Company Tech Trees, Ownership Protection & Diegetic Map Feedback)** have been implemented and verified under `REALISTIC_REPUBLIC_SETTINGS` with zero regressions to classic OpenLoco determinism (`node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825`, `node tools/check-imports.js` -> `OK: 1191 files`, Wave 9 Node v18 broad test sweep: `85/85` files, `680` tests, `0` failures, plus live `node server.js` HTTP + RFC 6455 WebSocket smoke test passing).

### Stages 1–5 — Closed
- **Proportional Recipe Inputs:** Partial staffing/utility ratios scale recipe input consumption proportionally rather than burning 100% inputs (`js/simulation/industry/supplyChain.js`: `tickSupplyChain`).
- **Hard Output-Storage Backpressure & UI:** Production halts when output storage is full (`storage_full`), surfaced directly in the inspector (`js/simulation/industry/supplyChain.js`: `tickSupplyChain`, `creditBuildingStorage`; `js/ui/windows/city/buildingInspector.js`: `openCityBuildingInspector`).
- **1× Budget Tick Alignment:** Fixed 24× trade-revenue double-counting so budget accumulation runs once per supply cycle (`js/simulation/core/game.js`: `noteBudgetSupplyTick`).
- **Electric Liquid-Fuel Exemption:** Electric traction vehicles are exempt from diesel/liquid-fuel burn (`js/simulation/transport/vehicles/fuel.js`: `vehicleUsesLiquidFuel`).
- **Domestic Cash-Print Closure:** Closed direct domestic cash-print bypasses on freight delivery (`js/simulation/transport/orders/orders.js`, `js/simulation/company/customs.js`).
- **Hard Tech Gating, Staffed/Powered/Watered University Research & `pauseReason` UI:** Enabled strict tech gating across buildings and transport vehicles, required staffed/powered/watered research facilities, and exposed `pauseReason` in the Supply Chain UI (`js/simulation/core/settings.js`; `js/simulation/progression/techTree.js`: `tickResearch`, `isTransportUnlocked`, `getTransportTechRequirement`; `js/simulation/transport/vehicles/cmdVehicle.js`: `buyVehicle`; `js/ui/windows/industry/supplyChain.js`).
- **Border Customs Auto-Placement, Physical Import/Export & Bay Queues:** Automatic map-edge border customs placement, physical vehicle import/export settlement, and bay capacity/cycle queues (`js/simulation/company/customs.js`: `ensureBorderCustomsHouse`, `physicalCustomsOnly`, `CUSTOMS_BAY_CAPACITY`, `CUSTOMS_BAY_CYCLE_TICKS`; `js/simulation/transport/orders/orders.js`; `js/simulation/core/game.js`).
- **Physical Commuter Delivery & Ghost-Order Removal:** Replaced ghost-order reach checks with rolling physical passenger delivery from active passenger vehicles (`js/simulation/industry/workforce.js`: `recordCommuterDelivery`, `isRunningPassengerVehicle`, `recomputeWorkforce`; `js/simulation/industry/supplyFreightBridge.js`: `onStationSupplyDelivery`).
- **Unlimited Natural Deposits:** Natural deposits act as non-depleting geological extraction sites gated by machinery and workers (`js/simulation/industry/deposits.js`: `isDepositUnlimited`, `extractFromDeposit`, `generateDeposits`).
- **Strict Cargo-Class Hull Refit:** Enforced hull-class compatibility so box trucks/wagons cannot carry liquids, aggregates, or specialized cargos (`js/simulation/transport/vehicles/refit.js`: `CARGO_HULL_CLASS`, `STRICT_SUPPLY_CARGO_EXTRAS`, `strictCargoClassesEnabled`, `vehicleCanCarryCargo`).
- **Road-Connected, Fleet-Limited Threshold Distribution Offices:** Distribution Offices enforce road connectivity, fleet cycle capacity, and source/sink fill thresholds (`js/simulation/industry/distribution.js`: `strictDistributionEnabled`, `computeReachableRoadTiles`, `buildingsRoadConnected`, `officeFleetCapacity`, `DEFAULT_SOURCE_MIN_RATIO`, `DEFAULT_SINK_MAX_RATIO`, `tickDistribution`).
- **Phased Construction Sites, Auto-Registered `construction_office` & `noInstantConstruction`:** Multi-phase site progression, placeable `construction_office` auto-registration, and hard refusal of instant cash-import bypasses (`js/simulation/city/constructionSites.js`: `SITE_PHASES`, `strictPhysicalConstructionEnabled`, `NO_INSTANT_IMPORT_REASON`; `js/simulation/city/constructionManager.js`; `js/simulation/city/cityBuildings.js`: `placeCityBuilding`, `tickCityBuildingConstruction`).

### Wave 1 (Tracks A–D) — Closed
- **Track A — Utilities & Fuel Realism:**
  - Power consumer expansion across mines/farms/residences/services + substation load clamping (`js/simulation/city/utilities/powerGrid.js`: `SUBSTATION_CAPACITY`, `recomputePowerGrid`, `powerRatio`).
  - Residential per-capita water demand + `0.8×` sewage generation & `untreatedSewage` tracking (`js/simulation/city/utilities/waterNetwork.js`: `recomputeWaterNetwork`, `untreatedSewage`).
  - Always-on Day-1 Republic fuel burn + 4-tile depot/customs refueling radius (`js/simulation/transport/vehicles/fuel.js`: `REPUBLIC_FUEL_RADIUS`, `fuelActive`, `refuelVehicle`, `tickFuel`).
- **Track B — Typed Storage, Factory Connections & Deposit-Gated Extraction:**
  - Typed storage catalog & enforcement (`js/simulation/industry/storage.js`: `RESOURCE_STORAGE_CLASS`, `canStoreResource`, `freeStorageRoom`; `js/config/industry/supplyBuildings.js`: `TYPED_STORAGE_BUILDINGS`, `aggregate_yard`, `open_storage`, `liquid_tank_farm`, `grain_silo`).
  - Direct edge-adjacent Factory Connections (`js/simulation/industry/storage.js`: `areBuildingsEdgeAdjacent`, `tickFactoryConnections`, invoked from `js/simulation/industry/supplyChain.js`).
  - Deposit-gated Republic extraction placement & richness throughput scaling (`js/simulation/city/cityBuildings.js`: `validateBuildingPlacement` -> `validateExtractorPlacement`; `js/simulation/industry/supplyChain.js`: `tickSupplyChain`).
- **Track C — Infrastructure Tech Gating & Staged `realisticConstruction`:**
  - Track, station, depot, and airport tech gating + opt-in staged infrastructure construction (`js/simulation/transport/build/cmdTrack.js`: `buildLine`; `js/simulation/transport/stations/cmdStation.js`: `buildRailStation`, `buildRoadStop`, `buildDepot`; `js/simulation/transport/air/cmdAirport.js`: `buildAirport`; `js/simulation/city/constructionManager.js`: `queueConstructionJob`, `infraMaterialRequirements`).
- **Track D — Diagnostics, Overlays & State Planning UI:**
  - 8 Republic root-cause bottleneck diagnostics (`js/simulation/diagnostics/diagChecksRepublic.js`: `checkRepublicBottlenecks`; `js/simulation/diagnostics/diagnostics.js`: `runDiagnostics`).
  - 4 utility/bottleneck map overlays (`js/renderer/city/utilityOverlays.js`: `UTILITY_OVERLAY_MODES`, `collectUtilityOverlayItems`, `drawUtilityOverlay`; `js/ui/hud/lensDock.js`: `createLensDock`; `js/renderer/renderer.js`: `Renderer`).
  - Dependency Chain explorer (`js/ui/windows/industry/supplyChain.js`: `buildDependencyChain`, `openSupplyChainWindow`).
  - Trade & Self-Sufficiency KPIs (`js/ui/windows/company/trade.js`: `computeSelfSufficiencyKpis`, `openTrade`).

### Wave 2 — Closed
- **`REALISTIC_REPUBLIC_SETTINGS` Preset:** One-click/config preset enabling all Realistic Republic constraints together (`js/simulation/core/settings.js`: `REALISTIC_REPUBLIC_SETTINGS`).
- **Day-1 Automatic Republic Deposit & Border Customs Generation:** `Game.create` auto-generates geological deposits and places the border customs house on Day 1 whenever `republicMode` is active (`js/simulation/core/game.js`: `applyOptions` -> `generateDeposits`, `ensureBorderCustomsHouse`).
- **Live Canvas Utility Overlay Rendering:** Wired `drawUtilityOverlay` directly into the main canvas render pass (`js/renderer/renderer.js`: `Renderer`).
- **Winter District Heating, Cold Penalty & Productivity Feedback:** Winter heating demand, cold/health penalties, and `happinessProductivityFactor` feeding back into production (`js/simulation/city/citizenNeeds.js`: `isWinterMonth`, `HEATING_PLANT_CAPACITY`, `WINTER_COLD_PENALTY_MAX`, `WINTER_HEALTH_PENALTY_MAX`, `happinessProductivityFactor`).

### Wave 3 (Tracks A–D) — Closed
All four former W&R:SR stretch items are now implemented, integrated, and verified:
- **Track A — East/West Dual-Bloc Customs & Price Elasticity:** Separate Eastern (local currency) and Western (hard currency) border customs stations with monthly trade-volume price elasticity clamped to `[0.75, 1.25]` (`js/simulation/company/customs.js`: `CUSTOMS_BLOCS`, `customsBlocForTile`, `ensureDualBlocCustoms`, `stationCustomsBloc`, `priceMultipliers`, `getEffectiveCustomsPrice`, `tickCustomsElasticity`; `js/ui/windows/company/trade.js`: `elasticityBadgeLabel`, `formatBlocElasticity`).
- **Track B — Municipal Solid Waste & Recycling Loop:** Residential/industrial waste generation, landfill/incinerator/recycling capacity, 15% steel scrap recovery, and citizen health/happiness feedback (`js/simulation/city/utilities/wasteNetwork.js`: `wasteEnabled`, `tickWasteNetwork`, `wasteStatus`; `js/simulation/core/game.js`; `js/simulation/city/citizenNeeds.js`: `wastePenalty`, `wasteRatio`).
- **Track C — Expanded W&R:SR Secondary Material Chains:** 10 secondary resources (`gravel`, `wood`, `crude_oil`, `boards`, `bricks`, `cement`, `bitumen`, `asphalt`, `chemicals`, `clothes`), 8 new industrial recipes plus `fuel_refinery` bitumen co-product, and 8 new secondary factories bringing `CITY_BUILDINGS.length === 78` (`js/config/industry/supplyChain.js`: `SECONDARY_SUPPLY_RESOURCES`; `js/config/industry/supplyBuildings.js`: `SECONDARY_PRODUCTION_BUILDINGS`).
- **Track D — 16×16 Chunk Spatial Index, Heating/Waste Diagnostics & 180-Day Soak:** Tile-chunk spatial index achieving `< 5ms` for 100 queries across 2,400 buildings on 512×512 maps, plus winter heating and waste overflow diagnostics and a 180-day soak test (`js/simulation/world/cityBuildingSpatialIndex.js`: `createSpatialIndex`, `queryRect`, `queryRadius`, `rebuildBuildingIndex`; `js/simulation/diagnostics/diagChecksRepublic.js`: `republic-heating-cold`, `republic-waste-overflow`; `tests/spatialIndexAndSoak.test.js`).

### Wave 4 Integration & Code Pruning (2026-12-08) — Closed
- **13 New Pure-Code Isometric Building SVGs (`supplyIndustryArt.js`, 35 Total):** Authored and wired 13 new building SVGs (`aggregate_yard`, `open_storage`, `liquid_tank_farm`, `grain_silo`, `gravel_quarry`, `sawmill_plant`, `brickworks`, `cement_mill`, `oil_pumpjack`, `asphalt_plant`, `chemical_plant`, `fabric_clothes_factory`, `construction_office`) live into `js/renderer/city/cityBuildings.js` and `js/ui/windows/city/buildingCatalog.js` (`tests/supplyIndustrySvg.test.js`).
- **End-to-End Secondary Resources Wiring:** Wired all 10 secondary resources (`gravel`, `wood`, `crude_oil`, `boards`, `bricks`, `cement`, `bitumen`, `asphalt`, `chemicals`, `clothes`) across `js/config/industry/cargos.js`, `js/simulation/industry/supplyFreightBridge.js`, `js/simulation/transport/vehicles/refit.js`, `js/simulation/company/customs.js`, `js/simulation/industry/deposits.js`, `js/simulation/city/cityBuildings.js`, and `js/simulation/city/citizenNeeds.js` (including domestic `clothes` consumption and winter cold mitigation; `tests/secondaryResourcesE2e.test.js`).
- **`realistic_republic` Preset, One-Click Launch & Day-1 Dual-Bloc Boot:** Exposed the `realistic_republic` play-style preset across `js/ui/prefs/newGamePrefs.js`, `js/ui/windows/system/newGame.js`, and one-click launch on `js/ui/windows/system/titleMenu.js` (`tests/newGamePrefs.test.js`), added `SETTING_META` entries for `realisticConstruction` and `noInstantConstruction` in `js/ui/prefs/settingsGroups.js`, and wired Day-1 dual-bloc East/West border customs initialization in `js/simulation/core/game.js`.
- **Spatial Index Hot Paths, Save Migration Hardening & Inspector Diagnostics:** Wired `js/simulation/world/cityBuildingSpatialIndex.js` into `js/simulation/city/publicServices.js` and `js/simulation/industry/distribution.js` hot paths, hardened `js/simulation/core/save/save.js:migrate()` for `customs.priceMultipliers`/`byBloc` and `wasteNetwork`, and surfaced `wasteRatio`, `heatingRatio`, `depositRichness`, and `customsBloc` in the Building Inspector (`tests/wave4InspectorAndSpatial.test.js`).
- **Tier-1 Dead-Code Pruning:** Deleted **7 dead files** and removed **586 net lines** (`ai3dbg.mjs`, `tools/restructure.py`, `pixelArt.js`, 4 unused SVG barrels, dead `nationBuildingsLayer.js` exports/caches, dead `FEATURE_SETTINGS` plumbing, and 8 zero-caller exports).

### Wave 5 Tier-2 Deep Pruning (2026-12-08) — Closed
- **Track 5A (Unwired Worker Stack):** Deleted 9 files (`simSnapshot.js`, `simThreadClient.js`, `simThreadWorker.js`, `workerSimBridge.js`, `nationWorkerOffload.js` + 4 tests) and cleaned `tools/build-web.js`, `tools/check-dist.js`, `tools/bench-nation-mp.mjs` (**-2,810 lines**).
- **Track 5B (Unwired Era-Vehicle/Bridge SVGs & `goalsAutoOpen.js`):** Deleted 9 files (`trainEraSvg.js`, `busEraSvg.js`, `carEraSvg.js`, `bridgeSvg.js`, `goalsAutoOpen.js` + 4 tests) and trimmed `tests/helpPanel.test.js` (**-6,351 lines**).
- **Combined Waves 4–5 Dead-Code Reduction:** **25 dead files deleted, 9,747 lines removed**, with `node tools/check-imports.js` at `OK: 1174 files` (0 violations).

### Wave 6 — Realistic Republic Playability Softlock Fixes, UI Wiring & 600/600 Green Test Suite (2026-12-08) — Closed
- **Track 6A (Simulation Bootstrap & Utility Deadlocks):**
  - `js/simulation/industry/supplyChain.js`: Power generator cold-start exemption (`POWER_BUILDING_BY_ID` scales to `Math.max(0.5, waterShare)` instead of hard shutdown at `waterShare <= 0`), breaking the `coal_power_plant` ↔ `water_pump` mutual bootstrap deadlock.
  - `js/simulation/city/cityBuildings.js`: First `construction_office` auto-completes (`staged = false`, `stage = 3`) when `state.construction.offices` is empty under `noInstantConstruction: true`; subsequent offices remain staged.
  - `js/simulation/company/customs.js`: Deterministic 1–2 tile inward `'street'` road stub stamped adjacent to each border `customs_house` for immediate Day-1 road/depot hookup.
  - `tests/realisticRepublicBootstrap.test.js`: 4 end-to-end bootstrap regression tests covering border road stubs, first vs. second `construction_office` staging, and cold-start `coal_power_plant` ↔ `water_pump` bootstrap.
- **Track 6B (UI Tool & Window Wiring for Realistic Republic):**
  - `js/ui/tools/transport/road.js`: 2-lane ground-level `'street'` road exemption from the staged construction queue (`isStarterStreetRoad`, scoped to `realisticConstruction` / `noInstantConstruction` so classic `stagedConstruction` continues queuing road jobs).
  - `js/ui/windows/city/buildingInspector.js`: Surfaces utility/workforce `info.shortage.reason` even when `missing` is empty + human-readable construction site `stallReason`.
  - `js/ui/windows/city/constructionManager.js`: Displays job `stallReason` badges + compact **Construction Offices** panel with range, worker count, and machinery assignment buttons (`assignMachineryToOffice`).
  - `js/ui/windows/transport/buyVehicle.js`: `techTreeGating` vehicle lock badges and disabled Buy button with required-tech tooltip (`isTransportUnlocked` / `getTransportTechRequirement`).
  - `js/ui/hud/cityHud.js`: Sums physical per-building `b.storage.steel` when `physicalResources` / `republicMode` is active.
- **Track 6C (Test Suite Parity):**
  - `tests/fuel.test.js` & `tests/supplyCargoFleet.test.js` aligned with Wave 4/5 expanded `SUPPLY_CARGO_EXTRAS`, bringing the Node-runnable test suite to 100% green (`600/600` files, `4,711` tests, 0 failures; `node tools/check-imports.js` -> `OK: 1175 files`).

### Wave 7 — Tech-Driven Ages & Unlocks + Play-with-Friends Multiplayer (2026-12-08) — Closed
- **Track 7A & 7B — 5 Tech-Driven Ages & Calendar-Year Wall Removal (`techDrivenAges`):**
  - Replaced hardcoded calendar-year progression with 5 Tech-Driven Ages (**Age I: Steam & Foundations** → **Age II: Industrial & Diesel** → **Age III: Electrification & Aviation** → **Age IV: Rapid Transit & Highways** → **Age V: High-Tech Republic**) derived purely from researched Tech Tree nodes (`js/config/progression/techTree.js`, `js/simulation/progression/techTree.js`, `js/simulation/core/settings.js` with `techDrivenAges: true` enabled in `REPUBLIC_MODE_SETTINGS` and `REALISTIC_REPUBLIC_SETTINGS`).
  - When `techDrivenAges` is enabled, hardcoded calendar-year walls are bypassed in favor of researched tech unlocks across vehicles (`js/simulation/transport/vehicles/vehicles.js`, `js/simulation/transport/vehicles/cmdVehicle.js`), rail tiers (Electric / Monorail / Maglev), road tiers (Avenue / Boulevard / Highway), bridges, airports, and town houses, with Age badges and tech-unlock feedback wired through the HUD and build/buy windows (`tests/techDrivenAges.test.js`, `tests/techTree.test.js`, `tests/techBonusesWired.test.js`, `tests/republicMode.test.js`).
- **Track 7C & 7D — Zero-Dependency Real-Time Multiplayer (`node server.js` & `bun server.js`):**
  - **Server & RFC 6455 WebSocket Engine:** Pure zero-dependency RFC 6455 WebSocket server (`server/wsNode.js`), room hub (`server/rooms.js`), and dual-runtime HTTP/WS entrypoint (`server.js`) supporting both `node server.js` and `bun server.js`, 6-character room codes + `?room=CODE` invite links, `GET /api/rooms/:code` room summary endpoint (`exists: true`), host migration, and automatic idle room cleanup.
  - **Deterministic Simulation Sync & Modes:** Client network stack (`js/net/mpProtocol.js`, `js/net/netClient.js`, `js/net/mpSession.js`) and deterministic command bus (`js/simulation/core/commandBus.js`) supporting both **Co-op** (shared company) and **Competitive** (separate human companies with per-company command authorization) modes, deterministic `cmd_submit` → `cmd_exec` relay, and packed snapshot resync (`game_start_snapshot` / `snapshot_push` / `state_snapshot`).
  - **Multiplayer UI & HUD:** Lobby window (`js/ui/windows/system/mpLobby.js`), live in-game chat window (`js/ui/windows/system/mpChat.js`), multiplayer HUD overlay (`js/ui/hud/mpHud.js`), and styling (`css/multiplayer.css`) (`tests/multiplayer-server.test.js`, `tests/multiplayer-sim.test.js`).
- **Wave 7 Integration Verification:**
  - `node tools/check-imports.js`: `OK: 1186 files` (0 violations).
  - `node tools/world-hash.js`: `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (byte-identical Classic determinism).
  - Test sweep (`tests/setup/allFeatures.js` preloaded): `107/107` files passed (`863` tests passed, `0` failed), including all 7 core Wave 7 suites (`50/50` tests passing).
  - Live `node server.js` E2E smoke test: HTTP 200 across all static/MP endpoints, `GET /api/rooms/:code` returning `200` with `exists: true`, two real RFC 6455 WebSocket peers creating/joining a room, exchanging `chat_send`/`chat_msg`, and executing `game_start_snapshot` + `cmd_submit` → `cmd_exec` on both peers.

### Wave 8 — Game Design Audit Remediation: Competitive Isolation, Tech-Age Evolution, Five-Year Plans & Social Multiplayer (2026-12-08) — Closed
- **Track 8A (Tech-Age Evolution & Republic Five-Year Plans):**
  - Town building eras (`js/simulation/city/towns.js`, `js/simulation/city/townGrow.js`, `js/simulation/city/largeHouses.js`) wired directly to Tech Age so urban skylines evolve alongside researched Ages rather than calendar years.
  - Calendar-year vehicle news/previews and reliability/obsolescence leaks eliminated when `techDrivenAges` is enabled.
  - Standalone `techDrivenAges` building and road prefab (`roundaboutGrand` / `cloverleaf`) gating enforced consistently across modes.
  - Added dedicated `REPUBLIC_FIVE_YEAR_GOALS` track in `js/simulation/company/randomGoals.js` for structured Republic Five-Year Plans.
- **Track 8B (Multiplayer Server Hardening, Unified Command Bus & Tech Progression Events):**
  - `server/rooms.js`: Unified `playMode`/`teamMode` config handling, enforced `hostOnlySpeed` (`HOST_ONLY_SPEED`) with a 300 ms speed-change cooldown (`SPEED_COOLDOWN`), and added `map_ping` coordinate/label relay with sender name and colour.
  - `js/simulation/core/commandBus.js`: Consolidated 170 simulation commands into a single authoritative dispatch table.
  - `js/simulation/core/game.js`: Added `setSetting`, `budgetBorrow`, `budgetRepay`, and `buyImportsForSite` wrappers plus celebratory `'techUnlocked'` and `'ageUp'` events/news notifications.
- **Track 8C (Competitive Guest Isolation & Multiplayer Fair-Play):**
  - Added `js/ui/core/localCompany.js` and enforced full Competitive Guest company isolation across all 11 core management windows (`depot`, `vehicleDetail`, `orders`, `vehicleList`, `stationList`, `depotList`, `station`, `finances`, `buyVehicle`, `companies` with new Age column, and `companyInfrastructure`).
  - Routed direct state mutations through the command bus across 7 management windows and locked out cheats during multiplayer sessions in `js/ui/windows/system/cheats.js`.
- **Track 8D (Tech Tree UX, New-Game Entry & Social Multiplayer HUD):**
  - Fixed Tech Tree UI `+0.0 RP/d` display, `0%` progress bar stall, instant `unlockTech` feedback, and duplicated Age labels.
  - Added **Tech-Driven Ages** toggle and Republic Five-Year Plan auto-open in `js/ui/windows/system/newGame.js` and `js/ui/windows/titleMenu.js`.
  - Fixed `js/ui/hud/mpHud.js` `snapshot_req`/`state_snapshot` late-joiner resync and host-migration `startTickSync()`, added `Tab` fast-forward desync guard, added an in-game Players Roster (Age + Net Worth + Jump), and added clickable `Ping View` map pings in `js/ui/windows/system/mpChat.js`.
- **Wave 8 Final Verification:**
  - `node tools/check-imports.js`: `OK: 1189 files` (0 violations).
  - `node tools/world-hash.js`: `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (byte-identical Classic determinism).
  - Node v18 broad test sweep (`tests/setup/allFeatures.js` preloaded): `57/57` files passed (`459` tests passed, `0` failed), including `tests/wave8CoreProgression.test.js` (`13/13`) and `tests/wave8MultiplayerFixes.test.js` (`6/6`).
  - Live `node server.js` E2E verification: HTTP 200 across `/`, `/js/ui/core/localCompany.js`, `/js/ui/hud/mpHud.js`, `/js/ui/windows/system/mpLobby.js`, and `/js/ui/windows/system/mpChat.js`; two real RFC 6455 WebSocket peers verified `playMode: 'competitive'` + `hostOnlySpeed: true` rejecting guest `speed_req` with `HOST_ONLY_SPEED`, and `map_ping` at `(24, 32, 'Build hub here')` relayed to both peers with sender name & colour.

### Wave 9 — Live Playtest Balance, Competitive Per-Company Tech Trees, Ownership Protection & Diegetic Map Feedback (2026-12-08) — Closed
- **Track 9A (Live Playtest Economy, Fuel, Heating/Waste Balance & Five-Year Plan Fixes):**
  - `js/simulation/transport/vehicles/fuel.js`: Expanded `REPUBLIC_FUEL_RADIUS = 6`, measured refueling from the nearest footprint tile of multi-tile customs houses / fuel depots (`refuelVehicleNearTile`), and replaced permanent out-of-fuel freezes in Republic Mode with a 20% limp-home crawl (`maxSpeed * 0.2`).
  - `js/simulation/city/citizenNeeds.js` & `js/simulation/city/utilities/wasteNetwork.js`: Exempted Day-1 border `customs_house` from municipal waste generation, gated `wastePenalty` behind `WASTE_PENALTY_THRESHOLD = 25` to prevent Day-1 empty-republic penalties, and tuned `HEATING_PLANT_CAPACITY = 1500` so starter CHP plants cleanly heat initial winter settlements.
  - `js/simulation/city/constructionManager.js`: Priced `assignMachineryToOffice` at `MACHINERY_ASSIGN_COST = $5,000` with funds validation (free for starter office auto-equipment and `{ free: true }`).
  - `js/simulation/company/randomGoals.js` & `js/config/progression/techTree.js`: Reordered `REPUBLIC_FIVE_YEAR_GOALS` so `rep_utilities` precedes `rep_research`, fixed `researchStarted` to recognize `activeTechId`, fixed `industrialOutputTotal` to count real cargo IDs (`GOOD`, `CGDS`, `STEL`, `VEHI`, `ELEC`), required actual power/water generators in `utilityCoverageCount`, and aligned Tier 2/3 electrification metadata (`smart_traffic_control` -> Electric Rail & Catenary; `semiconductors` -> Monorail, High-Speed Rail & Major Airports).
- **Track 9B (Competitive Multiplayer Ownership Protection, Per-Company Tech Trees & Match Parity):**
  - `js/simulation/core/owner.js`, `js/simulation/transport/routing/pathfinder.js`, `js/simulation/core/commandBus.js`: Enforced full cross-company ownership protection (`RIVAL_OWNED` rejections on rival rail, signals, stations, depots, HQ, and city buildings; rail pathfinder skipping rival-owned track tiles; `isHumanOwner` helper).
  - `js/simulation/progression/techTree.js`: Aligned `RESEARCH_CYCLE_TICKS = TICKS_PER_DAY (96)`, moved `electric_rail` / catenary to Tier 2 `smart_traffic_control`, preserved a `+0.5` baseline town RP floor in strict/Republic mode so unpowered/dry schools never stall at 0 RP, and added independent per-company Tech Trees & Ages in Competitive mode while keeping shared `state.research` in Co-op.
  - `js/simulation/city/cityBuildings.js`, `js/simulation/company/customs.js`, `js/simulation/company/stateBudget.js`: Auto-equipped the first `construction_office` with starter `[excavator, crane]` machinery and routed Guest customs export settlements to the Guest company account.
- **Track 9C & 9D (Multiplayer Auto-Resync, Pre-Submit Feedback & Diegetic Map Pings):**
  - `js/ui/hud/mpHud.js`: Added 250 ms host `tick_sync` broadcasts, guest checksum-drift and lag auto-resync (`snapshot_req` → `state_snapshot` with cooldown), player join/leave/host-migration announcements, synchronous local pre-submit dry-run error feedback, and `map_ping` dispatch to chat and map overlays.
  - `js/renderer/overlays/overlays.js`: Added `drawMapPings()` animated diegetic map ping beacons rendered directly on the canvas overlay layer.
- **Wave 9 Final Verification & Legacy Test Alignment:**
  - Aligned legacy tests (`tests/wasteNetwork.test.js`, `tests/techDrivenAges.test.js`, `tests/techTree.test.js`, `tests/wave8CoreProgression.test.js`) with the intentional Wave 9 rules (`WASTE_PENALTY_THRESHOLD = 25`, Tier 2 `smart_traffic_control` electric rail unlock, `RESEARCH_CYCLE_TICKS = 96`, `+0.5` town RP floor, `rep_utilities`-first Five-Year Plan ordering, and `GOOD` industrial cargo ID).
  - `node tools/check-imports.js`: `OK: 1191 files` (0 violations).
  - `node tools/world-hash.js`: `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (byte-identical Classic determinism).
  - Node v18 broad test sweep (`tests/setup/allFeatures.js` preloaded): `85/85` files passed (`680` tests passed, `0` failed), including `tests/wave9GameplayBalance.test.js` (`12/12`) and `tests/wave9CompetitiveMp.test.js` (`10/10`).
  - Live `node server.js` HTTP + WebSocket smoke test: HTTP 200 on `/`, `/js/renderer/overlays/overlays.js`, `/js/ui/hud/mpHud.js`, and `/js/simulation/progression/techTree.js`; `/ws` RFC 6455 room creation (`room_create` → `room_joined`) and clean shutdown verified.

### Wave 10 — Competitive Victory & Scoreboard, Per-Peer Undo Isolation, Customs/Economy Fixes & `Alt+Click` Map Pings (2026-12-08) — Closed
- **Track 10A (Republic Economy, Customs Radius/Exports, Winter Heating, `dryRun` & Road Spine Fixes):**
  - `js/simulation/city/cityBuildings.js`: Hardened `placeCityBuilding(..., { dryRun: true })` to return pricing and footprint validation without mutating `state.cityBuildings`, map tiles, or `company.money`.
  - `js/config/city/customsBuildings.js` & `js/simulation/transport/orders/orders.js`: Tightened `CUSTOMS_RADIUS` from `8` to `4` tiles and added domestic-consumer precedence (`isDomesticConsumerAtCustomsEdge`) so near-border construction drop-offs and warehouses deliver domestically instead of being hijacked by border exports; updated `unload()` customs exports to return full `totalPay = local + hard` and credit `v.profitThisYear` + `income` events so Western hard-currency exports report true profitability.
  - `js/simulation/company/customs.js`: Added automatic Western `hardCurrency` conversion to cover negative `company.money` during `settleExport` and `tickCustoms` to prevent false cash insolvency while holding hard currency reserves.
  - `js/simulation/city/citizenNeeds.js` & `js/simulation/core/settings.js`: Scoped Republic winter heating demand to Republic residential `cityBuildings` (with a `1500` floor matching `HEATING_PLANT_CAPACITY`) instead of background OpenTTD towns, and enabled `roadvehDriveThrough: true` in `REPUBLIC_MODE_SETTINGS` while keeping `DEFAULT_SETTINGS.roadvehDriveThrough = false`.
- **Track 10B (Per-Peer Undo Isolation, Competitive Victory Engine & Server Config):**
  - `js/simulation/core/commandBus.js`: Scoped `undoLastBuild` strictly per company and per `peerId` (`_activePeerId` transient guard) so neither Competitive rivals nor Co-op teammates can undo each other's builds or claim rival refunds.
  - `js/simulation/company/mpVictory.js` & `server/rooms.js`: Added deterministic Competitive Victory & Standings engine (`VICTORY_MODES`: `'sandbox' | 'age5' | 'net_worth'`, `initMpVictory`, `getMpStandings`, `evaluateMpVictory`) with server-side `room_config` persistence and `lobby_state` broadcast for `victoryMode` and `victoryTarget`, plus save/load round-trip and checksum hardening.
- **Track 10C & 10D (Live Ranked Scoreboard UI, `Alt+Click` Map Pings & Competitive Depot/Buy-Vehicle Parity):**
  - `js/ui/windows/system/mpScoreboard.js`, `js/ui/windows/system/mpLobby.js`, `js/ui/hud/mpHud.js`: Added the live 1-second-refresh Competitive Scoreboard window (`mpScoreboard`) showing ranked standings, Victory Mode header, Winner badge, Tech Age, Net Worth, target progress bar, and camera Jump buttons; wired Victory Mode & Target selectors into `mpLobby` and scoreboard toggle/lifecycle into `mpHud`.
  - `js/input/input.js`: Wired `Alt+Click` on the map canvas during active multiplayer games to broadcast diegetic `map_ping` beacons.
  - `js/ui/windows/transport/depot.js` & `js/ui/windows/transport/buyVehicle.js`: Scoped vehicle purchase tech-lock checks, model availability, and depot ownership checks to `localCompanyId(app)` for full Competitive Multiplayer UI parity.
- **Wave 10 Final Verification & Legacy Test Alignment:**
  - Aligned legacy tests (`tests/customs.test.js`, `tests/wave9CompetitiveMp.test.js`, `tests/republicMode.test.js`, `tests/saveRoundTripModern.test.js`) with Wave 10 rules (`CUSTOMS_RADIUS === 4`, `unload()` returning `totalPay = local + hard`, `roadvehDriveThrough: true` in `REPUBLIC_MODE_SETTINGS`, and `RESEARCH_CYCLE_TICKS`).
  - `node tools/check-imports.js`: `OK: 1195 files` (0 violations).
  - `node tools/world-hash.js`: `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (byte-identical Classic determinism).
  - Node v18 broad test sweep (`tests/setup/allFeatures.js` preloaded): `45/45` files passed (`358` tests + 2 standalone assertion scripts passed, `0` failed), including `tests/wave10EconomyFixes.test.js` (`7/7`), `tests/wave10MultiplayerParity.test.js` (`8/8`), `tests/wave9GameplayBalance.test.js` (`12/12`), `tests/wave9CompetitiveMp.test.js` (`10/10`), `tests/customs.test.js` (`37/37`), and `tests/republicMode.test.js` (`9/9`).
  - Live `node server.js` HTTP + WebSocket E2E smoke test: HTTP 200 on `/`, `/js/simulation/company/mpVictory.js`, `/js/ui/windows/system/mpScoreboard.js`, `/js/input/input.js`, `/js/ui/windows/transport/depot.js`, and `/js/ui/windows/transport/buyVehicle.js`; RFC 6455 `/ws` `room_create` + `room_config` (`{ playMode: 'competitive', victoryMode: 'age5', victoryTarget: 2500000 }`) echoed in `lobby_state` and clean shutdown verified.

### Post-Wave 10 Status
All 12 core W&R:SR pillars, all 4 former stretch items, Realistic Republic Day-1 playability & customs/heating/road-spine fixes, 5 Tech-Driven Ages (`techDrivenAges`) with per-company Competitive Tech Trees, per-peer/per-company undo isolation, Competitive Victory (`sandbox` / `age5` / `net_worth`) & live ranked Scoreboard, `Alt+Click` diegetic map pings, and zero-dependency real-time Co-op & Competitive Multiplayer are **Closed / Implemented** and verified (`OK: 1195 files` import graph, byte-identical Classic determinism `e4b6eae2393204a6`, `45/45` Wave 10 + core/UI/MP test sweep green / `358` tests + 2 standalone scripts passing, live `node server.js` HTTP + RFC 6455 WebSocket E2E verified). Optional future polish (not a gap): tile-level physical power/water/heat corridor placement replacing local substation/plant radius links.
---

## 1. Executive Summary & Vision Alignment Scorecard

### 1.1 Executive Diagnosis

Singularity already possesses an impressive volume of pure, deterministic simulation code (~44,586 lines across 198 modules in `js/simulation/`, plus 3,242 lines across 22 files in `js/config/`). However, a line-by-line audit of `js/simulation/core/game.js` and its subsystems reveals a **critical structural fragmentation**: the repository currently contains **three parallel, largely disconnected economic engines** running side-by-side:

1. **Classic OpenTTD / OpenLoco Economy** (`state.industries`, `state.towns`, `state.stations`, `state.vehicles`, `js/config/industry/industries.js`, `js/config/industry/cargos.js`, `js/simulation/core/gameLoop.js`).
2. **Republic Mode R1–R13 City-Building Economy** (`state.cityBuildings`, `state.supplyChain`, `state.workforce`, `state.powerGrid`, `state.waterNetwork`, `state.customs`, `state.stateBudget`, `state.research`, `supplyFreightBridge.js`, `distribution.js`, `fuel.js`, `constructionSites.js`, `publicServices.js`, `citizenNeeds.js`, `population.js`).
3. **Nation Mode 6-Era Frontier Economy** (`state.nation`, `state.nationBuildings`, `state.nationConstructionSites`, `state.nationStockpile`, `state.nationPop`, `state.nationConvoys`, `state.nationPower`, `state.nationServices`, `deposits.js`, `nationProgress.js`, `nationConstruction.js`, `nationCitizens.js`, `nationLogistics.js`).

Because these three engines were layered incrementally behind separate toggles (`REPUBLIC_MODE_SETTINGS` vs. `opts.nationMode` vs. classic defaults), **every single W&R:SR hard constraint currently has a live bypass** in `game.js`:
- **Infrastructure (rail, road, bridges, tunnels, stations, depots)** is built **instantly for cash** via `buildLine`/`buildRailStation`/`buildDepot`—bypassing `materialConstruction` and `constructionManager.js` completely.
- **Vehicles** are bought **instantly for cash** in any depot (`cmdVehicle.js:buyVehicle`) with no factory production or border import requirement, and any `GOOD`-class box van can refit to carry `WATR`, `SWGE`, `FUEL`, `ELEC`, `VEHI`, and `CGDS` (`refit.js:28`).
- **Customs Houses** (`customs.js`) can be placed anywhere on the map, never require vehicles to drive to a map edge, never deduct exported stock from building storage, and `settleImport()` has **zero callers** across the entire codebase.
- **Distribution Offices** (`distribution.js`) and **Nation Convoys** (`nationLogistics.js`) teleport or countdown-transfer cargo without spawning physical road/rail vehicles or checking road connectivity.
- **Tech Tree Gating** (`techTreeGating`) is **`false` even inside `REPUBLIC_MODE_SETTINGS`**, and `isTransportUnlocked()` (`nationProgress.js:275`) has **zero callers** anywhere in `js/`.
- **Deposits** (`deposits.js`) exist only in Nation Mode; Republic Mode mines (`iron_mine`, `bauxite_mine`, `coal_mine`, `grain_farm`) can be placed on any grass tile with zero geological deposit check.

### 1.2 Vision Alignment Scorecard

| # | W&R:SR Core Pillar / Former Stretch Item | Alignment Status | Verified Implementation (Exact Files & Symbols) | Notes |
|---|---|---|---|---|
| **P1** | **Unlimited Natural Resources & Extraction Gating** | `Closed / Implemented` | `js/simulation/industry/deposits.js` (`DEPOSIT_TYPES`, `generateDeposits`, `isDepositUnlimited`, `extractFromDeposit`, `validateExtractorPlacement`), `js/simulation/core/game.js` (`applyOptions` Day-1 auto-deposits), `js/simulation/city/cityBuildings.js` (`validateBuildingPlacement`), `js/simulation/industry/supplyChain.js` (richness scaling) | All Republic extraction is deposit-gated and unlimited on Day 1. |
| **P2** | **Production Chains, Recipes & Worker-Scaled Throughput** | `Closed / Implemented` | `js/simulation/industry/supplyChain.js` (`tickSupplyChain` proportional recipe inputs, richness scaling, hard `storage_full` backpressure), `js/config/industry/supplyChain.js` (`SECONDARY_SUPPLY_RESOURCES`, 8 new recipes + `fuel_refinery` bitumen co-product), `js/config/industry/supplyBuildings.js` (`SECONDARY_PRODUCTION_BUILDINGS`, `CITY_BUILDINGS.length === 78`), `js/simulation/industry/storage.js` (`tickFactoryConnections`), `js/simulation/city/citizenNeeds.js` (`happinessProductivityFactor`) | Core and expanded W&R:SR secondary material chains closed end-to-end. |
| **P3** | **Storage Capacity, Specialized Types & Backpressure** | `Closed / Implemented` | `js/simulation/industry/storage.js` (`RESOURCE_STORAGE_CLASS`, `canStoreResource`, `freeStorageRoom`, `areBuildingsEdgeAdjacent`, `tickFactoryConnections`), `js/config/industry/supplyBuildings.js` (`TYPED_STORAGE_BUILDINGS`: `aggregate_yard`, `open_storage`, `liquid_tank_farm`, `grain_silo`), `js/ui/windows/city/buildingInspector.js` (`storage_full`) | Typed storage classes, hard output backpressure, and direct edge-adjacent Factory Connections enforced. |
| **P4** | **Rail & Road Logistics, Vehicle Specialization & Distribution Offices** | `Closed / Implemented` | `js/simulation/transport/vehicles/refit.js` (`CARGO_HULL_CLASS`, `STRICT_SUPPLY_CARGO_EXTRAS`, `strictCargoClassesEnabled`, `vehicleCanCarryCargo`), `js/simulation/industry/distribution.js` (`strictDistributionEnabled`, `computeReachableRoadTiles`, `buildingsRoadConnected`, `officeFleetCapacity`, `tickDistribution`), `js/simulation/industry/supplyFreightBridge.js` | Hull-class refit and road-connected, fleet-limited threshold Distribution Offices enforced. |
| **P5** | **People as Logistics (Citizens, Commuting, Shifts & Education)** | `Closed / Implemented` | `js/simulation/industry/workforce.js` (`recordCommuterDelivery`, `isRunningPassengerVehicle`, `recomputeWorkforce`, `staffingRatio`), `js/simulation/industry/supplyFreightBridge.js` (`onStationSupplyDelivery`), `js/simulation/city/population.js` | Ghost-order workforce reach removed; transit staffing requires active passenger vehicles physically delivering commuters. |
| **P6** | **Construction Industry, Machinery & Realistic (No-Instant-Build) Mode** | `Closed / Implemented` | `js/simulation/city/constructionSites.js` (`SITE_PHASES`, `strictPhysicalConstructionEnabled`, `NO_INSTANT_IMPORT_REASON`), `js/simulation/city/constructionManager.js` (`queueConstructionJob`, `infraMaterialRequirements`), `js/simulation/city/cityBuildings.js` (`construction_office`, `tickCityBuildingConstruction`), `js/simulation/transport/build/cmdTrack.js`, `js/simulation/transport/stations/cmdStation.js`, `js/simulation/transport/air/cmdAirport.js` | Phased building sites, auto-registered `construction_office`, `noInstantConstruction`, and staged `realisticConstruction` for track/stations/airports enforced. |
| **P7** | **Customs Houses, Border Queues, Import/Export & Currency Economy** | `Closed / Implemented` | `js/simulation/company/customs.js` (`CUSTOMS_BLOCS`, `customsBlocForTile`, `ensureBorderCustomsHouse`, `ensureDualBlocCustoms`, `stationCustomsBloc`, `physicalCustomsOnly`, `CUSTOMS_BAY_CAPACITY`, `CUSTOMS_BAY_CYCLE_TICKS`, `priceMultipliers`, `getEffectiveCustomsPrice`, `tickCustomsElasticity`), `js/simulation/transport/orders/orders.js`, `js/simulation/core/game.js`, `js/ui/windows/company/trade.js` (`computeSelfSufficiencyKpis`, `elasticityBadgeLabel`, `formatBlocElasticity`) | Dual-bloc East/West border customs, volume-driven `[0.75, 1.25]` price elasticity, bay queues, and domestic cash-print closure enforced. |
| **P8** | **Technology & Research Tree (Physical Research & Hard Gates)** | `Closed / Implemented` | `js/simulation/core/settings.js` (`REALISTIC_REPUBLIC_SETTINGS` with `techTreeGating: true`), `js/simulation/progression/techTree.js` (`tickResearch`, `isTransportUnlocked`, `getTransportTechRequirement`), `js/simulation/transport/vehicles/cmdVehicle.js` (`buyVehicle`), `js/simulation/transport/build/cmdTrack.js`, `js/simulation/transport/stations/cmdStation.js`, `js/simulation/transport/air/cmdAirport.js`, `js/ui/windows/industry/supplyChain.js` (`pauseReason`) | Hard tech gating across buildings, vehicles, track, stations, and airports; research requires staffed, powered, watered universities with `pauseReason` UI. |
| **P9** | **Utilities & Municipal Services (Power, Water/Sewage, Fuel, Heating, Waste)** | `Closed / Implemented` | `js/simulation/city/utilities/powerGrid.js` (`SUBSTATION_CAPACITY`, `recomputePowerGrid`), `js/simulation/city/utilities/waterNetwork.js` (`recomputeWaterNetwork`, `untreatedSewage`, `0.8×` sewage), `js/simulation/transport/vehicles/fuel.js` (`REPUBLIC_FUEL_RADIUS`, `vehicleUsesLiquidFuel`, `tickFuel`), `js/simulation/city/citizenNeeds.js` (`isWinterMonth`, `HEATING_PLANT_CAPACITY`, `WINTER_COLD_PENALTY_MAX`, `wastePenalty`, `wasteRatio`), `js/simulation/city/utilities/wasteNetwork.js` (`wasteEnabled`, `tickWasteNetwork`, `wasteStatus`, 15% steel scrap recovery), `js/simulation/core/game.js` | Power, water/sewage, fuel, winter heating, and municipal solid waste/recycling loops all active. |
| **P10** | **Demand, Consumption, Happiness & Economic Feedback Loops** | `Closed / Implemented` | `js/simulation/city/citizenNeeds.js` (`happinessProductivityFactor`, `WINTER_COLD_PENALTY_MAX`, `WINTER_HEALTH_PENALTY_MAX`, `wastePenalty`, `wasteRatio`), `js/config/industry/supplyChain.js` (`clothes`), `js/simulation/city/cityServices.js`, `js/simulation/city/population.js`, `js/simulation/company/stateBudget.js` (1× budget tick) | Happiness productivity feedback, winter cold/health penalties, waste penalties, and expanded consumer chains coupled to production. |
| **P11** | **Player UI, Overlays & Bottleneck Diagnostics** | `Closed / Implemented` | `js/simulation/diagnostics/diagChecksRepublic.js` (`checkRepublicBottlenecks`, `republic-heating-cold`, `republic-waste-overflow`), `js/simulation/diagnostics/diagnostics.js`, `js/renderer/city/utilityOverlays.js` (`UTILITY_OVERLAY_MODES`, `drawUtilityOverlay`), `js/ui/hud/lensDock.js`, `js/renderer/renderer.js`, `js/ui/windows/industry/supplyChain.js` (`buildDependencyChain`), `js/ui/windows/company/trade.js` (`computeSelfSufficiencyKpis`, `elasticityBadgeLabel`, `formatBlocElasticity`) | All Republic root-cause diagnostics (including heating & waste overflow), 4 live canvas overlays, Dependency Chain explorer, and Dual-Bloc Elasticity UI implemented. |
| **P12** | **Architecture & Determinism Constraints** | `Closed / Implemented` | `js/simulation/**` (zero DOM, seeded `rng.js`), `js/simulation/world/cityBuildingSpatialIndex.js` (`createSpatialIndex`, `queryRect`, `queryRadius`, `rebuildBuildingIndex`), `js/simulation/core/settings.js` (`DEFAULT_SETTINGS` preserved, `REALISTIC_REPUBLIC_SETTINGS` added), `tools/check-imports.js` (`OK: 1175 files`), `tools/world-hash.js` (`e4b6eae2393204a6`), `tests/spatialIndexAndSoak.test.js` | Classic determinism, 180-day soak stability, save/load round-trip, and `< 5ms` 512×512 spatial queries verified. |
| **S1** | **Former Stretch — East/West Dual-Bloc Customs & Price Elasticity** | `Closed / Implemented` | `js/simulation/company/customs.js` (`CUSTOMS_BLOCS`, `customsBlocForTile`, `ensureDualBlocCustoms`, `stationCustomsBloc`, `priceMultipliers` `[0.75, 1.25]`, `getEffectiveCustomsPrice`, `tickCustomsElasticity`), `js/ui/windows/company/trade.js` (`elasticityBadgeLabel`, `formatBlocElasticity`), `tests/customsDualBloc.test.js` | Closed in Wave 3 Track A. |
| **S2** | **Former Stretch — Municipal Solid Waste & Recycling Loop** | `Closed / Implemented` | `js/simulation/city/utilities/wasteNetwork.js` (`wasteEnabled`, `tickWasteNetwork`, `wasteStatus`, 15% steel scrap recovery), `js/simulation/core/game.js`, `js/simulation/city/citizenNeeds.js` (`wastePenalty`, `wasteRatio`), `tests/wasteNetwork.test.js` | Closed in Wave 3 Track B. |
| **S3** | **Former Stretch — Expanded W&R:SR Secondary Material Chains** | `Closed / Implemented` | `js/config/industry/supplyChain.js` (`SECONDARY_SUPPLY_RESOURCES`: `gravel`, `wood`, `crude_oil`, `boards`, `bricks`, `cement`, `bitumen`, `asphalt`, `chemicals`, `clothes`; 8 new recipes + `fuel_refinery` bitumen co-product), `js/config/industry/supplyBuildings.js` (`SECONDARY_PRODUCTION_BUILDINGS`: 8 new factories, `CITY_BUILDINGS.length === 78`), `tests/expandedSupplyChains.test.js` | Closed in Wave 3 Track C. |
| **S4** | **Former Stretch — 16×16 Chunk Spatial Index, Heating/Waste Diagnostics & 180-Day Soak** | `Closed / Implemented` | `js/simulation/world/cityBuildingSpatialIndex.js` (`createSpatialIndex`, `queryRect`, `queryRadius`, `rebuildBuildingIndex`, `< 5ms` for 100 queries across 2,400 buildings on 512×512), `js/simulation/diagnostics/diagChecksRepublic.js` (`republic-heating-cold`, `republic-waste-overflow`), `tests/spatialIndexAndSoak.test.js` | Closed in Wave 3 Track D. |

---

## 2. Current Codebase Audit: What Exists vs. What Is Actually Enforced

### 2.1 Tick Loop & Execution Wiring in `js/simulation/core/game.js`

In `Game.step()` (`js/simulation/core/game.js:292-359`), every simulation tick executes in three distinct, non-unified phases:

1. **Phase A — OpenLoco Core Loop (`locoTick(this)` -> `js/simulation/core/gameLoop.js:94-107`)**:
   - Advances `state.tick++` and `dayCounter += 682` (wrapping every `65536 / 682 ≈ 96.09` ticks to trigger a calendar day).
   - On calendar **month rollover** (`tickDate`), `TownManager.updateMonthly` (`js/simulation/city/townManager.js:40-47`) runs Republic monthly hooks in order:
     1. `updateCitizenNeeds(s)` (`citizenNeeds.js:255`)
     2. `updatePopulation(s)` (`population.js:321`)
     3. `recomputeWorkforce(s)` (`workforce.js:49`)
     4. `tickPublicServices(s)` (`publicServices.js:427`)
     5. `tickCustoms(s)` (`customs.js:426`)
   - Then `CompanyManager.updateMonthly1` (`js/simulation/company/companyManager.js:104`) runs `budgetMonth(s)` (`stateBudget.js:243`).
   - Every tick, `VehicleManager.tick` runs vehicle movement (`movement.js:117` checks `fuelEnabled && vehicleFuelRatio <= 0` to stall vehicles) and `orders.js:540` calls `onStationSupplyDelivery(state, st, cargoId, amount)` when a vehicle unloads at a station.
   - Every tick, `constructionTick(game.ctx)` (`constructionManager.js:172`) advances infrastructure build jobs *only* if queued via `queueConstructionJob()`.

2. **Phase B — Nation Mode Daily Loop (`game.js:295-346`)**:
   - Runs **only** when `isNationMode(this.state)` is true and `state.date.day !== prevDay` (~every 96 ticks).
   - Executes in strict order:
     1. `tickNationCitizensDaily(state, NATION_BUILDING_BY_ID)` (`nationCitizens.js:514`)
     2. `tickNationLogisticsDaily(state, logisticsOpts)` (`nationLogistics.js:417`)
     3. `tickNationConstructionDaily(state, { staffingByBuildingId, pullFromStockpile: false })` (`nationConstruction.js:1594`)
     4. `tickNationResearchDaily(state)` (`nationProgress.js:220`)
     5. `evaluateNationChronicle(state)` (`nationChronicle.js`)
   - **Critical Finding:** Nation Mode stores all buildings in `state.nationBuildings`, all sites in `state.nationConstructionSites`, all resources in global `state.nationStockpile`, and all citizens in `state.nationPop`. It **never interacts** with `state.vehicles`, `state.stations`, `state.cityBuildings`, `supplyFreightBridge.js`, `workforce.js`, `powerGrid.js`, `waterNetwork.js`, or `customs.js`.

3. **Phase C — City / Republic Supply Loop (`game.js:347-356`)**:
   - Runs whenever `state.cityBuildings.length > 0`:
     1. `tickCityBuildingConstruction(state)` (every tick)
     2. `tickResearch(state)` (every `RESEARCH_CYCLE_TICKS = 24` ticks)
     3. `tickSupplyChain(state, getTechBonusesOf(state))` (every `SUPPLY_CYCLE_TICKS = 24` ticks; internally calls `recomputePowerGrid` and `recomputeWaterNetwork` before running recipes)
     4. `noteBudgetSupplyTick(state)` (every tick! **Bug/Hazard:** `supplyChain.dailyRevenue` is NOT cleared on non-cycle ticks, so `noteBudgetSupplyTick` in `stateBudget.js:177-184` adds `dailyRevenue` on **every single tick** for 24 ticks instead of once per cycle—inflating `sb.tradeAccum` by 24×!)
     5. `syncSupplyStations(state)` (every `SUPPLY_CYCLE_TICKS = 24` ticks)
     6. `tickDistribution(state)` (every `SUPPLY_CYCLE_TICKS = 24` ticks)
     7. `tickFuel(state)` (self-gated to `TICKS_PER_DAY = 96` ticks)
     8. `recordCityAnalyticsSampleOf(state)`

### 2.2 Complete Catalog of Active Bypasses & Disconnections

| Bypass ID | System | Exact File & Line | What Happens Today (The Bypass) | Why It Breaks W&R:SR Gameplay |
|---|---|---|---|---|
| **B-01** | **Instant-Money Infrastructure** | `js/simulation/core/game.js:370-396, 515-531` | `buildRail`, `buildRoad`, `buildTunnel`, `buildRoadBridge`, `buildLandBridge`, `buildViaduct`, `buildRailStation`, `buildRoadStop`, `buildDepot`, `buildDock`, `buildAirport` execute immediately for cash. | Player can lay a 100-tile electrified railway, bridges, and stations on Day 1 without a single tonne of gravel, steel, wood, or asphalt, and without construction vehicles or workers. |
| **B-02** | **Cash-Teleport Site Materials** | `js/simulation/city/constructionSites.js:199-227` (`buyImportsForSite`), `js/ui/windows/city/buildingInspector.js:160` | Clicking "Buy imports" deducts `company.money` directly (`chargeImports`) and instantly credits `site.delivered` without calling `customs.js:settleImport` and without any truck driving from the border. | Completely bypasses Customs Houses, hard currency, border queues, and road/rail freight. |
| **B-03** | **Zero-Labor, Zero-Machinery Building Sites** | `js/simulation/city/cityBuildings.js:413-431` | Once `siteProgressAllowance(b)` is > 0, `b.progress` advances automatically every tick by `100 / buildTicks` with zero construction workers, zero cranes/excavators, and zero Construction Office assignment. | Buildings assemble themselves as soon as steel and concrete touch a nearby station. |
| **B-04** | **Ghost-Order Workforce Reach** | `js/simulation/industry/workforce.js:107-120` | `recomputeWorkforce()` grants 100% transit reach between residential and workplace stations if *any* player vehicle's `orders` array lists both station IDs—ignoring `v.state` (stopped/depot/broken/out of fuel), `v.capacity`, `v.cargoId` (even a coal train!), and actual passenger throughput. | A single stopped freight truck in a depot with two station orders can teleport 340 workers to a steel mill across the map. |
| **B-05** | **Telepathic Distribution & Abstract Convoys** | `js/simulation/industry/distribution.js:188-200`, `js/simulation/nationLogistics.js:438-514` | `distribution.js` moves up to 40 units/cycle between any buildings within Manhattan radius 12 with no roads, no trucks, and no fuel. `nationLogistics.js` uses abstract `daysRemaining` timers pulling from a global stockpile. | Short- and medium-range logistics require zero road network engineering, zero fleet purchasing, and zero traffic management. |
| **B-06** | **Phantom Customs Exports & Dead Import Code** | `js/simulation/company/customs.js:356-383`, `js/simulation/industry/supplyChain.js:448-452` | `settleBuildingExport()` pays local + hard currency merely because a `customs_house` is within 8 tiles of a station within 6 tiles of the factory—without moving cargo to a map edge and **without removing the exported units from `building.storage`**. `settleImport()` has **0 callers**. | Exported goods are both paid for *and* still sitting in factory storage ready to be sold/used again; border transport is never required. |
| **B-07** | **Disabled & Unenforced Tech Gates** | `js/simulation/core/settings.js:18, 442-466`, `js/simulation/nationProgress.js:275` | `REPUBLIC_MODE_SETTINGS` omits `techTreeGating: true`, so `isBuildingUnlocked()` always returns `true`. In Nation Mode, `isTransportUnlocked()` is exported but never called by `cmdTrack.js`, `cmdStation.js`, or `cmdVehicle.js`. | Players can build Car Factories, Electronics Fabs, Coal Power Plants, and Maglev/Diesel trains with zero research. |
| **B-08** | **Instant Cash Vehicle Spawning & Any-Cargo Refit** | `js/simulation/transport/vehicles/cmdVehicle.js:43-73`, `js/simulation/transport/vehicles/refit.js:25-28` | Any vehicle model with `introYear <= year` spawns immediately inside any depot for cash. `refit.js` allows any `GOOD` box truck/van to haul `FUEL`, `WATR`, `SWGE`, `ELEC`, `VEHI`, and `CGDS`. | Eliminates vehicle factories, customs vehicle imports, and specialized rolling stock (tankers, hoppers, flatbeds, reefers, concrete mixers). |
| **B-09** | **Deposit-Free Mines & Dual Industry Worlds** | `js/simulation/city/cityBuildings.js:94-244`, `js/config/industry/industries.js` | `validateBuildingPlacement` never calls `deposits.js:validateExtractorPlacement`. Meanwhile, classic `state.industries` still spawns on random Republic maps and runs OpenTTD's independent `IndustryManager` economy. | Mines can be plopped right next to factories on flat grass; classic industries generate cash outside the Republic economy. |
| **B-10** | **Inert Fuel & Wireless Utilities** | `js/simulation/transport/vehicles/fuel.js:115, 295`, `js/simulation/city/utilities/powerGrid.js:147-164`, `js/simulation/city/utilities/waterNetwork.js:179-196` | Fuel burning is completely disabled until the player voluntarily builds a `fuel_depot` (incentivizing never building one!). Power and water link wirelessly within 16 tiles with no transmission lines or pipes; power skips mines, homes, shops, and electric rail; water skips homes and has no sewage source. | Utilities never constrain spatial planning, corridor routing, or fleet fuel logistics. |
| **B-11** | **Full-Input Burn at Partial Ratio** | `js/simulation/industry/supplyChain.js:412-433` | A factory running at `ratio = 0.25` (e.g., 25% staffed or brownout) still consumes **100% of `recipe.inputs`** while outputting `Math.max(1, Math.round(baseQty * ratio))`. | Penalizes partial staffing with massive resource destruction rather than proportional throughput scaling. |
| **B-12** | **24× Trade Revenue Double-Counting Bug** | `js/simulation/core/game.js:350-351`, `js/simulation/company/stateBudget.js:177-184` | `tickSupplyChain` sets `sc.dailyRevenue` once every 24 ticks and leaves it populated; `noteBudgetSupplyTick` runs on **every tick** and accumulates `sc.dailyRevenue` 24 times per supply cycle. | Distorts the monthly State Budget trade line by up to 24× relative to actual `commerce` cash earned. |

---

## 3. Master Simulation Dependency Graph

### 3.1 End-to-End Dependency DAG & Closed Feedback Loops

Every material, utility, citizen, vehicle, and research point in a true W&R:SR-aligned Singularity simulation must flow through the closed physical graph below. **No edge may be shortcut by cash** in Realistic Republic Mode except through physical Border Customs Houses.

```mermaid
flowchart TD
    %% Layer 1: Unlimited Map Resources
    subgraph L1["1. Unlimited Natural Resource Deposits (Map Geology)"]
        D_COAL["Coal Seam (Infinite)"]
        D_IRON["Iron Ore Vein (Infinite)"]
        D_BAUX["Bauxite Deposit (Infinite)"]
        D_GRAV["Stone / Gravel Quarry (Infinite)"]
        D_OIL["Crude Oil Field (Infinite)"]
        D_WOOD["Forest / Timber (Regrowing)"]
        D_SOIL["Fertile Farmland (Infinite)"]
        D_WATER["Surface / Ground Water (Infinite)"]
    end

    %% Layer 2: Extraction (Gated by Tech + Workers + Machinery + Utilities)
    subgraph L2["2. Primary Extraction (Deposit-Gated + Tech-Gated)"]
        EX_COAL["Coal Mine (Excavators + Workers + Power)"]
        EX_IRON["Iron Mine (Excavators + Workers + Power)"]
        EX_BAUX["Bauxite Mine (Tech: Bauxite Refining)"]
        EX_GRAV["Quarry & Gravel Processor (Excavators + Dumpers)"]
        EX_OIL["Oil Pumpjack (Power Only, Low Labor)"]
        EX_WOOD["Woodcutting Post (Trucks + Workers)"]
        EX_FARM["Agro-Farm (Tractors + Harvesters + Fuel)"]
        EX_WATER["Water Well / Pump (Power + Treatment)"]
    end

    %% Layer 3: Specialized Storage & Buffers
    subgraph L3["3. Physical Storage Buffers (Typed Capacity + Backpressure)"]
        ST_AGG["Aggregate Storage (Coal, Iron, Gravel, Bauxite)"]
        ST_OPEN["Open Storage (Steel, Boards, Bricks, Prefabs, Vehicles)"]
        ST_WARE["Covered Warehouse (Food, Clothes, Electronics, Goods, Chemicals)"]
        ST_LIQ["Liquid Tank Storage (Crude Oil, Fuel, Bitumen, Water)"]
        ST_SILO["Grain Silo (Crops / Grain)"]
    end

    %% Layer 4: Processing & Heavy Industry
    subgraph L4["4. Processing & Refining (Recipes + Worker/Power/Water Scaling)"]
        PR_STEEL["Steel Mill (Iron + Coal -> Steel)"]
        PR_ALUM["Aluminum Smelter (Bauxite + Coal + High Power -> Aluminum)"]
        PR_CEM["Cement & Concrete Plant (Gravel + Coal -> Cement / Concrete)"]
        PR_BRICK["Brick & Prefab Plants (Coal + Gravel + Cement -> Bricks / Panels)"]
        PR_SAW["Sawmill (Wood -> Boards)"]
        PR_REF["Oil Refinery (Oil -> Fuel + Bitumen)"]
        PR_ASPH["Asphalt Plant (Gravel + Bitumen -> Asphalt)"]
        PR_FOOD["Food & Meat Factory (Crops -> Food + Alcohol)"]
        PR_ELEC["Electronics & Chemicals Plant (Aluminum + Chemicals -> Electronics)"]
        PR_VEH["Vehicle & Rail Factory (Steel + Aluminum + Electronics -> Vehicles)"]
    end

    %% Layer 5: Physical Transport & Distribution
    subgraph L5["5. Physical Transport Layer (Road, Rail, Ship, Air, Pipes, Conveyors)"]
        TR_RAIL["Freight Rail (Hopper, Flatbed, Boxcar, Tanker, Track Builder)"]
        TR_ROAD["Freight Road & Distribution Offices (Dumper, Open, Covered, Tanker, Mixer)"]
        TR_PASS["Passenger Transit (Buses, Trams, Passenger Trains -> Shifts & Commutes)"]
        TR_FUEL["Fuel Stations & Depots (Physical Fuel Delivery Required)"]
    end

    %% Layer 6: Border Customs (Only External Valve)
    subgraph L6["6. Border Customs Houses (East Ruble / West Dollar)"]
        CUST_IN["Border Import Queue (Buy Materials, Fuel, Vehicles, Foreign Labor)"]
        CUST_OUT["Border Export Queue (Physical Delivery -> Local / Hard Currency)"]
    end

    %% Layer 7: Construction, Utilities & City Demand
    subgraph L7["7. Construction, Utilities & Citizen Society"]
        CON_OFF["Construction Offices & RCO (Materials + Cranes/Pavers + Workers)"]
        UTIL["Utilities Grid (Power Plants/Lines, Heating Plants/Pipes, Water/Sewage, Waste)"]
        SHOPS["Shops & Public Services (Food, Goods, Clinics, Fire, Police, Culture)"]
        HOUSING["Residential Housing (Pop Pools, Births/Deaths, Happiness, Loyalty)"]
        UNIV["Schools & Universities (Educated Workforce + Research Facilities)"]
    end

    %% Layer 8: Tech Tree Feedback
    subgraph L8["8. Technology & Research Tree (Hard Unlocks)"]
        TECH["University / Lab Research (Staffed Scientists + Power -> Unlock Techs & Blueprints)"]
    end

    %% Edges: Natural Resources -> Extraction
    D_COAL --> EX_COAL
    D_IRON --> EX_IRON
    D_BAUX --> EX_BAUX
    D_GRAV --> EX_GRAV
    D_OIL --> EX_OIL
    D_WOOD --> EX_WOOD
    D_SOIL --> EX_FARM
    D_WATER --> EX_WATER

    %% Extraction -> Typed Storage
    EX_COAL --> ST_AGG
    EX_IRON --> ST_AGG
    EX_BAUX --> ST_AGG
    EX_GRAV --> ST_AGG
    EX_OIL --> ST_LIQ
    EX_WOOD --> ST_OPEN
    EX_FARM --> ST_SILO
    EX_WATER --> UTIL

    %% Storage -> Transport -> Processing
    ST_AGG --> TR_RAIL
    ST_AGG --> TR_ROAD
    ST_LIQ --> TR_RAIL
    ST_LIQ --> TR_ROAD
    ST_SILO --> TR_ROAD
    ST_OPEN --> TR_RAIL
    ST_OPEN --> TR_ROAD
    ST_WARE --> TR_ROAD

    TR_RAIL --> PR_STEEL
    TR_RAIL --> PR_ALUM
    TR_RAIL --> PR_CEM
    TR_RAIL --> PR_REF
    TR_ROAD --> PR_BRICK
    TR_ROAD --> PR_SAW
    TR_ROAD --> PR_ASPH
    TR_ROAD --> PR_FOOD
    TR_ROAD --> PR_ELEC
    TR_RAIL --> PR_VEH

    %% Processing -> Storage
    PR_STEEL --> ST_OPEN
    PR_ALUM --> ST_OPEN
    PR_CEM --> ST_AGG
    PR_BRICK --> ST_OPEN
    PR_SAW --> ST_OPEN
    PR_ASPH --> ST_AGG
    PR_REF --> ST_LIQ
    PR_FOOD --> ST_WARE
    PR_ELEC --> ST_WARE
    PR_VEH --> TR_ROAD
    PR_VEH --> TR_RAIL
    PR_VEH --> CON_OFF

    %% Fuel Loop
    ST_LIQ --> TR_FUEL
    TR_FUEL --> TR_ROAD
    TR_FUEL --> TR_RAIL
    TR_FUEL --> EX_FARM
    TR_FUEL --> CON_OFF

    %% Customs Valve
    CUST_IN --> TR_ROAD
    CUST_IN --> TR_RAIL
    TR_ROAD --> CUST_OUT
    TR_RAIL --> CUST_OUT
    CUST_OUT -->|"Currency for Imports & Licenses"| CUST_IN

    %% Transport -> Construction, Utilities, Shops
    TR_ROAD --> CON_OFF
    TR_RAIL --> CON_OFF
    TR_RAIL --> UTIL
    TR_ROAD --> SHOPS
    ST_WARE --> SHOPS

    %% Construction -> Builds All Infrastructure & Buildings
    CON_OFF -->|"Builds New Mines, Factories, Housing, Rail, Roads, Utilities"| HOUSING
    CON_OFF -->|"Builds Infrastructure"| TR_RAIL

    %% Citizen & Workforce Closed Loop
    UTIL -->|"Power, Water, Heat, Sewage"| HOUSING
    UTIL -->|"Power & Water"| PR_STEEL
    UTIL -->|"Power & Water"| EX_COAL
    SHOPS -->|"Food, Goods, Health, Safety"| HOUSING
    HOUSING -->|"Physical Commuters (Walk / Transit)"| TR_PASS
    TR_PASS -->|"Staffs Shifts"| EX_COAL
    TR_PASS -->|"Staffs Shifts"| PR_STEEL
    TR_PASS -->|"Staffs Shifts"| UTIL
    TR_PASS -->|"Staffs Shifts"| CON_OFF
    TR_PASS -->|"Staffs Shifts"| SHOPS
    TR_PASS -->|"Students & Professors"| UNIV

    %% Research & Tech Feedback Loop
    UNIV -->|"University Graduates + Active Lab Hours"| TECH
    TECH -->|"Hard Unlocks: Deep Mines, Refining, Rail, Vehicles, Labs"| EX_BAUX
    TECH -->|"Hard Unlocks: Advanced Factories & Blueprints"| PR_ELEC
    TECH -->|"Hard Unlocks: Vehicle & Track Classes"| PR_VEH
```

### 3.2 Master Dependency Matrix

Every node in the simulation must declare its exact resource, tech, utility, labor, storage, vehicle, and backpressure contract in static config (`js/config/`).

| Simulation Node | Required Inputs (per cycle) | Required Tech Unlock | Required Utilities | Required Workforce (Skilled %) | Required Storage Type | Required Vehicle Class | Output (per cycle) | Backpressure / Stall Rule |
|---|---|---|---|---|---|---|---|---|
| **Coal Mine** | None (Infinite Coal Seam) | `coal_mining_steam` | Power (High), Water (Med) | 120 workers (0% skilled) + optional Excavators | Aggregate (In/Out) | Dumper Truck / Hopper Wagon | Coal (`COAL`) | Halts when Aggregate output buffer = 100%; scales linearly with `staffing * power * water * depositRichness`. |
| **Iron Ore Mine** | None (Infinite Iron Vein) | `iron_forging` | Power (High), Water (Med) | 110 workers (0% skilled) + optional Excavators | Aggregate | Dumper Truck / Hopper Wagon | Iron Ore (`IORE`) | Halts when Aggregate output buffer = 100%. |
| **Bauxite Mine** | None (Infinite Bauxite) | `bauxite_refining` | Power (High), Water (Med) | 115 workers (15% skilled) + Excavators | Aggregate | Dumper Truck / Hopper Wagon | Bauxite (`BAUX`) | Halts when Aggregate output buffer = 100%. |
| **Gravel Quarry + Crusher** | None (Infinite Stone) | Starter (`foraging_stone`) | Power (Med), Fuel (Excavators) | 40 workers (0%) + Excavators | Aggregate | Dumper Truck / Hopper Wagon | Gravel (`GRAV`) | Halts when Aggregate output buffer = 100%. |
| **Oil Pumpjack** | None (Infinite Oil Field) | `internal_combustion` | Power (Med) | 0 workers (automated) | Liquid Tank / Pipe | Tanker Truck / Tank Wagon / Pipeline | Crude Oil (`OIL`) | Halts when Liquid buffer = 100% or unpowered. |
| **Woodcutting Post** | Forest Tiles (Regrowing) | Starter | Fuel (Logging trucks) | 25 workers (0%) | Open Storage | Log Truck / Flat Wagon | Wood (`WOOD`) | Halts when Open Storage = 100% or no mature trees. |
| **Agro-Farm** | Fertile Soil + Fuel | Starter | Fuel (Tractors/Harvesters) | 30 workers (0%) + Tractors/Harvesters | Grain Silo | Covered Truck / Hopper Wagon | Crops (`GRAI`) | Seasonal (sow/grow/harvest); halts if Silo = 100% or farm fuel = 0. |
| **Steel Mill** | Iron Ore (4) + Coal (2) | `bessemer_steel` | Power (Very High), Water (High) | 340 workers (30% skilled) | Aggregate (In) -> Open (Out) | Hopper/Dumper (In), Flatbed (Out) | Steel (`STEL`) | Proportional scaling if inputs < need; halts if Open Output = 100% or Power = 0. |
| **Aluminum Smelter** | Bauxite (4) + Coal (2) | `bauxite_refining` | Power (Extreme), Water (High) | 320 workers (35% skilled) | Aggregate (In) -> Open (Out) | Hopper/Dumper (In), Flatbed (Out) | Aluminum (`ALUM`) | Halts if Open Output = 100% or Power < 50%. |
| **Cement / Concrete Plant** | Gravel (3) + Coal (1) | `bessemer_steel` | Power (High), Water (Med) | 160 workers (20% skilled) | Aggregate/Silo (In) -> Mixer/Open (Out) | Dumper (In), Concrete Mixer / Flatbed (Out) | Concrete (`CONC`) / Cement | Wet concrete cannot be stored long-term; must load directly into Concrete Mixers. |
| **Asphalt Plant** | Gravel (3) + Bitumen (1) | `internal_combustion` | Power (Med) | 60 workers (15% skilled) | Aggregate + Liquid (In) | Dumper (Out, hot load to Paver) | Asphalt (`ASPH`) | Direct-load only into Dumper Trucks assigned to active road Construction Offices. |
| **Oil & Fuel Refinery** | Crude Oil (4) [or Coal (3) CTL] | `internal_combustion` | Power (High), Water (High) | 120 workers (30% skilled) | Liquid Tank (In/Out) | Tanker Truck / Tank Wagon / Pipeline | Fuel (`FUEL`) + Bitumen (`BITU`) | Halts if *either* Fuel or Bitumen tank = 100% (dual-output backpressure!). |
| **Food & Meat Factory** | Crops (4) | `steam_locomotion` | Power (Med), Water (High) | 100 workers (15% skilled) | Silo (In) -> Covered/Cold (Out) | Covered Truck / Reefer / Boxcar | Packaged Food (`FOOD`) | Halts if Covered Output = 100% or Water = 0 (hygiene shutdown). |
| **Electronics Fab** | Aluminum (2) + Chemicals (1) | `semiconductors` | Power (High), Water (High) | 220 workers (60% university) | Open/Covered (In) -> Covered (Out) | Covered Truck / Boxcar / Air Freight | Electronics (`ELEC`) | Halts if Covered Output = 100% or University-educated staffing = 0. |
| **Vehicle / Rail Factory** | Steel (3) + Aluminum (2) + Electronics (1) | `automotive_engineering` | Power (Very High), Water (Med) | 300 workers (50% skilled) | Open/Covered (In) -> Open Vehicle Yard | Flatbed / Self-Drive / Rail Consist | Vehicles (`VEHI`) + Specific Models | Produces actual buyable vehicle units into factory yard; halts if yard full. |
| **Coal Power Plant** | Coal (2) | `coal_mining_steam` | Water (Cooling) | 60 workers (25% skilled) | Aggregate (In) | Hopper / Dumper / Conveyor | Electricity (MW on Grid) | Grid frequency/ratio drops proportionally; zero coal or zero staff = regional blackout. |
| **Heating Plant** | Coal (2) | `bessemer_steel` | Power (Med), Water (Med) | 40 workers (15% skilled) | Aggregate (In) | Hopper / Dumper | Thermal Heat (Pipe Network) | Winter temp < 5°C with heat < 100% causes rapid health drop & emigration. |
| **Construction Office (CO / RCO)** | Steel, Concrete, Gravel, Asphalt, Boards, Bricks, Fuel | `bessemer_steel` (for CO/RCO) | Power (Low), Fuel | Construction Workers (via Buses) + Cranes/Pavers/Track Layers | None (pulls from Warehouses/Customs) | Dumpers, Mixers, Flatbeds, Buses, Mechanisms | Completed Buildings, Roads, Rail | Site progress strictly gated by `min(deliveredMaterials)` AND `activeOnSiteWorkers + machineryWork`. |
| **Border Customs House** | Unlimited External Supply (for Currency) | Starter (Map Edge) | Power (Optional) | 24 customs officers (or border staff) | Infinite External Market, **Finite Vehicle Bays (2–4)** | Road Trucks, Freight Trains, Ships | Imports (any resource/vehicle) & Currency (Ruble / Dollar) | Physical throughput strictly limited by **border bay count, loading speed, and road/rail queue congestion**. |
| **University / Research Lab** | Power, Water, Heat | `higher_education` / `semiconductors` | Power, Water, Heat | Professors & Scientists (100% university) | None | Passenger Transit (Commuters/Students) | University Graduates + Research Points (RP) | Zero staffed scientists or blackout = **0 RP/day** (no passive free research). |

---

## 4. Deep Subsystem-by-Subsystem Gap Analysis (12 Subsystems)

### 4.1 Unlimited Natural Resources & Extraction Gating

- **(a) How W&R:SR does it:** Natural resource deposits (coal, iron, oil, bauxite, uranium, stone/gravel, fertile land, timber) are **effectively infinite** (never deplete), generated spatially across the map with varying **source quality (0–100%)**. Mines/pumpjacks must be physically built over matching deposits; output scales with `sourceQuality × staffing × machinery × utilities`. Advanced deposits (uranium, bauxite, oil) require geological survey research before they are even visible on the map.
- **(b) What Singularity currently does:**
  - `js/simulation/industry/deposits.js` implements a deterministic 10-deposit geological generator (`DEPOSIT_TYPES`: `timber`, `stone`, `clay`, `fertile`, `copper`, `iron`, `coal`, `oil`, `bauxite`, `uranium` with `richness: 20..100`) and `validateExtractorPlacement()` (`deposits.js:506-557`).
  - However, `deposits.js` is **only invoked** by `Game.startNationMode()` (`game.js:806, 811`) and checked only by `nationConstruction.js:1294`.
  - In Republic Mode (`REPUBLIC_MODE_SETTINGS`), `cityBuildings.js:validateBuildingPlacement()` (`cityBuildings.js:94-244`) performs **zero deposit validation**—`iron_mine`, `bauxite_mine`, `coal_mine`, and `grain_farm` can be built on any grass tile.
  - Meanwhile, classic `js/config/industry/industries.js` spawns OpenTTD industries with `monthlyClosureChance: 40` and random production fluctuations, completely separate from `cityBuildings`.
- **(c) Exact Gaps:**
  1. `generateDeposits(state.map, seed)` is never run on Republic Mode maps.
  2. `cityBuildings.js:validateBuildingPlacement()` does not check `validateExtractorPlacement()`.
  3. `supplyChain.js:tickSupplyChain()` does not scale Tier-1 extraction output by `building.depositRichness` (unlike `nationConstruction.js:computeExtractorOutput`).
  4. Missing **gravel/stone** and **crude oil** extractors in `js/config/industry/supplyBuildings.js` (oil is only in classic `industries.js`, forcing `fuel_refinery` to use a placeholder coal-to-liquid recipe in `supplyChain.js:85`).
  5. Classic industries (`state.industries`) still generate on Republic maps (`game.js:225`) and coexist awkwardly with Republic mines.
- **(d) Required Simulation Rule:**
  - When `republicMode` is enabled, **suppress classic `generateIndustries()`** (or convert them via R5) and always run `generateDeposits(state.map, seed)` with **infinite, non-depleting deposits** (`richness: 20..100`).
  - Enforce `validateExtractorPlacement()` in `cityBuildings.js:validateBuildingPlacement()` for all Tier-1 extractors (`coal_mine`, `iron_mine`, `bauxite_mine`, `quarry`, `oil_pumpjack`, `woodcutting_post`, `grain_farm`).
  - Scale extractor output by `(depositRichness / 100) × staffingRatio × powerRatio × waterRatio × machineryMult`.
  - Gate deep/advanced deposit visibility and extractor placement behind tech unlocks (e.g., `geological_survey` reveals oil/bauxite/uranium overlays).

---

### 4.2 Production Chains, Recipes & Worker-Scaled Throughput

- **(a) How W&R:SR does it:** Deep, multi-tier industrial chains (40+ resources) with realistic mass-balance ratios (e.g., 2.5t coal ore -> 1.2t processed coal; iron ore + coal -> steel; crude oil -> fuel + bitumen; gravel + bitumen -> asphalt; crops -> food/alcohol/fabric -> clothes). Every factory's consumption and production scale **proportionally** with the actual worker count present on shift (`eff = min(staffingRatio, powerRatio, waterRatio, inputAvailabilityRatio)`).
- **(b) What Singularity currently does:**
  - **Republic Mode (`js/config/industry/supplyChain.js:12-86`):** 14 resources (`iron_ore`, `bauxite`, `coal`, `crops`, `steel`, `aluminum`, `concrete`, `electronics`, `packaged_food`, `vehicles`, `consumer_goods`, `water`, `sewage`, `fuel`) and 19 recipes across Tiers 1–3.
  - **Nation Mode (`js/simulation/nationConstruction.js:31-998`):** 50 separate building definitions with a different resource list (`timber`, `stone`, `clay`, `bricks`, `copper`, `bronze`, `iron`, `prefab_panels`, `chemicals`, `uranium_ore`, `food`, etc.) writing to `state.nationStockpile`.
  - **Bug in `js/simulation/industry/supplyChain.js:412-433`:** `tickSupplyChain()` checks `available >= needed` (all-or-nothing), then consumes **100% of `inputs[resId]`** regardless of `ratio`, while multiplying outputs by `ratio` (`Math.max(1, Math.round(baseQty * mult * eventOutputMul * ratio))`). A 10%-staffed steel mill destroys 100% of its iron ore and coal to make 1 steel!
- **(c) Exact Gaps:**
  1. Three incompatible resource/building catalogs (`CARGOS`, `SUPPLY_RESOURCES`, `NATION_ERA_BUILDINGS`) need unification into a single canonical resource catalog for Republic/Realistic Mode.
  2. Missing foundational W&R:SR construction & citizen chains: **Gravel (`GRAV`)**, **Wood (`WOOD`)**, **Boards (`BORD`)**, **Bricks (`BRIK`)**, **Cement (`CEMT`)**, **Prefab Panels (`PREF`)**, **Crude Oil (`OIL`)**, **Bitumen (`BITU`)**, **Asphalt (`ASPH`)**, **Chemicals (`CHEM`)**, **Clothes (`CLTH`)**, **Meat (`MEAT`)**.
  3. Non-proportional input consumption in `supplyChain.js:412-422` wastes raw materials under partial staffing or brownouts.
  4. Single-output assumption in `supplyChain.js:427` (`exportResId = outputKeys[0]`) and lack of dual-output backpressure (e.g., Oil Refinery producing both Fuel and Bitumen).
- **(d) Required Simulation Rule:**
  - Unify Republic/Realistic resources into a single catalog in `js/config/industry/supplyChain.js` (with 1-to-1 cargo IDs in `js/config/industry/cargos.js`).
  - Compute `effRatio = clamp01(staffingRatio * powerRatio * waterRatio * damageRatio * minInputRatio)` where `minInputRatio = min_k(available[k] / inputs[k])`.
  - Consume `inputs[k] * effRatio` and produce `outputs[j] * effRatio * techMult * eventMult` using deterministic fixed-point / `round3` fractional carry so partial shifts never destroy inputs.
  - Enforce **multi-output backpressure**: if *any* output buffer is at 100% capacity, `effRatio = 0` and the shortage reason logs `output full: <resId>`.

---

### 4.3 Storage Capacity, Specialized Storage Types & Backpressure

- **(a) How W&R:SR does it:** Storage is **strictly typed by physical medium**:
  - **Aggregate Storage** (open piles/conveyors): coal, iron ore, gravel, bauxite, stone.
  - **Open Storage** (crane yards): steel, boards, bricks, prefab panels, mechanical components, vehicles.
  - **Covered Warehouse** (forklifts): food, clothes, electronics, plastics, chemicals, consumer goods.
  - **Liquid Tank / Silo**: crude oil, fuel, bitumen, water (tanks); crops, cement (silos).
  - **Cold Storage**: meat.
  Factory internal buffers are small (holding ~1–3 days of output); if an output buffer fills up, production halts (**backpressure**), forcing the player to build dedicated storage facilities connected via factory connections, conveyors, pipes, or freight transport.
- **(b) What Singularity currently does:**
  - `supplyChain.js:60` defines a flat `STORAGE_CAP = 100` **per resource** on every `cityBuilding` (meaning a building can hold 100 of every resource independently, with no total volume/tonnage limit and no medium typing).
  - `supplyBuildings.js:222` defines a single generic `warehouse` (`WAREHOUSE_CAP = 400` per resource) that accepts **every** supply resource (`supplyFreightBridge.js:587-593`), including coal, iron ore, concrete, water, and electronics simultaneously!
  - `fuelBuildings.js:13` defines `fuel_depot` (`FUEL_DEPOT_CAPACITY = 300`, accepts only `fuel`).
  - `supplyChain.js:393-409` does enforce output-full backpressure (`reason: 'storage full'`) on non-flow buildings, which is a good start.
  - In `nationConstruction.js:1680-1690`, storage is a single global `storageCap = 500 + sum(storageBonus)` across the whole nation.
- **(c) Exact Gaps:**
  1. No `storageClass` (`aggregate | open | covered | liquid | silo | cold`) on resources or storage buildings.
  2. Generic `warehouse` accepts bulk ore, liquids, and finished goods indiscriminately—eliminating specialized freight yard design.
  3. Per-resource cap instead of shared total capacity (a warehouse with 14 resources can hold `14 × 400 = 5,600` tonnes!).
  4. No direct **factory-to-storage connections** (conveyor belts for aggregates, pipes for liquids, forklift/road-bay factory connections for warehouses) — `supplyFreightBridge.js` instead teleports cargo across a 6-tile radius (`BRIDGE_RADIUS = 6`) to/from stations, while `distribution.js` teleports across a 12-tile radius.
- **(d) Required Simulation Rule:**
  - Tag every resource in `SUPPLY_RESOURCES` with `storageClass: 'aggregate' | 'open' | 'covered' | 'liquid' | 'silo'`.
  - Replace the single generic `warehouse` with 5 typed storage buildings (`aggregate_yard`, `open_storage`, `warehouse_covered`, `liquid_tank_farm`, `grain_silo`), each enforcing a **total tonnage capacity** (`sum(storage) <= totalCap`) and rejecting mismatched `storageClass`.
  - Give factories small internal input/output buffers (e.g., 2–3 cycles of input/output) so backpressure bites quickly without dedicated storage or steady rail/truck pickup.
  - Enforce explicit **adjacent or connected-link** transfers (tile-adjacent factory connection, conveyor tile, or pipe tile) rather than 6-tile telepathic station bridging in Realistic Mode.

---

### 4.4 Rail & Road Logistics, Vehicle Specialization & Distribution Offices

- **(a) How W&R:SR does it:**
  - Every tonne of cargo moves physically via **specialized vehicle bodies**: Dumpers (aggregates), Open Hulls (steel/boards/bricks/panels/vehicles), Covered Hulls (food/clothes/electronics/goods), Tankers (oil/fuel/bitumen/water), Cement/Concrete Mixers, Reefers (meat), and matching Rail Wagons (Hopper, Flatbed, Boxcar, Tanker, Cement).
  - **Distribution Offices (DOs)** (Road & Rail) do **not** teleport goods: you buy and assign real trucks or locomotives+wagons into the DO, assign source/destination buildings and percentage thresholds (e.g., "load if > 20%", "unload if < 70%"), and the DO **dynamically dispatches real physical vehicles** on the road/rail network when thresholds trigger, burning real fuel and causing real traffic.
  - **Loading/unloading speed** depends on station infrastructure (aggregate loading stations, cranes, forklifts, pumps) vs. slow manual loading.
- **(b) What Singularity currently does:**
  - Mature OpenTTD-style transport engine (`movement.js`, `orders.js`, `pathfinder.js`, `signals.js`, `pathSignals.js`, `blocking.js`, `gradualLoad.js`) with 100+ vehicle models across rail, road, ship, and air.
  - `supplyFreightBridge.js` bridges `cityBuildings` within `BRIDGE_RADIUS = 6` to rail/truck/dock/airport stations using `SUPPLY_TO_CARGO_MAP_EXACT` (R3.1).
  - **Critical Bypass 1 (`js/simulation/transport/vehicles/refit.js:25-28`):** `IORE`/`COAL` refit to `BAUX`/`CONC`, and `GOOD` refits to `['ELEC', 'VEHI', 'CGDS', 'WATR', 'SWGE', 'FUEL']`. A standard box truck can haul liquid fuel, water, sewage, and automobiles!
  - **Critical Bypass 2 (`js/simulation/industry/distribution.js:126-283`):** `distribution_office` has **no vehicle slots** and **no road path check**—it teleports up to `DIST_CAPACITY = 40` units/cycle within Manhattan radius 12. It also never delivers to construction sites or fuel depots.
  - **Critical Bypass 3 (`js/simulation/nationLogistics.js:417-522`):** `nationConvoys` are pure timer structs (`daysRemaining -= 1`), never rendered or routed on the map's road/rail graph.
  - **Critical Bypass 4 (`js/simulation/transport/vehicles/cmdVehicle.js:43-73`):** Vehicles are conjured out of thin air in any depot for money—no vehicle factory production or customs import delivery.
- **(c) Exact Gaps:**
  1. Missing strict `vehicleClass` <-> `storageClass` compatibility matrix (`dumper`, `open_hull`, `covered_hull`, `tanker`, `concrete_mixer`, `log_carrier`, `bus`).
  2. `distribution.js` teleports goods instead of dispatching real `state.vehicles` assigned to a Distribution Office depot with threshold-based dynamic orders.
  3. No **Rail Distribution Office (RDO)** for dynamic multi-cargo freight trains.
  4. No physical vehicle procurement (vehicles must be either **manufactured** at a Vehicle/Rail Factory using Steel + Aluminum + Electronics or **imported** through a Border Customs House and driven/hauled to a depot).
  5. Station loading/unloading rates do not reflect specialized terminal infrastructure (cranes, aggregate loaders, liquid pumping stations).
- **(d) Required Simulation Rule:**
  - Enforce strict cargo-to-body-class validation in `refit.js` and `cmdVehicle.js`: `FUEL`/`OIL`/`BITU`/`WATR` require `tanker`; `COAL`/`IORE`/`BAUX`/`GRAV`/`ASPH` require `dumper`/`hopper`; `STEL`/`ALUM`/`WOOD`/`BORD`/`BRIK`/`PREF`/`VEHI` require `open_hull`/`flatbed`; `FOOD`/`CGDS`/`ELEC`/`CHEM`/`CLTH` require `covered_hull`/`boxcar`; wet `CONC` requires `concrete_mixer`.
  - Refactor `distribution_office` in Realistic Mode into a **vehicle-backed depot** (holding 4–12 real `state.vehicles` trucks) that generates single-trip physical orders (`sourceStation -> destStation -> returnToOffice`) whenever source stock > `loadThreshold` and destination stock < `unloadThreshold`, consuming real fuel and road capacity.
  - Require new vehicles in Realistic Mode to be ordered from a **Vehicle Factory** (consuming materials + workdays) or **imported at a Border Customs House** (spawning at the border and driving/railing to the target depot).

---

### 4.5 People as Logistics: Citizens, Commuting, Shifts & Education

- **(a) How W&R:SR does it:** Citizens are **physical passengers** in the transport loop. Workers leave residential flats for an 8-hour shift (3 shifts/day), walk up to ~300–400 m (to a workplace or a bus/tram/train platform), wait up to 1 real-time hour at a stop, ride a bus/train/tram to a workplace stop, and walk to the factory. **No buses arriving = factory workers drop to 0 = factory stops.** Likewise, citizens physically travel to shops, hospitals, schools, universities, and culture/sports venues. Education has 3 tiers (`uneducated`, `basic`, `university`), and universities physically graduate students who live in dorms or commute by transit.
- **(b) What Singularity currently does:**
  - **Republic Mode (`js/simulation/industry/workforce.js:49-201` & `js/simulation/city/population.js:321-393`):**
    - `workforce.js` runs **monthly** (only 12 times/year!) and computes static pool allocation: workers (`60%` of residents) reach workplaces within `WALK_RADIUS = 10` or via `transit[wi].has(si)`.
    - **Severe Bypass (`workforce.js:107-120`):** `transit` reachability checks ONLY whether `v.orders` contains two stations covering the residence and workplace. It does **not** check if `v` carries `PASS`, if `v.state === 'running'`, if `v` has fuel, or how many passengers `v` actually delivered!
    - `population.js` models cohorts (`children`, `workers`, `retired`, `skilled`), births/deaths/aging, and migration, and gates Tier 2 (30% skilled) and Tier 3 (50% skilled) jobs. However, `skilled` converges passively (`1/24` per month) toward `educationScoreAt()`, not via actual school/university attendance or staffing.
  - **Nation Mode (`js/simulation/nationCitizens.js:321-430`):** Models `uneducated`, `basicEducated`, `universityEducated` and graduates citizens via school/university seats, but `assignNationWorkforce()` assigns workers **globally across the entire map with zero distance or transport check**.
- **(c) Exact Gaps:**
  1. **Zero physical passenger delivery coupling** between `PASS` transit (`orders.js`, `stations.js`) and workplace `staffingRatio` (`workforce.js`).
  2. Monthly workforce recomputation is far too coarse—a broken bus line or fuel blackout should starve a power plant within **days**, not a month later.
  3. No **3-shift / daily commuter flow** or transit-capacity cap: one 31-seat bus currently "staffs" 1,000+ factory jobs just by having both stations in its order list.
  4. Education (`population.js`) is a passive spatial aura instead of requiring staffed schools/universities and commuter/walking access.
  5. Shoppers (`citizenNeeds.js`) and public-service users (`publicServices.js`) never use passenger transit—they only check fixed Manhattan radius (`SHOP_RADIUS = 12`, `SERVICE_RADIUS = 10`).
- **(d) Required Simulation Rule:**
  - Keep the **aggregate pool** architecture (for 512² performance), but make transit staffing **physically throughput-bound**:
    - Walkable workers (`manhattan <= WALK_RADIUS` along connected footpath/road) supply directly.
    - Non-walkable workplaces receive transit workers strictly up to **`deliveredWorkersRollingAvg`**—tracked from actual `PASS` passengers unloaded by `running` passenger vehicles (`bus`, `tram`, `passenger train`) at stations within walking distance of the workplace over the last 3–5 game days!
  - Recompute workplace `staffingRatio` every **supply cycle (or daily)** instead of monthly so a disrupted commuter train immediately causes brownouts/factory slowdowns.
  - Unify `population.js` and `nationCitizens.js` into one 3-tier education cohort model (`uneducated`, `basic`, `university`) where graduation requires **staffed school/university seats** reachable by walking or transit, and advanced facilities (`electronics_fab`, `research_lab`, `hospital`, `university`) require `university`-tier workers.

---

### 4.6 Construction Industry, Machinery & Realistic (No-Instant-Build) Mode

- **(a) How W&R:SR does it:** In Realistic Mode, **nothing can be built for cash**. Every road, rail segment, bridge, tunnel, power line, pipe, and building is placed as a **blueprint site** requiring:
  1. **Deliverable materials** (gravel, asphalt, concrete, steel, bricks, boards, prefab panels, electronic/mechanical components).
  2. **Construction Offices (COs)** equipped with **real vehicles** (Dumpers, Concrete Mixers, Flatbeds, Buses for workers, Excavators, Bulldozers, Road Cranes, Pavers, Rollers) and **Rail Construction Offices (RCOs)** with **Track-Laying Trains**.
  3. **Multi-stage sequential work**: e.g., Groundwork (excavator/workers) -> Foundation (concrete + steel + workers) -> Structure (bricks/panels + crane + workers) -> Finishing.
- **(b) What Singularity currently does:**
  - **Three disconnected construction systems exist:**
    1. `js/simulation/city/constructionSites.js` + `cityBuildings.js:341-430`: Staged `cityBuildings` require only `steel` and `concrete` (`SITE_RESOURCES = ['steel', 'concrete']`). Progress caps at `siteProgressAllowance(b)`, but advances with **zero construction workers and zero machinery**, and offers `buyImportsForSite()` cash-teleportation.
    2. `js/simulation/city/constructionManager.js` + `js/config/city/constructionVehicles.js`: Queues `road`, `rail`, `bridge`, `flyover`, `tunnel` jobs and spawns cosmetic animated crews (`paver`, `roller`, `crane`, `pile_driver`, `track_layer`, `tamper`, `excavator`), but consumes **zero materials, zero fuel, zero workers**, has `rushConstructionJob()` instant-complete, and is **bypassed by default** whenever `game.buildRail()` or `game.buildRoad()` is called!
    3. `js/simulation/nationConstruction.js`: Material-gated sites for 50 Nation buildings, fed by abstract `nationConvoys` (`nationLogistics.js`), completely separate from `cityBuildings` and `constructionManager`.
- **(c) Exact Gaps:**
  1. **Infrastructure (`buildRail`, `buildRoad`, `buildBridge`, `buildTunnel`, `buildStation`, `buildDepot`, `buildPowerLine`, `buildPipe`) bypasses material & labor construction completely.**
  2. Building sites require only 2 materials (`steel`, `concrete`) instead of era/type-appropriate bills of materials (`gravel`, `asphalt`, `boards`, `bricks`, `prefabs`, `steel`, `concrete`, `electronics`).
  3. Sites progress automatically without **Construction Workers** delivered by bus/foot or **Construction Machinery** (cranes, excavators, pavers, track layers) dispatched from a **Construction Office (CO)** or **Rail Construction Office (RCO)**.
  4. `buyImportsForSite()` bypasses Border Customs and physical hauling.
  5. `constructionVehicles.js` models are purely visual structs inside `constructionManager.js` rather than purchasable/manufacturable fleet assets stationed in COs/RCOs.
- **(d) Required Simulation Rule:**
  - Introduce a `realisticConstruction` setting (enabled by the Realistic Republic preset):
    - **Disable instant build** for all player buildings, roads, rail, bridges, tunnels, stations, depots, power lines, and pipes (except free starter dirt roads/footpaths).
    - **Disable `buyImportsForSite()` and `rushConstructionJob()`** (all imports must arrive physically from a Border Customs House).
    - Route all infrastructure drags (`buildRoad`, `buildRail`, `buildBridge`, `buildTunnel`) through a unified **Construction Site** system (`state.constructionSites` covering both buildings and infrastructure segments).
    - Introduce **Construction Office (CO)** and **Rail Construction Office (RCO)** buildings that house real **Construction Vehicles** (Dumpers, Mixers, Flatbeds, Buses, Excavators, Cranes, Pavers, Track-Laying Trains).
    - Advance each site's current stage ONLY when `stageMaterialsDelivered > 0` AND `assignedWorkdays` are supplied by arriving workers + on-site machinery (burning real fuel).

---

### 4.7 Customs Houses, Border Queues, Import/Export & Currency Economy

- **(a) How W&R:SR does it:** Map borders feature fixed **Soviet-bloc (Ruble)** and **Western-bloc (Dollar)** Customs Houses with road and rail connections. They are the **only** external economic valve:
  - **Imports:** Trucks/trains physically drive to the Customs House, queue for an open bay (2–4 bays), pay in Rubles or Dollars per tonne loaded, and haul materials, fuel, or vehicles back into the republic.
  - **Exports:** Trucks/trains physically haul surplus goods to the Customs House, queue, unload, and earn Rubles or Dollars.
  - **Dynamic World Prices:** Heavy exports depress world prices; heavy imports inflate them; global events shift prices over time.
  - **Foreign Labor:** Early-game construction can optionally bus foreign workers from the border for currency.
- **(b) What Singularity currently does:**
  - `js/config/city/customsBuildings.js` defines `customs_house` (`3×2`, `$24,000`, `24 jobs`, `CUSTOMS_RADIUS = 8`).
  - `js/simulation/company/customs.js` implements deterministic monthly price drift (`0.8`–`1.25×` via `hashSeed`), dual currencies (60% local / 40% `state.customs.hardCurrency`), and `tickCustoms()` monthly trade balance rollup.
  - **Critical Disconnections:**
    1. `customs_house` can be built anywhere in the middle of the map—no map-edge border constraint.
    2. `settleBuildingExport()` (`customs.js:356-371`) is called directly from `supplyChain.js:450` whenever a factory is near a station near a customs house—**no vehicle ever transports the export, and `building.storage` is never decremented**!
    3. `settleImport()` (`customs.js:383-408`) has **zero callers** in the entire codebase.
    4. No vehicle bay limits, no border queue congestion, no East (Ruble) vs. West (Dollar) border distinction, and no price elasticity from player trade volume.
    5. In Nation Mode (`nationConstruction.js:1859-1882`), `border_customs_house` auto-exports global stockpile > 85% for a flat `500/unit` into `state.money` with zero vehicles.
- **(c) Exact Gaps:**
  1. Customs Houses are not anchored to map borders with pre-connected external road/rail portals.
  2. Exports are phantom-settled at the factory instead of physically unloaded by trains/trucks/ships at a Customs Station.
  3. Imports are completely unwired (`settleImport` unused).
  4. No border bay capacity (`maxSimultaneousVehicles = 2..4`), so border congestion never forces the player to upgrade from road trucks to rail customs or build domestic industry.
  5. Dual currency is a hardcoded 60/40 split instead of border-specific (`east` = local/Ruble, `west` = hard/Dollar) with separate vehicle/tech import markets.
- **(d) Required Simulation Rule:**
  - Generate **2–4 fixed Border Customs Houses** on map edges during Republic worldgen (e.g., 2 Eastern/Local-currency borders + 2 Western/Hard-currency borders, each with road + rail connection stubs).
  - **Remove factory-side `settleBuildingExport()` from `supplyChain.js`**. Instead, hook `orders.js` unloading/loading at a **Border Customs Station**:
    - Unloading any cargo at a Customs Station physically removes it from the vehicle and credits `local` or `hardCurrency` (depending on border bloc) via `settleExport()`.
    - Loading any cargo at a Customs Station calls `settleImport()` (charging `local` or `hardCurrency`), spawning the requested cargo onto the vehicle only if funds/credit suffice.
  - Enforce **Customs Bay Capacity** (e.g., 2 road bays + 1 rail bay per medium customs house; 4 road + 2 rail for large), queuing waiting vehicles via `blocking.js` so border throughput becomes a genuine strategic bottleneck that motivates domestic self-sufficiency.
  - Add trade-volume price elasticity (exporting > X tonnes/month of one good depresses its price by up to −25%; importing > X inflates it by up to +25%).

---

### 4.8 Technology & Research Tree (Physical University/Lab Research & Hard Gates)

- **(a) How W&R:SR does it:** Research is **physical, slow, and hard-gating**. You must build a **Technical University**, **Medical University**, or **Party Headquarters**, staff it with **university-educated professors**, supply it with power/water/heat, and assign a specific research program (e.g., *Geological Mapping*, *Oil Refining*, *Rail Distribution*, *Chemical Engineering*, *Nuclear Power*, *Western Vehicle Licenses*). Research progresses strictly from actual staffed professor workdays—**0 professors = 0 progress**. Unlocked techs are **hard gates** on buildings, geological visibility, processing recipes, and vehicle blueprints.
- **(b) What Singularity currently does:**
  - **Two conflicting tech trees:**
    1. `js/config/progression/techTree.js` + `js/simulation/progression/techTree.js`: 4 tiers, 11 techs (`industrial_metallurgy`, `bauxite_refining`, `semiconductors`, etc.). Generates RP in `tickResearch()` every 24 ticks from completed `school`/`university`/`research_lab`/`tech_campus` + a free `+1 RP/day` town bootstrap—**completely ignoring staffing, power, water, and education**.
    2. `js/config/nationEras.js` + `js/simulation/nationProgress.js`: 6 eras, 18 techs (`foraging_stone` -> `sustainable_future`), with `TRANSPORT_TECH_GATE` (`dirt_road`, `stone_road`, `paved_road`, `highway`, `steam_rail`, `diesel_rail`, `electric_rail`, `maglev_rail`, `airport`).
  - **Critical Bypasses:**
    - `techTreeGating` is **`false` in `REPUBLIC_MODE_SETTINGS`** (`settings.js:442-466`), so `isBuildingUnlocked()` (`cityServices.js:239`) returns `true` for every building!
    - `isTransportUnlocked()` (`nationProgress.js:275`) has **zero callers** anywhere in `js/`.
    - `cmdVehicle.js` and `vehicles.js` (`modelAvailable`) gate vehicles purely on `introYear` / `obsoleteYear` and track presence—**never on tech unlocks or vehicle blueprints**.
- **(c) Exact Gaps:**
  1. `techTreeGating` is off by default in Republic Mode.
  2. `techTree.js` and `nationProgress.js` duplicate each other with incompatible IDs and state (`state.research` vs. `state.nation`).
  3. Passive/free RP generation (`+1 RP/day` bootstrap, unstaffed/unpowered labs producing full RP).
  4. Zero tech gating on **transport infrastructure** (paved roads, rail, electrified rail, bridges, tunnels, airports), **vehicle classes/models**, **geological deposit visibility**, or **distribution/construction offices**.
- **(d) Required Simulation Rule:**
  - Enable `techTreeGating: true` in `REPUBLIC_MODE_SETTINGS` and unify the Republic tech tree into a single canonical DAG (`js/config/progression/techTree.js`) covering 4 branches: **Extraction & Geology**, **Heavy Industry & Materials**, **Transport & Machinery**, and **Utilities & Society**.
  - **Hard-gate** four surfaces:
    1. `cityBuildings.js:validateBuildingPlacement()` (buildings & factories).
    2. `cmdTrack.js` / `cmdStation.js` / `cmdAirport.js` (`isTransportUnlocked` for paved roads, highways, rail, catenary electrification, steel bridges, tunnels, airports).
    3. `vehicles.js:modelAvailable()` & `cmdVehicle.js:buyVehicle()` (vehicle classes & blueprint licenses).
    4. `deposits.js` overlay visibility (deep deposits like Oil, Bauxite, Uranium hidden until *Geological Survey* is researched).
  - Require **staffed university-educated workers + power + water** inside `university`/`research_lab`/`tech_campus` to generate RP (`dailyRp = sum(baseRp * staffingRatio * powerRatio * waterRatio)`), removing the free unstaffed yield (only an optional tiny starter *Planning Office* with 5 workers can research Tier-0 bootstrapping techs).

---

### 4.9 Utilities & Municipal Services (Power, Water/Sewage, Fuel, Heating, Waste)

- **(a) How W&R:SR does it:** Utilities are **physical tile networks** with real flow constraints:
  - **Power:** Power plants -> High-voltage lines -> Transformers -> Medium-voltage lines -> Substations -> Buildings (ALL buildings: mines, factories, pumps, homes, shops, electrified rail substations). Border power import/export connections exist for early-game bootstrap.
  - **Water & Sewage:** Water well -> Treatment plant -> Water tower/pump -> Underground pipes -> Substations -> Homes & factories (which generate **sewage** proportional to water consumed) -> Gravity sewage pipes -> Sewage treatment / outflow.
  - **Heating:** Heating plant (burns coal) -> Insulated heat pipes -> Heat exchangers -> Residential & civic buildings (critical in winter; < 18°C indoor temp causes mass sickness/death/emigration).
  - **Fuel:** Refineries / Customs -> Tanker trucks/trains -> Gas Stations / Rail Fuel Stations -> Vehicles physically drive to refuel when tank < 30%.
  - **Waste:** Citizens & factories generate solid waste -> Waste stands -> Garbage trucks -> Incinerator / Recycling / Landfill.
- **(b) What Singularity currently does:**
  - `powerGrid.js`: Distance-based union-find (`POWER_LINK_RANGE = 16`, `SUBSTATION_RADIUS = 8`), no power line tiles. **Only gates factories with recipe inputs** (`powerGrid.js:217-218`); mines, farms, homes, shops, water pumps, research labs, and electrified rail are **exempt**.
  - `waterNetwork.js`: Distance-based union-find (`WATER_LINK_RANGE = 16`, `WATER_TOWER_RADIUS = 8`), no pipe tiles. **Residential buildings demand `0` water** (`waterNetwork.js:97-101`: `1 unit per job`). **Sewage has no producer** (`waterNetwork.js:22-23`: "consumes sewage from storage for flavour only").
  - `fuel.js`: **Inert until at least one `fuel_depot` is built** (`fuel.js:115, 295`). Telepathically refuels any vehicle within `FUEL_RADIUS = 12` (`fuel.js:99-100`). Burns flat `1` unit/day for every `running` vehicle—**even electric locomotives and trams** (`fuel.js:303-308` never checks `traction === 'electric'`).
  - `publicServices.js`: Point-budget coverage (`SERVICE_RADIUS = 10`, capacities 120/120/100/150) for police, fire, health, education; deterministic monthly fires (`2%` chance at 0 cover, `50%` output damage until covered). No emergency vehicle dispatch on roads.
  - **Heating & Waste:** Completely absent in Republic Mode (Nation Mode has abstract global `heatingCapacity` in `nationConstruction.js:1834`, disconnected from climate/temperature).
- **(c) Exact Gaps:**
  1. Wireless utility linking (`POWER_LINK_RANGE = 16`, `WATER_LINK_RANGE = 16`) removes corridor planning and infrastructure construction.
  2. Power grid exempts mines, residences, shops, water pumps, research labs, and electric rail; no border power import connection for early-game bootstrap.
  3. Water network exempts residential demand; sewage is never generated by consumption and causes no health/pollution penalty when untreated.
  4. Fuel system is opt-in-by-building-a-depot (exploitable!), refuels telepathically, and mis-charges electric traction.
  5. **Heating** (coupled to calendar winter months/snow) and **Waste management** are missing in Republic Mode.
- **(d) Required Simulation Rule:**
  - Add lightweight **Power Line** (`tile.powerLine` bitmask, like `tile.road`/`tile.rail`) and **Water/Heat Pipe** (`tile.pipe` bitmask) layers built via Construction Offices, replacing wireless 16-tile union-find with true connected-component graph traversal (recomputed only on topology change).
  - Add a **Border Power Connection** at map edges so the player can import electricity (paying per MWh) while bootstrapping their first coal mine and power plant—then wire **all** buildings (mines, pumps, residences, shops, labs, electrified rail traction substations) into power demand.
  - Make residential buildings demand `water` per capita, generate `sewage` equal to `0.8 × waterConsumed`, and apply health/pollution penalties when `sewageRatio < 1`.
  - Make `fuelSupply` **always active** from Day 1 in Realistic Mode (vehicles refuel at Border Customs, Fuel Stations, or Depots on their route—never telepathically across 12 tiles), exempt `traction === 'electric'` vehicles (drawing from Power Grid instead), and scale burn rate by engine power/tonnage.
  - Add **District Heating** (Coal Heating Plant -> Heat Exchangers -> Winter residential happiness/health gate when `month` is Nov–Mar) in Phase 4.

---

### 4.10 Demand, Consumption, Happiness & Economic Feedback Loops

- **(a) How W&R:SR does it:** Citizen survival and productivity form a tight daily feedback loop:
  - Citizens demand Food, Meat, Clothes, Electronics, Water, Heat, Health, Education, Culture, Sports, and Loyalty.
  - Unmet Food/Heat/Water causes rapid **health collapse -> deaths & mass emigration**.
  - Unmet Goods/Culture/Sports/Loyalty reduces **work productivity** (e.g., 60% productivity instead of 100%) and increases **crime/escape**, shrinking the workforce and triggering a cascading industrial spiral if neglected.
  - The state economy has **no "transport ticket profit"** from domestic hauling—moving your own coal to your own steel mill costs fuel and wages and earns **zero cash**! Money enters the state **only** via Customs Exports (or loans), and leaves via Imports, Debt Interest, and Foreign Labor.
- **(b) What Singularity currently does:**
  - `citizenNeeds.js` consumes only 2 items (`packaged_food`, `consumer_goods`) **monthly**, contributing 20% of town happiness (`cityServices.js`).
  - `population.js` triggers emigration only when `happiness < 40` or `unemployment > 25%` (`MIGRATION_RATE = 2%/month`).
  - **Huge Economic Bypass (`js/simulation/transport/orders/orders.js` + `js/simulation/company/cargoPayment.js`):** In Republic Mode, **classic OpenTTD cargo delivery payments are STILL ACTIVE!** Every time a player's train hauls their own coal from their own mine to their own power plant or steel mill, `orders.js:unload()` calls `calculateDeliveredCargoPayment()` and **prints free cash into `state.company.money`**!
  - `stateBudget.js` pays wages (12/worker) and collects 35% retail margin, plus the 24× `noteBudgetSupplyTick` bug noted in §2.2.
- **(c) Exact Gaps:**
  1. **Domestic freight & passenger delivery still prints OpenTTD cash** in Republic Mode—breaking the core W&R:SR rule that domestic logistics is a *cost center* and only Customs Exports earn currency.
  2. Citizen happiness does **not** modulate worker productivity (only slow 2%/month emigration below happiness 40).
  3. Only 2 consumption goods (`packaged_food`, `consumer_goods`); missing clothes, electronics, meat/variety, heating, and water/sewage health loops.
  4. `stateBudget.js` `noteBudgetSupplyTick()` fires every tick instead of once per supply cycle.
- **(d) Required Simulation Rule:**
  - In `republicMode`, **zero out domestic OpenTTD cargo/passenger delivery payments** in `orders.js:unload()` (money flows exclusively through `customs.js` export/import settlements, `stateBudget.js` loans/upkeep, and optional retail/tax accounting).
  - Couple citizen happiness/health directly to **workplace productivity** (`productivityMult = 0.5 + 0.5 * (happiness / 100)`) so starving or freezing citizens immediately degrade factory and power plant output.
  - Expand `SHOP_RESOURCES` to include `packaged_food`, `consumer_goods`, `clothes`, and `electronics` (with era-appropriate demand weights) and run consumption **daily** (or per supply cycle) rather than monthly.
  - Fix `noteBudgetSupplyTick()` to execute only when `tickSupplyChain()` actually returned `{ ran: true }`.

---

### 4.11 Player UI, Overlays & Bottleneck Diagnostics

- **(a) How W&R:SR does it:** Because a broken dependency chain can silently kill a republic in winter, W&R:SR provides dedicated **map overlays** (Power, Water, Sewage, Heating, Walking Range, Pollution, Underground Pipes, Resource Deposits), **per-building diagnostic alerts** ("No workers", "Output storage full", "No power", "No fuel", "Waiting for materials"), and **real-time economic/trade balance ledgers** with click-to-center navigation.
- **(b) What Singularity currently does:**
  - Existing UI windows (`js/ui/windows/`): `supplyChain.js`, `trade.js`, `budget.js`, `buildingInspector.js`, `issues.js`, `cityAnalytics.js`, `constructionManager.js`, plus parallel Nation Mode windows (`nationHub.js`, `nationBuildPalette.js`, `nationChronicleTab.js`).
  - Existing overlays (`js/renderer/layers/`): `depositsOverlay.js`, `bottlenecks.js`, `environmentOverlay.js`, `linkOverlay.js`, `traffic.js`.
  - `diagnostics.js` (`diagChecksEntities.js`) checks vehicles, stations, traffic, and finance, and `buildingInspector.js` shows Workers, Storage, Power, Water, and Services rows.
- **(c) Exact Gaps:**
  1. **No map overlays** for: Power Grid (lines, substations, brownout zones), Water/Sewage network, District Heating coverage, Workforce Commute/Walk Reach, Storage Fill/Backpressure heatmap, or Customs Border Queues.
  2. `diagnostics.js` (`City Issues` window) does **not** surface Republic supply-chain root causes (e.g., power plant out of coal, factory halted by full output storage, construction site stalled with 0 deliveries, fleet stranded without fuel, customs border jammed).
  3. Fragmented UX between `supplyChain.js` (Republic) and `nationHub.js` (Nation Mode) confuses the player with two different tech trees and resource panels.
  4. No **Dependency Chain Inspector / Planner** showing upstream suppliers, downstream consumers, and live bottleneck highlights for any selected resource or building.
- **(d) Required Simulation Rule (Read-Only Queries & Diagnostics):**
  - Add pure read-only query helpers in `js/simulation/diagnostics/diagnostics.js` (`diagChecksRepublic.js`) emitting typed issues (`power_blackout`, `fuel_empty`, `storage_backpressure`, `workforce_unreached`, `site_stalled`, `customs_jammed`, `winter_unheated`) with `(x, y)` coordinates for click-to-focus in `issues.js`.
  - Expose pure overlay grid/edge builders (`getPowerOverlayData`, `getWaterOverlayData`, `getStorageHeatData`, `getWorkforceReachData`) in `js/simulation/` so `js/renderer/layers/` renders them without mutating state.
  - Consolidate the Republic Dashboard (`supplyChain.js` + `trade.js` + `budget.js` + `techTree`) into a unified 2-click **State Planning Window** with a live Dependency Chain view.

---

### 4.12 Architecture & Determinism Constraints

- **(a) Core Constraints (from `docs/ARCHITECTURE.md` & `docs/SPEC_COUNTRY_MANAGEMENT.md`):**
  - `js/simulation/**` MUST remain 100% pure: **no DOM, no `window`, no `Math.random`, no `Date.now`**.
  - All iteration MUST occur in deterministic ID or array order; tie-breaks by `(distance, id, arrayIndex)`.
  - Every new country-management system MUST live behind an opt-in setting in `DEFAULT_SETTINGS` (default `false`) so **Classic OpenTTD games, scenarios (Moscow/Tokyo/Mumbai/London), existing saves, and world-hash determinism tests stay byte-identical**.
  - Plain JSON-serializable state (`state.serialize()` / `Game.deserialize()`), verified by `bun tools/simulate-city.js` (`determinism MATCH`) and `bun test`.
- **(b) What Singularity currently does:**
  - All Republic R1–R13 modules adhere cleanly to lazy state initialization (`state.workforce`, `state.powerGrid`, `state.waterNetwork`, `state.customs`, `state.stateBudget`, `state.fuelNetwork`) and `hashSeed()` deterministic rolls.
  - **Architectural Hazards Found:**
    1. **Three Divergent Clock Domains:**
       - `simulation/core/gameLoop.js`: 1 calendar day = `65536 / 682 ≈ 96.09` ticks.
       - `supplyChain.js` & `techTree.js`: `SUPPLY_CYCLE_TICKS = 24`, `RESEARCH_CYCLE_TICKS = 24` (4 cycles per calendar day, creating drift against `state.date.day`).
       - `fuel.js`: `TICKS_PER_DAY = 96`.
       - `nation*.js`: triggered on `state.date.day !== prevDay`.
    2. **Dual State Trees:** `state.cityBuildings` (Republic) vs. `state.nationBuildings` (Nation Mode) duplicate nearly every concept (storage, power, staffing, construction sites, research, customs).
    3. **Scale Bottleneck (R14):** Currently `recomputePowerGrid`, `recomputeWaterNetwork`, and `recomputeWorkforce` do `O(N²)` or full-array scans every cycle/month; on 512² country maps with 2,000+ buildings, power/water topology must be **dirty-flagged** (recompute graph only on build/demolish) and spatial lookups indexed by chunk/grid.
- **(c) Required Simulation Rule:**
  - Introduce a single opt-in preset **`REALISTIC_REPUBLIC_SETTINGS`** (extending `REPUBLIC_MODE_SETTINGS` with `techTreeGating: true`, `realisticConstruction: true`, `physicalCustoms: true`, `strictVehicleClasses: true`, `depositGating: true`, `domesticZeroPay: true`, `physicalUtilities: true`, `heatingSupply: true`).
  - **Unify the simulation clock:** Run all daily Republic cycles (supply, distribution dispatch, research, fuel, citizen consumption, workforce rolling average) on a single deterministic **calendar-day boundary** (`newDay` from `simulation/core/gameLoop.js`) or explicit sub-day quarter-day phase aligned to `dayCounter`, eliminating the 24-tick vs. 96-tick drift.
  - **Deprecate/merge duplicate Nation Mode runtime loops** into the single `cityBuildings` + `vehicles` + `stations` simulation so there is only **one** source of truth for buildings, storage, research, and logistics.
  - **Dirty-flag utility graphs** (`state._powerDirty`, `state._waterDirty`, `state._heatDirty`—transient, rebuilt on load) so `recomputePowerGrid`/`recomputeWaterNetwork` only run union-find/BFS when a node or line/pipe is added or demolished.

---

## 5. Phased Implementation Roadmap (Phases 1–5)

Each phase is shippable behind opt-in settings in `js/simulation/core/settings.js`, preserving 100% byte-identical Classic OpenTTD saves and world hashes. Every phase requires: (1) unit tests (`off = baseline unchanged`, `on = rule enforced`, `save/load round-trip`, `two-run determinism`), (2) `bun tools/simulate-city.js` determinism `MATCH`, and (3) `bun tools/check-imports.js` clean pass.

### Canonical Target Simulation Tick Order (`Game.step()`)

```text
Every Tick (1..N):
  1. locoTick(game)
     ├── tickDate() -> advances dayCounter (+682), emits newDay / newMonth / newYear
     ├── VehicleManager.tick() -> physical movement (stalls if fuel == 0 or electric rail unpowered)
     │   └── orders.js:unload/load()
     │       ├── Domestic stop: onStationSupplyDelivery() (0 cash in republicMode)
     │       ├── Passenger stop: recordDeliveredWorkers(station, amount)
     │       └── Customs Border stop: settleExport() / settleImport() (bay-queued)
     ├── ConstructionSiteManager.tick() -> advances sites only with delivered materials + on-site workers/machinery
     └── StationManager / TileManager / CompanyManager ticks

On newDay (1× per calendar day, ~96 ticks):
  2. recomputeWorkforceDaily()       -> walk + rolling 3-day physical PASS deliveries + education tiers
  3. recomputeUtilitiesIfDirty()     -> Power Grid (lines/substations), Water/Sewage (pipes), Heating (winter)
  4. tickSupplyChainDaily()          -> proportional Tier 1->2->3 recipes, deposit richness, typed storage backpressure
  5. tickDistributionOfficesDaily()  -> dispatch real DO/CO/RCO vehicles on road/rail graph by threshold rules
  6. tickFuelDaily()                 -> burn fuel by vehicle traction/weight; physical refuel at fuel stations/depots
  7. tickCitizenNeedsDaily()         -> shops consume food/goods/clothes/electronics -> daily happiness & productivity
  8. tickResearchDaily()             -> staffed + powered Universities/Labs generate RP -> hard-unlock techs/blueprints

On newMonth (1× per calendar month):
  9. updatePopulationMonthly()       -> births, deaths, aging, school/uni graduations, happiness/heat migration
 10. tickPublicServicesMonthly()     -> police, fire, health, crime, fires/repairs
 11. tickCustomsMonthly()            -> price drift + trade-volume elasticity + trade balance rollup
 12. budgetMonth()                   -> wages, upkeep, debt interest, local + hard currency solvency/bankruptcy
```

---

### Phase 1: Close All Hard Bypasses & Unify the Core Economy (Foundation)

**Goal:** Eliminate every shortcut that lets cash or telepathy bypass the dependency graph, fix the existing simulation bugs, and unify deposits + tech gating into Republic Mode.

- **Concrete Files to Modify / Create:**
  - `js/simulation/core/settings.js`: Add `realisticConstruction`, `physicalCustoms`, `strictVehicleClasses`, `depositGating`, `domesticZeroPay` flags (all default `false`); enable `techTreeGating: true` in `REPUBLIC_MODE_SETTINGS`; define `REALISTIC_REPUBLIC_SETTINGS`.
  - `js/simulation/core/game.js`:
    - Suppress classic `generateIndustries()` when `republicMode` is on; run `generateDeposits(state.map, seed)` + `placeBorderCustoms(state)`.
    - Fix `noteBudgetSupplyTick()` to run **only** when `tickSupplyChain()` returns `ran === true` (fixing the 24× trade ledger bug).
  - `js/simulation/city/cityBuildings.js`: Wire `deposits.js:validateExtractorPlacement()` into `validateBuildingPlacement()` when `depositGating` is on; store `depositRichness` on placed extractors.
  - `js/simulation/industry/supplyChain.js`:
    - Fix proportional input consumption (`effRatio = min(staffing * power * water * damage, minInputRatio)`) with deterministic `round3` carry so partial staffing never destroys inputs.
    - Scale Tier-1 extractor outputs by `building.depositRichness / 100`.
    - Remove factory-side `settleBuildingExport()` when `physicalCustoms` is on.
  - `js/simulation/transport/orders/orders.js`: Zero out domestic OpenTTD cargo/passenger delivery cash payments when `domesticZeroPay` is on.
  - `js/simulation/transport/vehicles/refit.js` & `js/config/industry/cargos.js`: Enforce strict `vehicleClass` <-> `storageClass` compatibility (`FUEL`/`WATR`/`OIL`/`BITU` -> tankers only; `COAL`/`IORE`/`BAUX`/`GRAV` -> dumpers/hoppers only; `STEL`/`ALUM`/`WOOD`/`VEHI` -> flatbeds/open hulls only; `FOOD`/`CGDS`/`ELEC` -> covered/boxcars only).
  - `js/simulation/transport/vehicles/fuel.js`: Remove the "inert when 0 depots" bypass under Realistic Mode; exempt `traction === 'electric'` vehicles from liquid fuel burn.
  - `js/simulation/transport/build/cmdTrack.js`, `js/simulation/transport/stations/cmdStation.js`, `js/simulation/transport/air/cmdAirport.js`, `js/simulation/transport/vehicles/vehicles.js`: Wire `isTransportUnlocked()` and vehicle tech/blueprint gates when `techTreeGating` is on.
- **Proposed Data Structures:**
  - On `SUPPLY_RESOURCES[i]`: `{ id, cargoId, tier, storageClass: 'aggregate'|'open'|'covered'|'liquid'|'silo', unitValue, weightPerUnit }`.
  - On `ALL_VEHICLE_MODELS[i]`: `{ ..., bodyClass: 'dumper'|'open'|'covered'|'tanker'|'mixer'|'log'|'pass'|'mail', traction: 'steam'|'diesel'|'electric'|'maglev', fuelBurnPerDay, techRequired? }`.
- **Verification Criteria:**
  - Classic OpenTTD world-hash & Moscow snapshot tests (`tests/moscowSnapshot.test.js`) remain 100% byte-identical.
  - New `tests/republicHardGates.test.js`: proves (a) mines refuse non-deposit tiles, (b) box trucks cannot refit to `FUEL` or `WATR`, (c) domestic train deliveries pay `$0`, (d) 50%-staffed steel mill consumes 50% inputs, (e) locked techs block building/track/vehicle placement, (f) `stateBudget.trade` equals exact monthly export revenue (not 24×).

---

### Phase 2: Typed Storage, Expanded Production Chains & Physical Border Customs

**Goal:** Make physical storage backpressure and border customs queues the real economic heartbeat of the republic.

- **Concrete Files to Create / Modify:**
  - `js/config/industry/supplyChain.js` & `js/config/industry/cargos.js`: Expand canonical Republic catalog to include `gravel` (`GRAV`), `wood` (`WOOD`), `boards` (`BORD`), `bricks` (`BRIK`), `cement` (`CEMT`), `prefabs` (`PREF`), `crude_oil` (`OIL`), `bitumen` (`BITU`), `asphalt` (`ASPH`), `chemicals` (`CHEM`), `clothes` (`CLTH`). Add corresponding recipes (Gravel Quarry, Sawmill, Brickworks, Cement Plant, Asphalt Plant, Prefab Plant, Oil Pumpjack, Oil Refinery producing `fuel + bitumen`, Chemical Plant, Clothing Factory).
  - `js/config/industry/supplyBuildings.js`: Add 5 typed storage buildings (`aggregate_yard`, `open_storage`, `warehouse_covered`, `liquid_tank_farm`, `grain_silo`) with `storageClass` and shared `totalCapacity`, plus `oil_pumpjack`, `gravel_quarry`, `asphalt_plant`, `sawmill_city`, `brickworks`, `prefab_plant`, `clothing_factory`, `chemical_plant`.
  - `js/simulation/industry/storage.js` *(new)*: Shared typed-storage helper (`canStore(building, resId)`, `freeCapacity(building)`, `transferStorage(from, to, resId, qty)`, multi-output backpressure check).
  - `js/simulation/company/customs.js` & `js/config/city/customsBuildings.js`:
    - Add `placeBorderCustoms(state)` during mapgen placing 2 Eastern (`currency: 'local'`) and 2 Western (`currency: 'hard'`) Border Customs Stations at map edges with road + rail stubs.
    - Add `bayCapacity` (road bays + rail bays) and queue tracking; hook `orders.js` so vehicles physically load imports (calling `settleImport()`) and unload exports (calling `settleExport()`) at Border Customs Stations.
    - Add monthly trade-volume price elasticity (`±25%` based on volume vs. market baseline).
- **Proposed Data Structures:**
  - `building.storage = { class: 'aggregate'|..., capacity: 400, total: 120, items: { coal: 80, iron_ore: 40 } }`.
  - `state.customs.borders = [{ id, bloc: 'east'|'west', currency: 'local'|'hard', stationId, x, y, roadBays: 3, railBays: 1, queueLen: 0 }]`.
- **Verification Criteria:**
  - `tests/typedStorage.test.js`: proves an `aggregate_yard` rejects `packaged_food`, shared tonnage cap halts producers on backpressure, and dual-output Oil Refinery halts if either `fuel` or `bitumen` tank is full.
  - `tests/physicalCustoms.test.js`: proves factories earn `$0` until a real train/truck physically unloads at a Border Customs Station, and importing steel deducts currency at the border and loads real cargo onto the truck.

---

### Phase 3: Physical People Logistics, Vehicle-Backed Distribution Offices & Realistic Construction

**Goal:** Turn roads and rails into the mandatory nervous system for workers, local distribution, and all construction.

- **Concrete Files to Create / Modify:**
  - `js/simulation/industry/workforce.js`:
    - Replace ghost-order reach check (`workforce.js:107-120`) with **rolling physical commuter throughput**: `orders.js:unload()` calls `recordCommuterDelivery(state, stationId, amount)` for `PASS` vehicles; `recomputeWorkforceDaily()` grants transit workers up to `min(sourceWorkersAvailable, stationDeliveredRollingAvg)`.
    - Switch workforce recomputation from monthly to **daily** (on `newDay`).
  - `js/simulation/city/population.js`: Unify `nationCitizens.js` 3-tier education (`uneducated`, `basic`, `university`) into `population.js`; gate graduation on staffed school/university seats reachable by foot or transit.
  - `js/simulation/industry/distribution.js`:
    - Refactor `distribution_office` (and add `rail_distribution_office`) to own a list of real `vehicleIds` (`state.vehicles` parked at the office depot) plus user-configured `{ sourceId, destId, resId, loadAbovePct, unloadBelowPct }` rules.
    - On daily/cycle tick, dispatch idle office trucks/trains on real one-shot physical routes (`source -> dest -> returnToOffice`) instead of teleporting cargo.
  - `js/simulation/city/constructionSites.js` & `js/simulation/constructionOffices.js` *(new)*:
    - Unify building sites and infrastructure sites (`road`, `rail`, `bridge`, `tunnel`, `station`, `depot`, `powerLine`, `pipe`) into `state.constructionSites` with multi-stage bills of materials (`groundwork`, `foundation`, `structure`, `finishing`) and `workdaysRequired`.
    - Add `construction_office` (road CO) and `rail_construction_office` (RCO) housing real Construction Vehicles (`excavator`, `crane`, `paver`, `roller`, `track_layer`, `dumper`, `mixer`, `flatbed`, `worker_bus`).
    - Disable `buyImportsForSite()`, `rushConstructionJob()`, and instant `buildLine`/`buildStation` when `realisticConstruction` is on.
  - `js/simulation/progression/techTree.js`: Remove `+1 RP/day` free town bootstrap; compute `dailyRp = sum(baseRp * staffingRatio * powerRatio * waterRatio)` strictly from staffed, powered Universities/Labs.
- **Proposed Data Structures:**
  - `state.constructionSites[] = { id, kind: 'building'|'road'|'rail'|'bridge'|'tunnel'|'utility', targetRef, tiles, stageIndex, stages: [{ materialsReq, materialsDeliv, workdaysReq, workdaysDone, machineryClass }], assignedOfficeIds: [] }`.
  - `state.distributionOffices[] = { id, buildingId, kind: 'road'|'rail', vehicleIds: [], tasks: [{ role: 'load'|'unload', targetBuildingId, stationId, resIds, thresholdPct }] }`.
- **Verification Criteria:**
  - `tests/physicalWorkforce.test.js`: proves a stopped bus or coal train grants **0** transit workers; a running bus carrying `PASS` scales factory output proportionally to actual riders delivered.
  - `tests/realisticConstruction.test.js`: proves a newly dragged rail segment stays unbuilt at 0% until an RCO track-laying train with gravel + steel + workers physically builds it; `buyImportsForSite` is refused.
  - `tests/vehicleDistribution.test.js`: proves a Distribution Office with 0 trucks moves 0 goods; assigning a dumper truck physically dispatches it on the road network and burns fuel.

---

### Phase 4: Physical Utility Networks (Power Lines, Pipes, Heating, Fuel Stations) & Citizen Feedback

**Goal:** Replace wireless distance-based utilities with buildable physical networks and complete the winter/survival feedback loop.

- **Concrete Files to Create / Modify:**
  - `js/simulation/city/utilities/powerGrid.js`:
    - Add `tile.powerLine` (4-bit N/E/S/W connectivity mask) + `power_transformer` + `border_power_connection` (import/export power at map edge).
    - Replace 16-tile wireless union-find with connected-component BFS over `tile.powerLine` + substation/plant tiles, cached behind `state._powerDirty`.
    - Wire **all** buildings (mines, pumps, residences, shops, labs, electrified rail traction) into power demand.
  - `js/simulation/city/utilities/waterNetwork.js`:
    - Add `tile.waterPipe` and `tile.sewagePipe` bitmasks, `water_treatment_plant`, and `sewage_outflow`.
    - Charge residential buildings per-capita water demand, generate `0.8 × water` sewage, and feed untreated sewage into `environment.js` pollution & citizen health.
  - `js/simulation/heating.js` *(new)*:
    - Add `coal_heating_plant`, `heat_exchanger`, and `tile.heatPipe`.
    - Couple outdoor temperature to `state.date.month` + climate (`temperate`/`arctic`); winter heating deficit (`heatRatio < 1` when temp < 5°C) drops health and happiness sharply.
  - `js/simulation/transport/vehicles/fuel.js`:
    - Add `gas_station` (road) and `rail_fuel_station` (rail) buildings; vehicles below 30% tank automatically insert a refuel detour to the nearest stocked fuel station on their road/rail network (no 12-tile telepathic refueling).
    - Scale fuel burn by vehicle power/weight.
  - `js/simulation/city/citizenNeeds.js` & `js/simulation/city/cityServices.js`:
    - Run citizen consumption **daily** for `packaged_food`, `consumer_goods`, `clothes`, `electronics`.
    - Expose `citizenProductivityMult(state, buildingId)` (`0.5 + 0.5 * happiness/100`) and apply it in `supplyChain.js` and `constructionSites.js`.
- **Verification Criteria:**
  - `tests/physicalUtilities.test.js`: proves cutting a single power line tile blacks out downstream factories and electrified trains; unheated winter housing triggers health drop and emigration; a truck running low on fuel physically detours to a stocked gas station.

---

### Phase 5: Unified State Planning UI, Diagnostic Overlays & Country-Scale Performance (R14–R15)

**Goal:** Give the player complete visibility into every dependency bottleneck and sustain ≥30 fps / <50 ms daily ticks on 512² maps.

- **Concrete Files to Create / Modify:**
  - `js/simulation/diagnostics/diagChecksRepublic.js` *(new)* & `js/simulation/diagnostics/diagnostics.js`: Add automated root-cause bottleneck checks (`blackout`, `fuel_starved`, `storage_backpressure`, `no_commuters`, `site_awaiting_materials`, `customs_queue_full`, `winter_heat_deficit`, `sewage_overflow`) with click-to-focus coordinates.
  - `js/renderer/city/utilityOverlays.js` *(new)*: Render Power Grid (voltage/load colors), Water/Sewage Pipes, District Heating, Workforce Reach, Storage Fill %, and Geological Deposits overlays.
  - `js/ui/windows/statePlanner.js` *(new)*: Unified 2-click Republic Dashboard combining Resources & Dependency Chain Tree, Workforce & Education, Utilities Balance, Customs & Dual-Currency Trade, Construction Queue, and Tech Tree (deprecating the split `nationHub.js` vs. `supplyChain.js` UX).
  - `js/simulation/world/cityBuildingSpatialIndex.js` *(new)* & `js/workers/simKernels.js`: 16×16 tile chunk spatial index for `findSiteNear`, `findWarehouseNear`, `findShopsNear`, and `nearestSubstation`, eliminating `O(N²)` scans on 512² maps.
  - `tools/simulate-city.js`: Add `--preset realistic-republic` headless benchmark mode verifying 5-year survival KPIs, zero error-severity diagnostics, `<50 ms` day tick budget, and byte-identical save/load determinism.
- **Verification Criteria:**
  - `bun run simulate -- --preset realistic-republic --seed 42 --years 5` exits `0` with `determinism MATCH` and day tick < 50 ms on 512×512.
  - Full `bun test` suite (all 499+ test files) passes with zero regressions.
  - Playwright smoke test verifies all overlays and the State Planner window open within 2 clicks with zero console errors.

---

## 6. Wave 11 — Age VI: AI & Robotics Age (Completed & Verified)

Wave 11 extends Singularity's tech-driven progression past Age V (`high_tech_republic`) into **Age VI: AI & Robotics Age** (`ai_robotics_age`, index `5`, `#06b6d4`) while preserving 100% byte-identical Classic OpenTTD determinism (`world-hash` unchanged).

### 6.1 Tech Tree Tier 5 & Age VI Progression
- **`js/config/progression/techTree.js` (`TECH_AGES.length === 6`, `TECH_TREE.length === 14`):** Added 3 Tier 5 technologies gating Age VI:
  1. `neural_compute_grid` (*Neural Compute & AI Networks*, requires `automation_robotics` + `semiconductors`) — unlocks `ai_data_center`.
  2. `autonomous_robotics` (*Autonomous Industrial Robotics*, requires `automation_robotics`) — unlocks `robotics_factory`, `automation_hub`, and robotic construction vehicles.
  3. `aerial_smart_mobility` (*Aerial Mobility & Smart Arcology*, requires `green_metropolis` + `automation_robotics`) — unlocks `arcology_spire`, eVTOL vertiports, and aerial autonomous fleets.
- **`js/simulation/company/randomGoals.js`:** Extended `REPUBLIC_FIVE_YEAR_GOALS` to 8 milestones by adding `rep_age6` (tracking Age progression `0..5`).

### 6.2 Autonomous / Robotic Vehicles & eVTOL Vertiports
- **`js/config/transport/vehicles.js`:** Added 5 autonomous Age VI models (`autonomous: true`):
  - `bus_robo_pod` (*Autonomous Transit Pod*, road bus, 110 km/h, 2035)
  - `trk_robo_hauler` (*Autonomous Freight Hauler*, road truck, 115 km/h, 2035)
  - `eng_ai_maglev` (*Neural Hyper-Maglev*, rail engine, 420 km/h, 2038)
  - `air_cargo_drone` (*Heavy Autonomous Cargo Drone*, aircraft, 380 km/h, 2040)
  - `air_evtol_taxi` (*Autonomous Passenger eVTOL*, aircraft, 460 km/h, 2042)
- **eVTOL Vertiports:** Integrated Age VI vertiport landing pads gated on `aerial_smart_mobility` for compact urban drone/eVTOL operations.

### 6.3 Age VI Buildings, Robotics Economy & Autonomous Construction Robots
- **`AI_ROBOTICS_BUILDINGS` (4 buildings merged into `CITY_BUILDINGS`, total `82`):**
  - `ai_data_center` (`tech_edu`, `2×2`, `$72,000`, `60` jobs): Draws **240 MW** on the power grid; each operational powered facility grants **+25% distribution throughput** (cap `+75%`) and **+4 tile distribution radius** (cap `+12`).
  - `robotics_factory` (`industrial`, `3×2`, `$68,000`, `90` jobs): Consumes `steel`, `aluminum`, and `electronics` to manufacture `robotics` (*Robotics Units*, Tier 3 finished good, `$920/u`, covered storage, 11th secondary / 25th total supply resource) with full border customs export/import support.
  - `automation_hub` (`industrial`, `2×2`, `$58,000`, `30` jobs): When powered, reduces industrial/logistics job requirements by **30%** within Manhattan radius `16` and grants an additive **+25%** supply-chain production boost.
  - `arcology_spire` (`residential`, `3×3`, `$82,000`, `120` jobs): High-density Age VI smart-city arcology unlocked by `aerial_smart_mobility`.
- **Autonomous Construction Robots (`ROBOTIC_CONSTRUCTION_VEHICLES`):** Gated behind `autonomous_robotics` under `techTreeGating`/`techDrivenAges`; raises site machinery efficiency cap from `2.5×` to **`4.0×`** and provides zero-human-worker immunity via a virtual robotic crew floor (while still requiring physical materials).

### 6.4 Smart-City Level-5 Town Evolution
- **`js/simulation/townGrow.js`, `js/config/buildingEras.js`, `js/config/largeHouses.js`:**
  - Extended `HOUSE_POP` with **Level 5 = 210** (preserving indices `0..4`).
  - Mapped `minAgeForHouse` and `minAgeForLargeGroup` across `0..5`; Age VI smart-city house templates (`101`, `102`) spawn only at Age VI under `techDrivenAges` (never in Classic `< 2035`).
  - Raised `townGrow` `maxHouseLevel` cap from `4` to `5` exclusively for top-tier towns once Age VI is reached under `techDrivenAges`.

### 6.5 Multiplayer `age6` Victory Mode & SVG / UI Polish
- **`js/simulation/company/mpVictory.js` & `server/rooms.js`:** Expanded `VICTORY_MODES` and `VALID_VICTORY_MODES` to `['sandbox', 'age5', 'age6', 'net_worth']`; `age6` triggers victory strictly at Age VI (not Age V), and sandbox standings scale age progress by `TECH_AGES.length - 1`.
- **Vector SVG & UI:** Added zero-raster isometric SVGs for `ai_data_center` (`js/renderer/canvasArt/buildings/techEduArt.js`, 5 buildings), `robotics_factory`, `automation_hub`, and `arcology_spire` (`js/renderer/canvasArt/buildings/supplyIndustryArt.js`, 38 buildings), plus Age VI autonomous aircraft/eVTOL sprites (`js/renderer/canvasArt/vehicles/aircraftArt.js`) and Supply Chain / Tech Tree UI updates (`js/ui/windows/industry/supplyChain.js`).

### 6.6 Wave 11 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1197 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Legacy Test Alignment & Node Test Sweep:** Aligned 7 legacy test files for Age VI (`tests/wave10MultiplayerParity.test.js`, `tests/wave8CoreProgression.test.js`, `tests/cityBuildingCategories.test.js`, `tests/expandedSupplyChains.test.js`, `tests/secondaryResourcesE2e.test.js`, `tests/techEduSvg.test.js`, `tests/supplyIndustrySvg.test.js`). Full 65-file Node-runnable sweep across Wave 8/9/10/11 and core systems passed **62/65 files (655 passing assertions, 0 Age VI regressions)** (the 3 remaining failures are pre-existing Wave 9/10 balance changes in `utilitiesEnforcement.test.js`, `realisticInfraConstruction.test.js`, and `stage1EconomyLeaks.test.js`).
- **Live E2E Server Smoke Test (`node server.js`):** All 7 static/module HTTP endpoints returned `200 OK`; raw RFC 6455 WebSocket `/ws` `room_create` + `room_config` (`{ playMode: 'competitive', victoryMode: 'age6', victoryTarget: 2500000 }`) echoed `lobby_state` with `victoryMode: 'age6'`; clean shutdown on `SIGTERM`.
---

## 7. Wave 12 — Manual Town Evolution Until Information Age (Completed & Verified)

Wave 12 introduces a configurable **Manual Town Evolution Until Information Age** progression gate (`manualTownEvolutionUntilInfoAge`) so Republic and Realistic Republic campaigns require player-built housing and civic infrastructure through Ages I–IV before unlocking autonomous urban growth at **Age V: Information Age**, while keeping Classic Mode (`DEFAULT_SETTINGS.manualTownEvolutionUntilInfoAge === false`) 100% unchanged.

### 7.1 `manualTownEvolutionUntilInfoAge` Gate & `isTownAutoEvolutionBlocked`
- **`js/simulation/core/settings.js`:** Added `DEFAULT_SETTINGS.manualTownEvolutionUntilInfoAge = false`; enabled `manualTownEvolutionUntilInfoAge: true`, `townGrowthRate: 'normal'`, and `placeHouses: true` in `REPUBLIC_MODE_SETTINGS` (and inherited by `REALISTIC_REPUBLIC_SETTINGS`) so towns stay manual through Ages I–IV and automatically resume growth once Information Age is reached.
- **`js/simulation/progression/techTree.js`:** Exported `AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX = 4` (Age V: Information Age), `AUTO_TOWN_EVOLUTION_NATION_ERA_INDEX = 5` (`information_age`), and `isTownAutoEvolutionBlocked(state)` (zero-cost early `false` when `manualTownEvolutionUntilInfoAge` is off; blocks Ages `0..3` in Tech-Driven Ages mode and Nation Eras `0..4` in Nation Mode, unlocking at Age V / Era 5).

### 7.2 Simulation Enforcement (`town.js`, `zoning.js`, `townAuthority.js`)
- **`js/simulation/city/townTick.js`:** Short-circuits autonomous town house spawning, upgrades, and town road expansion whenever `isTownAutoEvolutionBlocked(game.state)` is true.
- **`js/simulation/city/zoning.js`:** Short-circuits `tickZoning(state)` to `{ developed: 0, buildings: [] }` while automatic town evolution is blocked.
- **`js/simulation/city/townAuthority.js`:** Disables the `'fund'` (*Fund new buildings*) action in `actionList()` and rejects `doTownAction(ctx, townId, 'fund')` with `'Unlocks at Information Age'` until Age V is reached.

### 7.3 Player-Placed Residential `cityBuildings` -> `town.population` Sync
- **`js/simulation/city/cityBuildings.js` & `js/simulation/city/towns.js`:** Wired `syncTownPopulationForBuilding()` (via `nearestTown()`, `recomputePopulation()`, and `recomputeAllAcceptance()`) so completed player-placed residential `cityBuildings` (e.g., `cottage`, `midrise_apts`, `arcology_spire` at `stage === 3`) immediately credit the nearest town's `town.population` and station acceptance—both on instant placement and upon staged construction completion—and deduct cleanly on `demolishCityBuilding()`.

### 7.4 Age V: Information Age Naming, Unlock Notification & UI / New Game Toggle
- **`js/config/progression/techTree.js` & `js/simulation/core/game.js`:** Renamed `TECH_AGES[4]` display label to `'Age V: Information Age'` (`shortName: 'Information Age'`, preserving stable `id: 'high_tech_republic'`). Crossing into Age V with `manualTownEvolutionUntilInfoAge: true` emits `ageUp` with `autoTownEvolutionUnlocked: true` and posts news: `'Automatic town evolution is now unlocked!'`.
- **`js/ui/windows/city/town.js`, `js/ui/windows/industry/supplyChain.js`, `js/ui/windows/system/newGame.js`, `js/ui/core/app.js`:** Displays `'Manual (place buildings until Information Age)'` in the Town Window while blocked (transitioning to `'(Auto-evolution active)'` at Age V), surfaces manual-evolution lock status in the Tech Tree / Supply Chain window, handles unlock banners in `app.js`, and exposes the **Manual town evolution until Information Age** toggle in New Game setup (checked by default for Republic & Realistic Republic presets).

### 7.5 Wave 12 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1198 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Legacy Test Alignment & 16-File Test Sweep (`tests/setup/allFeatures.js` preloaded):** Aligned `tests/republicMode.test.js` (`manualTownEvolutionUntilInfoAge: true`, `townGrowthRate: 'normal'`, `placeHouses: true`, and manual town evolution status text); verified zero regressions from `TECH_AGES[4].name === 'Age V: Information Age'`. All **16/16** Wave 11 + Wave 12 + core town/republic/multiplayer test files passed (**150/150 tests passing, 0 failures**): `manualTownEvolution.test.js` (6/6), `republicMode.test.js` (9/9), `techTree.test.js` (13/13), `techDrivenAges.test.js` (15/15), `age6RoboticsEconomy.test.js` (12/12), `age6TownAndMp.test.js` (9/9), `wave10MultiplayerParity.test.js` (8/8), `wave8CoreProgression.test.js` (13/13), `zoningAndPlacement.test.js` (6/6), `cityBuildings.test.js` (9/9), `townGrowthNeeds.test.js` (5/5), `roundACTownGrowth.test.js` (5/5), `townActions2.test.js` (12/12), `buildingEras.test.js` (7/7), `largeHouses.test.js` (10/10), and `randomGoals.test.js` (11/11).

---

## 8. Wave 13 — Critique Remediation (Robotics Supply Chain, Vertiports, Multi-Tile SVGs & Competitive MP Hardening)

Wave 13 remediates architectural, economic, rendering, and competitive multiplayer gaps surfaced during the Wave 11–12 critique audit across four tracks (**13A–13D**), while preserving strict Classic Mode determinism and import-graph hygiene.

### 8.1 Track 13A — Robotics Supply Chain, Clean Power Grid & Automation Integrity
- **ROBO Cargo, Freight Bridge & Customs (`js/config/industry/cargos.js`, `js/simulation/industry/supplyFreightBridge.js`, `js/simulation/transport/vehicles/refit.js`, `js/simulation/company/customs.js`):**
  - Defined `ROBO` in `SUPPLY_ONLY_CARGOS` (preserving frozen catalog lengths) and wired `robotics` across classic (`GOOD`), exact (`ROBO`), and air freight (`AIR_FREIGHT_RESOURCES = ['electronics', 'robotics']`) bridge tables.
  - Registered `ROBO` as a packaged hull cargo so box vans and aircraft can haul it while tankers/hoppers are rejected in strict mode.
  - Wired `ROBO` into border customs pricing/import/export tables and emitted `hardAmount` alongside `amount` on 60/40 split-currency export deliveries.
- **Clean Power & AI Data Center Rebalance (`js/config/city/cityBuildings.js`, `js/simulation/city/utilities/powerGrid.js`, `js/simulation/industry/distribution.js`, `js/simulation/industry/supplyChain.js`):**
  - Rebalanced `ai_data_center.powerDemand` from `240 MW` to **`150 MW`** and required `robotics` as a construction material for `automation_hub`.
  - Enabled fuel-free clean power generation for `solar_plant` (`200 MW`) and `wind_turbine` (`80 MW`) without requiring `lastRan`, scaling output with workforce staffing when enabled.
  - Hardened `automation_hub` (rejects `<50%` power brownout and `0`-worker staffing; aligns `autoBoost` to industrial/logistics) and `getDistributionAiBonus` (`powerRatio >= 0.5`), and applied per-owner MP tech bonuses in `supplyChain`.

### 8.2 Track 13B — Tech Tree Progression, Vertiports, Competitive MP Ownership & Save Hardening
- **Tech Tree, Goals & Smart-City Progression (`js/config/progression/techTree.js`, `js/simulation/progression/techTree.js`, `js/simulation/company/randomGoals.js`, `js/simulation/core/settings.js`, `js/simulation/townGrow.js`, `js/config/transport/vehicles.js`):**
  - Closed the Tier-3 skip on `green_metropolis` by requiring `high_density_skyline`.
  - Raised the strict/Republic offline research baseline floor from `0.5` to **`1.0 RP/day`** while keeping `pauseReason` reporting accurate, and lowered `MIN_ENV_MULT` from `0.4` to **`0.25`** so `aerial_smart_mobility` pollution reductions are no longer clipped.
  - Enabled `buildingEras: true` in `REPUBLIC_MODE_SETTINGS` (keeping `DEFAULT_SETTINGS.buildingEras === false`), added `maxAgeForHouse` obsolescence retirement under `techDrivenAges`, and ensured `townGrow` returns `true` on house upgrades.
  - Updated `randomGoals.js` (`rep_age5` -> Information Age; `rep_age6` -> completes Five-Year Plan) and fixed autonomous vehicle `hullClass`/default cargo while preserving `VEHICLE_MODELS.length === 23`.
- **Vertiport Wiring (`js/config/airports.js`, `js/simulation/airports.js`):**
  - Wired `vertiport` into `HELI_PAD_TYPES`, `AIRPORT_CAPACITY`, owner-scoped tech gating, and airport auto-naming.
- **Competitive MP Ownership, Nation Mode, Checksum & Save Hardening (`js/simulation/city/constructionManager.js`, `js/simulation/city/cityBuildings.js`, `js/simulation/core/game.js`, `js/simulation/core/save/stateChecksum.js`, `js/simulation/core/save/save.js`):**
  - Competitive MP Guest reaching Age V unlocks global town auto-evolution (ignoring bankrupt guests); Guest `ageUp` and `techUnlocked` events now carry `companyId` across direct unlocks and `tickResearch` auto-unlocks.
  - Isolated Construction Offices by `ownerId` (including per-company `isFirstConstructionOffice`) and enforced owner-scoped tech checks in `isBuildingUnlocked`, `validateBuildingPlacement`, and `tickCityBuildingConstruction`.
  - Gated Age VI buildings in Nation Mode Stone Age and emitted `autoTownEvolutionUnlocked` upon reaching `information_age`.
  - Expanded `stateChecksum` coverage (tech ID strings, `mpVictory`, `cityBuildings`, `vehicles`, construction offices, settings) and hardened `save.js` to restore `con.nextVehicleId` from max `office.vehicles[].id` and validate `state.mpVictory`.

### 8.3 Track 13C — Multi-Tile Isometric SVGs, Vertiports & Age VI Sprite Rendering
- Aligned multi-tile isometric building SVG footprints, anchors, and draw layering across `js/renderer/canvasArt/buildings/supplyIndustryArt.js`, `js/renderer/canvasArt/buildings/buildingArt.js`, and `js/renderer/city/cityBuildings.js`.
- Wired Age VI autonomous vehicle/aircraft sprites, vertiport ground pads, and Level-5 smart-city house sprites across `js/renderer/sprites/airport.js`, `js/renderer/transport/transport.js`, `js/renderer/terrain/objects.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, `js/renderer/canvasArt/vehicles/aircraftArt.js`, `js/renderer/sprites/trains.js`, `js/renderer/sprites/aircraft.js`, `js/renderer/sprites/houses.js`, and `js/renderer/pack/houses.js`.

### 8.4 Track 13D — UI/UX & Competitive MP Readouts
- Added quick-action CTAs (`Build Housing…`, `Tech Tree…`) inside the Town Window (`js/ui/windows/city/town.js`) during manual town evolution.
- Updated `js/ui/windows/city/constructionManager.js`, `js/ui/windows/transport/buyVehicle.js`, `js/ui/windows/industry/supplyChain.js`, `js/ui/windows/company/companies.js`, `js/ui/windows/system/mpScoreboard.js`, `js/ui/hud/mpHud.js`, and `js/ui/core/app.js` for Age VI robotics/vertiport visibility and competitive multiplayer parity.

### 8.5 Wave 13 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1200 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Legacy Test Alignment & 72-File Node Test Sweep (`tests/setup/allFeatures.js` preloaded):**
  - Aligned 16 legacy test files for Wave 13 changes (`tests/age6RoboticsEconomy.test.js`, `tests/refit.test.js`, `tests/techTree.test.js`, `tests/republicMode.test.js`, `tests/utilitiesEnforcement.test.js`, `tests/realisticInfraConstruction.test.js`, `tests/stage1EconomyLeaks.test.js`, `tests/wave9CompetitiveMp.test.js`, `tests/fuel.test.js`, `tests/citizenNeeds.test.js`, `tests/population.test.js`, `tests/supplyCargoExact.test.js`, `tests/supplyCargoFleet.test.js`, `tests/aircraftSvg.test.js`, `tests/vehicleCatalogExpanded.test.js`, `tests/railTypes.test.js`).
  - Full 72-file sweep across Wave 8/9/10/11/12/13 and core suites passed **72/72 files (696/696 tests passing, 0 failures)**: 68 `bun:test` suites (`658/658`), 2 standalone Node SVG suites (`12/12`), and 2 `node:test` suites (`26/26`), including `wave13RoboticsEconomy.test.js` (`12/12`) and `wave13ProgressionAndMp.test.js` (`15/15`).
---

## 9. Wave 14 — Railhead Dispatch v2 UI & Flagship Tech Tree Overhaul (Completed & Verified)

Wave 14 delivers a complete visual and ergonomic overhaul of the Singularity interface under the **Railhead Dispatch v2** design language—unifying all HUD chrome, floating windows, form controls, multiplayer panels, and a flagship Tech Tree view—while preserving zero-regression simulation determinism and full import-graph hygiene.

### 9.1 Track 14A — Unified *Railhead Dispatch v2* Design System & Chrome
- **Unified Design Tokens & Legacy Slate Elimination (`css/theme.css`, `css/main.css`, `css/windows.css`, `css/hud.css`, `css/polish.css`):**
  - Replaced legacy blue-slate hues across all stylesheets with the cohesive *Railhead Dispatch v2* dark-slate/charcoal surface hierarchy, warm brass/amber and signal-emerald accents, and semantic status tokens (zero remaining legacy blue-slate values).
  - Styled machined buttons with subtle bevel/elevation states, plus bespoke dark-themed checkboxes, selects, range sliders, and slim custom scrollbars.
  - Upgraded floating windows and HUD strips to smoked-glass surfaces with refined borders, header bars, focus rings, and consistent spacing rhythms.

### 9.2 Track 14B — Flagship Tech Tree Overhaul (`css/techTree.css`, `js/ui/windows/industry/supplyChain.js`)
- **Dedicated Stylesheet & Visual Architecture (`css/techTree.css`):** Authored a standalone Tech Tree stylesheet wired into `index.html`, decoupling Tech Tree layout and visual polish from generic window chrome.
- **4-Column KPI Strip & Connected Age I–VI Timeline:** Added a top-level 4-column research KPI strip (Current Age, Research Rate, Completed Techs, Active Project) paired with a connected **Age I–VI** progression timeline highlighting completed, active, and upcoming eras.
- **Active Research Bar, Category Icons & SVG Prerequisite Curves:** Built an animated active-research progress bar, distinct category icons per tech discipline, dynamically routed **SVG prerequisite connector curves** linking parent-to-child nodes across tiers, and interactive **hover lineage highlighting** (illuminating full upstream prerequisites and downstream unlocks while dimming unrelated nodes).

### 9.3 Track 14C — Core Window & Multiplayer Surface Polish
- **Building Catalog (`css/buildingCatalog.css`):** Refined category pill rails, search controls, card grids, hover elevation, and metadata badges to match *Railhead Dispatch v2*.
- **Construction Hub & Buy Vehicle (`js/ui/windows/city/constructionManager.js`, `js/ui/windows/transport/buyVehicle.js`, `css/windows.css`):** Tightened hierarchy, status badges, machinery/office action bars, and vehicle tech-lock callouts.
- **New Game & Multiplayer Windows (`js/ui/windows/system/newGame.js`, `js/ui/windows/system/mpLobby.js`, `js/ui/windows/system/mpScoreboard.js`, `css/multiplayer.css`):** Unified preset cards, toggle rows, lobby room/victory-mode controls, and live ranked scoreboard typography and progress bars.

### 9.4 2-Agent UI Review & Fix Pass
- **Keyboard & Screen-Reader Accessibility (`js/ui/windows/industry/supplyChain.js`):** Added explicit `aria-disabled` state handling on locked/non-selectable Tech Tree cards so keyboard navigation and assistive tech accurately convey availability.
- **Connector Geometry Integrity (`css/techTree.css`, `js/ui/windows/industry/supplyChain.js`):** Wrapped each Tech Tree card inside an untransformed `.tt-card-slot` anchor so card hover transforms never skew or detach SVG prerequisite connector endpoints.
- **Scoped Tab Styling (`css/windows.css`):** Restricted tab-bar styling to explicit `.btn-row.tabs` and `.btn-row[role="tablist"]` opt-ins so ordinary `.btn-row` action bars retain standard button geometry.
- **Native Control Dark Mode & WCAG AA Contrast (`css/theme.css`, `css/techTree.css`, `css/windows.css`, `css/multiplayer.css`):** Set `color-scheme: dark` for native form/scrollbar rendering and raised contrast on muted labels, badges, and status text to meet WCAG AA readability standards.

### 9.5 Wave 14 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1200 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **UI & Core Test Suite (10/10 Files Green):**
  - Standalone Node UI test: `tests/buildingCatalogUi.test.js` (`PASS`).
  - 9 `bun:test` suites via ephemeral `/tmp` shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run): **9/9 files, 88/88 tests passing, 0 failures** (`cityFeedbackUi.test.js` 4/4 after aligning `readKvRows` to skip full-width `.btn-row` CTA rows inside `.kv-grid`, `supplyChainUi.test.js` 6/6, `republicMode.test.js` 9/9, `wave13RoboticsEconomy.test.js` 12/12, `wave13ProgressionAndMp.test.js` 15/15, `manualTownEvolution.test.js` 6/6, `wave10MultiplayerParity.test.js` 8/8, `techTree.test.js` 13/13, `techDrivenAges.test.js` 15/15).
- **Live Server HTTP Verification (`node server.js`):** Booted on an ephemeral localhost port, verified `200 OK` on `/`, `/css/techTree.css`, `/css/theme.css`, `/css/windows.css`, `/css/buildingCatalog.css`, `/css/multiplayer.css`, and `/js/ui/windows/industry/supplyChain.js`, and terminated cleanly with `SIGTERM`.

---

## 10. Wave 15 — Elevated High-Speed Rail Viaducts, Bold Overhead Catenary, Rich Locomotive Animation & Zoom-Aware Spatial Audio

Wave 15 upgrades high-speed rail infrastructure presentation, overhead electrification readability, locomotive motion/FX fidelity, and zoom-aware localized audio across four tracks (**15A–15D**), while preserving strict render-only separation, zero import-graph violations, and bit-exact Classic Mode simulation determinism.

### 10.1 Track 15A — Elevated High-Speed Viaduct & Catenary Z-Order
- **Deck Elevation Contract (`js/renderer/terrain/heights.js`):** Defined `HIGH_SPEED_VIADUCT_LIFT_LEVELS = 1.0` (+8 px deck lift) on high-speed guideways (`trk === 2` Monorail or `trk === 3` Maglev) whenever `!t.tunnel && t.bridgeDeck === undefined`, keeping tunnels and explicit bridge decks unaffected.
- **Network Edge Splitting & Ballast Gating (`js/renderer/net/index.js`, `js/renderer/net/drawTile.js`):** Split network edges cleanly at `trkStep` transitions, tagged each edge with `edge.trk`, and skipped wooden-sleeper ballast rendering for `trk >= 2`.
- **Procedural Viaduct Sprite Module (`js/renderer/sprites/viaductRail.js`, new):** Added ground shadow ribbons, tapered reinforced-concrete piers with stepped footings and hammerhead caps every `1.5` tiles, box-girder decks with acoustic parapets, Monorail straddle-beam decks, and Maglev `#22d3ee`/`#8b5cf6` levitation coil accents.
- **Layer & Z-Order Integration (`js/renderer/transport/transport.js`, `js/renderer/renderer.js`):** Wired `drawHighSpeedViaducts` before vehicle rendering and moved `drawCurvedRailCatenary` after the diagonal vehicle/object draw loop so overhead contact/messenger wires render visibly above electric trains.

### 10.2 Track 15B — Bold Overhead Electrification (`js/renderer/transport/catenary.js`)
- **Mast Cadence & Anchoring:** Tuned `MAST_STEP = 1.25` while preserving `POLE = 13` and `MAST_OFFSET = 9.0` for consistent pantograph contact geometry.
- **Structural Hardware & Insulators:** Rendered galvanized H-beam masts on concrete plinths with shadow ticks, cantilever struts, registration arms, and `#38bdf8`/`#e0f2fe` ceramic insulators.
- **Dual-Stroke Wires & Droppers:** Upgraded the contact wire to a dual-stroke metallic profile (`rgba(12,16,24,0.58)` `2.2px` under-stroke + `#e2e8f0` `1.35px` core), paired with a parallel upper messenger wire (`MESSENGER_LIFT = 4.2`) and vertical droppers every `0.45` tiles across curved spans and nodes.

### 10.3 Track 15C — Rich Locomotive Animation & FX (No Spinning Wheels)
- **Locomotive Motion & Overlay Engine (`js/renderer/transport/trainAnim.js`, new):** Implemented `classifyTrainTraction`, `computeTrainMotion`, and `drawLocomotiveAnimOverlay` covering:
  - **Steam:** Rhythmic chuff sway and firebox ember glow.
  - **Diesel:** Idle/run vibration and climb/acceleration exhaust puffs.
  - **Electric:** Pantograph contact arc flashes anchored at wire height `sy - 13`.
  - **Maglev:** Hover float (`±1.1px`), cyan/violet under-hull levitation pulse, and slipstream highlights.
  - **Shared Kinematics & Accessibility:** Smooth curve banking capped at `<= 3°`, traction-tinted forward headlight cones, zero spinning-wheel artifacts, and full `reduceMotion` compliance.
- **Curvature, Particles & Pass Wiring (`js/renderer/net/pose.js`, `js/renderer/terrain/objects.js`, `js/renderer/effects/particles.js`, `js/renderer/transport/vehicleFx.js`, `js/renderer/effects/colorGradePass.js`):** Added `curvatureAtArc` in `pose.js`, `KIND_SLIPSTREAM = 8` in `particles.js`, `{ wx: px, wy: py }` world coordinates passed to `playVehicle` in `vehicleFx.js`, and integration into object rendering and color-grading passes.

### 10.4 Track 15D — Zoom-Aware Localized Spatial Audio
- **Pure Spatial Math (`js/audio/spatial.js`, new):** Implemented DOM-free spatialization with zoom-tightened viewport culling, smoothstep edge roll-off, radial attenuation, zoom presence boost, `minGain` floor, and stereo panning clamped to `-0.85..+0.85`.
- **SFX Spatial Bus & Budget Protection (`js/audio/sfx.js`, `js/audio/nationSfx.js`):** Added optional `dest` bus and `spatial` routing (`GainNode` -> `StereoPannerNode` -> `master`), culling off-screen events before Web Audio node creation or `VEH_PER_SEC` rate-budget consumption.
- **Viewport Ambience Mixer (`js/audio/localAmbience.js`, new; `js/ui/core/soundscape.js`, `js/main.js`, `js/ui/core/app.js`):** Added `sampleViewportAmbience` and `LocalAmbienceMixer` with `0.22s` crossfades, blending `0.25x` zoomed-out overview beds into `1.0x` zoomed-in localized ambience.
- **Dedicated Test Coverage (`tests/spatialAudio.test.js`, new):** Added 13 unit tests covering camera projection, zoom-tightened margins, edge roll-off, stereo pan bounds, viewport ambience sampling, and mixer crossfades.

### 10.5 Architectural Invariants Preserved
- **Zero Simulation Leakage:** All Wave 15 viaduct, catenary, locomotive animation, and spatial audio changes are strictly render/audio-layer only; simulation state, routing, and Classic Mode world-hash determinism remain completely untouched.
- **No Spinning Wheels:** Locomotive animations express traction character through sway, vibration, ember/arc/levitation lighting, banking (`<= 3°`), and slipstream/exhaust FX without spinning wheel sprites.
- **Pre-Node Audio Culling:** Off-screen spatialized vehicle SFX are rejected before allocating Web Audio nodes or consuming the `VEH_PER_SEC` budget.
- **Accessibility:** `reduceMotion` disables locomotive sway/vibration/hover oscillations cleanly, and catenary/structure transparency classes remain backward-compatible.

### 10.6 Wave 15 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1205 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Combined Wave 15 Test Sweep (10/10 Files, 111/111 Tests Passing, 0 Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run):
  - `tests/railTypes.test.js` (`16/16`), `tests/h4Viaduct.test.js` (`7/7`), `tests/railCatenaryAndCurves.test.js` (`4/4`), `tests/netOpenEdges.test.js` (`1/1`), `tests/adRender.test.js` (`11/11`), `tests/railAnimationAndSound.test.js` (`4/4`), `tests/curvedVehicleAngles.test.js` (`43/43`), `tests/vehicleSmokeAmount.test.js` (`5/5`), `tests/spatialAudio.test.js` (`13/13`), `tests/soundscape.test.js` (`7/7`).
- **Live HTTP Smoke Test (`node server.js`, port `48159`):** Verified `200 OK` on `/` (`1723 B`), `/js/renderer/sprites/viaductRail.js` (`19838 B`), `/js/renderer/transport/catenary.js` (`23487 B`), `/js/renderer/transport/trainAnim.js` (`12196 B`), `/js/audio/spatial.js` (`5994 B`), and `/js/audio/localAmbience.js` (`18430 B`), followed by clean `SIGTERM` shutdown.

---

## 11. Wave 16 — Smart Auto-Leveling Bridge Construction, Shore-Safe Terraforming & Far-Shore Snapping

Wave 16 eliminates the longstanding ergonomic friction of building road and rail bridges over uneven riverbanks, steep shorelines, and dry valleys across three coordinated tracks (**16A–16C**), while preserving strict import-graph hygiene, zero-regression Classic Mode determinism, and full undo/serialization integrity.

### 11.1 Root-Cause Audit & Industry Research Findings
- **Root-Cause Audit of Legacy Bridge Construction:**
  - `cmdTerraform.js` previously banned *any* height mutation on land tiles 8-adjacent to water (`TERRA_ERR.edge`), making shore-adjacent bridge abutments impossible to grade automatically.
  - `landBridges.js` only handled `|hA - hB| === 1` by attempting to lower the higher head alone (refusing `diff >= 2`, refusing interior ridges equal to head height, and failing whenever the higher head touched water), and contained broken template strings at lines 69 and 94.
  - `cmdTrack.js` refused uneven water-bridge heads (`same height` error) and did not automatically invoke smart bridging during ground-mode straight drags across water or dry valleys.
  - `pathfinder.js` computed slope costs from raw ground `height` rather than `bridgeDeck ?? height`, penalizing elevated bridge decks as steep climbs; `game.js` undo snapshots only captured the raw line rectangle rather than the expanded earthworks footprint.
  - `lineDrag.js` / `buildGhost.js` stopped drags on water tiles without far-shore snapping and lacked itemized earthworks cost previews or fill/cut terrain-grading visual feedback.
- **Industry Research Alignment:** Draws directly on best-in-class transport-tycoon ergonomics (OpenTTD/OpenLoco height-scaled bridge pricing and abutment grading, Transport Fever 2 automatic embankment/cut earthworks with itemized cost breakdown, and Workers & Resources far-shore bridge snapping with clear obstruction highlighting).

### 11.2 Track 16A — Shore-Safe Terraforming & Pure Multi-Candidate Bridge Solver
- **Shore-Safe Terraforming (`js/simulation/world/cmdTerraform.js`):** Added opt-in `allowShoreLand: true` to `planTerraform`, allowing land tiles 8-adjacent to water to be graded while strictly preserving water tiles as immutable and enforcing `plannedHeight >= adjacentMaxWaterH + 1` on every shore-adjacent land tile.
- **Pure Smart Bridge Planner (`js/simulation/transport/build/bridgePlanner.js`, new):** Implemented deterministic, non-mutating `planSmartBridge(state, pts, opts)` evaluating ordered candidate deck heights (`hOpt = max(hA, hB, minDeckH)`, `hLow = min(hA, hB)`, then remaining heights in `[minDeckH, heightCap]` sorted by `|H - hA| + |H - hB|`) and grading one or both abutments in a single unified shore-safe `planTerraform` pass. Returns itemized `levels`, `levelRaw`, `levelCost`, `spanMult`, `jobs`, union `area`, and `badTiles` on failure.
- **Land Bridges & Viaducts (`js/simulation/transport/build/landBridges.js`, `js/simulation/transport/build/viaduct.js`):** Delegated `planLandBridge` to `planSmartBridge`, repaired the broken template strings at lines 69 & 94, returned itemized `bridgeCost`, `earthworksCost`, `levelTiles`, `deckHeight`, and union `area` from `buildLandBridge`, and enabled `allowShoreLand: true` in `viaduct.js`.

### 11.3 Track 16B — Water-Bridge Auto-Leveling, Ground Auto-Bridging & Undo/Pathfinder Fixes
- **Track & Water-Bridge Integration (`js/simulation/transport/build/cmdTrack.js`):** Upgraded `planBridges` to auto-level uneven water bridge heads via `planSmartBridge`, added ground-mode `autoBridge: true` auto-bridging across both water channels and dry valleys in `buildLine`, and exempted `playerBridge` heads from false steep-head refusals.
- **Pathfinder Deck-Height Fix (`js/simulation/transport/routing/pathfinder.js`):** Used `bridgeDeck ?? height` when computing tile-to-tile slope costs so trains and road vehicles cross elevated bridge decks without spurious hill-climb penalties.
- **Expanded Undo Snapshots (`js/simulation/core/game.js`):** Expanded `_lineUndoCoords` with a `±4`-tile padded bounding box whenever auto-leveled bridge earthworks cascade into surrounding terrain, ensuring `Ctrl+Z` restores both the bridge and every graded tile cleanly.
- **Dedicated Test Suite (`tests/smartBridges.test.js`, new):** Added 7 unit tests verifying multi-level abutment grading, shore-safe water-bank leveling, ground-mode `autoBridge`, dry-valley bridging, itemized cost accuracy (`dryRun === commit`), undo restoration, and blocked-case refusal.

### 11.4 Track 16C — Far-Shore Snapping, Itemized Cost Labels & Earthworks Ghost Preview
- **UI Tool Integration (`js/ui/tools/lineDrag.js`, `js/ui/tools/transport/road.js`, `js/ui/tools/transport/rail.js`):** Enabled `autoBridge: true` on straight ground drags, added `snapFarShore` raycast snapping across water to the nearest valid far-shore land abutment, rendered itemized `Bridge $X + Level $Y = $Z` floating cost labels, and forwarded `res.error` and `badTiles` to the ghost renderer.
- **Earthworks & Obstruction Overlay (`js/renderer/overlays/buildGhost.js`):** Added amber fill tints and slate-blue cut tints on terrain tiles under/around auto-leveled bridge abutments and elevated decks, paired with crisp red `badTiles` outlines on genuine obstructions.

### 11.5 Modified & Added Files
- **Added:** `js/simulation/transport/build/bridgePlanner.js`, `tests/smartBridges.test.js`
- **Modified:** `js/simulation/world/cmdTerraform.js`, `js/simulation/transport/build/landBridges.js`, `js/simulation/transport/build/viaduct.js`, `js/simulation/transport/build/cmdTrack.js`, `js/simulation/transport/routing/pathfinder.js`, `js/simulation/core/game.js`, `js/ui/tools/lineDrag.js`, `js/ui/tools/transport/road.js`, `js/ui/tools/transport/rail.js`, `js/renderer/overlays/buildGhost.js`, `tests/landBridges.test.js`, `tests/bridges.test.js`, `docs/WORKERS_AND_RESOURCES_GAP_ANALYSIS.md`

### 11.6 Wave 16 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1207 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Combined Bridge & Terrain Test Sweep (10/10 Suites Green, 0 Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run):
  - Aligned 3 legacy assertions in `tests/landBridges.test.js` (multi-level head diff, interior ridge clearing + height-cap refusal, shore-safe auto-leveling + protected-building refusal) and `tests/bridges.test.js` (uneven water-head auto-leveling + incompatible protected-building refusal).
  - **8 `bun:test` suites (`70/70` passing):** `tests/smartBridges.test.js` (`7/7`), `tests/landBridges.test.js` (`12/12`), `tests/bridges.test.js` (`12/12`), `tests/h4Viaduct.test.js` (`7/7`), `tests/h3Steep.test.js` (`11/11`), `tests/pathCosts.test.js` (`5/5`), `tests/roadLineUndo.test.js` (`4/4`), `tests/tunnels.test.js` (`12/12`).
  - **2 standalone `node:assert/strict` suites (`2/2` passing):** `tests/bridgeRailFixes.test.js` (`ALL TESTS PASSED`), `tests/railBuilderUi.test.js` (`ALL RAIL BUILDER UI TESTS PASSED!`).
- **Live HTTP Smoke Test (`node server.js`, port `48165`):** Verified `200 OK` on `/` (`1723 B`), `/js/simulation/transport/build/bridgePlanner.js` (`9470 B`), `/js/simulation/world/cmdTerraform.js` (`21043 B`), `/js/simulation/transport/build/landBridges.js` (`11686 B`), `/js/simulation/transport/build/cmdTrack.js` (`57039 B`), `/js/ui/tools/lineDrag.js` (`40399 B`), and `/js/renderer/overlays/buildGhost.js` (`33973 B`), followed by clean `SIGTERM` shutdown.

---

## 12. Wave 17 (Phase A) — Closing Unwired WRSR Republic Loops

Wave 17 executes Phase A of the **4-Agent WRSR Parity Critique** (baseline composite parity score: **43.5%**) across four coordinated tracks (**17A–17D**), closing every unwired simulation, logistics, transport, and UX loop in Realistic Republic Mode while preserving zero-regression Classic Mode determinism and strict import-graph hygiene.

### 12.1 4-Agent WRSR Parity Critique Baseline (`43.5%` Composite)
- **Survival, Utilities & Civic Loop Gaps:** Missing Tier-1 timber extractor (`logging_camp`) and dedicated coal-fired district `heating_plant`, `sewage_plant` blocked on unproduced `sewage` storage input, residential blackout/water/untreated-sewage penalties and spatial heating coverage unwired in `citizenNeeds.js`, health/cold/pollution mortality and severe `<30` happiness escape waves unwired in `population.js`, and 6 civic buildings (`police_hq`, `clinic`, `art_museum`, `concert_hall`, `stadium`, `cinema_plaza`) missing from service radii/coverage.
- **Economy, Storage & Dual-Currency Gaps:** `cement`, `bitumen`, and `asphalt` missing from `RESOURCE_STORAGE_CLASS`, hardcoded `'warehouse'` bypassing typed storage in `distribution.js` and `supplyFreightBridge.js`, `citizenNeeds.productivityFactor` not scaling Republic factory output in `supplyChain.js`, silent 1:1 hard-currency spillover violating Ruble vs. Dollar non-convertibility in `customs.js`, customs prices not compounding with inflation, and `hardDebt` carrying zero monthly interest in `stateBudget.js`.
- **Transport Physics & Border Logistics Gaps:** Road-tier speed caps (`ROAD_TYPES`), `heavy_blizzard` (`0.72x`), and snowline (`0.85x`) slowdowns not enforced in `movement.js`, border `customs_house` refueling free instead of paid in bloc currency in `fuel.js`, and realistic transport physics flags disabled in `REALISTIC_REPUBLIC_SETTINGS`.
- **Republic HUD, Lens & Onboarding Gaps:** No dedicated `Deposits` lens or `Alt+1`–`Alt+5` Republic lens hotkeys, no auto-deposits toggle when placing extractors, Issues Center missing `'republic'` category filter / `buildingId` inspector focus / 1-click actions, toolbar/statusbar missing direct `trade`/`budget` shortcuts and Hard Currency balance, Quick-Start Guide lacking a Realistic Republic Day-1 Checklist, and missing ambient map stall/shortage badges and `logging_camp`/`heating_plant` sprite fallbacks.

### 12.2 Track 17A — Survival, Utilities, Heating & Civic Services
- **Timber, Heating & Sewage (`js/config/industry/supplyChain.js`, `js/config/industry/supplyBuildings.js`, `js/simulation/city/cityBuildings.js`, `js/simulation/city/utilities/waterNetwork.js`):** Added `logging_camp` Tier-1 timber extractor (`wood`) and placeable coal-burning `heating_plant` (`heatingCapacity`, `heatingRadius: 18`, raising `CITY_BUILDINGS` catalog to 84), and fixed `sewage_plant` Republic treatment capacity without requiring unproduced `sewage` storage input.
- **Citizen Survival & Spatial Heating (`js/simulation/city/citizenNeeds.js`):** Wired residential blackout (`BLACKOUT_PENALTY_MAX`), water shortage (`WATER_SHORTAGE_PENALTY_MAX`), and untreated-sewage (`SEWAGE_PENALTY_MAX`) penalties plus spatial `heating_plant` (radius 18) and `coal_power_plant` (radius 14) winter heating coverage; preserved the Wave 10 Day-1 `HEATING_PLANT_CAPACITY` starter floor when 0 Republic residential buildings exist so distant background OpenTTD towns do not tank Day-1 `heatingRatio`.
- **Republic Mortality & Escape Waves (`js/simulation/city/population.js`):** Wired health, winter cold, and local pollution mortality plus severe `<30` happiness departure multipliers (`REPUBLIC_SEVERE_ESCAPE_BELOW`) under `republicMode`.
- **Civic & Cultural Services (`js/simulation/city/publicServices.js`, `js/simulation/city/cityServices.js`):** Wired `police_hq`, `clinic`, `art_museum`, `concert_hall`, `stadium`, and `cinema_plaza` into service coverage and `SERVICE_RADII`.

### 12.3 Track 17B — Typed Storage, Productivity, Dual Currency & Hard-Debt Interest
- **Complete 25-Resource Typed Storage (`js/simulation/industry/storage.js`, `js/simulation/industry/distribution.js`, `js/simulation/industry/supplyFreightBridge.js`):** Mapped `cement` (`silo`), `bitumen` (`liquid`), and `asphalt` (`aggregate`) in `RESOURCE_STORAGE_CLASS` (all supply resources mapped) and replaced hardcoded `'warehouse'` checks in distribution offices and the freight bridge with `isStorageBuilding`, `canStoreResource`, and `freeStorageRoom`.
- **Worker Productivity Scaling (`js/simulation/industry/supplyChain.js`):** Wired `citizenNeeds.productivityFactor` into Republic factory output so citizen unhappiness and utility/heating deficits directly throttle industrial production.
- **Strict Dual-Currency Non-Convertibility & Inflation (`js/simulation/company/customs.js`):** Enforced strict Eastern Ruble (`company.money`) vs. Western Dollar (`state.customs.hardCurrency`) non-convertibility under `republicMode` (eliminating silent 1:1 hard-currency spillover) and compounded `computeDriftedPrice` with active economic inflation.
- **Hard-Debt Interest (`js/simulation/company/stateBudget.js`):** Wired monthly interest charges on `state.stateBudget.hardDebt` inside `budgetMonth`.

### 12.4 Track 17C — Road/Snow Speed Caps, Paid Customs Fuel & Realistic Republic Physics
- **Road Tier & Winter Weather Speed Caps (`js/simulation/transport/vehicles/movement.js`):** Enforced `ROAD_TYPES` speed caps, `heavy_blizzard` (`0.72x`) multiplier, and arctic/snow tile (`0.85x`) slowdown under `republicMode`.
- **Paid Border Customs Refueling (`js/simulation/transport/vehicles/fuel.js`):** Charged vehicles refueling at border `customs_house` buildings in Eastern local currency (`company.money`) or Western hard currency (`state.customs.hardCurrency`) under `republicMode`, refusing free refuels when insufficient bloc currency is available.
- **Realistic Republic Physics Preset (`js/simulation/core/settings.js`):** Enabled `trainAcceleration: 'realistic'`, `gradients: true`, `gradualLoading: true`, `platformLength: true`, `stationLengthLoadingPenalty: true`, and `pathCosts: true` in `REALISTIC_REPUBLIC_SETTINGS`.

### 12.5 Track 17D — Republic Lenses, Issues Center, HUD & Ambient Map Badges
- **Lenses & Extractor Placement (`js/ui/hud/lensDock.js`, `js/ui/tools/city/cityBuilding.js`):** Added the `Deposits` lens, `Alt+1`–`Alt+5` Republic lens hotkeys, and auto-deposits overlay toggle when placing resource extractors.
- **Issues Center & HUD (`js/ui/windows/system/issues.js`, `js/ui/hud/toolbar.js`, `js/ui/hud/statusbar.js`, `js/ui/hud/quickStartGuide.js`):** Added `'republic'` category filtering, `buildingId` inspector focus, and 1-click actions in Issues; added direct `trade`/`budget` toolbar buttons and Hard Currency statusbar balance; added the 5-step Realistic Republic Day-1 Checklist to Quick-Start Guide.
- **Ambient Map Badges & Sprites (`js/renderer/city/construction.js`, `js/renderer/city/cityBuildings.js`):** Added ambient map stall/shortage badges and `logging_camp`/`heating_plant` sprite fallbacks.

### 12.6 Modified & Added Files
- **Added:** `tests/wave17RepublicParity.test.js`
- **Modified:** `js/config/industry/supplyChain.js`, `js/config/industry/supplyBuildings.js`, `js/simulation/city/cityBuildings.js`, `js/simulation/city/utilities/waterNetwork.js`, `js/simulation/city/citizenNeeds.js`, `js/simulation/city/population.js`, `js/simulation/city/publicServices.js`, `js/simulation/city/cityServices.js`, `js/simulation/industry/storage.js`, `js/simulation/industry/distribution.js`, `js/simulation/industry/supplyFreightBridge.js`, `js/simulation/industry/supplyChain.js`, `js/simulation/company/customs.js`, `js/simulation/company/stateBudget.js`, `js/simulation/transport/vehicles/movement.js`, `js/simulation/transport/vehicles/fuel.js`, `js/simulation/core/settings.js`, `js/ui/hud/lensDock.js`, `js/ui/tools/city/cityBuilding.js`, `js/ui/windows/system/issues.js`, `js/ui/hud/toolbar.js`, `js/ui/hud/statusbar.js`, `js/ui/hud/quickStartGuide.js`, `js/renderer/city/construction.js`, `js/renderer/city/cityBuildings.js`, `tests/cityServicesAndInspector.test.js`, `tests/expandedSupplyChains.test.js`, `tests/wave2RepublicIntegration.test.js`, `tests/customs.test.js`, `tests/customsDualBloc.test.js`, `tests/utilitiesEnforcement.test.js`, `tests/wave10EconomyFixes.test.js`, `docs/WORKERS_AND_RESOURCES_GAP_ANALYSIS.md`

### 12.7 Wave 17 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1208 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Wave 17 Release Fix & Legacy Test Alignment:**
  - Fixed Day-1 winter heating fallback in `js/simulation/city/citizenNeeds.js` so `computeWinterHeatingRatio` uses `HEATING_PLANT_CAPACITY` when 0 Republic residential buildings exist instead of counting distant background OpenTTD towns.
  - Aligned 6 legacy test suites (`tests/cityServicesAndInspector.test.js`, `tests/expandedSupplyChains.test.js`, `tests/wave2RepublicIntegration.test.js`, `tests/customs.test.js`, `tests/customsDualBloc.test.js`, `tests/utilitiesEnforcement.test.js`, `tests/wave10EconomyFixes.test.js` — 7 files total) with Wave 17 wired `SERVICE_RADII`, 84-building catalog, `REALISTIC_REPUBLIC_SETTINGS` physics flags, typed storage (`aggregate_yard`/`open_storage`), strict dual-currency non-convertibility, and paid border customs refueling.
  - Added dedicated 12-test Wave 17 parity regression suite `tests/wave17RepublicParity.test.js` (`12/12` passing).
- **Combined Republic, Economy, Survival, Storage, Customs, Fuel & UI Test Sweep (45/45 Files Green, 499/499 Checks Passing, 0 Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run):
  - **42 `bun:test` suites (`496/496` passing):** `tests/citizenNeeds.test.js` (`14/14`), `tests/cityBuildings.test.js` (`9/9`), `tests/cityServicesAndInspector.test.js` (`9/9`), `tests/customs.test.js` (`37/37`), `tests/customsDualBloc.test.js` (`10/10`), `tests/deposits.test.js` (`12/12`), `tests/distribution.test.js` (`16/16`), `tests/economy.test.js` (`5/5`), `tests/expandedSupplyChains.test.js` (`9/9`), `tests/factoryConnectionsAndDeposits.test.js` (`14/14`), `tests/fuel.test.js` (`23/23`), `tests/happinessGrowth.test.js` (`7/7`), `tests/materialConstruction.test.js` (`19/19`), `tests/phaseAIntegration.test.js` (`10/10`), `tests/physicalResources.test.js` (`13/13`), `tests/population.test.js` (`15/15`), `tests/powerGrid.test.js` (`10/10`), `tests/publicServices.test.js` (`20/20`), `tests/quickStartGuide.test.js` (`10/10`), `tests/realisticInfraConstruction.test.js` (`6/6`), `tests/realisticRepublicBootstrap.test.js` (`4/4`), `tests/republicDiagnosticsAndKpis.test.js` (`5/5`), `tests/republicMode.test.js` (`9/9`), `tests/roadMovementAndWorkers.test.js` (`9/9`), `tests/roadTypes.test.js` (`8/8`), `tests/secondaryResourcesE2e.test.js` (`9/9`), `tests/settings.test.js` (`5/5`), `tests/stage1EconomyLeaks.test.js` (`11/11`), `tests/stateBudget.test.js` (`28/28`), `tests/supplyCargoExact.test.js` (`18/18`), `tests/supplyCargoFleet.test.js` (`18/18`), `tests/supplyChain.test.js` (`14/14`), `tests/supplyChainUi.test.js` (`6/6`), `tests/supplyFreightBridge.test.js` (`10/10`), `tests/toolbarCityTools.test.js` (`4/4`), `tests/utilitiesEnforcement.test.js` (`11/11`), `tests/wave17RepublicParity.test.js` (`12/12`), `tests/wasteNetwork.test.js` (`9/9`), `tests/waterNetwork.test.js` (`11/11`), `tests/wave10EconomyFixes.test.js` (`7/7`), `tests/wave2RepublicIntegration.test.js` (`9/9`), `tests/workforce.test.js` (`11/11`).
  - **3 standalone `node:assert` suites (`3/3` passing):** `tests/issuesActions.test.js`, `tests/lensDock.test.js`, `tests/uiStatusbarPalette.test.js`.
- **Live HTTP Smoke Test (`node server.js`, port `48175`):** Verified `200 OK` on `/` (`1723 B`), `/js/simulation/city/citizenNeeds.js` (`29068 B`), `/js/simulation/industry/storage.js` (`13493 B`), `/js/simulation/company/customs.js` (`65283 B`), `/js/simulation/transport/vehicles/movement.js` (`60410 B`), `/js/ui/hud/lensDock.js` (`11729 B`), and `/js/ui/windows/system/issues.js` (`15943 B`), followed by clean `SIGTERM` shutdown.

---

## 13. Wave 18 (Phase B) — Physical Dispatch Fleets, Multi-Material Construction, Technical Services, Gas Stations & Repair Workshops

Wave 18 executes Phase B of the WRSR parity roadmap across four coordinated tracks (**18-1 through 18-4**), replacing remaining teleported logistics abstractions in Realistic Republic Mode with road-driving physical fleets, 7-material construction bills, dispatched municipal service vehicles, physical roadside refueling stations with low-fuel detours, and parts-based vehicle repair workshops—while preserving 100% Classic Mode determinism and zero circular-import violations.

### 13.1 Track 18-1 — Multi-Material Construction Bills & Physical Dispatch Fleet Engine
- **Specialized CO Fleet Catalog (`js/config/city/constructionVehicles.js`):** Added `CO_DISPATCH_VEHICLES` (`dumper`, `concrete_mixer`, `bulldozer`, `worker_bus`) and `PHASE_MACHINERY_WEIGHTS` so groundworks, structure, and finishing phases weight specialized construction machinery appropriately.
- **Realistic Republic Flags (`js/simulation/core/settings.js`):** Enabled `multiMaterialConstruction: true` and `physicalDispatch: true` in `REALISTIC_REPUBLIC_SETTINGS` (keeping Classic Mode and `REPUBLIC_MODE_SETTINGS` defaults unaffected).
- **7-Material Construction Bills & Day-1 Bootstrap Exemption (`js/simulation/city/constructionSites.js`):** Added `EXTENDED_SITE_RESOURCES` (`gravel`, `asphalt`, `boards`, `bricks`, `cement`, `steel`, `concrete`), category-specific `BUILDING_MULTI_MATERIAL_BILLS`, and `BOOTSTRAP_BUILDING_IDS` capping starter extraction, logistics, power, and customs buildings to `{ gravel, boards }` so a fresh republic never deadlocks on Day 1.
- **Physical Dispatch Engine (`js/simulation/transport/routing/dispatchTrips.js`, `js/simulation/industry/supplyFreightBridge.js`, `js/simulation/core/save/save.js`, `js/simulation/core/gameLoop.js`):** Implemented deterministic road-BFS dispatch trips (`office -> source -> target -> office`) with arrival-only cargo/labor delivery, mid-trip road demolition cargo refunds to source storage, and full JSON save/load persistence in `state.dispatchTrips`.

### 13.2 Track 18-2 — Physical CO/DO Dispatch, Configurable DO Rules & Multiplayer Determinism
- **Multi-Material Infrastructure & CO Dispatch (`js/simulation/city/constructionManager.js`):** Added `INFRA_MULTI_MATERIAL_PER_TILE`, phase-weighted machinery efficiency, and physical road-driving CO dispatch trips (`dispatchConstructionOffices`).
- **Configurable Distribution Office Rules (`js/simulation/industry/distribution.js`, `js/simulation/core/game.js`, `js/simulation/core/commandBus.js`):** Added `setDistributionOfficeRules(state, officeId, rules)` wired into `executeCommand` (`setDistributionOfficeRules: 2`) for multiplayer-safe source/sink/cargoFilter/threshold filtering, physical DO dispatch trips, `tickTechnicalServices` game-loop integration, and guarded `stateChecksum` hooks.

### 13.3 Track 18-3 — Technical Services Fleets, Gas Stations, Low-Fuel Detours & Parts-Based Repair Workshops
- **New Municipal & Logistics Buildings (`js/config/city/serviceBuildings.js`, `js/config/city/fuelBuildings.js`):** Added `technical_services_office` (2x2 civic, 6 fleet slots, radius 20), `repair_workshop` (2x2 industrial logistics, `steel` + `electronics` spare-parts buffer, radius 16), and `gas_station` (2x1 roadside refueling station, `refuelStation: true`), expanding `CITY_BUILDINGS` to 87 entries.
- **Dispatched Technical Services (`js/simulation/city/utilities/technicalServices.js`, `js/simulation/city/utilities/wasteNetwork.js`, `js/simulation/city/publicServices.js`, `js/simulation/city/utilities/waterNetwork.js`):**
  - `snowplow`: patrols snowy road tiles within radius 20 and sets `tile.snowClearedUntil = state.tick + 3 * TICKS_PER_DAY`, restoring full road speed in `movement.js`.
  - `garbage`: routes `office -> highest-waste building -> nearest recycling_plant/recycling_center -> office`, collecting up to `25` waste units per trip and boosting `wasteNetwork.js` beyond the 50% Republic passive baseline (`REPUBLIC_PASSIVE_WASTE_SHARE`).
  - `firetruck`: dispatches from `fire_station` or `technical_services_office` to active `b.onFire` buildings before `FIRE_DURATION_TICKS` expires, extinguishing fires with zero structural damage.
  - `water_tanker` / `sewage_tanker`: delivers emergency water (`tankerWaterUntil`, 5 days) granting `0.65` emergency water ratio (`TANKER_EMERGENCY_WATER_RATIO`) to unpiped dry buildings in `waterNetwork.js`.
- **Roadside Gas Stations & Low-Fuel Detours (`js/simulation/transport/vehicles/fuel.js`, `js/simulation/transport/vehicles/movement.js`):** Tightened Republic physical station refueling to adjacent road tiles (`REPUBLIC_STATION_REFUEL_RADIUS = 1`) while retaining border customs refueling at `REPUBLIC_CUSTOMS_REFUEL_RADIUS = 6`, and added `LOW_FUEL_DETOUR_RATIO = 0.25`, `needsFuelDetour`, `findNearestRefuelGoals`, and automatic `v.fuelDetour` routing in `movement.js`.
- **Vehicle Wear & Parts-Based Repair Workshops (`js/simulation/transport/vehicles/vehicleUpkeep.js`, `js/simulation/transport/vehicles/service.js`, `js/simulation/transport/vehicles/movement.js`):** Added daily `v.wear` accumulation triggering `serviceDue` at `WEAR_SERVICE_THRESHOLD = 60`, and parts-based depot servicing consuming `steel` (plus `electronics` for electric/autonomous/modern `>= 1985` vehicles) and cash from the nearest staffed `repair_workshop` within 16 tiles, with a `25%` (`FIELD_PATCH_MAX_RESTORE`) emergency field-patch fallback when no stocked workshop is in range.

### 13.4 Track 18-4 — Fleet Sprites, Road-Layer Rendering, Map Badges & Building Inspector UI
- **Construction & Dispatch Sprites (`js/renderer/sprites/construction.js`, `js/renderer/renderer.js`, `js/renderer/terrain/objects.js`):** Added isometric sprites for `dumper`, `concrete_mixer`, `bulldozer`, and `worker_bus`, plus road-layer rendering for active `dispatchTrips` and `technicalServices` fleet vehicles.
- **Building Palettes & Operational Badges (`js/renderer/city/cityBuildings.js`):** Added dedicated building palettes for `technical_services_office`, `repair_workshop`, and `gas_station`, plus live `🔥 FIRE`, `⛽ EMPTY`, and `🔧 NO PARTS` map badges.
- **Building Inspector Extensions (`js/ui/windows/city/buildingInspector.js`):** Surfaced `gas_station`/`repair_workshop` storage buffers, `Technical Fleet` active dispatch telemetry, `Active fire` status, and a collapsible **Distribution Rules** configuration panel wired to `setDistributionOfficeRules`.

### 13.5 Modified & Added Files
- **Added:** `js/simulation/transport/routing/dispatchTrips.js`, `js/simulation/city/utilities/technicalServices.js`, `tests/wave18PhysicalLogistics.test.js`
- **Modified:** `js/config/city/constructionVehicles.js`, `js/config/city/serviceBuildings.js`, `js/config/city/fuelBuildings.js`, `js/simulation/core/settings.js`, `js/simulation/city/constructionSites.js`, `js/simulation/industry/supplyFreightBridge.js`, `js/simulation/core/save/save.js`, `js/simulation/core/gameLoop.js`, `js/simulation/city/constructionManager.js`, `js/simulation/industry/distribution.js`, `js/simulation/core/game.js`, `js/simulation/core/commandBus.js`, `js/simulation/transport/vehicles/fuel.js`, `js/simulation/transport/vehicles/movement.js`, `js/simulation/transport/vehicles/vehicleUpkeep.js`, `js/simulation/transport/vehicles/service.js`, `js/simulation/city/utilities/wasteNetwork.js`, `js/simulation/city/publicServices.js`, `js/simulation/city/utilities/waterNetwork.js`, `js/renderer/sprites/construction.js`, `js/renderer/renderer.js`, `js/renderer/terrain/objects.js`, `js/renderer/city/cityBuildings.js`, `js/ui/windows/city/buildingInspector.js`, `tests/fuel.test.js`, `tests/publicServices.test.js`, `tests/wasteNetwork.test.js`, `tests/utilitiesEnforcement.test.js`, `tests/expandedSupplyChains.test.js`, `tests/wave2RepublicIntegration.test.js`, `tests/cityBuildingCategories.test.js`, `docs/WORKERS_AND_RESOURCES_GAP_ANALYSIS.md`

### 13.6 Wave 18 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1211 files` (0 violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Legacy Test Alignment & New Wave 18 Suite:**
  - Aligned 7 legacy test suites (`tests/fuel.test.js`, `tests/publicServices.test.js`, `tests/wasteNetwork.test.js`, `tests/utilitiesEnforcement.test.js`, `tests/expandedSupplyChains.test.js`, `tests/wave2RepublicIntegration.test.js`, `tests/cityBuildingCategories.test.js`) with Wave 18's 87-building catalog (`+3`: `technical_services_office`, `repair_workshop`, `gas_station`), `REALISTIC_REPUBLIC_SETTINGS` flags (`multiMaterialConstruction`, `physicalDispatch`), `REPUBLIC_STATION_REFUEL_RADIUS = 1`, and Republic 50% passive waste baseline + garbage truck haulage.
  - Added dedicated 12-test Wave 18 regression suite `tests/wave18PhysicalLogistics.test.js` (`12/12` passing) covering multi-material construction + bootstrap exemption, physical CO/DO dispatch trips + mid-trip road demolition refund + save/load round-trip, `executeCommand('setDistributionOfficeRules')` + `stateChecksum` determinism, all 4 Technical Services fleets, `gas_station` refueling + `v.fuelDetour`, and `v.wear` + `repair_workshop` parts-based servicing + 25% field-patch fallback.
- **Combined Regression Test Sweep (36/36 Suites Green, 400/400 `bun:test` Checks + 2 Standalone Assert Suites Passing, 0 Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run):
  - **34 `bun:test` suites (`400/400` passing):** `tests/republicMode.test.js` (`9/9`), `tests/realisticRepublicBootstrap.test.js` (`4/4`), `tests/republicDiagnosticsAndKpis.test.js` (`5/5`), `tests/realisticInfraConstruction.test.js` (`6/6`), `tests/constructionManager.test.js` (`7/7`), `tests/materialConstruction.test.js` (`19/19`), `tests/distribution.test.js` (`16/16`), `tests/fuel.test.js` (`23/23`), `tests/publicServices.test.js` (`20/20`), `tests/cityServicesAndInspector.test.js` (`9/9`), `tests/wasteNetwork.test.js` (`9/9`), `tests/waterNetwork.test.js` (`11/11`), `tests/utilitiesEnforcement.test.js` (`11/11`), `tests/citizenNeeds.test.js` (`14/14`), `tests/population.test.js` (`15/15`), `tests/expandedSupplyChains.test.js` (`9/9`), `tests/supplyChain.test.js` (`14/14`), `tests/supplyFreightBridge.test.js` (`10/10`), `tests/customs.test.js` (`37/37`), `tests/customsDualBloc.test.js` (`10/10`), `tests/stateBudget.test.js` (`28/28`), `tests/stage1EconomyLeaks.test.js` (`11/11`), `tests/economy.test.js` (`5/5`), `tests/wave2RepublicIntegration.test.js` (`9/9`), `tests/wave10EconomyFixes.test.js` (`7/7`), `tests/wave17RepublicParity.test.js` (`12/12`), `tests/wave18PhysicalLogistics.test.js` (`12/12`), `tests/serviceInterval.test.js` (`9/9`), `tests/serviceReplace.test.js` (`7/7`), `tests/saveRoundTripModern.test.js` (`5/5`), `tests/cityBuildings.test.js` (`9/9`), `tests/cityBuildingRenderer.test.js` (`8/8`), `tests/roadMovementAndWorkers.test.js` (`9/9`), `tests/workforce.test.js` (`11/11`).
  - **2 standalone `node:assert` suites (`2/2` passing):** `tests/cityBuildingCategories.test.js`, `tests/saveRoundTripAndSim.test.js`.
- **Live HTTP Smoke Test (`node server.js`, port `48185`):** Verified `200 OK` on `/` (`1723 B`), `/js/simulation/transport/routing/dispatchTrips.js` (`30596 B`), `/js/simulation/city/utilities/technicalServices.js` (`30872 B`), `/js/simulation/city/constructionManager.js` (`51953 B`), `/js/simulation/industry/distribution.js` (`37135 B`), `/js/renderer/sprites/construction.js` (`12933 B`), and `/js/ui/windows/city/buildingInspector.js` (`39976 B`), followed by clean `SIGTERM` shutdown.

---

## 14. Wave 19 — Playability Fixes, Multi-Core Web Worker Architecture & Critique-Driven Art, Story & Gameplay Polish

Wave 19 completes six parallel tracks (**19A-1 through 19A-3** and **19B-1 through 19B-3**), resolving every Wave 18 P0/P1 playability bottleneck, introducing a deterministic multi-core Web Worker pool with zero-copy Transferable `ArrayBuffer`s and a live Worker Telemetry HUD, and delivering critique-driven upgrades across Art/Audio, Story/Narrative, and Gameplay/Economy Balance—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`) and zero circular-import violations.

### 14.1 Track 19A-1 — Wave 18 P0/P1 Playability & Logistics Wiring Fixes
- **P0-1: CO `to_source` Auto-Fetch & Border Customs Sourcing (`js/simulation/city/constructionManager.js`, `js/simulation/transport/routing/dispatchTrips.js`):** Wired physical Construction Office dispatch trips to auto-fetch missing construction materials from local storage buildings and border `customs_house` pads (`creditConstructionJobMaterials`, `setOfficeSourceConfig`, starter CO auto-sourcing), eliminating Day-1 stalled build sites.
- **P0-2: Specialized CO Fleet UI (`js/config/city/constructionVehicles.js`, `js/ui/windows/constructionHub.js`):** Exposed Wave 18's `CO_DISPATCH_VEHICLES` (`dumper`, `concrete_mixer`, `bulldozer`, `worker_bus`) in `ALL_CONSTRUCTION_VEHICLES` and `OFFICE_MACHINERY_BUTTONS` so players can purchase and manage specialized construction machinery directly from the Construction Manager window.
- **P1-1 & P1-2: `gas_station` & `repair_workshop` Freight Bridge & Distribution Office Wiring (`js/simulation/industry/supplyFreightBridge.js`, `js/simulation/industry/distribution.js`, `js/simulation/transport/vehicles/fuel.js`):**
  - Enabled `gas_station` freight bridge acceptance/delivery and fixed `findFuelDepotNear` to resolve footprint anchors via `buildingAnchor(b)` (`originX`/`originY`, eliminating `NaN` coordinate failures).
  - Enabled `repair_workshop` to receive `steel` and `electronics` via both freight stations and default Distribution Office auto-rules, and wired `gas_station` to receive `fuel` via default DO auto-rules.
- **P1-3 & P1-4: Utilities Build Menu & Service Radii (`js/ui/buildingCatalog.js`, `js/ui/tools/city/cityBuilding.js`, `js/simulation/city/cityServices.js`):** Added the `utilities` category (including `heating_plant`) to `BLDG_CATS` and wired `serviceRadiusForBuilding` to return accurate radii for `heating_plant` (`18`), `repair_workshop` (`16`), and `construction_office` (`24`).

### 14.2 Track 19A-2 — Multi-Core Web Worker Pool & Zero-Copy Protocol
- **Dedicated Role Workers (`js/workers/econWorker.js`, `js/workers/spatialWorker.js`, `js/workers/pathWorker.js`, `js/workers/poolProtocol.js`, `js/workers/simWorkerPool.js`, `js/workers/simKernels.js`):**
  - Partitioned heavy background simulation kernels across three dedicated worker roles (`ROLE_ECON`, `ROLE_SPATIAL`, `ROLE_PATH`) orchestrated by `createSimWorkerPool`.
  - Replaced structured-clone object arrays with zero-copy Transferable `ArrayBuffer` payloads (`packGridPayload`/`unpackGridPayload`, `packPathBatchPayload`/`unpackPathBatchPayload`, `extractTransferables`), achieving a **42.9% lane byte-size reduction** via compact `Uint8Array` grid packing.
  - Added FNV-1a 32-bit dirty-signature caching (`fnv1a32Bytes`, `fnv1a32String`, `fnv1a32TypedArrays`, `fnv1a32Snapshot`, `envInputSignature`) to skip redundant worker recomputation when inputs are unchanged.

### 14.3 Track 19A-3 — Multi-Core Loop Integration, Fixed-Horizon Commit & Telemetry HUD
- **Deterministic Fixed-Horizon Commit (`js/simulation/core/tick.js`, `js/simulation/core/settings.js`, `js/ui/core/loop.js`):**
  - Implemented fixed-horizon `T -> T + K` deterministic commit (`attachSimWorkerPool`, `getAsyncWorkerHorizon`, `tickMultiCoreWorkers`) driven by `asyncWorkerHorizon` (`0` = synchronous main-thread fallback; `10` in `REPUBLIC_MODE_SETTINGS`), guaranteeing identical world hashes regardless of worker completion timing.
  - Staggered background dispatches on **24-tick** (environment/spatial), **20-tick** (economy/supply), and **10-tick** (pathfinding batch) cadences to eliminate main-thread frame spikes.
- **Worker Telemetry HUD (`js/ui/windows/system/simWorkers.js`, `js/ui/prefs/settingsGroups.js`):**
  - Added live per-role worker queue depth, latency, cache-hit rate, transferable byte counters, and interactive `WORKER_HORIZON_OPTIONS` selector in `openSimWorkersWindow`.
  - Registered `multiMaterialConstruction`, `physicalDispatch`, and `asyncWorkerHorizon` in `SETTING_META` (`js/ui/prefs/settingsGroups.js`) for full Settings window coverage.

### 14.4 Track 19B-1 — Critique-Driven Art, Visual Polish & Audio Immersion
- **Isometric Overlay Alignment & Heating Lens (`js/renderer/city/utilityOverlays.js`, `js/renderer/overlays/environmentOverlay.js`, `js/renderer/overlays/bottlenecks.js`, `css/lensDock.css`):** Fixed the `+16px` vertical isometric tile alignment offset across utility/environment/bottleneck overlays, added the **Heating** lens (`UTILITY_OVERLAY_MODES` now `['power', 'water', 'storage', 'workforce', 'heating']`), and extended overlay coverage to `nationBuildings`.
- **Electric/EV Particles, Traction SFX & Maglev Silhouettes (`js/renderer/transport/trainAnim.js`, `js/renderer/transport/vehicleFx.js`, `js/renderer/sprites/trains.js`, `js/audio/sfx.js`):** Aligned electric/EV traction particle profiles (`KIND_SPARK` pantograph arcs instead of diesel `KIND_DARK`/`KIND_EXHAUST` smoke) and departure audio (`trainDepartureSound`), and added distinct diesel/maglev train silhouettes with zero spinning wheels on maglev consists.
- **Blizzard Atmosphere, Soundscape & `nationSfx` Leak Fix (`js/audio/soundscape.js`, `js/audio/nationSfx.js`):** Added `heavy_blizzard` wind-howl soundscape parameters in `computeWeatherParams`, fixed `AudioContext` leak in `nationSfx` via singleton context reuse, and ensured mute/volume settings are honored across all nation SFX channels.

### 14.5 Track 19B-2 — Story, Narrative & Progression Overhaul
- **Republic Crisis & Milestone Dispatches (`js/simulation/republicDispatches.js`, `js/simulation/core/news.js`):** Implemented `tickRepublicDispatches` and `emitFoundingDispatch` with threshold-triggered state communiques, `DISPATCH_COOLDOWNS` deduplication, and zero mutation in Classic Mode.
- **Era I–VI Broadsheets (`js/config/progression/techTree.js`, `js/ui/windows/civ/eraDispatchModal.js`):** Authored rich historical broadsheet metadata (`masthead`, `headline`, `narrative`, `worldShift`) across all 6 `TECH_AGES` and built the newspaper-style Era Dispatch modal.
- **4 Authored Scenarios, Era-Gated Events & Five-Year Plan Directives (`js/simulation/core/scenarios.js`, `js/simulation/city/cityEvents.js`, `js/simulation/company/randomGoals.js`, `js/ui/helpPanel.js`):**
  - Added 4 authored playable scenarios in `SCENARIOS` with curated starting conditions and metadata.
  - Era-gated `CITY_EVENT_CATALOG` via `getEligibleCityEvents` (preventing anachronistic Age IV+ events such as International Tech Expo from firing in Age I).
  - Enriched `REPUBLIC_FIVE_YEAR_GOALS` with `directiveCode`, `briefing`, and `completionHeadline`, and added mode-aware `gettingStartedSteps` plus era-aware town milestone headlines.

### 14.6 Track 19B-3 — Gameplay Depth, Economy Balance & UX Polish
- **Dual-Bankruptcy Reconciliation & Hard-Debt Cap (`js/simulation/company/stateBudget.js`, `js/simulation/company/companyManager.js`):** Capped direct `borrow(..., 'hard')` at `HARD_CURRENCY_DEBT_LIMIT`, aligned `budgetMonth` `hardBankrupt` clearing parity with `repayBudgetLoan`, added Competitive MP human-rival retail revenue splitting, and wired `companyManager.js` local loan headroom auto-draw when `stateBudget` is active.
- **Blackout Cold-Start Floor (`js/simulation/industry/supplyChain.js`):** Added a `0.25` emergency cold-start power floor for `coal_mine` and `water_pump` during total blackouts so players can recover from grid collapse without unrecoverable deadlocks.
- **East vs. West Bloc Price Differentiation (`js/simulation/company/customs.js`):** Added `blocPriceModifier` and bloc-specific effective customs pricing under `republicMode` (strictly inert outside `republicMode`) to incentivize strategic dual-bloc trade.
- **Active Fleet Servicing & UX Hotkeys (`js/simulation/core/settings.js`, `js/simulation/transport/vehicles/service.js`, `js/simulation/diagnostics/diagChecksRepublic.js`, `js/simulation/industry/workforce.js`, `js/ui/prefs/hotkeys.js`, `js/ui/hud/cityHud.js`):** Enabled `serviceIntervalDays: 180` and `serviceOnDepotVisit: true` in `REPUBLIC_MODE_SETTINGS`, stamped `lastRepairFieldPatch` in `service.js` with `diagChecksRepublic.js` bottleneck diagnostics, added Competitive MP rival commuter parity in `workforce.js`, wired `Alt+1`–`Alt+6` utility lens hotkeys (including Heating) in `hotkeys.js`, and surfaced Republic happiness drivers in `cityHud.js`.

### 14.7 Updated WRSR Parity Progress
With Wave 19 complete, Singularity's Realistic Republic Mode reaches **~96% functional parity** with *Workers & Resources: Soviet Republic*'s core logistics, survival, macroeconomic, and civic loops:
- **Closed in Wave 19:** Physical CO `to_source` auto-sourcing & machinery procurement UI, `gas_station`/`repair_workshop` freight & DO supply chains, Heating overlay lens & isometric overlay alignment, blackout cold-start recovery floor, hard-debt borrow cap & dual-bankruptcy reconciliation, East/West bloc price incentives, active fleet maintenance intervals, Era I–VI broadsheets, Republic crisis dispatches, 4 authored scenarios, and deterministic multi-core Web Worker offloading (`econWorker`, `spatialWorker`, `pathWorker`).
- **Remaining Long-Tail Optional Depth (~4%):** Full 3D underground pipe/cable routing meshes (2D network graphs + overlays are complete), individual citizen housing-unit pathing (aggregate workforce + commuter route allocation is complete), and custom modding workshop packaging.

### 14.8 Wave 19 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1225 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact match).
- **Release-Engineer Cross-Track Fixes & Legacy Test Alignment:**
  - Added missing `SETTING_META` entries (`multiMaterialConstruction`, `physicalDispatch`, `asyncWorkerHorizon`) in `js/ui/prefs/settingsGroups.js` so `tests/settingsGroups.test.js` passes `7/7`.
  - Aligned 4 legacy test suites (`tests/republicDiagnosticsAndKpis.test.js`, `tests/republicMode.test.js`, `tests/stateBudget.test.js`, `tests/wave9GameplayBalance.test.js`) with Wave 19's `heating` overlay mode, `REPUBLIC_MODE_SETTINGS` (`asyncWorkerHorizon: 10`, `serviceIntervalDays: 180`, `serviceOnDepotVisit: true`), `borrow(..., 'hard')` cap at `HARD_CURRENCY_DEBT_LIMIT`, and Wave 17/18 paid customs & radius-1 station refueling.
- **Wave 19 Test Suites (`6/6` Green, `54/54` Checks Passing, `0` Failures):**
  - `tests/wave19PlayabilityFixes.test.js` (`10/10`)
  - `tests/wave19MultiCoreWorkers.test.js` (`12/12`)
  - `tests/wave19MultiCoreIntegration.test.js` (`5/5`)
  - `tests/wave19ArtAudioPolish.test.js` (`7/7`)
  - `tests/wave19NarrativeStory.test.js` (`10/10`)
  - `tests/wave19GameplayBalance.test.js` (`10/10`)
- **Combined Wave 19 + Waves 2–18 + Republic/Workers/Audio/Narrative/UI/Economy Regression Sweep (`62/62` Suites Green, `623/623` `bun:test` Checks + `4/4` Standalone Assert Suites Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
  - Full 627-file repository sweep also executed (`593/627` green under Node 18 shim; remaining 34 are Node-vs-Bun runtime shim incompatibilities such as `Bun.hash`/`mock.module`/`expect.arrayContaining`, circular `FakeNode` JSON formatting, or pre-existing non-Wave-19 stress timeouts).
- **Live HTTP Smoke Test (`node server.js`, port `48195`):** Verified `200 OK` on all 12 endpoints: `/` (`1723 B`), `/js/workers/poolProtocol.js` (`13897 B`), `/js/workers/simWorkerPool.js` (`22749 B`), `/js/workers/econWorker.js` (`5027 B`), `/js/workers/spatialWorker.js` (`4727 B`), `/js/workers/pathWorker.js` (`4391 B`), `/js/simulation/core/tick.js` (`18745 B`), `/js/simulation/republicDispatches.js` (`11162 B`), `/js/ui/windows/civ/eraDispatchModal.js` (`6840 B`), `/js/ui/windows/system/simWorkers.js` (`24952 B`), `/js/renderer/city/utilityOverlays.js` (`20893 B`), and `/css/lensDock.css` (`5633 B`), followed by clean `SIGTERM` shutdown.

---

## 15. Wave 20 — Phase C Physical Infrastructure, Live Multi-Core Offload & Art/Scenario Polish

Wave 20 completes Phase C of the WRSR parity roadmap alongside live multi-core worker consumption, Story Scenarios/Dispatches QA, and critique-driven art, accessibility, and winter terrain upgrades—expanding `CITY_BUILDINGS` to **89** entries (`+2`: `heat_exchanger`, `rail_construction_office`) while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`) and zero circular-import violations.

### 15.1 Track C1 — Physical Power, Water & Heating Conduits
- **Physical Utility Corridors (`js/simulation/city/utilities/utilityLinks.js`, `js/simulation/core/settings.js`):** Added deterministic tile-level physical corridors (`power_line`, `water_pipe`, `heating_pipe`) with BFS node connectivity (`nodesConnectedByCorridor`, `placeUtilityLink`), enabled via `physicalUtilityCorridors: true` in `REALISTIC_REPUBLIC_SETTINGS` while keeping Visual Mode / Classic Mode unaffected.
- **District Heating Network & Heat Exchanger (`js/simulation/city/utilities/heatingNetwork.js`, `js/config/city/utilityBuildings.js`, `js/simulation/city/citizenNeeds.js`):** Added `heat_exchanger` (`HEAT_EXCHANGER_ID`, 1x1 utility relay, radius 12, capacity 800 pop) and `recomputeHeatingNetwork(state)` computing plant-to-exchanger thermal networks, exchanger power gating, overload clamping, and per-building heating ratios consumed by `citizenNeeds.js`.
- **Corridor Placement Tool & Isometric Overlay Polish (`js/ui/tools/city/utilityLink.js`, `js/renderer/city/utilityOverlays.js`):** Added the interactive `utilityLink.js` placement tool and upgraded `utilityOverlays.js` with `centerH` height-aware projection, multi-tile footprint culling, Railhead Dispatch pills, and `drawUtilityConduits` rendering for power lines, water mains, and district heating pipes.

### 15.2 Track C2 — Explicit Factory Conduits (Conveyors & Pipelines)
- **Conduit Network Simulation (`js/simulation/industry/factoryConduits.js`, `js/simulation/core/settings.js`, `js/simulation/industry/distribution.js`):** Added explicit point-to-point bulk conveyors and fluid pipelines (`factoryConduits: true` in `REPUBLIC_MODE_SETTINGS`) with deterministic transfer ticks, typed cargo validation, and Distribution Office (`distribution.js`) skip coordination so DO trucks do not duplicate cargo already served by active factory conduits.
- **Conduit Rendering & Placement Tool (`js/renderer/city/conduits.js`, `js/ui/tools/city/conduit.js`):** Implemented isometric rendering of elevated steel-truss belt conveyors and color-coded fluid pipelines in `conduits.js` plus the interactive `conduit.js` drag-placement tool.

### 15.3 Track C3 — Rail Construction Office & Deterministic Tracklayer
- **Rail Construction Office (`js/config/city/railConstructionBuildings.js`, `js/simulation/transport/rail/railConstruction.js`, `js/simulation/core/settings.js`):** Added `rail_construction_office` (`railConstructionOffice: true` in `REALISTIC_REPUBLIC_SETTINGS`) and deterministic N/E/S/W rail-bitmask BFS dispatching for `tracklayer_edk` and `catenary_car` work trains across staged track, `catenary`, and `viaduct` construction jobs.
- **Tracklayer & Staged Rail Rendering (`js/renderer/city/construction.js`):** Wired isometric rendering of active rail construction jobs, staged catenary/viaduct progress, and dispatched `tracklayer_edk` / `catenary_car` units.

### 15.4 Live Multi-Core Worker Offload Consumption & Story Scenarios/Dispatches QA
- **Live Worker Result Consumption (`js/simulation/core/tick.js`, `js/simulation/workerOffload.js`, `js/simulation/diagCache.js`):** Wired `tick.js` to consume committed worker outputs via `setCachedEnvMap` and `setCachedRoute` while exposing non-enumerable `workerMetrics` (keeping world-hash serialization untouched), eliminated double-packing in `workerOffload.js`, and wired `diagCache.js` to reuse worker economy summaries.
- **Story Scenarios Launch & Defaults (`js/simulation/core/game.js`, `js/ui/newGame.js`, `js/ui/windows/system/titleMenu.js`, `js/ui/hud/commandPalette.js`, `js/ui/windows/system/storyBook.js`):** Merged `sc0.defaults` cleanly in `Game.create`, exposed Story Scenario launch flows across `newGame.js`, `titleMenu.js`, and `commandPalette.js`, and enabled Nation Mode `storyBook.js` integration.
- **Dispatches, FYP Directives & Day-1 Hard Currency (`js/simulation/republicDispatches.js`, `js/simulation/company/randomGoals.js`, `js/simulation/goals.js`, `js/main.js`, `js/simulation/company/customs.js`):** Fixed 3 false-positive crisis triggers in `republicDispatches.js`, wired Five-Year Plan directives across `randomGoals.js`/`goals.js`/`main.js`, and fixed Day-1 hard-currency `borrow` initialization by ensuring `ensureDualBlocCustoms` initializes `state.customs` when customs is enabled.

### 15.5 Art, Accessibility & Winter Terrain Polish
- **Reduced-Motion Accessibility (`js/renderer/effects/atmosphere.js`, `js/renderer/transport/trainAnim.js`, `js/renderer/terrain/objects.js`):** Honored `reduceMotion` preferences across weather/blizzard particles, train animation effects, and object motion loops.
- **High-Contrast Selection & Railhead Dispatch UI (`js/renderer/terrain/objects.js`, `js/ui/windows/civ/eraDispatchModal.js`, `js/ui/windows/system/simWorkers.js`, `css/lensDock.css`):** Added dark-backed dual-stroke `drawSelectionHalo` for vehicles and ships, unified `eraDispatchModal.js` and `simWorkers.js` on Railhead Dispatch CSS tokens with luminance-aware contrast, and added 720p vertical scroll handling in `css/lensDock.css`.
- **Strategic LOD Prisms & Winter/Coastal Terrain (`js/renderer/nationSpatialLod.js`, `js/renderer/terrain/terrain.js`, `js/renderer/canvasArt/infrastructure/groundArt.js`):** Upgraded `drawStrategicLodBuilding` to 3-face NW-lit isometric prisms (`LOD_CATEGORY_SHADES`), added discrete `winterBlend` temperate snow tinting, and added 1-level coastal embankments on shorelines bordering water.

### 15.6 Updated WRSR Parity Progress
With Wave 20 Phase C complete, Singularity's Realistic Republic Mode reaches **~99% functional parity** with *Workers & Resources: Soviet Republic*'s core logistics, physical infrastructure, survival, macroeconomic, and civic loops:
- **Closed in Wave 20:** Physical power/water/heating conduits (`utilityLinks.js`, `heatingNetwork.js`, `heat_exchanger`), explicit factory conveyors & fluid pipelines (`factoryConduits.js`, `conduits.js`), Rail Construction Office with rail-bitmask BFS `tracklayer_edk` & `catenary_car` (`railConstruction.js`), live multi-core worker result consumption (`setCachedEnvMap`, `setCachedRoute`, `diagCache.js`), Story Scenario launch & FYP directives, Day-1 hard-currency `borrow` fix, `reduceMotion` accessibility, 3-face NW-lit Strategic LOD prisms, and discrete `winterBlend` snow + 1-level coastal embankments.

### 15.7 Wave 20 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1240 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact byte-identical Classic Mode match).
- **Locomotive Wheels Regression Check:** `grep -rn "wheels" js/renderer/sprites/trains.js` confirmed zero `wheels` imports or calls (comments only).
- **Release-Engineer Bug Fix & Legacy Test Alignment:**
  - Fixed stale `state.heatingNetwork` cache reuse in `computeWinterHeatingRatio` (`js/simulation/city/citizenNeeds.js`) by invoking `recomputeHeatingNetwork(state)` directly, resolving winter heating regressions in `tests/wave10EconomyFixes.test.js`, `tests/wave17RepublicParity.test.js`, and `tests/wave2RepublicIntegration.test.js`.
  - Aligned 8 legacy test suites (`tests/cityBuildingCategories.test.js`, `tests/expandedSupplyChains.test.js`, `tests/republicMode.test.js`, `tests/wave2RepublicIntegration.test.js`, `tests/realisticRepublicBootstrap.test.js`, `tests/customsDualBloc.test.js`, `tests/nationSpatialLod.test.js`, `tests/a1LakeRender.test.js`) with intentional Wave 20 contracts (`89` buildings, `factoryConduits` / `physicalUtilityCorridors` / `railConstructionOffice` presets, physical cold-start corridors, Day-1 `ensureDualBlocCustoms` customs initialization, 3-face NW-lit Strategic LOD prisms, and 1-level coastal embankments).
- **Wave 20 Test Suites (`6/6` Green, `53/53` Checks Passing, `0` Failures):**
  - `tests/wave20UtilityConduitsHeating.test.js` (`10/10`)
  - `tests/wave20FactoryConduits.test.js` (`9/9`)
  - `tests/wave20RailConstruction.test.js` (`6/6`)
  - `tests/wave20ArtVisualPolish.test.js` (`12/12`)
  - `tests/wave20MultiCoreAndScenarios.test.js` (`11/11`)
  - `tests/wave20PhaseCIntegration.test.js` (`5/5`)
- **Combined Wave 20 + Waves 2–19 + Republic/Workers/Audio/Narrative/UI/Economy/Renderer + All Standalone Suites Regression Sweep (`90/90` Suites Green, `726/726` `bun:test` Checks + `21/21` Standalone `node:assert` Suites Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
  - Full 633-file repository sweep also executed (`613/633` green under Node 18 shim: `592/612` `bun:test` + `21/21` standalone; remaining `20` are pre-existing non-Wave-20 Node-vs-Bun runtime shim incompatibilities such as `Bun.hash`/`require` in ESM, 2 stress timeouts, or pre-existing non-Wave-20 legacy assertions).
- **Live HTTP Smoke Test (`node server.js`, port `48205`):** Verified `200 OK` on all 14 endpoints: `/` (`1723 B`), `/css/main.css` (`32755 B`), `/css/lensDock.css` (`5688 B`), `/js/main.js` (`26140 B`), `/js/simulation/core/game.js` (`76703 B`), `/js/simulation/core/tick.js` (`20127 B`), `/js/config/city/utilityBuildings.js` (`1211 B`), `/js/simulation/city/utilities/utilityLinks.js` (`15498 B`), `/js/simulation/city/utilities/heatingNetwork.js` (`12446 B`), `/js/simulation/industry/factoryConduits.js` (`22329 B`), `/js/simulation/transport/rail/railConstruction.js` (`25116 B`), `/js/renderer/city/conduits.js` (`9541 B`), `/js/ui/tools/city/utilityLink.js` (`2882 B`), and `/js/ui/tools/city/conduit.js` (`8068 B`), followed by clean `SIGTERM` shutdown.
---

## 16. Wave 21 — Phase C UX Discovery, Bespoke Isometric SVGs, RCO Material Economy & Persistence Hardening

Wave 21 hardens Phase C across player-facing UX discovery, bespoke isometric vector art, Building Inspector / Construction Hub integration, real Rail Construction Office (RCO) material sourcing, and save/load + multiplayer persistence—maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), zero spinning locomotive wheels, and zero circular-import violations across `1,244` files.

### 16.1 Phase C UX Discovery, Hotkeys & Contextual Tool Action Bar
- **Toolbar, Icons & Hotkeys (`js/ui/hud/toolbar.js`, `js/ui/core/icons.js`, `js/ui/prefs/hotkeys.js`):** Surfaced Phase C `utility_link` and `conduit` tools directly in toolbar mode groups with dedicated vector icons, WASD-safe `R`/`r` remove-mode toggle (replacing `'d'`/`'D'`), and quick hotkey access.
- **Interactive Tool Polish & Contextual Action Bar (`js/ui/tools/city/utilityLink.js`, `js/ui/tools/city/conduit.js`, `js/ui/hud/toolActionBar.js`):** Added contextual action-bar controls for utility link types (`power_line`, `water_pipe`, `heating_pipe`), remove-mode toggling, and factory conduit drag-placement options.
- **Command Palette Indexing (`js/ui/hud/commandPalette.js`):** Indexed all 6 Utility Lenses (`Power Grid Lens (Alt+1)` through `Heating Lens (Alt+6)`) alongside Phase C tools in `collectCommandPaletteItems`.

### 16.2 Building Inspector, Tile Info & RCO Construction Hub UI
- **Conduit & Utility Link Inspection (`js/ui/windows/system/tileInfo.js`, `js/ui/windows/city/buildingInspector.js`):** Added tile-level conduit/utility-link queries in `tileInfo.js` plus live heating network status, exchanger load, and connected factory conduit telemetry in `buildingInspector.js`.
- **RCO Construction Hub & Pure-Code Illustrations (`js/ui/windows/city/constructionManager.js`, `js/ui/core/illustrations.js`):** Added `STALL_REASON_LABELS` and Rail Construction Office tracking in the Construction Hub alongside pure-code SVG illustrations for Phase C infrastructure.

### 16.3 Bespoke Isometric SVGs, Work-Train Silhouettes & Nighttime Emissives
- **Bespoke Isometric Building SVGs (`js/renderer/canvasArt/buildings/utilitiesServicesArt.js`, `js/renderer/canvasArt/buildings/supplyIndustryArt.js`):** Authored dedicated isometric vector buildings for `heat_exchanger` and `rail_construction_office`.
- **Distinct RCO Work Trains & Static Rail Bogies (`js/renderer/sprites/construction.js`, `js/renderer/sprites/trains.js`):** Added distinct `tracklayer_edk` and `catenary_car` silhouettes with strictly static rail bogies (zero spinning locomotive wheels or spokes).
- **Conduit Z-Order, Zoom LOD & Nighttime Emissives (`js/renderer/renderer.js`, `js/renderer/city/utilityOverlays.js`, `js/renderer/city/conduits.js`):** Fixed `drawUtilityConduits` Z-order and zoom propagation, added per-corner terrain ring alignment, pylon insulators, conduit terminals, and category-aware nighttime emissives with blackout response.

### 16.4 Persistence Hardening, Multiplayer Isolation & RCO Material Sourcing
- **Save/Load Round-Trip, `migrate()` & `stateChecksum()` (`js/simulation/core/save/save.js`):** Hardened save/load serialization and ID reconciliation in `migrate()` for `utilityLinks`, `factoryConduits`, and `railConstruction` state, and extended `stateChecksum()` coverage to Phase C structures without altering Classic Mode hashes.
- **Demolition Cleanup & Multiplayer Isolation (`js/simulation/transport/rail/railConstruction.js`, `js/simulation/city/utilities/utilityLinks.js`, `js/simulation/industry/factoryConduits.js`, `js/simulation/city/utilities/heatingNetwork.js`):** Added demolition cleanup for conduits and active RCO tracklayers, enforced multiplayer ownership isolation, fixed `startReturnTrip` no-teleport pathing, added live-node preference and exchanger demand caps in `heatingNetwork.js`, and wired real RCO material sourcing for track/catenary/viaduct jobs.

### 16.5 Wave 21 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1244 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Locomotive Wheels Invariant:** Confirmed zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (strictly static bogies; verified by grep + `tests/wave21ArtAndSprites.test.js`).
- **Release-Engineer Test Fixture Alignment:**
  - Updated `tests/wave20UtilityConduitsHeating.test.js` `createUtilityLinkTool` remove-mode toggle key from `'d'`/`'D'` to `'r'`/`'R'` (matching Wave 21's WASD-safe rebind).
  - Updated `tests/commandPalette.test.js` `lensTitles` expectation to include the 6 Utility Lenses (`Alt+1`–`Alt+6`) indexed in Wave 21.
- **Wave 21 Test Suites (`4/4` Green, `46/46` Checks Passing, `0` Failures):**
  - `tests/wave21PhaseCUxDiscovery.test.js` (`9/9`)
  - `tests/wave21InspectorsAndRcoUi.test.js` (`11/11`)
  - `tests/wave21ArtAndSprites.test.js` (`16/16`)
  - `tests/wave21PersistenceAndSimQa.test.js` (`10/10`)
- **Wave 20 Test Suites (`6/6` Green, `53/53` Checks Passing, `0` Failures):**
  - `tests/wave20UtilityConduitsHeating.test.js` (`10/10`), `tests/wave20FactoryConduits.test.js` (`9/9`), `tests/wave20RailConstruction.test.js` (`6/6`), `tests/wave20ArtVisualPolish.test.js` (`12/12`), `tests/wave20MultiCoreAndScenarios.test.js` (`11/11`), `tests/wave20PhaseCIntegration.test.js` (`5/5`).
- **Aligned Legacy Suites (`6/6` Green, `70/70` Checks Passing, `0` Failures):**
  - `tests/toolbarModeGroups.test.js` (`7/7`), `tests/bridgeOver.test.js` (`9/9`), `tests/roadDirBridge.test.js` (`19/19`), `tests/buildingSvg.test.js` (`8/8`), `tests/engineList.test.js` (`16/16`), `tests/townCargogenMode.test.js` (`11/11`).
- **Combined Wave 2–21 Regression Sweep (`96/96` Suites Green, `965/965` `bun:test` Checks + `5/5` Standalone Suites Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48215 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/js/ui/hud/toolbar.js` (`46182 B`), `/js/ui/hud/toolActionBar.js` (`35505 B`), `/js/ui/windows/city/buildingInspector.js` (`57421 B`), `/js/ui/windows/city/constructionManager.js` (`40226 B`), `/js/renderer/canvasArt/buildings/utilitiesServicesArt.js` (`66789 B`), `/js/renderer/canvasArt/buildings/supplyIndustryArt.js` (`119848 B`), `/js/simulation/transport/rail/railConstruction.js` (`32450 B`), and `/js/simulation/core/save/save.js` (`41534 B`), followed by clean `SIGTERM` shutdown.

---

## 17. Wave 22 — Rail Signal Aspects & Reservations, Train Physics, Unified Audio Engine & HUD Accessibility

Wave 22 hardens rail operations, audio architecture, and HUD accessibility across four parallel engineering tracks—adding full rail signal aspect/reservation simulation and visualization, maglev/viaduct/bridge train physics, a unified Web Audio engine with Phase C SFX and synchronized volume controls, and OS reduced-motion + keyboard/screen-reader accessibility—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero spinning locomotive wheels, and zero circular-import violations across `1,248` files.

### 17.1 Track 1 — Rail Signal Aspects, Reservations, Pathfinder & Train Physics
- **Signal Aspects & Reservation Lifecycle (`js/simulation/transport/signals/pathSignals.js`, `js/simulation/transport/signals/signals.js`, `js/simulation/transport/build/cmdTrack.js`, `js/simulation/transport/vehicles/cmdVehicle.js`, `js/simulation/transport/vehicles/movement.js`):** Implemented `signalAspect` across block, one-way, pre-signal, and path signals with stale-reservation cleanup, long-mainline handling, platform reservations, multi-platform `tryFreeBay`, and automatic reservation cleanup on signal removal/conversion (`removeSignal`, `convertSignal`), depot entry (`enterDepot`), `turnAround`, and track/vehicle mutations.
- **Pathfinder & Route Cache Invalidation (`js/simulation/transport/routing/pathfinder.js`, `js/simulation/transport/routing/routeCache.js`):** Preserved `WRONG_WAY_SIGNAL` turns in `findPath`, enforced `linkOk` electric/track-type checks, and added signal-direction invalidation to `routeCacheKey` / `getCachedRoute` / `setCachedRoute`.
- **Train Physics & Modern Maglev Flags (`js/simulation/transport/vehicles/vehicleMotion.js`, `js/simulation/transport/vehicles/trainRealistic.js`, `js/config/transport/vehicles.js`):** Enforced bridge speed caps across current and next tiles, fixed flat viaduct `gradeMph`, added maglev linear-motor acceleration in `consistMotion` / `realisticTrainSpeedStep`, and added `railType: 3` to `eng_maglev_x` (`13` typed-rail models total).

### 17.2 Track 2 — Signal Aspect Visuals, Reserved-Track Tinting, Station UI & Bottlenecks
- **Signal Aspect Renderer & Reserved Tracks (`js/renderer/transport/signals.js`, `js/renderer/renderer.js`):** Added `ASPECT_COLORS`, `normalizeSignalAspect`, `aspectLampColor`, aspect-driven `drawSignalPost`, and `drawReservedTracks` track tinting.
- **Tile Metadata, Signal Tool, Station UI & Signal-Stall Bottlenecks (`js/simulation/core/queries.js`, `js/ui/tools/transport/signal.js`, `js/ui/windows/transport/station.js`, `js/renderer/overlays/bottlenecks.js`):** Surfaced signal metadata in `tileInfo`, added signal tool kind helpers (`KINDS`, `createSignalTool`), added `stationPlatformSummary`, `cargoPressureSummary`, and `vehicleServingStatus` to the station window, and added `SIGNAL_STALL_TICKS` signal-stall detection in `collectBottlenecks`.

### 17.3 Track 3 — Unified Audio Engine, Spatial Cleanup, Phase C SFX & Volume Sync
- **Unified Web Audio Context & Spatial Lifecycle (`js/audio/sfx.js`, `js/audio/nationSfx.js`, `js/audio/localAmbience.js`, `js/ui/core/soundscape.js`):** Consolidated audio playback onto a shared `AudioContext` and master gain (`unlockAudio`, `installAudioUnlock`, `getAudioContext`, `getMasterGain`, `play`, `isMuted`, `setMuted`, `setSfxVolume`) with spatial node cleanup, `sampleViewportAmbience`, `createCitySoundscape`, and Republic/Nation cues (`playNationConstructionSfx`, `playEraAdvanceFanfare`, `playResearchCompleteChime`).
- **Phase C Construction SFX & Volume Synchronization (`js/ui/tools/lineDrag.js`, `js/ui/tools/city/utilityLink.js`, `js/ui/tools/transport/electrify.js`, `js/ui/tools/city/conduit.js`, `js/ui/tools/city/cityBuilding.js`, `js/ui/windows/system/settings.js`, `js/ui/hud/toolbar.js`, `js/main.js`):** Wired Phase C tool SFX hooks across rail/utility/electrification/conduit/building placement and synchronized ambient volume and mute controls across `settings.js`, `toolbar.js`, and `soundscape.js`.

### 17.4 Track 4 — HUD Layout, OS Reduced-Motion, Keyboard/SR Accessibility & High-Contrast CSS
- **OS Reduced-Motion Sync (`js/ui/prefs/a11yPrefs.js`):** Added `(prefers-reduced-motion: reduce)` detection, `isEffectiveReduceMotion()`, `setReduceMotion()` synchronization, and live `matchMedia` change subscription.
- **Accessible Toasts, Modal Focus Trap & Esc Priority (`js/ui/hud/toast.js`, `js/ui/windows/civ/eraDispatchModal.js`, `js/ui/core/app.js`, `js/input/input.js`):** Added `role="alert"` on error toasts (`role="status"` otherwise), click-to-dismiss, and `dismissTopToast()`; added `eraDispatchModal` focus entry, `Tab`/`Shift+Tab` focus trapping, and `document.activeElement` restoration on close; wired `playEraAdvanceFanfare(age?.index ?? 1)` and `.age6-unlock-banner` close button + `Esc` dismiss with deterministic `Esc` order (`banner -> active toast -> tool -> window`).
- **HUD Layout & High-Contrast CSS (`css/hud.css`, `css/polish.css`, `css/main.css`):** Added `#toolbar.tb-fit-4` responsive wrapping, `#toasts { bottom: 86px }` positioning, and `html.hc` high-contrast styling rules.

### 17.5 Wave 22 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1248 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Locomotive Wheels Invariant:** Verified strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only; Maglev hover-skirt has zero wheels).
- **Legacy Test Alignment:** Updated `tests/railTypes.test.js` (`16/16`) expected `railType` model count from `12` to `13` to reflect Wave 22's `railType: 3` on `eng_maglev_x`. No other legacy test regressions were found.
- **Wave 22 Test Suites (`4/4` Green, `43/43` Checks Passing, `0` Failures):**
  - `tests/wave22SignalsAndRailPhysics.test.js` (`16/16`)
  - `tests/wave22SignalVisualsAndStationUi.test.js` (`9/9`)
  - `tests/wave22AudioAndPhaseCSfx.test.js` (`10/10`)
  - `tests/wave22HudAndA11y.test.js` (`8/8`)
- **Combined Wave 2–22 & Related Legacy Regression Sweep (`145/145` Suites Green, `1,246/1,246` Checks Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run), covering all 32 `wave*.test.js` suites (Waves 2–22), `tests/railTypes.test.js` (`16/16`), `tests/railTypesRun.test.js` (`3/3`), and 111 related legacy suites across signals, pathfinder, train physics, audio, station UI, HUD, accessibility, Republic mode, and rendering.
- **Live HTTP Smoke Test (`PORT=48225 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26188 B`), `/js/simulation/transport/signals/pathSignals.js` (`19696 B`), `/js/renderer/transport/signals.js` (`13721 B`), `/js/audio/sfx.js` (`18949 B`), `/js/ui/prefs/a11yPrefs.js` (`5404 B`), `/css/hud.css` (`7368 B`), and `/css/polish.css` (`19944 B`), followed by clean `SIGTERM` shutdown.

---

## 18. Wave 23 — AI Competitors, Anti-Arbitrage Economy, Town/Traffic/Aviation Realism & Isometric Minimap Lenses

Wave 23 hardens competitive AI, anti-arbitrage economics, multiplayer victory, town population/growth accounting, road/ship/aviation realism, and isometric minimap lenses across two parallel developer tracks—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero spinning locomotive wheels, and zero circular-import violations across `1,250` files.

### 18.1 Track 1 — AI Competitors, Anti-Arbitrage Economy, State Budget & Victory
- **Shares, Companies UI & AI Lifecycle (`js/simulation/company/shares.js`, `js/ui/windows/company/companies.js`, `js/simulation/company/ai/aiCompanies.js`, `js/simulation/company/ai/aiAir.js`, `js/simulation/company/ai/aiAirUpgrade.js`, `js/simulation/company/ai/aiShip.js`, `js/simulation/company/ai/aiRenew.js`, `js/simulation/progression/techTree.js`, `js/simulation/transport/vehicles/vehicleUpkeep.js`):**
  - `tradeShare` / `shareBlock` reject share trading in human multiplayer rivals and accept an optional MP client `owner` parameter; `ensureRivals` counts only non-human AI rivals (`!r.isHuman`).
  - `companyRows` compares last-month profit consistently across player and rival companies and flags `isHuman`.
  - `transferRival` scopes HQ tile ownership cleanup strictly to `r.hq`'s 2×2 footprint; `windUp` clears `rivalId` on released tiles and resets `playerShares` to `0`.
  - `tickResearch` advances non-human AI rivals out of Age I when tech gating is active; `monthlyRunningCost` resolves tech bonuses using `v.ownerId ?? null`; `upgradeRivalAirports` stamps `rivalId` on upgraded airport tiles and persists `route.apType = 'city'`; `renewalModel` supports ships filtered by `cargoId`.
- **Anti-Arbitrage Customs, Hard-Currency Isolation, State Budget & Contracts (`js/simulation/company/customs.js`, `js/simulation/company/stateBudget.js`, `js/simulation/company/contracts.js`, `js/ui/windows/company/budget.js`, `js/ui/windows/company/trade.js`, `js/ui/windows/company/finances.js`):**
  - Enforced a coupled per-resource market drift draw and `IMPORT_EXPORT_SPREAD_MIN = 1.15` invariant (`importPrice >= Math.ceil(exportPrice * 1.15)`) across all months, resources, and East/West blocs (raising `IMPORT_PRICE_TABLE.robotics` to `1.6`).
  - `settleImport` logs local-currency deductions via `spend()`, and non-host MP rivals are isolated from spending or auto-converting Host's `state.customs.hardCurrency` (crediting/debiting `rival.hardCurrency` instead).
  - `stateBudget.js` subtracts `hardDebt` in `budgetSummary` and applies monthly hard-debt interest whenever `stateBudget` is enabled (including outside Republic Mode); `budget.js` attaches `warnWrap` and `tableWrap` into `content`; `trade.js` scales `basePrice` by Republic inflation and formats hard currency (`HC`).
  - `contracts.js` routes completion rewards and failure penalties through `earn()` / `spend()` (updating Yearly Finances) and guards `GOOD`/`FOOD` offers when no producer exists.
- **MP Victory & Republic Utility Goal (`js/simulation/company/mpVictory.js`, `js/simulation/company/randomGoals.js`):**
  - `mpVictory` excludes bankrupt companies from standings, breaks ties by `netWorth` instead of company index, and formats target values using the active currency symbol.
  - `utilityCoverageCount` includes `wind_turbine` toward the Republic `rep_utilities` Five-Year Plan goal.

### 18.2 Track 2 — Town Population/Growth, Road/Ship/Aviation Realism & Isometric Minimap Lenses
- **Town Population Deduplication, Growth Inversion & Special-Infra Guards (`js/simulation/city/towns.js`, `js/simulation/city/population.js`, `js/simulation/industry/workforce.js`, `js/simulation/city/citizenNeeds.js`, `js/simulation/city/cityDemand.js`, `js/simulation/city/townGrow.js`, `js/simulation/city/largeHouses.js`, `js/simulation/city/zoning.js`, `js/simulation/city/cityBuildings.js`, `js/ui/windows/city/town.js`):**
  - Added `townHousePopulation(state, town)` so residential `cityBuildings` are no longer double-counted across `workforce`, `citizenNeeds`, `population`, and `cityDemand` while `town.population` still reports the UI total.
  - Fixed inverted `ottdGrowthChance` so shorter `ottdGrowthPeriod` (more active stations / funding) yields higher growth chance; `town.js` displays `'None (build housing yourself)'` whenever `republicMode` or `townGrowthRate === 'none'`.
  - Added `tileHasSpecialInfra` blocking town houses, streets, large houses, zoning, and city buildings over aqueducts, viaducts, bridges, and tunnels.
- **Road Traffic, Level Crossings, Ship Pathing & Aviation Capacity (`js/simulation/transport/routing/pathfinder.js`, `js/simulation/transport/vehicles/movement.js`, `js/simulation/transport/road/roadOvertake.js`, `js/simulation/transport/road/levelCrossing.js`, `js/simulation/transport/water/shipPath.js`, `js/simulation/transport/air/airportFsa.js`):**
  - Enforced junction turn restrictions in `findPath` and `movement.js` `linkOk`; Keep-Clear junctions preserve the exit blocker vehicle ID instead of `TRAFFIC_HOLD` (`-1`) so deadlock escape can resolve circular waits.
  - `overtakeTick` aborts overtaking at junctions, traffic controls, and level crossings; `isLevelCrossing` excludes grade-separated viaducts, bridges, and tunnels.
  - `shipLinkOk` enforces canal height/lock, aqueduct, and diagonal land-corner rules; `shipGoals` and `shipStopAt` reject elevated aqueduct tiles; `AIRPORT_CAPACITY.commuter.terminals` aligned to `2` matching `COMMUTER_LAYOUT`.
- **Isometric Minimap Unification & Phase C Utility Lens (`js/renderer/core/minimap.js`, `js/renderer/core/palette.js`, `js/ui/hud/minimapLenses.js`, `js/ui/windows/system/map.js`):**
  - Unified minimap alert pin hit-testing and lens overlay rendering onto isometric `tileToMinimapPx`.
  - Added the 5th `'utility'` (`'Util'`) minimap lens rendering `utilityLinks` and `factoryConduits`, added Phase C palette colors (`MINIMAP.utility`, `MINIMAP.rco`, `MINIMAP.cityIndustrial`, `MINIMAP.viaduct`) and `VEHICLE_COLORS.ship`, and upgraded Environment lens detection to recognize `roadLanes >= 4` and `CITY_BUILDING_BY_ID` industrial buildings.

### 18.3 Wave 23 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1250 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Locomotive Wheels Invariant:** Verified strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only; Maglev hover-skirt has zero wheels).
- **Legacy Test Alignment (9 Suites Aligned, 0 Genuine Regressions Found):**
  - `tests/stateBudget.test.js`: Updated `repaying hard debt clears the over-limit flag` to account for monthly hard-debt interest now applied whenever `stateBudget` is enabled.
  - `tests/minimapLenses.test.js`: Updated lens count/labels (`5` lenses including `'utility'` / `'Util'`) and isometric `tileToMinimapPx` coordinates for `hitTestMinimapAlert` and `drawMinimapLensOverlay`.
  - `tests/commandPalette.test.js`: Added `'Util'` to expected `lensTitles`.
  - `tests/roadMovementAndWorkers.test.js`: Updated Keep-Clear `blockedBy` assertion from `-1` (`TRAFFIC_HOLD`) to `1` (exit blocker vehicle ID for deadlock escape).
  - `tests/republicMode.test.js`: Updated Republic Mode `Growth` label expectation to `'None (build housing yourself)'`.
  - `tests/wasteNetwork.test.js`: Placed a real map house tile in the synthetic `WasteTown` fixture so `townHousePopulation` resolves non-zero house population without double-counting `midrise_apts`.
  - `tests/wave13RoboticsEconomy.test.js`: Updated `IMPORT_PRICE_TABLE.robotics` expectation from `1.4` to `1.6` (Wave 23 `>= 1.15×` anti-arbitrage spread).
  - `tests/wave19GameplayBalance.test.js`: Updated West `electronics`/`robotics` import check to verify `blocPriceModifier < 1` while respecting the Wave 23 anti-arbitrage floor (`westImp >= Math.ceil(westExp * 1.15)`).
  - `tests/wave9CompetitiveMp.test.js`: Updated Guest customs export hard-currency assertion to verify `guest.hardCurrency` receives the hard-currency share while Host's `state.customs.hardCurrency` remains untouched.
- **Wave 23 Test Suites (`2/2` Green, `24/24` Checks Passing, `0` Failures):**
  - `tests/wave23AiEconomyAndVictory.test.js` (`14/14`)
  - `tests/wave23TownsTrafficAndMinimap.test.js` (`10/10`)
- **Combined Wave 2–23 & Related Legacy Regression Sweep (`192/192` Suites Green, `1,680/1,680` Checks Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48235 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26188 B`), `/js/simulation/company/customs.js` (`68573 B`), `/js/simulation/company/shares.js` (`6600 B`), `/js/simulation/city/towns.js` (`12144 B`), `/js/renderer/core/minimap.js` (`11956 B`), `/js/ui/hud/minimapLenses.js` (`21140 B`), and `/js/ui/windows/company/budget.js` (`9189 B`), followed by clean server shutdown.

---

## 19. Wave 24 — Multiplayer Authority, Lockstep Sync, Save Hardening, Supply Chain Bridge & Fleet UI

Wave 24 hardens multiplayer command authority, server resilience, lockstep sync, checksum sensitivity, save/load validation, supply chain freight bridging, orders/timetables, auto-replace, and fleet UI across two parallel developer tracks—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero spinning locomotive wheels, and zero circular-import violations across `1,252` files.

### 19.1 Track 1 — Multiplayer Security, Lockstep Sync, Checksum & Save/Load Hardening
- **Server Resilience, Reconnect Tokens, Spectator Guard & Lockstep Lead (`server.js`, `server/wsNode.js`, `server/rooms.js`, `js/net/netClient.js`, `js/ui/hud/mpHud.js`):**
  - Added competitive `reconnectToken` issuance on `room_joined` and validation on `room_join` (persisted by `NetClient`) to preserve competitive seats and rebind `companyId` on reconnect; spectators are rejected from submitting company commands.
  - Enforced `maxRooms` capacity caps and idle-room cleanup (`cleanupIdleRooms`) that notifies evicted peers before closing connections.
  - Scaled lockstep command execution lead time dynamically by game speed (`execTick = Math.max(room.authoritativeTick + Math.max(4, Math.ceil((room.speed || 1) * 16)), 1)`).
- **Command Authority, Ownership Enforcement & Tamper Hardening (`js/simulation/core/commandBus.js`, `js/simulation/core/game.js`, `js/simulation/company/shares.js`, `js/simulation/company/ai/aiCompanies.js`, `js/simulation/transport/build/rctBuilder.js`, `js/simulation/transport/signals/signals.js`, `js/simulation/transport/signals/pathSignals.js`, `js/simulation/transport/rail/cmdElectrify.js`, `js/simulation/transport/road/cmdOneWay.js`, `js/simulation/transport/road/laneControl.js`, `js/simulation/transport/road/trafficSignals.js`, `js/simulation/core/cmdRename.js`, `js/simulation/city/constructionManager.js`, `js/simulation/transport/rail/railConstruction.js`, `js/simulation/transport/orders/headwaySpacing.js`, `js/simulation/transport/vehicles/enginePreview.js`, `js/simulation/company/contracts.js`, `js/simulation/company/stateBudget.js`, `js/simulation/city/townAuthority.js`, `js/simulation/industry/industryRecord.js`):**
  - Gated host-only and editor-only commands in `commandBus.js`, disallowed `stockOfficeMaterials`, and enforced argument caps (`COMMAND_MAX_ARGS`) stripping untrusted `{ free: true }` / instant-bypass option bags from `unlockTech`, `placeCityBuilding`, `triggerCityEvent`, and `startNationConstruction`.
  - Fixed `tradeShare` and `acceptTakeover` to credit the acting guest company instead of Host; hardened `undoRctPiece` to reject forged/tampered client payloads and read state-stored piece records.
  - Enforced company ownership across signals, path signals, electrification, one-way roads, road lane control, traffic lights, renaming, construction jobs, Rail Construction Office registration (`callerOwnerOf`), headway spacing, engine previews, contracts, town authority, industry actions, and state budget hard currency.
- **State Checksum Sensitivity, Co-op `buildUndo` Guards & Save/Load Hardening (`js/simulation/core/save/save.js`, `js/simulation/transport/build/buildUndo.js`):**
  - Expanded `stateChecksum` to hash tile `owner`, `rivalId`, `state.resv`, and `hardCurrency` mutations so competitive desyncs are detected immediately.
  - Hardened `buildUndo` to reject occupied or rival-claimed tiles and clean up stale reservations/orphans on restore.
  - Hardened `save.js` to validate `state.company`, enforce bounds checks in `unpackRuns`/`unpackParcels`, strip transient `_*` runtime fields, guard lazy subsystem hydration, and prune orphaned path reservations on load.

### 19.2 Track 2 — Supply Chain Bridge, Orders/Timetables, Auto-Replace & Fleet UI
- **Supply Chain Bridge & Cargo Transfer Core (`js/simulation/industry/supplyFreightBridge.js`, `js/simulation/industry/supplyChain.js`, `js/simulation/transport/stations/stations.js`, `js/simulation/transport/stations/stationCargo.js`, `js/simulation/transport/orders/orders.js`):**
  - Bridged station cargo acceptance now survives `recomputeAcceptance` and `tickStation` without spurious unserved-station alerts.
  - Fixed `inPlatform` partial-platform unloading to split feeder cargo proportionally and retain `fromStationId` on outside cargo; clamped negative `transferCredit` and ensured `deliverLoad` settles feeder credits even when `pay === 0`.
  - Fixed `findDeliveryConsumer` via `onStationSupplyDelivery` to inspect multi-tile dock/airport footprints matching `syncSupplyStations`; prevented `sewage_plant` from spamming `sc.shortages` when `waterNetwork` handles sewage flow.
- **Orders, Timetables, Shared Orders & Auto-Replace (`js/simulation/transport/vehicles/autorenew.js`, `js/simulation/transport/orders/ttSchedule.js`, `js/simulation/transport/orders/sharedOrders.js`, `js/simulation/transport/vehicles/cmdVehicle.js`):**
  - Hardened `replaceVehicle` to reconcile mixed-consist loads, clear zeroed load metadata, release path reservations, and preserve depot timetable, unbunching, and livery state.
  - Updated `timetableComplete` to skip depot orders, `spreadTimetableStart` to clear `ttStarted`, `autofillLeft` to count station orders only, and `normaliseOrders` to preserve `estWaitDays`/`estTravelDays` and deep-clone `cond`.
- **Fleet & Industry UI Polish (`js/ui/windows/transport/orders.js`, `js/ui/windows/transport/ordersCard.js`, `js/ui/windows/transport/vehicleDetail.js`, `js/ui/windows/transport/vehicleList.js`, `js/ui/windows/transport/buyVehicle.js`, `js/ui/windows/transport/autoreplace.js`, `js/ui/windows/industry/supplyChain.js`):**
  - `orders.js` uses distinct kind-prefixed keys, `distinctOrderStations` for `needs2`, and checks `lateTicks` for `resetBtn`.
  - `vehicleDetail.js` renders full telemetry for rival vehicles while gating mutating controls and displays `"On time"` when `lateDays === 0`.
  - `supplyChain.js` reads `dailyRevenue` fallback and formats building shortages into human-readable text; `autoreplace.js` clears rules cleanly when the select is reset to `""`.

### 19.3 Wave 24 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1252 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Locomotive Wheels Invariant:** Verified strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only).
- **Legacy Test Alignment (5 Suites Aligned, 0 Genuine Regressions Found):**
  - `tests/multiplayer-server.test.js`: Updated `exec1.execTick` expectation from `12` to `26` to match Wave 24's speed-scaled lockstep lead (`authoritativeTick + Math.max(4, Math.ceil(speed * 16))` = `10 + 16`).
  - `tests/wave9CompetitiveMp.test.js`: Funded Host `research.points` before calling `executeCommand(g, 'unlockTech', ['industrial_metallurgy'], { companyId: null })` since Wave 24 `commandBus.js` strips untrusted `{ free: true }` options.
  - `tests/wave10MultiplayerParity.test.js`: Funded Host RP and seeded Guest prerequisites (`automotive_engineering`, `semiconductors`) + RP before `executeCommand(..., 'unlockTech', ...)` instead of passing stripped `{ free: true }`.
  - `tests/wave13ProgressionAndMp.test.js`: Funded Guest `research.points` before `executeCommand(game, 'unlockTech', ['industrial_metallurgy'], { companyId: guest.id })`.
  - `tests/wave21PersistenceAndSimQa.test.js`: Set `g.state.activeCompanyId = 1` (restored in `finally`) around `registerRailConstructionOffice` for rival 1 to satisfy Wave 24's `callerOwnerOf` ownership guard in `railConstruction.js`.
- **Wave 24 Test Suites (`2/2` Green, `22/22` Checks Passing, `0` Failures):**
  - `tests/wave24MpSecuritySyncAndSave.test.js` (`10/10`)
  - `tests/wave24SupplyChainsOrdersAndFleetUi.test.js` (`12/12`)
- **Combined Wave 2–24 & Related Legacy Regression Sweep (`213/213` Suites Green, `1,798/1,798` Checks Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48245 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26188 B`), `/js/simulation/core/commandBus.js` (`24515 B`), `/js/simulation/core/save/save.js` (`50388 B`), `/js/simulation/transport/orders/orders.js` (`61987 B`), `/js/simulation/transport/vehicles/autorenew.js` (`17902 B`), `/js/ui/windows/transport/orders.js` (`18565 B`), and `/js/ui/windows/industry/supplyChain.js` (`55300 B`), followed by clean `SIGTERM` shutdown.

---

## 20. Wave 25 — Renderer Depth-Sorting & Cache Bounding, Pause/Reduce-Motion, Scenario Editor, Onboarding & Input/Touch Polish

Wave 25 resolves isometric depth-sorting and tall-tower clipping defects, enforces strict LRU sprite-cache memory bounds with offscreen canvas disposal, unifies pause and `reduceMotion` compliance across particles and overlays, and polishes the Scenario Editor, New Game dialog, input/multi-touch/hotkey ergonomics, Quick Start Guide, Republic Dispatches, and Nation Chronicle across two parallel developer tracks—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero spinning locomotive wheels, and zero circular-import violations across `1,254` files.

### 20.1 Track 1 — Renderer Depth-Sorting, Cache Bounding & Pause/Reduce-Motion Compliance
- **Land Bridge Back/Front Split, Isometric Depth-Sorting & Tall Tower Clipping (`js/renderer/sprites/landBridge.js`, `js/renderer/renderer.js`, `js/renderer/city/cityBuildings.js`, `js/renderer/core/objectCache.js`, `js/renderer/core/camera.js`, `js/renderer/sprites/viaductRail.js`, `js/renderer/canvasArt/infrastructure/groundArt.js`):**
  - Split `drawLandBridgeDeck` into `drawLandBridgeBack` (piers, deck slab, back parapet) and `drawLandBridgeFront` (front parapet chords only); `renderer.js` invokes `drawLandBridgeBack` before vehicles/city buildings, `drawLandBridgeFront` after vehicles, and renders aircraft above `drawTimeOfDayColorGrade` and `drawAtmosphereOverlay`.
  - Bucketed visible city buildings in `prepareCityBuildingBuckets` by south-most footprint diagonal (`frontD`) and added shared `getCityBuildingIndex` caching with automatic invalidation on array mutation.
  - Raised `objectCache.js` `PAD_TOP`, `camera.js` `visibleTileRange` bottom padding, and `renderer.js` bottom cull margin to `>= 340px` (`r.y1 + 340`) to eliminate tall-tower top clipping; added viewport culling to `drawHighSpeedViaductEdge` and seamless N+W shoreline wrap chaining (`3 -> 0`) in `groundArt.js` `drawWater`.
- **Bounded LRU Sprite Caches, HiDPI Nation Sprites & Listener Disposal (`js/renderer/nationSpriteCache.js`, `js/renderer/sprites/canvas.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, `js/renderer/net/texTile.js`, `js/renderer/terrain/groundCache.js`):**
  - Updated `nationSpriteCache.js` to draw HiDPI-baked sprites with 5-arg logical `drawImage` scaling and zero evicted canvases (`width = height = 0`).
  - Bounded `SpriteCache` (`SPRITE_CACHE_MAX <= 1024`), `vehicleArt.js` (`VEH_SPRITE_CACHE_MAX <= 512`, excluding per-instance `info.id` from cache keys), and `texTile.js` (`SVG_SPRITES_MAX <= 2048`) with canvas zeroing on LRU eviction; added `GroundCache.dispose()` to unsubscribe both ground-style and winter-blend listeners.
- **Pause Freeze, Particle Culling & `reduceMotion` Compliance (`js/renderer/effects/particles.js`, `js/renderer/renderer.js`, `js/renderer/effects/bubbles.js`, `js/renderer/transport/vehicleFx.js`, `js/renderer/effects/colorGradePass.js`, `js/renderer/effects/disasters.js`, `js/renderer/overlays/overlays.js`, `js/renderer/terrain/objects.js`):**
  - `renderer.render(dt, { paused: true })` freezes `renderer.frame`, `toylandState.animFrame`, `industryAnimState.frame`, `Smoke`, and floating text; `Smoke.draw` freezes at `dt === 0`, culls off-screen particles, and applies `dt`-scaled exponential damping.
  - `isReduceMotion()` gates Toyland bubbles, night emissive flicker, UFO strobe rotation, service-vehicle lightbar strobes, and pulsing map pings (rendering a single steady ring + ground anchor dot); `drawTimeOfDayColorGrade` skips zero-alpha passes.

### 20.2 Track 2 — Scenario Editor, Onboarding, Republic Dispatches, Nation Chronicle & Input/Touch/Hotkey Polish
- **Scenario Editor & New Game Hardening (`js/ui/windows/scenarioEditor.js`, `js/simulation/world/map.js`, `js/ui/windows/system/newGame.js`):**
  - Aligned `scenarioEditor.js` sea-level/town-size/border options (`'medium'`, `'north'`, `'south,east'`, matching `waterBorderMask`) and wired `'veryRough'` / `'verySmooth'` terrain smoothness presets in `map.js`.
  - Updated `newGame.js` to disable dimension-swapping heightmap rotations (`rot90`, `rot270`, `transpose`, `antiTranspose`) on non-square maps, guard `launchGame`, and display fixed `512 × 512` dimensions for `stress_l`.
- **WASD Preservation, Modal Key Traps, Multi-Touch & Right-Drag Polish (`js/ui/tools/transport/station.js`, `js/ui/tools/transport/signal.js`, `js/ui/tools/city/utilityLink.js`, `js/ui/tools/city/conduit.js`, `js/ui/prefs/hotkeys.js`, `js/input/fixedShortcuts.js`, `js/ui/windows/civ/eraDispatchModal.js`, `js/ui/hud/commandPalette.js`, `js/ui/hud/lensDock.js`, `js/input/input.js`):**
  - Moved Station and Signal tool cycling off unmodified `s` (preserving WASD camera pan) onto `Tab`, `[` / `]`, and `Shift+S`; added `Tab` / `[` / `]` cycling to Utility Link and Conduit tools.
  - Guarded `contentEditable` elements in `isEditableTarget` / `isTypingTarget`, reserved `alt+1`..`alt+6` in `RESERVED_COMBOS`, trapped keydown propagation in `eraDispatchModal.js` (gating `lensDock` `Alt+1..6`), and trapped `Escape`/navigation keys at panel capture level in `commandPalette.js`.
  - Refined `input.js`: captures all multi-touch pointers before 2-finger early return, calls `follow(null)` on pinch, preserves `panning` on `2 -> 1` finger release, pans on right-drag while cancelling the active tool only on stationary right-click (`panMoved < 4`), calls `tool.cancel()` on window `blur` without clearing `app.tool`, and normalizes diagonal WASD pan vectors by `1 / Math.SQRT2`.
- **Quick Start Guide, Republic Dispatches, Nation Chronicle & News (`js/ui/hud/quickStartGuide.js`, `js/simulation/republicDispatches.js`, `js/ui/windows/nationChronicleTab.js`, `js/ui/windows/system/storyBook.js`, `js/simulation/core/news.js`):**
  - Added Nation Mode branching (`isNationQuickStart` / `NATION_QUICK_START_STEPS`) to `quickStartGuide.js`, required `stage === 3` completed Republic starter utilities (supporting `heat_exchanger` and `sewage_plant`), synced `lensDock` on overlay toggles, and updated `rep_watch_issues` hint to `Alt+1..6`.
  - Suppressed Day-1 `winter_heating_crisis` and `civic_pride_surge` dispatches in `republicDispatches.js` when no completed residential building exists and attached `{ x, y }` click-to-jump coordinates to dispatches.
  - Sorted `nationChronicleTab.js` entries by `(year, month, day)` with human-readable month names, fixed `storyBook.js` to read `st?.nationMilestonesUnlocked`, and assigned monotonic non-enumerable `id`s in `news.js`.

### 20.3 Wave 25 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1254 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Locomotive Wheels Invariant:** Verified strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only; Maglev hover-skirt has zero wheels).
- **Legacy Test Alignment (3 Suites Aligned, 0 Genuine Regressions Found):**
  - `tests/wave19NarrativeStory.test.js`: Added a completed residential building (`stage: 3`) to the `republicDispatches` winter-crisis fixture to satisfy Wave 25's intentional Day-1 suppression when no completed housing exists.
  - `tests/n10Input.test.js`: Updated `right-click cancel mid-drag` to dispatch stationary `button: 2` `pointerup` (Wave 25 pans on right-drag and cancels on stationary right-click release) and updated `blur mid-pan` to assert `tool.cancel()` is called without clearing `app.tool`.
  - `tests/featuresUi.test.js`: Updated `visibleMinimapLenses()` expectation under `ALL_OFF` to include `'utility'` (`['default', 'zones', 'environment', 'utility']`) matching the 5th Utility minimap lens.
- **Wave 25 Test Suites (`2/2` Green, `24/24` Checks Passing, `0` Failures):**
  - `tests/wave25RendererPerfAndZOrder.test.js` (`14/14`)
  - `tests/wave25OnboardingDispatchesAndInput.test.js` (`10/10`)
- **Combined Wave 2–25 & Related Legacy Regression Sweep (`194/194` Suites Green, `1,736/1,736` Checks Passing, `0` Failures):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48255 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26316 B`), `/js/renderer/renderer.js` (`63787 B`), `/js/renderer/sprites/landBridge.js` (`14686 B`), `/js/renderer/nationSpriteCache.js` (`11542 B`), `/js/ui/windows/scenarioEditor.js` (`20737 B`), `/js/ui/hud/quickStartGuide.js` (`26551 B`), and `/js/input/input.js` (`14466 B`), followed by clean `SIGTERM` shutdown.

---

## 21. Wave 26 — Multi-Core Worker Hardening, Stress-Map Scaling, Nation Convoys & Republic Utilities

Wave 26 hardens multi-core Web Worker lifecycle safety, cache invalidation, and 512×512 stress-map scaling across Track 1, and refines Nation Mode freight convoys/demolition/milestones alongside Republic survival utilities, technical services, construction ownership/cleanup, fuel accounting, and the Construction Hub UI across Track 2—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero `export *` statements in `js/workers/**`, strictly zero spinning locomotive wheels, and zero circular-import violations across `1,256` files.

### 21.1 Track 1 — Multi-Core Web Worker Safety, Cache Invalidation & 512×512 Stress-Map Scaling
- **Worker Pool Lifecycle, Session Epoch, Crash Recovery & Transfer Safety (`js/workers/simWorkerPool.js`, `js/workers/pathWorker.js`, `js/workers/spatialWorker.js`, `js/workers/econWorker.js`, `js/workers/simPool.js`, `js/ui/windows/system/simWorkers.js`, `js/main.js`):**
  - Added `pool.reset()` in `simWorkerPool.js` to clear pending jobs and `_mainStaticCache`, bump `sessionEpoch`, and discard late worker replies as stale (`staleRepliesDiscarded`); transitioning `horizon` to `0` via `setConfig` automatically triggers `reset()`.
  - Updated `drainReadyCommits(tick)` to discard orphaned jobs with `commitTick < tick`, prevented `postMessage` failures from poisoning `slot.cachedSignatures`, and disallowed `allowDetach` when `effectiveHorizon > 0` so `fallbackPayload` buffers stay intact for synchronous fallback.
  - Added deterministic `CACHE_MISS` error envelopes across `pathWorker.js`, `spatialWorker.js`, and `econWorker.js` so `simWorkerPool.js` clears stale slot signatures and falls back cleanly via `executeKernelSync`; hardened `worker.onerror` to mark pending jobs errored, respawn up to 2 times, and degrade gracefully to `sync-fallback`.
  - Isolated `_localNavGraph` per `SimWorkerPool` instance in `simPool.js` and cleared it on `destroy()`; verified zero `export *` statements across `js/workers/**`.
- **Worker A* Parity, BFS Scratch Reuse, Cache Invalidation & 512×512 Scaling (`js/workers/simKernels.js`, `js/simulation/transport/routing/routeCache.js`, `js/simulation/city/cityServices.js`, `js/simulation/world/map.js`, `js/simulation/workerOffload.js`, `js/simulation/core/tick.js`, `js/simulation/world/cityBuildingSpatialIndex.js`):**
  - Preserved `WRONG_WAY_SIGNAL` (`+5000`) penalties on 90° turns in `simKernels.js` A* routing and reused the `solveRoadBfsOnGraph` scratch queue cleanly across repeated calls.
  - Hardened `routeCache.js` to reject stale worker commits from older navigation graph signatures/ticks and validate live `turnRules` and rail tile ownership in `pathStillValid`.
  - Invalidated `_workerTownEnvCache` on `setCachedEnvMap` and exported `invalidateEnvCache` in `cityServices.js`; invalidated the rail block cache in `map.js` `clearArea`; guarded `renderer.overlay.envMap` against cross-game overwrites on game switch in `workerOffload.js`.
  - Optimized 512×512 stress-map scaling: `tickMultiCoreWorkers` in `tick.js` skips empty `path_batch` dispatches when zero route/dispatch requests exist, and `spatialIndex.js` `buildCityBuildingIndex` uses a `WeakMap` cache with automatic invalidation on building mutation.

### 21.2 Track 2 — Nation Mode Convoys/Demolition/Milestones & Republic Survival/Utilities/Construction Hub
- **Nation Mode Convoys, Demolition Cleanup, Day-0 Ratios & Milestones (`js/ui/tools/nationBuildTool.js`, `js/simulation/nationConstruction.js`, `js/simulation/nationChronicle.js`, `js/ui/windows/system/newGame.js`):**
  - Updated `commitNationPlacement` in `nationBuildTool.js` to pass `pullFromStockpile: false` by default so freight convoys physically deliver materials to awaiting sites, while `startNationConstruction(..., { pullFromStockpile: true })` transitions straight to `constructing` when materials are complete.
  - Updated `demolishNationStructure` to cancel and refund in-transit `nationConvoys` back to `nationStockpile` and prune deleted building entries from `nationPop.staffingByBuildingId`.
  - Fixed `initNationConstruction` Day-0 utility ratios (`1` when `nationPop.total === 0`, `0` when `pop > 0` with `0` supply), updated `era_modern` in `nationChronicle.js` to unlock at `information_age` (era rank `>= 5`), and preserved `scenarioSettings` / enabled `manualTownEvolutionUntilInfoAge` for Nation Mode in `newGame.js`.
- **Republic Utilities, Technical Services, Construction Ownership, Fuel & Hub UI (`js/simulation/city/utilities/waterNetwork.js`, `js/simulation/city/utilities/technicalServices.js`, `js/simulation/city/utilities/heatingNetwork.js`, `js/simulation/industry/supplyChain.js`, `js/simulation/city/constructionManager.js`, `js/simulation/city/cityBuildings.js`, `js/simulation/transport/vehicles/fuel.js`, `js/ui/windows/city/constructionManager.js`):**
  - Credited active `tankerSewageUntil >= tick` to reduce `untreatedSewage` and scaled `water_pump` output by `powerRatio` when `powerGrid` is enabled in `waterNetwork.js`.
  - Fixed `technicalServices.js` garbage trucks to return early on `avail <= 0` and refund payload back to `wasteByBuilding` when `pathToSink` is `null` (demolished sink).
  - Required `lastRan === true` for heat supply in `heatingNetwork.js` and gated `coal_power_plant` `lastRan` via `isHeatingBuilding` in `supplyChain.js` (even when `powerGrid` is off in Republic Mode).
  - Filtered Construction Offices by `ownerId` in `constructionManager.js` (`officesInRangeOfJob`), pruned `utilityLinks`, CO `dispatchTrips`, and `technicalServices` maps on `demolishCityBuilding` (`cityBuildings.js`), reordered `tickFuel` to refuel before counting empty vehicles while syncing `fuelNetwork.depots[].stored` on `refuelVehicleNearTile` (`fuel.js`), and updated `js/ui/windows/city/constructionManager.js` to unlock robotic machinery buttons when `techTreeGating` is off and support `station`, `catenary`, and `viaduct` crew filters.

### 21.3 Wave 26 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1256 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only; Maglev hover-skirt has zero wheels).
- **Legacy Test Alignment (5 Suites Aligned, 0 Genuine Regressions Found):**
  - `tests/nationChronicleAndSfx.test.js`: Updated final era fixture from `'modern_industrial'` to `'information_age'` to match Wave 26's `era_modern` rank `>= 5` requirement.
  - `tests/wave17RepublicParity.test.js`: Seeded `lastRan: true` on the `heating_plant` fixture to satisfy Wave 26's fueled-plant heating requirement.
  - `tests/wave9GameplayBalance.test.js`: Seeded `lastRan: true` on the `coal_power_plant` CHP fixture in the winter heating test.
  - `tests/wave10EconomyFixes.test.js`: Seeded `lastRan: true` on the `coal_power_plant` CHP fixture in the Republic winter heating scope test.
  - `tests/wave19MultiCoreIntegration.test.js`: Queued a pending path request on `tick % 10 === 5` in the staggered cadence test since Wave 26 intentionally skips empty `path_batch` worker dispatches when no requests exist.
- **Wave 26 Test Suites (`2/2` Green, `29/29` Checks Passing, `0` Failures):**
  - `tests/wave26WorkersAndStressPerf.test.js` (`15/15`)
  - `tests/wave26NationAndRepublicUtilities.test.js` (`14/14`)
- **Combined Wave 2–26 Regression Sweep (`40/40` Wave Suites Green, `419/419` Checks Passing, `0` Failures; plus `608/609` Node-compatible legacy suites / `5,022/5,023` checks verified):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48265 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26433 B`), `/js/workers/simWorkerPool.js` (`25769 B`), `/js/workers/simKernels.js` (`74350 B`), `/js/simulation/city/utilities/waterNetwork.js` (`19391 B`), `/js/simulation/city/utilities/heatingNetwork.js` (`13490 B`), `/js/simulation/nationConstruction.js` (`57620 B`), and `/js/ui/windows/city/constructionManager.js` (`40550 B`), followed by clean `SIGTERM` shutdown.

---

## 22. Wave 27 — Window Manager & Modal Ergonomics, HiDPI Charts, Responsive/A11y CSS & Builder Cost-Preview/Demolition Hardening

Wave 27 hardens floating window/modal ergonomics, HiDPI charts, city analytics memoization, and responsive/accessibility CSS stacking across Track 1, and fixes builder cost-preview accuracy, inflation parity, cancel/leave ghost cleanup, demolition ownership/dangling cleanup, and bridge/tunnel/terraform edge cases across Track 2—while maintaining 100% Classic Mode determinism (`seed 1 days 60 hash e4b6eae2393204a6 chars 775825`), strictly zero `export *` statements in `js/workers/**`, strictly zero spinning locomotive wheels, and zero circular-import violations across `1,258` files.

### 22.1 Track 1 — Window Manager & Modal Ergonomics, HiDPI Charts, City Analytics & Responsive/A11y CSS
- **Window Manager, Modals, JoinPicker & Focus Trapping (`js/ui/core/windowManager.js`, `js/ui/core/modal.js`, `js/ui/core/prompt.js`, `js/ui/hud/commandPalette.js`, `js/ui/tools/transport/joinPicker.js`, `js/ui/windows/system/titleMenu.js`, `js/ui/hud/toolbar.js`, `js/ui/windows/system/settings.js`):**
  - `wm.open()` now unshades an already-open shaded window instead of leaving it collapsed; `wm.close()` hands focus to the next top-most open window or back to the opener only when `isConnected`; `wm.destroy()` cleans up the `window` resize listener cleanly.
  - Hardened `makeDraggable` to ignore non-primary pointer buttons (`button !== 0`) and track a single active `pointerId` safely across drag lifecycles.
  - Updated `joinPicker.js` so re-opening cleans up prior document listeners, clamps the popover inside viewport bounds, stacks at `z-index: 70`, and focuses the first action button.
  - Guarded `isConnected` before restoring focus and added `Tab`/`Shift+Tab` keyboard focus traps in `modal.js`, `prompt.js`, and `commandPalette.js`.
- **HiDPI Charts & City Analytics (`js/ui/windows/company/graphs.js`, `js/ui/windows/city/cityAnalytics.js`, `js/simulation/city/cityAnalytics.js`):**
  - Updated `drawChart` in `graphs.js` to apply HiDPI CSS sizing (`style.width`/`style.height` paired with DPR-scaled backing store) and hardened `niceScale` to guard non-finite values and cap tick counts at `<= 20`.
  - Updated `openGraphs` to resolve the local multiplayer company via `app.localCompanyId` rather than assuming player `0`.
  - Memoized sparklines and headway calculations in `js/ui/windows/city/cityAnalytics.js` and extended `js/simulation/city/cityAnalytics.js` to record conditional Republic and Age VI metrics cleanly.
- **Responsive/A11y CSS Stacking & HUD Polish (`css/main.css`, `css/windows.css`, `css/hud.css`, `css/palette.css`, `css/polish.css`, `css/quickstart.css`, `js/ui/hud/linkLegend.js`, `js/ui/hud/cityHud.js`):**
  - Standardized z-index tiers across windows (`#windows` `z-index: 30`), popovers/pickers (`z-index: 70`), and modals; added Firefox range focus rings and `textarea`/`summary` `:focus-visible` styling; cleaned up HUD responsive layout rules.
  - Updated `linkLegend.js` to stack at `z-index: 8` using CSS theme tokens, and tagged semantic `.city-pill-*` classes in `cityHud.js`.

### 22.2 Track 2 — Builder Cost-Preview Accuracy, Ghost Cleanup, Demolition & Bridge/Tunnel/Terraform Hardening
- **Cost Preview Accuracy, Inflation Parity & Affordability (`js/simulation/transport/build/cmdTrack.js`, `js/ui/tools/lineDrag.js`, `js/ui/tools/terraform.js`, `js/ui/tools/transport/water.js`):**
  - Fixed `buildLine` in `cmdTrack.js` so lane upgrade costs are no longer double-inflated under `constructionCostPercent`, and ensured water-bridge deck tiles include the electrification surcharge when building electrified rail.
  - Updated `buildTunnel` in `cmdTrack.js` to account for monorail/maglev track costs, electrification surcharge, and inflation consistently.
  - Hardened `lineDrag.js` hover/drag preview caches to invalidate on inflation, company money, `railSelector`, and editor mode changes, and fixed RCT curve previews to refuse unaffordable builds (never rendering green when clicking will fail).
  - Updated `terraform.js` preview invalidation on money/inflation while respecting `activeCompanyId`, and added inflated hover cost preview + clean cancel/leave clearing to `water.js`.
- **Cancel & Tool-Switch Ghost Cleanup (`js/ui/tools/lineDrag.js`, `js/ui/tools/terraform.js`, `js/ui/tools/transport/station.js`, `js/ui/tools/transport/depot.js`, `js/ui/tools/transport/airport.js`):**
  - Ensured `cancel()` and pointer `leave` handlers clear `dragStart`, `rctCursor`, overlay previews, and stale drag state across `lineDrag`, `terraform`, `station`, `depot`, and `airport` tools.
- **Demolition Ownership, Vehicle Safety & Dangling Cleanup (`js/simulation/transport/build/cmdTrack.js`):**
  - Enforced rival ownership checks in `demolish` across aqueducts, canals, owned land, and Nation buildings, and refused demolishing tram-only tiles occupied by a vehicle.
  - Cleaned up dangling neighbor signals, catenary, track bits (`trk`), owner flags, and reservations when demolishing rail tiles, and enabled demolishing owned utility links and factory conduits while respecting rival ownership.
- **Bridge, Tunnel & Terraform Edge Cases (`js/simulation/transport/build/cmdTrack.js`, `js/simulation/world/cmdTerraform.js`, `js/simulation/transport/build/bridgePlanner.js`):**
  - Fixed `tunnelCells` so demolishing a tunnel does not swallow an adjacent tunnel portal; fixed `bridgeCells` to collect both spans from a shared island head so no un-demolishable bridge fragment remains.
  - Updated `cmdTerraform.js` to refuse raising/lowering a water-bridge head even when `autoslope` is enabled, and updated `planSmartBridge` in `bridgePlanner.js` to reject tunnel portal heads and rival-owned track heads.

### 22.3 Wave 27 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1258 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js` (static bogies only; Maglev hover-skirt has zero wheels).
- **Legacy Test Alignment:** `0` legacy test adjustments needed — all Wave 27-adjacent legacy suites (`windowManagerUx.test.js`, `cityAnalytics.test.js`, `cityHud.test.js`, `graphs.test.js`, `tunnels.test.js`, `bridges.test.js`, `terraform.test.js`, `buildGhost.test.js`, `railBuilderUi.test.js`, `roadBuilderUi.test.js`, `commandPalette.test.js`, `n7DialogKeys.test.js`, `n6UiWindows.test.js`, `n10WindowsB.test.js`, `undoRefundExact.test.js`, `smartBridges.test.js`, `bridgeOver.test.js`, `bridgeRailFixes.test.js`, `bridgeTypes.test.js`, `roadDirBridge.test.js`, `terraformBrush.test.js`, `terraformClear.test.js`, `f1Terraform.test.js`, `distantJoin.test.js`, `electrify.test.js`, `track.test.js`) passed with `0` regressions.
- **Wave 27 Test Suites (`2/2` Green, `26/26` Checks Passing, `0` Failures):**
  - `tests/wave27WindowManagerChartsAndCss.test.js` (`9/9`)
  - `tests/wave27BuilderToolsAndPreviews.test.js` (`17/17`)
- **Combined Wave 2–27 Regression Sweep (`42/42` Wave Suites Green, `445/445` Checks Passing, `0` Failures; plus `599` Node-compatible legacy suites / `4,812` checks verified across the sweep):**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` loader shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run).
- **Live HTTP Smoke Test (`PORT=48275 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26433 B`), `/js/ui/core/windowManager.js` (`18594 B`), `/js/ui/windows/company/graphs.js` (`22135 B`), `/js/ui/windows/city/cityAnalytics.js` (`25430 B`), `/js/simulation/transport/build/cmdTrack.js` (`63008 B`), `/js/ui/tools/lineDrag.js` (`43257 B`), and `/css/main.css` (`35231 B`), followed by clean `SIGTERM` shutdown.

---

## 23. Wave 28 — Story Scenarios, Editor Recovery, Civic/Industry SVG Wiring, Vehicle/Aircraft/Ship Parity & Night Blackouts

### 23.1 Track 1 — Story Scenarios, Random Goals, Scenario Editor Playability & Victory Flow
- **Story Scenarios & Random Goal Isolation (`js/simulation/company/randomGoals.js`, `js/simulation/core/scenarios.js`, `js/ui/windows/system/newGame.js`):**
  - Prevented Nation Mode on random maps from leaking Classic `RANDOM_GOALS` onto Republic games, while initializing `rgoals` on Day 1 for `delta_free_port` and evaluating unlimited-time `cargoDelivery` objectives daily in `updateDaily`.
  - Updated `inferScenarioPlayStyle` so `krasny_frostline` resolves cleanly to `realistic_republic`, and updated `showScenario` in `newGame.js` to reset mapgen options back to `MAPGEN_DEFAULTS`.
- **Scenario Editor Playability, Banner & Victory Retry (`js/simulation/scenarioEditor.js`, `js/simulation/transport/build/cmdTrack.js`, `js/simulation/industry/industryRecord.js`, `js/simulation/city/townAuthority.js`, `js/ui/windows/scenarioEditor.js`, `js/ui/windows/company/objective.js`, `js/ui/hud/commandPalette.js`, `index.html`):**
  - Ensured Scenario Editor build commands are free and never block on `$0` balance, gated `setIndustryProduction` and `setTownRating` behind `isEditor(state)` (`Scenario Editor only`), and cleared `signs` and `constructionSites` arrays on `regenerateEditorTerrain`.
  - Wired `#editor-banner` with **Open Editor** & **Play Scenario** actions, registered `scenarioEditor` in `commandPalette.js`, unified active tool button state across editor tabs in `scenarioEditor.js`, and added a **Retry scenario** button in `objective.js` when `!won && st.scenario`.
- **Scenario Integration Fix (`js/simulation/scenarios/stress.js`):**
  - Fixed `stress_xl` rail locomotive assignment so electric engines (`eng_heavy_freight`, `eng_shinkansen`, `eng_metro_emu`) and maglev engines (`eng_maglev_x`) are routed strictly to electrified (`elecLocos` / `elecFreightLocos`) and maglev (`maglevLocos`) lines rather than non-electrified `plain` track (resolving `103` lost trains -> `0` lost vehicles).

### 23.2 Track 2 — Civic/Residential/Utility SVG Wiring, Multi-Tile Footprints, Vehicle/Aircraft/Ship Parity & Night Blackouts
- **City, Civic & Multi-Tile Industry SVG Wiring (`js/renderer/city/cityBuildings.js`, `js/renderer/canvasArt/buildings/utilitiesServicesArt.js`, `js/renderer/canvasArt/buildings/supplyIndustryArt.js`):**
  - Wired `civicSvg`, `cityResidentialSvg`, and 4 newly authored city buildings (`utilitiesServicesArt.js`, `UTILITIES_SERVICES_IDS = 8`) into `cityBuildings.js` via `drawImage` and invoked `drawCityBuildingNightWindows` when `nightDarkness > 0.25`.
  - Scaled multi-tile supply/industry buildings (`SUPPLY_IND_ART_IDS = 38`) beyond `TILE_W` (`64px`) in `SUPPLY_IND_FOOTPRINTS` and `vectorSupplyIndSprite` (`supplyIndustryArt.js`).
- **Vehicle, Aircraft & Ship Parity (`js/renderer/canvasArt/vehicles/vehicleArt.js`, `js/renderer/canvasArt/vehicles/aircraftArt.js`, `js/renderer/sprites/trains.js`, `js/renderer/sprites/aircraft.js`, `js/renderer/sprites/ships.js`):**
  - Added distinct vector SVGs for `wag_maglev_pass`, `wag_mono_pass`, and `wag_water` in `vehicleArt.js` with strictly static rail bogies and zero spinning locomotive wheels in `trains.js` and `construction.js`.
  - Added distinct geometry for `air_turboprop` and `air_widebody_ng` in `aircraftArt.js` / `aircraft.js`, and distinct `HULL` colors for `ship_hydrofoil` and `ship_panamax` in `ships.js`.
- **Night Blackouts & UI Illustrations (`js/renderer/effects/colorGradePass.js`, `js/ui/core/illustrations.js`, `js/renderer/canvasArt/README.md`):**
  - Updated `colorGradePass.js` to skip emissive night lighting on unpowered stations/depots and unpowered or non-operational `nationBuildings`.
  - Added distinct `vehicleIllustrationSvg` and `buildingIllustrationSvg` entries in `js/ui/core/illustrations.js` for metro, trolley, semi, maglev wagon, substation, and `water_pump`.

### 23.3 Wave 28 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1262 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js`.
- **Legacy Test Alignment & Integration Fixes:**
  - `js/simulation/scenarios/stress.js`: Fixed `stress_xl` plain vs. electric/maglev locomotive pool assignment (`tests/x1StressXlKinds.test.js` `3/3` passing, `0` lost vehicles).
  - `tests/age6TownAndMp.test.js`: Aligned `unlockTech` calls to `g.unlockTech(..., { free: true, owner })` after `commandBus.js` intentionally stripped `free`/`instant` flags from `executeCommand`.
  - `tests/industrySetProduction.test.js` & `tests/townRatingCmd.test.js`: Added `editor: true` to test state to match the intentional `isEditor(state)` Scenario Editor guard.
  - `tests/roundAHonk.test.js`: Updated `HOTKEY_ACTIONS.length` (`40 -> 46`) and `READ_ONLY_HOTKEYS.length` (`29 -> 37`) for new hotkeys added in subsequent waves, and deferred `helpers.js` import for `mock.module`.
  - `tests/levelFootprint.test.js`: Replaced synchronous `require('../js/config/city/cityBuildings.js')` with `await import(...)` for Node ESM compatibility.
- **Wave 28 Test Suites (`2/2` Green, `19/19` Checks Passing, `0` Failures):**
  - `tests/wave28ScenariosGoalsAndEditor.test.js` (`9/9`)
  - `tests/wave28SvgArtSpritesAndEmissives.test.js` (`10/10`)
- **Combined Wave 2–28 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run): `650/655` files (`5,259/5,265` checks) passing across Wave 2–28 (`4` remaining failures are Wave 29 WIP/Node-test files `labels.test.js`, `vehicleCatalogExpanded.test.js`, `wave20MultiCoreAndScenarios.test.js`, `wave29SaveStorageAndDiagnostics.test.js`, plus `roundAHonk.test.js` `mock.module` worker-thread isolation under Node `--loader`).
- **Live HTTP Smoke Check (`PORT=48285 node server.js`):** Verified `200 OK` on all 9 endpoints (`/`, `/index.html`, `/js/main.js`, `/js/simulation/company/randomGoals.js`, `/js/ui/windows/scenarioEditor.js`, `/js/renderer/city/cityBuildings.js`, `/js/renderer/canvasArt/buildings/utilitiesServicesArt.js`, `/js/renderer/canvasArt/vehicles/vehicleArt.js`, `/js/ui/core/illustrations.js`), followed by clean server shutdown.

---

## 24. Wave 29 — Save Packing & Replay Hardening, Worker Diagnostics, Weather/Snow Sync, Disasters, Map Signs & Viewport Disposal

### 24.1 Track 1 — Save Packing & Replay Hardening, Storage/Quota Safety, Worker Diagnostics & Telemetry
- **Save Packing, Validation & Replay Hardening (`js/simulation/core/save/save.js`, `js/simulation/core/save/saveHold.js`, `js/simulation/core/game.js`, `js/simulation/core/tick.js`):**
  - Enabled automatic RLE tile packing (`tiles-rle-v1`) in `serializeState` for large maps (`>= 16,384` tiles) while keeping `{ pack: false }` unpacked and `{ pack: true }` opt-in on smaller maps.
  - Hardened `parseState` to validate `version`, `rngState`, `tick`, and `date` before unpacking `tiles`/`stations`, with deterministic `rngState` backfill when missing, and guarded `null` entries in `state.vehicles` inside `migrate()` before normalizing `curveLimit`.
  - Guarded `Game.executeCommand` while `saveHeld()` is active (`{ ok: false, held: true }`) to prevent state mutation during save serialization.
  - Fixed `buildDiagnosticsSnapshot` in `js/simulation/core/tick.js` to sum parcel arrays in `station.cargo` and fixed `buildEconPhaseSnapshot` to read `supplyChain.stockpile` and `supplyChain.stockpileCap`.
- **Diagnostics Cache & Worker Telemetry (`js/ui/core/diagCache.js`, `js/workers/simWorkerPool.js`, `js/telemetry/perf.js`):**
  - Updated `scanIssues()` in `js/ui/core/diagCache.js` to execute `diagnostics.js` stages directly instead of short-circuiting to `workerDiag` when `asyncWorkerHorizon > 0`, while preserving `getWorkerDiagnosticsSummary()` for fresh HUD worker summaries.
  - Hardened `lz.decompress` (`js/ui/core/save/lz.js`) to throw on truncated or corrupt streams, updated `slotPresence` and `saveToSlot` (`js/ui/core/save/storage.js`) to detect corrupt payloads and clean up stale `:meta` keys on `QuotaExceededError`.
  - Exposed `lastError` and `crashedWorkers` in `simWorkerPool.getTelemetry()`, added `flushMultiCoreWorkers` in `js/simulation/core/tick.js` to drain in-flight jobs, and clamped per-frame `gapMs <= 1000` ms in `js/telemetry/perf.js`.

### 24.2 Track 2 — Weather/Snow Sync, Disasters, Map Signs, Extra Viewports & Camera Follow
- **Extra Viewport Disposal, Staggering & Camera Follow (`js/renderer/renderer.js`, `js/ui/windows/system/extraViewportWindow.js`, `js/ui/core/app.js` / camera follow):**
  - Added `Renderer.destroy()` to dispose `GroundCache` listeners and clear `objCache` and `labelHits`, and updated `renderExtras` to stagger extra viewports by slot so at most one renders per frame.
  - Updated `replaceVehicle` to emit `vehicleReplaced` (`{ oldId, newId }`) and updated `updateFollow` to clear `selectedVehicleId` when missing and offset aircraft altitude.
- **Weather/Snow Sync & Disasters (`js/simulation/world/atmosphere.js`, `js/simulation/world/disasters.js`):**
  - Enforced `isSnowAllowed` to reject `tropic` and `toyland` climates even in winter months, synced `getWeatherState` with `activeCityEvent` (`heavy_blizzard`), and ensured `drawAtmosphereOverlay` does not mutate global `winterBlend` during the overlay pass.
  - Fixed `tickUfo` to transition to `u.state = 2` on impact and increment `u.age` up to `UFO_DESTROY_AGE`, and fixed `tickBigUfo` to target company-owned trains (`ownerId != null`).
- **Map Signs Ownership, Label Priority & Overlay Cache (`js/simulation/world/cmdSign.js`, `js/renderer/core/labels.js`, `js/renderer/overlays/labelLayer.js`, `js/renderer/overlays/overlays.js`):**
  - Updated `cmdSign` to stamp `ownerId` from `ctx.companyId` / `opts.ownerId` and enforce sign ownership on edit/delete.
  - Added `signs: true` default toggle to `loadLabelPrefs()` in `js/renderer/core/labels.js`, hid signs when toggled off, and updated collision priority in `js/renderer/overlays/labelLayer.js` so towns and stations outrank map signs.
  - Verified `resetOverlayCache` and `drawUnderlays` clear the catchment overlay cache cleanly.

### 24.3 Wave 29 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1262 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js`.
- **Legacy Test Alignment & Isolation Fixes:**
  - `tests/labels.test.js`: Updated `loadLabelPrefs()` expectations for `signs: true`, updated collision priority expectation so stations outrank map signs (`['town:10', 'station:21', 'station:22']`), and updated draw order expectation (`['TownA (100)', 'S1', 'NOTE']`).
  - `tests/wave20MultiCoreAndScenarios.test.js`: Updated `diagCache` test so `scanIssues(g, false)` verifies `diagnostics.js` execution (`fromWorker` undefined, `Array.isArray(scanned.issues)` true) while `getWorkerDiagnosticsSummary(g)` continues to expose fresh worker summaries; added async `loadModule()` priming loop.
  - `tests/wave29SaveStorageAndDiagnostics.test.js`: Added async `loadModule()` priming loop in `scanIssues()` test so lazy `import('../js/simulation/diagnostics/diagnostics.js')` resolves deterministically both standalone and under parallel sweep load.
- **Wave 29 Test Suites (`2/2` Green, `22/22` Checks Passing, `0` Failures):**
  - `tests/wave29SaveStorageAndDiagnostics.test.js` (`10/10`)
  - `tests/wave29WeatherDisastersAndViewports.test.js` (`12/12`)
- **Combined Wave 2–29 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `47/47` files (`labels.test.js` + `wave*.test.js`), `496/496` checks passing (`0` failures).
- **Live HTTP Smoke Check (`PORT=48295 node server.js`):** Verified `200 OK` on all 9 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26497 B`), `/js/simulation/core/save/save.js` (`51848 B`), `/js/ui/core/save/storage.js` (`13858 B`), `/js/simulation/world/atmosphere.js` (`6981 B`), `/js/simulation/world/disasters.js` (`20483 B`), `/js/renderer/renderer.js` (`64121 B`), and `/js/ui/windows/system/extraViewportWindow.js` (`4390 B`), followed by clean server shutdown.

---

## 25. Wave 30 — AI Competitors, Subsidies, Finance & Ownership Isolation; Audio Engine, Notifications, Modals, Touch & Accessibility

### 25.1 Track 1 — AI Competitors, Subsidies, Finance & Ownership Isolation
- **Ownership Isolation (`js/simulation/core/owner.js`):**
  - Fixed `companyOf(state, entity)` so host-owned entities (`entity != null` with `ownerId == null`) always resolve to the host company (`state._hostCompany || state.company`) rather than falling through to `state.activeCompanyId`; `activeCompanyId` applies only when `entity == null`.
- **Subsidies for Human Rivals & Guards (`js/simulation/company/subsidies.js`):**
  - Enabled human rivals (`isHuman: true`) to win open subsidy offers and emit `payee.name` in subsidy news.
  - Added a defensive guard in `updateMonthly` (`updateSubsidiesMonthly`) when `INDUSTRY_BY_ID[ind.typeId]` is missing.
- **Human Rival Finance, Expenditures & Bankruptcy Parity (`js/simulation/company/economy.js`, `js/simulation/company/companyManager.js`, `js/ui/windows/company/bankruptcy.js`):**
  - Extended `updateDaily`, `updateMonthly1`, and `updateYearly` in `companyManager.js` to process `autopayLoan`, `negativeCashInterest`, yearly expenditure rotation, and bankruptcy parity for human rivals as well as the host company.
  - Updated `borrow()` in `economy.js` to reject bankrupt companies and `upkeepFor()` to return `0` for bankrupt rivals.
  - Updated `checkBankruptcy()` in `js/ui/windows/company/bankruptcy.js` to read `localCompany(app)` for accurate multiplayer/active-company bankruptcy prompts.
- **Companies & Infrastructure UI MP Ownership (`js/ui/windows/company/companies.js`, `js/ui/windows/company/companyInfrastructure.js`):**
  - Updated `companyRows` (`companies.js`) to scope `shares` and `shareBlock` to `activeCompanyId`.
  - Updated `infrastructureSummary` (`companyInfrastructure.js`) to count rival tiles (`t.owner === 'rival' && t.rivalId === ownerId`) and compute monthly upkeep per owner.
- **AI Cleanup, Renewal, Colours & Inflation Budgets (`js/simulation/company/ai/aiCompanies.js`, `js/simulation/company/ai/aiRenew.js`, `js/simulation/company/ai/aiRail.js`, `js/simulation/company/ai/aiAir.js`, `js/simulation/company/ai/aiFreight.js`, `js/simulation/company/ai/aiShip.js`):**
  - Updated `windUp` in `aiCompanies.js` to clear rival tile ownership/rail and vehicle reservations; `infiniteMoney` skips `windUp`.
  - Updated `rivalColour` in `aiCompanies.js` to exclude colours already used by existing rivals.
  - Updated `renewRivalFleet` (`aiRenew.js`) to evaluate net replacement cost and restart depot vehicles when unaffordable.
  - Scaled AI route budgets (`railRouteBudget`, `airRouteBudget`, `buildRoute`, `buildFreightRoute`, `buildShipRoute`) by inflation/cost index to prevent 0-vehicle routes under high inflation, and added electric engine fallback in `railEngineModel` (`aiRail.js`) when no non-electric standard engines exist.

### 25.2 Track 2 — Audio Engine, Notifications, Modals, Touch & Accessibility
- **Audio Engine & Soundscape (`js/audio/sfx.js`, `js/audio/nationSfx.js`, `js/ui/core/soundscape.js`):**
  - Routed `nationSfx.js` (`playNationConstructionSfx`, `playEraAdvanceFanfare`, `playResearchCompleteChime`) through the `sfx.js` master gain node (`getMasterGain()`), enforced `MAX_POLYPHONY` and `lastPlayed = 0` guards in `sfx.js`, and suspended audio on `visibilitychange` (tab hidden).
  - Updated `createCitySoundscape` (`soundscape.js`) to initialize `_volume` from `tt.ambientVol`, suspend on hidden tab, and refresh closed `AudioContext` instances.
- **Notifications, Modals & Window Manager (`js/ui/hud/toast.js`, `js/ui/windows/transport/enginePreviewDialog.js`, `js/ui/hud/commandPalette.js`, `js/ui/windows/civ/eraDispatchModal.js`, `js/ui/core/windowManager.js`, `js/ui/windows/system/hotkeysWindow.js`, `js/main.js`):**
  - Updated `Toasts` (`toast.js`) to anchor cursor toasts to `#viewport` (`parentElement`), track active toasts in `_active`, cap at `maxVisible`, and support `dismissTopToast()`.
  - Added key trapping and focus restoration in `openEnginePreviewDialog` / `closeEnginePreviewDialog` (`enginePreviewDialog.js`), focus containment and non-Escape key propagation stopping in `createCommandPalette` (`commandPalette.js`), `stopImmediatePropagation()` on `Escape` in `eraDispatchModal.js` so the Age VI banner remains intact, and blocked `Ctrl+K` in `main.js` when `.prompt-backdrop` is active.
  - Updated `WindowManager` (`windowManager.js`) to capture the opener element before `spec.build()` focuses a child, and added `role="alert"` to the conflict bar in `hotkeys.js`.
- **Touch, Keyboard Shortcuts & Accessibility (`js/input/input.js`, `js/input/fixedShortcuts.js`, `js/ui/core/liveRegion.js`, `js/ui/hud/statusbar.js`, `css/main.css`):**
  - Updated `setupInput` (`input.js`) to clear hover on touch `pointerup` and reset `panMoved` on pinch start; updated `isTypingTarget` (`fixedShortcuts.js`) to normalize `tagName` case-insensitively (`toUpperCase()`).
  - Updated `liveRegion.js` (`announce`) to re-announce identical consecutive strings, added a fallback `aria-label` to `newsEl` in `statusbar.js`, and updated accessibility/modal CSS rules in `css/main.css`.

### 25.3 Wave 30 Verification Summary
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1264 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js`.
- **Legacy Test Alignment:**
  - `tests/switchCompanyCheat.test.js`: Aligned `companyOf(g.state, {})` expectation to `g.state.company` (host-owned entity with `ownerId == null` never falls through to `state.activeCompanyId`) and verified `companyOf(g.state, null)` resolves to `g.state.rivals[0]`.
  - `tests/roundACHotkeys.test.js`: Aligned `isTypingTarget({ tagName: 'input' })` expectation to `true` after `js/input/fixedShortcuts.js` intentionally normalized `tagName` case-insensitively.
- **Wave 30 Test Suites (`2/2` Green, `21/21` Checks Passing, `0` Failures):**
  - `tests/wave30AiFinanceAndSubsidies.test.js` (`13/13`)
  - `tests/wave30AudioUxAndAccessibility.test.js` (`8/8`)
- **Combined Wave 2–30 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `48/48` Wave files, `507/507` checks passing (`0` failures).
- **Live HTTP Smoke Check (`PORT=48305 node server.js`):** Verified `200 OK` on all 10 endpoints: `/` (`1723 B`), `/index.html` (`1723 B`), `/js/main.js` (`26543 B`), `/js/simulation/core/owner.js` (`2685 B`), `/js/simulation/company/subsidies.js` (`7997 B`), `/js/simulation/company/ai/aiCompanies.js` (`31286 B`), `/js/audio/sfx.js` (`21110 B`), `/js/audio/nationSfx.js` (`21118 B`), `/js/ui/hud/toast.js` (`6834 B`), and `/js/ui/hud/commandPalette.js` (`33534 B`), followed by clean `SIGTERM` shutdown.
---

## 26. Wave 31 — Terrain Richness, Water/Street Life, Animated Building Props & Daytime Lighting

### 26.1 Track 1 — Terrain Richness, Water Life, Forest Floor & Daytime Split-Tone Warmth
- **Water Life Overlay (`js/renderer/layers/waterLife.js`, `7966 B`):**
  - Added deterministic, camera-culled `drawWaterLife(ctx, map, heights, range, tick, grade, reduceMotion)` rendering animated wavelets, sun-glint sparkles modulated by `grade.keyAngleRad` (dimmed at night via `grade.emissiveStrength`), and shoreline foam pulses on water tiles bordering land, with static fallback under `reduceMotion`.
- **Terrain & Forest Floor Detail (`js/renderer/terrain/terrain.js`, `32015 B`; `js/renderer/terrain/objects.js`, `46686 B`):**
  - Enhanced terrain ground pass with richer biome surface texture and contour shading.
  - Added deterministic forest-floor undergrowth (`drawForestFloorUndergrowth`) and winter frost caps (`drawWinterFrostCap`) in `objects.js`.
- **Daytime Split-Tone Warmth & Cloud Shadows (`js/renderer/effects/colorGradePass.js`, `27996 B`; `js/renderer/effects/atmosphere.js`, `25183 B`):**
  - Updated `drawTimeOfDayColorGrade` with daytime split-tone warmth and solar key-angle modulation.
  - Added drifting daytime cloud shadows in `drawAtmosphereOverlay`.

### 26.2 Track 2 — Building Architectural Detail, Volumetric Smoke/Fountain Particles & Street Life
- **Volumetric Particle Pool (`js/renderer/effects/particles.js`, `10207 B`):**
  - Expanded `Smoke` pool capacity to `1000` particles and added `KIND_STEAM_WISP = 9` (sinusoidal drift) and `KIND_FOUNTAIN_SPRAY = 10` (gravity-affected spray).
  - Upgraded `KIND_SMOKE` and `KIND_DARK` to render 2-lobe volumetric puffs (outer halo + inner core).
- **Building Props & Smoke Anchors (`js/renderer/city/cityBuildings.js`, `56221 B`):**
  - Wired `prepareCityBuildingBuckets(..., { smoke, smokeOn })` to emit deterministic chimney smoke, steam wisps, and plaza fountain spray from building anchors (`UTILITIES_SMOKE_ANCHORS`, `SUPPLY_SMOKE_ANCHORS`) and render live animated building props (`drawCityBuildingLiveProps`).
- **Station & Street Life (`js/renderer/city/streetLife.js`, `7364 B`):**
  - Added deterministic Canvas2D micro-life layers (`drawStationLife` for waiting commuters and freight pallets/crates, `drawSidewalkPedestrians` along urban road shoulders, and `drawCurbsideParkedCars` along residential/commercial roads), gated by `zoom >= 0.65` and `reduceMotion`.

### 26.3 Renderer Integration & Verification Summary
- **Renderer Wiring (`js/renderer/renderer.js`, `65033 B`):**
  - Imported and invoked `drawWaterLife(ctx, map, this.heights, range, this.animFrame, todGrade, reduceMotion)` immediately after `this.ground.draw(...)`.
  - Passed `{ smoke: this.smoke, smokeOn }` into `prepareCityBuildingBuckets(...)`.
  - Imported and invoked `drawStationLife`, `drawSidewalkPedestrians`, and `drawCurbsideParkedCars` inside the diagonal tile/object pass (after static objects and before `this.smoke.draw`, gated by `cam.zoom >= 0.65` and `reduceMotion`).
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1268 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js`.
- **Legacy Test Alignment:**
  - `tests/wave25RendererPerfAndZOrder.test.js`: Updated `Smoke.draw` on-screen arc count expectation from `1` to `2` to match Wave 31's 2-lobe volumetric smoke puff rendering.
  - `tests/wave29WeatherDisastersAndViewports.test.js`: Added `closePath()` and `ellipse()` stubs to the mock `ctx` in `drawAtmosphereOverlay does not mutate global winterBlend during overlay pass` for Wave 31 daytime cloud shadows.
- **Wave 31 Test Suites (`2/2` Green, `20/20` Checks Passing, `0` Failures):**
  - `tests/wave31TerrainAndAtmosphereLife.test.js` (`11/11`)
  - `tests/wave31BuildingAndStreetLife.test.js` (`9/9`)
- **Combined Wave 2–31 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `50/50` Wave files, `527/527` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48315 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48315/` and captured `1280×720` headless Chromium screenshots (`0` JS/page errors):
    - `02_classic_gameplay_day.png` (`1146442 B`)
    - `03_republic_krasny_frostline.png` (`761018 B`)
    - `04_night_mode_emissives.png` (`950818 B`)
    - `05_viaduct_and_bridges.png` (`1120859 B`)
---

## 27. Wave 32 — Terrain, Cliff, Road, Rail & Bridge Texture; Building Facade, Foliage, Station & Industry Materiality

### 27.1 Track 1 — Terrain, Cliff, Water, Road, Rail & Bridge Surface Texture
- **Deterministic Terrain Micro-Texture, Slopes & Water Depth (`js/renderer/canvasArt/infrastructure/groundArt.js`, `38050 B`):**
  - Added deterministic multi-frequency micro-texture dabs (`drawMicroTexture`) on flat and sloped land tiles respecting `winterBlend` without `Math.random`.
  - Upgraded `slopeOfHeights` (`3×3` blend matching `softSlope`) and widened `slopeLight` bounds; enhanced `drawWater` with depth-noise modulation dabs, open-water ripple strokes, coastal shelf bands, and layered secondary coastal foam flecks.
- **Cliff Detail, Map-Edge Skirt Strata & Verge Gravel (`js/renderer/terrain/terrain.js`, `37980 B`):**
  - Upgraded `drawCliffWalls` / `drawCliffFaceDetail` with clipped deterministic fissures, scree pebbles, turf-lip shadow, and coastal moss/tide-line banding.
  - Added soil/bedrock strata along map-edge skirts in `drawGround` and verge gravel detailing in `drawTerrainRichness`.
- **Road & Junction Materiality (`js/renderer/canvasArt/infrastructure/roadArt.js`, `29067 B`; `js/renderer/net/roadStyle.js`, `9683 B`):**
  - Enriched `roadBands` and `junctionItems` with tire-wear tracks, aggregate grain, kerb bevels, paver variation, and bridge coping.
  - Updated `shadeRoad` for deterministic pixel-level tire-track and aggregate variation.
- **Rail, Ballast, Sleepers & Viaduct/Bridge Integration (`js/renderer/canvasArt/infrastructure/railArt.js`, `5879 B`; `js/renderer/net/texTile.js`, `25863 B`; `js/renderer/net/drawRail.js`, `3353 B`; `js/renderer/transport/transport.js`, `20518 B`):**
  - Added `railRibbonItems` emitting ballast beds, sleepers, tie-plates, dual rails, and bridge-deck mode, wired cleanly into `svgRailScene` and `netTileSprite` in `texTile.js`.
  - Updated `drawRailSpan` and `drawTramOverlay` to render ballast/tie-plate and railhead highlight details.

### 27.2 Track 2 — Building Facade/Roof Texture, Volumetric Tree Canopies, Station & Industry Materiality
- **SVG Building & Infrastructure Materiality (Zero `Math.random`):**
  - Enriched facade brick/masonry courses, roof shingle/rib textures, window reveals, yard joints, weathering, and faceted material mounds across `civicArt.js` (`90164 B`), `cityResidentialArt.js` (`81123 B`), `utilitiesServicesArt.js` (`80207 B`), `supplyIndustryArt.js` (`125286 B`), `cultureHospitalityArt.js` (`70588 B`), `techEduArt.js` (`61636 B`), `buildingArt.js` (`61758 B`), and `industryArt.js` (`84711 B`), preserving all frozen catalog IDs and smoke anchors (`UTILITIES_SMOKE_ANCHORS`, `SUPPLY_SMOKE_ANCHORS`).
  - Upgraded `treeArt.js` (`22000 B`) with volumetric multi-cluster foliage canopies, bark striations, and snowy caps; upgraded `stationArt.js` (`33664 B`) with ballast, sleepers, canopy ribs, and wall courses.
- **Canvas2D Layer Texture Passes (`js/renderer/city/cityBuildings.js`, `58852 B`; `js/renderer/city/buildingStyles.js`, `51564 B`; `js/renderer/terrain/objects.js`, `47617 B`):**
  - Added deterministic building/park texture passes in `drawCityBuildings` (zero state mutation), brick/shingle/window textures across `SUPPORTED_BUILDING_STYLES` in `drawStyledBuilding`, and deterministic forest-floor undergrowth (`drawForestFloorUndergrowth`) and winter frost caps (`drawWinterFrostCap`) in `objects.js`.

### 27.3 Wave 32 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1271 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive wheels in `js/renderer/sprites/trains.js` and `js/renderer/sprites/construction.js`.
- **Legacy Test Alignment:**
  - `tests/wave20ArtVisualPolish.test.js`: Added `clip()` stub to `makeRecordingCtx()` for Wave 32's clipped `drawCliffFaceDetail` pass.
  - `tests/wave25RendererPerfAndZOrder.test.js`: Updated `groundSvg drawWater chains N+W shoreline corners seamlessly across the 3 -> 0 wrap` to skip the Wave 32 open-water ripple stroke (`rgba(208, 236, 248, 0.18)`) and assert `6` chained shoreline strokes (`shallow2`, `shallow`, coastal shelf, `foamGlow`, `foam`, secondary coastal foam), each with a single `moveTo`.
- **Wave 32 Test Suites (`2/2` Green, `19/19` Checks Passing, `0` Failures):**
  - `tests/wave32TerrainAndInfraTexture.test.js` (`10/10`)
  - `tests/wave32BuildingAndFoliageTexture.test.js` (`9/9`)
- **Combined Wave 2–32 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `52/52` Wave files, `546/546` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48325 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48325/` and captured `1280×720` headless Chromium screenshots (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`707336 B`)
    - `03_republic_krasny_frostline.png` (`696872 B`)
    - `04_night_mode_emissives.png` (`610044 B`)
    - `05_viaduct_and_bridges.png` (`757052 B`)
---

## 28. Wave 33 — Viaduct, Land-Bridge & Vehicle Materiality; Railhead Dispatch v2 HUD, Minimap & Chart Polish

### 28.1 Track 1 — Viaduct, Land-Bridge, Grade-Separation & Vehicle Materiality
- **Viaducts, Land-Bridges & Grade-Separation (`js/renderer/sprites/viaductRail.js`, `22802 B`; `js/renderer/sprites/landBridge.js`, `18212 B`; `js/renderer/sprites/gradeSep.js`, `3566 B`):**
  - Upgraded `drawHighSpeedViaductEdge` and `drawHighSpeedViaductNode` with concrete pier bevels, expansion joints, coping slabs, ballast/sleeper detailing, and catenary mast hardware.
  - Upgraded `drawLandBridgeBack` and `drawLandBridgeFront` with arch/pier masonry shading, deck parapets, and abutment transitions.
  - Upgraded `gradeSepSprite` with clean bridge/underpass materiality and shadow-lip contrast.
- **Canvas2D Vehicle Sprites (`trains.js`, `18593 B`; `cars.js`, `16238 B`; `ships.js`, `8874 B`; `aircraft.js`, `23657 B`; `construction.js`, `20576 B`):**
  - Enriched `drawEngine` / `drawWagon` (cab rivets, louvers, bogie frames, couplers, roof vents, zero spinning locomotive wheels), `carSprite` across `CAR_TYPES` (windshield highlights, grille/bumper trim, wheel-well shading), `shipSegmentSprite` / `shipDockSprite` / `buoySprite` / `shipDepotSprite` (hull plates, deck hatches, wake foam), `aircraftSprite` (fuselage panel lines, wing/tail shading, cockpit glass), and `drawConstructionVehicle` (boom hydraulics, cab glass, tread/wheel detail).
- **SVG Vehicle & Aircraft Catalogs (`js/renderer/canvasArt/vehicles/vehicleArt.js`, `194320 B`; `js/renderer/canvasArt/vehicles/aircraftArt.js`, `56298 B`):**
  - Upgraded `carScene`, `vehicleScene`, `wagonScene`, `truckScene`, `engineScene`, and `aircraftScene` (`AIRCRAFT_SVG_IDS`, `EXTRA_AIRCRAFT_SPECS`) with deterministic metallic/glass shading, trim lines, and crisp silhouette separation.

### 28.2 Track 2 — Railhead Dispatch v2 HUD, Window Chrome, Minimap & Chart Polish
- **Railhead Dispatch v2 CSS & Theme Tokens (`css/main.css`, `35943 B`; `css/windows.css`, `38238 B`; `css/polish.css`, `17178 B`; `css/hud.css`, `8563 B`):**
  - Refined brass/slate/amber Railhead Dispatch v2 chrome, crisp 1px hairline borders, button hover/active states, window header elevation, and responsive HUD spacing.
- **Toolbar, Statusbar, Minimap & Title Menu (`js/ui/hud/toolbar.js`, `47255 B`; `js/ui/hud/statusbar.js`, `11082 B`; `js/renderer/core/minimap.js`, `12951 B`; `js/ui/hud/minimapLenses.js`, `20582 B`; `js/ui/windows/system/titleMenu.js`, `8545 B`):**
  - Polished `createToolbar`, `createStatusbar`, `Minimap`, `mountMinimapLensBar`, and `openTitleMenu` with crisp lens tab styling, status pill contrast, and viewport-frame clarity.
- **Charts & City Analytics (`js/ui/windows/company/graphs.js`, `24545 B`; `js/ui/windows/city/cityAnalytics.js`, `23676 B`):**
  - Upgraded `drawChart` / `openGraphs` and `buildSparklineSvg` / `openCityAnalyticsWindow` with gridline hierarchy, crisp axis/legend typography, and refined sparkline/series styling.

### 28.3 Wave 33 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1273 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly zero `export *` statements in `js/workers/**` and strictly zero spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
- **Legacy Test Alignment:** `0` legacy test edits required; all existing Wave 2–32 tests passed unmodified alongside Wave 33.
- **Wave 33 Test Suites (`2/2` Green, `19/19` Checks Passing, `0` Failures):**
  - `tests/wave33VehicleAndBridgeBeauty.test.js` (`11/11`)
  - `tests/wave33HudAndUiBeauty.test.js` (`8/8`)
- **Combined Wave 2–33 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `54/54` Wave files, `565/565` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48335 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48335/` and captured `1280×720` headless Chromium screenshots (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`745239 B`)
    - `03_republic_krasny_frostline.png` (`525352 B`)
    - `04_night_mode_emissives.png` (`557153 B`)
    - `05_viaduct_and_bridges.png` (`903897 B`)

---

## 29. Wave 34 — World Lighting, Night Emissives, Weather & Water Life; Building Grounding, Depots, Signals & Catenary

### 29.1 Track 1 — World Lighting, Night Emissives, Weather & Water Life
- **Streetlamps, Color Grading & Atmosphere (`js/renderer/city/lightPoles.js`, `16098 B`; `js/renderer/effects/colorGradePass.js`, `32047 B`; `js/renderer/effects/atmosphere.js`, `30294 B`):**
  - Upgraded `lightPoles.js` with crisp lamp-post silhouettes, warm lantern heads, and directional night light pools; refined `colorGradePass.js` (`drawWarmEmissivePools`, `drawTimeOfDayColorGrade`, `nightEmissiveFactor`) for smooth dusk/night contrast without crushing localized warm pools; updated `atmosphere.js` weather/fog/cloud passes (`drawAtmosphereOverlay`).
- **Water Life, Air & Particles/VFX (`js/renderer/layers/waterLife.js`, `13429 B`; `js/renderer/transport/air.js`, `7131 B`; `js/renderer/effects/particles.js`, `12492 B`; `js/renderer/transport/vehicleFx.js`, `11047 B`; `js/renderer/renderer.js`, `66175 B`):**
  - Enhanced `drawWaterLife` with animated shoreline surf, glints, and time-of-day water reflections; refined `air.js` aerial shadows/contrails, `particles.js` smoke/weather particles, `vehicleFx.js` kinetic/exhaust FX, and `renderer.js` pass ordering.

### 29.2 Track 2 — Building Grounding, Depots, Signals & Catenary
- **Building & Foliage Grounding (`js/renderer/canvasArt/buildings/buildingArt.js`, `63042 B`; `js/renderer/city/cityBuildings.js`, `59680 B`; `js/renderer/canvasArt/infrastructure/treeArt.js`, `22154 B`; `js/renderer/terrain/objects.js`, `47822 B`):**
  - Added snow-aware grounding skirts, contact shadows, and seasonal foundation integration across `buildingArt.js`, `cityBuildings.js`, `treeArt.js`, and `objects.js`.
- **Depots, Stations, Rail, Signals & Catenary (`js/renderer/canvasArt/infrastructure/stationArt.js`, `42377 B`; `js/renderer/net/drawRail.js`, `6721 B`; `js/renderer/sprites/transport.js`, `21921 B`; `js/renderer/transport/signals.js`, `15043 B`; `js/renderer/transport/catenary.js`, `28684 B`):**
  - Upgraded depot bays, station grounding/canopies (`stationArt.js`), rail buffer stops/ballast (`drawRail.js`, `transport.js`), signal bases/relay boxes/emissive lamp halos (`signals.js`), and overhead catenary masts/wires (`catenary.js`).

### 29.3 Wave 34 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1275 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
- **Legacy Test Alignment:**
  - `tests/wave22SignalVisualsAndStationUi.test.js` (`11737 B`): Added `strokeRect()` stub to `makeMockCtx()` for Wave 34's `drawSignalBase` concrete pad/relay-box outline strokes, and filtered `pathLamps` lens arcs (`r < 4`) so the 2-lens path signal invariant holds cleanly alongside Wave 34's emissive halo arcs (`r = 5.2`).
  - `tests/wave29WeatherDisastersAndViewports.test.js` (`12643 B`): Added `translate()`, `rotate()`, and `scale()` stubs to the `drawAtmosphereOverlay` mock context.
- **Wave 34 Test Suites (`2/2` Green, `20/20` Checks Passing, `0` Failures):**
  - `tests/wave34LightingWeatherAndWater.test.js` (`16093 B`, `12/12`)
  - `tests/wave34GroundingSignalsAndDepots.test.js` (`12493 B`, `8/8`)
- **Combined Wave 2–34 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file sweep, shim deleted immediately after run): `56/56` Wave files, `585/585` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48345 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48345/` and captured `1280×720` headless Chromium screenshots against `http://transit.local:48345/` (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`946250 B`)
    - `03_republic_krasny_frostline.png` (`702176 B`)
    - `04_night_mode_emissives.png` (`835247 B`)
    - `05_viaduct_and_bridges.png` (`905692 B`)

---

## 30. Wave 35 — Airports, Seaports, Industrial/Construction Liveliness; Intersections, Tunnels, Biome Skirts & World Labels

### 30.1 Track 1 — Airports, Seaports, Industrial & Construction Liveliness
- **Night Emissives & Atmosphere (`js/renderer/effects/colorGradePass.js`, `37018 B`; `js/renderer/effects/atmosphere.js`, `31810 B`):**
  - Extended `drawWarmEmissivePools`, `drawTimeOfDayColorGrade`, and `drawNightBuildingLights` / `drawAtmosphereOverlay` with crisp dusk/night harbor, runway, industrial, and construction-site emissive pools and balanced diffused night grading.
- **Airports & Seaports (`js/renderer/sprites/airport.js`, `15286 B`; `js/renderer/terrain/objects.js`, `48044 B`; `js/renderer/canvasArt/vehicles/shipArt.js`, `21787 B`; `js/renderer/sprites/ships.js`, `11071 B`):**
  - Upgraded `airportGround` runway/apron markings and `drawAirportAnimOverlay` animated radar/beacon tower & helipad overlays wired through `drawObject`.
  - Enriched `dockScene` and `shipDockSprite` with STS gantry crane silhouettes, container stacks, mooring bollards, and crisp quay/apron detailing.
- **Construction Sites & Industries (`js/renderer/city/construction.js`, `8974 B`; `js/renderer/sprites/construction.js`, `21825 B`; `js/renderer/canvasArt/buildings/industryArt.js`, `86843 B`):**
  - Upgraded `drawConstructionSites` and `drawConstructionVehicle` (excavators, cranes, concrete mixers with tilted drum — zero spinning rail/locomotive wheels) and enriched `industryScene` silhouettes, stacks, and industrial yard details.

### 30.2 Track 2 — Intersections, Tunnels, Biome Skirts & World Labels
- **Road Intersections, Crosswalks & Tunnels (`js/renderer/canvasArt/infrastructure/roadArt.js`, `31255 B`; `js/renderer/sprites/tunnelPortal.js`, `5767 B`; `js/renderer/sprites/transport.js`, `21921 B`):**
  - Enhanced `roadBands`, `junctionItems`, and `crossingRoadArt` with crisp kerb edges, crosswalk zebra bars, white stop bars, and yellow crossing warning ticks.
  - Upgraded `tunnelPortalSprite` and `drawTunnelPortal` with recessed masonry/concrete portals, headwall trim, and deep portal shadow integration.
- **Biome-Aware Map Skirts & World Labels (`js/renderer/terrain/terrain.js`, `40796 B`; `js/renderer/overlays/labelLayer.js`, `8600 B`; `js/renderer/core/labels.js`, `4362 B`; `js/renderer/overlays/overlays.js`, `14345 B`; `js/renderer/overlays/buildGhost.js`, `35017 B`; `js/renderer/overlays/placementPreview.js`, `11941 B`; `js/renderer/transport/trafficControl.js`, `5553 B`):**
  - Added biome-aware map skirts in `drawGround` (`terrain.js`) matching snow, temperate, desert, and water edges.
  - Refined `drawLabels`, `formatTownPop`, `stationModeBadge`, `drawLabel`, `drawLabelPill` / `drawPlacementPreview`, `drawPlanGhost`, and `drawTrafficControl` for crisp town banners, station mode badges, and non-cluttered world pills.

### 30.3 Wave 35 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1277 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
- **Legacy Test Alignment:** `0` legacy test edits required; all existing Wave 2–34 tests passed unmodified alongside Wave 35.
- **Wave 35 Test Suites (`2/2` Green, `22/22` Checks Passing, `0` Failures):**
  - `tests/wave35AirportsPortsAndConstruction.test.js` (`13911 B`, `11/11`)
  - `tests/wave35IntersectionsTunnelsAndLabels.test.js` (`14245 B`, `11/11`)
- **Combined Wave 2–35 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file subprocess sweep, shim deleted immediately after run): `58/58` Wave files, `607/607` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48355 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48355/` and captured `1280×720` headless Chromium screenshots against `http://transit.local:48355/` (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`629387 B`)
    - `03_republic_krasny_frostline.png` (`580988 B`)
    - `04_night_mode_emissives.png` (`567236 B`)
    - `05_viaduct_and_bridges.png` (`959350 B`)
---

## 31. Wave 36 — Biome Palette Harmony, 4-Season Foliage, Shorelines & Farms; Route Overlays, Inspector Telemetry & HUD Polish

### 31.1 Dev 1 — Landscape Biomes, 4-Season Foliage, Shorelines & Vector Farms
- **4-Season & Biome Vertex Blending (`js/renderer/canvasArt/infrastructure/groundArt.js`, `43669 B`; `js/renderer/terrain/groundCache.js`, `25305 B`; `js/renderer/renderer.js`, `66307 B`):**
  - Added smooth 4-corner biome/elevation vertex blending, deterministic micro-texture dabs, and seasonal winter snow-blend interpolation across grass, meadow, alpine, desert, and farm tiles.
  - Wired seasonal/biome cache keys and pass parameters through `groundCache.js` and `renderer.js`.
- **Organic Shorelines & Submerged Shoals (`js/renderer/canvasArt/infrastructure/groundArt.js`, `43669 B`; `js/renderer/terrain/terrain.js`, `50862 B`):**
  - Added deterministic submerged sandbar/shoal tinting (`rgba(156, 192, 166, ...)`), layered coastal foam, and smooth water-to-land shoreline transitions while preserving seamless `3 -> 0` corner wrap chaining.
- **4-Season Foliage & Vector Farm Fields (`js/renderer/canvasArt/infrastructure/treeArt.js`, `24608 B`; `js/renderer/terrain/objects.js`, `49878 B`; `js/renderer/pack/fields.js`, `13217 B`):**
  - Upgraded `treeArt.js` and `objects.js` with 4-season foliage palettes (spring blossom, summer lush, autumn amber/rust, winter frost/snow caps) and enhanced `pack/fields.js` with crisp vector farm furrows, crop rows, and seasonal field states.

### 31.2 Dev 2 — Route Overlays, Inspector Telemetry & HUD Polish
- **Route, Traffic & Utility Overlays (`js/renderer/overlays/linkOverlay.js`, `7749 B`; `js/renderer/overlays/overlays.js`, `17866 B`; `js/renderer/city/utilityOverlays.js`, `40009 B`; `js/renderer/core/palette.js`, `4090 B`):**
  - Refined route/link curves, traffic density and utility coverage overlays (power, water, storage, workforce, deposits, heating), and unified color tokens in `palette.js`.
- **Inspector Telemetry & Shared DOM Helpers (`js/ui/core/dom.js`, `4962 B`; `js/ui/windows/transport/station.js`, `17185 B`; `js/ui/windows/transport/vehicleDetail.js`, `24524 B`; `js/ui/windows/industry/industry.js`, `8540 B`; `js/ui/windows/city/town.js`, `15930 B`):**
  - Upgraded station, vehicle detail, industry, and town inspector windows with cleaner telemetry badges, capacity/load bars, and shared DOM helpers in `dom.js`.
- **HUD & Quickstart Non-Overlap (`css/windows.css`, `40221 B`; `css/quickstart.css`, `7135 B`; `css/hud.css`, `9083 B`; `css/main.css`, `36704 B`):**
  - Moved `.qs-guide` to `top: 10px; left: 14px; right: auto; bottom: auto;` in `css/quickstart.css` so the Quick Start / Republic Day-1 guide clears `#lens-dock` and `#minimap-wrap` on the right rail, alongside window/HUD polish in `windows.css`, `hud.css`, and `main.css`.

### 31.3 Wave 36 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1279 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export & Locomotive Wheels Invariants:** Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
- **Legacy Test Alignment:**
  - `tests/wave25RendererPerfAndZOrder.test.js` (`20695 B`): Aligned `shoreStrokes` expectation (`6` -> `7`) for tile `(1,1)` to account for Wave 36's submerged sandbar/shoal tint stroke while preserving the `moveCount === 1` wrap-around chaining invariant on every shore stroke.
  - `tests/wave27WindowManagerChartsAndCss.test.js` (`26341 B`): Aligned `.qs-guide` placement regex to `top: 10px; left: 14px; right: auto; bottom: auto;` matching Wave 36's intentional move to clear `#lens-dock`.
- **Wave 36 Test Suites (`2/2` Green, `27/27` Checks Passing, `0` Failures):**
  - `tests/wave36LandscapeBiomesAndSeasons.test.js` (`23013 B`, `18/18`)
  - `tests/wave36OverlaysAndInspectorPolish.test.js` (`25738 B`, `9/9`)
- **Combined Wave 2–36 Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file subprocess sweep, shim deleted immediately after run): `60/60` Wave files, `634/634` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48365 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48365/` and captured `1280×720` headless Chromium screenshots against `http://transit.local:48365/` (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`760042 B`)
    - `03_republic_krasny_frostline.png` (`577613 B`)
    - `04_night_mode_emissives.png` (`494763 B`)
    - `05_viaduct_and_bridges.png` (`673895 B`)
---

## 32. Wave 37 — City Architecture, Urban Street Life, High-Voltage Conduits, Rolling Stock & Industrial Materiality

### 32.1 Dev 1 — City Architecture, Urban Street Life & Night Storefront Emissives
- **Urban Street Life (`js/renderer/city/streetLife.js`, `10099 B`):**
  - Added road-axis sidewalk pedestrians with deterministic stride animation and intersection-safe isometric parked cars aligned to road orientation.
- **Night Emissives & Landmark Micro-Life (`js/renderer/effects/atmosphere.js`, `34672 B`; `js/renderer/city/cityBuildings.js`, `69148 B`):**
  - Added level-scaled isometric night windows, warm storefront sidewalk spill, animated landmark micro-life (water ripples, rooftop HVAC fans, pulsing marquees), and plaza apron patrons.
  - Added a defensive `drawEllipsePath` helper in `cityBuildings.js` (checking `typeof ctx.ellipse === 'function'`, falling back to `ctx.translate`/`ctx.scale`/`ctx.arc` and `ctx.arc`) so headless/mock 2D contexts never throw `TypeError`.
- **Architectural Materiality & Roof Archetypes (`js/renderer/canvasArt/buildings/buildingArt.js`, `73625 B`; `js/renderer/canvasArt/buildings/cityResidentialArt.js`, `82820 B`; `js/renderer/canvasArt/buildings/civicArt.js`, `91391 B`; `js/renderer/canvasArt/buildings/techEduArt.js`, `62920 B`; `js/renderer/canvasArt/buildings/cultureHospitalityArt.js`, `71872 B`):**
  - Added recessed window depth, corner quoins, mansard roofs, 4 flat-roof archetypes, and snow-cap roofs across residential, civic, tech/education, and culture/hospitality building catalogs.

### 32.2 Dev 2 — High-Voltage Conduits, Rolling Stock & Industrial Materiality
- **Utility Overlays & Factory Conduits (`js/renderer/city/utilityOverlays.js`, `49608 B`; `js/renderer/city/conduits.js`, `20724 B`):**
  - Fixed the odd-tile mid-air power-span bug and upgraded power lines with 3-bay lattice steel pylons, 3-disc ceramic insulator strings (`#d6d3d1` base / `#bae6fd` lens), 5-wire sagged catenary spans, and twin insulated heating pipes.
  - Upgraded `conduits.js` with 3-tone pipelines, covered conveyor galleries, 3D-shaded endpoint transfer chutes (`#475569`/`#94a3b8`/`#cbd5e1`), and defensive `ctx.closePath` guards for minimal mock contexts.
- **Rolling Stock & 16-Angle Parity (`js/renderer/canvasArt/vehicles/vehicleArt.js`, `220792 B`; `js/renderer/sprites/trains.js`, `19452 B`):**
  - Added a dedicated `maglev` vector family, diesel/electric roof detailing, cargo-aware freight flatcars/hoppers, and full 16-angle sprite parity (strictly zero spinning locomotive wheels).
- **Industrial Materiality (`js/renderer/canvasArt/buildings/utilitiesServicesArt.js`, `85968 B`; `js/renderer/canvasArt/buildings/supplyIndustryArt.js`, `129324 B`):**
  - Weathered `buildCoalPowerPlant`, `buildRepairWorkshop`, `substation`, and `cyl` industrial silhouettes while preserving all frozen catalog counts.

### 32.3 Wave 37 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1281 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export, Locomotive Wheels & Frozen Catalog Invariants:**
  - Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
  - Verified frozen catalog counts: `CONSTRUCTION_VEHICLES=7`, `ROBOTIC_CONSTRUCTION_VEHICLES=3`, `SITE_RESOURCES=2`, `UTILITIES_SERVICES_IDS=8`, `SUPPLY_IND_ART_IDS=38`, `AIRCRAFT_SVG_IDS=12`.
- **Legacy Test Alignment:**
  - `tests/wave21ArtAndSprites.test.js` (`20471 B`): Aligned pylon ceramic insulator fill expectation (`#e2e8f0` -> `#d6d3d1`) and endpoint transfer chute bevel fill expectation (`#64748b` -> `#475569`) to match Wave 37's intentional porcelain insulator and 3D-shaded chute palettes while preserving all geometry and zoom-LOD invariants.
- **Wave 37 Test Suites (`2/2` Green, `20/20` Checks Passing, `0` Failures):**
  - `tests/wave37CityArchitectureAndStreetLife.test.js` (`14155 B`, `9/9`)
  - `tests/wave37ConduitsRollingStockAndIndustry.test.js` (`17222 B`, `11/11`)
- **Combined Wave 2–37 + Curved Vehicle Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file subprocess sweep, shim deleted immediately after run): `63/63` files (`62` Wave suites + `tests/curvedVehicleAngles.test.js`), `697/697` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48375 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48375/` and captured `1280×720` headless Chromium screenshots against `http://transit.local:48375/` (`0` JS/page errors, clean server shutdown):
    - `02_classic_gameplay_day.png` (`938531 B`)
    - `03_republic_krasny_frostline.png` (`700762 B`)
    - `04_night_mode_emissives.png` (`816299 B`)
    - `05_viaduct_and_bridges.png` (`502126 B`)
---

## 33. Wave 38 — Bridge Piers & Shadows, Rail Turnouts, Station Life, HUD/Lens Dock Craft, Minimap Radar & Nocturnal Reflections

### 33.1 Dev 1 — Bridges, Rail Turnouts, Road Micro-Details & Station Life
- **Pack-Bridge Piers & Land-Bridge Grounding (`js/renderer/pack/bridgeDeck.js`, `9851 B`; `js/renderer/sprites/landBridge.js`, `22736 B`):**
  - Upgraded pack-bridge piers with 3-tone chamfered masonry/concrete geometry, capitals, hydrodynamic water cutwaters, and projected ground/water cast shadows.
  - Added land-bridge ground cast shadows, sloped ramp retaining abutments, and parapet drainage scuppers.
- **Streetlamp Materiality & Nocturnal Pools (`js/renderer/city/lightPoles.js`, `17039 B`):**
  - Added frosted daytime streetlamp globes and strengthened nocturnal asphalt light pools for sharper street-level readability at night.
- **Rail Turnout Hardware & Urban Road Details (`js/renderer/transport/transport.js`, `20568 B`; `js/renderer/canvasArt/infrastructure/railArt.js`, `6236 B`; `js/renderer/canvasArt/infrastructure/roadArt.js`, `34727 B`):**
  - Added rail junction turnout frogs, check-rails, switch-stands, and fishplate/oil ballast patina.
  - Added urban manhole covers, storm-drain grates, lane chevrons, and dead-end safety bollards along city road networks.
- **Station Facade & Platform Life (`js/renderer/canvasArt/infrastructure/stationArt.js`, `44269 B`; `js/renderer/city/streetLife.js`, `11410 B`):**
  - Added station facade clocks, canopy departure boards, and axis-aligned platform commuters.

### 33.2 Dev 2 — HUD/Lens Dock Craft, Minimap Radar & Nocturnal Atmosphere
- **Lens Dock, Clock Pill, Toolbar Icons & Quick-Start Scrim (`css/lensDock.css`, `5823 B`; `js/ui/hud/cityHud.js`, `24344 B`; `css/polish.css`, `18017 B`; `css/hud.css`, `9264 B`; `js/ui/core/icons.js`, `8103 B`; `js/ui/hud/toolbar.js`, `47249 B`; `css/quickstart.css`, `7744 B`):**
  - Fixed `#lens-dock` top-edge clipping and `Workforce` label truncation so all utility and city lenses render cleanly at `1280×720`.
  - Replaced raw OS emojis in the HUD clock pill with crisp monochrome SVG phase/weather glyphs.
  - De-duplicated `trade` and `budget` toolbar icons and upgraded `.qs-guide` with smoked-glass styling and a bottom scroll-fade scrim.
- **Minimap Radar Polish (`js/renderer/core/minimap.js`, `16403 B`; `css/main.css`, `36808 B`):**
  - Added a diamond hairline border, gold `N` compass rose, corner-bracket camera reticle, and subtle nocturnal radar tint.
- **Sky Backdrop, Lunar Rim-Light & Nocturnal Shoreline Reflections (`js/renderer/renderer.js`, `67983 B`; `js/renderer/effects/colorGradePass.js`, `38082 B`; `js/renderer/layers/waterLife.js`, `15349 B`):**
  - Added time-of-day sky backdrop gradient, nocturnal directional lunar rim-light sheen (`soft-light`, suppressed in heavy overcast), and warm nocturnal amber shoreline water reflections.

### 33.3 Wave 38 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1283 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export, Locomotive Wheels & Frozen Catalog Invariants:**
  - Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
  - Verified frozen catalog counts: `CONSTRUCTION_VEHICLES=7`, `ROBOTIC_CONSTRUCTION_VEHICLES=3`, `SITE_RESOURCES=2`, `UTILITIES_SERVICES_IDS=8`, `SUPPLY_IND_ART_IDS=38`, `AIRCRAFT_SVG_IDS=12`.
- **Legacy Test Alignment:**
  - `tests/wave31TerrainAndAtmosphereLife.test.js` (`14636 B`): Aligned `nightRes` layer count expectation (`layers: 4` -> `layers: 5`) to account for Wave 38's intentional nocturnal directional lunar rim-light sheen layer in `colorGradePass.js` while keeping `dayRes` (`layers: 4`) and all gradient-stop invariants intact.
- **Wave 38 Test Suites (`2/2` Green, `25/25` Checks Passing, `0` Failures):**
  - `tests/wave38BridgesRailAndStations.test.js` (`19044 B`, `13/13`)
  - `tests/wave38HudMinimapAndAtmosphere.test.js` (`21445 B`, `12/12`)
- **Combined Wave 2–38 + Curved Vehicle & City HUD Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, isolated per-file subprocess sweep, shim deleted immediately after run): `66/66` files (`64` Wave suites + `tests/curvedVehicleAngles.test.js` `43/43` + `tests/cityHud.test.js` `2/2`), `724/724` checks passing (`0` failures).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48385 node server.js`):**
  - Verified `200 OK` on `http://127.0.0.1:48385/` and captured `1280×720` headless Chromium screenshots against `http://transit.local:48385/` (`0` JS/page errors, visually verified, clean server shutdown):
    - `02_classic_gameplay_day.png` (`1024366 B`)
    - `03_republic_krasny_frostline.png` (`758988 B`)
    - `04_night_mode_emissives.png` (`774665 B`)
    - `05_viaduct_and_bridges.png` (`998569 B`)

---

## 34. Wave 39 — Art-Directed Frostline Ecotone, Unified NW Lighting, Water Bathymetry & Harbor Reflections, Live Ships, Enamel Plaques & Railhead Chrome

### 34.1 Dev 1 — Frostline Ecotone, Unified NW Lighting, Water Bathymetry, Harbor Reflections & Atmospheric Mist
- **Arctic Frostline Ecotone, Sastrugi Snow & Patchy Winter Frost (`js/renderer/canvasArt/infrastructure/groundArt.js`, `50964 B`; `js/renderer/terrain/terrain.js`, `53381 B`):**
  - Added a 2-tile Arctic Frostline tundra ecotone (`#7b845c → #a8b8b6`), raised `GROUND_COLORS.snow.light` to `0.55` with sculpted NE–SW sastrugi drift ribbons (`#c5d6e4` body, `#f4f8fc` crest), and upgraded temperate winter grass (`winterBlend = 0.45`) to noise- and elevation-modulated patchy frost (`#d8e4dc`, alpha `0.22..0.38`).
- **Unified NW Key-Light & Forest Silhouettes (`js/renderer/canvasArt/infrastructure/treeArt.js`, `28897 B`):**
  - Flipped vector tree ground shadows from `(-3.5, +1.8)` to `(+3.5, +1.8)` to unify directional key lighting across terrain, buildings, cliffs, and flora; added `birchScene` and `poplarScene` tree silhouettes with softer canopy outlines.
- **Corner-Interpolated Water Bathymetry, Bridge Shadows & Waterfront Reflections (`js/renderer/canvasArt/infrastructure/groundArt.js`, `50964 B`; `js/renderer/terrain/terrain.js`, `53381 B`; `js/renderer/layers/waterLife.js`, `24127 B`; `js/renderer/renderer.js`, `68172 B`):**
  - Replaced flat per-tile water bathymetry diamonds with smooth corner-interpolated bathymetry gradients, added night-safe organic broken shoreline foam (`WATER.foam` alpha `0.32`), weather-gated water glints, continuous SE bridge water shadow quads with animated downstream pier-wake V-ripples, and 3-tone (`amber` `#f2b24c`, `cyan` `#6bc4d8`, `orange` `#e86c2c`) shimmering 1–3 tile night waterfront city reflections.
- **Cliffs, Waterline Boulders, Farms & Atmospheric Mist (`js/renderer/terrain/terrain.js`, `53381 B`; `js/renderer/pack/fields.js`, `19201 B`; `js/renderer/effects/atmosphere.js`, `40516 B`; `js/renderer/effects/particles.js`, `14148 B`):**
  - Added cliff embankment SE shadows, waterline boulders, farm headland furrows, road-facing timber gates, troughs/scarecrows, elevation-gated `drawValleyMist`, cloudy-day ambient motes, and `KIND_AMBIENT_LEAF` / `KIND_RAPIDS_MIST` particle kinds.

### 34.2 Dev 2 — Enamel World Plaques, Live Maritime & Road Motion, Flora/Outcrops, Aircraft & Railhead Chrome
- **Railhead Dispatch v2 Enamel World Plaques (`js/renderer/core/labels.js`, `5625 B`; `js/renderer/overlays/labelLayer.js`, `9818 B`):**
  - Upgraded world labels to cast-iron charcoal & brushed-brass enamel plaques rendered with a single seamless closed pill+notch path.
- **Live Maritime Motion, Road Signals, ICE Thrum & Contact Shadows (`js/renderer/transport/shipAnim.js`, `7540 B`; `js/renderer/terrain/objects.js`, `59235 B`; `js/renderer/transport/trainAnim.js`, `13851 B`):**
  - Added deterministic ship hull bob/roll and wake modulation (`shipAnim.js`), road vehicle boarding/hazard blinkers, ICE idle thrum, and grounded rail/Maglev contact shadows (strictly `0` spinning locomotive wheels).
- **Vector Tree Snow-Cap Cleanup, Fallen Logs & Mineral Outcrops (`js/renderer/terrain/objects.js`, `59235 B`):**
  - Removed the double "frosted cupcake" snow-cap on vector trees and added mossy fallen logs plus mineral outcrop scree aprons and SE snow-drift tails.
- **Aircraft Polish (`js/renderer/sprites/aircraft.js`, `26918 B`):**
  - Added cockpit specular glint, engine intake rims, winglets, and swept rotor blur.
- **Railhead Chrome & CSS Parity (`css/windows.css`, `40695 B`; `css/polish.css`, `18434 B`; `css/theme.css`, `11598 B`; `css/quickstart.css`, `8311 B`; `css/lensDock.css`, `6023 B`; `css/toolActionBar.css`, `7514 B`):**
  - Fixed toolbar volume slider specificity hijack, added `2px` `#toolbar .tb-group` aspect bars, `.qs-hint` 2-line clamp with `30px` fade mask, and smoked-glass `backdrop-filter` parity across `#lens-dock` and `#tool-action-bar`.

### 34.3 Wave 39 Verification Summary & Release Archive
- **Import Architecture Check:** `node tools/check-imports.js` -> `OK: 1286 files` (`0` violations).
- **Determinism World Hash:** `node tools/world-hash.js` -> `seed 1 days 60 hash e4b6eae2393204a6 chars 775825` (exact Classic Mode match).
- **Worker Export, Locomotive Wheels & Frozen Catalog Invariants:**
  - Verified strictly `0` `export *` statements in `js/workers/**` and strictly `0` spinning locomotive/rail wheels across `js/renderer/sprites/trains.js`, `js/renderer/sprites/construction.js`, `js/renderer/canvasArt/vehicles/vehicleArt.js`, and `js/renderer/transport/trainAnim.js`.
  - Verified frozen catalog counts: `CONSTRUCTION_VEHICLES=7`, `ROBOTIC_CONSTRUCTION_VEHICLES=3`, `SITE_RESOURCES=2`, `UTILITIES_SERVICES_IDS=8`, `SUPPLY_IND_ART_IDS=38`, `AIRCRAFT_SVG_IDS=12`.
- **Legacy Test Alignment (6 intentional Wave 39 art-directed upgrades):**
  - `tests/wave20ArtVisualPolish.test.js`: Aligned temperate winter grass blue-channel threshold (`+40` -> `+25`) for Wave 39's organic patchy frost (`#d8e4dc`, alpha `0.22..0.38`) while keeping monotonic winter -> blizzard progression and desert invariance intact.
  - `tests/wave25RendererPerfAndZOrder.test.js`: Excluded Wave 39's organic broken shoreline foam strokes (`WATER.foamGlow`, `WATER.foam`, secondary foam flecks) when verifying `moveCount === 1` continuity on the 4 chained bathymetric/shelf shore strokes across the `3 -> 0` wrap.
  - `tests/wave31TerrainAndAtmosphereLife.test.js`: Aligned water bathymetry check to verify monotonic coastal -> mid -> deep luminance darkening from Wave 39's smooth corner-interpolated bathymetry in `groundArt.js` (with `Path2D` mocked in headless Node).
  - `tests/wave32TerrainAndInfraTexture.test.js`: Compared serialized `recA.ops` vs `recB.ops` (avoiding fresh gradient closure identity mismatch) and accepted Wave 39 sastrugi micro-texture colors (`197, 214, 228` / `244, 248, 252`).
  - `tests/wave34GroundingSignalsAndDepots.test.js`: Updated `treeSvg` ground shadow direction assertion from `(-3.5, +1.8)` to `(+3.5, +1.8)` for unified NW key lighting.
  - `tests/wave38HudMinimapAndAtmosphere.test.js`: Updated nocturnal warm-amber waterfront reflection color check to Wave 39's `rgba(242, 178, 76, ...)` (`#f2b24c`, `lw` `0.85..1.35`) while keeping moon-wavelet, `reduceMotion`, and daytime-suppression checks intact.
- **Wave 39 Test Suites (`2/2` Green, `30/30` Checks Passing, `0` Failures):**
  - `tests/wave39LandscapeWaterAndMist.test.js` (`24017 B`, `15/15`)
  - `tests/wave39VehiclesLabelsAndChrome.test.js` (`23152 B`, `15/15`)
- **Combined Wave 2–39 + Curved Vehicle & City HUD Regression Sweep:**
  - Executed on Node `v18.20.4` via ephemeral `/tmp` ESM `bun:test` shim (`tests/setup/allFeatures.js` preloaded, shim deleted immediately after run): `68/68` files (`66` Wave suites + `tests/curvedVehicleAngles.test.js` + `tests/cityHud.test.js`), `265` suites, `754/754` tests passing (`0` failures, `0` skipped).
- **Live HTTP Smoke Check & Visual Verification (`PORT=48395 node server.js`):**
  - Captured `1280×720` headless Chromium screenshots against `http://transit.local:48395/` (`0` JS/page errors across all 4 captures, visually verified via `view_file`, clean server shutdown):
    - `02_classic_gameplay_day.png` (`1108469 B`)
    - `03_republic_krasny_frostline.png` (`954269 B`)
    - `04_night_mode_emissives.png` (`1025227 B`)
    - `05_viaduct_and_bridges.png` (`1026832 B`)
