# Road line builds on the undo stack
- Status: done
- Created: 2026-12-01
- Goal: Continue from Traficity research: road line builds (drag and path) must be undoable like other build actions (top recommendation in tasks/2026-12-01-traficity-research/notes/traficity.md).

## Tasks
- [x] T1 [sub haiku] wrap buildRoad / buildRoadPath / buildRoadTunnel / buildRoadBridge in game.js with _withUndo; add a test
- [x] T2 [lead] verify (targeted tests, full suite detached, import check, build) and commit with Task trailer

## Systems
- js/simulation/game.js: `_withUndo(label, coords, opts, fn)` (~line 549) snapshots coords via captureTileRegion, then records via recordBuildUndo on success; skips when opts.dryRun.
- Currently wrapped: upgradeHighway, roundabouts, interchanges, lane add/remove, buildings. Not wrapped: buildRoad (~323), buildRoadPath (~327), buildRoadTunnel, buildRoadBridge.
- withLineArea / withPathArea (~162-175) attach the render area; keep them.
- Staged construction (road.js command) queues a job instead of building; no undo needed for that path.
- Coords for a line: exact L route from linePath (network.js), same route buildLine uses. For a path: the path tiles.

## Result
- Changes: js/simulation/game.js (buildRoad, buildRoadPath, buildRoadTunnel, buildRoadBridge go through _withUndo; _lineCoords uses linePath), tests/roadLineUndo.test.js (4 tests).
- Verification: full suite 4137 pass / 0 fail / 519 files (artifacts/full_suite.log); import check OK 1152 files; dist rebuilt, check:dist OK (2235 files, 20.68 MB).
- Not done: no Playwright check (sim-only change; UI path unchanged).
- Follow-ups: Traficity list items still open (add-lane tool, junction turn editing, etc.).

## Log
- 2026-12-01 14:30 [lead] task created; from traficity research rec #1
- 2026-12-01 13:50 [sub] buildRoad/Path/Tunnel/Bridge wrapped in _withUndo (game.js); tests/roadLineUndo.test.js added (4 pass); 74 buildRoad test files: 719 pass 0 fail; check-imports OK
- 2026-12-01 13:54 [sub] done (anthropic:claude-haiku-5-5): Road line builds onto undo stack
- 2026-12-01 15:05 [lead] verified: full suite 4137/0, dist rebuilt OK; committing
