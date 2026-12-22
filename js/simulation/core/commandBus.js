/**
 * Deterministic multiplayer command bus and unified command metadata.
 * Pure simulation module: zero DOM access, zero Math.random.
 */

export { stateChecksum } from './save/stateChecksum.js';

/** Build a frozen command metadata record. */
const meta = (optsIndex, invalidatesIssues = false, supportsDryRun = false) =>
  Object.freeze({ optsIndex, invalidatesIssues, supportsDryRun });

/**
 * Single source of truth for serializable mutating Game commands:
 * - `optsIndex`: argument index of the `opts` object (-1 when relying on `withCompanyContext`)
 * - `invalidatesIssues`: true when a successful call marks the UI Issues diagnostics scan stale
 * - `supportsDryRun`: true when the command honors `opts.dryRun === true` without mutating game state
 */
export const COMMAND_META = Object.freeze({
  // Track, road, bridges, tunnels, signals, terraforming
  buildRail: meta(4, true, true),
  buildTunnel: meta(4, true, true),
  buildRoadTunnel: meta(4, true, true),
  buildRoadBridge: meta(4, true, true),
  buildLandBridge: meta(4, true, true),
  buildViaduct: meta(4, true, true),
  buildTram: meta(4, true, true),
  buildRoad: meta(4, true, true),
  buildRoadGrid: meta(4, true, true),
  buildRailPath: meta(1, true, true),
  buildTwinRailPath: meta(1, true, true),
  buildRoadPath: meta(1, true, true),
  placeRctPiece: meta(2, true, true),
  undoRctPiece: meta(-1, true, false),
  pasteBlueprint: meta(4, true, true),
  demolish: meta(4, true, true),
  convertRail: meta(4, true, true),
  convertRoad: meta(4, true, true),
  buildSignal: meta(2, true, true),
  buildSignalRun: meta(1, true, true),
  buildSignalSection: meta(2, true, true),
  toggleOneWay: meta(2, true, true),
  cycleSignalType: meta(2, true, true),
  flipSignal: meta(2, true, true),
  removeSignal: meta(2, true, true),
  convertSignal: meta(3, true, true),
  terraform: meta(2, false, true),
  water: meta(3, false, true),
  upgradeHighway: meta(4, true, true),
  buildRoundabout: meta(2, true, true),
  buildInterchange: meta(2, true, true),
  setIntersectionControl: meta(3, true, true),
  configureTrafficLight: meta(2, true, false),
  syncTrafficLightCorridor: meta(2, true, false),
  setKeepClear: meta(-1, true, false),
  buildRoundaboutSized: meta(3, true, true),
  buildSpiralRoundabout: meta(2, true, true),
  buildCloverleafInterchange: meta(2, true, true),
  buildTrumpetInterchange: meta(3, true, true),
  adjustRoadLanes: meta(5, true, true),
  addRoadLane: meta(2, true, true),
  removeRoadLane: meta(2, true, true),
  setTurnRestriction: meta(-1, true, false),
  undoLastBuild: meta(-1, true, false),
  undo: meta(-1, true, false),

  // Stations, depots, ports, canals, objects, towns, signs
  foundTown: meta(2, true, true),
  fundIndustry: meta(3, true, true),
  buildHQ: meta(2, true, true),
  buildObject: meta(3, true, true),
  buildRailStation: meta(4, true, true),
  buildRoadStop: meta(3, true, true),
  buildDepot: meta(4, true, true),
  buildAirport: meta(2, true, true),
  buildDock: meta(2, true, true),
  buildShipDepot: meta(2, true, true),
  buildBuoy: meta(2, true, true),
  buildRailWaypoint: meta(2, true, true),
  buildRoadWaypoint: meta(2, true, true),
  buildCanal: meta(4, true, true),
  buildLock: meta(2, true, true),
  moveStationSign: meta(3, true, true),
  setAirportClosed: meta(2, true, true),
  townAction: meta(2, false, true),
  setTownRating: meta(3, false, false),
  setIndustryProduction: meta(2, true, false),
  placeSign: meta(3, false, true),
  editSign: meta(2, false, true),
  deleteSign: meta(1, false, true),
  moveSign: meta(3, true, true),

  // Vehicles, orders, consists, timetables, groups
  buyVehicle: meta(2, true, true),
  setOrders: meta(2, true, true),
  modifyOrder: meta(3, true, true),
  skipToOrder: meta(2, true, true),
  startVehicle: meta(1, true, true),
  stopVehicle: meta(1, true, true),
  sendToDepot: meta(1, true, true),
  sendForService: meta(1, true, true),
  massSendToDepot: meta(2, true, true),
  sellVehicle: meta(1, true, true),
  reverseVehicle: meta(1, true, true),
  forceTrainProceed: meta(1, true, true),
  turnRoadVehicle: meta(1, true, true),
  massStartStop: meta(2, true, true),
  cloneVehicle: meta(1, true, true),
  refitVehicle: meta(2, true, true),
  addWagons: meta(2, true, true),
  removeWagons: meta(2, true, true),
  addWagonModel: meta(2, true, true),
  addEngine: meta(2, true, true),
  removeEngine: meta(2, true, true),
  sellWagon: meta(2, true, true),
  moveWagon: meta(3, true, true),
  reorderWagon: meta(3, true, true),
  unshareOrders: meta(1, true, true),
  copyOrders: meta(2, true, true),
  clearOrderBackup: meta(1, true, true),
  setServiceInterval: meta(2, true, true),
  setAutoreplace: meta(2, true, true),
  setAutoreplaceWhenOld: meta(2, true, true),
  setGroupAutoreplace: meta(3, true, true),
  clearGroupAutoreplace: meta(2, true, true),
  setGroupAutoreplaceWhenOld: meta(3, true, true),
  setGroupAutorenew: meta(2, true, true),
  setGroupKeepLength: meta(2, true, true),
  massAutoreplace: meta(1, true, true),
  setOrderStop: meta(3, true, true),
  setOrderStopAt: meta(3, true, true),
  setOrderTimetable: meta(3, true, true),
  changeOrderTimes: meta(3, true, true),
  setTimetableAutofill: meta(2, true, true),
  resetLateness: meta(1, true, true),
  setTimetableStart: meta(2, true, true),
  spreadTimetableStart: meta(1, true, true),
  createGroup: meta(1, true, true),
  renameGroup: meta(2, true, true),
  deleteGroup: meta(1, true, true),
  alterGroupParent: meta(2, true, true),
  setGroupColour: meta(2, true, true),
  setGroupFlag: meta(3, true, true),
  setTypeColour: meta(2, true, true),
  setVehicleColour: meta(2, true, true),
  addVehicleToGroup: meta(2, true, true),
  addSharedVehiclesToGroup: meta(2, true, true),
  autoSpaceLine: meta(1, true, false),
  autoSpaceAllBunchedLines: meta(-1, true, false),

  // Renames, company & finance
  renameStation: meta(2, true, true),
  renameVehicle: meta(2, true, true),
  renameTown: meta(2, false, true),
  setTownText: meta(2, false, true),
  setIndustryText: meta(2, false, true),
  renameDepot: meta(2, true, true),
  renameWaypoint: meta(2, true, true),
  renameCompany: meta(1, true, true),
  renameEngine: meta(2, true, true),
  renamePresident: meta(1, true, true),
  setCompanyManagerFace: meta(1, true, true),
  setCompanyColour: meta(-1, false, false),
  setEngineHidden: meta(2, false, true),
  borrow: meta(1, false, false),
  repay: meta(1, false, false),
  budgetBorrow: meta(-1, false, false),
  budgetRepay: meta(-1, false, false),
  setSetting: meta(-1, false, false),
  setLoanAutopay: meta(1, true, false),
  answerEnginePreview: meta(-1, false, false),
  acceptTakeover: meta(-1, false, false),
  tradeShare: meta(-1, false, false),
  acceptContract: meta(-1, false, false),

  // City and Republic modes
  placeCityBuilding: meta(4, false, true),
  demolishCityBuilding: meta(-1, false, false),
  buyImportsForSite: meta(-1, false, false),
  triggerCityEvent: meta(1, false, false),
  paintZoneRect: meta(-1, false, false),
  selectResearch: meta(-1, false, false),
  unlockTech: meta(1, false, false),
  civSpawnMassWar: meta(-1, false, false),
  civSpawnBattleLab: meta(-1, false, false),
  civEmbarkUnit: meta(-1, false, false),
  civDisembarkTransport: meta(-1, false, false),
  civLoadSkirmishPreset: meta(-1, false, false),
  civLaunchMissile: meta(-1, false, false),
  civCarrierSortie: meta(-1, false, false),
  civBuild: meta(3, false, true),
  civTrain: meta(-1, false, false),
  civOrder: meta(-1, false, false),
  civResearch: meta(-1, false, false),
  civAdvanceEra: meta(-1, false, false),
  civSetRally: meta(-1, false, false),
  civSetRallyPoint: meta(-1, false, false),
  civSetStance: meta(-1, false, false),
  civSetFormation: meta(-1, false, false),
  civSetDiplomacy: meta(-1, false, false),
  civSendTribute: meta(-1, false, false),
  civSpyAction: meta(-1, false, false),
  civToggleTradePact: meta(-1, false, false),
  buildSplineTrack: meta(1, true, false),
  spawnSplineTrainOrBus: meta(-1, true, false),
  buildUnifiedSplineRoad: meta(1, true, false),
  buildUnifiedSplineRail: meta(1, true, false),
  spawnUnifiedTransitVehicle: meta(-1, true, false),
  buildUnifiedBridgeSegment: meta(2, true, false),
  spawnUnifiedAirOrNavalCraft: meta(2, true, false),
  queueConstructionJob: meta(-1, false, false),
  pauseConstructionJob: meta(-1, false, false),
  resumeConstructionJob: meta(-1, false, false),
  cancelConstructionJob: meta(-1, false, false),
  rushConstructionJob: meta(-1, false, false),
  registerConstructionOffice: meta(-1, false, false),
  assignMachineryToOffice: meta(-1, false, false),
  setDistributionOfficeRules: meta(2, false, false),
  placeUtilityLink: meta(5, false, false),
  removeUtilityLink: meta(3, false, false),
  placeFactoryConduit: meta(3, false, false),
  removeFactoryConduit: meta(1, false, false),
  registerRailConstructionOffice: meta(-1, false, false),
  assignTracklayerToOffice: meta(2, false, false),
});

