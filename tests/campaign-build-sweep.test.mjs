/**
 * Sweep: every allowlisted command is classified, and no command that builds transport works in a campaign match
 * ahead of its era, free of charge, or without its stockpile goods. A new command fails here until classified.
 */
const { Game } = await import('../js/simulation/core/game.js');
const { COMMAND_ALLOWLIST } = await import('../js/simulation/core/commandBus.js');
const { syncCampaignCivEra } = await import('../js/simulation/civ/economy/campaignCiv.js');
const { HISTORY_10K_ERAS } = await import('../js/config/progression/history10k.js');

/** Commands that do not build transport. */
const EXEMPT = `undoRctPiece demolish removeSignal terraform water syncTrafficLightCorridor setKeepClear removeRoadLane
setTurnRestriction undoLastBuild undo foundTown fundIndustry buildHQ buildObject moveStationSign setAirportClosed
townAction setTownRating setIndustryProduction placeSign editSign deleteSign moveSign buyVehicle setOrders modifyOrder
skipToOrder startVehicle stopVehicle sendToDepot sendForService massSendToDepot sellVehicle reverseVehicle
forceTrainProceed turnRoadVehicle massStartStop cloneVehicle refitVehicle addWagons removeWagons addWagonModel addEngine
removeEngine sellWagon moveWagon reorderWagon unshareOrders copyOrders clearOrderBackup setServiceInterval
setAutoreplace setAutoreplaceWhenOld setGroupAutoreplace clearGroupAutoreplace setGroupAutoreplaceWhenOld
setGroupAutorenew setGroupKeepLength massAutoreplace setOrderStop setOrderStopAt setOrderTimetable changeOrderTimes
setTimetableAutofill resetLateness setTimetableStart spreadTimetableStart createGroup renameGroup deleteGroup
alterGroupParent setGroupColour setGroupFlag setTypeColour setVehicleColour addVehicleToGroup addSharedVehiclesToGroup
autoSpaceLine autoSpaceAllBunchedLines renameStation renameVehicle renameTown setTownText setIndustryText renameDepot
renameWaypoint renameCompany renameEngine renamePresident setCompanyManagerFace setCompanyColour setEngineHidden borrow
repay budgetBorrow budgetRepay setSetting setLoanAutopay answerEnginePreview acceptTakeover tradeShare acceptContract
placeCityBuilding demolishCityBuilding buyImportsForSite triggerCityEvent paintZoneRect selectResearch unlockTech
civSpawnMassWar civSpawnBattleLab civEmbarkUnit civDisembarkTransport civLoadSkirmishPreset civLaunchMissile
civCarrierSortie civBuild civTrain civOrder civResearch civAdvanceEra civSetRally civSetRallyPoint civSetStance
civSetFormation civSetDiplomacy civSendTribute civSpyAction civToggleTradePact pauseConstructionJob
resumeConstructionJob cancelConstructionJob rushConstructionJob registerConstructionOffice assignMachineryToOffice
setDistributionOfficeRules placeUtilityLink removeUtilityLink placeFactoryConduit removeFactoryConduit
registerRailConstructionOffice assignTracklayerToOffice`.split(/\s+/);

// ---- a flat playground, so that every command has valid arguments ----
const FIELDS = ['road', 'rail', 'tram', 'building', 'signal', 'object', 'owner', 'trk', 'elec', 'canal', 'field', 'oneWay'];
function playground(g) {
  const m = g.state.map;
  for (let y = 8; y < 48; y++) for (let x = 8; x < 60; x++) {
    const t = m.tiles[y * m.width + x];
    for (const k of FIELDS) delete t[k];
    Object.assign(t, { terrain: 'grass', height: 1, road: 0, rail: 0, building: null });
  }
}
const tile = (g, x, y) => g.state.map.tiles[y * g.state.map.width + x];
const sink = (g, x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) Object.assign(tile(g, x, y), { terrain: 'water', height: 0 }); };
const raise = (g, x0, y0, x1, y1, h) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) tile(g, x, y).height = h; };

function setEra(g, era) {
  const s = g.state;
  s.history10k.eraId = HISTORY_10K_ERAS[era].id;
  s.history10k.historicalYear = HISTORY_10K_ERAS[era].startYear;
  syncCampaignCivEra(s);
}
function stock(g, n) { Object.assign(g.state.civFactions[0].stockpile, { wood: n, stone: n, iron: n }); }
/** A game whose prerequisites were built in the last era, then put into `era` with `goods` in the stockpile. */
function world(prep, era, goods) {
  const g = Game.create({ scenario: 'human_history_10k', seed: 1 });
  playground(g);
  setEra(g, 5);
  stock(g, 1e5);
  g.state.company.money = 1e8;
  if (prep) prep(g);
  setEra(g, era);
  stock(g, goods);
  return g;
}

