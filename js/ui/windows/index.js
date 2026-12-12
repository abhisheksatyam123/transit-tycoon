/**
 * Window registry: lazily loads each window module on first open so Vite code-splits
 * UI windows out of the main bundle.
 * Each window module exports `open<Name>(app, arg)` and returns the FloatingWindow.
 */
import { logger } from '../logger.js';

/** @typedef {(app: any, arg?: any) => any} WindowOpenFn */

/** @type {Record<string, () => Promise<WindowOpenFn>>} */
const LOADERS = {
  hotkeys: () => import('./hotkeys.js').then((m) => m.openHotkeys),
  tileInfo: () => import('./tileInfo.js').then((m) => m.openTileInfo),
  station: () => import('./station.js').then((m) => m.openStation),
  town: () => import('./town.js').then((m) => m.openTown),
  fundIndustry: () => import('./fundIndustry.js').then((m) => m.openFundIndustry),
  industry: () => import('./industry.js').then((m) => m.openIndustry),
  towns: () => import('./townList.js').then((m) => m.openTownList),
  industries: () => import('./industryList.js').then((m) => m.openIndustryList),
  signs: () => import('./signList.js').then((m) => m.openSignList),
  stations: () => import('./stationList.js').then((m) => m.openStationList),
  depot: () => import('./depot.js').then((m) => m.openDepot),
  waypoint: () => import('./waypoint.js').then((m) => m.openWaypoint),
  waypoints: () => import('./waypointList.js').then((m) => m.openWaypointList),
  plantTrees: () => import('./plantTrees.js').then((m) => m.openPlantTrees),
  depots: () => import('./depotList.js').then((m) => m.openDepotList),
  buyVehicle: () => import('./buyVehicle.js').then((m) => m.openBuyVehicle),
  vehicles: () => import('./vehicleList.js').then((m) => m.openVehicleList),
  vehicle: () => import('./vehicleDetail.js').then((m) => m.openVehicleDetail),
  orders: () => import('./orders.js').then((m) => m.openOrders),
  finances: () => import('./finances.js').then((m) => m.openFinances),
  news: () => import('./news.js').then((m) => m.openNews),
  issues: () => import('./issues.js').then((m) => m.openIssues),
  newGame: () => import('./newGame.js').then((m) => m.openNewGame),
  scenarioSetup: () => import('./scenarioEditor.js').then((m) => m.openScenarioSetup),
  scenarioEditor: () => import('./scenarioEditor.js').then((m) => m.openScenarioEditor),
  help: () => import('./help.js').then((m) => m.openHelp),
  gettingStarted: () => import('./gettingStarted.js').then((m) => m.openGettingStarted),
  save: () => import('./saveLoad.js').then((m) => m.openSave),
  load: () => import('./saveLoad.js').then((m) => m.openLoad),
  hallOfFame: () => import('./hallOfFame.js').then((m) => m.openHallOfFame),
  metro: () => import('./metro.js').then((m) => m.openMetro),
  goals: () => import('./goals.js').then((m) => m.openGoals),
  settings: () => import('./settings.js').then((m) => m.openSettings),
  cheats: () => import('./cheats.js').then((m) => m.openCheats),
  subsidies: () => import('./subsidies.js').then((m) => m.openSubsidies),
  contracts: () => import('./contracts.js').then((m) => m.openContracts),
  supplyChain: () => import('./supplyChain.js').then((m) => m.openSupplyChainWindow),
  singularity: () => import('./singularity.js').then((m) => m.openSingularity),
  history10k: () => import('./history10k.js').then((m) => m.openHistory10k),
  trade: () => import('./trade.js').then((m) => m.openTrade), // R12 customs (Trade window)
  budget: () => import('./budget.js').then((m) => m.openBudget), // R13 state budget (Budget window)
  simWorkers: () => import('./simWorkers.js').then((m) => m.openSimWorkersWindow),
  nationHub: () => import('./nationHub.js').then((m) => m.openNationHub),
  nationBuildPalette: () => import('./nationBuildPalette.js').then((m) => m.openNationBuildPalette),
  lightingStudio: () => import('./lightingStudio.js').then((m) => m.openLightingStudio),
  cityAnalytics: () => import('./cityAnalytics.js').then((m) => m.openCityAnalyticsWindow),
  construction: () => import('./constructionManager.js').then((m) => m.openConstructionManager),
  roadBuilder: () => import('./roadBuilder.js').then((m) => m.openRoadBuilder),
  railBuilder: () => import('./railBuilder.js').then((m) => m.openRailBuilder),
  buildingCatalog: () => import('./buildingCatalog.js').then((m) => m.openBuildingCatalog),
  objective: () => import('./objective.js').then((m) => m.openObjective),
  storyBook: () => import('./storyBook.js').then((m) => m.openStoryBook),
  graphs: () => import('./graphs.js').then((m) => m.openGraphs),
  cargoRates: () => import('./graphs.js').then((m) => m.openCargoRates),
  map: () => import('./map.js').then((m) => m.openMap),
  autoreplace: () => import('./autoreplace.js').then((m) => m.openAutoreplace),
  companies: () => import('./companies.js').then((m) => m.openCompanies),
  companyInfrastructure: () => import('./companyInfrastructure.js').then((m) => m.openCompanyInfrastructure),
  extraViewport: () => import('./extraViewport.js').then((m) => m.openExtraViewport),
  routeWizard: () => import('./routeWizard.js').then((m) => m.openRouteWizard),
  mpLobby: () => import('./mpLobby.js').then((m) => m.openMpLobby),
  mpChat: () => import('./mpChat.js').then((m) => m.openMpChat),
  mpScoreboard: () => import('./mpScoreboard.js').then((m) => m.openMpScoreboard),
};

