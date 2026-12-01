# W&R R3: physical resources (per-building storage)
- Status: done
- Created: 2026-11-29
- Goal: "i want to mimic Workers & Resources" — roadmap step R3 (scratchpad/wr-direction.md): storage per building instead of the global stockpile; goods move only via vehicles.

## Tasks
- [x] T1 [sub deepseek] implement opt-in setting `physicalResources` + tests
- [x] T2 [lead] verify: targeted tests, check-imports, full suite, simulate-city determinism, browser inspector
- [x] T3 [sub deepseek] PLAYER_GUIDE section + settings rows

## Systems
- Today: recipes (js/config/supplyChain.js BUILDING_RECIPES) consume/produce in GLOBAL `state.supplyChain.stockpile` (js/simulation/supplyChain.js:150-200; MAX_STOCKPILE 500 :17; cycle 24 ticks :14).
- Bridge js/simulation/supplyFreightBridge.js: `syncSupplyStations` pushes recipe output qty onto nearest freight station within BRIDGE_RADIUS 6 every cycle *without* drawing from any stock (conjured); `onStationSupplyDelivery` (called js/simulation/orders.js:542) credits delivered cargo to the global stockpile for the nearest consuming building.
- purposefulTraffic.js:105-115 freight_supply trucks credit global stockpile too.
- Construction materials: consumeBuildingMaterials (supplyChain.js:231) draws steel/concrete from the global stockpile.
- Save: whole-state JSON; cityBuildings saved as-is (save.js:693).
- Design (lead): setting off = byte-identical behaviour. On: `building.storage{resId:qty}` per recipe building, cap STORAGE_CAP per resource; inputs from own storage, outputs to own storage (full -> shortage 'storage full'); bridge moves real stock building->station and delivery->consuming building storage; global stockpile = aggregate view recomputed each cycle (UI/HUD unchanged); construction draws from storages in building-id order. Republic preset turns it on.

## Result
- Not committed (user has not asked). Files: js/simulation/{settings,supplyChain,supplyFreightBridge,purposefulTraffic}.js, js/ui/settingsGroups.js, js/ui/windows/buildingInspector.js, tests/physicalResources.test.js (14 tests), tests/republicMode.test.js, docs/PLAYER_GUIDE.md.
- Verification: full bun test 3774 pass / 0 fail (artifacts/full-suite.log); check-imports OK 1095; simulate-city seed 7 physicalResources+workforce determinism MATCH; browser Republic game: iron mine Storage row "Iron Ore 100/100", aggregate stockpile = storage, 0 page errors (artifacts/republic_storage.png).
- Follow-ups: R4 construction from delivered materials; producer storage fills in ~4 days (STORAGE_CAP 100) so hauling is mandatory.

## Log
- 2026-11-29 13:27 [lead] task created; R2 done (see scratchpad/wr-direction.md)
- 2026-11-29 13:43 [sub] T1 done: physicalResources setting/helpers/tick+bridge+purposefulTraffic+inspector Storage row, 14 new tests; targeted 101 pass, check-imports OK, simulate-city determinism MATCH
- 2026-11-29 13:44 [sub] done (opencode-go:deepseek-v4.1-flash): R3 physical resources impl
- 2026-11-29 13:50 [sub] T3 done: PLAYER_GUIDE physicalResources rows + subsection (6 places, 14 lines added); coverage unchanged vs before (175/175 settings), anchors 0 broken, physicalResources tests 14 pass
- 2026-11-29 13:51 [sub] done (opencode-go:deepseek-v4.1-flash): Doc physicalResources in guide
- 2026-11-29 13:51 [lead] verified T1/T3, guide line ~803 stockpile note fixed; task done