const line = [10, 20, 16, 20];
const path = (y) => [10, 11, 12, 13, 14, 15].map((x) => ({ x, y }));
const pts = [{ x: 10, y: 30 }, { x: 20, y: 30 }];
const road = (g) => g.buildRoad(...line, { instant: true });
const rail = (g) => g.buildRail(...line, { instant: true });
const junction = (g) => { road(g); g.buildRoad(13, 18, 13, 22, { instant: true }); };
const signal = (g) => { rail(g); g.buildSignal(13, 20); };
const lake = (g) => sink(g, 24, 10, 27, 40);
const hill = (g) => raise(g, 13, 19, 14, 21, 2);
const rect = [10, 26, 16, 32];
const paste = { v: 1, w: 3, h: 1, tiles: [{ dx: 0, dy: 0, h: 0, rail: 10 }, { dx: 1, dy: 0, h: 0, rail: 10 }, { dx: 2, dy: 0, h: 0, rail: 10 }] };

/** name -> [first campaign era, price ('goods' = money and goods | 'money' | 'free'), call, prepare] */
const BUILD = {
  buildRail: [2, 'goods', (g) => g.buildRail(...line)],
  buildRoad: [0, 'goods', (g) => g.buildRoad(...line)],
  buildRoadGrid: [0, 'goods', (g) => g.buildRoadGrid(...rect)],
  buildRoadPath: [0, 'goods', (g) => g.buildRoadPath(path(20))],
  buildRailPath: [2, 'goods', (g) => g.buildRailPath(path(20))],
  buildTwinRailPath: [2, 'goods', (g) => g.buildTwinRailPath(path(20))],
  buildTunnel: [2, 'goods', (g) => g.buildTunnel(12, 20, 15, 20), hill],
  buildRoadTunnel: [3, 'goods', (g) => g.buildRoadTunnel(12, 20, 15, 20), hill],
  buildRoadBridge: [1, 'goods', (g) => g.buildRoadBridge(23, 20, 28, 20, { bridgeType: 'wooden' }), lake],
  buildLandBridge: [2, 'goods', (g) => g.buildLandBridge(23, 20, 28, 20, { bridgeType: 'wooden' }), lake],
  buildViaduct: [3, 'goods', (g) => g.buildViaduct(...line, { levels: 1, layer: 'road' })],
  buildTram: [3, 'disabled', (g) => g.buildTram(...line)],
  placeRctPiece: [0, 'goods', (g) => g.placeRctPiece({ x: 10, y: 20, dir: 1, elev: 1 }, 'straight', { layer: 'road' })],
  pasteBlueprint: [2, 'goods', (g) => g.pasteBlueprint(paste, 10, 20)],
  convertRail: [3, 'goods', (g) => g.convertRail(...line), rail],
  convertRoad: [3, 'money', (g) => g.convertRoad(...line, { to: 'tram' }), road],
  buildSignal: [2, 'money', (g) => g.buildSignal(13, 20), rail],
  buildSignalRun: [2, 'money', (g) => g.buildSignalRun(path(20), { spacing: 3 }), rail],
  buildSignalSection: [2, 'money', (g) => g.buildSignalSection(13, 20), rail],
  // these three only edit a signal that already exists, so one can only be run from the signals' own era on
  cycleSignalType: [0, 'free', (g) => g.cycleSignalType(13, 20), signal],
  flipSignal: [0, 'free', (g) => g.flipSignal(13, 20), (g) => { signal(g); g.convertSignal(13, 20, 'oneway'); }],
  convertSignal: [0, 'money', (g) => g.convertSignal(13, 20, 'path'), signal],
  toggleOneWay: [1, 'free', (g) => g.toggleOneWay(13, 20), road],
  upgradeHighway: [3, 'goods', (g) => g.upgradeHighway(...line), road],
  buildRoundabout: [3, 'goods', (g) => g.buildRoundabout(20, 20)],
  buildInterchange: [3, 'goods', (g) => g.buildInterchange(20, 20)],
  buildRoundaboutSized: [3, 'goods', (g) => g.buildRoundaboutSized(20, 20, 3)],
  buildSpiralRoundabout: [3, 'goods', (g) => g.buildSpiralRoundabout(20, 20)],
  buildCloverleafInterchange: [3, 'goods', (g) => g.buildCloverleafInterchange(20, 20)],
  buildTrumpetInterchange: [3, 'goods', (g) => g.buildTrumpetInterchange(20, 20, 'S')],
  setIntersectionControl: [3, 'money', (g) => g.setIntersectionControl(13, 20, 'lights'), junction],
  configureTrafficLight: [3, 'money', (g) => g.configureTrafficLight(13, 20, { enableIfUnset: true }), junction],
  adjustRoadLanes: [3, 'goods', (g) => g.adjustRoadLanes(...line, 1), (g) => { road(g); g.adjustRoadLanes(...line, 1); }],
  addRoadLane: [1, 'goods', (g) => g.addRoadLane(13, 20), road],
  buildRailStation: [2, 'goods', (g) => g.buildRailStation(10, 34, 'x', 3)],
  buildRoadStop: [0, 'goods', (g) => g.buildRoadStop(13, 20, 'truck'), road],
  buildDepot: [0, 'goods', (g) => g.buildDepot(17, 20, 'road', 8), road],
  buildRailWaypoint: [2, 'goods', (g) => g.buildRailWaypoint(13, 20), rail],
  buildRoadWaypoint: [1, 'goods', (g) => g.buildRoadWaypoint(13, 20), road],
  buildAirport: [3, 'money', (g) => g.buildAirport(30, 12, { type: 'small' })],
  buildDock: [2, 'money', (g) => g.buildDock(23, 20), (g) => { lake(g); raise(g, 22, 20, 22, 20, 1); tile(g, 23, 20).terrain = 'grass'; tile(g, 23, 20).height = 1; }],
  buildShipDepot: [2, 'money', (g) => g.buildShipDepot(25, 20), lake],
  buildBuoy: [2, 'money', (g) => g.buildBuoy(25, 20), lake],
  buildCanal: [2, 'money', (g) => g.buildCanal(10, 40, 14, 40)],
  buildLock: [2, 'money', (g) => g.buildLock(20, 40), (g) => raise(g, 21, 38, 24, 42, 2)],
  buildSplineTrack: [2, 'goods', (g) => g.buildSplineTrack(pts, { kind: 'rail' })],
  buildUnifiedSplineRoad: [0, 'goods', (g) => g.buildUnifiedSplineRoad(pts, {})],
  buildUnifiedSplineRail: [2, 'goods', (g) => g.buildUnifiedSplineRail(pts, {})],
  buildUnifiedBridgeSegment: [1, 'goods', (g) => g.buildUnifiedBridgeSegment(pts[0], pts[1])],
  spawnSplineTrainOrBus: [2, 'money', (g) => g.spawnSplineTrainOrBus({ kind: 'rail' }), (g) => g.buildUnifiedSplineRail(pts, {})],
  spawnUnifiedTransitVehicle: [3, 'money', (g) => g.spawnUnifiedTransitVehicle({ type: 'bus' }), (g) => g.buildUnifiedSplineRoad(pts, {})],
  spawnUnifiedAirOrNavalCraft: [3, 'money', (g) => g.spawnUnifiedAirOrNavalCraft('cargo_plane', 1)],
  queueConstructionJob: [2, 'goods', (g) => g.queueConstructionJob({ kind: 'rail', layer: 'rail', x0: 10, y0: 20, x1: 16, y1: 20 })],
};

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) { failed++; console.log('FAIL ' + name + ' ' + detail); } };

