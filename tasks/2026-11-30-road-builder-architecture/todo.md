# Road builder architecture (Traficity-style road types + components)
- Status: done
- Created: 2026-11-30
- Goal: "lets focus on road building and how do user chooses type of road and different components like roundabout fly over and other components please help in creating architecture like traficity"

## Tasks
- [x] T1 [lead] inventory current road tools, prefabs, data model, UI entry points (artifacts/prefab_probe.js)
- [x] T2 [lead] architecture doc: notes/architecture.md
- [x] T3 [lead] decision (auto-continue): Phase 1 first (Road Builder panel), tile-grid model kept
- [x] T4 [lead] P1 contract in js/config/roadTypes.js: 5 types (street, oneway, avenue, boulevard, highway) with lanesFwd/lanesBack/category/median/sidewalk/speed/costPerTile/key; roadTypeOf(tile)
- [x] T5 [sub] P1 sim: buildLine writes tile.roadType; oneway sets tile.oneWay along drag; opts.upgrade converts in place (also down); per-type extra cost
- [x] T6 [sub] P1 UI: Road Builder window (type cards, draw shape, level, components, upgrade, bulldoze) + lineDrag options
- [x] T7 [sub] P1 render: ghost preview ribbon in true road-type width (SVG) while dragging
- [x] T8 [lead] verify P1: tests, Playwright click-through, screenshots, dist

## Systems
- Architecture: notes/architecture.md (registry of road types, component templates + entities, ground/deck levels, junction rules, Road Builder panel, phases P1-P5).
- P1 contract: ROAD_TYPES fields above; tile.roadType = id written by builds (legacy tiles derive via roadTypeOf). Tool options (lineDrag getOptions/setOption): roadType (id), shape ('L'|'diag'|'curve'|'circle'), level ('normal'|'tunnel'|'bridge' = railMode), upgrade (bool). Command opts to buildRoad/buildRoadPath: { roadType, lanes, highway, oneWay?: computed by sim from drag direction, upgrade }. Preview overlay: app.renderer.overlay.preview gains { roadType, path:[{x,y}...] } for the ghost.
- Key facts: interchanges today are flat 4-way junctions (prefab_probe: centre road=15, no deck); road bridge over road refused (landBridges.js:29); pathfinder node = tile index (pathfinder.js:80-146); 21 road items in Construction hub + 16 in toolbar Road+ group.

## Result
- Commits: none (uncommitted on main, HEAD f0f10ff; commit only when asked).
- Files: js/config/roadTypes.js (5 types), js/simulation/roadTypeBuild.js (new: upgradeRoadLine, oneWayDirs), js/simulation/cmdTrack.js (opts.roadType/upgrade), js/workers/simKernels.js (roadType copy), js/ui/windows/roadBuilder.js (new panel), js/ui/windows/index.js, js/ui/app.js, lineDrag tool opts, js/renderer/layers/roadGhost.js (new), js/renderer/renderer.js; tests roadTypeBuild (22), roadBuilderUi (11), roadGhost (8), roadTypes updated.
- Verification: full bun test 4131 pass / 0 fail / 524 files (~/tmp/r3/p1-full.log); check-imports OK 1159; Playwright artifacts/p1_e2e.mjs on dev + hosted dist: avenue build -> boulevard upgrade ($1,620 = 9x180) -> street downgrade ($135 = 9x15); one-way drag right-to-left -> oneWay=2; 0 page errors; screenshots t6_0*.png, p1_05/06/07*.png.
- Deploy: dist rebuilt (check:dist OK 2234 files 20.87 MB), served at tailnet :8080; core_smoke OK (0 errors).
- Follow-ups: road line builds not on undo stack (game.buildRoad/buildRoadPath lack _withUndo, pre-existing); boulevard has no planted-median visual; Construction Hub still has old road-type buttons; one-way over same-width street needs Upgrade mode; next = P2 component registry.

## Log
- 2026-11-30 03:30 [lead] task created
- 2026-11-30 03:55 [lead] inventory + architecture doc written; awaiting user decision

- 2026-11-30 04:05 [lead] P1 started: contract written, 3 subagents (sim, UI, render)
- 2026-11-30 20:22 [sub] T7 ghost: layers/roadGhost.js (ghostMasks, drawRoadGhost) hooked in renderer.js:556-558; tests/roadGhost.test.js; screenshots artifacts/t7_*.png
- 2026-11-30 20:22 [sub] done (anthropic:claude-haiku-5-5): P1 render: ghost road preview
- 2026-11-30 20:24 [sub] T6 Road Builder UI: window + lineDrag opts (upgrade/level/roadType, Tab cycles types, G upgrade) done; 11 new tests + 383 regression pass; Playwright: panel opens on '2', Avenue drag commits roadType avenue; upgrade-drag sim result not verified (T5)
- 2026-11-30 20:24 [sub] done (anthropic:claude-haiku-5-5): P1 UI: Road Builder panel
- 2026-11-30 20:27 [sub] T5 sim done: opts.roadType/upgrade/oneway in cmdTrack.js + roadTypeBuild.js; tests roadTypeBuild+roadTypes 30/30; related 731/731; moscow-family 1212/1212; check-imports OK
- 2026-11-30 20:27 [sub] done (anthropic:claude-haiku-5-5): P1 sim: road type build/upgrade
- 2026-11-30 21:10 [lead] T5 reviewed; T8 verified: full suite 4131/0, Playwright build/upgrade/downgrade/oneway on dev+dist, dist rebuilt; task done (uncommitted)
