# Fact-check: docs/SPEC_COUNTRY_MANAGEMENT.md §2, §3 "Have", §7

Date: 2026-11-29. Method: read code + `bun` imports of the config modules + greps + full `bun test` run
(`artifacts/bun-test.log`) + `bun tools/simulate-city.js --seed 1 --years 1`. Every row below was produced by a
command in this report's session; line numbers are HEAD working tree (R1–R3 are uncommitted).

Verdicts: **OK** = matches code; **WRONG** = false, correction given; **PARTIAL** = partly true / true count with a
wrong description; **UNVERIFIABLE** = no code evidence either way.

## 2.1 Platform

| Claim | Verdict | Evidence |
|---|---|---|
| Plain JS ES modules, Canvas 2D isometric, Bun dev server `server.js`, `bun run build:web` → `dist/` | OK | `find js -name '*.js'` 519 files; `js/main.js:1-45` ES imports; `index.html:22` `<canvas id="world">`; `server.js:54` `Bun.serve`; `package.json` `"build:web": "bun tools/build-web.js"`, `tools/build-web.js:1-8` |
| ~97k lines JS | OK | 97,592 lines across 519 `.js` files |
| simulation 198 files / 43.7k (incl. `loco/`, `scenarios/`) | OK | 198 files, 43,700 lines |
| renderer 148 / 25.9k | OK | 148 / 25,915 |
| UI 144 / 21.6k | OK | 144 / 21,568 |
| config 21 / 3.8k | OK | 21 / 3,793 |
| workers 4 / 1.5k | OK | 4 / 1,531 (`simKernels, simPool, simWorker, trafficRouteQueue`) |
| 499 test files | OK | `find . -name '*.test.js'` = 499 |
| 3774 tests, all passing | OK | `artifacts/bun-test.log`: `3774 pass`, `0 fail`, `Ran 3774 tests across 499 files` |
| `bun test`, ~5.5 min | PARTIAL | measured `[374.04s]` = 6.2 min on this machine; "~5.5 min" is optimistically low but same order |
| Headless `simulate-city.js --seed N --years N --settings k=v,…` with monthly KPIs, invariants, save/load determinism | OK | `tools/simulate-city.js:18-24`; run printed `== invariants == all ok` and `== determinism (save/load, 30 days) == MATCH` |
| Whole state as JSON (`js/simulation/save.js`), packed formats for real-map scenarios, autosave, save slots | OK | `js/simulation/save.js:20-22` (random worlds classic, scenario saves pack tiles `tiles-rle-v1` line 551, traffic `rle:1`), `js/ui/windows/saveLoad.js:2` (slots 1-3 + autosave), `js/ui/autosavePrefs.js` |
| 178 settings in `DEFAULT_SETTINGS` (`js/simulation/settings.js`), grouped in `js/ui/settingsGroups.js` | OK | script counted 178 top-level keys; `js/ui/settingsGroups.js` has exactly 178 `key:` entries and its header says every DEFAULT_SETTINGS key belongs to one group |
| Random maps 64–192 per side (`js/ui/windows/newGame.js:94`) | OK | `newGame.js:94` `const SIZE_IDS = ['64','96','128','160','192']`; height same list at :88-93 |
| Real-map scenarios Moscow, Tokyo, Mumbai, London (`js/simulation/scenarios/index.js`) | OK | `index.js:11-17` lists random + moscow/tokyo/mumbai/london |
| Scenario editor | OK | `js/simulation/scenarioEditor.js`, `js/ui/windows/scenarioEditor.js` |
| 4 climates (temperate, sub-arctic, sub-tropical, toyland) | OK | `newGame.js:167` four options (`temperate/arctic/tropic/toyland`); `js/ui/newGamePrefs.js:97`; `js/simulation/climate.js` isArctic/isTropic/isToyland |

## 2.2 Transport

