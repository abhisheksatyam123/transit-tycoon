# Focus mode step 2: smaller Moscow map (core 16 x 16 km around the Kremlin)
- Status: done
- Created: 2026-11-29
- Goal: user: "the map is large and has so many unnecessary components" + "focus on one thing at a time". Step 1 (private cars/metro/trams off) is done; this is step 2: crop Moscow to a core area. Lead default (user was offered the choice, then told to continue): 160 x 160 tiles (16 x 16 km) centred on the Kremlin.

## Tasks
- [x] T0 [lead] flag `moscowFullMap: false` in js/config/features.js (tests preload all flags on -> full map, existing tests unchanged)
- [x] T1 [sub haiku] crop module + build integration + tests
- [x] T2 [lead] verify: suite, runtime inventory, simulate, browser

## Systems
- Baked map js/config/maps/moscow.js `MOSCOW`: width 457, height 663, tileMeters 100, bbox {s,w,n,e}; RLE string layers terrain, road, roadClass, rail, metro, metroLine, landuse, bldLevels, bldCount, density (decode via decodeRLE in moscowTiles.js; decodeLayers(baked) needs exact width*height length else fills default); arrays metroLines[17] {ref,name,nameEn,color,stations[{x,y,..}],ring}, railStations[0], districts[273] {name,nameEn,x,y}, landmarks[19] {id,name,x,y}, airports[3] {id,name,nameEn,x,y,w,h,runways}.
- Absolute coordinates beyond the baked map: `project(lat, lon)` js/simulation/scenarios/moscowTiles.js:18 (PROJ lonW 37.22, latN 55.99) used by moscow.js:55 (landmark fallback), moscow.js:81 (INDUSTRY_SITES lat/lon), moscowAirports.js:32, moscowLandmarks.js:48; LM3D ensembles (js/config/landmarks3d.js, registered in moscowRegistry LM3D) hold absolute `tiles: [[x,y],...]` (moscowLandmarks.js:142). Everything else derives from layers or the kremlin tile with relative tl() distances.
- Core probe (bun): Kremlin tile 249,263. 160-square x0=169,y0=183: 41/273 districts, 21% of density, 18/19 landmarks (missing: ostankino_tower@245,188? check), 0 airports, 3614 road / 1713 rail / 712 water tiles.
- Feature flags: js/config/features.js featureOn/setFeatures; test preload tests/setup/allFeatures.js turns all on. Snapshot (js/ui/scenarioSnapshot.js) is used only when all flags are on.

## Result
- Commits: none (not asked). Uncommitted on main.
- Changes:
  - flag `moscowFullMap: false` in js/config/features.js (README Focus mode table updated);
  - js/simulation/scenarios/moscowCrop.js (new): `MOSCOW_CORE` (160x160 around Kremlin, x0=169, y0=183) and pure `cropBakedMap`;
  - js/simulation/scenarios/moscowTiles.js (`setProjectionOrigin`, `map.crop` stored when cropped), js/renderer/sprites/lm3d.js + js/renderer/renderer.js (shift baked 3D landmark wx/wy by `map.crop` so Kremlin/Red Square/Christ the Saviour render on the cropped map), moscow.js (crop when flag off, skip off-map industry sites, pass `{skipBuildings:true, retry:true}` to joinRoadComponents when cropped), moscowLandmarks.js (shift LM3D ensembles), moscowAirports.js (skip off-map airports);
  - js/simulation/scenarios/moscowLand.js: `joinRoadComponents` gains `opts.skipBuildings` (never attach road connectors to depots/stations) and `opts.retry` (repeat passes until no more components join) — fixes 8 lost buses / 18 broken bus routes on the cropped map while keeping the full-map snapshot byte-identical;
  - tests/moscowCore.test.js (new, 15 tests incl. 0 lost vehicles and all bus routes reachable), tests/features.test.js updated for the 4th flag.
- Verification:
  - full `bun test` 4058 pass / 0 fail across 517 files (~/tmp/r3/full-core2.log); check-imports OK 1140;
  - runtime probe (artifacts/core_probe.out): 160x160 map builds in 526 ms, 42 towns, pop 265,101, 27 vehicles (24 buses, 2 ferries, 1 freight train), 0 lost, 60 days in 1.7 s, save/load equal JSON;
  - hosted dist rebuilt (check:dist OK) and verified in Playwright (artifacts/core_smoke.mjs, core_moscow.png): loads in 1.8 s, 160x160, 0 lost, 0 cars, 0 page errors; screenshot visually verified with 3D Kremlin/Red Square/Christ the Saviour in place.
- Follow-ups:
  - step 3: decide whether to keep or disable ferries, freight rail and industries in focus mode;
  - step 4: use Moscow play feedback for graphics/gameplay, then add W&R systems one at a time.


## Log
- 2026-11-29 22:30 [lead] task created; core = 160x160 around Kremlin; flag moscowFullMap added; T1 delegated to Haiku
- 2026-11-29 22:20 [sub haiku] T1 done: cropBakedMap + MOSCOW_CORE (moscowCrop.js), buildMoscow crops when flag off (projection origin + LM3D shift), airports/industries off-core skipped with log; tests/moscowCore.test.js 14/14 pass; regression suites 82/83 (features.test.js:26 expects 3-key DEFAULT_FEATURES, moscowFullMap missing: T0 test gap); probe artifacts/core_probe.out
- 2026-11-29 22:20 [sub] done (anthropic:claude-haiku-5-5): Crop Moscow to 16 km core
- 2026-11-29 23:10 [lead] fixed joinRoadComponents depot-bridging + single-pass bugs (8 lost buses -> 0); full suite 4058/0, dist rebuilt, Playwright 2.1s 0 errors; task done (uncommitted)
- 2026-11-29 23:35 [lead] caught missing 3D Kremlin in screenshot: fixed lm3d crop offset (moscowTiles.js map.crop + lm3d.js + renderer.js); rebuilt dist, Playwright 1.8s 0 errors + screenshot verified; final full suite 4058/0
