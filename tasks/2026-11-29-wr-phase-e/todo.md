# W&R wave 5 (parallel): R12 customs & trade + R13 state budget
- Status: done
- Created: 2026-11-29
- Goal: continue the spec roadmap in parallel waves (user: "start working in parallel and keep updating"). Waves 1-4 (Phase A, R6/R9, R7/R10, R8/R11) are done and closed.

## Tasks
- [x] T0 [lead] pre-register settings `customs`, `stateBudget` (default false, Republic true, group economy, preset test mirror); 18 settings/preset tests pass
- [x] T1 [sub deepseek → lead finished] R12 customs and trade — owns js/simulation/customs.js NEW, js/config/customsBuildings.js NEW, js/ui/windows/trade.js NEW, js/simulation/supplyChain.js (export settlement), tests/customs.test.js
- [x] T2 [sub deepseek → lead finished] R13 state budget — owns js/simulation/stateBudget.js NEW, js/ui/windows/budget.js NEW, js/ui/windows/finances.js, js/simulation/cityBudget.js, tests/stateBudget.test.js
- [x] T3 [lead] integrate: merge CUSTOMS_BUILDINGS into CITY_BUILDINGS, register both windows, wire ticks, catalogue counts, full suite, determinism, browser check
- [x] T4 [sub haiku] docs: PLAYER_GUIDE customs + budget sections, SPEC roadmap rows

## Systems
- **Delegation rule (user, 2026-11-29): only delegate to `anthropic:claude-haiku-5-5`.** DeepSeek provider also returned 404 twice this wave.
- Settings count was 186 before this wave; now 188 (Republic preset 30 keys). Settings live in js/simulation/settings.js (DEFAULT_SETTINGS) and js/ui/settingsGroups.js (group 'economy'); preset mirror in tests/republicMode.test.js.
- Money: `state.company.money` is the single purse today (js/simulation/loco/company.js, economy.js). Upkeep exists via `serviceUpkeep` (cityBudget.js), taxes via `cityTaxes` (cityBudget.js). Recipe export revenue is `recipe.exportValue` × units in `state.supplyChain.dailyRevenue` (js/simulation/supplyChain.js, see `dailyRevenue` and the export accounting near the end of tickSupplyChain).
- Catalogue: CITY_BUILDINGS = 48 (assembled in js/config/cityBuildings.js from SUPPLY_AND_RESEARCH + LOGISTICS + POWER + WATER + SERVICE + FUEL + CUSTOMS). Catalogue-count asserts in tests/cityBuildings.test.js:23, tests/industryAndHousingDiversity.test.js:19, tests/waterNetwork.test.js:91.
- Windows: registry js/ui/windows/index.js maps name -> openXxx(app, arg); each window module exports `open<Name>`. Lead registers new windows.
- Determinism: no Math.random/Date.now in js/simulation; plain-JSON state only; `bun tools/simulate-city.js` checks save/load determinism MATCH.
- Lead-owned (subagents must not edit): js/simulation/game.js, js/config/cityBuildings.js, js/simulation/settings.js, js/ui/settingsGroups.js, js/ui/windows/index.js, tests/republicMode.test.js, js/simulation/movement.js.

- **Wave 5 result.**
  - R12 customs (js/simulation/customs.js, js/config/customsBuildings.js, js/ui/windows/trade.js): customs_house 3x2 $24k, 24 jobs, radius 8 (bridge 6). Exports are split 60% local / 40% hard currency, with prices drifting 0.8-1.25 per seed and month. With customs off, exports keep the old flat `exportValue`. `tickCustoms` runs monthly in townManager. `settleImport` exists but **nothing calls it yet**.
  - R13 state budget (js/simulation/stateBudget.js, js/ui/windows/budget.js, finances.js): wages are 12 per staffed worker and retail margin is 0.35. Bankruptcy has a 3-month grace and a penalty of 10; the flag clears once money >= 0 and loan <= cap. Hard debt is capped at 50k, requires customs, and is credited to the customs purse. `budgetMonth` runs in companyManager; `noteBudgetSupplyTick` runs in game.js. A budget happiness delta feeds cityServices. Finances shows the rows Retail sales / State wages / Utility upkeep.
  - Windows `budget` and `trade` are in the registry, the palette, and the Finances buttons.