| Claim | Verdict | Evidence |
|---|---|---|
| Modes: road (bus/truck/tram), rail, metro, ships, aircraft/airports | PARTIAL | all exist, but **metro is not a separate mode**: it is rail track tagged `metro` (`js/simulation/headwaySpacing.js:45`, `js/ui/windows/metro.js:45`, set by the Moscow scenario `js/simulation/scenarios/moscow.js:332`); there is a metro EMU engine (`js/config/vehicles.js:188`) but no metro-only track/vehicle class in the buy catalogue |
| 24 engines | WRONG | **23** engine models (`ALL_VEHICLE_MODELS` engine=23; the 24th `kind: 'engine'` grep hit is the header comment `js/config/vehicles.js:5`) |
| 30 wagons, 34 trucks, 13 buses, 7 trams | OK | import counts: wagon 30, truck 34, bus 13, tram 7 |
| plus 10 aircraft and 3 ships | PARTIAL | `js/config/aircraft.js` 10 and `js/config/ships.js` 3 are correct **per file**, but the playable catalogue adds 2 more of each (`vehicles.js:193-197`: `ship_hydrofoil, ship_panamax, air_turboprop, air_widebody_ng`), so the totals are **12 aircraft / 5 ships** |
| operations: orders, conditional orders, timetables, shared orders, groups, autoreplace, autorenew, servicing, breakdowns, refit, cargodist | OK | `js/simulation/{orders,condOrders,ttSchedule,sharedOrders,cmdGroup,autoreplace,autorenew,service,refit,cargodist}.js`; breakdowns/reliability in `js/simulation/vehicleLife.js` + `js/simulation/loco/vehicle.js` (grep "breakdown") |
| road traffic: private cars w/ trip purposes, congestion, signals, lane control, rush hours, weather, transit-to-car mode shift | OK | `purposefulTraffic.js`, `trafficTrips.js`, `laneControl.js` ("Per-tile variable road lane counts (1-6 lanes)"), `trafficSignals.js`, `js/simulation/traffic.js:490` rush-hour weather factor, `traffic.js:156` `transitModeShiftShare` |
| AI rivals for bus, rail, freight, air, ship; shares, subsidies, exclusive rights | OK | `js/simulation/aiCompanies.js:10-11` (bus, truck freight, rail, ship, air routes), `aiAir.js/aiRail.js/aiShip.js/aiFreight.js`, `shares.js`, `subsidies.js`, `settings.js:363` + `townAuthority.js:194-207` exclusive rights |

## 2.3 Economy

| Claim | Verdict | Evidence |
|---|---|---|
| 38 OpenTTD-style industries (`js/config/industries.js`) | PARTIAL | `INDUSTRY_BY_ID` = 38 across 4 climate arrays (10 temperate + 6 extra + 11 tropic + 11 toyland, `industries.js:5,31,50,74`); a **temperate map only uses 10 (+6 extra)**, `js/simulation/industries.js:225-228` |
| 31 cargos (`js/config/cargos.js`) | OK | `CARGOS.length` = 31 (`cargos.js:5`) |
| Cargo payment depends on distance and time | OK | `cargos.js:2-8` basePay/days1/days2; `js/simulation/loco/economy.js:94-119` `calculateDeliveredCargoPayment(... distance, numDays)` |
| 11 resources | OK | `SUPPLY_RESOURCES` 11 (`supplyChain.js:12-31`) |
| 16 recipes in 3 tiers (`js/config/supplyChain.js:39-58`) | **WRONG** | **14 recipes**: `BUILDING_RECIPES` keys = 14 (tier1 5, tier2 6, tier3 3), `js/config/supplyChain.js:39-58`. Line range is right, count is not |
| Only 4 recipes with export revenue (bakery, auto workshop, car factory, logistics hub) | OK | exactly 4 `exportValue`: `bakery_cafe` (120), `auto_workshop` (650), `car_factory` (2100), `logistics_hub` (580) — `supplyChain.js:52,56,57,58`; unique producer of revenue `js/simulation/supplyChain.js:372-376` (`creditCompany(state.company, rev, 'commerce')`) |
| Default: one global stockpile `state.supplyChain.stockpile`, cap 500 | OK | `js/simulation/supplyChain.js:18` `MAX_STOCKPILE = 500`; production caps per resource at 500 while `physicalResources` off (`:355-365`). Note: 500 is **per resource**, not one shared cap |
| These are player-placed city buildings | OK | supply ids merged into `CITY_BUILDINGS` (`js/config/cityBuildings.js:1,574`); placed with the city-building tool |
| Freight bridge loads output onto rail or truck stations within 6 tiles | OK | `supplyFreightBridge.js:31` `BRIDGE_RADIUS = 6`; only `st.kinds.rail || st.kinds.truck` accepted (:87-93, :118) |
| Deliveries credited to consumers | OK | `onStationSupplyDelivery` + `CARGO_TO_SUPPLY_MAP` (`supplyFreightBridge.js:57-…, 271-330`) |
| Lossy map: bauxite→IORE, aluminium→STEL, electronics/vehicles/consumer goods→GOOD | OK | `supplyFreightBridge.js:38-50`: iron_ore+bauxite→IORE, steel+aluminum→STEL, concrete→BMAT, packaged_food→FOOD, electronics+vehicles+consumer_goods→GOOD (11 resources → 7 cargo ids) |
| Finance: one balance, loans, inflation, ledger by income type (`finances.js`), bankruptcy, company value | PARTIAL | loans/inflation/ledger/bankruptcy/company value all exist, but there is **no `js/simulation/finances.js`**: the file is `js/ui/windows/finances.js` (UI window). Ledger data model: `js/simulation/economy.js:40-70` (`ledger.current.byType`) + `closeLedgerMonth` `economy.js:173-187`; bankruptcy `js/simulation/loco/company.js:19` `BANKRUPT_MONTHS = 9`; company value `:74` |

