# Singularity — Architecture & Module Contract

Original JavaScript transport-simulation game *inspired by* OpenTTD gameplay (tile map, towns,
industries, cargo chains, rail/road networks, stations, vehicles with orders, company finances).
No OpenTTD code or assets are copied (OpenTTD is GPL-2.0); all graphics are procedural canvas.

Zero runtime dependencies. Native ES modules in the browser (no bundler). `bun` for dev server + tests.

## Maintainability rules
- One responsibility per file; target < ~400 lines per file. Split when larger.
- Static game data (cargo, industries, vehicle models, costs) lives in `js/config/*`, not in logic files.
- `js/simulation/**` is PURE: no DOM, no `window`, no `Math.random` (use the game RNG), deterministic for a seed.
- Render/UI layers only read `game.state`, call Game queries and commands. They never mutate state directly.
- Each UI window is its own module in `js/ui/windows/`; each build tool its own module in `js/ui/tools/`.
- JSDoc on exported functions. Named exports only.

## Layout
Mirrors the user's existing project (`simcity_2000_project`: index.html + css/ + js/{config,simulation,renderer,input,ui,audio}),
but each area is a folder of small ES modules instead of one large script.
```
singularity/
  index.html                 entry; <script type="module" src="js/main.js">
  css/main.css, css/windows.css   dark-glass HUD theme (same palette as simcity_2000_project)
  server.js                  bun static dev server, port 5173 (`bun run dev`, PORT env override)
  package.json               scripts: dev, check (import checker), typecheck, build:web
  js/initialGame.js          selects URL scenario, autosave, fresh campaign or automation map
  js/main.js                 wiring: Game, Renderer, Minimap, UI, game loop, autosave
  js/config/                 static data tables: cargos, industries, vehicles, costs, names, traffic (car tunables)
  js/simulation/             PURE deterministic core (no DOM). Game class in game.js composes:
    constants rng events date map towns townGrowth industries cargo network trackRules pathfinder routing
    stations orders vehicles movement vehicleLife economy news naming state queries save
    cmdTrack (rail/road/demolish) cmdStation (stations/stops/depots) cmdVehicle (buy/orders/start/stop/sell)
    townRoads (connectTowns intercity roads, repairTownRoads) stationLinks (rail station end half-links)
    traffic trafficTrips (private cars: spawn, routes, congestion)
    diagnostics diagIssue diagChecksMap diagChecksEntities (issue detector, read-only)
    Command/sim modules receive ctx = {state, emit}.
  js/openloco/             (deleted 2026-11-08, gap #24: dead shadow engine, 0 production imports; archived scratchpad/archive/js-openloco-6f54b04.tar.gz; ruby net radii come from js/renderer/net/locoPieces.js)
  js/renderer/               isometric canvas: iso, camera, palette, groundCache, heights, slope, particles, minimap, renderer
    layers/   terrain transport objects overlays traffic (cars + congestion heatmap)
    sprites/  canvas shapes terrain transport houses buildings industries vehicles (procedural, cached)
  js/input/input.js          mouse/keyboard/wheel -> camera + active tool (keys incl. X traffic, G issues)
  js/ui/                     DOM: app (controller), toolbar, statusbar, windowManager, toast, storage, loop, diagCache, dom/format/icons/cargo
    tools/    one file per tool: rail road station busStop truckStop depot demolish query addOrder (+ lineDrag, placement, geometry)
    windows/  one file per window: tileInfo station town townList industry industryList depot buyVehicle
              vehicleList vehicleDetail orders finances news saveLoad newGame help traffic (Traffic Monitor) issues (City Issues)
  js/audio/sfx.js            synthesized Web Audio sound effects + mute
  tests/*.test.js            bun:test tests for js/simulation (helpers.js builds deterministic scenarios)
  tools/check-imports.js     verifies every relative import resolves to an existing export
  tools/simulate-city.js     headless real-city harness (see "Headless city harness" below)
```

## Coordinates & directions
- Tile (x, y), 0 <= x < width, 0 <= y < height, index = y * width + x.
- Direction bits: N=1 (y-1), E=2 (x+1), S=4 (y+1), W=8 (x-1).
  `DIRS = [{bit:1,dx:0,dy:-1,name:'N'},{bit:2,dx:1,dy:0,name:'E'},{bit:4,dx:0,dy:1,name:'S'},{bit:8,dx:-1,dy:0,name:'W'}]`,
  `OPPOSITE = {1:4,2:8,4:1,8:2}`.
- Tiles A,B adjacent are rail-connected iff A.rail has bit toward B AND B.rail has the opposite bit. Same for road.
- Isometric: screenX = (x - y) * TILE_W/2, screenY = (x + y) * TILE_H/2 - height*8.

## Tile
```js
{ terrain: 'grass'|'water'|'forest'|'desert'|'rock'|'snow', height: 0..7,
  rail: 0..15, road: 0..15,
  building: null
    | {type:'house', townId, level:1..4, variant:int}
    | {type:'industry', industryId, part:int}
    | {type:'station', stationId, kind:'rail'|'bus'|'truck', axis:'x'|'y'}
    | {type:'depot', depotId, kind:'rail'|'road', dir:1|2|4|8},
  owner: null|'company'|'town' }
```
Water tiles are unbuildable. Forest is cleared (cost) when building on it.

## Game state (`game.state`, plain JSON-serialisable)
```js
{ version:1, seed, rngState, tick, date:{year,month /*0-11*/,day /*1-based*/},
  map:{width,height,tiles:Tile[]},
  towns:[{id,name,x,y,population,houses:[{x,y}],passengersLastMonth,passengersTransported,goodsDelivered,growthCounter}],
  industries:[{id,typeId,name,x,y,w,h,production:{[cargoId]:perMonth},stock:{[cargoId]:n},producedLastMonth:{},transportedLastMonth:{}}],
  stations:[{id,name,x,y,kinds:{rail,bus,truck},tiles:[{x,y,kind}],cargo:{[cargoId]:[{amount,sourceX,sourceY,sinceTick}]},
             rating:{[cargoId]:0..100},lastPickup:{[cargoId]:tick},accepts:{[cargoId]:true}}],
  depots:[{id,kind,x,y,dir}],
  vehicles:[Vehicle],
  company:{name,money,loan,maxLoan,ledger:{current:{income,expenses,byType:{}},history:[{year,month,income,expenses}]}},
  news:[{tick,dateStr,text,kind:'info'|'good'|'bad',x?,y?}],
  traffic:{rngState, nextCarId, cars:[Car], load:number[] /*per tile, EMA*/, stats:{...}, perTown:{[townId]:{trips,failed,aborted}}, acc}, // see Traffic
  nextId }
```
## Vehicle
```js
{ id, name, kind:'train'|'road', modelId, wagonModelId, wagons, cargoId, capacity,
  load:{amount, sourceX, sourceY, sinceTick},
  state:'depot'|'running'|'loading'|'stopped'|'broken'|'lost',
  tx, ty, path:[{x,y}], pathIndex, progress /*0..1 between path[i] and path[i+1]*/, speed, maxSpeed /*tiles per tick*/,
  history:[{x,y}] /*recent tile centres, newest first; wagons trail along it*/,
  orders:[{stationId, full:boolean}], orderIndex, depotId,
  age, reliability, breakdownTicks, profitThisYear, profitLastYear, value, loadingTicks }
```

