# Diagonal road near the Pushkin monument builds through buildings
- Status: done
- Created: 2026-12-01
- Goal: "around pushkin statue when i am building road with road build tool its generating unnecessary artifacts with diagonal road generation"

## Findings
- Pushkin monument = landmark r7d_pushkin, map tiles x70-73 y63-65 (core crop offset 169,183). Free tiles around it are few; the plaza neighbours are city buildings (#), landmarks (Kremlin, small OSM statues) and houses.
- Repro (artifacts/diag.mjs, Playwright, real mouse drags, Diagonal shape): drag (66,60)->(69,63) built road bits on 3 tiles that hold a `city` building (67,61 68,61 68,62); the building stays and the road ribbon is drawn through / under it (artifacts/diag1_ghost.png, diag3_after.png).
- Cause: trackRules.canAddBits blocks only house / industry / station / depot buildings; `landmark`, `city` and `hq` pass, for road, rail and tram, every shape (probe: line and path dry runs ok:true on each).
- Moscow core (seed 1): 0 tiles with road + landmark/city/hq, so blocking them breaks no existing map.

## Tasks
- [x] T1 canAddBits: every other building type blocks (ERR.landmark / ERR.hq / ERR.building)
- [x] T2 tests: road line, diagonal path, rail, tram refused on landmark / city / hq tiles; station/depot behaviour unchanged
- [x] T3 verify: targeted + full suite, Playwright repro again (drag refused, red ghost), build + check:dist, commit

## Result
- js/simulation/trackRules.js canAddBits: landmark -> "Tile occupied by a landmark", hq -> "...a company HQ", any other non station/depot building -> "...a building" (road, rail, tram; every shape and tool that uses canAddBits).
- tests/buildBlockedByBuildings.test.js (10); old trackRules fails 8/10.
- Verification: full suite 4183 pass / 0 fail / 523 files (artifacts/full_suite.log); check-imports OK; dist rebuilt + check:dist OK; Playwright artifacts/diag.mjs on Moscow :5199 (artifacts/after/): drag through the city building -> "Tile occupied by a building", red X, nothing built; drag through the monument -> "Tile occupied by a landmark"; diagonals on free tiles still build (8 and 9 tiles); no page errors.
- Not changed: the renderer still smooths a diagonal staircase into a curved ribbon (intended look).

## Log
- 2026-12-01 [lead] reproduced on :5199 Moscow; root cause found
- 2026-12-01 [lead] fix + tests; full suite 4183/0; Playwright repro now refused; committing