## 2.4 City and society

| Claim | Verdict | Evidence |
|---|---|---|
| Towns grow by themselves; local authority ratings/actions (`townAuthority.js`) | OK | `js/simulation/townGrowth.js`, `townAuthority.js` |
| 27 residential/commercial/office/civic/farm types (`cityBuildings.js`) | PARTIAL | `CITY_BUILDINGS` = **36** including the 9 supply/research buildings; 27 is the remainder (9 residential + 4 commercial + 2 office + 5 civic + 2 agriculture + **5 industrial factories**). The sentence omits the 5 factories (auto_workshop, car_factory, food_plant, logistics_hub, electronics_fab) and says "farm" instead of agriculture |
| 9 supply/research types (`supplyBuildings.js`) | OK | `SUPPLY_AND_RESEARCH_BUILDINGS.length` = 9 (6 industrial + university/research_lab/tech_campus) |
| Placed directly or by zoning with R/C/I demand (`cityDemand.js`) | OK | `js/simulation/cityDemand.js:17` WORKER_SHARE, zoning auto-develop `zoning.js:257,298` gated by `rciDemand` |
| Happiness: health, education, recreation, environment scores per town + tax penalty (`cityServices.js:240`) | **WRONG/incomplete** | `computeCityHappiness` is at `cityServices.js:240`, but overall is **5 components + tax**: health 0.25, education 0.20, recreation 0.15, environment 0.25, **traffic 0.15** (`cityServices.js:410-417` and town `:333-340`); the doc omits the traffic score (`:292-299`) |
| Happiness drives growth (`happinessGrowth.js`) | OK | `applyHappinessGrowth` sets `town.happiness` + `town.buildSpeed` (`happinessGrowth.js:44-58`) |
| City budget: `serviceUpkeep.js` + `cityBudget.js` | OK | `js/simulation/serviceUpkeep.js:17,29`, `js/simulation/cityBudget.js:36-94` (`taxHappinessDelta`, `monthlyTaxIncome`) |
| Environment: road noise + industrial pollution maps with overlay (`environment.js`) | OK | `js/simulation/environment.js:2-3,112-117` `computeEnvironmentMap`; overlay toggle in `js/ui/toolbar.js` (`environmentOverlay`) |
| 5 city events (`cityEvents.js`) | OK | `CITY_EVENT_CATALOG` = 5: stadium_match, tech_expo, heavy_blizzard, steel_boom, transit_festival (`cityEvents.js:48-88`) |
| contracts (`contracts.js`) | OK | `js/simulation/contracts.js:33-253` |
| 11 techs (`techTree.js`) | OK | `TECH_TREE` = 11 (`js/config/techTree.js:21-151`) |
| Scenario objectives and goals | OK | `goals.js`, `objective.js`, `randomGoals.js` |
| Staged construction with crews/animated vehicles; steel+concrete speed 1.35× but not required (`BUILDING_MATERIAL_BONUS`) | OK | `stagedConstruction` (`settings.js:18`); `constructionManager.js:40-46,171-190`; `CONSTRUCTION_VEHICLES` (`js/config/constructionVehicles.js:10-17`); `MATERIAL_SPEED_MULTIPLIER = 1.35` (`supplyChain.js:21`), 7 categories `speedMultiplier: 1.35` (`config/supplyChain.js:66-73`); when materials are short `consumeBuildingMaterials` returns `speedMultiplier: 1.0` (`:422-424`) and construction continues |

