# Moscow scenario: real-life comparison report
- Status: done
- Created: 2026-11-29
- Goal: user: "how can i test moscow scenario ... so that we can compare real life scenario with real life amount of vehicles". Chosen (lead default, option A): add a real-world comparison report (per-mode game counts vs real Moscow figures + scale ratios) to `bun run simulate:moscow`.

## Tasks
- [x] T1 [sub haiku] tools/moscow/realCompare.js (REAL_MOSCOW figures + pure compareToReal(state)) + tests/moscowRealCompare.test.js + simulate-city.js `== real-world comparison ==` section (start + end) for --scenario moscow + README note
- [x] T2 [lead] verify: unit test, full simulate:moscow run, check-imports; record output in artifacts/

## Systems
- Day-0 Moscow (seed 1, artifacts of phase-e moscow_counts.js): 457x663 tiles @100 m (MOSCOW_TILE_M js/config/maps/moscowMeta.js), 79 towns, pop 563,049; 114 vehicles: kind train 85 (84 with `metroLine` set, 17 line ids, eng_comet, 3 wagons, cap 120), road 24 (bus_city, cap 31), aircraft 3, ship 2; 304 stations; traffic car cap 700 = min(MAX_CARS_LIMIT 700, max(MAX_CARS 300, pop/POP_PER_CAR_CAP 20)) js/config/traffic.js:7-15, carCap() js/simulation/traffic.js:141.
- Vehicle fields: `kind` (train/road/aircraft/ship), `modelId`, `metroLine`, `wagons`, `capacity`, `state` ('running'/'lost'/...). Traffic: `state.traffic.cars` (active), `state.traffic.stats.suppressedTotal`.
- simulate-city.js: `--scenario` path in main() -> runAndReport(); monthly line from monthLine(); printReport() prints sections `== name ==`.
- Real figures are approximate public figures from memory (unverified) — must be labelled as such in code and output.
- Lead-owned (do not edit): js/simulation/game.js, settings.js, cityBuildings.js, movement.js, companyManager.js, js/ui/*; tools/build-web.js, tools/serve-dist.js.

## Result
- Commits: none (not asked). Files: tools/moscow/realCompare.js (new), tests/moscowRealCompare.test.js (new, 15 tests), tools/simulate-city.js (moscow-only start/end comparison section + report.realCompare in --json), README.md (one sentence).
- Lead fix on review: no vs-population figure for map area and metro lines, because neither scales with population (+1 test).
- Verification:
  - bun test tests/moscowRealCompare.test.js 15/0; check-imports OK 1130 files;
  - full 1-year Moscow run: error=0, invariants all ok, determinism MATCH, monthly lines identical to the pre-change run, both comparison sections printed and present in the JSON (artifacts/sim-moscow-real.log, moscow-real.json);
  - Haiku: random world seed 7 still MATCH with no comparison section (artifacts/random-seed7.txt).
- Findings (end of 1 year): pop 577k (1:23); metro 84 trains / 252 cars (1:9 trains, 1:24 cars = population scale); buses 24 (1:250, 0.09 of population scale); trams 0; private cars 700 = cap (1:6429 vs registered).
- Follow-ups: the real figures are unverified approximations; the bus fleet and car cap are far below population scale (possible option B: rescale).


## Log
- 2026-11-29 19:20 [lead] task created; option A chosen as default (continue without asking); T1 delegated to Haiku
- 2026-11-29 19:19 [sub haiku] T1 done: tools/moscow/realCompare.js + simulate-city.js moscow comparison (start/end) + tests/moscowRealCompare.test.js (14 pass) + README; check-imports OK; random seed7 MATCH; day0 table in artifacts/day0-comparison.txt
- 2026-11-29 19:20 [sub] done (anthropic:claude-haiku-5-5): Moscow real-world comparison report
- 2026-11-29 19:45 [lead] reviewed + fixed vsPop for area/lines; full simulate:moscow verified; task done (uncommitted)
