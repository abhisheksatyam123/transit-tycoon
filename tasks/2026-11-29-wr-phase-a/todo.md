# W&R Phase A (parallel): R3.1 exact cargos, R4 material construction, R4.1 distribution/warehouses
- Status: done
- Created: 2026-11-29
- Goal: "start working in parallel and keep updating" — execute docs/SPEC_COUNTRY_MANAGEMENT.md section 4 Phase A.

## Tasks
- [x] T0 [lead] pre-register settings materialConstruction, distributionOffices (default false, Republic true) in settings.js/settingsGroups.js/republicMode.test.js — 18 tests pass
- [x] T1 [sub deepseek] R3.1 exact supply cargos + ship/air bridge (files: js/config/cargos.js, js/simulation/supplyFreightBridge.js, tests/supplyCargoExact.test.js)
- [x] T2 [sub deepseek] R4 material construction (files: js/simulation/constructionSites.js NEW, js/simulation/cityBuildings.js, js/ui/windows/buildingInspector.js, tests/materialConstruction.test.js)
- [x] T3 [sub deepseek] R4.1 distribution offices + warehouses (files: js/config/supplyBuildings.js, js/config/supplyChain.js (recipes untouched), js/simulation/distribution.js NEW, js/simulation/game.js hook, tests/distribution.test.js)
- [x] T1b [sub deepseek] fleet can carry new supply cargos (vehicles.js, ships.js, refit.js filter, ui/cargo.js)
- [x] T4a [sub deepseek] bridge + purposefulTraffic deliver to sites (priority) / consumers / warehouses (overflow); stations accept site+warehouse cargo
- [x] T4 [lead] integrate: bridge delivers to construction sites + warehouses; full suite; simulate-city determinism; browser
- [x] T5 [sub deepseek] PLAYER_GUIDE + spec status update

## Systems
- File ownership (parallel safety): T1 owns cargos.js + supplyFreightBridge.js; T2 owns cityBuildings.js + buildingInspector.js + constructionSites.js; T3 owns supplyBuildings.js + distribution.js + game.js. supplyChain.js / settings.js / settingsGroups.js are read-only for all (lead only).
- Existing: game.js:290-291 runs tickSupplyChain then syncSupplyStations each supply cycle; cityBuildings.js:294-335 placement (stage 0 when staged, consumeBuildingMaterials bonus :320), :359-400 per-tick staged progress; bridge isFreightStation rail/truck only (supplyFreightBridge.js:84-97); per-building storage helpers in supplyChain.js (STORAGE_CAP, creditBuildingStorage, recomputeStockpileAggregate, physicalResourcesEnabled).

- T1 result: SUPPLY_ONLY_CARGOS BAUX ALUM CONC ELEC VEHI CGDS (js/config/cargos.js:59-74, in CARGO_BY_ID only, not CARGOS); exact maps + dock/airport bridging gated by physicalResources (supplyFreightBridge.js:78-121,187-199). Gap: no vehicle model lists them (refit.js:26,82 exact-id membership) -> T1b.
- T3 result: LOGISTICS_BUILDINGS warehouse (2x2, cap 400) + distribution_office (2x1, radius 12, 40 units/cycle) in js/config/supplyBuildings.js:222-283, merged into CITY_BUILDINGS by lead; js/simulation/distribution.js tickDistribution hooked at game.js:293. Bridge ignores non-recipe buildings (warehouses) -> T4.
- T2 result: js/simulation/constructionSites.js (site {required,delivered}, qty=round(BUILDING_MATERIAL_BONUS*w*h*2), IMPORT_MARKUP 1.25 -> steel $163 concrete $119, findSiteNear, drawSiteFromStorages when physical off); cityBuildings.js caps progress at allowance; inspector Materials row + Buy imports button; 16 tests.
- T1b result: refit.js SUPPLY_CARGO_EXTRAS by class (COAL/IORE->BAUX,CONC; STEL->ALUM; GOOD->ELEC,VEHI,CGDS) via effectiveCargos(cargos,state) only when physicalResources on; state threaded through buy/refit/autorenew/orders + UI lists; static catalogue untouched; 18 tests incl. bauxite mine->train->smelter storage.
- Lead browser check (Republic): office_block site stays 0% for 20 days, Materials row 'Steel 0/24, Building Materials 0/24', Buy imports ($6768) completes it; Workers row now hidden on unfinished sites.
- T4a result: onStationSupplyDelivery priority site (BRIDGE_RADIUS+3) > recipe consumer > warehouse, overflow passes down; syncSupplyStations sets accepts for site needs/warehouses (lead: site reach aligned to +3); warehouses never load stock to stations; purposefulTraffic freight_supply same priority; 12 tests.

## Result
- Not committed. Verification: full bun test 3851 pass / 0 fail (artifacts/full-suite.log, 504 files); check-imports OK 1102; simulate-city seed 7 all Phase A settings -> determinism MATCH (and MATCH with no settings); browser Republic: site 0% for 20 days, Materials row, Buy imports ($6768) completes (artifacts/phase_a_site.png), 0 page errors; headless loop: coal mine -> distribution office -> steel mill + warehouse.
- Follow-ups: no bulk ship model (ship_cargo is GOOD class only); towns supply workers from a single point at the town centre so a mine >10 tiles away gets 0 workers without transit; R5 merge economies needs owner decision (replace vs hide classic industries).

