import { clearTreesInFootprint } from '../civ/economy/civTrees.js';
import { buildViaduct } from '../transport/build/viaduct.js';
import { isTropic } from '../world/climate.js';
/**
 * Game: composes the simulation modules. Owns `state` (plain JSON), the seeded RNG,
 * the event emitter, the tick loop, commands and queries. No DOM access.
 */
import { MAP_DEFAULTS, SAVE_VERSION } from './constants.js';
import { Emitter } from './events.js';
import { createRng, hashSeed } from './rng.js';
import { createMap, generateTerrain, generateTerrainFromHeights, getTile, inBounds, DENSITY } from '../world/map.js';
import { generateTowns } from '../city/towns.js';
import { generateIndustries, placeExtraIndustries, placeTropicIndustries, placeTropicChains } from '../industry/industries.js';
import { generateWildernessMap, tickWildernessClearing, tickAgricultureAndPopulation, advanceHistoryYear } from '../world/wildernessMap.js';
import { tickSingularityCampaignMonthly } from '../progression/singularityCampaign.js';
import { isToyland } from '../world/climate.js';
import { connectTowns, repairTownRoads } from '../city/townRoads.js';
import { createCompany, borrow, repay } from '../company/economy.js';
import { installUnifiedWallet, installHistory10kViews } from '../company/campaignEconomy.js';
import { buildHQ, estimateHQ } from '../company/cmdHQ.js';
import { acceptTakeover, createHumanRival } from '../company/ai/aiCompanies.js';
import { companyById, RIVAL_OWNED } from './owner.js';
import { executeCommand as executeCommandBus, stateChecksum as stateChecksumOf } from './commandBus.js';
import { initMpVictory as initMpVictoryState, getMpStandings as getMpStandingsOf, evaluateMpVictory } from '../company/mpVictory.js';
import { answerEnginePreview } from '../transport/vehicles/enginePreview.js';
import { tradeShare } from '../company/shares.js';
import { buildObject, estimateObject } from '../world/cmdObject.js';
import { industriesMonthStart } from '../transport/stations/cargo.js';
import { catchmentTiles, recomputeAllAcceptance } from '../transport/stations/stations.js';
import { getVehicleSegments } from '../transport/vehicles/vehicles.js';
import { buildLine, demolish, convertRoad } from '../transport/build/cmdTrack.js';
import { campaignTransportOptions } from '../progression/campaignTransport.js';
import { buildTwinRailPath as buildTwinRailPathCmd, offsetParallelPath } from '../transport/rail/parallelRail.js';
import { planAutoTunnel as planAutoTunnelCmd } from '../transport/build/cmdTrack.js';
import { convertRail } from '../transport/rail/cmdElectrify.js';
import { buildSignal, removeSignal, convertSignal } from '../transport/signals/signals.js';
import { buildSignalRun, buildSignalSection as buildSignalSectionCmd, traceRailSection } from '../transport/signals/signalRun.js';
import { cycleSignalType, flipSignal } from '../transport/signals/pathSignals.js';
import { toggleOneWay } from '../transport/road/cmdOneWay.js';
import { terraform, estimateTerraform, planTerraform, TERRA_ERR } from '../world/cmdTerraform.js';
import { changeWater, estimateWater } from '../world/cmdWater.js';
import { featureOn } from '../../config/features.js';
import { levelSpec, unionArea } from '../transport/road/levelRoad.js';
import { foundTown, fundIndustry, estimateFound } from '../city/cmdFound.js';
import { buildDepot, buildRailStation, buildRoadStop, moveStationSign } from '../transport/stations/cmdStation.js';
import { buildAirport } from '../transport/air/cmdAirport.js';
import { planLevelFootprint } from '../world/levelFootprint.js';
import { buildDock, buildShipDepot, buildBuoy } from '../transport/water/cmdShip.js';
import { buildRailWaypoint, buildRoadWaypoint } from '../transport/stations/cmdWaypoint.js';
import { buildCanal, buildLock } from '../transport/water/cmdCanal.js';
import { townAction, setTownRating, getTownRating } from '../city/townAuthority.js';
import * as vcmd from '../transport/vehicles/cmdVehicle.js';
import { renameStation, renameVehicle, renameTown, setTownText, setIndustryText, renameCompany, renameDepot, renameEngine, renamePresident, renameWaypoint, setCompanyManagerFace } from './cmdRename.js';
import { setIndustryProduction } from '../industry/industryRecord.js';
import { setAirportClosed } from '../transport/air/cmdAirport.js';
import { placeSign, editSign, deleteSign, moveSign } from '../world/cmdSign.js';
import { setEngineHidden } from '../transport/vehicles/cmdEngineVisibility.js';
import { findStation, findVehicle } from './state.js';
import { notify } from './news.js';
import { listModels, stationsNear, tileInfo } from './queries.js';
import { parseState, serializeState, serializeStateAsync } from './save/save.js';
import { saveHeld } from './save/saveHold.js';
import { ensureRandomGoals, randomGoalSnapshot } from '../company/randomGoals.js';
import { tick as locoTick } from './gameLoop.js';
import { setSetting, getSetting, DEFAULT_SETTINGS } from './settings.js';
import { createObjective } from '../company/objective.js';
import { SCENARIOS, SCENARIO_IDS } from './scenarios.js';
import { setCompanyColour } from '../company/companyColour.js';
import { acceptContract as acceptContractCmd, listContracts as listContractsOf } from '../company/contracts.js';
import { upgradeHighway as upgradeHighwayCmd, buildRoundabout as buildRoundaboutCmd, buildInterchange as buildInterchangeCmd, setIntersectionControl as setIntersectionControlCmd } from '../transport/road/trafficInfra.js';
import { configureTrafficLight as configureTrafficLightCmd, syncTrafficLightCorridor as syncTrafficLightCorridorCmd, getJunctionInfo as getJunctionInfoOf, setKeepClear as setKeepClearCmd } from '../transport/road/trafficSignals.js';
import { buildRoundaboutSized as buildRoundaboutSizedCmd, buildSpiralRoundabout as buildSpiralRoundaboutCmd, buildCloverleafInterchange as buildCloverleafInterchangeCmd, buildTrumpetInterchange as buildTrumpetInterchangeCmd } from '../transport/road/trafficPrefabs.js';
import { buildRoadGrid as buildRoadGridCmd, gridTiles } from '../transport/road/roadGrid.js';
import { planRctPiece as planRctPieceCmd, placeRctPiece as placeRctPieceCmd, undoRctPiece as undoRctPieceCmd } from '../transport/build/rctBuilder.js';
import { sandboxPlan } from '../transport/build/buildPreview.js';
import { planPaste as planBlueprintPaste, pasteBlueprint as pasteBlueprintCmd } from '../transport/build/blueprint.js';
import { playerCivFaction } from '../company/campaignEconomy.js';
import { STOCK_GOOD_NAMES } from '../../config/transport/infraGoods.js';
import { captureTileRegion, recordBuildUndo, undoLastBuild as undoLastBuildCmd, getUndoHistory as getUndoHistoryOf } from '../transport/build/buildUndo.js';
import { linePath } from '../transport/build/network.js';
import { addRoadLane as addRoadLaneCmd, removeRoadLane as removeRoadLaneCmd, adjustRoadLanes as adjustRoadLanesCmd, setTurnRestriction as setTurnRestrictionCmd } from '../transport/road/laneControl.js';
import { computeEnvironmentMap as computeEnvironmentMapOf, getTownEnvironmentReport as getTownEnvironmentReportOf } from '../city/environment.js';
import { validateBuildingPlacement as validateBuildingPlacementOf, placeCityBuilding as placeCityBuildingCmd, tickCityBuildingConstruction, demolishCityBuilding as demolishCityBuildingCmd } from '../city/cityBuildings.js';
import { paintZoneRect as paintZoneRectCmd, tickZoning, getZoneSummary as getZoneSummaryOf } from '../city/zoning.js';
import { tickSupplyChain, SUPPLY_CYCLE_TICKS, getSupplyChainSnapshot as getSupplyChainSnapshotOf, consumeBuildingMaterials as consumeBuildingMaterialsCmd } from '../industry/supplyChain.js';
import { tickWasteNetwork, wasteEnabled } from '../city/utilities/wasteNetwork.js';
import { syncSupplyStations, getFreightBridgeStats as getFreightBridgeStatsOf } from '../industry/supplyFreightBridge.js';
import { tickDistribution, setDistributionOfficeRules as setDistributionOfficeRulesCmd } from '../industry/distribution.js';
import { tickTechnicalServices } from '../city/utilities/technicalServices.js';
import { tickFuel } from '../transport/vehicles/fuel.js';
import { ensureDualBlocCustoms } from '../company/customs.js';
import { noteBudgetSupplyTick, borrow as budgetBorrowCmd, repayBudgetLoan as budgetRepayCmd } from '../company/stateBudget.js';
import { autoSpaceLine as autoSpaceLineCmd, getAllLineHeadways as getAllLineHeadwaysOf } from '../transport/orders/headwaySpacing.js';
import { recordCityAnalyticsSample as recordCityAnalyticsSampleOf, getCityAnalyticsHistory as getCityAnalyticsHistoryOf } from '../city/cityAnalytics.js';
import { tickCityEvents, triggerCityEvent as triggerCityEventCmd, getActiveCityEvent as getActiveCityEventOf, getCityEventMultipliers as getCityEventMultipliersOf } from '../city/cityEvents.js';
import * as techTreeMod from '../progression/techTree.js';
import { tickResearch, selectResearch as selectResearchCmd, unlockTech as unlockTechCmd, isTechUnlocked as isTechUnlockedOf, getTechBonuses as getTechBonusesOf, getResearchSnapshot as getResearchSnapshotOf, getCurrentTechAge, AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX } from '../progression/techTree.js';
import { TECH_BY_ID } from '../../config/progression/techTree.js';
import { buyImportsForSite as buyImportsForSiteCmd } from '../city/constructionSites.js';
import { generateDeposits, getDepositStats as getDepositStatsOf } from '../industry/deposits.js';
import { isCivRtsMode, tickCivRts } from '../civ/world/civTick.js';
import { bootstrapCivRtsWorld } from '../civ/world/civBootstrap.js';
import { campaignCivBootstrapOpts, syncCampaignCivEra, campaignCivEraBlock, feedCampaignResearchFromCivScience, tickCampaignVillagerGrowth } from '../civ/economy/campaignCiv.js';
import { createMassBattleScenario } from '../civ/battle/civWarScenario.js';
import { createBattleLabScenario } from '../civ/battle/civBattleLab.js';
import { embarkUnitIntoTransport, disembarkTransport } from '../civ/combat/civNaval.js';
import { applyCivSkirmishPreset } from '../civ/battle/civSkirmishPresets.js';
import { launchSiloMissile, launchCarrierSortie } from '../civ/combat/civAirMissile.js';
import { rebuildCivTerritory } from '../civ/world/civTerritory.js';
import { isPlayerVillager, presentJobBuilders, isGatedJobOpen, PLAYER_FACTION_ID } from '../civ/economy/campaignBuilders.js';
import { campaignActive } from '../industry/campaignIndustries.js';
import { getCivFaction, canAffordCost, spendCost, placeCivBuilding, trainCivUnit, issueUnitOrder, setUnitStance, setUnitFormation, startCivResearch, advanceCivEra, setBuildingRally, setBuildingRallyPoint, computeFactionPopStats } from '../civ/units/civUnits.js';
import { initCivDiplomacy, setDiplomacyState, setCivDiplomaticStance, sendCivTribute, executeSpyAction, toggleTradePact } from '../civ/ai/civDiplomacy.js';
import { evaluateCivVictory } from '../civ/ai/civVictory.js';
import { isWonderAlreadyBuilt } from '../civ/economy/civWonders.js';
import { buildSplineChain, initSplineNet } from '../transport/spline/splineNet.js';
import { spawnSplineVehicle, tickSplineVehicles } from '../transport/spline/splineVehicles.js';
import {
  buildUnifiedSplineRoad,
  buildUnifiedSplineRail,
  spawnUnifiedTransitVehicle,
  buildUnifiedBridgeSegment,
  spawnUnifiedAirOrNavalCraft,
} from '../transport/spline/civTransitBridge.js';
import { CIV_BUILDING_BY_ID } from '../../config/civ/civUnits.js';
import { CIV_ERA_BY_ID } from '../../config/civ/civRtsEras.js';
import { computeRciDemand } from '../city/cityDemand.js';
import { computeCityHappiness as computeCityHappinessOf, getBuildingInspection as getBuildingInspectionOf, isBuildingUnlocked as isBuildingUnlockedOf } from '../city/cityServices.js';
import { getTimeOfDay as getTimeOfDayOf, getWeatherState as getWeatherStateOf } from '../world/atmosphere.js';
import { CITY_BUILDING_BY_ID, rotatedFootprint } from '../../config/city/cityBuildings.js';
import { queueConstructionJob as queueConstructionJobCmd, pauseConstructionJob as pauseConstructionJobCmd, resumeConstructionJob as resumeConstructionJobCmd, cancelConstructionJob as cancelConstructionJobCmd, rushConstructionJob as rushConstructionJobCmd, listConstructionJobs as listConstructionJobsOf, constructionWorkers as constructionWorkersOf, registerConstructionOffice as registerConstructionOfficeCmd, assignMachineryToOffice as assignMachineryToOfficeCmd, stockOfficeMaterials as stockOfficeMaterialsCmd, listConstructionOffices as listConstructionOfficesOf } from '../city/constructionManager.js';
import { placeUtilityLink as placeUtilityLinkCmd, removeUtilityLink as removeUtilityLinkCmd } from '../city/utilities/utilityLinks.js';
import { placeFactoryConduit as placeFactoryConduitCmd, removeFactoryConduit as removeFactoryConduitCmd } from '../industry/factoryConduits.js';
import { registerRailConstructionOffice as registerRailConstructionOfficeCmd, assignTracklayerToOffice as assignTracklayerToOfficeCmd } from '../transport/rail/railConstruction.js';
import { switchCompany as switchCompanyCheat, activeCompanyId as activeCompanyIdOf, moneyCheat, clearDebtCheat, acquireCompanyCheat } from '../company/cheats.js';
import { setAutoreplace, setAutoreplaceWhenOld, setGroupAutoreplace, clearGroupAutoreplace, setGroupAutoreplaceWhenOld, autoreplaceWhenOldState, setGroupKeepLength, keepLengthState } from '../transport/vehicles/autoreplace.js';
import { massAutoreplace } from '../transport/vehicles/autorenew.js';
import * as gcmd from '../company/cmdGroup.js';