const unclassified = [...COMMAND_ALLOWLIST].filter((c) => !BUILD[c] && !EXEMPT.includes(c));
check('every command is classified', unclassified.length === 0, unclassified.join());

/** Everything a build can change, and everything it can cost. */
function built(g) {
  const s = g.state;
  return JSON.stringify([s.map.tiles, s.stations.length, s.depots.length, s.construction?.jobs.length || 0,
    s.splineNet?.segments.length || 0, s.splineNet?.vehicles.length || 0, s.civRts?.unifiedCrafts?.length || 0]);
}
const goodsOf = (g) => { const p = g.state.civFactions[0].stockpile; return p.wood + p.stone + p.iron; };
const ok = (r) => !!r && r.ok !== false;
const why = (r) => String(r && (r.error || r.reason) || JSON.stringify(r)).slice(0, 90);

for (const [name, [era, price, call, prep]] of Object.entries(BUILD)) {
  try {
    if (price !== 'disabled') { // the arguments are valid: the command works, and costs what its class says
      const g = world(prep, 5, 1000);
      const money = g.state.company.money, goods = goodsOf(g), before = built(g);
      const r = call(g);
      check(name + ' works in era 5', ok(r) && built(g) !== before, why(r));
      if (price !== 'free') check(name + ' costs money', g.state.company.money < money);
      check(name + (price === 'goods' ? ' takes goods' : ' takes no goods'), (goodsOf(g) < goods) === (price === 'goods'), goods + ' -> ' + goodsOf(g));
    }
    for (const at of [0, 3]) { // empty stockpile
      const g = world(prep, at, 0);
      const money = g.state.company.money, before = built(g);
      const r = call(g);
      const allowed = at >= era && price !== 'goods' && price !== 'disabled';
      if (allowed) {
        check(name + ' era ' + at + ' allowed', ok(r), why(r));
        if (price === 'money') check(name + ' era ' + at + ' not free', g.state.company.money < money);
      } else {
        check(name + ' era ' + at + ' refused, nothing built or charged',
          !ok(r) && built(g) === before && g.state.company.money === money && goodsOf(g) === 0, why(r));
        if (at >= era && price === 'goods') check(name + ' era ' + at + ' names the goods', /Not enough/.test(why(r)), why(r));
      }
    }
  } catch (err) {
    check(name, false, 'threw ' + err.stack.split('\n').slice(0, 3).join(' '));
  }
}

