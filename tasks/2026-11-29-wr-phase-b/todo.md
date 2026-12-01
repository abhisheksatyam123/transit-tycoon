# W&R wave 2 (parallel): R6 citizen needs + R9 power grid v1
- Status: done
- Created: 2026-11-29
- Goal: "start working in parallel and keep updating" — continue docs/SPEC_COUNTRY_MANAGEMENT.md roadmap after Phase A (R5 waits on owner decision: replace vs hide classic industries).

## Tasks
- [x] T0 [lead] pre-register settings citizenNeeds, powerGrid (default false, Republic true); 18 settings/republic tests pass
- [x] T1 [sub deepseek] R6 citizen needs (owns citizenNeeds.js NEW, cityServices.js, loco/townManager.js, ui/windows/town.js, tests/citizenNeeds.test.js)
- [x] T2 [sub deepseek] R9 power grid v1 (owns powerGrid.js NEW, config/supplyBuildings.js, config/cityBuildings.js merge, config/supplyChain.js recipe, simulation/supplyChain.js, game.js, ui/windows/buildingInspector.js, renderer buildingStyles.js, tests/powerGrid.test.js + 2 catalogue-count tests)
- [x] T3 [lead] hooks: shops as delivery/distribution targets (supplyFreightBridge.js, distribution.js); full suite; determinism; browser
- [x] T4 [sub deepseek] PLAYER_GUIDE + spec progress

## Systems
- Phase A done (tasks/2026-11-29-wr-phase-a): per-building storage, exact supply cargos, material sites, warehouses/distribution offices; full suite 3851 pass.
- Happiness weights cityServices.js:333-340 (health .25 edu .20 rec .15 env .25 traffic .15 + tax).
- Supply cycle: game.js:290-293 tickSupplyChain -> syncSupplyStations -> tickDistribution (every 24 ticks).
- R9 result: coal_power_plant 3x3 cap 400, burns 2 coal/cycle (BUILDING_RECIPES consumer, so bridge feeds it); substation 1x1 radius 8, link 16; powerGrid.js union-find networks recomputed at start of tickSupplyChain; demand 1/job; production ratio = staffing x power, 'no power' shortage; inspector Power row; 10 tests; catalogue 40. One-cycle lag after first fuel.
- R6 result: citizenNeeds.js (SHOP_RADIUS 12, SHOP_CAP 100, FOOD_PER_100 4, GOODS_PER_100 3, shops = commercial buildings, monthly updateCitizenNeeds in townManager.updateMonthly before happiness growth); happiness needs component 20% when on (off formula unchanged); Town window Needs row; 14 tests.
- Lead hooks: stations near shops accept PACK/GOODS and deliver into shop storage first (supplyFreightBridge 2b); distribution step 1b fills shops from producer surplus. 65 tests green.
- Lead fix: power demand now only counts factories (recipe with inputs) so mines/farms run without power — otherwise Republic could never bootstrap its first power plant (verified: coal mine produced 100 coal with no grid).

## Result
- Not committed. Verification: full bun test 3875 pass / 0 fail (artifacts/full-suite-final.log, 506 files); check-imports OK 1109 files; simulate-city seed 7 with all six W&R settings and without settings -> determinism MATCH; browser Republic: Town window "Needs Food 0% · Goods 0%", inspector "Storage Coal 100/100", 0 page errors (artifacts/phase_b_*.png).
- Wave 2 shipped behind citizenNeeds + powerGrid (Republic preset).
- Known limits: v1 power has no line tiles (distance graph) and only factories are wired; shops must be supplied by freight or a distribution office (by design); per-town needs uses the town population source only.

## Log
- 2026-11-29 14:45 [lead] task created; R6 + R9 launched in parallel
- 2026-11-29 14:54 [sub R6] citizen needs done: citizenNeeds.js + happiness needs component + town row + 13 tests; 36/129 related tests pass, imports OK, simulate-city MATCH both with and without settings; bridge/distribution hooks reported to lead
- 2026-11-29 14:54 [sub R9] power grid v1 done: POWER_BUILDINGS coal_power_plant (3x3, 60 jobs, 400 MW, burns 2 coal) + substation (1x1, radius 8, link 16) in supplyBuildings.js; powerGrid.js node graph {networks,byBuilding,unpowered} + powerRatio/powerStatus; supplyChain ratio *= power ('no power' shortage), plant lastRan flag; inspector Power row; styles mapped; 10 new tests + catalogue counts 38->40; verify 116 pass, check-imports OK, simulate-city MATCH with powerGrid=true,physicalResources=true,workforce=true and default
- 2026-11-29 14:55 [sub] done (opencode-go:deepseek-v4.1-flash): R9 power grid v1
- 2026-11-29 14:56 [sub] done (opencode-go:deepseek-v4.1-flash): R6 citizen needs
- 2026-11-29 14:59 [lead] shop delivery/distribution hooks added; power demand restricted to factories (bootstrap fix)
- 2026-11-29 15:02 [sub] T4 docs: PLAYER_GUIDE citizenNeeds + powerGrid sections, 2 settings tables, 2 catalogue tables 38->40, recipe row, inspector + Town Needs row; coverage no regression, 40 rows/table, table cols + anchors validated
- 2026-11-29 15:04 [sub] done (opencode-go:deepseek-v4.1-flash): T4 docs for wave 2
- 2026-11-29 15:19 [lead] wave 2 verified: full suite 3875/0, determinism MATCH, task done