/** @type {Map<string, WindowOpenFn>} */
const LOADED = new Map();
/** @type {Map<string, Promise<WindowOpenFn | null>>} */
const INFLIGHT_LOAD = new Map();
/** @type {WeakMap<object, Map<string, { promise: Promise<any>, arg: any }>>} */
const PENDING_OPENS = new WeakMap();

/**
 * Build a deduplication key for concurrent opens while a window module is still loading.
 * Primitive args (e.g. entity ids for town/depot/vehicle) open independently; repeated calls
 * for the same window/id share a single in-flight open promise.
 * @param {string} name
 * @param {any} arg
 */
function pendingOpenKey(name, arg) {
  if (typeof arg === 'string' || typeof arg === 'number' || typeof arg === 'boolean') {
    return `${name}:${arg}`;
  }
  return name;
}

/**
 * Load and cache a window's open function, deduplicating concurrent dynamic imports.
 * @param {string} name
 * @returns {Promise<WindowOpenFn | null>}
 */
function loadWindow(name) {
  const cached = LOADED.get(name);
  if (cached) return Promise.resolve(cached);
  const inflight = INFLIGHT_LOAD.get(name);
  if (inflight) return inflight;
  const loader = LOADERS[name];
  if (!loader) return Promise.resolve(null);
  const p = Promise.resolve()
    .then(() => loader())
    .then((fn) => {
      INFLIGHT_LOAD.delete(name);
      if (typeof fn !== 'function') {
        throw new Error(`Window loader "${name}" did not resolve to a function`);
      }
      LOADED.set(name, fn);
      return fn;
    })
    .catch((err) => {
      INFLIGHT_LOAD.delete(name);
      if (!logger.warn('window', `Failed to load window ${name}`, err)) {
        console.warn('Failed to load window', name, err);
      }
      return null;
    });
  INFLIGHT_LOAD.set(name, p);
  return p;
}

/**
 * Open a window by name.
 * - Returns `null` synchronously for unknown window names.
 * - Returns the FloatingWindow synchronously when the window module is already cached.
 * - Otherwise lazy-loads the module, deduplicates concurrent opens of the same window,
 *   and returns a Promise resolving to the FloatingWindow (or `null` if loading fails).
 * @param {import('../app.js').App} app
 * @param {string} name
 * @param {any} [arg]
 * @returns {any}
 */
export function openWindow(app, name, arg) {
  if (!Object.prototype.hasOwnProperty.call(LOADERS, name)) {
    if (!logger.warn('window', `Unknown window ${name}`)) console.warn('Unknown window', name);
    return null;
  }
  const cached = LOADED.get(name);
  if (cached) return cached(app, arg);

  const hasAppObj = app !== null && typeof app === 'object';
  const key = pendingOpenKey(name, arg);
  let appPending = hasAppObj ? PENDING_OPENS.get(app) : null;
  if (hasAppObj && !appPending) {
    appPending = new Map();
    PENDING_OPENS.set(app, appPending);
  }
  if (appPending) {
    const existing = appPending.get(key);
    if (existing) {
      existing.arg = arg;
      return existing.promise;
    }
  }

  /** @type {{ promise: Promise<any>, arg: any }} */
  const entry = { promise: null, arg };
  entry.promise = loadWindow(name).then((fn) => {
    if (appPending && appPending.get(key) === entry) appPending.delete(key);
    if (!fn) return null;
    return fn(app, entry.arg);
  });
  if (appPending) appPending.set(key, entry);
  return entry.promise;
}

/**
 * Preload a window module into the cache without opening it.
 * @param {string} name
 * @returns {Promise<boolean>}
 */
export function preloadWindow(name) {
  if (!Object.prototype.hasOwnProperty.call(LOADERS, name)) return Promise.resolve(false);
  return loadWindow(name).then((fn) => typeof fn === 'function');
}

/**
 * Whether a window's module has already been loaded into the cache.
 * @param {string} name
 */
export function isWindowLoaded(name) {
  return LOADED.has(name);
}

/** Return all registered window names. */
export function listWindows() {
  return Object.keys(LOADERS);
}
