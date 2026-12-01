# W&R wave 4 (parallel): R8 public services + R11 fuel
- Status: done
- Created: 2026-11-29
- Goal: continue the spec roadmap in parallel waves (user: "start working in parallel and keep updating"). Waves 1-3 (Phase A, R6/R9, R7/R10) are done and closed.

## Tasks
- [x] T0 [lead] pre-register settings `publicServices`, `fuelSupply` (default false, Republic true, groups economy, preset test mirror); 18 settings/preset tests pass
- [x] T1 [sub deepseek] R8 public services — owns js/simulation/publicServices.js NEW, js/config/serviceBuildings.js NEW, js/ui/windows/buildingInspector.js, js/ui/windows/town.js, js/simulation/cityServices.js, js/renderer/layers/buildingStyles.js, tests/publicServices.test.js
- [x] T2 [sub deepseek] R11 fuel — owns js/simulation/fuel.js NEW, js/config/fuelBuildings.js NEW, js/simulation/vehicles.js, js/config/supplyChain.js, js/config/cargos.js, js/simulation/refit.js, tests/fuel.test.js, tests/supplyChain.test.js (resource count)
- [x] T3 [lead] integrate: merge SERVICE_BUILDINGS + FUEL_BUILDINGS into CITY_BUILDINGS, wire tickPublicServices/tickFuel in game.js, tick Distribution of catalogue counts, full suite, determinism, browser check
- [x] T4 [sub deepseek] docs: PLAYER_GUIDE public services + fuel subsections, settings rows, SPEC roadmap progress

## Systems
- Setting pattern (mirror waterNetwork): DEFAULT false in js/simulation/settings.js, meta row in js/ui/settingsGroups.js group 'economy', true in REPUBLIC_MODE_SETTINGS, mirrored in tests/republicMode.test.js.
- Network-module pattern to copy: js/simulation/powerGrid.js (`recomputePowerGrid(state)`, `powerRatio`, `powerStatus` keyed by building id) and js/simulation/waterNetwork.js (same shape + constants exported from js/config/supplyBuildings.js). Both are invoked from supplyChain.js (ratio chain workforce x power x water); building ticks are called from js/simulation/game.js step().
- Buildings: CITY_BUILDINGS is assembled in js/config/cityBuildings.js from SUPPLY_AND_RESEARCH_BUILDINGS + LOGISTICS_BUILDINGS + POWER_BUILDINGS + WATER_BUILDINGS (43 total, catalogue-count tests assert 43). Existing service buildings already in the catalogue: `school` (cityBuildings.js:201), `hospital` (cityBuildings.js:263), `university` (supplyBuildings.js:145) — do not duplicate them.
- Determinism: never use Math.random; derive PRNG draws from state seed/date + stable ids. simulate-city runs save/load determinism checks.
- Lead-owned (subagents must NOT edit): js/simulation/game.js, js/config/cityBuildings.js, js/simulation/settings.js, js/ui/settingsGroups.js, tests/republicMode.test.js.

### Wave 4 result (verified)
- R8 `publicServices` (js/simulation/publicServices.js): `SERVICE_RADIUS` 10; capacities police 120 / fire 120 / health 100 / education 150; demand = pop + jobs per building, providers contribute `capacity x staffed share`; greedy nearest-first, id tie-break; `SERVICE_COVERED_THRESHOLD` 0.5; `FIRE_CHANCE_PER_MONTH` 0.02 below the threshold; `REPAIR_COST_RATE` 0.03; `DAMAGED_OUTPUT_RATIO` 0.5 applied in the supplyChain ratio chain; a damaged building is repaired the first month a fire station covers it again (same 3% charge, flag cleared), so no fire cover compounds into half output. Crime: `POLICE_CRIME_PENALTY_MAX` 6 off the monthly service score. `SERVICES_HAPPINESS_WEIGHT` 0.12 of happiness (other weights scale by 0.88).
- R8 buildings (js/config/serviceBuildings.js): police_station 2x2 $18k 30 jobs, fire_station 2x2 $20k 30 jobs; health reuses `hospital`, education `school`/`university`.
- R8 UI: inspector `Public Services` group (Police/Fire/Health/Education) + `Fire damage` row (needs `damaged` exposed through getBuildingInspection); town window `Services` row; renderer styles police/fire.
- R11 `fuelSupply` (js/simulation/fuel.js): `FUEL_DEPOT_CAPACITY` 300, `FUEL_RADIUS` 12, `FUEL_PER_TRIP` 1 per game day, `VEHICLE_FUEL_TANK` 10; `fuelActive` needs the setting AND one completed depot (otherwise inert); `tickFuel` self-gates to one game day, called from game.js step(); the gate is a single block in movement.js `case 'running'` (empty tank = no advance, no delivery, no revenue).
- R11 content: supply resource `fuel` (14 resources), cargo `FUEL` supply-only + GOOD refit extras, map-industry `refinery` recipe (inert until R5) and city `fuel_refinery` 3x3 $56k 70 jobs `{ coal: 3 } -> { fuel: 4 }`; `fuel_depot` 2x2 $16k 12 jobs cap 300 (industrial tab, same as the warehouse); the freight bridge makes a station near a depot accept FUEL and credits `creditDepotFuel`; the depot Storage row shows `Fuel stored / 300`.
- Catalogue 47 = 27 city + 9 supply/research + 2 logistics + 2 power + 3 water + 2 service + 2 fuel; 186 settings (Republic preset 28 keys); 19 recipes; 9 supply-only cargos.
- Docs: PLAYER_GUIDE 1550 lines (Public services + Fuel subsections, building/cargo/recipe/settings tables, 43 -> 47, 13 -> 14), SPEC 209 lines (R8 + R11 done rows, corrected counts).

