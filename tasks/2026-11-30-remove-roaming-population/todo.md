# Remove roaming-population simulation entirely
- Status: done
- Created: 2026-11-30
- Goal: "I want you to remove simulation of pupulation roaming arround entierly"

## Tasks
- [x] T1 [lead] inventory roaming/individual-agent systems (probe artifacts/probe.js: shipped flags -> 0 cars, but code + pedestrians remain)
- [x] T2 [sub] delete private-car agent sim + pedestrians + Traffic window/settings/flag; old saves load; tests updated
- [x] T3 [lead] verify: full bun test, check-imports, Playwright (random + Moscow), dist rebuild + hosted smoke

## Systems
- Decision (lead): "entirely" = delete code, not feature-flag. Scope REMOVE: town private-car agents (state.traffic cars/trips/load/jam), js/simulation/{traffic,trafficTrips,purposefulTraffic,trafficRouting}.js, js/config/{traffic,trafficPurposes}.js, js/workers/trafficRouteQueue.js, renderer car layer (layers/traffic.js car drawing + traffic heat), livingCity ambient pedestrians, Traffic window (ui/windows/traffic.js) + its hotkey, settings townTraffic/transitModeShift/congestionRouting/rushHourTraffic/trafficEnvironment, features.privateCars flag.
- KEEP: player road vehicles (buses/trucks/vans), road lanes/laneControl, traffic lights/roundabouts/interchanges (trafficSignals/trafficInfra/trafficPrefabs), aggregate population (population.js, citizenNeeds.js, passengers at stations), livingCity supply haulers (not population; flag as follow-up).
- traffic.js exports used outside: createTraffic (game, save, editorGen, 4 scenarios), trafficTick/trafficDaily (loco/vehicleManager), trafficCars (ui traffic window, game, overlays, renderer), trafficStats (traffic window, diagnostics, diagChecksEntities, game, tools/simulate-city), trafficLoad (environment, game, simKernels, renderer traffic), carCap (tools/moscow/realCompare, tools/simulate-city).
- state.traffic readers: main.js, ui/windows/traffic.js, ui/minimapLenses.js, editorGen, environment, diagChecksEntities, cityServices, game, save, 4 scenarios, cityAnalytics, cmdTownEdit, contracts, workers/{trafficRouteQueue,simKernels}, renderer layers traffic/atmosphere/bottlenecks.
- 25 test files import the removed modules (list in artifacts/tests_affected.txt).

## Result
- Commits: none (uncommitted on main; commit only when asked).
- Deleted: js/simulation/{traffic,trafficTrips,purposefulTraffic,trafficRouting}.js, js/config/{traffic,trafficPurposes}.js, js/workers/trafficRouteQueue.js, js/renderer/layers/traffic.js, js/ui/windows/traffic.js (+ traffic-only test files). Pedestrians removed from livingCity.js (haulers kept). privateCars flag + 5 traffic settings removed. Traffic window, X hotkey, traffic minimap lens, traffic analytics columns removed; city happiness traffic component fixed at 80.
- Save compat: save.js drops legacy state.traffic and removed settings on load; never writes them (tests saveBloat/saveFormat).
- Verification: full bun test 4054 pass / 0 fail / 512 files (artifacts/T2b_full.log); check-imports OK 1140; world state after 60 days identical to HEAD except the removed traffic key (lead per-key hash diff); aiCompanies world-hash pin 79e73526750be814 -> e4b6eae2393204a6 for that reason. Playwright (artifacts/noroam_e2e.mjs) dev + hosted dist, random world + Moscow: no state.traffic, no Traffic window, 0 page errors; screenshots noroam_*.png. dist rebuilt (check:dist OK 20.56 MB); core_smoke OK (27 vehicles, 0 lost).
- Follow-ups: livingCity supply haulers (fake trucks between factories) still animate; Moscow static street objects remain (not simulated).

## Log
- 2026-11-30 21:20 [lead] task created; inventory done; T2 delegated
- 2026-11-30 20:57 [sub] done (anthropic:claude-haiku-5-5): Remove roaming population sim
- 2026-11-30 21:03 [sub] done (anthropic:claude-haiku-5-5): Remove roaming population sim
- 2026-11-30 21:35 [sub] T2b: techBonusesWired fixed (b->a: removed state.traffic/carCounts setup, env takes road lanes only)
- 2026-11-30 21:35 [sub] T2b: saveBloat rewritten (a): asserts no traffic keys in save, old save with traffic loads
- 2026-11-30 21:35 [sub] T2b: moscowEcosystem (a): dropped rushHourTraffic/trafficEnvironment/rushHourEnabled expectations (source already dropped them)
- 2026-11-30 21:36 [sub] T2b: moscowTransit (a): car settings/state.traffic asserted gone; no-private-cars test asserts no traffic state
- 2026-11-30 21:37 [sub] T2b: saveFormat (a): packed/unpacked traffic-car tests replaced by station round-trip + legacy traffic save loads
- 2026-11-30 21:37 [sub] T2b: commandPalette (a): Traffic window + Traffic lens expectations removed (source removed them in minimapLenses/commandPalette)
- 2026-11-30 21:37 [sub] T2b: analyticsExport (a): removed modeSharePct/trafficFlowPct/activeCars columns from expectations (source dropped them)
- 2026-11-30 21:38 [sub] T2b: simWorkerPool (a): traffic fixture removed; compact map asserts no traffic key (restored industries/towns fixture block from HEAD after accidental cut)
- 2026-11-30 21:38 [sub] T2b: saveSpeed (a): traffic-car setup dropped, asserts vehicles exist instead
- 2026-11-30 21:39 [sub] T2b: roundAHonk (a): HOTKEY_ACTIONS count 41->40 (win:traffic hotkey removed in source); h=Help still asserted
- 2026-11-30 21:39 [sub] T2b: n8EditorFixes (a): state.traffic setup/asserts removed; subsidy asserts kept
- 2026-11-30 21:39 [sub] T2b: cityServicesAndInspector (a): traffic happiness now constant 80 (source); test asserts state.traffic ignored
- 2026-11-30 21:40 [sub] T2b: atmosphere (a): car headlight expectation -> 0 cones; mock cars/traffic removed
- 2026-11-30 21:42 [sub] T2b: aiCompanies (b-ish, legit pin change): world-hash re-pinned 79e7...->e4b6...; HEAD archive gives 79e7 and only diff is removed state.traffic (74396 chars); added explicit-0 == default invariant
- 2026-11-30 21:52 [sub] T2b: VERIFY full bun test 0 fail (4054 tests, artifacts/T2b_full.log); check-imports run
- 2026-11-30 21:53 [sub] done (anthropic:claude-haiku-5-5): Fix tests after traffic removal
- 2026-11-30 22:40 [lead] T3 verified (tests 4054/0, world-hash diff only traffic key, Playwright dev+dist, dist rebuilt); done