## Game API (js/simulation/game.js)
```js
export class Game {
  static create({seed=1234, width=96, height=96, startYear=1950, townCount=8, industryCount=18})
  static deserialize(json) ; serialize() -> string
  state
  step()                              // advance ONE tick (OpenLoco GameScene::tick, js/simulation/loco/gameLoop.js); day/month/year events
  stepDays(n)                         // tick until n calendar days have passed (a day = 65536/682 ~ 96 ticks)
  // Commands -> {ok:true, cost, ...extra} | {ok:false, error}. Last arg opts {dryRun:true} = validate+cost only.
  buildRail(x0,y0,x1,y1,opts)         // straight or L-shaped (x first, then y); connects consecutive tiles
  buildRoad(x0,y0,x1,y1,opts)
  demolish(x0,y0,x1,y1,opts)
  buildRailStation(x,y,axis,length,opts)
  buildRoadStop(x,y,kind,opts)        // 'bus'|'truck'
  buildDepot(x,y,kind,dir,opts)       // exit faces dir; connects track/road toward dir
  buyVehicle(depotId,{modelId,wagonModelId,wagons,cargoId}) -> {ok,cost,vehicle}
  setOrders(id,orders) ; startVehicle(id) ; stopVehicle(id) ; sendToDepot(id) ; sellVehicle(id)
  borrow(amount) ; repay(amount)
  // Queries
  tile(x,y) ; inBounds(x,y) ; tileInfo(x,y) -> {tile,town?,industry?,station?,depot?,lines:string[]}
  catchmentTiles(stationId) ; stationsNear(x,y,radius)
  getVehicleSegments(v) -> [{x,y,dir,part:'loco'|'wagon'|'bus'|'truck',cargoId,loaded}]  // float tile coords
  listModels(kind)                    // models available at current date
  on(event,fn) / off                  // 'news','day','month','year','income','vehicleArrived'
}
```

## Game loop (OpenLoco port, R12)
`js/simulation/loco/gameLoop.js` mirrors OpenLoco (MIT) `GameScene::tick` / `tickDate` / `Date::updateDayCounter`:
each tick runs tickDate (StationManager/VehicleManager/IndustryManager/MessageManager daily, then the date; at month end
TownManager, IndustryManager, CompanyManager (monthly1, HQ), VehicleManager monthly, Economy inflation (<= 2029),
quarterly/yearly company updates, then CompanyManager daily), then TileManager, TownManager, IndustryManager,
VehicleManager, StationManager and CompanyManager ticks. Managers live in `js/simulation/loco/*Manager.js` with
helpers `station.js`, `industry.js`, `town.js`, `vehicle.js`, `company.js`, `economy.js` (cargo payment:
`calculateDeliveredCargoPayment`). UI runs 40 ticks/s (`ui/loop.js` BASE_TPS). OpenLoco map elements / tile manager /
locoPieces.js centreline radii used by js/renderer/net/fit.js (see scratchpad/archive/js-openloco-6f54b04.tar.gz for deleted js/openloco/).

## Gameplay rules
- Cargo: PASS, MAIL, COAL, WOOD, OIL, GRAI, LVST, IORE, STEL, GOOD.
- Chains: Coal Mine->Power Station; Forest->Sawmill->GOOD; Oil Wells->Refinery->GOOD;
  Farm(GRAI,LVST)->Factory->GOOD; Iron Ore Mine->Steel Mill->STEL->Factory. Towns accept PASS, MAIL, GOOD.
- Payment = basePay * amount * manhattan(source,dest) * timeFactor(daysInTransit) (full until days1, decays after, floor 31/255).
- Station rating (0..100) from days since last pickup, waiting amount, last vehicle speed. Delivered share = rating%.
- Catchment radius: rail 4, bus/truck 3. Station accepts cargo if summed acceptance in catchment >= threshold.
- Vehicles: bought in depot, follow orders, load (full-load waits), unload + paid where accepted (else cargo stays aboard),
  running cost per year charged monthly, breakdowns based on reliability, reverse at terminus.
- Towns grow faster with transported passengers & delivered goods. Loan in 10k steps, interest monthly.

## Rendering: sloped terrain
- `js/renderer/heights.js` (`Heights`): continuous height field on tile **corners**. A corner's height is 0 next to
  water (flat shore), else the average of neighbouring tile heights. `surfaceH(x,y)` gives the height at a point.
- `js/renderer/slope.js` (`drawSloped`): draws each tile as two triangles split on the N–S diagonal, so roads and
  rail follow the slope. Rendering only; the simulation ignores slopes.
- `layers/terrain.js`: no interior cliffs; a dark earth skirt is drawn only on the map's south/east edges.
- `js/renderer/groundCache.js` (`GroundCache`, `CHUNK`=16, `MAX_CHUNKS`=24, `chunkScaleFor`): ground and transport are
  pre-rendered per 16x16 chunk. Raster scale follows zoom*dpr (0.5 / 1 / 2). Ground is always cached. LRU of 24 chunks;
  older chunks are released and stale-scale chunks are drawn scaled until rebuilt.

## World generation (roads and stations)
- `js/simulation/townRoads.js`: `connectTowns(state)` lays intercity roads at generation (`findRoadPath`, `layRoadPath`);
  `repairTownRoads(state)` re-splits town roads after growth.
- `js/simulation/stationLinks.js`: `stationTileBits`, `isStationPort` give rail station ends their half-links so track
  connects into a station at either end.

## Traffic (private cars)
- Tunables: `js/config/traffic.js` (`MAX_CARS`, `TRIPS_PER_POP_PER_DAY`, `CAR_SPEED`, `LANE_CAPACITY`,
  `CONGESTION_SLOW`, `STUCK_TICKS`, `DEST_MIX`, `CONGESTED_LOAD`, ...).
- `js/simulation/traffic.js`: `createTraffic`, `trafficTick` (move cars, lane capacity, congestion slow-down),
  `trafficDaily` (spawn, EMA of tile load, daily stats), `trafficCars`, `trafficStats`, `trafficLoad`.
- `js/simulation/trafficTrips.js`: `planTrip` (destination mix: same town 70%, nearest other town 20%, industry 10%),
  `repath` (A* route over road network, budget `PATH_MAX_NODES`), `roadNeighbour`, `linkBit`.
- Cars spawn from town houses. A trip with no route is **failed**; a car blocked for `STUCK_TICKS` is **aborted**.
- Own RNG stream: `state.traffic.rngState` (from `hashSeed(seed + ':traffic')`), so traffic never advances `game.rng`.
- Game API: `trafficCars()`, `trafficStats()`, `trafficLoad(x,y)`.