/**
 * Apply scenario options after world generation: initial settings and the objective.
 * Nothing is written when no option is given (day-0 state of default games is unchanged).
 * @param {Game} game
 * @param {any} o resolved options
 */
function applyOptions(game, o) {
  const st = game.state;
  if (o.settings) {
    for (const k of Object.keys(o.settings)) if (k in DEFAULT_SETTINGS) setSetting(st, k, o.settings[k]);
  }
  if (getSetting(st, 'republicMode') === true || getSetting(st, 'realisticConstruction') === true) {
    if (st.company && typeof st.company.money === 'number' && st.company.money < 200000) {
      st.company.money = 200000;
    }
  }
  if (getSetting(st, 'republicMode') === true) {
    const hasDeposits = !!(st.map && (st.map.deposits || (Array.isArray(st.map.tiles) && st.map.tiles.some((t) => t && t.deposit))));
    if (st.map && !hasDeposits) generateDeposits(st.map, st.seed || 1);
    const hasCustoms = Array.isArray(st.cityBuildings) && st.cityBuildings.some((b) => b && b.buildingId === 'customs_house');
    if (!hasCustoms) ensureDualBlocCustoms(st);
  }
  let obj = o.objective;
  if (obj === undefined && o.scenario) {
    const sc = SCENARIOS.find((c) => c.id === o.scenario);
    obj = sc && sc.defaults ? sc.defaults.objective : undefined;
  }
  if (obj && obj.type && obj.type !== 'none') st.objective = createObjective(st, obj);
  if (
    o.scenario &&
    (getSetting(st, 'techDrivenAges') === true || getSetting(st, 'republicMode') === true)
  ) {
    ensureRandomGoals(st);
  }
}

/**
 * T34: keep only the explicit, non-default map generator options (terrain/seaLevel/rivers/smoothness/variety,
 * densities; climate + snowLine for sub-arctic; heightmapRotation for imported heightmaps, default 'none' = no
 * rotation and therefore stripped like every other default; waterBorders, default 'none' = no edge flooding).
 */
export const MAPGEN_DEFAULTS = { terrain: 'normal', seaLevel: 'medium', rivers: 'none', cliffs: 'off', lakes: 'off', mountainStyle: 'off', smoothness: 'normal', variety: 0, townDensity: 'normal', industryDensity: 'normal', climate: 'temperate', snowLine: 5, townLayout: 'mixed', heightmapRotation: 'none', waterBorders: 'none', snowCoverage: 'classic', desertCoverage: 'classic', treePlacer: 'classic' };
export function mapgenOptions(src) {
  const out = {};
  if (!src || typeof src !== 'object') return out;
  for (const k of Object.keys(MAPGEN_DEFAULTS)) if (src[k] !== undefined && src[k] !== MAPGEN_DEFAULTS[k]) out[k] = src[k];
  return out;
}

/** Attach the rendered bounding area to a successful line command result (renderer chunk invalidation). */
function withLineArea(res, x0, y0, x1, y1) {
  if (res && res.ok && !res.area) res.area = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
  return res;
}

/** Attach a path's bounding area to a successful build result. */
function withPathArea(res, path) {
  if (!res || !res.ok || res.area || !Array.isArray(path) || !path.length) return res;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of path) {
    if (!p) continue;
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  if (x0 <= x1) res.area = { x0, y0, x1, y1 };
  return res;
}

export class Game {
  /**
   * @param {object} state complete game state
   */
  constructor(state) {
    this.state = state;
    this.events = new Emitter();
    this.rng = createRng(state);
    /** ctx passed to command/sim modules: {state, emit} */
    this.ctx = { state, emit: (ev, payload) => this.events.emit(ev, payload) };
  }

  /**
   * Generate a new world.
   * @param {{seed?:number|string,width?:number,height?:number,startYear?:number,townCount?:number,industryCount?:number}} [opts]
   */
  static create(opts = {}) {
    const sc0 = opts.scenario && opts.scenario !== 'random' ? SCENARIOS.find((c) => c.id === opts.scenario) : null;
    if (opts.scenario && opts.scenario !== 'random' && !sc0) throw new Error('Unknown scenario: ' + opts.scenario);
    const scDefaults = (sc0 && sc0.defaults && typeof sc0.defaults === 'object') ? sc0.defaults : null;
    const definedOpts = {};
    for (const k of Object.keys(opts)) if (opts[k] !== undefined) definedOpts[k] = opts[k];
    const o = {
      ...MAP_DEFAULTS,
      ...(scDefaults || {}),
      ...definedOpts,
    };
    if (scDefaults && (scDefaults.mapgen || definedOpts.mapgen)) {
      o.mapgen = { ...(scDefaults.mapgen || {}), ...(definedOpts.mapgen || {}) };
    }
    if (scDefaults && (scDefaults.settings || definedOpts.settings)) {
      o.settings = { ...(scDefaults.settings || {}), ...(definedOpts.settings || {}) };
    }
    const state = {
      version: SAVE_VERSION, seed: o.seed, rngState: hashSeed(o.seed), tick: 0, dayCounter: 0,
      date: { year: o.startYear, month: 0, day: 1 },
      map: createMap(o.width, o.height),
      towns: [], industries: [], stations: [], depots: [], vehicles: [],
      company: createCompany(), news: [], nextId: 1,
    };
    const game = new Game(state);
    if (o.maxLoan > 0) state.company.maxLoan = Math.max(state.company.loan, Math.floor(o.maxLoan));
    // T29 opt-in settings must be set before generation (they change what the generator places)
    for (const k of ['extraIndustries', 'farmFields', 'buildingEras', 'spawnPrimaryIndustryOnly', 'townRoadTurns']) if (o.settings && o.settings[k]) setSetting(state, k, true);
    // snowRespread defaults to true: an explicit boolean (incl. false) is honoured, absent keeps the default
    if (o.settings && typeof o.settings.snowRespread === 'boolean') setSetting(state, 'snowRespread', o.settings.snowRespread);
    // town generator numbers (larger_towns, initial_city_size): stored only when non-default
    for (const k of ['largerTowns', 'initialCitySize', 'townMinDistance']) if (o.settings && o.settings[k] !== undefined && o.settings[k] !== DEFAULT_SETTINGS[k]) setSetting(state, k, o.settings[k]);
    // T34 map generator options: stored only when non-default so default saves are unchanged
    const mg = mapgenOptions(o.mapgen);
    if (Object.keys(mg).length) state.mapgen = mg;
    // The New Game town-layout choice is mirrored into the townLayout setting so the Settings window
    // shows what this map was generated with. The generator itself still reads state.mapgen only.
    if (mg.townLayout) setSetting(state, 'townLayout', mg.townLayout);
    // heightmap import (newGame window): the heights are the terrain; never stored in state (tiles hold them)
    if (o.heightmap && o.heightmap.length === state.map.tiles.length) generateTerrainFromHeights(state.map, game.rng, o.heightmap, { ...mg, seed: o.seed, snowRespread: getSetting(state, 'snowRespread') });
    else generateTerrain(state.map, game.rng, { waterRatio: o.waterRatio, ...mg, seed: o.seed, snowRespread: getSetting(state, 'snowRespread') });
    // density options scale the requested counts (normal = 1x, so default games are unchanged)
    const townMul = DENSITY[mg.townDensity ?? 'normal'] ?? 1, indMul = DENSITY[mg.industryDensity ?? 'normal'] ?? 1;
    generateTowns(state, game.rng, Math.max(1, Math.round(o.townCount * townMul)));
    // open-world (preserveIndustries) maps scale the default industry count with map size (192 -> ~40-48, 256 -> ~52-62 incl. town-bound extras)
    const indBase = (o.preserveIndustries === true && definedOpts.industryCount === undefined && !(scDefaults && scDefaults.industryCount !== undefined))
      ? Math.max(o.industryCount, Math.round(0.17 * Math.max(o.width, o.height))) : o.industryCount;
    generateIndustries(state, game.rng, Math.round(indBase * indMul));
    if (getSetting(state, 'extraIndustries') && !isToyland(state)) placeExtraIndustries(state, game.rng); // T29 opt-in banks (temperate set; not toyland)
    if (isTropic(state)) { placeTropicIndustries(state, game.rng); placeTropicChains(state, game.rng); } // TP water + sub-tropical chain (tropic only)
    connectTowns(state);
    repairTownRoads(state);
    industriesMonthStart(state, game.rng);
    recomputeAllAcceptance(state);
    if (!o.wilderness10k) { // the wilderness campaign posts its own opening message
      notify(game.ctx, `Welcome! ${state.company.name} was founded in ${o.startYear}. Connect industries and towns to earn money.`, 'good', undefined, undefined, 'general');
    }
    applyOptions(game, o);
    if (o.wilderness10k) {
      generateWildernessMap(state, o.seed, { preserveIndustries: o.preserveIndustries === true });
      // Settlers' builders' camp: under realistic construction every road/site needs a Construction Office in range,
      // but a real office needs road access and a later era. The camp works without roads so the first dirt tracks can
      // be built; it owns no machinery (handTools), so work goes at villager speed.
      const home = (state.towns || [])[0];
      if (home && getSetting(state, 'realisticConstruction') === true) {
        registerConstructionOfficeCmd(state, { x: home.x, y: home.y, name: home.name + ' Builders\' Camp', requireRoad: false, handTools: true, ownerId: state.activeCompanyId ?? null });
      }
      for (const t of state.towns || []) {
        if (!Array.isArray(t.houses)) t.houses = [];
      }
      notify(game.ctx, `Stone Age — clear wilderness into fertile farmland to feed and grow your people.`, 'good', undefined, undefined, 'general');
    }
    if (o.civRtsMode) setSetting(state, 'civRtsMode', true);
    if (state.settings?.civRtsMode) {
      // Stone Age start: the civilization is founded on the first settlement, with no rival faction and no starter chariot/bus/train
      bootstrapCivRtsWorld(state, o.wilderness10k ? campaignCivBootstrapOpts(state, o.civRtsOpts || {}) : (o.civRtsOpts || {}));
      syncCampaignCivEra(state);
      initCivDiplomacy(state);
      rebuildCivTerritory(state);
    }
    // R13 D6: campaign one wallet and derived stock views (no-op outside the campaign).
    installUnifiedWallet(state);
    installHistory10kViews(state);
    // economic victory counts money earned above this (campaignMatch.js treasuryEarned)
    if (campaignActive(state)) state.history10k.treasuryBaseline = state.company.money - (state.company.loan || 0);
    if (sc0) {
      state.scenario = sc0.id;
    }
    return game;
  }

  /** @param {string|object} json */
  static deserialize(json) {
    const state = parseState(json);
    if (state.scenario && state.scenario !== 'random' && !SCENARIO_IDS.includes(state.scenario)) throw new Error('Unsupported save: city scenarios (' + state.scenario + ') were removed from the game');
    return new Game(state);
  }

  /** Async load (kept async for callers), then deserializes. */
  static async deserializeAsync(json) {
    return Game.deserialize(json);
  }

  /** @returns {string} */
  serialize(opts) {
    return serializeState(this.state, opts);
  }

  /** Time-sliced serialize (same string as serialize()); the caller holds the sim (see simulation/core/save/saveHold.js). */
  serializeAsync(stats, onChunk, opts) {
    return serializeStateAsync(this.state, stats, onChunk, opts);
  }

  /** Execute an allowlisted deterministic multiplayer command under optional companyId scope. */
  executeCommand(cmd, args, meta) {
    if (saveHeld()) {
      return { ok: false, error: 'Save in progress — please retry', held: true };
    }
    return executeCommandBus(this, cmd, args, meta);
  }

