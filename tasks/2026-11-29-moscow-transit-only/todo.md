# Focus mode step 1: switch off private cars, metro and trams game-wide (feature flags), add back one by one
- Status: done
- Created: 2026-11-29
- Goal: user: "Moscow scenario should be our focus ... take feedback from this to improve graphics, gameplay and everything ... the map is large and has so many unnecessary components. We should disable private cars, metro and trams for now and focus on building a realistic working city building game inspired by Workers & Resources." + "we should not simulate individual population; for now we can only simulate public transport." + "focus on one thing at a time, then expand."

- Goal update (user, 20:30): "This is not only for Moscow: we need to disable these features for now and add them one by one." -> project-wide feature flags, not a Moscow variant.

## Roadmap (one step at a time; only step 1 is in progress)
1. **(now)** Feature flags `privateCars`, `metro`, `trams` = off for every game (js/config/features.js); each is re-enabled later as its own step. Individual agents = private cars only (population is aggregate).
2. Smaller map (crop to a core area) — needs a user choice of area.
3. Remove other unneeded components (airports, ferries, freight rail, industries?) — user decides.
4. Use Moscow play feedback for graphics/gameplay; then add W&R systems one at a time.

## Tasks
- [x] T0 [lead] wiring: game.js createScenarioGame passes `{variant}` to buildScenario; scenarios/index.js buildScenario(id, game, map, opts) forwards opts to MOSCOW_DATA.build; welcome text says "by bus" for the transit variant
- [x] T1 [sub haiku] Moscow `variant: 'transit'` (superseded by flags but kept: URL ?variant=transit, simulate --variant): moscow.js skip metro/cars, tram gates, main.js URL, titleMenu button, tests/moscowTransit.test.js 8/8
- [x] T3 [lead] core flags: js/config/features.js (DEFAULT_FEATURES privateCars/metro/trams=false, FEATURE_SETTINGS.privateCars = townTraffic, transitModeShift, congestionRouting, rushHourTraffic, trafficEnvironment; featureOn/setFeatures/resetFeatures/currentFeatures/settingDisabledByFeature); getSetting() returns false for keys of disabled features (settings.js:487); bunfig.toml preloads tests/setup/allFeatures.js (all on for the suite, verified); game.js welcome text
- [x] T4 [sub haiku] simulation gates: Moscow metro by flag, tram build/stop/model gates by flag, snapshot only when features match its bake, tests/features.test.js
- [x] T5 [sub haiku] UI: hide tram/metro/car-traffic tools, lenses, windows, settings rows while off; drop duplicate title-menu button
- [x] T2 [lead] verify: tests (new + moscow*), check-imports, simulate transit 1 year, browser (hosted rebuild), docs line

## Systems
- Individual agents: only private cars (`state.traffic.cars`, js/simulation/traffic.js:248). Population is aggregate (population.js header: cohorts, no individual citizens). Passengers are aggregate cargo units at stations.
- Car traffic gate: `getSetting(state,'townTraffic') === false` stops spawning (traffic.js:474, 512). `state.traffic` object always exists (save.js:677 creates it) — keep creating it, just with townTraffic off.
- buildMoscow (js/simulation/scenarios/moscow.js:268-344): metro loop `pickMetroLines`/`buildMetroLine` (~line 288), then cleanRail/cleanRoad, buses `buildBusLines`, industries, then settings townTraffic/transitModeShift/congestionRouting=true, `configureMoscowTrafficControls` (car signals), `enableMoscowModernSystems` (sets contracts, rushHourTraffic, cityEvents, trafficEnvironment = true), `state.traffic = createTraffic(state)`, `state.metro = {lines}`, airports, ferries, freight rail.
- Day-0 default Moscow: 114 vehicles = 84 metro trains, 1 mainline train, 24 buses, 3 aircraft, 2 ferries; 0 trams, no tram track. Trams become buyable only when tram track exists (vehicles.js modelAvailable). Tram build paths: buildLine(ctx,'tram',...) js/simulation/cmdTrack.js:251; buildRoadStop(ctx,x,y,'tram') js/simulation/cmdStation.js:175.
- Players cannot build "metro" as such (Metro is a minimap lens/window reading state.metro.lines; tolerate empty list).
- Snapshot: only the exact request {scenario:'moscow', seed:1} uses the prebaked day-0 snapshot (js/ui/scenarioSnapshot.js isSnapshotRequest); any extra key (variant) builds live.
- Saves: `isMoscowSave` matches "scenario":"moscow" — the variant keeps state.scenario='moscow' and adds `state.scenarioVariant='transit'` so saves load with Moscow data.
- Lead-owned: js/simulation/game.js, settings.js, js/config/cityBuildings.js, movement.js, companyManager.js, js/ui/windows/index.js, js/ui/settingsGroups.js.