## Diagnostics (read-only)
- `js/simulation/diagnostics.js`: `runDiagnostics(game)` runs all checks; `summarizeIssues(issues)` counts by severity and category.
- Issue shape: `{id, severity:'error'|'warn'|'info', category, message, x?, y?, vehicleId?, stationId?, townId?}`.
  `diagIssue.js` has `mkIssue` and `emitItems` (aggregates to one issue when more than `AGG_LIMIT`=20 items).
- Checks: `diagChecksMap.js` (`checkTrackBits`, `checkTownRoads`, `checkDeadEnds`) and
  `diagChecksEntities.js` (`checkInvariants`, `checkVehicles`, `checkStations`, `checkTraffic`, `checkFinance`).
- UI: `js/ui/diagCache.js` (`scanIssues`, rescans at most every `SCAN_INTERVAL_MS`=2000 ms). The toolbar badge and the
  City Issues window read it. Traffic Monitor shows traffic stats.

## UI monitoring
- Traffic Monitor (`js/ui/windows/traffic.js`, toolbar "Traffic", key **X**): KPIs, per-town table, heatmap and
  "show cars" toggles (cars: `renderer.overlay.trafficCars`).
- City Issues (`js/ui/windows/issues.js`, toolbar "Issues", key **G**): lists issues; `focusIssue` centres the view on one.
- `js/renderer/layers/traffic.js`: `drawCar`, `drawTrafficHeat` (`heatColor` by load).

## Headless city harness
`tools/simulate-city.js` (run with `bun run simulate -- --seed N --years Y --json path`; `--` passes args through):
- Builds a real world (`Game.create`), then a bus network in the two biggest towns, a road link between the two
  nearest towns, and a coal mine -> power station rail line with a depot and a full-load train.
- Runs Y years, printing one monthly row (see README sample): money, income, population, vehicles running/lost,
  traffic `act` (active cars), `trips`, `failed`, `aborted`, `speed`, `congested` tiles, issue counts `e/w/i`.
- Then prints setup log, perf (ms/day), diagnostics summary (cap 50), invariants, and a determinism check
  (save/load, then 30 days from both copies must serialise identically).
- `--json path` writes the full report. **Exit code**: `1` if there are any error-severity issues or the determinism
  check is `MISMATCH`; otherwise `0`.

