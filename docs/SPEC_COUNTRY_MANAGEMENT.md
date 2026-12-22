# Singularity: current capabilities and the road to a country management game

Status: draft spec, 2026-11-29. Target: a *Workers & Resources: Soviet Republic*–style game, where you run a whole
country's economy, logistics and population as the state. The full player-facing feature list is in
[PLAYER_GUIDE.md](PLAYER_GUIDE.md) and module contracts are in [ARCHITECTURE.md](ARCHITECTURE.md). This document only
summarises them and plans the gap.

---

## 1. Goal

**Vision.** The player plans and builds a self-sufficient country: mines, farms and factories; the roads, rail and
utilities that connect them; housing and services for the people who work there; and trade across the border. Nothing
appears for free. Goods exist in a place and move by vehicle, workers must physically reach their jobs, and buildings
are built from delivered materials.

**Design principles** (already followed in the code base, kept for every new system):
1. **Opt-in settings, unchanged defaults.** Each country-game system is a setting (default off) that the **Republic**
   play style turns on. Classic (OpenTTD-like) and City sim games and their saves stay byte-identical.
2. **Deterministic simulation.** No `Math.random`, no DOM in `js/simulation/`. Iteration happens in id or array order.
   Save, load and replay must give the same state (`bun tools/simulate-city.js` checks "determinism MATCH").
3. **Aggregates before agents.** Model pools and flows (workers per building, storage per building) rather than
   individual citizens, so large maps stay fast in a browser.
4. **Every system is visible.** Each new rule gets an inspector row, an overlay or a window entry, plus a
   PLAYER_GUIDE section.

---

## 2. Current capabilities (verified 2026-11-29)

### 2.1 Platform
| Area | State |
|---|---|
| Stack | Plain JS ES modules in the browser, Canvas 2D isometric renderer, Bun dev server (`server.js`), web build `bun run build:web` → `dist/` |
| Size | ~97k lines of JS: simulation 198 files / 43.7k lines (incl. `loco/` OpenLoco-style game loop, `scenarios/`), renderer 148 / 25.9k, UI 144 / 21.6k, config 21 / 3.8k, web workers 4 / 1.5k |
| Tests | 499 test files, 3774 tests, all passing (`bun test`, ~5.5–6 min); import checker `bun tools/check-imports.js` |
| Headless harness | `bun tools/simulate-city.js --seed N --years N --settings k=v,…`: monthly KPIs, invariants, save/load determinism check |
| Saves | Whole state as JSON (`js/simulation/core/save/save.js`) with packed formats for real-map scenarios; autosave; save slots |
| Settings | 188 settings (`DEFAULT_SETTINGS`, `js/simulation/core/settings.js`), grouped in `js/ui/prefs/settingsGroups.js` |
| Maps | Random worlds 64–192 tiles per side (`js/ui/windows/system/newGame.js:94`); real-map scenarios Moscow, Tokyo, Mumbai, London (`js/simulation/core/scenarios.js`); scenario editor; temperate, sub-arctic, sub-tropical and toyland climates |

### 2.2 Transport (mature, OpenTTD/OpenLoco parity is the long-standing focus)
- **Modes:** road (buses, trucks, trams), rail (engines, wagons, signals, path signals, electrification, bridges and
  tunnels; metro is rail track tagged `metro`), ships, aircraft and airports (runway occupancy, holding). Playable catalogue
  (`js/config/transport/vehicles.js` + `aircraft.js` + `ships.js`): 23 engines, 30 wagons, 34 trucks, 13 buses, 7 trams,
  12 aircraft and 5 ships.
- **Operations:** orders, conditional orders, timetables, shared orders, groups, autoreplace and autorenew, servicing,
  breakdowns, refit, cargodist (`cargodist.js`), headway spacing and unbunching (`headwaySpacing.js`, `unbunch.js`),
  vehicle ageing, reliability and depreciation (`vehicleLife.js`), per-company vehicle limits (`vehicleLimit.js`).
- **Road traffic:** private cars with trip purposes (`purposefulTraffic.js`, `trafficTrips.js`), congestion, traffic
  signals, lane control, rush hours and weather, transit-to-car mode shift.
- **Competition:** AI rival companies for bus, rail, freight, air and ship (`ai*.js`), shares, subsidies, exclusive
  rights.

