# Moscow road network upgrade: clean SVG roads, no wavy/zig-zag roads
- Status: done
- Created: 2026-11-30
- Goal: "I want you to upgrade road networkin moscow and use SVG code to generate road insted of sprites. most of the road are to wavy or ziz zagy not of good quality."

## Tasks
- [x] T1 [lead] measure (artifacts/classify.js, before_*.png): 2275 SVG road tiles; 54 sprite tiles = 39 staircase-corner nodes (pack diag sprite = grey speckled patches), 12 road depots, 3 water nodes
- [x] T2 [lead] root cause of wobble: net/fit.js simplifyChain tries DP eps ladder [0.62,0.8,1.0] for the WHOLE chain and falls back to 0.62 if any sample leaves the chain tiles -> long OSM staircases keep many vertices -> fillets + relax make S-bends
- [x] T3 [lead] fit.js: greedy corridor simplification (longest straight that stays inside chain tiles) + larger radii for gentle bends
- [x] T4 [sub] transport.js: SVG for staircase-corner node tiles and water node tiles (no pack/pixel sprites)
- [x] T5 [lead] verify: classify.js (0 non-depot sprite tiles, lower flips), netFit tests, full suite, screenshots, dist

## Systems
- Road render paths (from 2026-11-29-road-width-curves): degree-2 tiles -> net edges (net/index.js) smoothed by net/fit.js smoothPath (DP simplify + OpenLoco fillets + relax) -> per-tile SVG ribbons (net/texTile.js svgRoadScene -> svg/roadSvg.js). Node tiles (degree!=2, buildings, crossings, lane steps on land) -> layers/transport.js svgJunctionSprite; water nodes, crossings w/o SVG, tunnels etc. fall back to pack/pixel sprites.
- Moscow data: baked raster only (js/config/maps/moscow.js road/roadClass RLE layers, 100 m tiles); raw OSM vectors not on disk (tools/moscow/bake.js expects /home/abhi/project/city_sim/scratchpad/moscow/raw, missing) -> fix geometry in the renderer fit, not by re-baking.
- Moscow road raster: js/simulation/scenarios/moscowRoad.js / moscowLand.js / moscowTiles.js from baked OSM layers (js/config/maps/moscow.js).

## Result
- Uncommitted. js/renderer/net/fit.js: corridorSimplify (greedy longest straight inside chain tiles grown 0.3) replaces global DP eps ladder; gentle bends (<~35°) get a 5-tile arc. js/renderer/layers/transport.js: roadNodeRoute -> staircase corners + water nodes draw SVG (bridge style); js/renderer/svg/roadSvg.js: '|bridge' in junction sprite key. Tests: tests/roadCurveRadius.test.js (+staircase wobble test, fails on old code), tests/roadSvgNodes.test.js (7).
- Metrics (classify.js): sprite road tiles 54 -> 12 (only road depots); curvature flips/10 tiles 0.79 -> 0.60; edges with >2 flips/10 tiles 9 -> 3. Synthetic staircase wobble 18.8 deg -> 3.8 deg.
- Verified: bun test 4090/0 (~/tmp/r3/mrq-full.log); check-imports OK 1152; dist rebuilt (check:dist OK) + hosted Moscow smoke 0 errors / 0 lost; screenshots before_* vs fit2_*, plot_se.png vs plot_se2.png.
- Follow-ups: short S-jogs remain where a diagonal road enters a junction (node ends are forced axis-aligned for 0.5 tile); raw OSM vectors missing so the raster itself can't be re-baked.

## Log
- 2026-11-30 02:15 [lead] task created
- 2026-11-30 02:35 [lead] measured sprite tiles + wobble root cause (classify.js: 0.79 curvature flips / 10 tiles, 9 edges > 2)
- 2026-11-30 00:37 [sub] T4 done: staircase corners + water nodes now SVG (transport.js roadNodeRoute, roadSvg bridge cache key); classify sprites 54->12 depots; tests 43+7 pass, check-imports OK
- 2026-11-30 00:37 [sub] done (anthropic:claude-haiku-5-5): T4 SVG for sprite road tiles
- 2026-11-30 03:20 [lead] corridor fit + SVG node tiles done; full suite 4090/0; dist rebuilt; task done (uncommitted)