/**
 * Allowlist of serializable mutating Game methods and the argument index of their `opts` object
 * (or -1 when the method does not take an `opts` object and relies on `withCompanyContext`).
 * Derived from `COMMAND_META` for backwards compatibility.
 */
export const COMMAND_OPTS_INDEX = Object.freeze(
  Object.fromEntries(Object.entries(COMMAND_META).map(([k, v]) => [k, v.optsIndex])),
);

export const COMMAND_ALLOWLIST = new Set(Object.keys(COMMAND_META));

/** Frozen list of command names whose successful execution marks the UI Issues scan stale. */
export const ISSUE_INVALIDATING_COMMANDS = Object.freeze(
  Object.keys(COMMAND_META).filter((k) => COMMAND_META[k].invalidatesIssues),
);

/**
 * True when command `name` is registered with `invalidatesIssues: true`.
 * @param {string} name
 * @returns {boolean}
 */
export function commandInvalidatesIssues(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(COMMAND_META, name) && COMMAND_META[name].invalidatesIssues;
}

/**
 * Frozen Set of command names verified to honor `opts.dryRun === true` without mutating game state.
 * Derived from `COMMAND_META` as the single source of truth.
 */
export const DRY_RUN_SUPPORTED_COMMANDS = Object.freeze(
  new Set(Object.keys(COMMAND_META).filter((k) => COMMAND_META[k].supportsDryRun)),
);