## Log
- 2026-11-29 14:11 [lead] task created, T0 done
- 2026-11-29 14:12 [lead] T1/T2/T3 launched in parallel (deepseek); spec section 8 progress log added
- 2026-11-29 14:17 [sub T3] distribution.js + LOGISTICS_BUILDINGS (warehouse 2x2 cap 400, distribution_office 2x1 jobs 20 r12 cap40) + game.js hook; 13 new tests pass, 50 targeted pass, simulate-city MATCH with and without settings; cityBuildings.js merge (+ renderer/inspector rows) left for lead
- 2026-11-29 14:17 [sub] done (opencode-go:deepseek-v4.1-flash): T3 distribution offices
- 2026-11-29 14:18 [lead] T3 reviewed; merged LOGISTICS_BUILDINGS into js/config/cityBuildings.js, catalog count tests 36->38
- 2026-11-29 14:19 [sub T1] R3.1 exact supply cargos: SUPPLY_ONLY_CARGOS (BAUX/ALUM/CONC/ELEC/VEHI/CGDS) in cargos.js merged only into CARGO_BY_ID; bridge exact maps when physicalResources on + dock/airport wiring (air=ELEC only); tests/supplyCargoExact.test.js 18 pass; 274 related tests pass; simulate-city seed7 MATCH with and without settings; vehicle/ship/aircraft cargo lists still need the new ids (not owned)
- 2026-11-29 14:20 [sub T2] R4 material construction done: constructionSites.js (site requirements/delivery/imports/draw), cityBuildings.js staged gating, inspector Materials row + Buy imports, 16 tests pass; 47-file grep suite 342 pass; simulate-city determinism MATCH
- 2026-11-29 14:20 [sub] done (opencode-go:deepseek-v4.1-flash): T1 exact supply cargos
- 2026-11-29 14:20 [sub] done (opencode-go:deepseek-v4.1-flash): T2 material construction
- 2026-11-29 14:21 [lead] inspector Storage row shows warehouse/office stock with storageCap; distribution_office renderer style; T4a + T1b running
- 2026-11-29 14:30 [sub T1b] fleet supply cargos: refit.js supplyCargoExtras/effectiveCargos (COAL/IORE->BAUX+CONC, STEL->ALUM, GOOD->ELEC/VEHI/CGDS) + refitCargos(v,state); state threaded through resolvePurchase/buyVehicle/addWagons/addWagonModel/autorenew/order refit/autoRefit; buy+refit UI lists and ui/cargo.js use effective/CARGO_BY_ID; COST_INDEX entries; tests/supplyCargoFleet.test.js 18 pass, 3-file 50 pass, 128 refit/buy files 1071 pass, imports OK, simulate-city seed7 MATCH with/without physicalResources+workforce
- 2026-11-29 14:30 [sub] done (opencode-go:deepseek-v4.1-flash): T1b fleet carries supply cargos
- 2026-11-29 14:31 [sub T4a] bridge->sites/warehouses wired: onStationSupplyDelivery priority site(materialConstruction, both storage modes, BRIDGE_RADIUS+3)->consumer->warehouse(distributionEnabled, BRIDGE_RADIUS) with overflow; syncSupplyStations marks site-need + all-supply-cargo accepts (warehouse stock never loaded back); purposefulTraffic freight truck delivers to site first then consumer then warehouse; exports findWarehouseNear/creditWarehouseStorage from supplyFreightBridge; tests/phaseAIntegration.test.js 12 new tests; 113 targeted pass, check-imports OK, simulate-city seed7 MATCH with and without settings
- 2026-11-29 14:32 [sub] done (opencode-go:deepseek-v4.1-flash): T4a bridge->sites/warehouses
- 2026-11-29 14:33 [lead] T4a reviewed (site accepts radius aligned to BRIDGE_RADIUS+3), spec progress table updated, full suite running, T5 docs launched
- 2026-11-29 14:41 [sub T5] PLAYER_GUIDE Phase A: materialConstruction/distributionOffices in play-style row + Republic bullet + both settings tables (Off/Off); new subsections Construction from materials and Warehouses and distribution offices; both city-building tables 36->38 with Warehouse 2x2 $22k/40j and Distribution Office 2x1 $16k/20j; cargo table + exact BAUX/ALUM/CONC/ELEC/VEHI/CGDS ids, refit classes, dock/airport bridging, site-first delivery/supply-truck priority; coverage identical (settings 175/175, cityBuildings 36/36 stale), anchors/table columns clean
- 2026-11-29 14:42 [sub] done (opencode-go:deepseek-v4.1-flash): T5 guide for Phase A
- 2026-11-29 14:44 [lead] Phase A done and verified; pre-registered citizenNeeds + powerGrid for next wave