## Result
- No commits (user has not asked). 141 changed files in the working tree.
- Wave 4 ships R8 public services + R11 fuel, both behind settings that the Republic preset turns on.
- Verification:
  - Full suite `bun test`: 3942 pass / 0 fail, 510 files, 268 s — `artifacts/full-suite-phaseD.log`.
  - `bun tools/check-imports.js`: OK, 1119 files.
  - `bun tools/simulate-city.js --seed 7 --years 2 --real-money --settings publicServices=true,fuelSupply=true,populationDynamics=true,waterNetwork=true,powerGrid=true,citizenNeeds=true,physicalResources=true,workforce=true,materialConstruction=true,distributionOffices=true`: determinism (save/load, 30 days) MATCH, invariants all ok, error=0.
  - Browser (Playwright, Republic): 0 page errors; town window shows `Services 92%`; inspector shows the Public Services group and `Fire damage 50% output until a fire station covers it`; depot Storage `Fuel 200/300` — screenshots `artifacts/phase_d_town.png`, `artifacts/phase_d_damaged.png`.
- Follow-ups: R12 customs, R13 state budget, R14 country scale, R15 management UI (spec §4); R5 merge-the-economies still needs an owner call (replace vs hide classic industries); vehicles have no per-vehicle fuel gauge (depot stock only); `dist/` predates all W&R work (`bun run build:web && bun run check:dist`); rotate the plaintext API keys in `~/.gemini/antigravity-cli/settings.json`.

## Log
- 2026-11-29 16:05 [lead] task created; settings publicServices + fuelSupply pre-registered (18 tests pass); R8 + R11 launched in parallel
- 2026-11-29 16:19 [sub R11] fuel done: js/simulation/fuel.js + js/config/fuelBuildings.js, fuel resource/refinery recipe/FUEL cargo/refit+bridge maps, movement gate in movement.js:105; tests/fuel.test.js 18 pass, full suite 3936 pass, perf 4 pass, determinism MATCH; lead must merge FUEL_BUILDINGS, wire tickFuel(state) in game.js step(), add fuel depot as a bridge delivery target, bump catalogue 43->44 (3 tests)
- 2026-11-29 16:19 [sub] done (opencode-go:deepseek-v4.1-flash): R11 fuel and vehicles
- 2026-11-29 16:19 [sub R8] public services done: serviceBuildings.js + publicServices.js (coverage/capacity/staffing/fires/crime), cityServices services 0.12 weight, inspector/town rows, police/fire styles, 17 tests; determinism MATCH, 1 full-suite failure is the pre-existing moscowMetro 5s timeout (passes alone); lead must merge SERVICE_BUILDINGS (43->45) and wire tickPublicServices
- 2026-11-29 16:20 [sub] done (opencode-go:deepseek-v4.1-flash): R8 public services
- 2026-11-29 16:37 [sub docs] T4 docs: PLAYER_GUIDE public services + fuel sections/rows/counts (47 buildings, 14 supply resources, 9 supply-only cargos), SPEC roadmap R8/R11 + counts; headings unique; fuel has no UI gauge (code-verified)
- 2026-11-29 16:38 [sub] done (opencode-go:deepseek-v4.1-flash): Docs for R8 and R11
- 2026-11-29 16:52 [lead] wave 4 verified and closed: full suite 3942 pass / 0 fail (510 files), check-imports OK 1119 files, determinism MATCH with all 10 W&R settings, browser 0 errors (Services, Fire damage, depot Storage rows); catalogue 47, settings 186; docs PLAYER_GUIDE 1550 + SPEC 209; Status done
