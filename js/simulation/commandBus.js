/**
 * Deterministic multiplayer command bus and 32-bit state checksum.
 * Pure simulation module: zero DOM access, zero Math.random.
 */

/**
 * Allowlist of serializable mutating Game methods and the argument index of their `opts` object
 * (or -1 when the method does not take an `opts` object and relies on `withCompanyContext`).
 */
export const COMMAND_OPTS_INDEX = Object.freeze({
  // Track, road, bridges, tunnels, signals, terraforming
  buildRail: 4,
  buildTunnel: 4,
  buildRoadTunnel: 4,
  buildRoadBridge: 4,
  buildLandBridge: 4,
  buildViaduct: 4,
  buildTram: 4,
  buildRoad: 4,
  buildRoadGrid: 4,
  buildRailPath: 1,
  buildTwinRailPath: 1,
  buildRoadPath: 1,
  placeRctPiece: 2,
  undoRctPiece: -1,
  pasteBlueprint: 4,
  demolish: 4,
  convertRail: 4,
  convertRoad: 4,
  buildSignal: 2,
  buildSignalRun: 1,
  buildSignalSection: 2,
  toggleOneWay: 2,
  cycleSignalType: 2,
  flipSignal: 2,
  removeSignal: 2,
  convertSignal: 3,
  terraform: 2,
  water: 3,
  upgradeHighway: 4,
  buildRoundabout: 2,
  buildInterchange: 2,
  setIntersectionControl: 3,
  configureTrafficLight: 2,
  syncTrafficLightCorridor: 2,
  setKeepClear: -1,
  buildRoundaboutSized: 3,
  buildSpiralRoundabout: 2,
  buildCloverleafInterchange: 2,
  buildTrumpetInterchange: 3,
  adjustRoadLanes: 5,
  addRoadLane: 2,
  removeRoadLane: 2,
  setTurnRestriction: -1,
  undoLastBuild: -1,
  undo: -1,

  // Stations, depots, ports, canals, objects, towns, signs
  foundTown: 2,
  fundIndustry: 3,
  buildHQ: 2,
  buildObject: 3,
  buildRailStation: 4,
  buildRoadStop: 3,
  buildDepot: 4,
  buildAirport: 2,
  buildDock: 2,
  buildShipDepot: 2,
  buildBuoy: 2,
  buildRailWaypoint: 2,
  buildRoadWaypoint: 2,
  buildCanal: 4,
  buildLock: 2,
  moveStationSign: 3,
  setAirportClosed: 2,
  townAction: 2,
  setTownRating: 3,
  expandTown: -1,
  deleteTown: -1,
  demolishIndustry: -1,
  setIndustryProduction: 2,
  placeSign: 3,
  editSign: 2,
  deleteSign: 1,
  moveSign: 3,

  // Vehicles, orders, consists, timetables, groups
  buyVehicle: 2,
  setOrders: 2,
  modifyOrder: 3,
  skipToOrder: 2,
  startVehicle: 1,
  stopVehicle: 1,
  sendToDepot: 1,
  sendForService: 1,
  massSendToDepot: 2,
  sellVehicle: 1,
  reverseVehicle: 1,
  forceTrainProceed: 1,
  turnRoadVehicle: 1,
  massStartStop: 2,
  cloneVehicle: 1,
  refitVehicle: 2,
  addWagons: 2,
  removeWagons: 2,
  addWagonModel: 2,
  addEngine: 2,
  removeEngine: 2,
  sellWagon: 2,
  moveWagon: 3,
  reorderWagon: 3,
  unshareOrders: 1,
  copyOrders: 2,
  clearOrderBackup: 1,
  setServiceInterval: 2,
  setAutoreplace: 2,
  setAutoreplaceWhenOld: 2,
  setGroupAutoreplace: 3,
  clearGroupAutoreplace: 2,
  setGroupAutoreplaceWhenOld: 3,
  setGroupAutorenew: 2,
  setGroupKeepLength: 2,
  massAutoreplace: 1,
  setOrderStop: 3,
  setOrderStopAt: 3,
  setOrderTimetable: 3,
  changeOrderTimes: 3,
  setTimetableAutofill: 2,
  resetLateness: 1,
  setTimetableStart: 2,
  spreadTimetableStart: 1,
  createGroup: 1,
  renameGroup: 2,
  deleteGroup: 1,
  alterGroupParent: 2,
  setGroupColour: 2,
  setGroupFlag: 3,
  setTypeColour: 2,
  setVehicleColour: 2,
  addVehicleToGroup: 2,
  addSharedVehiclesToGroup: 2,
  autoSpaceLine: 1,
  autoSpaceAllBunchedLines: -1,

  // Renames, company & finance
  renameStation: 2,
  renameVehicle: 2,
  renameTown: 2,
  setTownText: 2,
  setIndustryText: 2,
  renameDepot: 2,
  renameWaypoint: 2,
  renameCompany: 1,
  renameEngine: 2,
  renamePresident: 1,
  setCompanyManagerFace: 1,
  setCompanyColour: -1,
  setEngineHidden: 2,
  borrow: 1,
  repay: 1,
  budgetBorrow: -1,
  budgetRepay: -1,
  setSetting: -1,
  setLoanAutopay: 1,
  answerEnginePreview: -1,
  acceptTakeover: -1,
  tradeShare: -1,
  acceptContract: -1,

  // City, Republic, and Nation modes
  placeCityBuilding: 4,
  demolishCityBuilding: -1,
  buyImportsForSite: -1,
  triggerCityEvent: 1,
  paintZoneRect: -1,
  selectResearch: -1,
  unlockTech: 1,
  startNationMode: -1,
  startNationResearch: -1,
  startNationConstruction: 3,
  deliverNationMaterials: -1,
  queueConstructionJob: -1,
  pauseConstructionJob: -1,
  resumeConstructionJob: -1,
  cancelConstructionJob: -1,
  rushConstructionJob: -1,
  registerConstructionOffice: -1,
  assignMachineryToOffice: -1,
  setDistributionOfficeRules: 2,
  placeUtilityLink: 5,
  removeUtilityLink: 3,
  placeFactoryConduit: 3,
  removeFactoryConduit: 1,
  registerRailConstructionOffice: -1,
  assignTracklayerToOffice: 2,
});