/**
 * True when command `name` is registered with `supportsDryRun: true`.
 * @param {string} name
 * @returns {boolean}
 */
export function supportsDryRun(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(COMMAND_META, name) && COMMAND_META[name].supportsDryRun;
}

/** Commands restricted to the host player (companyId === null) in competitive multiplayer. */
export const HOST_ONLY_COMMANDS = new Set([
  'setSetting',
  'civSpawnMassWar',
  'civSpawnBattleLab',
  'civLoadSkirmishPreset',
  'triggerCityEvent',
]);

/**
 * Temporarily scope `state.activeCompanyId` and `state.company` to `companyId`
 * so both owner-aware commands and legacy commands reading `state.company` directly
 * operate on the intended company, then restore cleanly in `finally`.
 *
 * @template T
 * @param {object} state
 * @param {number|null|undefined} companyId null/undefined = primary player company
 * @param {(company: object) => T} fn
 * @returns {T | { ok: false, error: string }}
 */
export function withCompanyContext(state, companyId, fn, peerId = undefined) {
  const targetId = companyId ?? null;
  const hadActive = Object.prototype.hasOwnProperty.call(state, 'activeCompanyId');
  const prevActive = state.activeCompanyId;
  const prevCompany = state.company;
  const hadHost = Object.prototype.hasOwnProperty.call(state, '_hostCompany');
  const prevHost = state._hostCompany;
  const hadPeer = Object.prototype.hasOwnProperty.call(state, '_activePeerId');
  const prevPeer = state._activePeerId;

  let targetCompany = prevCompany;
  if (targetId !== null) {
    targetCompany = (state.rivals || []).find((r) => r.id === targetId) || null;
    if (!targetCompany) return { ok: false, error: `Unknown company: ${targetId}` };
  }

  try {
    if (targetId !== null) {
      if (!hadHost) state._hostCompany = prevCompany;
      state.activeCompanyId = targetId;
      state.company = targetCompany;
    } else if (hadActive) {
      delete state.activeCompanyId;
    }
    if (peerId !== undefined) {
      state._activePeerId = peerId ?? null;
    }
    return fn(targetCompany);
  } finally {
    state.company = prevCompany;
    if (hadActive) state.activeCompanyId = prevActive;
    else delete state.activeCompanyId;
    if (hadHost) state._hostCompany = prevHost;
    else delete state._hostCompany;
    if (hadPeer) state._activePeerId = prevPeer;
    else delete state._activePeerId;
  }
}