### 2.3 Economy: two parallel systems
1. **Classic industries.** 38 OpenTTD-style industry types across the 4 climates (`js/config/industry/industries.js`; a
   temperate map uses 10 plus optional extras) and 31 cargos (`js/config/industry/cargos.js`). Cargo payment depends on distance
   and time. The company earns money by delivering. Farm output scales with field tiles (`farmFields.js`), forests
   regrow (`treeGrowth.js`), and recessions halve production (`recession.js`).
2. **City supply chain.** 14 resources and 19 recipes in 3 tiers (`js/config/industry/supplyChain.js:12-85`): mines, farms →
   steel, aluminium, concrete, food, electronics → vehicles, consumer goods. These are player-placed city buildings.
   Only 4 recipes earn export revenue (bakery, auto workshop, car factory, logistics hub). By default all recipes share
   one global stockpile (`state.supplyChain.stockpile`, cap 500 per resource).
   - **Freight bridge** (`supplyFreightBridge.js`): supply output is loaded onto rail or truck stations within 6 tiles,
     and deliveries are credited to consumers. The supply→cargo mapping loses information: bauxite→IORE,
     aluminium→STEL, and electronics, vehicles and consumer goods all→GOOD.
- Finance: one company balance, loans, inflation, monthly ledger by income type (`js/simulation/company/economy.js`; Finances
  window `js/ui/windows/company/finances.js`), bankruptcy, company value.

### 2.4 City and society
- **Towns** (OpenTTD style) grow by themselves. Local authority ratings and actions (`townAuthority.js`). Desert towns
  need FOOD and WATER deliveries, and snow-line arctic towns need FOOD, to grow (`townGrowth.js`, `growthNeeds` in
  `js/ui/windows/city/town.js`). This is the only existing form of consumption.
- **City buildings:** 48 types: 27 residential, commercial, office, civic, agriculture and industrial types
  (`js/config/city/cityBuildings.js`) plus 9 supply/research (`js/config/industry/supplyBuildings.js`), 2 logistics, 2 power, 3 water,
  2 public-service (`js/config/city/serviceBuildings.js`) 2 fuel types (`js/config/city/fuelBuildings.js`) and 1 customs house (`js/config/city/customsBuildings.js`), all merged into
  `CITY_BUILDINGS`. They are placed directly or by zoning with R/C/I demand
  (`cityDemand.js`).
- **Happiness:** per town, a weighted mix of health 25%, education 20%, recreation 15%, environment 25% and
  traffic 15%, plus a tax penalty (`computeCityHappiness`, `cityServices.js:240`, weights `:333-340`); with Public
  services (`publicServices`) on, services take 12% and the other weights shrink by ×0.88. Happiness drives growth
  (`happinessGrowth.js`).
- **City budget:** service upkeep (`serviceUpkeep.js`) and city taxes (`cityBudget.js`).
- **Environment:** road noise and industrial pollution maps with an overlay (`environment.js`).
- **Events and goals:** 5 dynamic city events (`cityEvents.js`), contracts (`contracts.js`), research with
  11 techs (`techTree.js`; unlock buildings and give noise, pollution and build-speed bonuses), scenario objectives and
  goals, disasters and crashes (`disasters.js`, `planeCrash.js`, `trainCollision.js`).
- **Construction:** optional staged construction with crews and animated construction vehicles
  (`constructionManager.js`, `js/config/city/constructionVehicles.js`). Steel and concrete *speed up* building (1.35×) but are
  not required (`BUILDING_MATERIAL_BONUS`).