## Result
- Commits: none (not asked). Uncommitted on main.
- Changes:
  - flags: js/config/features.js; getSetting gate in settings.js; bunfig.toml + tests/setup/allFeatures.js;
  - simulation gates: scenarios/moscow.js (metro and car steps), cmdTrack.js / cmdStation.js / vehicles.js (trams), ui/scenarioSnapshot.js (snapshot only with all flags on), tools/moscow/snapshot.js (bake all-on);
  - UI: js/ui/featureUi.js plus toolbar, hotkeys, minimapLenses, commandPalette, settingsGroups, settings / newGame / companies / constructionManager windows, cityHud, titleMenu;
  - Moscow variant `transit` kept (URL ?variant=transit, simulate --variant);
  - tests: features (12), featuresUi (14), moscowTransit (8);
  - README "Focus mode" section; HUD supply pill text "cars built".
- Verification:
  - full `bun test` 4044 pass / 0 fail across 516 files (~/tmp/r3/full-features.log); check-imports OK 1137;
  - runtime Moscow with the shipped flags (artifacts/focus_inventory.out): build 3.8 s; 30 vehicles = 24 buses, 1 train, 3 aircraft, 2 ferries; 0 metro lines, 0 tunnel tiles, 0 tram tiles; townTraffic false; after 30 days 0 cars;
  - hosted dist rebuilt (check:dist OK); Playwright (artifacts/focus_smoke.mjs, focus_moscow.png): Moscow loads in 8 s, City-style random game in 11.5 s; 0 cars, no tram or metro controls, lenses Map/Zones/Env, 0 page errors.
- Follow-ups / next steps (one at a time):
  1. smaller Moscow map;
  2. decide airports/ferries/freight rail/industries;
  3. the Traffic window (X) is still visible (it covers bus/truck congestion);
  4. ambient pedestrians (render-only, js/renderer/layers/livingCity.js) are still drawn;
  5. the Moscow day-0 snapshot is unused while flags are off (live build ~4-8 s).


## Log
- 2026-11-29 20:05 [lead] task created; roadmap set (one step at a time); T0 wiring done in game.js + scenarios/index.js
- 2026-11-29 21:40 [sub haiku] T1 done: moscow.js transit variant (no metro loop, townTraffic off, no car signals, rushHour/trafficEnv off, scenarioVariant set); tram gates in cmdTrack/cmdStation; main.js ?variant=transit; titleMenu 2nd Moscow button; simulate-city --variant; tests/moscowTransit.test.js 8/8 pass; default moscow tests 26/26 pass; check-imports OK
- 2026-11-29 21:41 [sub] done (anthropic:claude-haiku-5-5): Moscow public-transport-only variant
- 2026-11-29 20:35 [lead] user: disable game-wide, not just Moscow. Core feature flags added (features.js + getSetting gate + test preload); T4/T5 launched in parallel on Haiku
- 2026-11-29 21:53 [sub haiku T4] done: metro/cars gated in moscow.js buildMoscow (noMetro/noCars); trams gated in cmdTrack buildLine, cmdStation buildRoadStop ('Trams are disabled'), vehicles modelAvailable (kind tram); isSnapshotRequest false unless all flags on; tools/moscow/snapshot.js bakes all-on; tests/features.test.js 12/12 new, moscowTransit 8/8, moscow scenario/snapshot/metro 26/26, tram tests 33/33, check-imports OK
- 2026-11-29 21:53 [sub] done (anthropic:claude-haiku-5-5): Feature flags: simulation gates
- 2026-11-29 21:57 [sub haiku T5] done: UI gates via js/ui/featureUi.js (toolbar, flyouts, hotkeys+editor, lenses+bar+palette, settings rows, construction hub tram tools, companies colour rows, New Game car text/field, HUD workers pill, title menu extra button removed); tests/featuresUi.test.js 14/14; existing matching files 234/234; check-imports OK; Playwright flags-off: no tram/metro toolbar items, lenses Map/Zones/Env, 0 page errors
- 2026-11-29 21:57 [sub] done (anthropic:claude-haiku-5-5): Feature flags: hide disabled UI
- 2026-11-29 22:15 [lead] verified: suite 4044/0, Moscow focus inventory, hosted dist rebuilt + Playwright 0 errors; README section; task done (uncommitted)
