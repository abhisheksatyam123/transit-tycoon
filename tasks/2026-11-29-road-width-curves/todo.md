# Road building: variable road widths (Traficity-inspired), then curve geometry
- Status: done
- Created: 2026-11-29
- Goal: "help me in enhancing the rail and road view and curve geometry for road take inspiration from traficity. and for now only focus on road building i see roads are of constant width we need to change that."

## Tasks
- [x] T1 [lead] map road data model + render pipeline; test bed + before screenshots (artifacts/before_*.png)
- [x] T2 [lead] shared contract js/config/roadTypes.js (ROAD_TYPES, visualLanes, carriageHalfWidth, LANE_W)
- [x] T3 [sub] road tool: road type picker (Street 2 / Avenue 4 / Boulevard 6 / Highway), buildLine opts.lanes
- [x] T4 [sub] roadSvg.js: lane-driven widths + markings, per-arm junction widths, 2-arm taper
- [x] T5 [sub] net/texTile/transport wiring: lanes in style objects, node at lane changes, cache keys
- [x] T8 [sub+lead] chunk-seam / staircase ribbon gaps (groundCache second ribbon pass over byTile tiles; texTile BOX 6 -> 0.6U)
- [x] T6 [lead] verify: bun test 4079/0, check-imports OK, testbed fix4_* + Moscow after_msk_* screenshots (dist NOT rebuilt)
- [x] T7a [lead] lane-aware bend radius: net/fit.js wideRoadRadius (2 lanes 1.2, 4 lanes 1.43, 6 lanes 1.65 cap), passed via smoothPath opts.lanes from net/index.js; tests/roadCurveRadius.test.js
- [ ] T7b [open] further curve work (junction corner rounding, longer smooth diagonals) — pending user feedback

## Systems
- Sim lane data: `tile.roadLanes` 1..6 (js/simulation/laneControl.js `getRoadLaneCount`: roadLanes else highway?4:2; addLane/removeLane tools; addLane sets highway=1 at >=4). `tile.highway` (=1) from road tool `H` / opts.highway (js/simulation/cmdTrack.js ~313-367). `tile.avenue` 0..3 = Moscow road class (1 motorway, 2 primary, 3 secondary). `tile.owner==='town'` or avenue>0 => paved (kerb+sidewalk).
- Renderer before: widths ignore lanes. Active path = modern + SVG: degree-2 tiles -> net edges (js/renderer/net/index.js getNet, edges smoothed by net/fit.js) -> per-tile SVG ribbons (net/texTile.js svgRoadScene -> svg/roadSvg.js ribbonItems/roadBands); node tiles (degree!=2, buildings, crossings) -> layers/transport.js ~228-275 -> roadSvg.svgJunctionSprite(mask, style, makeSprite, armStyles, t0) -> junctionItems. Style object everywhere `{paved, cls, hwy}`. Old half widths: rural 0.215, town 0.24 (walk 0.47), avenue 0.30, highway 0.5.
- New contract (js/config/roadTypes.js): style gains `lanes` (= visualLanes(tile)); carriage half width = 0.04 + 0.065*lanes (1:.105 2:.17 4:.30 6:.43). Arm width at a node = min(node lanes, neighbour lanes); degree-2 tile with a connected neighbour of FEWER lanes becomes a net node and draws a taper. Road tool never downgrades lanes of existing road tiles.
- Test bed: artifacts/testbed.mjs (run from ~/tmp/e2e as road_testbed.mjs; fixed seed 4242 96x96, flattened 34x34 at (30,30)); dev server http://localhost:5199 (PORT=5199 bun server.js, serves source).

## Result
- Uncommitted. Files: js/config/roadTypes.js (new), js/simulation/cmdTrack.js (opts.lanes), js/simulation/laneControl.js (export LANE_ADD_COST), js/ui/tools/lineDrag.js (H cycles road type), js/ui/windows/constructionManager.js (type buttons), js/ui/hotkeys.js, js/renderer/svg/roadSvg.js (lane bands, per-arm junctions, taper), js/renderer/net/index.js (lane-step nodes, e.lanes), js/renderer/net/texTile.js (lanes in styles/keys, BOX), js/renderer/layers/transport.js (armStyles all arms), js/renderer/groundCache.js (ribbon 2nd pass); tests roadTypes/roadLanesNet/roadSvg.
- Also js/renderer/net/fit.js (wideRoadRadius) + tests/roadCurveRadius.test.js.
- Verified: bun test 4081 pass / 0 fail (~/tmp/r3/road-final2.log); check-imports OK 1147; Playwright testbed 0 page errors.
- Hosted: dist rebuilt (check:dist OK, 2234 files, 20.82 MB), tailnet http://abhi.tail786840.ts.net:8080 serving it; hosted Playwright testbed 0 errors, Moscow 1.1s load / 0 lost / 0 errors.
- Follow-ups: T7b junction corner rounding + long smooth diagonals (pending user feedback); Moscow node count rises (avenue meets street = taper node), perf unmeasured; road-type buttons not clicked in a browser.

## Log
- 2026-11-29 23:55 [lead] task created; before screenshots confirm lanes 1..6 all drawn same width
- 2026-11-29 23:13 [sub] T3 done: cmdTrack opts.lanes, lineDrag roadType cycle (H), constructionManager type buttons, hotkeys label, tests/roadTypes.test.js; 85 files 768 pass
- 2026-11-29 23:13 [sub] done (anthropic:claude-haiku-5-5): T3 road type picker
- 2026-11-29 23:19 [sub] T4 roadSvg lane widths done: roadBands lane-driven (LANE=0.13 per lane, dividers/median/yellow by count), junctionItems per-arm lanes + straight taper, styleCode/sprite keys include lanes; tests 26/26 pass, check-imports OK
- 2026-11-29 23:20 [sub] done (anthropic:claude-haiku-5-5): T4 roadSvg lane widths
- 2026-11-29 23:27 [sub] T5 wiring: lanes in style objects, lane-step nodes in net/index.js, arms per neighbour in transport.js, cache keys; tests/roadLanesNet.test.js 7/7; full bun test 4079 pass 0 fail
- 2026-11-29 23:28 [sub] done (anthropic:claude-haiku-5-5): T5 net lanes wiring
- 2026-11-29 23:45 [sub] T8 chunk seam: ribbons moved to 2nd pass per chunk (+1 ring) in groundCache.js; wedges reduced 347->234 grass px, not fully gone; bun test 4079 pass 0 fail
- 2026-11-29 23:45 [sub] done (anthropic:claude-haiku-5-5): T8 chunk seam road artifacts
- 2026-11-30 00:50 [lead] fixed residual seams (groundCache byTile pass, texTile BOX); full suite 4079/0; screenshots fix4_*; awaiting user feedback before curves step
- 2026-11-30 01:20 [lead] T7a lane-aware bend radius; full suite 4081/0; curve_after_* screenshots (short dead-end legs look unchanged: radius limited by leg length)
- 2026-11-30 01:35 [lead] dist rebuilt + hosted smoke OK; task done (uncommitted)
- 2026-11-30 02:10 [lead] fixed dark patch on Moscow bridge (78,90): lane-step made a water tile a node -> pixel-art fallback; laneStep skips water (net/index.js) + test; full suite 4082/0; dist rebuilt