## 2.5 R1–R3 table

| Claim | Verdict | Evidence |
|---|---|---|
| R1 `republicMode` + `REPUBLIC_MODE_SETTINGS`; no AI rivals/subsidies/town self-growth/zoning/town founding/local authority/city taxes/RCI; staged construction on | OK | `settings.js:432-445`: republicMode true, workforce/physicalResources/stagedConstruction true, subsidies false, exclusiveRights false, fundBuildings false, aiCompanies 0, townGrowthRate 'none', placeHouses false, cityTaxes false, rciDemand false; zoning tool + foundTown + subsidies hidden `js/ui/toolbar.js:125-136`; local authority row hidden `js/ui/windows/town.js:44,49`; R/C/I pill hidden `js/ui/cityHud.js:138-140` |
| R1 refs `settings.js`, `newGamePrefs.js`, `toolbar.js`, `town.js`, `cityHud.js` | OK | all exist (`newGamePrefs.js:184-216` picks the preset) |
| R2 workers = 60% of residents | OK | `js/simulation/cityDemand.js:17` `WORKER_SHARE = 0.6`, used `workforce.js:39,44` |
| R2 foot reach ≤10 tiles or transit link (two stations via one vehicle's orders) | OK | `workforce.js:22` `WALK_RADIUS = 10`; transit link built from vehicle orders :83-110 |
| R2 output scales with staffed share; nothing produced without workers | OK | `js/simulation/supplyChain.js:307-318` (`ratio <= 0` → skip + 'no workers' shortage) |
| R2 Inspector "Workers" row | OK | `js/ui/windows/buildingInspector.js:70-72,159-161` |
| R3 storage cap 100 per resource | OK | `supplyChain.js:55` `STORAGE_CAP = 100`, enforced :85,328 |
| R3 factories use only own stock; global stockpile read-only total | OK | `supplyChain.js:342-365` uses building storage when `physicalResources`; aggregate `recomputeStockpileAggregate` :91-112 |
| R3 goods move only by freight vehicles | PARTIAL | only rail/truck stations load factory output (`supplyFreightBridge.js:118,212-227`), but ships/aircraft are not wired; wording overstates a general rule |
| R3 refs `supplyChain.js`, `supplyFreightBridge.js`, `purposefulTraffic.js`; Inspector "Storage" row | OK | `purposefulTraffic.js:13,115`; `buildingInspector.js:74-76,167-174` |

## §3 "Have" column

| Row | Verdict | Note |
|---|---|---|
| G1 two economies + lossy mapping | OK | §2.3 above |
| G2 11 resources, 3 tiers | OK | 11 resources, tiers 1/2/3 in `SUPPLY_RESOURCES` |
| G3 staged crews; materials only speed up | OK | `consumeBuildingMaterials` is optional (`supplyChain.js:423`) |
| G4 stations, depots, freight-bridge radius | OK | `BRIDGE_RADIUS = 6`; depots in `state.depots`/`cmdVehicle` |
| G5 happiness from services+environment; workers commute | OK (understated) | happiness also includes **traffic** and city taxes; residents already consume FOOD/WATER for growth in arctic/tropic towns (`townGrowth.js:28,50-51`, `ui/windows/town.js:165-172`) |
| G6 town growth formula; flat population in Republic | OK | `townGrowth.js`; `REPUBLIC_MODE_SETTINGS.townGrowthRate='none'` |
| G7 "None (OpenTTD electrified rail only)" — no power grid/water/sewage/heating/waste | OK | no matches for `powerGrid|powerLine|sewage|heating|waste` in `js/`; electrification only: `js/simulation/cmdElectrify.js`, `ELECTRIC_VEHICLE_MODELS` |
| G8 export revenue from 4 recipes into company balance | OK | `supplyChain.js:372-376`; 4 `exportValue` recipes |
| G9 one company balance, loans | OK | `js/simulation/economy.js:37-125`; `prices.js:55` max loan |
| G10 health, education, parks coverage | OK (understated) | also education level from research (`techTree.js:10-16`, `cityServices.js:302,324`) |
| G11 192×192 max random map | OK | `newGame.js:94` |
| G12 Supply Chain window, City Analytics, inspectors | OK | `js/ui/windows/supplyChain.js`, `js/simulation/cityAnalytics.js`, `js/ui/windows/buildingInspector.js` |
| G13 vehicles bought with money, unlimited fuel | OK | `buyVehicle.js`; no fuel system (only a renderer regex mentioning "fuel" in a cargo-name test, `renderer/layers/traffic.js:135`) |

## §7 open issues

| Claim | Verdict | Evidence |
|---|---|---|
| `dist/` predates R1–R3, rebuild before deploying | OK | `dist/build.json`: `commit f0f10ff, builtAt 2026-11-28`; greps for `republicMode`/`workforce`/`physicalResources` in `dist/js/*` = 0 hits; R1–R3 are uncommitted (`git status`: `?? js/simulation/workforce.js`, modified `settings.js/supplyChain.js/supplyFreightBridge.js/newGamePrefs.js`) |
| Producers fill 100-unit storage in ~4 game days | OK (approx) | 96 ticks/day (`constants.js:24`), cycle 24 ticks (`supplyChain.js:15`) → 4 cycles/day × 6 units (`iron_mine/coal_mine/grain_farm`) = 24/day → 100/24 ≈ 4.2 days; slower producers (bauxite 5/cycle ≈ 5 d, greenhouse 3/cycle ≈ 8.3 d) |
| Modern bus-station style in data, not selectable from any tool | OK | data `js/config/stationTypes.js:23` (`bus` → `modern`, 1975); the only style picker is rail-only, `js/ui/tools/station.js:84` `availableStyles('rail', year())`; `cmdStation.js:213` would accept bus styles but no UI passes one |

## WRONG items (to fix in the spec)

1. **§2.3 "16 recipes"** → **14 recipes** (`js/config/supplyChain.js:39-58`: tier1 5, tier2 6, tier3 3).
2. **§2.2 "24 engines"** → **23** (`ALL_VEHICLE_MODELS` engine count 23; the 24th grep hit is the header comment at `js/config/vehicles.js:5`).
3. **§2.2 "plus 10 aircraft and 3 ships"** → per-file counts are 10/3 (`aircraft.js`, `ships.js`), but the in-game catalogue is **12 aircraft / 5 ships** (`vehicles.js:193-197` adds 2 of each).
4. **§2.4 happiness components** → the overall score has **5 components + tax**: health .25, education .20, recreation .15, environment .25, **traffic .15** (`cityServices.js:333-340, 410-417`); the spec omits traffic (line 240 for the function is correct).
5. **§2.3 "ledger by income type (`finances.js`)"** → there is no `js/simulation/finances.js`; it is `js/ui/windows/finances.js` (UI) and the ledger model is `js/simulation/economy.js:40-70` / `closeLedgerMonth` `:173-187`.
6. **§2.4 "27 residential, commercial, office, civic and farm types"** → the 27 count is right but the list is incomplete/wrong: the 27 include **5 industrial factories** and the category is `agriculture`, not "farm"; `CITY_BUILDINGS` overall = **36** (27 + the 9 supply/research merged at `cityBuildings.js:574`).

## PARTIAL / worth a footnote (not outright false)

- 38 industries: catalogue total; a temperate map uses 10 (+6 extra) — `industries.js:5,31` + `simulation/industries.js:225-228`.
- "metro" listed as a mode: metro is rail track tagged `metro` (+ `eng_metro_emu`), not a separate mode.
- Test duration ~5.5 min: measured 374 s (6.2 min).
- Stockpile "cap 500": per-resource cap, not a single global cap.
- R3 "goods move only by freight vehicles": bridge is rail/truck only; ships/aircraft are not wired, so the general claim is stronger than the code.

## UNVERIFIABLE

- "OpenTTD/OpenLoco parity is the long-standing focus" (§2.2 intro) — intent statement, no code evidence.
- "~97k lines" is a rounded figure (exact 97,592) — OK as an approximation; the per-directory breakdown is exact.
- §3 G5/G10 "Have" wording is a judgement of completeness, not a checkable constant; the sub-facts are correct but understate traffic-happiness, education level and climate growth needs.

## Omissions: existing systems relevant to a Workers-&-Resources game

1. **Recessions** — `js/simulation/recession.js:1-7`: deterministic macro cycles that halve industry/town production and passengers (`economyRecessions` setting). Relevant to G9/G13 but absent from the spec.
2. **Variable industry production via farm fields** — `js/simulation/farmFields.js:1-9,72,88`: a farm's output scales with the number of field tiles; `ind.productionRate` drives output (`loco/industry.js:203`). G2 treats production as fixed recipes.
3. **Renewable forest growth** — `js/simulation/treeGrowth.js:1-9`: monthly tree spread feeds the wood chain; a resource that regenerates is missing from G2.
4. **Disasters/accidents** — `js/simulation/disasters.js:3-10` (zeppelin blocks a runway, UFO destroys a road vehicle), `planeCrash.js`, `trainCollision.js`: infrastructure risk/insurance angle absent from G13.
5. **Headway spacing and unbunching** — `js/simulation/headwaySpacing.js:1-10`, `unbunch.js:1-8`: automatic dispatch/hold control at stations; G4 only mentions warehouses/distribution.
6. **Vehicle ageing, reliability and depreciation** — `js/simulation/vehicleLife.js:1-5` + `loco/vehicle.js`: fleet upkeep economics (beyond fuel) already modelled; G13 mentions only fuel.
7. **Climate growth requirements (food/water consumption)** — `js/ui/windows/town.js:165-172`, `js/simulation/townGrowth.js:28,50-51`: desert towns need FOOD and WATER delivered, arctic towns need FOOD; a partial "citizens consume goods" system exists that G5 calls missing.
8. **Airport ground operations** — `js/simulation/airportGround.js:25-26`, `airportHold.js`, `airportFsa.js`: runway occupancy, holding stacks and per-type terminal limits; relevant to border/trade capacity in G8.
9. **Per-company vehicle limits** — `js/simulation/vehicleLimit.js:1-6`: max trains/road vehicles/aircraft/ships per owner (rivals obey too); a hard capacity constraint relevant to G11 scale.
10. **Education level feeding happiness/tech effects** — `js/config/techTree.js:10-16` (`RESEARCH_BUILDING_YIELDS`), `js/simulation/cityServices.js:302,324` (educationLevel weights 30% of a town's education score), `js/simulation/environment.js:156` + `cityBuildings.js:373` (tech bonuses to pollution/noise/build speed). G10 says "universities producing skilled workers" is missing, but an education level and its effects already exist.

## Reproduce

- counts: `bun tasks/2026-11-29-country-spec/artifacts/{counts,counts2,cityb,cityb2,ind,eng}.mjs`
- tests: `artifacts/bun-test.log` (3774 pass / 0 fail / 374.04 s)
- harness: `bun tools/simulate-city.js --seed 1 --years 1` → invariants all ok, determinism MATCH