  /** Create a human-controlled company for competitive multiplayer (`isHuman: true`). */
  createHumanCompany(name, colour) {
    const r = createHumanRival(this.state, name, colour);
    if (r && (getSetting(this.state, 'republicMode') === true || getSetting(this.state, 'realisticConstruction') === true)) {
      if (typeof r.money === 'number' && r.money < 200000) r.money = 200000;
    }
    return r;
  }

  /** Initialize multiplayer victory conditions on `state.mpVictory`. */
  initMpVictory(opts) {
    return initMpVictoryState(this.state, opts);
  }

  /** Ranked standings across all human companies (Host + human rivals). */
  getMpStandings() {
    return getMpStandingsOf(this.state);
  }

  /** Check multiplayer victory conditions and emit event + banner on win. */
  _checkMpVictory() {
    if (!this.state.mpVictory || this.state.mpVictory.winner) return null;
    const winner = evaluateMpVictory(this.state);
    if (winner) {
      this.emit('mpVictory', winner);
      notify(this.ctx, `Victory! ${winner.name} wins the match (${winner.reason})!`, 'good', undefined, undefined, 'general');
    }
    return winner;
  }

  /** Deterministic 32-bit state checksum for multiplayer desync detection. */
  stateChecksum() {
    return stateChecksumOf(this.state);
  }

  /** Current technology age (Wave 7A hook; delegates to techTree.getCurrentTechAge when present). */
  getCurrentAge(companyId) {
    return typeof techTreeMod.getCurrentTechAge === 'function' ? techTreeMod.getCurrentTechAge(this.state, companyId) : null;
  }

  /** Goal progress for the UI: scenario objectives, or the random-world tutorial list (created on first call). */
  switchCompany(targetCompanyId) { return switchCompanyCheat(this.ctx.state, targetCompanyId); }
  get activeCompanyId() { return activeCompanyIdOf(this.ctx.state); }
  addCash(amount) { return moneyCheat(this.ctx.state, amount); }
  clearDebt() { return clearDebtCheat(this.ctx.state); }
  acquireCompany(rivalId) { return acquireCompanyCheat(this.ctx, rivalId); }
  goals() { return randomGoalSnapshot(this.ctx); }

  /** Subscribe to an event; returns unsubscribe fn. */
  on(event, fn) { return this.events.on(event, fn); }
  off(event, fn) { this.events.off(event, fn); }
  emit(event, payload) { this.events.emit(event, payload); }

  /** Advance the simulation by one tick (OpenLoco GameScene::tick, see simulation/core/gameLoop.js). */
  step() {
    const prevDay = this.state.date ? this.state.date.day : undefined;
    const prevMonth = this.state.date ? this.state.date.month : undefined;
    const prevYear = this.state.date ? this.state.date.year : undefined;
    const h10Enabled = !!(this.state.history10k && this.state.history10k.enabled);
    let h10TownPops = null;
    if (h10Enabled && Array.isArray(this.state.towns)) {
      h10TownPops = this.state.towns.map((t) => {
        if (t && !Array.isArray(t.houses)) t.houses = [];
        return t && t.houses.length === 0 ? (t.population || 0) : null;
      });
    }
    locoTick(this);
    if (this.state.mpVictory && !this.state.mpVictory.winner && this.state.date && this.state.date.month !== prevMonth) {
      this._checkMpVictory();
    }
    if (h10Enabled) {
      if (h10TownPops && Array.isArray(this.state.towns)) {
        for (let i = 0; i < this.state.towns.length; i++) {
          const prevPop = h10TownPops[i];
          const t = this.state.towns[i];
          if (prevPop !== null && t && t.houses.length === 0 && (t.population || 0) < prevPop) {
            t.population = prevPop;
          }
        }
      }
      if (this.state.date) {
        if (this.state.date.day !== prevDay) {
          tickWildernessClearing(this.state, 1);
        }
        if (this.state.date.month !== prevMonth) {
          tickAgricultureAndPopulation(this.state);
          const camp = tickSingularityCampaignMonthly(this.state);
          const civEra = syncCampaignCivEra(this.state);
          feedCampaignResearchFromCivScience(this.state);
          const villagerGrowth = tickCampaignVillagerGrowth(this.state);
          if (civEra) notify(this.ctx, 'Your civilization enters the ' + civEra + '.', 'good', undefined, undefined, 'general');
          if (villagerGrowth && villagerGrowth.capEvent) notify(this.ctx, 'Build more huts to grow your people.', 'info', undefined, undefined, 'general');
          for (const ev of (camp && camp.events) || []) {
            if (ev.type === 'aiStage') {
              notify(this.ctx, 'AI milestone: ' + ev.stage.name + '. ' + ev.stage.desc, 'good', undefined, undefined, 'general');
            } else if (ev.type === 'singularity') {
              notify(this.ctx, 'THE SINGULARITY: your self-improving AI has surpassed all human intelligence. You win!', 'good', undefined, undefined, 'general');
            }
          }
        }
        if (this.state.date.year !== prevYear) {
          advanceHistoryYear(this.state);
          // Same tick: bring the player faction (HUD + era build gates) up to the new historical era.
          const yearEra = syncCampaignCivEra(this.state);
          if (yearEra) notify(this.ctx, 'Your civilization enters the ' + yearEra + '.', 'good', undefined, undefined, 'general');
        }
      }
    }
    if (this.state.splineNet?.vehicles?.length > 0) tickSplineVehicles(this.state);
    if (isCivRtsMode(this.state)) tickCivRts(this.state);
    const hasCityBuildings = !!(this.state.cityBuildings && this.state.cityBuildings.length);
    if (hasCityBuildings) {
      tickCityBuildingConstruction(this.state);
    }
    if (hasCityBuildings || getSetting(this.state, 'techDrivenAges') === true) {
      const prevAge = getCurrentTechAge(this.state, null);
      const researchRes = tickResearch(this.state);
      if (researchRes && researchRes.unlockedTechId) {
        const nextAge = getCurrentTechAge(this.state, null);
        this._notifyTechProgress(researchRes.unlockedTechId, TECH_BY_ID[researchRes.unlockedTechId] || null, prevAge, nextAge, null);
      }
      if (researchRes && Array.isArray(researchRes.companyUnlocks)) {
        for (let i = 0; i < researchRes.companyUnlocks.length; i++) {
          const u = researchRes.companyUnlocks[i];
          this._notifyTechProgress(u.techId, TECH_BY_ID[u.techId] || null, u.prevAge, u.nextAge, u.companyId);
        }
      }
      if (this.state.mpVictory && !this.state.mpVictory.winner && researchRes && researchRes.ticked) {
        this._checkMpVictory();
      }
    }
    if (hasCityBuildings) {
      const supplyResult = tickSupplyChain(this.state, getTechBonusesOf(this.state));
      if (supplyResult && supplyResult.ran) {
        noteBudgetSupplyTick(this.state); // R13 stateBudget (opt-in): month trade line accumulator; no-op when off
        tickWasteNetwork(this.state); // Wave 3 Track B: municipal solid waste & recycling loop; no-op when off
      } else if (wasteEnabled(this.state) && (this.state.tick || 0) % SUPPLY_CYCLE_TICKS === 0) {
        tickWasteNetwork(this.state);
      }
      syncSupplyStations(this.state);
      tickDistribution(this.state);
      tickTechnicalServices(this.state);
      recordCityAnalyticsSampleOf(this.state);
    }
    tickFuel(this.state); // R11 fuelSupply (opt-in, self-gated to once a day): burn + refuel; no-op when off
    if (this.state.hasZones) tickZoning(this.state);
    tickCityEvents(this.state);
  }

  /** Run whole game days: tick until the date has advanced `n` times. */
  stepDays(n = 1) {
    for (let i = 0; i < n; i++) {
      const d = this.state.date.day, m = this.state.date.month, y = this.state.date.year;
      do this.step(); while (this.state.date.day === d && this.state.date.month === m && this.state.date.year === y);
    }
  }