export const COMMAND_ALLOWLIST = new Set(Object.keys(COMMAND_OPTS_INDEX));

/** Commands restricted to the host player (companyId === null) in competitive multiplayer. */
export const HOST_ONLY_COMMANDS = new Set([
  'setSetting',
  'startNationMode',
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

  if (optsIdx >= 0 && callArgs.length > optsIdx && callArgs[optsIdx] && typeof callArgs[optsIdx] === 'object' && !Array.isArray(callArgs[optsIdx])) {
    const sanitized = { ...callArgs[optsIdx] };
    delete sanitized.free;
    delete sanitized.instant;
    callArgs[optsIdx] = sanitized;
  }
  if (cmd === 'queueConstructionJob' && callArgs[0] && typeof callArgs[0] === 'object' && !Array.isArray(callArgs[0])) {
    const spec = { ...callArgs[0] };
    if (spec.opts && typeof spec.opts === 'object' && !Array.isArray(spec.opts)) {
      const sanitizedOpts = { ...spec.opts };
      delete sanitizedOpts.free;
      delete sanitizedOpts.instant;
      spec.opts = sanitizedOpts;
    }
    delete spec.free;
    delete spec.instant;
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

/** Mix a 32-bit integer into an FNV-1a accumulator. */
function mixInt(h, v) {
  let x = (v | 0) >>> 0;
  h = Math.imul(h ^ (x & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 8) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 16) & 0xff), 16777619);
  h = Math.imul(h ^ ((x >>> 24) & 0xff), 16777619);
  return h >>> 0;
}

/** Mix a UTF-16 string into an FNV-1a accumulator. */
function mixStr(h, s) {
  if (!s) return mixInt(h, 0);
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ (s.charCodeAt(i) & 0xff), 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic 32-bit FNV-1a checksum of core simulation state (for multiplayer desync detection).
 * Pure integer math, zero allocation, fast enough to run on tick_sync intervals.
 * @param {object} state
 * @returns {number} unsigned 32-bit integer
 */
export function stateChecksum(state) {
  let h = 2166136261 >>> 0;
  if (!state || typeof state !== 'object') return h;

  h = mixInt(h, state.tick || 0);
  h = mixInt(h, state.dayCounter || 0);
  h = mixInt(h, state.rngState || 0);
  h = mixInt(h, state.nextId || 0);

  if (state.date) {
    h = mixInt(h, state.date.year || 0);
    h = mixInt(h, state.date.month || 0);
    h = mixInt(h, state.date.day || 0);
  }

  if (state.company) {
    h = mixInt(h, Math.round(state.company.money || 0));
    h = mixInt(h, Math.round(state.company.loan || 0));
  }

  const rivals = state.rivals || [];
  h = mixInt(h, rivals.length);
  for (let i = 0; i < rivals.length; i++) {
    const r = rivals[i];
    h = mixInt(h, r.id || 0);
    h = mixInt(h, Math.round(r.money || 0));
    h = mixInt(h, Math.round(r.loan || 0));
    h = mixInt(h, r.isHuman ? 1 : 0);
    h = mixInt(h, r.bankrupt ? 1 : 0);
    h = mixInt(h, Math.round(r.hardCurrency || 0));
    h = mixInt(h, Math.round(r.hardDebt || 0));
    h = mixInt(h, r.playerShares | 0);
    if (r.sharesByOwner && typeof r.sharesByOwner === 'object') {
      const sKeys = Object.keys(r.sharesByOwner).sort();
      h = mixInt(h, sKeys.length);
      for (let j = 0; j < sKeys.length; j++) {
        h = mixStr(h, sKeys[j]);
        h = mixInt(h, r.sharesByOwner[sKeys[j]] | 0);
      }
    }
    if (r.research) {
      const rUnlocked = r.research.unlocked || [];
      h = mixInt(h, rUnlocked.length);
      for (let j = 0; j < rUnlocked.length; j++) {
        h = mixStr(h, rUnlocked[j] || '');
      }
      h = mixInt(h, Math.round((r.research.points || 0) * 100));
      h = mixStr(h, r.research.activeTechId || '');
    }
  }

  const vehicles = state.vehicles || [];
  h = mixInt(h, vehicles.length);
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    h = mixInt(h, v.id || 0);
    h = mixInt(h, v.ownerId || 0);
    h = mixInt(h, Math.round((v.x || 0) * 100));
    h = mixInt(h, Math.round((v.y || 0) * 100));
    h = mixInt(h, Math.round((v.speed || 0) * 100));
    h = mixInt(h, v.orderIndex || 0);
    h = mixStr(h, v.state || '');
    h = mixStr(h, v.modelId || '');
  }

  const stations = state.stations || [];
  h = mixInt(h, stations.length);
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    h = mixInt(h, st.id || 0);
    h = mixInt(h, st.ownerId || 0);
    h = mixInt(h, Array.isArray(st.tiles) ? st.tiles.length : 0);
  }

  const depots = state.depots || [];
  h = mixInt(h, depots.length);
  for (let i = 0; i < depots.length; i++) {
    const d = depots[i];
    h = mixInt(h, d.id || 0);
    h = mixInt(h, d.ownerId || 0);
    h = mixInt(h, d.x || 0);
    h = mixInt(h, d.y || 0);
  }

  const towns = state.towns || [];
  h = mixInt(h, towns.length);
  for (let i = 0; i < towns.length; i++) {
    h = mixInt(h, towns[i].population || 0);
  }

  const cityBuildings = state.cityBuildings || [];
  h = mixInt(h, cityBuildings.length);
  for (let i = 0; i < cityBuildings.length; i++) {
    const b = cityBuildings[i];
    h = mixInt(h, b.originX ?? b.x ?? 0);
    h = mixInt(h, b.originY ?? b.y ?? 0);
    h = mixInt(h, b.stage || 0);
    h = mixInt(h, Math.round((b.progress || 0) * 100));
    h = mixStr(h, b.buildingId || '');
    h = mixInt(h, b.ownerId ?? 0);
    if (b.distRules && typeof b.distRules === 'object') {
      const dr = b.distRules;
      const srcs = Array.isArray(dr.sources) ? dr.sources : [];
      h = mixInt(h, srcs.length);
      for (let j = 0; j < srcs.length; j++) h = mixInt(h, srcs[j] || 0);
      const snks = Array.isArray(dr.sinks) ? dr.sinks : [];
      h = mixInt(h, snks.length);
      for (let j = 0; j < snks.length; j++) h = mixInt(h, snks[j] || 0);
      const cf = Array.isArray(dr.cargoFilter) ? dr.cargoFilter : [];
      h = mixInt(h, cf.length);
      for (let j = 0; j < cf.length; j++) h = mixStr(h, cf[j] || '');
      h = mixInt(h, Math.round((dr.sourceMinRatio ?? 0) * 1000));
      h = mixInt(h, Math.round((dr.sinkMaxRatio ?? 1) * 1000));
    }
  }

  if (state.research) {
    const unlocked = state.research.unlocked || [];
    h = mixInt(h, unlocked.length);
    for (let i = 0; i < unlocked.length; i++) {
      h = mixStr(h, unlocked[i] || '');
    }
    h = mixInt(h, Math.round((state.research.points || 0) * 100));
    h = mixStr(h, state.research.activeTechId || '');
  }

  if (state.mpVictory) {
    h = mixStr(h, state.mpVictory.mode || '');
    h = mixInt(h, state.mpVictory.target || 0);
    const w = state.mpVictory.winner;
    h = mixInt(h, w ? 1 : 0);
    if (w) {
      h = mixInt(h, w.companyId == null ? -1 : w.companyId);
      h = mixStr(h, w.reason || w.mode || '');
      h = mixInt(h, w.tick || 0);
    }
  }

  const offices = state.construction && Array.isArray(state.construction.offices)
    ? state.construction.offices
    : null;
  if (offices) {
    h = mixInt(h, offices.length);
    for (let i = 0; i < offices.length; i++) {
      const o = offices[i];
      if (!o) continue;
      h = mixInt(h, o.id || 0);
      h = mixInt(h, o.ownerId == null ? -1 : o.ownerId);
      h = mixInt(h, o.x || 0);
      h = mixInt(h, o.y || 0);
      h = mixInt(h, o.workersAvailable || 0);
      const ovs = Array.isArray(o.vehicles) ? o.vehicles : [];
      h = mixInt(h, ovs.length);
      for (let j = 0; j < ovs.length; j++) {
        h = mixInt(h, ovs[j]?.id || 0);
        h = mixStr(h, ovs[j]?.vehicleType || '');
      }
    }
  }

  const dispatchTrips = state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)
    ? state.dispatchTrips.trips
    : null;
  if (dispatchTrips) {
    h = mixInt(h, dispatchTrips.length);
    for (let i = 0; i < dispatchTrips.length; i++) {
      const t = dispatchTrips[i];
      if (!t) continue;
      h = mixInt(h, t.id || 0);
      h = mixStr(h, t.domain || '');
      h = mixInt(h, t.officeId || 0);
      h = mixStr(h, t.phase || t.status || '');
      h = mixInt(h, Math.round((t.x || 0) * 100));
      h = mixInt(h, Math.round((t.y || 0) * 100));
      h = mixStr(h, t.resId || '');
      h = mixInt(h, Math.round((t.qty || 0) * 100));
    }
  }

  const techTrips = state.technicalServices && Array.isArray(state.technicalServices.trips)
    ? state.technicalServices.trips
    : null;
  if (techTrips) {
    h = mixInt(h, techTrips.length);
    for (let i = 0; i < techTrips.length; i++) {
      const t = techTrips[i];
      if (!t) continue;
      h = mixInt(h, t.id || 0);
      h = mixStr(h, t.service || t.kind || '');
      h = mixInt(h, t.officeId || 0);
      h = mixInt(h, t.targetId || 0);
      h = mixStr(h, t.phase || t.status || '');
      h = mixInt(h, Math.round((t.x || 0) * 100));
      h = mixInt(h, Math.round((t.y || 0) * 100));
    }
  }

  const railOffices = state.construction && Array.isArray(state.construction.railOffices)
    ? state.construction.railOffices
    : null;
  if (railOffices) {
    h = mixInt(h, railOffices.length);
    for (let i = 0; i < railOffices.length; i++) {
      const o = railOffices[i];
      if (!o) continue;
      h = mixInt(h, o.id || 0);
      h = mixInt(h, o.buildingId == null ? -1 : (typeof o.buildingId === 'number' ? o.buildingId : 0));
      h = mixInt(h, o.ownerId == null ? -1 : o.ownerId);
      h = mixInt(h, o.x || 0);
      h = mixInt(h, o.y || 0);
      h = mixInt(h, o.dispatchedCount || 0);
    }
  }

  const tracklayers = state.construction && Array.isArray(state.construction.tracklayers)
    ? state.construction.tracklayers
    : null;
  if (tracklayers) {
    h = mixInt(h, tracklayers.length);
    for (let i = 0; i < tracklayers.length; i++) {
      const u = tracklayers[i];
      if (!u) continue;
      h = mixInt(h, u.id || 0);
      h = mixInt(h, u.officeId || 0);
      h = mixInt(h, u.ownerId == null ? -1 : u.ownerId);
      h = mixStr(h, u.vehicleType || '');
      h = mixStr(h, u.status || '');
      h = mixInt(h, u.jobId == null ? -1 : u.jobId);
      h = mixInt(h, Math.round((u.x || 0) * 100));
      h = mixInt(h, Math.round((u.y || 0) * 100));
    }
  }

  const utilityLinks = state.utilityLinks && Array.isArray(state.utilityLinks.links)
    ? state.utilityLinks.links
    : null;
  if (utilityLinks) {
    h = mixInt(h, utilityLinks.length);
    for (let i = 0; i < utilityLinks.length; i++) {
      const l = utilityLinks[i];
      if (!l) continue;
      h = mixInt(h, l.id || 0);
      h = mixStr(h, l.kind || '');
      h = mixInt(h, l.ownerId == null ? -1 : l.ownerId);
      h = mixInt(h, l.x0 || 0);
      h = mixInt(h, l.y0 || 0);
      h = mixInt(h, l.x1 || 0);
      h = mixInt(h, l.y1 || 0);
    }
  }

  const factoryConduits = state.factoryConduits && Array.isArray(state.factoryConduits.links)
    ? state.factoryConduits.links
    : null;
  if (factoryConduits) {
    h = mixInt(h, factoryConduits.length);
    for (let i = 0; i < factoryConduits.length; i++) {
      const l = factoryConduits[i];
      if (!l) continue;
      h = mixInt(h, l.id || 0);
      h = mixStr(h, l.kind || '');
      h = mixInt(h, l.fromId || 0);
      h = mixInt(h, l.toId || 0);
      h = mixInt(h, l.ownerId == null ? -1 : l.ownerId);
      h = mixInt(h, Math.round((l.lastMoved || 0) * 100));
      h = mixStr(h, l.lastResId || '');
    }
  }

  if (state.settings) {
    h = mixInt(h, state.settings.manualTownEvolutionUntilInfoAge ? 1 : 0);
    h = mixInt(h, state.settings.techDrivenAges ? 1 : 0);
    h = mixInt(h, state.settings.techTreeGating ? 1 : 0);
  }

  if (state.resv && typeof state.resv === 'object') {
    const rKeys = Object.keys(state.resv).sort();
    h = mixInt(h, rKeys.length);
    for (let i = 0; i < rKeys.length; i++) {
      const k = rKeys[i];
      h = mixInt(h, Number(k) || 0);
      h = mixInt(h, Number(state.resv[k]) || 0);
    }
  }

  const jobs = state.construction && Array.isArray(state.construction.jobs) ? state.construction.jobs : null;
  if (jobs) {
    h = mixInt(h, jobs.length);
    for (let i = 0; i < jobs.length; i++) {
      const j = jobs[i];
      if (!j) continue;
      h = mixInt(h, j.id || 0);
      h = mixInt(h, j.ownerId == null ? -1 : j.ownerId);
      h = mixStr(h, j.kind || '');
      h = mixStr(h, j.status || '');
      h = mixInt(h, Math.round((j.progress || 0) * 1000));
      h = mixInt(h, j.elapsedTicks || 0);
      h = mixInt(h, Math.round(j.cost || 0));
    }
  }

  if (state.customs && typeof state.customs === 'object') {
    h = mixInt(h, Math.round(state.customs.hardCurrency || 0));
    h = mixInt(h, Math.round(state.customs.importSpend || 0));
    h = mixInt(h, Math.round(state.customs.exportEarnings || 0));
  }

  if (state.stateBudget && typeof state.stateBudget === 'object') {
    h = mixInt(h, Math.round(state.stateBudget.hardDebt || 0));
    h = mixInt(h, state.stateBudget.bankrupt ? 1 : 0);
    h = mixInt(h, state.stateBudget.hardBankrupt ? 1 : 0);
    h = mixInt(h, state.stateBudget.bankruptMonths || 0);
  }

  if (state.powerGrid && typeof state.powerGrid === 'object') {
    h = mixInt(h, Math.round((state.powerGrid.totalSupplyMw ?? state.powerGrid.supply ?? 0) * 100));
    h = mixInt(h, Math.round((state.powerGrid.totalDemandMw ?? state.powerGrid.demand ?? 0) * 100));
    h = mixInt(h, Math.round((state.powerGrid.coverage ?? 0) * 1000));
  }
  if (state.heatingNetwork && typeof state.heatingNetwork === 'object') {
    h = mixInt(h, Math.round((state.heatingNetwork.supply ?? state.heatingNetwork.totalSupply ?? 0) * 100));
    h = mixInt(h, Math.round((state.heatingNetwork.demand ?? state.heatingNetwork.totalDemand ?? 0) * 100));
    h = mixInt(h, Math.round((state.heatingNetwork.coverage ?? 0) * 1000));
  }
  if (state.waterNetwork && typeof state.waterNetwork === 'object') {
    h = mixInt(h, Math.round((state.waterNetwork.supply ?? state.waterNetwork.totalSupply ?? 0) * 100));
    h = mixInt(h, Math.round((state.waterNetwork.demand ?? state.waterNetwork.totalDemand ?? 0) * 100));
    h = mixInt(h, Math.round((state.waterNetwork.sewageLoad ?? state.waterNetwork.sewage ?? 0) * 100));
  }
  if (state.wasteNetwork && typeof state.wasteNetwork === 'object') {
    h = mixInt(h, Math.round((state.wasteNetwork.collected ?? 0) * 100));
    h = mixInt(h, Math.round((state.wasteNetwork.uncollected ?? state.wasteNetwork.backlog ?? 0) * 100));
  }

  if (state.nationProgress && typeof state.nationProgress === 'object') {
    h = mixInt(h, state.nationProgress.eraIndex || 0);
    h = mixStr(h, state.nationProgress.activeTechId || '');
    const nUnlocked = Array.isArray(state.nationProgress.unlocked) ? state.nationProgress.unlocked : [];
    h = mixInt(h, nUnlocked.length);
    for (let i = 0; i < nUnlocked.length; i++) h = mixStr(h, nUnlocked[i] || '');
  }
  if (Array.isArray(state.nationBuildings)) {
    h = mixInt(h, state.nationBuildings.length);
    for (let i = 0; i < state.nationBuildings.length; i++) {
      const nb = state.nationBuildings[i];
      if (!nb) continue;
      h = mixInt(h, nb.id || 0);
      h = mixStr(h, nb.type || nb.buildingId || '');
      h = mixInt(h, nb.x || 0);
      h = mixInt(h, nb.y || 0);
      h = mixInt(h, Math.round((nb.progress || 0) * 100));
    }
  }
  if (Array.isArray(state.nationCitizens)) {
    h = mixInt(h, state.nationCitizens.length);
  }
  if (Array.isArray(state.nationChronicle)) {
    h = mixInt(h, state.nationChronicle.length);
  }

  if (state.map && Array.isArray(state.map.tiles)) {
    const tiles = state.map.tiles;
    h = mixInt(h, tiles.length);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (!t) continue;
      const ownerCode = t.owner === 'company' ? 1 : t.owner === 'rival' ? 2 : t.owner === 'town' ? 3 : 0;
      const bits = (
        (t.height & 0x1f) |
        ((t.rail & 0xff) << 5) |
        ((t.road & 0xff) << 13) |
        ((ownerCode & 0x3) << 21) |
        ((t.elec ? 1 : 0) << 23) |
        (((t.oneWay || 0) & 0x3) << 24) |
        (((t.roadLanes || 0) & 0xf) << 26)
      ) >>> 0;
      if (bits !== 0) {
        h = mixInt(h, i);
        h = mixInt(h, bits);
      }
      if (t.rivalId != null) {
        h = mixInt(h, i);
        h = mixInt(h, t.rivalId);
      }
      if (t.signal) {
        h = mixInt(h, i);
        if (typeof t.signal === 'object') {
          h = mixStr(h, t.signal.type || '');
          h = mixInt(h, t.signal.dir || 0);
        } else {
          h = mixInt(h, t.signal | 0);
        }
      }
      if (t.trafficControl) {
        h = mixInt(h, i);
        h = mixStr(h, String(t.trafficControl));
      }
      if (t.turnRules && typeof t.turnRules === 'object') {
        h = mixInt(h, i);
        const tk = Object.keys(t.turnRules).sort();
        for (let k = 0; k < tk.length; k++) {
          h = mixStr(h, tk[k]);
          h = mixInt(h, t.turnRules[tk[k]] | 0);
        }
      }
      if (t.building && t.building.type) {
        h = mixInt(h, i);
        h = mixStr(h, t.building.type);
      }
    }
  }

  return h >>> 0;
}
