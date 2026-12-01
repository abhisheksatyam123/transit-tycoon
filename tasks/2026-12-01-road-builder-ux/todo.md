# Road Builder: more intuitive + visual; direction selection; bridges
- Status: done
- Created: 2026-12-01
- Goal: "want you to enhance road builder tool and make it more intuitive and visual and ability to select directions bridges"

## Tasks
- [x] T1 [sub A] UI: redesign roadBuilder.js panel (visual steps, icons, live info), direction controls, bridge type cards, trumpet stem picker; lineDrag options dir/axis/bridge
- [x] T2 [sub B] sim+render: opts.oneWayDir reverse; bridge deck ghost (raised deck + pillars, type), bridge error tile; tests
- [x] T3 [lead] verify: tests, Playwright screenshots, dist

## Systems
- Interpretation (lead): "directions" = (1) one-way travel direction choice (Along drag / Reverse) instead of only drag direction, (2) single-tile piece orientation (Auto / X / Y, R rotates), (3) component orientation (Trumpet stem N/E/S/W; R key exists in ui/tools/trafficInfra.js:197-217). "bridges" = visible bridge choice in the panel (Auto + each bridges.js BRIDGE_TYPES available this year, with speed / span / cost) and a ghost that shows the bridge deck before building.
- Existing: lineDrag railMode 'bridge' (U key) + bridgeSel (K key cycles bridgeChoices = ['auto', ...bridgeTypesAvailable(year)]) -> opts.bridgeType; landBridges.planLandBridge (straight, heads equal height, >=3 tiles); planBridges in cmdTrack.js for water. Plan tiles carry level:'bridge'|'tunnel' (buildPreview.js).
- CONTRACT tool options (lineDrag road): getOptions() adds `dir: 'forward'|'reverse'`, `axis: 'auto'|'x'|'y'`, `bridgeChoices: [{id:'auto'|bridgeId, name, speed, minLen, maxLen, costMult}]` (bridgeSel indexes it). setOption('dir'|'axis'|'bridgeSel'). Keys: R = rotate axis (auto->x->y), V = flip one-way direction.
- CONTRACT command opts: buildRoad/buildRoadPath accept `oneWayDir: 'reverse'` (flips every oneWay value 1<->2 vs drag-derived; default forward = current behaviour); also applies to upgrade mode. `axis: 'x'|'y'` already supported for single tile (cmdTrack buildLine n===1).
- CONTRACT component tools: trumpet tool exposes getOptions(){dir:'N'|'E'|'S'|'W'} / setOption('dir', v).
- CONTRACT bridge errors: dryRun failures from bridge planning may carry `badTiles:[{x,y}]` (tiles that block) for the ghost.

## Result
- Commits: none (uncommitted on main).
- UI: js/ui/windows/roadBuilder.js rewritten (mode bar Build/Upgrade/Bulldoze; steps 1 type cards with cross-sections, 2 draw icons, 3 level + bridge type cards, 4 direction: one-way Along/Reverse, piece Auto/X/Y, trumpet compass; 5 components; pinned live info strip); css/roadBuilder.css (new, linked in index.html); lineDrag.js dir (V) / axis (R) / bridgeChoices / badTiles / bridgeType label; trafficInfra.js trumpet dir option.
- Sim/render: roadTypeBuild.js + cmdTrack.js oneWayDir reverse; landBridges.js + planBridges badTiles + bridgeType; buildPreview.js deckH; buildGhost.js bridge deck at head height + pillars, tunnel dashed path + portals, bad tiles red X.
- Verification: full suite 4126 pass / 0 fail / 515 files (artifacts/lead_full.log); check-imports OK 1146; Playwright via real road tool (artifacts/lead_bridge.mjs) on dev + hosted dist: land bridge ghost floats at head height and builds cantilever_steel_3 deck h4; mismatched heads -> red, both heads badTiles; one-way Reverse builds oneWay=2; 0 page errors; screenshots lead_*.png, 01-04*.png. dist rebuilt 20.66 MB; core_smoke OK.
- Follow-ups: help list (hotkeys.js) lacks V/R; tunnel errors have no badTiles; water bridges (planBridges) carry no bridgeType.

## Log
- 2026-12-01 10:45 [lead] task created; T1+T2 delegated in parallel
- 2026-12-01 08:44 [sub] T2 sim+render: oneWayDir reverse, badTiles, bridgeType, bridge/tunnel/badTile ghost; tests/roadDirBridge.test.js 18 pass; full suite running -> artifacts/T2_full.log
- 2026-12-01 08:45 [sub] T1 UI done: roadBuilder.js redesign, lineDrag dir/axis/bridgeChoices + badTiles/bridgeType, trumpet dir, css/roadBuilder.css; screenshots in artifacts/
- 2026-12-01 08:45 [sub] done (anthropic:claude-haiku-5-5): T1 UI: Road Builder redesign
- 2026-12-01 08:52 [sub] T2 full suite done (see artifacts/T2_full.log)
- 2026-12-01 08:52 [sub] done (anthropic:claude-haiku-5-5): T2 sim+render: direction, bridge ghost
- 2026-12-01 12:10 [lead] verified via real tool (bridge/mismatch/oneway reverse), full suite 4126/0, dist rebuilt; done