  // ---- commands ----
  buildRail(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Rail', this._lineUndoCoords(x0, y0, x1, y1, opts), opts, () => withLineArea(buildLine(this.ctx, 'rail', x0, y0, x1, y1, opts), x0, y0, x1, y1));
  }
  /** Player rail tunnel between two portals on a straight line (see cmdTrack buildTunnel). */
  buildTunnel(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Rail Tunnel', this._lineCoords(x0, y0, x1, y1), opts, () => withLineArea(buildLine(this.ctx, 'rail', x0, y0, x1, y1, { ...(opts || {}), tunnel: true }), x0, y0, x1, y1));
  }
  /** Player road tunnel (straight, same as rail). */
  buildRoadTunnel(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Road Tunnel', this._lineCoords(x0, y0, x1, y1), opts, () => withLineArea(buildLine(this.ctx, 'road', x0, y0, x1, y1, { ...(opts || {}), tunnel: true }), x0, y0, x1, y1));
  }
  /** Player road valley bridge (straight, same as rail). */
  buildRoadBridge(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Road Bridge', this._lineUndoCoords(x0, y0, x1, y1, opts, true), opts, () => withLineArea(buildLine(this.ctx, 'road', x0, y0, x1, y1, { ...(opts || {}), bridge: true }), x0, y0, x1, y1));
  }
  /** Player rail valley bridge between two heads on a straight line (see cmdTrack buildLandBridge). */
  buildLandBridge(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Rail Bridge', this._lineUndoCoords(x0, y0, x1, y1, opts, true), opts, () => withLineArea(buildLine(this.ctx, 'rail', x0, y0, x1, y1, { ...(opts || {}), bridge: true }), x0, y0, x1, y1));
  }
  /** Viaduct: straight elevated deck at 1..4 levels above the highest ground under it (simulation/transport/build/viaduct.js). */
  buildViaduct(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Viaduct', this._lineUndoCoords(x0, y0, x1, y1, opts, true), opts, () => withLineArea(buildViaduct(this.state, x0, y0, x1, y1, opts || {}), x0, y0, x1, y1));
  }
  buildTram(x0, y0, x1, y1, opts) { return withLineArea(buildLine(this.ctx, 'tram', x0, y0, x1, y1, opts || {}), x0, y0, x1, y1); }
  buildRoad(x0, y0, x1, y1, opts) {
    return this._withUndo('Build Road', this._lineUndoCoords(x0, y0, x1, y1, opts), opts, () => withLineArea(buildLine(this.ctx, 'road', x0, y0, x1, y1, opts || {}), x0, y0, x1, y1));
  }
  /** Build a multi-block city street grid across [x0..x1] x [y0..y1] (Trafficity-style; simulation/transport/road/roadGrid.js). */
  /** Plan a RollerCoaster-Tycoon-style sequential piece (straight, curved bridge, ramp, overpass). */
  planRctPiece(cursor, pieceId, opts) {
    return planRctPieceCmd(this.state, cursor, pieceId, opts || {});
  }
  /** Place a RollerCoaster-Tycoon-style sequential piece and advance the construction cursor. */
  placeRctPiece(cursor, pieceId, opts) {
    const res = placeRctPieceCmd(this.ctx, cursor, pieceId, opts || {});
    if (res && res.ok && res.undoRecord && res.undoRecord.snaps.length) {
      const W = this.state.map.width;
      const pts = res.undoRecord.snaps.map((sn) => ({ x: sn.idx % W, y: Math.floor(sn.idx / W) }));
      return withPathArea(res, pts);
    }
    return res;
  }
  /** Undo the last RollerCoaster-Tycoon-style sequential piece (Backspace). */
  undoRctPiece(undoRecord) {
    const pts = undoRecord && undoRecord.snaps
      ? undoRecord.snaps.map((sn) => ({ x: sn.idx % this.state.map.width, y: Math.floor(sn.idx / this.state.map.width) }))
      : [];
    const res = undoRctPieceCmd(this.ctx, undoRecord);
    return pts.length ? withPathArea(res, pts) : res;
  }
  /** Blueprint dry run: the rotated layout placed at (x,y) (simulation/transport/build/blueprint.js planPaste). */
  planBlueprint(bp, x, y, rot) { return planBlueprintPaste(this.state, bp, x, y, rot); }
  /** Paste a blueprint as one undoable action (simulation/transport/build/blueprint.js pasteBlueprint). */
  pasteBlueprint(bp, x, y, rot, opts) { return pasteBlueprintCmd(this, bp, x, y, rot, opts || {}); }
  buildRoadGrid(x0, y0, x1, y1, opts) {
    const coords = gridTiles(x0, y0, x1, y1, opts && opts.spacing);
    return this._withUndo('Build Road Grid', coords, opts, () => buildRoadGridCmd(this.ctx, x0, y0, x1, y1, opts || {}));
  }
  /** Build along an explicit 4-connected tile path (opts.loop = closed ring); see shapes.js. */
  buildRailPath(path, opts) {
    return this._withUndo('Build Rail Path', Array.isArray(path) ? path : [], opts, () => withPathArea(buildLine(this.ctx, 'rail', 0, 0, 0, 0, { ...(opts || {}), path }), path));
  }
  /** Build two parallel rail tracks with opposite one-way signals along a 4-connected path. */
  buildTwinRailPath(path, opts = {}) {
    const pathA = Array.isArray(path) ? path : [];
    const pathB = offsetParallelPath(pathA, opts?.side ?? 1);
    const coords = [...pathA, ...pathB];
    return this._withUndo('Build Twin Rail Path', coords, opts, () => withPathArea(buildTwinRailPathCmd(this.ctx, pathA, opts), coords));
  }
  /** Build a road along a shape path. opts: { highway?: boolean } */
  buildRoadPath(path, opts) {
    if (opts && opts.levelGround) return this._buildRoadPathLevel(path, opts);
    return this._withUndo('Build Road Path', Array.isArray(path) ? path : [], opts, () => withPathArea(buildLine(this.ctx, 'road', 0, 0, 0, 0, { ...(opts || {}), path }), path));
  }
  /**
   * buildRoadPath with opts.levelGround: level the ground under the path to one height (simulation/transport/road/levelRoad.js), then build
   * the road, as one action (one cost, one undo). The dry run is the real pair on a shadow state; the build is
   * checked on a shadow first, so a refused road never leaves the ground changed. The result adds levelCost and
   * levelTiles; the plan marks height-only tiles op 'level' (kind 'ground').
   */
  _buildRoadPathLevel(path, opts) {
    const { levelGround: _lg, ...o } = opts; // eslint-disable-line no-unused-vars
    const lv = levelSpec(this.state.map, path);
    if (!lv) return this.buildRoadPath(path, o);
    const run = (ctx) => {
      const t = terraform(ctx, 'level', lv.rect, { tiles: lv.tiles, height: lv.height });
      if (!t.ok && t.error !== TERRA_ERR.nothing) return { ok: false, error: `Cannot level the ground: ${t.error}` };
      const r = buildLine(ctx, 'road', 0, 0, 0, 0, { ...o, dryRun: false, plan: false, path });
      if (!r || !r.ok) return r;
      const levelCost = t.ok ? t.cost : 0;
      return withPathArea({ ...r, cost: (r.cost || 0) + levelCost, levelCost, levelTiles: t.ok ? t.tiles : 0, levelHeight: lv.height, area: unionArea(r.area || null, t.ok ? t.area : null) }, path);
    };
    const pre = sandboxPlan(this.state, null, run);
    for (const p of pre.plan || []) if (p.layer === 'other' && !p.kind && p.op === 'build') { p.op = 'level'; p.kind = 'ground'; }
    if (o.dryRun || !pre.ok) return pre;
    const coords = [...path, ...(pre.plan || []).map((p) => ({ x: p.x, y: p.y }))];
    return this._withUndo('Build Road Path (level ground)', coords, o, () => run(this.ctx));
  }
  demolish(x0, y0, x1, y1, opts) { return withLineArea(demolish(this.ctx, x0, y0, x1, y1, opts), x0, y0, x1, y1); }
  /** Electrify (or with opts.unelectrify remove catenary from) every rail tile in a rectangle. opts.dryRun = price only. */
  convertRail(x0, y0, x1, y1, opts) { return withLineArea(convertRail(this.ctx, x0, y0, x1, y1, opts || {}), x0, y0, x1, y1); }
  /** Convert road <-> tram over rectangle (OpenTTD CMD_CONVERT_ROAD). opts: { to: "road"|"tram", dryRun: boolean } */
  convertRoad(x0, y0, x1, y1, opts) { return withLineArea(convertRoad(this.ctx, x0, y0, x1, y1, opts || {}), x0, y0, x1, y1); }
  /** Block signal on a straight rail tile (T3b). opts.dryRun = check and price only. */
  buildSignal(x, y, opts) { return buildSignal(this.ctx, x, y, opts); }
  /** Drag signals along a run of tiles (simulation/transport/signals/signalRun.js): build every opts.spacing tiles, or opts.remove all. */
  buildSignalRun(tiles, opts) { return buildSignalRun(this.ctx, tiles, opts); }
  /** Auto signals along the whole rail section under (x,y) (simulation/transport/signals/signalRun.js buildSignalSection; undoable). */
  buildSignalSection(x, y, opts) { return this._withUndo('Auto signals', traceRailSection(this.state, x, y), opts, () => buildSignalSectionCmd(this.ctx, x, y, opts || {})); }
  /** One-way road toggle on a straight road tile (T42): two-way -> +axis -> -axis -> two-way. */
  toggleOneWay(x, y, opts) { return toggleOneWay(this.ctx, x, y, opts); }
  /** Cycle an existing signal's kind: block -> oneway -> path -> block (T3c). */
  cycleSignalType(x, y, opts) { return cycleSignalType(this.state, x, y, opts); }
  flipSignal(x, y, opts) { return flipSignal(this.state, x, y, opts); }
  /** Remove the block signal on a tile (T3b). */
  removeSignal(x, y, opts) { return removeSignal(this.ctx, x, y, opts); }
  convertSignal(x, y, type, opts) { return convertSignal(this.ctx, x, y, type, opts); }
  /** Terraform: op 'raise'|'lower'|'level'|'plant' over rect {x0,y0,x1,y1}. */
  terraform(op, rect, opts) { return terraform(this.ctx, op, rect, opts); }
  /** Raise/lower water to `level` over the basin at rect (feature waterLevels). opts.dryRun = check only. */
  water(op, level, rect, opts) {
    if (!featureOn('waterLevels')) return { ok: false, error: 'Water levels are not available yet' };
    return changeWater(this.ctx, op, level, rect, opts);
  }
  estimateWater(op, level, rect) { return featureOn('waterLevels') ? estimateWater(this.state, op, level, rect) : { ok: false, cost: 0, tiles: 0, error: 'Water levels are not available yet' }; }
  estimateTerraform(op, rect, opts) { return estimateTerraform(this.state, op, rect, opts); }
  planTerraform(op, rect, opts) { return planTerraform(this.state, op, rect, opts); }
  /** Found a town at tile (x,y) (OpenTTD CMD_FOUND_TOWN). Charges COSTS.foundTown; opts.dryRun = check only. */
  foundTown(x, y, opts) { return foundTown(this.ctx, x, y, opts); }
  /** Fund a new industry of typeId with top-left tile (x,y) (OpenTTD CMD_BUILD_INDUSTRY). */
  fundIndustry(typeId, x, y, opts) { return fundIndustry(this.ctx, typeId, x, y, opts); }
  /** Company HQ with top-left tile (x,y) (OpenTTD CMD_BUILD_OBJECT OBJECT_HQ). opts.dryRun = check only. */
  buildHQ(x, y, opts) { return buildHQ(this.ctx, x, y, opts); }
  estimateHQ(x, y) { return estimateHQ(this.state, x, y); }
  /** Answer an engine preview offer for the player (simulation/transport/vehicles/enginePreview.js; setting 'enginePreview'). */
  answerEnginePreview(modelId, accept) { return answerEnginePreview(this.ctx, modelId, accept); }
  /** Buy a rival that has a takeover offer (simulation/company/ai/aiCompanies.js). */
  acceptTakeover(rivalId) { return acceptTakeover(this.ctx, rivalId); }
  /** Buy or sell one 25% share of a rival (simulation/company/shares.js; setting 'shares'). */
  tradeShare(rivalId, action, ownerOrOpts) { return tradeShare(this.ctx, rivalId, action, ownerOrOpts ?? (this.state.activeCompanyId ?? null)); }
  /** Placeable object on tile (x,y): type 'transmitter' | 'lighthouse' | 'owned' (simulation/world/cmdObject.js). */
  buildObject(type, x, y, opts) { return buildObject(this.ctx, type, x, y, opts); }
  estimateObject(type, x, y) { return estimateObject(this.state, type, x, y); }
  /** Pure cost/validity preview: kind 'town'|'industry' (typeId for industry). */
  estimateFound(kind, x, y, typeId) { return estimateFound(this.state, kind, x, y, typeId); }
  buildRailStation(x, y, axis, length, opts) { return buildRailStation(this.ctx, x, y, axis, length, opts); }
  buildRoadStop(x, y, kind, opts) { return buildRoadStop(this.ctx, x, y, kind, opts); }
  buildDepot(x, y, kind, dir, opts) { return buildDepot(this.ctx, x, y, kind, dir, opts); }
  /** Airport footprint with top-left corner (x,y); see simulation/transport/air/cmdAirport.js. */
  buildAirport(x, y, opts) { return buildAirport(this.ctx, x, y, opts); }