## Result
- Commits: none (user has not asked to commit). All W&R waves 1-5 are uncommitted in the working tree, on branch main, not pushed.
- Deploy: dist/ rebuilt 2026-11-29 18:43 and hosted on the tailnet at http://abhi.tail786840.ts.net:8080 (tools/host.sh, not a systemd service); host:check passed. The dist/build.json stamp says f0f10ff even though the hosted code is uncommitted.
- Verification (2026-11-29):
  - `bun test` 3994 pass / 0 fail across 512 files (artifacts/full-phaseE-final2.log);
  - `bun tools/check-imports.js` OK, 1126 files;
  - simulate-city seed 7, 2 years, real money, all 12 W&R settings: error=0, invariants ok, determinism MATCH (artifacts/sim-phaseE-final.log);
  - Playwright (artifacts/phase_e.mjs): 0 page errors and no [object Object]; Budget, Trade and Finances render (artifacts/phase_e_*.png).
- Follow-ups:
  - route imports through `settleImport` (construction "Buy imports" still uses its own IMPORT_MARKUP);
  - contracts -> state plans (otherIn/otherOut = 0);
  - a new Republic game loses about $1.9k/month in wages until shops are supplied (balance check);
  - per-vehicle fuel gauge;
  - the PLAYER_GUIDE Landscape-tools table omits fuel/customs buildings; SPEC §2.1 test counts are stale;
  - `dist/` rebuild;
  - R14 country scale, R15 management UI; R5 needs an owner decision.

## Log
- 2026-11-29 16:58 [lead] task created; settings customs + stateBudget pre-registered (18 tests pass); R12 + R13 launched in parallel
- 2026-11-29 17:20 [lead] R12 subagent died on provider 404 after writing all files; lead reviewed: 25/25 customs tests, off path unchanged (flat exportValue), wired CUSTOMS_BUILDINGS (catalogue 48), Trade window, tickCustoms monthly, customs_house style; 105 related tests pass; simulate-city customs on/off MATCH
- 2026-11-29 17:55 [lead] user: delegate only to Haiku from now on. R13 subagent killed before reporting; lead reviewed + fixed: hard loans now credit the customs purse (were debt with no money), customsHard reads tradeBalance/hardCurrency (was cumulative revenue), interest uses the real monthlyLoanInterest, cash lines booked as Finances rows (State wages / Retail sales / Utility upkeep); wired budgetMonth in companyManager, noteBudgetSupplyTick in game.js, budget happiness penalty in cityServices, Budget+Trade windows (registry, palette, Finances buttons); fixed Trade window [object Object] bug; docs launched on Haiku
- 2026-11-29 18:25 [sub docs] T4 done: PLAYER_GUIDE customs+budget subsections, Customs House row (48 buildings), 2 settings rows x2 tables, palette/windows/Republic text; SPEC R12/R13 rows, 188 settings, 48 buildings, thirteen systems; imports gap documented (settleImport uncalled); checks: no dup headings, no stale counts
- 2026-11-29 18:25 [sub] done (anthropic:claude-haiku-5-5): Docs for R12 and R13
- 2026-11-29 18:45 [lead] wave 5 closed: full suite 3994/0, check-imports OK, simulate-city all-12 MATCH, Playwright 0 errors; artifacts saved; status done (uncommitted)
- 2026-11-29 18:46 [lead] user asked if ready to play/deploy: rebuilt dist/ (build:web OK, check:dist OK 2234 files 20.76 MB); dist smoke on serve-dist :5288 (now stopped): city/classic/republic new games run 180 days with 0 page errors, no [object Object], not bankrupt (artifacts/dist_smoke.mjs, dist_republic.png); dist/build.json stamps commit f0f10ff although the tree is uncommitted
- 2026-11-29 18:50 [lead] hosted rebuilt dist/ on tailnet via tools/host.sh start (pid 223758) http://abhi.tail786840.ts.net:8080; host:check all passed; still uncommitted (stop: bun run host:stop)
- 2026-11-29 19:15 [lead] user asked how to test Moscow vs real-life vehicle counts: bun test tests/moscow 99/0; simulate:moscow 1y error=0 invariants ok MATCH (465s, 778 MB; artifacts/sim-moscow.log); hosted ?scenario=moscow loads in 4.1s, 0 page errors; day-0 inventory (artifacts/moscow_counts.js): 457x663 tiles @100m, 79 towns, pop 563k, 114 vehicles = 84 metro trains (17 lines, 3 cars, 120 pax) + 1 mainline train + 24 buses (31 pax) + 3 aircraft + 2 ferries, traffic car cap 700 (MAX_CARS_LIMIT js/config/traffic.js:9)
