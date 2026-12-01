# W&R wave 3 (parallel): R7 population dynamics + R10 water network
- Status: done
- Created: 2026-11-29
- Goal: continue the spec roadmap in parallel waves (user: "start working in parallel and keep updating"). Wave 1 (Phase A) and wave 2 (R6, R9) are done.

## Tasks
- [x] T0 [lead] pre-register settings populationDynamics, waterNetwork (default false, Republic true); 18 tests pass
- [x] T1 [sub deepseek] R7 population dynamics (owns js/simulation/population.js NEW, js/simulation/workforce.js, js/simulation/loco/townManager.js, js/simulation/cityServices.js, js/ui/windows/town.js, tests/population.test.js)
- [x] T2 [sub deepseek] R10 water network (owns js/simulation/waterNetwork.js NEW, js/config/supplyBuildings.js, js/config/cityBuildings.js merge, js/config/supplyChain.js recipe, js/simulation/supplyChain.js, js/simulation/game.js, js/ui/windows/buildingInspector.js, js/renderer/layers/buildingStyles.js, tests/waterNetwork.test.js + catalogue-count tests)
- [x] T3 [lead] integrate, full suite, determinism, browser check
- [x] T4 [sub deepseek] PLAYER_GUIDE + spec progress (Population + Water subsections, 43-building tables, WATR/SWGE cargo row, settings tables)

## Systems
- Settings count 182 -> grep tests for hard-coded counts if any fail.
- Wave 2 done: citizenNeeds.js (shops, needs 20% of happiness), powerGrid.js (coal plant 400, substation r8/link16, factories only consumers), happiness weights live in cityServices.js computeCityHappiness (two branches: with needs / without).
- workforce.js: WORKER_SHARE 0.6, WALK_RADIUS 10, recomputeWorkforce monthly from townManager.updateMonthly.
- Supply cycle order: game.js ~290 tickSupplyChain -> syncSupplyStations -> tickDistribution; per-building ratio = workforce x power.
- R10 result: water_pump (2x2, 600 rated, recipe water 6/cycle), water_tower (1x1, r8, link16, cap 100), sewage_plant (2x2, 600 rated, consumes sewage 2/cycle); new resources water+sewage; waterNetwork.js union-find, demand 1/job within tower radius, production ratio = workforce x power x water, 'no water' shortage; inspector Water row; catalogue 43; 11 tests.
- Lead integration: WATR/SWGE added to SUPPLY_ONLY_CARGOS + both exact maps + GOOD class extras (goods vans/trucks/ships haul them); legacy bridge test skips utility resources; resource count 11 -> 13 in tests/supplyChain.test.js; carrier assertions updated. 66 tests green.


## Result
- No commits (user has not asked to commit). 134 changed files in working tree (45 untracked).
- Wave 3 delivers: R7 population dynamics (`js/simulation/population.js`, skilled jobs in `workforce.js`, town window rows, `tests/population.test.js`) and R10 water network (`js/simulation/waterNetwork.js`, `water_pump`/`water_tower`/`sewage_plant`, water+sewage resources, `tests/waterNetwork.test.js`), plus docs updates in `docs/PLAYER_GUIDE.md` (1516 lines) and `docs/SPEC_COUNTRY_MANAGEMENT.md` (204 lines).
- Verification:
  - Full suite `bun test`: 3901 pass / 0 fail, 508 files, 330 s — log `artifacts/full-suite-phaseC.log`.
  - `bun tools/check-imports.js`: OK, 1113 files.
  - `bun tools/simulate-city.js --seed 7 --years 2 --real-money --settings populationDynamics=true,waterNetwork=true,powerGrid=true,citizenNeeds=true,physicalResources=true,workforce=true`: determinism (save/load, 30 days) == MATCH, invariants ok, 0 errors.
  - Browser (Playwright, Republic style): 0 page errors; town window shows Needs/Population/Skilled/Migration; warehouse/pump inspectors show Storage/Materials/Workers/Water rows — screenshots `artifacts/phase_c_town.png`, `artifacts/phase_c_mill.png`.
- Follow-ups: R8 public services, R11 fuel, R12 customs, R13 state budget, R14 country scale, R15 management UI (spec §4); R5 merge-the-economies needs an owner decision; `dist/` predates all W&R work (`bun run build:web && bun run check:dist`); water tower storage not auto-filled (R10.1 candidate); modern bus-station style exists in data but no tool selects it; rotate the plaintext API keys in `~/.gemini/antigravity-cli/settings.json`.

## Log
- 2026-11-29 15:20 [lead] task created; R7 + R10 launched in parallel
- 2026-11-29 15:29 [sub R10] water network v1 done: water_pump/tower/sewage_plant (rated 600, tower r8/link16), ratio workforce x power x water, 'no water' shortage, inspector Water row, catalogue 40->43, 11 waterNetwork tests + 101-file verify batch green; 3 lead-owned tests need WATR/SWGE cargo + 11->13 (reported)
- 2026-11-29 15:30 [sub] done (opencode-go:deepseek-v4.1-flash): R10 water network
- 2026-11-29 15:31 [lead] R10 reviewed + integrated (WATR/SWGE cargos, tests fixed)
- 2026-11-29 15:36 [sub R7] population.js (cohorts aging/births/deaths/education/migration, building.pop write-back; towns stay house-owned), skilled jobs in workforce.js (tier2 0.3 / tier3 0.5), town window rows, tests/population.test.js 15 pass; 135 related tests pass; check-imports OK; simulate-city R7+off determinism MATCH, 0 errors
- 2026-11-29 15:37 [sub] done (opencode-go:deepseek-v4.1-flash): R7 population dynamics
- 2026-11-29 15:48 [sub] done (opencode-go:deepseek-v4.1-flash): T4 docs for wave 3
- 2026-11-29 15:55 [lead] wave 3 verified and closed: full suite 3901 pass / 0 fail (508 files), check-imports OK 1113 files, determinism MATCH, browser 0 errors; docs verified (Population/Water subsections, 43-building tables, WATR/SWGE cargo, settings tables); Status done, T4 ticked; uncommitted (134 files)