  /** Campaign transport options (R14): available, next and locked items for the current era. Pure read. */
  campaignTransportOptions() { return campaignTransportOptions(this.state); }
  /** Ship infrastructure (simulation/transport/water/cmdShip.js): dock on land, ship depot and buoy on water. */
  buildDock(x, y, opts) { return buildDock(this.ctx, x, y, opts); }
  buildShipDepot(x, y, opts) { return buildShipDepot(this.ctx, x, y, opts); }
  buildBuoy(x, y, opts) { return buildBuoy(this.ctx, x, y, opts); }
  /** Rail waypoint on a straight rail tile (simulation/transport/stations/cmdWaypoint.js): trains order it as go-via. */
  buildRailWaypoint(x, y, opts) { return buildRailWaypoint(this.ctx, x, y, opts); }
  /** Road waypoint on a straight road tile (simulation/transport/stations/cmdWaypoint.js buildRoadWaypoint): road vehicles order it as go-via. */
  buildRoadWaypoint(x, y, opts) { return buildRoadWaypoint(this.ctx, x, y, opts); }
  /** Canal along a straight line (x0,y0)-(x1,y1) on flat land (simulation/transport/water/cmdCanal.js). */
  buildCanal(x0, y0, x1, y1, opts) { return buildCanal(this.ctx, x0, y0, x1, y1, opts); }
  /** Lock with middle tile (x,y) on a straight inclined slope (simulation/transport/water/cmdCanal.js). */
  buildLock(x, y, opts) { return buildLock(this.ctx, x, y, opts); }
  buyVehicle(depotId, spec, opts) { return vcmd.buyVehicle(this.ctx, depotId, spec, opts); }
  /** Player company colour (simulation/company/companyColour.js): one of COMPANY_COLOURS, refused when a rival uses it. */
  setCompanyColour(hex) { return setCompanyColour(this.ctx, hex); }
  setOrders(id, orders, opts) { return vcmd.setOrders(this.ctx, id, orders, opts); }
  /** Change the load/unload flags of one order: flags {load?, unload?}. */
  modifyOrder(id, index, flags, opts) { return vcmd.modifyOrder(this.ctx, id, index, flags, opts); }
  /** Jump the vehicle to order `index` (abandons the current stop; cargo stays aboard). */
  skipToOrder(id, index, opts) { return vcmd.skipToOrder(this.ctx, id, index, opts); }
  startVehicle(id, opts) { return vcmd.startVehicle(this.ctx, id, opts); }
  stopVehicle(id, opts) { return vcmd.stopVehicle(this.ctx, id, opts); }
  sendToDepot(id, opts) { return vcmd.sendToDepot(this.ctx, id, opts); }
  /** Send one vehicle for servicing: depot visit without stopping, orders continue (OpenTTD DEPOT_SERVICE). */
  sendForService(id, opts) { return vcmd.sendForService(this.ctx, id, opts); }
  /** Mass send to depot (service=false: stop in it) or for servicing (service=true); ids = vehicle ids. */
  massSendToDepot(ids, service, opts) { return vcmd.massSendToDepot(this.ctx, ids, service, opts); }
  sellVehicle(id, opts) { return vcmd.sellVehicle(this.ctx, id, opts); }
  /** Turn a train around in place and re-plan (trains only). */
  reverseVehicle(id, opts) { return vcmd.reverseVehicle(this.ctx, id, opts); }
  /** Force a train to pass the next signal without waiting (OpenTTD Ignore signal; trains only). */
  forceTrainProceed(id, opts) { return vcmd.forceTrainProceed(this.ctx, id, opts); }
  /** Turn a running road vehicle around and re-plan to its current order (road vehicles only). */
  turnRoadVehicle(id, opts) { return vcmd.turnRoadVehicle(this.ctx, id, opts); }
  /** Start (true) or stop (false) many vehicles; ids = vehicle ids. Skips those that cannot change. */
  massStartStop(ids, start, opts) { return vcmd.massStartStop(this.ctx, ids, start, opts); }
  /** Rename commands (cmdRename.js): name is validated and stored in the entity's name field. */
  renameStation(id, name, opts) { return renameStation(this.ctx, id, name, opts); }
  moveStationSign(id, x, y, opts) { return moveStationSign(this.ctx, id, x, y, opts); }
  /** Open (closed=false) or close (true) an airport station to landings (simulation/transport/air/cmdAirport.js setAirportClosed). */
  setAirportClosed(id, closed, opts) { return setAirportClosed(this.ctx, id, closed, opts); }
  renameVehicle(id, name, opts) { return renameVehicle(this.ctx, id, name, opts); }
  /** Vehicle groups (simulation/company/cmdGroup.js): create / rename / delete a group; assign vehicles. */
  createGroup(name, opts) { return gcmd.createGroup(this.ctx, name, opts); }
  renameGroup(id, name, opts) { return gcmd.renameGroup(this.ctx, id, name, opts); }
  deleteGroup(id, opts) { return gcmd.deleteGroup(this.ctx, id, opts); }
  /** Nested groups: move a group under another group, or to the top level with null (simulation/company/cmdGroup.js alterGroupParent). */
  alterGroupParent(id, parentId, opts) { return gcmd.alterGroupParent(this.ctx, id, parentId, opts); }
  /** Group livery: colour hex from COMPANY_COLOURS, or null = company colour (simulation/company/cmdGroup.js setGroupColour). */
  setGroupColour(id, colour, opts) { return gcmd.setGroupColour(this.ctx, id, colour, opts); }
  setGroupFlag(id, flag, value, opts) { return gcmd.setGroupFlag(this.ctx, id, flag, value, opts); }
  /** Per-vehicle-type colour scheme: type 'rail'|'road'|'tram'|'air'|'ship', colour '#rrggbb' or null (simulation/company/cmdGroup.js setTypeColour). */
  setTypeColour(type, colour, opts) { return gcmd.setTypeColour(this.ctx, type, colour, opts); }
  /** Per-vehicle paint (OpenLoco kPaintBrush): '#rrggbb' or null = clear; overrides group/type/company colour. */
  setVehicleColour(vehicleId, colour, opts) { return gcmd.setVehicleColour(this.ctx, vehicleId, colour, opts); }
  addVehicleToGroup(vehicleId, groupId, opts) { return gcmd.addVehicleToGroup(this.ctx, vehicleId, groupId, opts); }
  addSharedVehiclesToGroup(vehicleId, groupId, opts) { return gcmd.addSharedVehiclesToGroup(this.ctx, vehicleId, groupId, opts); }
  renameTown(id, name, opts) { return renameTown(this.ctx, id, name, opts); }
  /** Town note text (lazy town.text; blank clears). */
  setTownText(id, text, opts) { return setTownText(this.ctx, id, text, opts); }
  setIndustryText(id, text, opts) { return setIndustryText(this.ctx, id, text, opts); }
  setIndustryProduction(id, targets, opts) { return setIndustryProduction(this.ctx, id, targets, opts); }
  /** Depot rename (lazy name; blank = reset to "Depot at x,y"). */
  renameDepot(id, name, opts) { return renameDepot(this.ctx, id, name, opts); }
  /** Rename a rail/road waypoint (cmdRename.js renameWaypoint). */
  renameWaypoint(id, name, opts) { return renameWaypoint(this.ctx, id, name, opts); }
  /** Town authority action ('advertise_small'|'advertise_medium'|'advertise_large'|'statue'|'fund'); see simulation/city/townAuthority.js. */
  townAction(townId, actionId, opts) { return townAction(this.ctx, townId, actionId, opts); }
  /** OpenTTD CmdTownRating: set a company's rating in a town. */
  setTownRating(townId, companyId, rating, opts) { return setTownRating(this.ctx, townId, companyId, rating, opts); }
  /** OpenTTD CmdTownRating query: get a company's rating in a town. */
  getTownRating(townId, companyId) { return getTownRating(this.state, townId, companyId); }
  renameCompany(name, opts) { return renameCompany(this.ctx, name, opts); }
  /** Engine (model) rename, lazy state.engineNames; blank = model's own name. */
  renameEngine(modelId, name, opts) { return renameEngine(this.ctx, modelId, name, opts); }
  /** President rename, lazy company.presidentName; blank = reset. */
  renamePresident(name, opts) { return renamePresident(this.ctx, name, opts); }
  setCompanyManagerFace(faceId, opts) { return setCompanyManagerFace(this.ctx, faceId, opts); }
  /** Map signs (simulation/world/cmdSign.js): place on a tile, edit by id (empty text deletes), delete by id. */
  placeSign(x, y, text, opts) { return placeSign(this.ctx, x, y, text, opts); }
  editSign(id, text, opts) { return editSign(this.ctx, id, text, opts); }
  deleteSign(id, opts) { return deleteSign(this.ctx, id, opts); }
  moveSign(id, x, y, opts) { return moveSign(this.ctx, id, x, y, opts); }
  /** Hide/unhide an engine in the build-vehicle list (simulation/transport/vehicles/cmdEngineVisibility.js; UI list only, still buyable). */
  setEngineHidden(modelId, hidden, opts) { return setEngineHidden(this.ctx, modelId, hidden, opts); }
  /** Clone a vehicle (same model/consist, copies orders; shareOrders joins its shared order list). */
  cloneVehicle(id, opts) { return vcmd.cloneVehicle(this.ctx, id, opts); }
  /** Refit a stopped, empty vehicle in a depot to another cargo (10% of the model price). */
  refitVehicle(id, cargoId, opts) { return vcmd.refitVehicle(this.ctx, id, cargoId, opts); }
  /** Consist editor (T19): add / sell wagons of a train stopped empty in a depot. */
  addWagons(id, n, opts) { return vcmd.addWagons(this.ctx, id, n, opts); }
  removeWagons(id, n, opts) { return vcmd.removeWagons(this.ctx, id, n, opts); }
  /** Mixed consists: add a wagon of `modelId` at the end of a train (cargoId optional). */
  addWagonModel(id, modelId, opts) { return vcmd.addWagonModel(this.ctx, id, modelId, opts); }
  /** multiEngineConsists: attach one extra engine behind the lead engine (depot, empty, player-owned). */
  addEngine(id, modelId, opts) { return vcmd.addEngine(this.ctx, id, modelId, opts); }
  /** multiEngineConsists: detach one extra engine (default: the last one). */
  removeEngine(id, index, opts) { return vcmd.removeEngine(this.ctx, id, index, opts); }
  /** Mixed consists: sell the wagon at `index` (its share of the depreciated value is refunded). */
  sellWagon(id, index, opts) { return vcmd.sellWagon(this.ctx, id, index, opts); }
  /** Mixed consists: move the wagon at `index` one place (delta -1 towards the engine, +1 away). */
  moveWagon(id, index, delta, opts) { return vcmd.moveWagon(this.ctx, id, index, delta, opts); }
  /** Reorder a wagon within a train consist (OpenTTD CMD_MoveRailVehicle, simplified): move fromIndex to toIndex. */
  reorderWagon(id, fromIndex, toIndex, opts) { return vcmd.reorderWagon(this.ctx, id, fromIndex, toIndex, opts); }
  /** Leave the shared order list (keeps the current orders). */
  unshareOrders(id, opts) { return vcmd.unshareOrders(this.ctx, id, opts); }
  copyOrders(targetId, sourceId, opts) { return vcmd.copyOrders(this.ctx, targetId, sourceId, opts); }
  /** Clear the order backup for a vehicle's depot (OpenTTD). No-op if absent. */
  clearOrderBackup(vehicleId, opts) { return vcmd.clearOrderBackup(this.ctx, vehicleId, opts); }
  /** Service interval in days for one vehicle (0 = off). */
  setServiceInterval(id, days, opts) { return vcmd.setServiceInterval(this.ctx, id, days, opts); }
  /** Autoreplace rule (T18b): replace model oldModelId with newModelId in depots (null clears). */
  setAutoreplace(oldModelId, newModelId, opts) { return setAutoreplace(this.state, oldModelId, newModelId, opts); }
  /** Per-rule replace-when-old flag (opt-in; absent = replace at any age). */
  setAutoreplaceWhenOld(oldModelId, on, opts) { return setAutoreplaceWhenOld(this.state, oldModelId, on, opts); }
  /** Per-group autoreplace rule (opt-in, lazy): group rule wins over the company rule; null clears one old model. */
  setGroupAutoreplace(groupId, oldModelId, newModelId, opts) { return setGroupAutoreplace(this.state, groupId, oldModelId, newModelId, opts); }
  /** Clear one group autoreplace rule (oldModelId) or all of them (null). */
  clearGroupAutoreplace(groupId, oldModelId, opts) { return clearGroupAutoreplace(this.state, groupId, oldModelId, opts); }
  /** Per-group replace-when-old: true/false overrides the company flag, null clears back to inheritance (opt-in). */
  setGroupAutoreplaceWhenOld(groupId, oldModelId, value, opts) { return setGroupAutoreplaceWhenOld(this.state, groupId, oldModelId, value, opts); }
  /** Tri-state (inherited/value/company) for the autoreplace window's group scope. */
  autoreplaceWhenOldState(groupId, modelId) { return autoreplaceWhenOldState(this.state, groupId, modelId); }
  /** D21 per-group autorenew (groupAutorenew on): true/false overrides the company autorenew for the group, null clears. */
  setGroupAutorenew(groupId, value, opts) { return gcmd.setGroupAutorenew(this.ctx, groupId, value, opts); }
  /** Per-group keep-length (wagon removal): true/false overrides the company setting, null clears to inheritance (opt-in). */
  setGroupKeepLength(groupId, value, opts) { return setGroupKeepLength(this.state, groupId, value, opts); }
  /** Tri-state (inherited/value/company) of the keep-length flag for the autoreplace window's group scope. */
  keepLengthState(groupId) { return keepLengthState(this.state, groupId); }
  /** Mass autoreplace (r27): replace every eligible vehicle inside a depot via autorenew/autoreplace path. */
  massAutoreplace(depotId, opts) { return massAutoreplace(this.ctx, depotId, opts); }
  /** Stop mode of one order: 'non' (non-stop, default), 'all' (stop at all stations), 'via' (go via). */
  setOrderStop(id, index, stop, opts) { return vcmd.modifyOrder(this.ctx, id, index, { stop }, opts); }
  /** Train stop location of one station order: 'near' | 'middle' | 'far' (default). */
  setOrderStopAt(id, index, stopAt, opts) { return vcmd.modifyOrder(this.ctx, id, index, { stopAt }, opts); }
  /** Timetable of one order: {waitDays, travelDays} (days; 0 clears). Shared orders: all members. */
  setOrderTimetable(id, orderIndex, times, opts) { return vcmd.setOrderTimetable(this.ctx, id, orderIndex, times, opts); }
  /** Change/clear wait days, travel days and km/h speed limit of one order (index or 'all'). Shared: all members. */
  changeOrderTimes(id, index, patch, opts) { return vcmd.changeOrderTimes(this.ctx, id, index, patch, opts); }
  /** Timetable autofill on/off for one vehicle. */
  setTimetableAutofill(id, on, opts) { return vcmd.setTimetableAutofill(this.ctx, id, on, opts); }
  /** Clear a vehicle's recorded lateness. */
  resetLateness(id, opts) { return vcmd.resetLateness(this.ctx, id, opts); }
  /** Timetable start date: absolute tick (null clears). Before it the vehicle waits at its first stop. */
  setTimetableStart(id, startTick, opts) { return vcmd.setTimetableStart(this.ctx, id, startTick, opts); }
  /** Spread the start dates of the shared-order group evenly over the timetable round (needs a complete timetable). */
  spreadTimetableStart(id, opts) { return vcmd.spreadTimetableStart(this.ctx, id, opts); }
  borrow(amount, opts) { const c = companyById(this.state, opts?.owner); return c ? borrow(c, amount, this.state) : { ok: false, error: 'Unknown company' }; }
  repay(amount, opts) { const c = companyById(this.state, opts?.owner); return c ? repay(c, amount) : { ok: false, error: 'Unknown company' }; }
  /** Update a game setting through the Game command boundary (settings.js). */
  setSetting(key, value) { setSetting(this.state, key, value); return { ok: true, key, value }; }
  /** Borrow from the Republic state budget (local or hard currency; simulation/company/stateBudget.js). */
  budgetBorrow(amount, currency = 'local') { return budgetBorrowCmd(this.state, amount, currency); }
  /** Repay a Republic state budget loan (local or hard currency; simulation/company/stateBudget.js). */
  budgetRepay(amount, currency = 'local') { return budgetRepayCmd(this.state, amount, currency); }
  /** Loan autopay (OpenLoco CompanyFlags::autopayLoan, CompanyWindow loan_autopay): on = repay from cash daily (companyManager.updateDaily). Default false (companyDefaults), so the default save and hash are unchanged. */
  setLoanAutopay(on, opts) { const c = companyById(this.state, opts?.owner); if (!c) return { ok: false, error: 'Unknown company' }; c.autopayLoan = !!on; return { ok: true, cost: 0, autopayLoan: !!on }; }

  // ---- queries ----
  tile(x, y) { return getTile(this.state.map, x, y); }
  inBounds(x, y) { return inBounds(this.state.map, x, y); }
  tileInfo(x, y) { return this.inBounds(x, y) ? tileInfo(this.state, x, y, demolish(this.ctx, x, y, x, y, { dryRun: true })) : null; }
  catchmentTiles(stationId) { return catchmentTiles(this.state, findStation(this.state, stationId)); }
  stationsNear(x, y, radius) { return stationsNear(this.state, x, y, radius); }
  getVehicleSegments(v) { return getVehicleSegments(typeof v === 'object' ? v : findVehicle(this.state, v), this.state); }
  listModels(kind) { return listModels(this.state, kind); }
  acceptContract(contractId) { return acceptContractCmd(this.ctx, contractId); }
  listContracts() { return listContractsOf(this.state); }