// undo returns exactly what a command charged
for (const [name, [, price, call, prep]] of Object.entries(BUILD)) {
  if (price !== 'goods') continue;
  try {
    const g = world(prep, 5, 1000);
    const before = [g.state.company.money, goodsOf(g)].join();
    const depth = g.state.undoStack?.length || 0;
    const r = call(g);
    const u = name === 'placeRctPiece' ? g.undoRctPiece(r.undoRecord) : (g.state.undoStack?.length || 0) > depth ? g.undo() : null;
    if (u) check(name + ' undo returns the charge', u.ok && [g.state.company.money, goodsOf(g)].join() === before, before + ' -> ' + [g.state.company.money, goodsOf(g)] + ' ' + why(u));
  } catch (err) {
    check(name + ' undo', false, err.message);
  }
}

// commands of several parts are refused whole when the goods cover only one part
for (const [name, n] of [['buildTwinRailPath', 3], ['pasteBlueprint', 1], ['buildRoadGrid', 8]]) {
  const [, , call, prep] = BUILD[name];
  const g = world(prep, 3, n);
  const money = g.state.company.money, before = built(g);
  const r = call(g);
  check(name + ' short of goods: refused whole', !ok(r) && built(g) === before && g.state.company.money === money && goodsOf(g) === 3 * n, why(r));
}

// a queued RCT tunnel: undo cancels the job and returns its charge once
{
  const g = world((w) => { raise(w, 13, 19, 16, 21, 2); raise(w, 14, 19, 15, 21, 3); }, 5, 1000);
  const before = [g.state.company.money, goodsOf(g)].join();
  const r = g.placeRctPiece({ x: 13, y: 20, dir: 1, elev: 1 }, 'straight', { layer: 'road', auto: true });
  const job = r.ok && r.isTunnel && g.state.construction.jobs.length === 1;
  const u = r.ok ? g.undoRctPiece(r.undoRecord) : r;
  if (job) check('RCT tunnel job undo', u.ok && !g.state.construction.jobs.length && [g.state.company.money, goodsOf(g)].join() === before, before + ' -> ' + [g.state.company.money, goodsOf(g)]);
  else check('RCT tunnel is a queued job', false, why(r));
}

// waypoints and lights add no undo entry: Undo then reverses the earlier action for that action's own price only
{
  const g = world(null, 5, 1000);
  const before = [g.state.company.money, goodsOf(g)];
  road(g);
  const afterRoad = [g.state.company.money, goodsOf(g)];
  g.buildRoadWaypoint(13, 20);
  const afterBoth = [g.state.company.money, goodsOf(g)];
  const u = g.undo();
  const now = [g.state.company.money, goodsOf(g)];
  check('undo after a waypoint refunds only the road', u.ok && [0, 1].every((i) => now[i] - afterBoth[i] === before[i] - afterRoad[i]), JSON.stringify([before, afterRoad, afterBoth, now]));
}

console.log('campaign-build-sweep: ' + Object.keys(BUILD).length + ' build commands, ' + failed + ' failures');
process.exit(failed ? 1 : 0);