/** Option flags only simulation code may set; never accepted from a command caller. */
const TRUSTED_FLAGS = ['free', 'instant', 'prepaid', 'ignoreTechGate'];

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Copy of an argument without trusted flags, including in a nested `opts`. Symbol flags are dropped too. */
function stripTrusted(arg) {
  if (!isPlainObject(arg)) return arg;
  const out = {};
  for (const key of Object.keys(arg)) {
    if (!TRUSTED_FLAGS.includes(key)) out[key] = key === 'opts' ? stripTrusted(arg[key]) : arg[key];
  }
  return out;
}

/**
 * Execute an allowlisted command on `game` under optional `meta.companyId` scope.
 * Injects `opts.owner = companyId` into the command's opts argument when supported.
 *
 * @param {any} game
 * @param {string} cmd
 * @param {any[]} [args]
 * @param {{ companyId?: number|null, peerId?: string, seq?: number }} [meta]
 */
export function executeCommand(game, cmd, args = [], meta = {}) {
  if (typeof cmd !== 'string' || !COMMAND_ALLOWLIST.has(cmd)) {
    return { ok: false, error: `Disallowed command: ${String(cmd)}` };
  }
  const method = game && game[cmd];
  if (typeof method !== 'function') {
    return { ok: false, error: `Unknown command: ${cmd}` };
  }

  const companyId = meta && meta.companyId !== undefined ? meta.companyId : null;
  if (HOST_ONLY_COMMANDS.has(cmd) && companyId !== null) {
    return { ok: false, error: `Host-only command: ${cmd}` };
  }

  const callArgs = Array.isArray(args) ? [...args] : [];
  const optsIdx = COMMAND_OPTS_INDEX[cmd];

  // Strip internal flags from every object argument (and its `opts`), wherever a command takes its options.
  for (let i = 0; i < callArgs.length; i++) callArgs[i] = stripTrusted(callArgs[i]);
  if (cmd === 'queueConstructionJob' && isPlainObject(callArgs[0])) {
    const spec = { ...callArgs[0] };
    delete spec.materials; // the job's material bill is the simulation's to decide
    if (companyId !== null) spec.opts = { ...(spec.opts || {}), owner: companyId };
    callArgs[0] = spec;
  }
  if (cmd === 'registerConstructionOffice' && isPlainObject(callArgs[0])) {
    const spec = { ...callArgs[0] };
    delete spec.vehicles; // granted free by registration; machinery is bought with assignMachineryToOffice
    delete spec.materialStock;
    callArgs[0] = spec;
  }

  if (companyId !== null && optsIdx >= 0) {
    while (callArgs.length <= optsIdx) callArgs.push(undefined);
    const existing = callArgs[optsIdx];
    callArgs[optsIdx] = existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...existing, owner: companyId }
      : { owner: companyId };
  }

  const peerId = meta && meta.peerId !== undefined ? meta.peerId : null;
  return withCompanyContext(game.state, companyId, () => method.apply(game, callArgs), peerId);
}