  planAutoTunnel(x0, y0, dx, dy, opts) { return planAutoTunnelCmd(this.state, x0, y0, dx, dy, opts); }

  queueConstructionJob(spec) { return queueConstructionJobCmd(this.ctx, spec); }
  pauseConstructionJob(jobId) { return pauseConstructionJobCmd(this.ctx, jobId); }
  resumeConstructionJob(jobId) { return resumeConstructionJobCmd(this.ctx, jobId); }
  cancelConstructionJob(jobId) { return cancelConstructionJobCmd(this.ctx, jobId); }
  rushConstructionJob(jobId) { return rushConstructionJobCmd(this.ctx, jobId); }
  listConstructionJobs() { return listConstructionJobsOf(this.state); }
  constructionWorkers() { return constructionWorkersOf(this.state); }
  registerConstructionOffice(spec) { return registerConstructionOfficeCmd(this.state, spec); }
  assignMachineryToOffice(officeId, vehicleType) { return assignMachineryToOfficeCmd(this.state, officeId, vehicleType); }
  stockOfficeMaterials(officeId, resId, qty) { return stockOfficeMaterialsCmd(this.state, officeId, resId, qty); }
  listConstructionOffices() { return listConstructionOfficesOf(this.state); }
  setDistributionOfficeRules(officeId, rules, opts) { return setDistributionOfficeRulesCmd(this.state, officeId, rules, opts); }
  placeUtilityLink(kind, x0, y0, x1, y1, opts) { return placeUtilityLinkCmd(this.ctx, kind, x0, y0, x1, y1, opts); }
  removeUtilityLink(x, y, kind, opts) { return removeUtilityLinkCmd(this.ctx, x, y, kind, opts); }
  placeFactoryConduit(kind, fromId, toId, opts) { return placeFactoryConduitCmd(this.ctx, kind, fromId, toId, opts); }
  removeFactoryConduit(linkIdOrPos, opts) { return removeFactoryConduitCmd(this.ctx, linkIdOrPos, opts); }
  registerRailConstructionOffice(buildingOrId) {
    const list = Array.isArray(this.state.cityBuildings) ? this.state.cityBuildings : [];
    const callerOwner = this.state.activeCompanyId ?? null;
    let rec = null;
    if (typeof buildingOrId === 'number' || typeof buildingOrId === 'string') {
      rec = list.find((b) => b && b.id === buildingOrId) || null;
    } else if (buildingOrId && typeof buildingOrId === 'object') {
      const bid = buildingOrId.id ?? buildingOrId.buildingId;
      if (bid != null) rec = list.find((b) => b && b.id === bid) || null;
      if (!rec && typeof buildingOrId.x === 'number' && typeof buildingOrId.y === 'number') {
        rec = list.find((b) => b && (b.originX ?? b.x) === buildingOrId.x && (b.originY ?? b.y) === buildingOrId.y) || null;
      }
    }
    if (!rec) return { ok: false, error: 'Rail Construction Office building not found' };
    if ((rec.ownerId ?? null) !== callerOwner) return { ok: false, error: RIVAL_OWNED };
    return registerRailConstructionOfficeCmd(this.state, {
      x: typeof rec.originX === 'number' ? rec.originX : rec.x,
      y: typeof rec.originY === 'number' ? rec.originY : rec.y,
      w: rec.w,
      h: rec.h,
      buildingId: rec.id,
      ownerId: callerOwner,
    });
  }
  assignTracklayerToOffice(officeId, vehicleType, opts) { return assignTracklayerToOfficeCmd(this.state, officeId, vehicleType, opts); }