### 2.5 Country-game foundations already built (roadmap R1–R3)
| Step | Setting | What it does | Where |
|---|---|---|---|
| R1 Republic play style | `republicMode` (+ preset `REPUBLIC_MODE_SETTINGS`) | You are the state: no AI rivals, subsidies, town self-growth, zoning, town founding, local authority, city taxes or R/C/I. Turns on staged construction | `settings.js`, `newGamePrefs.js`, `toolbar.js`, `town.js`, `cityHud.js` |
| R2 Workforce | `workforce` | Worker pools (60% of residents). Workers reach jobs on foot (≤10 tiles) or by your transit (two stations linked by one vehicle's orders). Output scales with the staffed share; nothing is produced without workers | `workforce.js`, `supplyChain.js`, Building Inspector "Workers" row |
| R3 Physical resources | `physicalResources` | Storage per building (cap 100 per resource). Factories use only their own stock; goods move only by rail or truck freight (ships and aircraft not wired yet); the global stockpile becomes a read-only total | `supplyChain.js`, `supplyFreightBridge.js`, `purposefulTraffic.js`, Inspector "Storage" row |

---

## 3. Gap analysis: what a country management game needs

| # | Pillar | Have | Missing |
|---|---|---|---|
| G1 | **One economy** | Two separate economies (industries vs supply chain); lossy cargo mapping | One resource catalogue that is the cargo list; every producer/consumer is a building with storage |
| G2 | **Production chains** | 14 resources, 3 tiers | W&R-scale chains: gravel, wood, boards, bricks, cement, oil → fuel and bitumen, asphalt, meat, clothes, alcohol, chemicals, plastics, … with realistic ratios |
| G3 | **Construction from materials** | Staged crews; materials only speed things up | Building sites that need delivered materials and workers; optional "pay to build" for imports |
| G4 | **Logistics buildings** | Stations, depots, freight bridge radius (rail/truck only) | Warehouses, distribution offices (automatic local trucking), loading/unloading at buildings, pipelines, conveyors, cable cars |
| G5 | **Citizens' needs** | Happiness from services, environment and traffic; workers commute; desert/arctic town growth needs FOOD/WATER | Consumption: residents use food, goods and alcohol from shops (which need deliveries); unmet needs lower loyalty and health, then cause emigration |
| G6 | **Population dynamics** | Town growth formula; flat population in Republic | Births, aging, death, education levels (unskilled vs university), immigration through customs, emigration |
| G7 | **Utilities** | None (OpenTTD electrified rail only) | Power grid (plants, lines, substations, demand/supply), water and sewage, heating, waste |
| G8 | **Trade and border** | Export revenue from 4 recipes into the company balance | Customs houses at map borders; import/export price lists; two currencies (e.g. roubles/dollars) |
| G9 | **State finances** | One company balance, loans | State budget: wages paid, retail sales income, upkeep of services/utilities, trade balance, foreign debt |
| G10 | **Public services** | Health, education and parks coverage; education feeds happiness and tech bonuses | Police and crime, fire service, emergency vehicles, universities producing skilled workers, culture and sport |
| G11 | **Scale** | 192×192 max random map | Country-size maps (≥512² tiles), several regions and borders, performance budget |
| G12 | **Management UI** | Supply Chain window, City Analytics, inspectors | Country dashboard (resources, utilities, workforce, trade), production-chain planner, resource/utility overlays, alerts |
| G13 | **Vehicle economy** | Vehicles bought with money, unlimited fuel | Fuel use and refuelling; vehicles imported or produced domestically |

---

## 4. Roadmap

Each milestone ships behind a setting that the Republic preset turns on. A milestone is done when it meets its
acceptance criteria, the full `bun test` passes, `simulate-city` shows determinism MATCH with the new setting, it has
been checked in the browser, and PLAYER_GUIDE is updated.

### Phase A: a closed material economy
| Milestone | Scope | Acceptance |
|---|---|---|
| **R3.1 Exact cargo mapping** (G1) | Give every supply resource its own cargo id (BAUX, ALUM, ELEC, VEHI, CGDS, CONC) instead of the lossy map; wire ship and air stations into the bridge | Bauxite delivered to a steel mill is never credited as iron ore; existing saves load |
| **R4 Construction from materials** (G3) | Building sites list required materials and labour. Crews only progress while site storage holds materials delivered by vehicle. "Pay to build" fallback converts money to imports | Republic game: a site with no deliveries stays at 0%; deliveries make progress; the cost-to-import option works |
| **R4.1 Warehouses and distribution offices** (G4) | Storage buildings that accept/release goods; a distribution office runs short-range trucks between buildings in its radius | Mine → warehouse → factory works without player-made routes inside the radius |
| **R5 Merge the economies** (G1, G2) | Classic industries become recipe buildings with storage in Republic mode; one resource catalogue (config) drives cargo, recipes, prices | One resource list; Supply Chain window shows all producers; classic mode unchanged |

### Phase B: people as the economy's engine
| Milestone | Scope | Acceptance |
|---|---|---|
| **R6 Citizen consumption** (G5) | Shops hold food and goods; residents consume per capita per month; satisfaction per need feeds happiness | Shops with no deliveries cause falling happiness in the residences they serve |
| **R7 Population dynamics** (G6) | Births, deaths and aging per building pool; education levels; immigration at customs; emigration when unhappy | Population changes only through these flows; universities raise the share of skilled workers; some jobs require skilled workers |
| **R8 Public services** (G10) | Police, fire, health and education with capacities and vehicles | Coverage limited by capacity; uncovered fire or crime events cost buildings or happiness |

### Phase C: infrastructure networks
| Milestone | Scope | Acceptance |
|---|---|---|
| **R9 Power grid** (G7) | Power plants burning fuel, lines and substations as a network graph, demand per building; brown-outs scale output | An unpowered factory stops; the grid overlay shows flows |
| **R10 Water, sewage, heating, waste** (G7) | Same network model reused (pipes, pumps, treatment, heating plants, waste collection) | Each utility has supply/demand, an overlay and effects on happiness or health |
| **R11 Fuel and vehicles** (G13) | Vehicles consume fuel from depots/fuel stations; vehicles can be produced or imported | A fleet without fuel deliveries stops |

### Phase D: the state and the border
| Milestone | Scope | Acceptance |
|---|---|---|
| **R12 Customs and trade** (G8) | Border customs (road, rail, ship, air); import/export price tables that change over time; two currencies | All exports leave physically through customs; imports arrive there |
| **R13 State budget** (G9) | Wages, retail income, service and utility upkeep, trade balance, loans in each currency; contracts become state plans | A budget window balances; going bankrupt in either currency has consequences |
| **R14 Country scale** (G11) | Maps ≥512², chunked simulation (monthly systems over regions, more work in web workers), streamed rendering | 512² Republic map runs at ≥30 fps and month ticks under 50 ms on a mid laptop |
| **R15 Management UI** (G12) | Country dashboard, production planner, resource/utility/workforce overlays, alert centre | All new systems reachable within 2 clicks; Playwright smoke test per window |

### Ordering rationale
Phase A comes first because it completes the "nothing is free" rule that R2 and R3 began. It reuses existing code
(staged construction, freight bridge, stations). Phase B makes people matter, which every later system relies on.
Utilities (Phase C) are large, separate network systems and can be built in parallel once storage exists. Scale
(R14) is a cross-cutting risk: measure performance after each phase and do not leave it until the end.

---

## 5. Cross-cutting engineering requirements
- **Data model.** New per-entity state lives on the existing objects (`cityBuildings[i].storage`, `.site`, …) or in
  lazily created `state.<system>` objects. Absent means feature off, so old saves stay unchanged. Bump `SAVE_REVISION`
  and add a migration only when an existing structure changes.
- **Tick budget.** Building-level systems run on the supply cycle (`SUPPLY_CYCLE_TICKS` = 24) or monthly. Nothing
  per-building runs every tick. Networks (power, water) recompute only when their graph changes.
- **Testing.** Every milestone adds unit tests (off = baseline unchanged; on = rule enforced; save/load round trip;
  two-run determinism), a `simulate-city` run with the setting, and a Playwright check of the new UI.
- **Balancing tool.** Extend `simulate-city` with a Republic KPI report (production per resource, unmet demand,
  employment, budget) so balance changes can be compared run against run.
- **Docs.** PLAYER_GUIDE section and settings rows per setting; ARCHITECTURE notes per module.

## 6. Open decisions (need the owner's call)
1. **Currencies:** one or two (W&R uses roubles and dollars)? This affects R12/R13.
2. **Classic industries in Republic:** replace them with recipe buildings (R5), or hide them?
3. **Citizens:** keep pools permanently, or move to sampled individual agents later (costly at country scale)?
4. **Map scale target:** how big is a "country" (512², 1024²)? This decides how much R14 must deliver.
5. **Difficulty:** should Republic offer W&R's "realistic" (everything from materials) and "easy" (pay to build)
   modes as a setting?

## 7. Current open issues relevant to the goal
- `dist/` predates R1–R3. Rebuild before deploying.
- Producers fill their 100-unit storage in about 4 game days, so hauling is mandatory early. Balance this in R4.1
  (warehouses).
- The modern bus-station style exists in data but cannot be selected from any tool.

## 8. Progress log
| Date | Milestone | State | Setting | Task folder |
|---|---|---|---|---|
| 2026-11-29 | R1 Republic play style | done | `republicMode` | scratchpad/wr-direction.md |
| 2026-11-29 | R2 Workforce | done | `workforce` | scratchpad/wr-direction.md |
| 2026-11-29 | R3 Physical resources | done | `physicalResources` | tasks/2026-11-29-wr-r3-physical-resources |
| 2026-11-29 | R3.1 Exact cargo mapping | done: cargos BAUX ALUM CONC ELEC VEHI CGDS; docks + airports (electronics) bridged; freight vehicles refit by class | (under `physicalResources`) | tasks/2026-11-29-wr-phase-a |
| 2026-11-29 | R4 Construction from materials | done: sites need steel + concrete, deliveries go to sites first, "Buy imports" fallback | `materialConstruction` | tasks/2026-11-29-wr-phase-a |
| 2026-11-29 | R4.1 Warehouses and distribution offices | done: warehouse (cap 400), distribution office (radius 12, 40 units/cycle) | `distributionOffices` | tasks/2026-11-29-wr-phase-a |
| — | R5 Merge the economies | waiting on decision 6.2 (replace vs hide classic industries) | — | — |
| 2026-11-29 | R6 Citizen consumption | done: shops need food + goods, 20% of town happiness, Town window Needs row | `citizenNeeds` | tasks/2026-11-29-wr-phase-b |
| 2026-11-29 | R9 Power grid v1 | done: coal plant (2 coal/cycle, 400 units), substations r8/link16, factories need power, `no power` shortage | `powerGrid` | tasks/2026-11-29-wr-phase-b |
| 2026-11-29 | R7 Population dynamics | done: cohorts, births/deaths/aging, education-gated skilled jobs, migration | `populationDynamics` | tasks/2026-11-29-wr-phase-c |
| 2026-11-29 | R10 Water network v1 | done: pump/tower/sewage plant, 600 rated, 1 job = 1 unit, water + sewage cargos | `waterNetwork` | tasks/2026-11-29-wr-phase-c |
| 2026-11-29 | R8 Public services | done: police/fire stations + hospital/school/university cover `pop+jobs` within 10 tiles up to 120/120/100/150 points, staffing-scaled, nearest first; deterministic monthly fires (2% at zero cover, 3% repair, half output until covered again) and up to 6 crime happiness points; services 12% of town happiness; inspector and Town window rows | `publicServices` | tasks/2026-11-29-wr-phase-d |
| 2026-11-29 | R11 Fuel and vehicles | done (v1): fuel depot (300 storage, radius 12) and coal→fuel refinery (3→4 per cycle), Fuel (`FUEL`) supply-only cargo + GOOD refit, running vehicles burn 1/day from a 10-unit tank and stall when empty; inert without a completed depot; vehicle production/import stays with R5 | `fuelSupply` | tasks/2026-11-29-wr-phase-d |
| 2026-11-29 | R12 Customs and trade | done (v1): customs house (`3×2`, $24,000, 24 jobs) covers freight stations within 8 tiles; factories export through a station within 6 tiles of a customs station; export revenue 60% local (ledger) / 40% hard currency (`state.customs.hardCurrency`); exports without customs are blocked and earn nothing; export/import price tables drift `0.8`–`1.25` monthly by seed and month; Trade window via Ctrl+K and Finances. Imports are not routed through customs (`settleImport` has no caller yet) | `customs` | tasks/2026-11-29-wr-phase-e |
| 2026-11-29 | R13 State budget | done (v1): monthly ledger (income: trade, retail, taxes; expense: wages, upkeep, utilities, interest); wages 12 per staffed worker; retail 35% of shop sales; utility upkeep 1%; cash moved only for wages, retail and utilities; local and hard loans; bankruptcy after 3 months at the ceiling (−10 happiness in every town), hard debt above 50,000 (same penalty); Budget window via Finances and Ctrl+K. Contracts do not yet feed the state plan (`otherIn`/`otherOut` are 0)| `stateBudget` | tasks/2026-11-29-wr-phase-e |
| — | R14 country scale, R15 management UI | open | — | — |

Republic play style now enables all thirteen W&R systems: `republicMode`, `workforce`, `physicalResources`, `materialConstruction`, `distributionOffices`, `citizenNeeds`, `powerGrid`, `populationDynamics`, `waterNetwork`, `publicServices`, `fuelSupply`, `customs`, `stateBudget`.