## Vehicle queueing (T3 stage 1)
- `simulation/blocking.js`: per-tick occupancy index `ctx.occupancy` (tile key -> vehicles covering it, body cells = `history`; road vehicles index head + previous tile). Built by `loco/vehicleManager.js` tick before any vehicle moves, re-synced per vehicle after its move (`syncOccupancy`), cleared at tick end. Derived only: never serialized; saved games rebuild it. O(1) lookup per vehicle per tick.
- Rules: a vehicle holds at its tile boundary when the next tile holds a same-direction vehicle (trains and road vehicles; oncoming road traffic passes; a road stop tile blocks both ways since it is one bay). A vehicle loading at a stop blocks the bay. Vehicles spawned on the same depot tile leave in id order.
- Deadlock safety net (`movement.js` hold/turnAround): a vehicle blocked by a moving vehicle for `BLOCK_TIMEOUT_TICKS` (3 days) turns around (trains reverse via `flipTrain`, road vehicles back up one tile) and then waits another full timeout (cooldown). A vehicle queued behind a loading vehicle never turns around. A road vehicle held at a busy bay tries a free stop tile of its order first. Cycles (vehicles waiting on each other, e.g. two trains whose bodies overlap each other's next tile) are broken after half a day: the lowest id in the `blockedBy` cycle passes through (`breaksCycle`).
- Stage 2 block signals (`simulation/signals.js`, opt-in): `tile.signal = 1` on a straight plain rail tile (lazy field; tool "Signal", toolbar only). Blocks = rail flood fill split at signal tiles (derived, WeakMap cache, `invalidateBlocks()` on rail/signal/station/demolish changes, never saved); a block is guarded when a signal bounds it. A train stepping from outside into a guarded block is held while another train has a body cell in it (`movement.signalBlocker`, per-tick block -> trains index in blocking.js). Unsignalled track keeps stage-1 rules (head-on trains pass), so Moscow/old saves are unchanged.
- Stage 3 typed signals & track reservation (`simulation/pathSignals.js`, opt-in):
  - One-way block signals (`type: 'oneway', dir`): trains pass only in direction `dir`.
  - Path signals (`type: 'path', dir`): trains reserve the planned route up to the next signal/station/depot (`state.resv`, `v.resv`). Non-conflicting trains safely share junction blocks.
  - Pre-signals (`type: 'entry' | 'exit' | 'combo', dir`): entry signals hold until the exit block ahead is clear; combo signals chain across intermediate blocks.
  - Signal rendering (`renderer/layers/signals.js`): data-driven OpenGFX signal sprites (`SIGNAL_SPRITES`) with lamp states.

## Future work / out of scope
- Slopes affecting track building: slopes are render-only by design (protects determinism and existing scenarios); terraforming autoslope is supported (`cmdTerraform.js`).
- Real-time multiplayer networking.

## Airports & aircraft (T30)
- Config: `js/config/aircraft.js` `AIRCRAFT_MODELS` (kind `'aircraft'`, `shape` prop|jet|widebody, cargos PASS+MAIL).
  `js/config/vehicles.js` exports `ALL_VEHICLE_MODELS` (road/rail + aircraft); `MODEL_BY_ID` covers both.
  `VEHICLE_MODELS` (news list) is unchanged. `listModels(state,'aircraft')` / `'air'` lists aircraft.
- Command: `game.buildAirport(x, y, opts)` -> `{ok, cost, stationId, depotId}` (`opts.dryRun` supported).
  Top-left corner (x,y), footprint `AIRPORT_W=6 x AIRPORT_H=4` (constants.js). Layout: `airportLayout()` in `aircraft.js`:
  row 2 is `runway` (centre tile dx 2, dy 2 = aircraft goal), `terminal` (dx 4-5, dy 0-1), `tower` (0,5), `hangar` (0,0), rest `apron`.
  Houses inside the footprint are demolished; water/track/road/industry/other stations block. Joins an adjacent station,
  else creates `"<nearest town> Airport"`. Cost `COSTS.airport`.
- Tile building: `{type:'station', stationId, kind:'airport', part, dx, dy}` (+ `depotId` on the hangar tile).
  Station tile record `{x,y,kind:'airport'}`; `CATCHMENT.airport = 6`. Station `kinds.airport` is set.
- Depot: `state.depots` entry `{id, kind:'air', x, y, dir:4}` at the hangar tile. Buy with `buyVehicle(hangarDepotId, {modelId:'ac_*'})`.
- Demolish: `demolish()` on any airport tile expands to the whole footprint and removes the hangar depot.
  Refused if an aircraft sits in the hangar or on a footprint tile.
- Vehicle: `kind:'aircraft'`, `roadType:null`, layer `'air'`. Path = `airLine()` Bresenham line to the nearest
  runway centre (no track checks; `linkOk` always true). Extra field `v.alt` (0..1): ramps over the first/last
  15% of the path (`altitudeAt`). Speed `AIR_KMH_TO_TILES_PER_TICK = 1/700` per km/h. Aircraft in flight
  (alt > 0) do not block tiles (`vehicleOnTile`). Orders use station tiles of kind `airport`.
- Segments: `getVehicleSegments(v)` returns one item `{part:'aircraft', alt, dir, x, y, cargoId, loaded, fill}`.

## Order flags (T4)
- Order = `{stationId, full, load?, unload?}`. `full: true` is full load (legacy). `load: 'none'` = no loading; `unload`: `'all'` (unload everything; unaccepted cargo becomes station waiting cargo), `'transfer'` (cargo left at station for other vehicles, no payment at this stop; the origin is kept so the final delivery pays the whole trip), `'none'` (no unloading). Non-default keys only are stored, so old saves load unchanged.
- Cargo is never dumped back at its loading station, and a transfer/unload-all stop does not reload the cargo it just dropped.
- `nonStop` is not modelled: trains only stop at the station of their current order.
- Commands: `game.modifyOrder(id, index, {load?, unload?})`, `game.skipToOrder(id, index)` (abandons the current stop; cargo stays aboard). Code: `simulation/orders.js` (`unload`, `loadingTick`, `normaliseOrders`), `simulation/cmdVehicle.js`, UI `ui/windows/orders.js`. Tests: `tests/orderTypes.test.js`.

## Clone, shared orders, service intervals (T5/T6)
- Clone (`cmdVehicle.cloneVehicle`, OpenLoco CloneVehicle): buys the same model/wagons/cargo in the source's depot at the normal inflated price (through `buyVehicle`), copies the orders; the copy inherits the service interval. `shareOrders: true` puts both vehicles in one shared order list.
- Shared orders (`simulation/sharedOrders.js`): members carry `orderGroup` (an id from `allocId`, stored only when shared). Each member keeps its own `orderIndex`. `setOrders`/`modifyOrder` call `syncSharers`, which copies the list to every member and re-routes running ones. `unshareOrders` gives the vehicle its own copy; a group of two dissolves when one leaves; selling a member leaves the group. Vehicle groups are not modelled.
- Service intervals (`simulation/service.js`, `loco/vehicle.js` daily, `movement.js` `startServiceTrip`/`serviceAtDepot`): `serviceIntervalDays` (absent = off), `lastServiceDay` (`dayNumber` in `date.js`), `serviceDue` (set daily once the interval elapses). Only when breakdowns are not `none`. Once the current stop is finished (or the vehicle is already running), the vehicle routes to the nearest reachable depot of its kind (`depotGoals` + `findVehiclePath`) with `serviceTrip`. On arrival `serviceAtDepot` restores reliability and bumps `services`, and the vehicle leaves again on its orders without stopping (state never becomes 'depot'). With no reachable depot the due service is postponed a full interval.
- New vehicles take `settings.serviceIntervalDays` (default 0 = off; read at purchase, so changing the default later does not touch existing vehicles). Commands: `game.cloneVehicle(id, {shareOrders})`, `game.unshareOrders(id)`, `game.setServiceInterval(id, days)` (0..730). UI: vehicle window Clone / Clone (share orders) and service controls; orders window "Shared with N" + Unshare; Settings "Service interval (days)".
- Tests: `tests/cloneVehicle.test.js`, `tests/serviceInterval.test.js`.

## Map, graphs, bankruptcy dialogs (T13/T14/T36)
- `js/ui/windows/map.js` (key P): top-down map, one pixel per tile cached per mode (terrain, industries, routes, vehicles, towns; rebuilt at most every 3 s), live layer (vehicle dots, industry markers ≥ 5 px, viewport diamond) at ~4 fps; click/drag centres the main view.
- `js/ui/windows/graphs.js` (key E): company value, income/expenses, cargo delivered, performance (OpenLoco rating titles) and league; data only from existing state (`companyValueHistory`, `ledger.history`, `cargoUnitsDeliveredHistory`, `performanceIndexHistory`); the player's current value is the live status-bar value.
- `js/ui/bankruptcy.js`: on each month event the UI reads `numMonthsInTheRed` / `bankrupt` (loco/companyManager.js) and opens "In trouble!" at 3 and 6 months and "Bankrupt" (new / load game) once; no simulation change.

## Settings, inflation, subsidies, objectives (R15)
- `js/simulation/settings.js`: `state.settings` (lazy; random worlds have none at day 0). Keys: `inflation`, `cargoPaymentPercent` (applied in `loco/economy.js` `calculateDeliveredCargoPayment`; Moscow uses 40 so its prebuilt network earns ~0.45M/month), `breakdowns` (`none`/`reduced`/`normal`, `loco/vehicle.js`), `subsidies`. UI: `ui/windows/settings.js`.
- `js/simulation/prices.js`: every construction cost, vehicle price and running cost goes through OpenLoco inflation (`inflateCost`, scale 1.0 at game start).
- `js/simulation/subsidies.js`: monthly offers (own PRNG per month, never `game.rng`), awarded on first matching delivery in `orders.js` `unload()`, x2 payment for 12 months. UI: `ui/windows/subsidies.js`.
- `js/simulation/objective.js`: OpenLoco-style scenario objective (`companyValue`/`vehicleProfit`/`performanceIndex`/`cargoDelivery`, time limit), won/lost dialog `ui/windows/objective.js`; Moscow default: company value 40M within 10 years. New Game "Scenario options" pass `opts.settings`, `opts.objective`, `opts.maxLoan` to `Game.create`.

## City play style (happiness growth, service upkeep, events)
- `settings.js` `CITY_MODE_SETTINGS`: the preset applied by the New Game "Play style" select (`ui/newGamePrefs.js`, key `tt.playStyle`, default `city`) and on first boot (`main.js`). `DEFAULT_SETTINGS` stays all-off, so old saves and tests are unchanged. The preset is applied only to random worlds.
- `simulation/happinessGrowth.js` (`happinessGrowth`): monthly, from `townManager.updateMonthly`. It reads `computeCityHappiness(...).townScores` and writes `town.happiness` and `town.buildSpeed` (+2 at 80+, +1 at 40+, -1 below 20, clamped to 1..6; below 10 it is 0 = no new houses, roads only).
- `simulation/serviceUpkeep.js` (`serviceUpkeep`): 1% of the build cost per month for each completed civic city building, inflated with `COST_INDEX.property` and charged as ledger key `services` in `loco/companyManager.js`.
- `simulation/cityBudget.js` (`cityTaxes`, `cityTaxRate` 0..20, neutral 6): monthly `earn(..., 'taxes')` in `loco/companyManager.js`, inflated with `COST_INDEX.general`. The tax base is the population of towns with a player station (`ownerId == null`) within `localAuthorityDist`, plus residents of finished city buildings and half of their jobs; 0.02 per taxpayer per percent. `taxHappinessDelta` (-2 per point above 6, -4 per point above 12, +3 per point below; above 12 only half of each extra point is collected, `collectedTaxRate`) is added to the citywide score and to the scores of served towns (unserved towns pay no tax and are unaffected) in `computeCityHappiness` and is part of its cache key. Finances shows a tax-rate select and treats `taxes`/`commerce`/`contracts` as revenue (`INCOME_TYPES`).
- `simulation/cityDemand.js` (`rciDemand`): `computeRciDemand(state,{happiness})` gives R/C/I in -100..100 from city-building residents and jobs (buildings under construction count, so zoning cannot overshoot), town population (shoppers), happiness (newcomers) and the tax rate. `zoning.js` `tickZoning` skips zone types whose demand is not positive. HUD: R/C/I pill once zones or city buildings exist.
- City buildings in the transport game: completed (`stage === 3`) `type: 'city'` tiles accept PASS/MAIL (GOOD for commercial) and generate passengers/mail like houses, using a per-tile equivalent population `round((pop + jobs/2) / (w*h))` (`stations.js` `cityBuildingEquivPop`, `loco/tileManager.js` `tickCityBuilding`).
- Tech bonuses (`techTree.js` `getTechBonuses`): `noiseMult`/`pollutionMult` scale emissions in `environment.js` (and the worker kernel `workers/simKernels.js`), `buildSpeedMult` scales city-building construction, `trafficMult` divides the congestion slowdown in `traffic.js` `congestedTargetSpeed`. All are exact no-ops at 1.
- City commerce: `economy.js` `creditCompany` books supply-chain exports (`supplyChain.js`) as ledger key `commerce`. Road trips are background town traffic and pay nothing (`purposefulTraffic.js` `COMPANY_PAID_PURPOSES` is empty); they only count in `purposeStats`.
- `simulation/cityEvents.js`: one roll every 30 days (40%), so about 5 events a year; blizzards happen only in Dec–Feb on temperate/arctic maps. A start posts news, and `passengerDemandMul` scales house passenger generation (`loco/tileManager.js`).

## Web delivery and smoothness (R17)
- `server.js`: binds `TT_HOST` (default 0.0.0.0; not `HOST`, which conda sets to a target triple), gzip for text files (cached per ETag), ETag/304 revalidation. Dev only: start with `bun server.js` when needed, nothing runs as a service.
- Saves: scenario saves are packed (`save.js`: tiles-rle-v1, traffic cars columnar with varint paths, station parcels-v1); random worlds keep the classic JSON. Autosave (`main.js`): LZ compression in `ui/saveWorker.js`, runs in idle time. Monthly ring `auto-1..3` (oldest overwritten), every N months from the browser pref `tt.autosave` (0 off, 1/3/6/12; default 1), clamped to at least 12 months when the last save had a main-thread block over 50 ms. The Continue slot `autosave` is written on pause / tab hidden / unload after a month ended, and by the game setting `autosaveInterval` (real time, default off). Neither writes in the scenario editor. See the N-waves section below for the boot protection.
- Frame budget: ground chunks build within `BUILD_BUDGET_MS` per frame (placeholder diamond until built, `renderer/groundCache.js`); the Issues badge scan is cached per month and rescanned in idle time (`ui/diagCache.js`); toolbar density adapts to its content width (`ui/toolbar.js fitToolbar`).
- Moscow day-0 snapshot (W8): the default Moscow game (scenario moscow, seed 1, other options at defaults) is prebaked to `assets/scenarios/moscow-day0.json` (+ `.meta.json` with sha256) by `bun run snapshot:moscow` (`tools/moscow/snapshot.js`). `js/ui/scenarioSnapshot.js` `createGameFast` is used by `main.js initialGame` and `App.newGame`: exact default request -> fetch + `Game.deserialize` (~0.1 s), any failure (404, parse, version) -> `Game.create`. Regenerate with `bun run snapshot:moscow` after any change to the Moscow bake, scenario build code, landmarks, or save format; `tests/moscowSnapshot.test.js` fails with "stale snapshot" when it no longer matches a fresh build, and also checks that deserialize + stepDays matches a fresh build.
- Web QA scripts (outside the repo): `scratchpad/e2e/webqa.mjs`, `hitch.mjs`, `w2/*.mjs`, run via `withserver.sh` (temporary server).

## Terraform + cost preview (T12)
- Height model: one integer height 0..7 per tile (its N corner, see `renderer/heights.js`). Neighbour rule: all 8-adjacent tiles differ by at most 1 level.
- `js/simulation/cmdTerraform.js`: `terraform(ctx, op, rect, opts)` for `raise|lower|level|plant`; `estimateTerraform` and `planTerraform` are pure and shared by the command and the UI preview.
- Raise/lower seed the rectangle; a worklist relaxes the free neighbours into `[max(nb)-1, min(nb)+1]`. Water, buildings and track are never modified; a change touching them (or water edges) is refused with nothing applied. Level pins the rectangle to the start tile height.
- Costs: `COSTS.terraformStep` (60) per level moved on one tile, `COSTS.plantTree` (25) per grass tile, inflated via `constructionTotal`.
- Renderer: after a terraform, `app.exec` calls `Heights.refreshArea` for the changed area (+1 vertex border) before the ground chunk invalidation.
- Tools: Terraform (`Z`, C cycles raise/lower/level) and Plant trees (`Y`). The drag hint shows the live cost or the refusal reason; the overlay is red when invalid.
- Trees are forest terrain; demolish clears forest back to grass.

## Rename, reverse, mass start (T37/T40)
- `js/simulation/cmdRename.js`: renameStation / renameVehicle / renameTown / renameCompany. Only the `name` field changes (ids are used everywhere else, so orders and lists survive). Rules: trimmed, 1..32 characters, no control characters; stations, towns and vehicles must be unique (case-insensitive) among their kind. Depots have no name field, so they are not renamed.
- `js/ui/prompt.js`: reusable modal text prompt (input, OK/Cancel, Enter/Escape, error shown inline). `js/ui/rename.js` opens it for each kind. Game shortcuts ignore INPUT targets (input.js), so typing does not fire them.
- Reverse (`cmdVehicle.reverseVehicle`, trains only): flips the consist on its recorded track history (`flipTrain`), clears the path and re-plans a running or lost train to its current order or depot. Refused in a depot or while loading. A stopped train stays stopped and leaves in the new direction when started.
- Mass start/stop (`cmdVehicle.massStartStop(ids, start)`): loops the single-vehicle commands and skips vehicles that cannot change state. Used by the depot window (Start all / Stop all) and the vehicle list (current kind filter).

## Player bridges/tunnels (T7)

- **Tile representation (same as Moscow scenario bridges):** a bridge is a straight run of tiles with `terrain: 'water'` that carry the layer bits (`rail` or `road`), between two land "heads" at the same `height` on the same line. The renderer draws water track as deck (`layers/transport.js`), and routing/movement already traverse those bits, so no special traversal code exists.
- **Planner:** `planBridges(map, pts)` in `js/simulation/cmdTrack.js`. Water on a drag is allowed only if the line is straight, both ends are land, the heads have equal height, and the total length (deck + 2 heads) is at most `MAX_BRIDGE_LENGTH` = 12 (`trackRules.js`). Otherwise the drag returns the error (`Can't build on water`, `Bridge heads must be at the same height`, `Bridge too long (max 12 tiles)`).
- **Cost:** each new deck tile costs `COSTS.bridgeRail` (300) or `COSTS.bridgeRoad` (220) on top of the normal heads' track cost; the drag preview and dry run report the same total.
- **Demolish:** demolishing any tile of a bridge (head or deck) removes the whole bridge (`bridgeCells`), charged as track demolition per tile.
- **Tunnels:** player rail and road tunnels (`buildTunnel`, `planAutoTunnel` in `cmdTrack.js`) use portal tiles (`tunnelPortal=1`) and underground runs (`tunnel=1, playerTunnel=1`) across elevated hills, with optional `crossingTunnels` cheat support.

## Town ratings + authority actions (T8)

Gap #8. Sources: OpenLoco `World/Town.cpp` (`adjustCompanyRating`, `companyRatings` -1000..1000, default 500),
`GameCommands/Buildings/RemoveBuilding.cpp` (refusal when rating < 0), `TownWindow.cpp` (rank titles); OpenTTD
`town_cmd.cpp` (`UpdateTownRating` station steps +12/-15, tree -35, road edge -18, advertising, statue, fund buildings).

- Code: `js/simulation/townAuthority.js` (rating helpers, refusal/penalty gates, monthly update, `townAction`);
  rating storage reuses `loco/town.js` `companyRating` (lazy: absent = 500).
- Titles: >=400 Excellent, >=200 Good, >=0 Average, >=-500 Poor, else Appalling.
- Monthly (`loco/townManager.updateMonthly` -> `updateAuthorityMonthly`): per station within 20 tiles of a town,
  +12 if it picked up cargo in the last 20 days, else -15; then drift 1/20 of the distance toward 500.
- Refusal (rating < 0): station construction within 20 tiles is refused, and so is demolition of houses and
  town roads. The error text names the town ("<Town> local authority refuses permission") and reaches the UI via `app.exec`.
- Penalties on a real demolition: each forest tile -35, each town road tile -18 (within the authority radius).
- Actions (`game.townAction(townId, id)`, costs in `config/costs.js`, inflated via `constructionTotal`):
  advertise small/medium/large $2k/$4k/$9k: stations within 10/15/20 tiles get a cargo rating target bonus
  +15/+25/+35 for 2/3/4 months (`stations.updateRatings` via `advertBonus`); statue $35k: once per town,
  permanent +200 rating; fund new buildings $48k: build speed 4 for 3 months.
- Save: new fields `companyRating`, `statue`, `fundMonths` (towns) and `adBoost` (stations) appear only once used.
- Also present (gated by settings): bribe (`allowTownBribe`), exclusive transport rights (`exclusiveRights`), road
  reconstruction (`fundRoads`), fund buildings (`fundBuildings`) and opt-in give money (`localGiveMoney`).
- Left out: statue tile placement, OpenTTD's per-company rating list (single company only), tunnel/bridge rating steps.

## Vehicle eras, refit, autorenew (T17/T18)
- **Eras** (`config/vehicles.js`, `config/aircraft.js`): models have `introYear` and an optional `obsoleteYear`,
  set only when a successor carrying the same cargo exists (successor intro + 10), so every cargo always has a
  buyable model; wagons and the last model of each line never go obsolete. `vehicles.purchasable(model, year)`
  is the single purchase rule: buy list (`queries.listModels`) hides obsolete models, `resolvePurchase` refuses
  them. Existing vehicles keep running. Reliability decay keeps OpenLoco's successor rule
  (`loco/vehicle.obsoleteYear`: successor intro + 5), so simulations are unchanged.
- **New-model news**: `vehicleLife.vehiclesYearly` announces each model (aircraft included) once, on the yearly
  hook for its intro year. A fresh game never fires it for models introduced in the start year.
- **Refit** (`cmdVehicle.refitVehicle`): only a vehicle stopped in a depot and empty; trains refit their wagons'
  cargo (`refitCargos`: wagon model's cargos), road/air vehicles their model's cargos. Capacity follows the
  wagons. Cost = `REFIT_COST_FRACTION` (10%) of the inflated model price (wagons included for trains). UI: Refit
  select + button in the vehicle window (enabled only in depot).
- **Autorenew** (`simulation/autorenew.js`, setting `autorenew`, default off): a vehicle past `maxAge` that is
  stopped in a depot is replaced by a new vehicle of the same model/wagons/cargo (if still purchasable and
  affordable). Name, unit number, orders, shared order group, service interval and profit carry over; the
  company pays new price minus the old vehicle's value. Hooked from `loco/vehicle.vehicleDaily` (depot branch).
  Autorenew never changes the model; model changes are the autoreplace rules (`simulation/autoreplace.js`, company-wide and per group, see E2).

## N-waves: opt-in settings reference, save protection, editor, orders, rivals (N5-N10)

The Settings window (`ui/settingsGroups.js`, help text per setting) is the reference for every key; this section
lists the newer opt-ins. Defaults are read from `DEFAULT_SETTINGS` (`simulation/settings.js`); the defaults keep
the existing game unless noted. When the code and this table disagree, the code is right.

| Key | Default | Effect |
| --- | --- | --- |
| `multiEngineConsists` | off | Up to 3 extra engines in a train's lead block (4 in total, `MAX_EXTRA_ENGINES` in `consistEngines.js`). Power and weight are summed, the train runs at the slowest engine's speed, extras add no capacity and do not count toward `maxTrainWagons`. Depot Add/Remove engine buttons appear only when on. |
| `renewKeepLength` | off | After autoreplace, the wagon count is capped at the old count and at `maxTrainWagons` / `maxTrainLength`; the wagons nearest the engine are dropped. A group flag can override it. Off = every wagon is kept. |
| `wagonSpeedLimits` | off | A train is limited by its slowest wagon with a nonzero speed (0 = unlimited). |
| `trainSlopeSteepness` | 3 (0-10 %) | Grade strength for trains. Only matters with `gradients` on; 0 = trains ignore slopes. |
| `roadSlopeSteepness` | 7 (0-10 %) | Grade strength for road vehicles. Only matters with `gradients` on; 0 = ignore slopes. |
| `depotRefitAlwaysVisits` | off | A go-to-depot order with a refit always visits and refits, even when the vehicle is not due for service. Off = a not-due service-only depot order is skipped. |
| `fundBuildings` | on | Town action "Fund new buildings" is offered. Off = not available in any town. |
| `fundRoads` | on | Town action "Fund local road reconstruction" (roadworks) is offered. Off = not available. |
| `roadAcceleration` | `original` | `realistic` (OpenTTD style): acceleration from power, tractive effort, drag, friction and slope against full loaded weight, with 75 % cardinal and 50 % reverse speed caps. `original` = the current model. |
| `townCargogenMode` | `original` | `bitcount` (OpenTTD): a quarter of house visits produce a popcount of random bits, same monthly totals, smoother output. `original` = the Singularity rule. |
| `townCargoScale` | 100 (0-500 %) | Scales passengers and mail produced by town houses. Only applies with `townCargogenMode` = `bitcount`; ignored in `original` mode (default-mode world hash is unchanged by this value). |
| `timetableEstimates` | off | Measured wait and travel days are kept per order as display-only estimates (shown with `~` in the Orders window) until a time is set. |
| `transparencyInvisibleHides` | off | Ctrl+Shift+1..8 hides the transparency class instead of fading it. Display only. Off = Ctrl+Shift+digit fades like Ctrl+digit. |
| `linkgraphIntervalDays` | 0 (0-90) | 0 = the monthly link graph schedule. Above 0, days between link graph job starts (one cargo graph per spawn); the monthly interval and delay are ignored. |
| `linkgraphTimeDays` | 0 (0-9000) | Minimum days a link graph job runs before its routing is applied. Only used when `linkgraphIntervalDays` > 0. |
| `cargodistCapacityRouting` | off | Batched, deterministic approximation of OpenTTD multi-commodity routing (up to 8 rounds). Needs a cargo distribution setting. |
| `strictGroupKind` | off | A group accepts only one vehicle type (trains, road vehicles, aircraft, ships), taken from the vehicle or filter it is made from. Off = mixed groups. |
| `roadvehDriveThrough` | off | A road vehicle blocked for 20 days by a moving vehicle drives through it. Off = the 3-day turn-around and re-plan. A vehicle blocked by a loading one still waits. |
| `localGiveMoney` | off | Opt-in town action: donate money to the local authority for a rating gain. Hidden when off. |
| `autoreplaceProtectOttd` | off | Protected group: on = protection blocks only the company-wide rule (the group's own rule and autorenew still run). Off = protection blocks all three. |
| `shipTurnCost` | off | Ship routing adds the cost of 6 tile steps per 90-degree turn, so ships prefer straighter routes. Movement stays 4-connected. |
| `heightmapRotation` | `none` | New-game map option, not a setting: rotates or mirrors the imported heightmap (`none`, `rot90`, `rot180`, `rot270`, `flipX`, `flipY`, `transpose`, `antiTranspose`). See `docs/decisions/f3-heightmap-rot.md`. |
| `waterBorders` | `none` | New-game map option, not a setting: floods chosen map edges with water (`none`, `all`, `random`, or comma-separated `north`/`east`/`south`/`west`). `random` is derived from the seed. See `docs/decisions/f4-water-borders.md`. |

Per-round records with the rationale: `docs/decisions/` (for example `e2-autoreplace.md`, `settings-round-ad-givemoney.md`, `d19-ship-8way.md`).

### Save protection and save slots (N8 / N9)
- **Boot with a bad Continue save:** when the `autosave` slot cannot be read or deserialized, the game starts a new
  game and shows an error toast (12 s). The `autosave` slot is then locked for the session (`ui/autosaveGuard.js`):
  Continue writes (pause, hidden tab, unload, real-time autosave) are skipped, so the corrupt data is kept. The lock is
  released by a manual save or a successful load. The monthly ring `auto-1..3` keeps rotating while the lock is on.
- **Save/Load window:** a slot whose meta exists but whose payload is missing or unreadable is shown as
  "Corrupt save — delete it or save over it", with Delete available (also for corrupt autosave and ring slots).
  Choosing it shows "... is corrupt" and loads nothing. Payloads are written before their meta, so an interrupted write
  does not leave a corrupt-looking slot behind.

### Scenario editor (N8)
- Editing is free: terraform, trees, towns, industries, canals, objects, demolish and town actions cost nothing.
- The editor map starts paused; time runs only after "Play scenario" (which starts the company on Jan 1 of the start year).
- Editor maps are not autosaved.

### Orders and rivals (N8, Orders > Insert)
- **Insert** (Orders window, next to Add order) puts the picked station or depot right after the current order.
  The current order stays and the current order index is kept. Add order still appends at the end.
- **Rival property:** demolishing a rival-owned HQ or station is refused ("Owned by a rival company"). An HQ with no
  owning company record (hand-built map, or a bankrupt rival from before N8) can be cleared; it no longer removes the
  player's HQ.

## Rival build hardening (N10-N11)
Rival (AI) builds are all-or-nothing. Every rival build first runs a read-only preflight: each command is dry-run, the
costs of all steps are added to a running total and checked against `r.money`, and nothing is committed until the
whole preflight passes. A failure after the first commit is undone by a snapshot rollback.

### Rollback snapshot (`simulation/rivalAttempt.js`)
- `beginRivalAttempt(state, r, tiles)` is called just before the first committed command. It snapshots:
  - the touched tiles, plus every part of any multi-tile house (`LARGE_GROUPS`) that intersects them (`houseTiles`);
  - station records (`tiles`, `x`, `y`, `kinds`, `accepts`), the station, depot and vehicle id sets, and `state.nextId`;
  - every town's `houses` array;
  - the rival's `money`, a deep copy of `ledger.current` (including `byType`) and of `expenditures`;
  - the rival's `stations`, `depots`, `vehicles`, `routes`, `railIndustries`, `freightIndustries` and `shipIndustries` lists.
- `rollbackRivalAttempt(a)` restores all of it and removes only what the attempt added (stations, depots and vehicles
  not in the snapshot). Pre-existing player and rival infrastructure is untouched. It ends with `invalidateBlocks`.
- Success simply drops the snapshot. Callers: `aiFreight.js` `tryFreightRoute`, `aiRail.js`, `aiCompanies.js` (bus), `aiAir.js` and `aiShip.js`.

### Freight routes (`simulation/aiFreight.js`)
- `pickFreightPairs` ranks every (producer, cargo, acceptor) candidate: production >= `MIN_PRODUCTION`, centre distance
  within `FREIGHT_MIN_DIST`..`FREIGHT_MAX_DIST`, score = production * 100 - distance, ties by ids. Industries already on a
  rival freight route are excluded.
- `buildFreightRoute` tries the top `PAIR_TRIES` (4) candidates and stops at the first that builds. Each call builds at most one route. A candidate that cannot
  be built is left unused, so it can be retried in a later call.
- `planFreightRoad` is a local deterministic 4-connected BFS (N, E, S, W; height step at most 1). It exists because
  `townRoads.findRoadPath` never allows a turn (decision D22, see the comment in `townRoads.js`). Town generation still
  uses `findRoadPath`, so the world hash does not change.
- `stopAxisOk`: a stop tile that already has road must stay straight along the path's arrival axis. The road is committed
  before the stops, so a turn there would make a junction that `buildRoadStop` refuses.
- `truckDepotSpot` searches rings 1..4 around the source stop. It excludes the planned path tiles and both stop tiles, and
  its exit must join a path tile or an existing road. Only then is the depot dry-run.
- Money gate: road + both stops + depot + `model.cost * FREIGHT_TRUCKS` must fit in `r.money` before any commit.

### Bus routes (`simulation/aiCompanies.js` `depotSpot`)
- The depot may not sit on a planned bus stop tile, and it may not exit into one. `buildDepot` refuses a depot that
  exits a stop side (`exitFacesStopSide`), and that refusal would roll back the whole route. Same rule as
  `aiFreight.truckDepotSpot`.

### Rail routes (`simulation/aiRail.js`)
- Block signals (`buildSignalRun`) are laid before the depot. A depot exit on the line turns a line tile into a junction,
  and the signal run refuses junctions, so the signals must go down while the path is still plain straight track.
- The money preflight includes `signalEstimate` = `ceil(path.length / RIVAL_SIGNAL_SPACING) * COSTS.signal`, so the
  signal spend cannot leave the depot short of money.

### Airport upgrades (`simulation/aiAirUpgrade.js` `upgradeAirportPair`)
- Both ends are checked read-only (`canUpgrade`) before any commit. The old and new footprints of the two ends must not
  touch. The combined cost of both upgrades is checked against the rival's money (`checkMoney`).
- Commits reuse those checks. If the second end is still refused, the first end is already upgraded and cannot be
  restored faithfully. That case is logged with `console.warn`, the function returns `false`, and no rollback runs. It
  never throws, because a throw would abort the game tick.

### Known limits
- Ship routes need a water path between the two docks (`findShipPath`) of `SHIP_MIN_DIST`..`SHIP_MAX_DIST` tiles, and
  a dock spot within `DOCK_RADIUS` (4) of each industry. On the audit seeds (1, 2, 3, 5, 7, 11, 15, 21) no such pair
  exists, so rival ships are 0 there. This follows from the map design, not from a bug.
- `townRoads.findRoadPath` never allows a turn (D22). Rival freight has its own planner, and town generation is unchanged.
- Verified (from the project log): over 5 game years on seeds 1, 2, 3, 5, 7, 11, 15, 21 with `aiCompanies=1`, freight
  routes exist on every seed (1-2 each), there are zero orphan assets, and the player's money, loan, ledger and counts
  equal the `aiCompanies=0` baseline.

## Screenshots (headless harness)

Render fixed scenes to PNG with Playwright Chromium, so visual changes can be checked without a browser UI.

- Install once: `bun add -d playwright` then `bunx playwright install chromium` (about 1 GB under `~/.cache/ms-playwright`).
- Run: `bun tools/screenshot.js [scene ...] [--out dir]`. Default out dir: `tasks/2026-12-10-progression-registry/artifacts/shots/`. With no scene names, all scenes run. Starts `server.js` on a free port (or reuses `PORT` if it is already answering) and stops it on exit.
- Scenes: `stone-age` (Nation frontier start, dirt road, depot, bullock cart + pack mule), `road-surfaces` (three parallel roads at dirt, cobble and asphalt), `bridges` (wooden, concrete, girder_steel, suspension_steel, tubular_steel, 6-lane boulevard road bridges and a rail bridge), `town` (largest town, default zoom).
- Compare: `bun tools/screenshot.js --compare <dirA> <dirB> [--diff dir]` prints the % of changed pixels per same-named PNG and writes diff PNGs (pixelmatch, threshold 0.1).
- Determinism: fixed seeds per scene, simulation paused (`app.setSpeed(0)`), time of day pinned to noon (`renderer.overlay.timeOfDayOverride = 12`), fixed zoom, 1600x1000 viewport at DPR 1. Each scene runs in a fresh browser context, so no autosave is loaded.
- Hooks used: `window.__app`, `window.__renderer` and `window.__game` (set in `js/main.js`, debug only). Scene builders call the real `Game` API inside the page.
- Dev deps: `playwright`, `pngjs`, `pixelmatch`.

## Renderers (canvas / gpu)
`js/main.js` builds the renderer through `js/renderer/createRenderer.js`. Preference `canvas` (default) | `gpu`: URL `?renderer=gpu` first, then `localStorage['tt.renderer']`; absent = the unchanged Canvas 2D `Renderer`. `gpu` dynamically imports `js/gpu/GpuRenderer.ts` (TypeScript, three.js `three/webgpu` WebGPURenderer, auto-fallback WebGL2; reports `backend`). The plain Bun server cannot serve `.ts` (octet-stream), so there the import fails and the factory logs a warning and falls back to canvas. P1 `GpuRenderer` (prototype) draws the WORLD with three.js on a canvas behind the game canvas and keeps the inherited canvas `Renderer` only as a transparent overlay (`opts.overlayOnly`: alpha 2D context, ground/transport/objects/vehicle/colour-grade passes skipped; overlays, labels, ghosts, smoke, vehicle picking records still run). Modules in `js/gpu/`: `projection.ts` (orthographic camera = iso.js + camera.js exactly: yaw 45, elevation 30, K = HALF_W*sqrt2 px/unit, VSCALE = HEIGHT_STEP/(K cos30); `tests/gpuProjection.test.ts`), pure typed-array builders `groundMesh.ts` (terrain from Heights.tileCorners, water, road/rail ribbons), `objectMesh.ts` (trees/houses/industry/station/depot instances), `vehicleBuffer.ts` (segments -> instance matrices), `shapes.ts`/`meshBuilder.ts`/`colors.ts` (`tests/gpuMeshes.test.ts`), and three-bound `ChunkManager.ts` (per-16x16-chunk data cached, 4x4-chunk super-meshes, one InstancedMesh per object kind; invalidation by polling `GroundCache.signature` + `objectSignature` and `invalidateGround(area)`) / `pools.ts` / `GpuRenderer.ts`. `?gpuBackend=webgl2` forces the WebGL2 backend, `?gpuAA=0` disables MSAA. Numbers: `tasks/2026-12-10-architecture-upgrades/artifacts/bench-p1.md`.
The seam used by UI/input/tools is typed in `js/renderer/api.d.ts` (`RendererApi`); the member names are listed in `js/renderer/apiMembers.js` and `tests/rendererApi.test.js` fails if the canvas Renderer drifts from them. `bun run typecheck` (`tsc --noEmit`) checks `js/gpu/**` + `api.d.ts` only.

## Vite dev
`bun server.js` (port 5173: static + multiplayer `/ws`, `/api/rooms/*`, `/telemetry`) stays the production-like server. For TS/gpu work run `bunx vite --port 5174` (`bun run dev:vite`); `vite.config.ts` proxies `/ws`, `/api`, `/telemetry` to the Bun server (`TT_BUN_URL`, default http://localhost:5173). `bun run build:vite` writes `dist-vite/` (hashed chunks in `vite-assets/`, the game's runtime `assets/opengfx` copied as-is); `dist/` / `tools/build-web.js` are unchanged. Preview: `bunx vite preview --outDir dist-vite`.

## Benchmark
`bun tools/bench-render.js [--renderer canvas|gpu] [--url http://localhost:5174/] [--json out.json] [--frames 300] [--big] [--scene id,..] [--soft]`. Scenes: classic seed 3 256x256 at zoom 0.5/1/2 (paused), `stress_m` (192x192, ~3800 vehicles, sim running); `--big` adds `stress_l` (slow create, ~1 min). Real frame time = rAF timestamp deltas of the game's own loop (p50/p90/p99, fps) plus `render()` CPU time. Headless rAF is vsync-capped at 60 fps, so use tails and CPU time to compare. Chromium launches with WebGPU/Vulkan flags (real iGPU); `--soft` = default SwiftShader. Baseline: `tasks/2026-12-10-architecture-upgrades/artifacts/bench-baseline.md`.