  _withUndo(label, coords, opts, fn) {
    if (opts && opts.dryRun) return fn();
    const snap = captureTileRegion(this.state, coords);
    const comp = this.state.company;
    const cashBefore = comp ? (comp.money ?? comp.cash ?? 0) : 0;
    const stockBefore = { ...(playerCivFaction(this.state)?.stockpile || {}) };
    const firstJobId = this.state.construction?.nextId ?? 1;
    const res = fn();
    if (res && res.ok) {
      // jobs this command queued (a grid or twin path can queue several) and the stockpile goods it used
      const jobIds = (this.state.construction?.jobs || []).filter((j) => j.id >= firstJobId).map((j) => j.id);
      let goods = res.job?.goodsPaid || res.goodsPaid || null;
      if (!goods || jobIds.length > 1) {
        const stock = playerCivFaction(this.state)?.stockpile || {};
        goods = {};
        for (const resId of Object.keys(STOCK_GOOD_NAMES)) {
          const used = (stockBefore[resId] || 0) - (stock[resId] || 0);
          if (used > 0) goods[resId] = used;
        }
        if (!Object.keys(goods).length) goods = null;
      }
      const extra = jobIds.length || goods ? { jobId: jobIds[0], jobIds, goods } : null;
      recordBuildUndo(this.state, comp, label, snap, cashBefore, extra);
    }
    return res;
  }
  /** Tiles a straight (L-shaped) line build touches: the same route buildLine uses (linePath). */
  _lineCoords(x0, y0, x1, y1) { return linePath(x0, y0, x1, y1); }
  /**
   * Snapshot coordinates for line builds that may auto-level bridge banks/abutments.
   * Pads the line bounding box by ±4 tiles whenever bridge/autoBridge/leveling is possible
   * so game.undo() restores both the bridge and every auto-leveled shoreline/bank tile.
   */
  _lineUndoCoords(x0, y0, x1, y1, opts, alwaysPad = false) {
    const pts = this._lineCoords(x0, y0, x1, y1);
    const map = this.state && this.state.map;
    if (!map || !pts.length) return pts;
    let needPad = alwaysPad || !!(opts && (opts.bridge || opts.autoBridge || opts.levelGround));
    if (!needPad && (x0 === x1 || y0 === y1)) {
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (inBounds(map, p.x, p.y) && map.tiles[p.y * map.width + p.x].terrain === 'water') {
          needPad = true;
          break;
        }
      }
    }
    if (!needPad) return pts;
    const pad = 4;
    const minX = Math.max(0, Math.min(x0, x1) - pad);
    const maxX = Math.min(map.width - 1, Math.max(x0, x1) + pad);
    const minY = Math.max(0, Math.min(y0, y1) - pad);
    const maxY = Math.min(map.height - 1, Math.max(y0, y1) + pad);
    const out = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) out.push({ x, y });
    }
    return out;
  }
  _rectCoords(cx, cy, radius) {
    const out = [];
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) out.push({ x: cx + dx, y: cy + dy });
    return out;
  }

  upgradeHighway(x0, y0, x1, y1, opts) {
    const coords = [];
    const minX = Math.min(x0, x1), maxX = Math.max(x0, x1), minY = Math.min(y0, y1), maxY = Math.max(y0, y1);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) coords.push({ x, y });
    return this._withUndo('Upgrade Highway', coords, opts, () => upgradeHighwayCmd(this.ctx, x0, y0, x1, y1, opts));
  }
  buildRoundabout(cx, cy, opts) {
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, 2), (c) => buildRoundaboutCmd(c, cx, cy, { ...opts, dryRun: false }));
    return this._withUndo('Roundabout (3x3)', this._rectCoords(cx, cy, 2), opts, () => buildRoundaboutCmd(this.ctx, cx, cy, opts));
  }
  buildInterchange(cx, cy, opts) {
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, 3), (c) => buildInterchangeCmd(c, cx, cy, { ...opts, dryRun: false }));
    return this._withUndo('Diamond Interchange (5x5)', this._rectCoords(cx, cy, 3), opts, () => buildInterchangeCmd(this.ctx, cx, cy, opts));
  }
  setIntersectionControl(x, y, mode, opts) { return setIntersectionControlCmd(this.ctx, x, y, mode, opts); }

  configureTrafficLight(x, y, opts) { return configureTrafficLightCmd(this.state, x, y, opts); }
  syncTrafficLightCorridor(x, y, opts) { return syncTrafficLightCorridorCmd(this.state, x, y, opts); }
  setKeepClear(x, y, enabled) { return setKeepClearCmd(this.state, x, y, enabled); }
  getJunctionInfo(x, y) { return getJunctionInfoOf(this.state, x, y); }
  buildRoundaboutSized(cx, cy, size = 3, opts) {
    const r = size === 5 ? 4 : 2;
    // dry run = the real prefab on a shadow state (plan + real validation/cost); the prefab takes no opts
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, r), (_c, st) => buildRoundaboutSizedCmd(st, st.company, cx, cy, size));
    return this._withUndo(`Roundabout (${size}x${size})`, this._rectCoords(cx, cy, r), opts, () => buildRoundaboutSizedCmd(this.state, this.state.company, cx, cy, size));
  }
  buildSpiralRoundabout(cx, cy, opts) {
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, 4), (_c, st) => buildSpiralRoundaboutCmd(st, st.company, cx, cy));
    return this._withUndo('Spiral Roundabout (5x5)', this._rectCoords(cx, cy, 4), opts, () => buildSpiralRoundaboutCmd(this.state, this.state.company, cx, cy));
  }
  buildCloverleafInterchange(cx, cy, opts) {
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, 4), (_c, st) => buildCloverleafInterchangeCmd(st, st.company, cx, cy));
    return this._withUndo('Cloverleaf Interchange (7x7)', this._rectCoords(cx, cy, 4), opts, () => buildCloverleafInterchangeCmd(this.state, this.state.company, cx, cy));
  }
  buildTrumpetInterchange(cx, cy, stemDir = 'S', opts) {
    if (opts && opts.dryRun) return sandboxPlan(this.state, this._rectCoords(cx, cy, 3), (_c, st) => buildTrumpetInterchangeCmd(st, st.company, cx, cy, stemDir));
    return this._withUndo('Trumpet Interchange (5x5)', this._rectCoords(cx, cy, 3), opts, () => buildTrumpetInterchangeCmd(this.state, this.state.company, cx, cy, stemDir));
  }
  /**
   * Lane drag (Road Builder Lanes mode): +1 (`delta` 1) or -1 (`delta` -1) lane on every road tile of the L route
   * x0,y0 -> x1,y1 (linePath). One undo entry per drag. `{dryRun, plan}` returns the exact tile plan for the ghost.
   */
  adjustRoadLanes(x0, y0, x1, y1, delta, opts) {
    const coords = this._lineCoords(x0, y0, x1, y1);
    if (opts && opts.dryRun && opts.plan) return sandboxPlan(this.state, coords, (_c, st) => adjustRoadLanesCmd(st, st.company, coords, delta));
    const label = delta > 0 ? 'Add Road Lanes' : 'Remove Road Lanes';
    return this._withUndo(label, coords, opts, () => adjustRoadLanesCmd(this.state, this.state.company, coords, delta, opts || {}));
  }
  addRoadLane(x, y, opts) {
    if (opts && opts.dryRun) return adjustRoadLanesCmd(this.state, this.state.company, [{ x, y }], 1, { ...opts, dryRun: true });
    return this._withUndo('Add Road Lane', [{ x, y }], opts, () => addRoadLaneCmd(this.state, this.state.company, x, y, opts || {}));
  }
  removeRoadLane(x, y, opts) {
    if (opts && opts.dryRun) return adjustRoadLanesCmd(this.state, this.state.company, [{ x, y }], -1, { ...opts, dryRun: true });
    return this._withUndo('Remove Road Lane', [{ x, y }], opts, () => removeRoadLaneCmd(this.state, this.state.company, x, y, opts || {}));
  }
  setTurnRestriction(x, y, approachDir, allowedMask, opts) { return setTurnRestrictionCmd(this.state, x, y, approachDir, allowedMask, opts || {}); }
  undoLastBuild() { return undoLastBuildCmd(this.state, this.state.company); }
  undo() { return this.undoLastBuild(); }
  getUndoHistory() { return getUndoHistoryOf(this.state); }
  computeEnvironmentMap() { return computeEnvironmentMapOf(this.state); }
  getTownEnvironmentReport(town) { return getTownEnvironmentReportOf(this.state, town); }

  validateBuildingPlacement(buildingId, cx, cy, rot = 0, opts = null) {
    return validateBuildingPlacementOf(this.state, buildingId, cx, cy, rot, opts);
  }
  placeCityBuilding(buildingId, cx, cy, rot = 0, opts = {}) {
    const spec = CITY_BUILDING_BY_ID[buildingId];
    let fp = spec ? rotatedFootprint(spec, cx, cy, rot).tiles : [{ x: cx, y: cy }];
    // levelGround: the undo area also covers the neighbours the level cascade moves (simulation/world/levelFootprint.js)
    if (opts && opts.levelGround) fp = [...fp, ...planLevelFootprint(this.state, fp).changes.map((c) => ({ x: c.x, y: c.y }))];
    return this._withUndo(`Build ${spec ? spec.name : buildingId}`, fp, opts, () =>
      placeCityBuildingCmd(this.state, this.state.company, buildingId, cx, cy, rot, opts)
    );
  }
  demolishCityBuilding(x, y) { return demolishCityBuildingCmd(this.state, this.state.company, x, y); }
  /** Buy outstanding import materials for a city construction site by building id, {x,y}, or (x,y). */
  buyImportsForSite(siteIdOrPos, maybeY) {
    const list = Array.isArray(this.state.cityBuildings) ? this.state.cityBuildings : [];
    let building = null;
    if (typeof siteIdOrPos === 'number' && typeof maybeY === 'number') {
      building = list.find((b) => b && ((b.originX === siteIdOrPos && b.originY === maybeY) || (b.x === siteIdOrPos && b.y === maybeY))) || null;
    } else if (typeof siteIdOrPos === 'number' || typeof siteIdOrPos === 'string') {
      building = list.find((b) => b && b.id === siteIdOrPos) || null;
    } else if (siteIdOrPos && typeof siteIdOrPos === 'object') {
      if (siteIdOrPos.id !== undefined) {
        building = list.find((b) => b && b.id === siteIdOrPos.id) || null;
      }
      if (!building) {
        const px = typeof siteIdOrPos.originX === 'number' ? siteIdOrPos.originX : siteIdOrPos.x;
        const py = typeof siteIdOrPos.originY === 'number' ? siteIdOrPos.originY : siteIdOrPos.y;
        if (typeof px === 'number' && typeof py === 'number') {
          building = list.find((b) => b && ((b.originX === px && b.originY === py) || (b.x === px && b.y === py))) || null;
        }
      }
      if (!building && siteIdOrPos.site) {
        building = siteIdOrPos;
      }
    }
    return buyImportsForSiteCmd(this.state, building);
  }
  paintZoneRect(x0, y0, x1, y1, zoneType) {
    const res = paintZoneRectCmd(this.state, x0, y0, x1, y1, zoneType);
    if (res && res.ok && res.painted > 0 && zoneType) this.state.hasZones = true;
    return res;
  }
  getZoneSummary() { return getZoneSummaryOf(this.state); }

  getSupplyChainSnapshot() { return getSupplyChainSnapshotOf(this.state); }
  consumeBuildingMaterials(steelNeed, concreteNeed) { return consumeBuildingMaterialsCmd(this.state, steelNeed, concreteNeed); }
  getResearchSnapshot(companyId) { return getResearchSnapshotOf(this.state, companyId); }
  /** Validate and place a Civ+RTS building, dispatching the nearest idle/selected friendly villager. */
  civBuild(typeId, x, y, opts = {}) {
    const def = CIV_BUILDING_BY_ID[typeId];
    if (!def) return { ok: false, reason: 'unknown_building' };
    if (def.isWonder && isWonderAlreadyBuilt(this.state, typeId)) {
      return { ok: false, reason: 'Wonder already claimed by a civilization' };
    }
    const factionId = opts.factionId ?? 1;
    const faction = getCivFaction(this.state, factionId);
    if (!faction) return { ok: false, reason: 'unknown_faction' };
    const reqEra = def.eraId ? CIV_ERA_BY_ID[def.eraId] : null;
    const reqEraIndex = typeof def.eraIndex === 'number' ? def.eraIndex : (reqEra ? reqEra.index : 0);
    if ((faction.eraIndex || 0) < reqEraIndex) {
      return { ok: false, reason: 'era_locked' };
    }
    const reqTech = def.techReq ?? def.requiresTech ?? def.requiredTech ?? null;
    if (reqTech && (!Array.isArray(faction.unlockedTechs) || !faction.unlockedTechs.includes(reqTech))) {
      return { ok: false, reason: 'tech_locked' };
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { ok: false, reason: 'out_of_bounds' };
    }
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bw = Math.max(1, Math.floor(Number(def.footprint?.w ?? def.w) || 1));
    const bh = Math.max(1, Math.floor(Number(def.footprint?.h ?? def.h) || 1));
    const map = this.state.map;
    if (map && Number.isInteger(map.width) && Number.isInteger(map.height)) {
      if (bx < 0 || by < 0 || bx + bw > map.width || by + bh > map.height) {
        return { ok: false, reason: 'out_of_bounds' };
      }
      if (Array.isArray(map.tiles) && map.tiles.length >= map.width * map.height) {
        if (!def.waterOnly) {
          for (let dy = 0; dy < bh; dy++) {
            for (let dx = 0; dx < bw; dx++) {
              const tile = map.tiles[(by + dy) * map.width + (bx + dx)];
              if (tile && tile.terrain === 'water') {
                return { ok: false, reason: 'invalid_terrain' };
              }
            }
          }
        }
        if (def.requiresNearWater) {
          let mapHasWater = false;
          for (let i = 0; i < map.tiles.length; i++) {
            if (map.tiles[i] && map.tiles[i].terrain === 'water') {
              mapHasWater = true;
              break;
            }
          }
          if (mapHasWater) {
            let nearWater = false;
            const minX = Math.max(0, bx - 2);
            const maxX = Math.min(map.width - 1, bx + bw + 1);
            const minY = Math.max(0, by - 2);
            const maxY = Math.min(map.height - 1, by + bh + 1);
            for (let ty = minY; ty <= maxY && !nearWater; ty++) {
              for (let tx = minX; tx <= maxX; tx++) {
                const tile = map.tiles[ty * map.width + tx];
                if (tile && tile.terrain === 'water') {
                  nearWater = true;
                  break;
                }
              }
            }
            if (!nearWater) {
              return { ok: false, reason: 'requires_near_water' };
            }
          }
        }
      }
    }
    const existingBuildings = Array.isArray(this.state.civBuildings) ? this.state.civBuildings : [];
    for (let i = 0; i < existingBuildings.length; i++) {
      const eb = existingBuildings[i];
      if (!eb || (Number(eb.hp) || 0) <= 0) continue;
      const ebw = Math.max(1, Math.floor(Number(eb.w) || 1));
      const ebh = Math.max(1, Math.floor(Number(eb.h) || 1));
      if (bx < eb.x + ebw && bx + bw > eb.x && by < eb.y + ebh && by + bh > eb.y) {
        return { ok: false, reason: 'overlap' };
      }
    }
    // U1a: villager-only building. A site needs at least one living player villager named by the player;
    // nothing is paid or placed without one, and no idle villager is grabbed automatically.
    const units0 = Array.isArray(this.state.civUnits) ? this.state.civUnits : [];
    const builderIds = Array.isArray(opts.builderIds) ? new Set(opts.builderIds) : null;
    const builders = builderIds ? units0.filter((u) => u && builderIds.has(u.id) && isPlayerVillager(u) && u.factionId === factionId) : [];
    // Campaign only: no living builder named -> refuse (nothing paid or placed). Skirmish/NPC keep the legacy nearest-villager path.
    if (!opts.dryRun && builders.length === 0 && factionId === PLAYER_FACTION_ID && campaignActive(this.state)) {
      return { ok: false, reason: 'no_builders' };
    }
    if (!canAffordCost(faction.stockpile, def.cost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }
    if (opts.dryRun) {
      return { ok: true, cost: def.cost };
    }
    spendCost(faction.stockpile, def.cost);
    clearTreesInFootprint(this.state, bx, by, bw, bh);
    const b = placeCivBuilding(this.state, { factionId, typeId, x, y, completed: false });
    if (builders.length) {
      issueUnitOrder(this.state, builders.map((u) => u.id), { type: 'build', buildingId: b.id });
      this.state.civTerritoryDirty = true;
      return { ok: true, building: b, builders: builders.length };
    }
    // Legacy non-campaign path: nearest idle (or selected) villager takes the site.
    const selectedSet = new Set(Array.isArray(this.state.civSelectedUnitIds) ? this.state.civSelectedUnitIds : []);
    let bestVillager = null;
    let bestDistSq = Infinity;
    for (let i = 0; i < units0.length; i++) {
      const u = units0[i];
      if (!u || u.factionId !== factionId || u.action === 'dead') continue;
      if (u.role !== 'villager' && u.typeId !== 'villager') continue;
      if (u.action !== 'idle' && !selectedSet.has(u.id)) continue;
      const dx = (Number(u.x) || 0) - x;
      const dy = (Number(u.y) || 0) - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) { bestDistSq = dSq; bestVillager = u; }
    }
    if (bestVillager) issueUnitOrder(this.state, [bestVillager.id], { type: 'build', buildingId: b.id });
    this.state.civTerritoryDirty = true;
    return { ok: true, building: b };
  }
  civTrain(buildingId, typeId) { return trainCivUnit(this.state, buildingId, typeId); }
  civOrder(unitIds, order) { return issueUnitOrder(this.state, unitIds, order); }
  /**
   * U1a/U1b contract: unfinished player construction jobs for siteOrders.js. Ids: siteId 'job:<id>', rawId job.id.
   * `stalled` means a builder-gated job has no present villager; progress is owned by constructionManager.
   */
  listConstructionSites() {
    const jobs = Array.isArray(this.state.construction?.jobs) ? this.state.construction.jobs : [];
    const units = Array.isArray(this.state.civUnits) ? this.state.civUnits : [];
    const out = [];
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (!isGatedJobOpen(j)) continue; // builder-gated campaign roads only: no NPC, skirmish or rail jobs
      const tiles = Array.isArray(j.tiles) ? j.tiles.map((t) => ({ x: t.x, y: t.y })) : [];
      const mid = tiles[Math.floor(tiles.length / 2)] ?? { x: j.x0, y: j.y0 };
      const assigned = units.filter((u) => u && u.targetJobId === j.id && u.action !== 'dead').map((u) => u.id);
      const present = presentJobBuilders(this.state, j).map((u) => u.id);
      out.push({
        siteId: 'job:' + j.id,
        kind: j.kind,
        rawId: j.id,
        label: j.label,
        x: mid.x,
        y: mid.y,
        w: 1,
        h: 1,
        tiles,
        completed: false,
        paused: j.status === 'paused',
        stalled: !!j.stallReason || (assigned.length > 0 && present.length === 0 && j.status === 'active'),
        reason: j.stallReason ?? (present.length === 0 ? 'no_builders' : null),
        assignedWorkerIds: assigned,
        presentWorkerIds: present,
        requiredWorkers: 1,
        progress: Number(j.progress) || 0,
      });
    }
    return out;
  }
  civResearch(techId, factionId = 1) {
    return startCivResearch(this.state, factionId, techId);
  }
  civAdvanceEra(factionId = 1, opts) {
    const blocked = campaignCivEraBlock(this.state, factionId);
    if (blocked) return blocked;
    const res = advanceCivEra(this.state, factionId, opts);
    if (res && res.ok) this.state.civTerritoryDirty = true;
    return res;
  }
  civSetRally(buildingId, rx, ry) { return setBuildingRally(this.state, buildingId, rx, ry); }
  /** Set a production building's rally point `{ x, y }` so newly trained units march there. */
  civSetRallyPoint(buildingIdOrOpts = {}, x, y) {
    if (buildingIdOrOpts && typeof buildingIdOrOpts === 'object') {
      return setBuildingRallyPoint(this.state, buildingIdOrOpts.buildingId, buildingIdOrOpts.x, buildingIdOrOpts.y);
    }
    return setBuildingRallyPoint(this.state, buildingIdOrOpts, x, y);
  }
  // UI -> sim boundary: UI, input, renderer and audio code never writes civ state itself (it may run
  // against a worker mirror later). These are local to this player: not in COMMAND_META, so never replicated.
  /**
   * Publish the player's selection. Sim-visible: `civBuild` and `civSetStance` read `civSelectedUnitIds`,
   * and both it and `unit.selected` are saved.
   * @param {number[]} unitIds living units of `factionId` (the caller filters)
   */
  civSetSelection(unitIds, factionId = 1) {
    const wanted = new Set(unitIds);
    for (const u of this.state.civUnits || []) {
      if (u) u.selected = u.factionId === factionId && u.action !== 'dead' && wanted.has(u.id);
    }
    const list = this.state.civSelectedUnitIds;
    if (Array.isArray(list)) {
      list.length = 0;
      for (const id of unitIds) list.push(id);
    }
  }
  /** Saved control group (HUD strip), `state.civRts.controlGroups[1..9]`. */
  civSetControlGroup(groupNum, unitIds) {
    const rts = (this.state.civRts ||= {});
    (rts.controlGroups ||= {})[String(groupNum)] = unitIds.slice();
  }
  /** Floating red text for an order the UI could not give. */
  civShowError(x, y, text) {
    const st = this.state;
    if (!Array.isArray(st.civFloatingEvents)) st.civFloatingEvents = [];
    st.civFloatingEvents.push({ type: 'error', x, y, text, color: '#f87171', tick: Number.isFinite(st.tick) ? st.tick : 0, ttl: 60, maxTtl: 60 });
  }
  /**
   * Sound cues newer than `afterSeq`. Moves what the sim queued in `state.civSfxQueue` into a
   * sequence-numbered log (same 20 cap), so readers only keep a cursor. Call with 0 on a new Game.
   * @returns {{ seq: number, cues: any[] }}
   */
  civReadSfx(afterSeq = 0) {
    const log = (this._civSfxLog ||= []);
    let seq = this._civSfxSeq || 0;
    const queue = this.state.civSfxQueue;
    if (Array.isArray(queue) && queue.length) {
      for (const cue of queue.splice(0, queue.length)) log.push({ seq: ++seq, cue });
      if (log.length > 20) log.splice(0, log.length - 20);
      this._civSfxSeq = seq;
    }
    return { seq, cues: log.filter((e) => e.seq > afterSeq).map((e) => e.cue) };
  }
  civPopStats(factionId = 1) { return computeFactionPopStats(this.state, factionId); }
  civSetStance(unitIdsOrOpts, stance) {
    if (unitIdsOrOpts && typeof unitIdsOrOpts === 'object' && !Array.isArray(unitIdsOrOpts)) {
      const ids = unitIdsOrOpts.unitIds ?? this.state.civSelectedUnitIds ?? [];
      return setUnitStance(this.state, ids, unitIdsOrOpts.stance);
    }
    return setUnitStance(this.state, unitIdsOrOpts, stance);
  }
  civSetFormation(unitIdsOrOpts, formation) {
    if (unitIdsOrOpts && typeof unitIdsOrOpts === 'object' && !Array.isArray(unitIdsOrOpts)) {
      const ids = unitIdsOrOpts.unitIds ?? this.state.civSelectedUnitIds ?? [];
      return setUnitFormation(this.state, ids, unitIdsOrOpts.formation);
    }
    return setUnitFormation(this.state, unitIdsOrOpts, formation);
  }
  civSetDiplomacy(factionA, factionB, nextState, opts = {}) {
    if (factionA && typeof factionA === 'object') {
      const o = factionA;
      const fa = o.factionA ?? o.factionId;
      const fb = o.factionB ?? o.targetFactionId;
      const st = o.stance ?? o.state ?? o.nextState;
      return setCivDiplomaticStance(this.state, fa, fb, st, { bypassLock: Boolean(o.bypassLock) });
    }
    if (nextState === 'ally') {
      return setCivDiplomaticStance(this.state, factionA, factionB, nextState, opts);
    }
    return setDiplomacyState(this.state, factionA, factionB, nextState, opts);
  }
  civSendTribute(fromFactionId, toFactionId, resource, amount) {
    if (fromFactionId && typeof fromFactionId === 'object') {
      const o = fromFactionId;
      return sendCivTribute(this.state, o.fromFactionId, o.toFactionId, o.resource, o.amount);
    }
    return sendCivTribute(this.state, fromFactionId, toFactionId, resource, amount);
  }
  civSpyAction(spyId, action, targetId) {
    if (spyId && typeof spyId === 'object') {
      const o = spyId;
      const resolvedTargetId =
        o.targetId ??
        (o.action === 'sabotage'
          ? (o.targetBuildingId ?? o.targetFactionId)
          : o.action === 'bribe'
            ? (o.targetUnitId ?? o.targetFactionId)
            : (o.targetFactionId ?? o.targetBuildingId ?? o.targetUnitId));
      return executeSpyAction(this.state, o.spyId, o.action, resolvedTargetId);
    }
    return executeSpyAction(this.state, spyId, action, targetId);
  }
  civToggleTradePact(factionA, factionB, active) { return toggleTradePact(this.state, factionA, factionB, active); }
  civVictoryStatus() { return evaluateCivVictory(this.state); }
  /** Spawn a 500 vs 500 combined-arms mass war scenario between Blue Coalition and Red Dominion. */
  civSpawnMassWar(opts = {}) { return createMassBattleScenario(this.state, opts); }
  /** Replace the Civ+RTS world with a 100 v 100 Battle Lab scenario (js/simulation/civ/battle/civBattleLab.js): { id, blueLeft?, blueFirst? }. */
  civSpawnBattleLab(opts = {}) { return createBattleLabScenario(this.state, typeof opts === 'string' ? { id: opts } : opts); }
  /** Embark a land unit into a nearby friendly transport ship. */
  civEmbarkUnit(unitIdOrOpts = {}, transportId) {
    if (unitIdOrOpts && typeof unitIdOrOpts === 'object') {
      return embarkUnitIntoTransport(this.state, unitIdOrOpts.unitId, unitIdOrOpts.transportId);
    }
    return embarkUnitIntoTransport(this.state, unitIdOrOpts, transportId);
  }
  /** Disembark all passengers from a transport ship onto passable land. */
  civDisembarkTransport(transportIdOrOpts = {}, x, y) {
    if (transportIdOrOpts && typeof transportIdOrOpts === 'object') {
      return disembarkTransport(this.state, transportIdOrOpts.transportId, transportIdOrOpts.x, transportIdOrOpts.y);
    }
    return disembarkTransport(this.state, transportIdOrOpts, x, y);
  }
  /** Load a tactical Civ+RTS skirmish map preset (`continental_divide`, `archipelago_straits`, `highland_crossroads`, `mass_war_arena`). */
  civLoadSkirmishPreset(opts = {}) {
    const presetId = typeof opts === 'string' ? opts : opts?.presetId;
    return applyCivSkirmishPreset(this.state, presetId);
  }
  /** Launch a strategic missile from a completed missile silo toward (x, y). */
  civLaunchMissile(siloIdOrOpts = {}, x, y) {
    if (siloIdOrOpts && typeof siloIdOrOpts === 'object') {
      return launchSiloMissile(this.state, siloIdOrOpts.siloId, siloIdOrOpts.x, siloIdOrOpts.y);
    }
    return launchSiloMissile(this.state, siloIdOrOpts, x, y);
  }
  /** Launch an air sortie from an alive aircraft carrier toward (x, y). */
  civCarrierSortie(carrierIdOrOpts = {}, x, y) {
    if (carrierIdOrOpts && typeof carrierIdOrOpts === 'object') {
      return launchCarrierSortie(this.state, carrierIdOrOpts.carrierId, carrierIdOrOpts.x, carrierIdOrOpts.y);
    }
    return launchCarrierSortie(this.state, carrierIdOrOpts, x, y);
  }
  buildSplineTrack(points, opts = {}) {
    if (!this.state.splineNet) initSplineNet(this.state);
    return buildSplineChain(this.state, points, opts);
  }
  spawnSplineTrainOrBus(spec) {
    return spawnSplineVehicle(this.state, spec);
  }
  buildUnifiedSplineRoad(points, opts = {}) {
    return buildUnifiedSplineRoad(this.state, points, opts);
  }
  buildUnifiedSplineRail(points, opts = {}) {
    return buildUnifiedSplineRail(this.state, points, opts);
  }
  spawnUnifiedTransitVehicle(spec = {}) {
    return spawnUnifiedTransitVehicle(this.state, spec);
  }
  buildUnifiedBridgeSegment(startOrOpts, end, opts = {}) {
    if (
      startOrOpts &&
      typeof startOrOpts === 'object' &&
      !Number.isFinite(startOrOpts.x) &&
      !Number.isFinite(startOrOpts.y)
    ) {
      const o = startOrOpts;
      let start = o.start;
      let finish = o.end;
      if (!start || !finish) {
        const map = this.state?.map || this.state?.grid;
        const w = Number.isInteger(map?.width) ? map.width : 64;
        const h = Number.isInteger(map?.height) ? map.height : 64;
        const midX = Math.floor(w * 0.5);
        const midY = Math.floor(h * 0.5);
        let waterX = midX;
        let waterY = midY;
        if (Array.isArray(map?.tiles) && map.tiles.length === w * h) {
          let bestDistSq = Infinity;
          for (let ty = 2; ty < h - 2; ty++) {
            for (let tx = 2; tx < w - 2; tx++) {
              const t = map.tiles[ty * w + tx];
              if (t && (t.isWater || t.terrain === 'water')) {
                const dSq = (tx - midX) * (tx - midX) + (ty - midY) * (ty - midY);
                if (dSq < bestDistSq) {
                  bestDistSq = dSq;
                  waterX = tx;
                  waterY = ty;
                }
              }
            }
          }
        }
        start = { x: Math.max(1, waterX - 4), y: waterY };
        finish = { x: Math.min(w - 2, waterX + 4), y: waterY };
      }
      return buildUnifiedBridgeSegment(this.state, start, finish, o);
    }
    return buildUnifiedBridgeSegment(this.state, startOrOpts, end, opts);
  }
  spawnUnifiedAirOrNavalCraft(craftType, factionId = 1, opts = {}) {
    return spawnUnifiedAirOrNavalCraft(this.state, craftType, factionId, opts);
  }
  getDepositStats() { return getDepositStatsOf(this.state.map); }
  selectResearch(techId) { return selectResearchCmd(this.state, techId); }
  _notifyTechProgress(techId, tech, prevAge, nextAge, companyId = null) {
    const cid = companyId ?? null;
    const resolvedTech = tech || TECH_BY_ID[techId] || null;
    this.emit('techUnlocked', { techId, tech: resolvedTech, age: nextAge, companyId: cid });
    const unlockedItems = [];
    if (resolvedTech && Array.isArray(resolvedTech.unlocksTransport)) {
      unlockedItems.push(...resolvedTech.unlocksTransport);
    }
    if (resolvedTech && Array.isArray(resolvedTech.unlocks)) {
      for (const bid of resolvedTech.unlocks) {
        const bSpec = CITY_BUILDING_BY_ID[bid];
        unlockedItems.push(bSpec ? bSpec.name : bid);
      }
    }
    const techLabel = resolvedTech ? resolvedTech.name : techId;
    const summary = unlockedItems.length
      ? `Researched ${techLabel}! Unlocked: ${unlockedItems.join(', ')}.`
      : `Researched ${techLabel}!${resolvedTech && resolvedTech.desc ? ' ' + resolvedTech.desc : ''}`;
    notify(this.ctx, summary, 'good', undefined, undefined, 'general');

    if (prevAge && nextAge && nextAge.index > prevAge.index) {
      const autoTownEvolutionUnlocked =
        getSetting(this.state, 'manualTownEvolutionUntilInfoAge') === true &&
        prevAge.index < AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX &&
        nextAge.index >= AUTO_TOWN_EVOLUTION_TECH_AGE_INDEX;
      const agePayload = autoTownEvolutionUnlocked
        ? { prevAge, age: nextAge, companyId: cid, autoTownEvolutionUnlocked: true }
        : { prevAge, age: nextAge, companyId: cid };
      this.emit('ageUp', agePayload);
      const ageNews = autoTownEvolutionUnlocked
        ? `Entered ${nextAge.name}! ${nextAge.desc} Automatic town evolution is now unlocked!`
        : `Entered ${nextAge.name}! ${nextAge.desc}`;
      notify(this.ctx, ageNews, 'good', undefined, undefined, 'general');
    }
    if (this.state.mpVictory && !this.state.mpVictory.winner) {
      this._checkMpVictory();
    }
  }
  unlockTech(techId, opts) {
    const cid = (opts && opts.owner !== undefined)
      ? (opts.owner ?? null)
      : (this.state && this.state.activeCompanyId != null ? this.state.activeCompanyId : null);
    const prevAge = getCurrentTechAge(this.state, cid);
    const res = unlockTechCmd(this.state, techId, opts, cid);
    if (res && res.ok) {
      const nextAge = getCurrentTechAge(this.state, cid);
      this._notifyTechProgress(res.techId || techId, res.tech || TECH_BY_ID[techId] || null, prevAge, nextAge, cid);
    }
    return res;
  }
  isTechUnlocked(techId, companyId) { return isTechUnlockedOf(this.state, techId, companyId); }
  getTechBonuses(companyId) { return getTechBonusesOf(this.state, companyId); }
  computeCityHappiness() { return computeCityHappinessOf(this.state); }
  /** R/C/I demand (-100..100 each, simulation/city/cityDemand.js) at the current citywide happiness. */
  getRciDemand() { return computeRciDemand(this.state, { happiness: computeCityHappinessOf(this.state).overall }); }
  getBuildingInspection(x, y) { return getBuildingInspectionOf(this.state, x, y); }
  isBuildingUnlocked(buildingId) { return isBuildingUnlockedOf(this.state, buildingId); }
  getTimeOfDay() { return getTimeOfDayOf(this.state); }
  getWeatherState() { return getWeatherStateOf(this.state); }
  getFreightBridgeStats() { return getFreightBridgeStatsOf(this.state); }
  autoSpaceLine(lineKeyOrVehicleIds, opts) { return autoSpaceLineCmd(this.state, lineKeyOrVehicleIds, opts); }
  getAllLineHeadways() { return getAllLineHeadwaysOf(this.state); }
  autoSpaceAllBunchedLines() {
    const lines = getAllLineHeadwaysOf(this.state).filter((l) => l.bunched);
    let vehiclesSpaced = 0;
    for (const l of lines) {
      const r = autoSpaceLineCmd(this.state, l.lineKey);
      if (r && r.ok && r.spaced) vehiclesSpaced += r.spaced;
    }
    return { ok: true, linesSpaced: lines.length, vehiclesSpaced };
  }
  getCityAnalyticsHistory() { return getCityAnalyticsHistoryOf(this.state); }
  recordCityAnalyticsSample(opts) { return recordCityAnalyticsSampleOf(this.state, opts); }
  triggerCityEvent(eventId, opts) { return triggerCityEventCmd(this.state, eventId, opts); }
  getActiveCityEvent() { return getActiveCityEventOf(this.state); }
  getCityEventMultipliers() { return getCityEventMultipliersOf(this.state); }

}
