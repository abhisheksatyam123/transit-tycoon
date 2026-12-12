/**
 * Save validation, revision migrations, and lazy-field hardening.
 */
import { SAVE_VERSION } from './constants.js';
import { hashSeed } from './rng.js';
import { SCENARIO_IDS } from './scenarios/index.js';
import { NATION_BUILDING_BY_ID } from './nationConstruction.js';

/**
 * Save revision (OpenTTD SaveLoadVersion, simplified): bump SAVE_REVISION when a change needs an explicit
 * conversion of old saves, and append the step to MIGRATIONS (MIGRATIONS[r] upgrades revision r to r + 1).
 * Revision 0 is written as no field at all (lazy), so saves and hashes of existing games stay unchanged.
 * Additive lazy fields need no step: `migrate` below fills their defaults for every save.
 * A save with a higher revision than this build is refused with a clear message instead of loading wrongly.
 */
export const SAVE_REVISION = 0;
/** @type {Array<(state: object) => void>} */
export const MIGRATIONS = [];

/** Core collections every playable save has (migrate fills other lazy fields). */
const CORE_ARRAYS = ['vehicles', 'stations', 'towns', 'industries'];

/** Settings keys of removed systems (private cars); old saves may still hold them. */
const REMOVED_SETTINGS = ['townTraffic', 'transitModeShift', 'congestionRouting', 'trafficEnvironment', 'rushHourTraffic'];

/**
 * Reject a state that would otherwise load and crash on the first tick: core arrays present, map dimensions
 * consistent with the tile array, and every tile an object. Valid and legacy saves satisfy these.
 * @param {any} state
 */
export function validateStateHeader(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Invalid save data: not an object');
  if (state.version !== SAVE_VERSION) throw new Error(`Unsupported save version ${state.version}`);
  const rev = state.revision || 0;
  if (!Number.isInteger(rev) || rev < 0) throw new Error(`Invalid save revision ${state.revision}`);
  if (rev > SAVE_REVISION) {
    throw new Error(`This save was made by a newer version of the game (revision ${rev}, this build reads up to ${SAVE_REVISION})`);
  }
  if (state.rngState === undefined || state.rngState === null) {
    state.rngState = hashSeed(state.seed !== undefined && state.seed !== null ? state.seed : 1);
  } else if (typeof state.rngState === 'number') {
    if (!Number.isFinite(state.rngState)) throw new Error('Invalid save data: corrupt rngState');
    state.rngState = state.rngState >>> 0;
  } else if (typeof state.rngState === 'string') {
    const trimmed = state.rngState.trim();
    const n = Number(trimmed);
    if (!trimmed || !Number.isFinite(n)) throw new Error('Invalid save data: corrupt rngState');
    state.rngState = n >>> 0;
  } else {
    throw new Error('Invalid save data: corrupt rngState');
  }
  if (typeof state.tick !== 'number' || !Number.isInteger(state.tick) || state.tick < 0) {
    throw new Error('Invalid save data: invalid tick');
  }
  const d = state.date;
  if (
    !d || typeof d !== 'object' || Array.isArray(d) ||
    !Number.isInteger(d.year) ||
    !Number.isInteger(d.month) || d.month < 0 || d.month > 11 ||
    !Number.isInteger(d.day) || d.day < 1 || d.day > 31
  ) {
    throw new Error('Invalid save data: invalid date');
  }
}

export function validateState(state) {
  validateStateHeader(state);
  const map = state.map;
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('Invalid save data: missing map');
  if (!Array.isArray(map.tiles)) throw new Error('Invalid save data: missing map tiles');
  const w = map.width, h = map.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw new Error('Invalid save data: bad map dimensions');
  }
  if (map.tiles.length !== w * h) {
    throw new Error(`Invalid save data: ${map.tiles.length} tiles for a ${w}x${h} map`);
  }
  for (let i = 0; i < map.tiles.length; i++) {
    const t = map.tiles[i];
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw new Error(`Invalid save data: tile ${i} is not an object`);
  }
  if (!state.company || typeof state.company !== 'object' || Array.isArray(state.company)) {
    throw new Error('Invalid save data: missing company');
  }
  for (const key of CORE_ARRAYS) {
    if (!Array.isArray(state[key])) throw new Error(`Invalid save data: ${key} is not an array`);
  }
}

/** Fill fields added after a save was written (keeps old saves of the same version loadable). */
export function migrate(state) {
  // Strip transient _* keys unconditionally (except persistent _cityBuildingSeq)
  for (const k of Object.keys(state)) {
    if (k.startsWith('_') && k !== '_cityBuildingSeq') delete state[k];
  }
  // private-car traffic was removed: drop its state and the settings that only drove it (old saves carry them)
  delete state.traffic;
  if (state.settings && typeof state.settings === 'object') {
    for (const k of REMOVED_SETTINGS) delete state.settings[k];
  }
  state.news ??= [];
  state.depots ??= [];
  state.company.negativeMonths ??= 0;
  if (state.scenario && state.scenario !== 'random' && !SCENARIO_IDS.includes(state.scenario)) throw new Error('Unsupported save: city scenarios (' + state.scenario + ') were removed from the game');
  // curveLimit is NO_LIMIT (Infinity) on a straight path (loco/trainRealistic.js); JSON.stringify
  // writes Infinity as null, so restore it here instead of leaving null for numeric readers.
  if (Array.isArray(state.vehicles)) {
    for (const v of state.vehicles) {
      if (!v) continue;
      if (v.curveLimit === null) v.curveLimit = Infinity;
      if (Object.prototype.hasOwnProperty.call(v, '_customsExportedCargo')) delete v._customsExportedCargo;
    }
  }
  // Harden modern lazy systems only when already present (untouched baseline saves stay byte-identical).
  if (state.cityBuildings !== undefined && !Array.isArray(state.cityBuildings)) {
    state.cityBuildings = [];
  }
  if (Array.isArray(state.cityBuildings)) {
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || !b.site || typeof b.site !== 'object') continue;
      const s = b.site;
      if (typeof s.phase !== 'string' || !s.phase) {
        s.phase = b.stage >= 3 ? 'complete' : 'groundworks';
      }
      if (typeof s.laborDelivered !== 'number' || !Number.isFinite(s.laborDelivered)) {
        s.laborDelivered = 0;
      }
      if (typeof s.laborRequired !== 'number' || !Number.isFinite(s.laborRequired) || s.laborRequired <= 0) {
        const w = Math.max(1, Math.trunc(Number(b.w) || 1));
        const h = Math.max(1, Math.trunc(Number(b.h) || 1));
        s.laborRequired = Math.max(10, w * h * 10);
      }
      if (typeof s.machineryEfficiency !== 'number' || !Number.isFinite(s.machineryEfficiency)) {
        s.machineryEfficiency = 0;
      }
    }
  }
  if (state.customs && typeof state.customs === 'object') {
    const c = state.customs;
    for (const nk of ['hardCurrency', 'importSpend', 'exportEarnings', 'totalExports', 'totalImports']) {
      if (c[nk] !== undefined && (typeof c[nk] !== 'number' || !Number.isFinite(c[nk]) || c[nk] < 0)) {
        c[nk] = 0;
      }
    }
    if (!c.customsQueue || typeof c.customsQueue !== 'object' || Array.isArray(c.customsQueue)) {
      c.customsQueue = {
        cycleKey: -1,
        usedUnits: 0,
        capacity: 60,
        throttledUnits: 0,
        byStation: {},
      };
    } else {
      const q = c.customsQueue;
      if (typeof q.cycleKey !== 'number' || !Number.isFinite(q.cycleKey)) q.cycleKey = -1;
      if (typeof q.usedUnits !== 'number' || !Number.isFinite(q.usedUnits)) q.usedUnits = 0;
      if (typeof q.capacity !== 'number' || !Number.isFinite(q.capacity)) q.capacity = 60;
      if (typeof q.throttledUnits !== 'number' || !Number.isFinite(q.throttledUnits)) q.throttledUnits = 0;
      if (!q.byStation || typeof q.byStation !== 'object' || Array.isArray(q.byStation)) q.byStation = {};
    }
    if (!c.priceMultipliers || typeof c.priceMultipliers !== 'object' || Array.isArray(c.priceMultipliers)) {
      c.priceMultipliers = { east: {}, west: {} };
    } else {
      if (!c.priceMultipliers.east || typeof c.priceMultipliers.east !== 'object' || Array.isArray(c.priceMultipliers.east)) {
        c.priceMultipliers.east = {};
      }
      if (!c.priceMultipliers.west || typeof c.priceMultipliers.west !== 'object' || Array.isArray(c.priceMultipliers.west)) {
        c.priceMultipliers.west = {};
      }
    }
    if (!c.byBloc || typeof c.byBloc !== 'object' || Array.isArray(c.byBloc)) {
      c.byBloc = {
        east: { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 },
        west: { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 },
      };
    } else {
      for (const bloc of ['east', 'west']) {
        const b = c.byBloc[bloc];
        if (!b || typeof b !== 'object' || Array.isArray(b)) {
          c.byBloc[bloc] = { exports: {}, imports: {}, local: 0, hard: 0, importCost: 0 };
        } else {
          if (!b.exports || typeof b.exports !== 'object' || Array.isArray(b.exports)) b.exports = {};
          if (!b.imports || typeof b.imports !== 'object' || Array.isArray(b.imports)) b.imports = {};
          if (typeof b.local !== 'number' || !Number.isFinite(b.local)) b.local = 0;
          if (typeof b.hard !== 'number' || !Number.isFinite(b.hard)) b.hard = 0;
          if (typeof b.importCost !== 'number' || !Number.isFinite(b.importCost)) b.importCost = 0;
        }
      }
    }
  }
  if (state.wasteNetwork && typeof state.wasteNetwork === 'object') {
    if (Array.isArray(state.wasteNetwork)) {
      state.wasteNetwork = {
        generated: 0,
        capacity: 0,
        processed: 0,
        uncollectedWaste: 0,
        wasteRatio: 1,
        centers: 0,
        overflow: false,
      };
    } else {
      const wn = state.wasteNetwork;
      if (typeof wn.generated !== 'number' || !Number.isFinite(wn.generated) || wn.generated < 0) wn.generated = 0;
      if (typeof wn.capacity !== 'number' || !Number.isFinite(wn.capacity) || wn.capacity < 0) wn.capacity = 0;
      if (typeof wn.processed !== 'number' || !Number.isFinite(wn.processed) || wn.processed < 0) wn.processed = 0;
      if (typeof wn.uncollectedWaste !== 'number' || !Number.isFinite(wn.uncollectedWaste) || wn.uncollectedWaste < 0) wn.uncollectedWaste = 0;
      if (typeof wn.wasteRatio !== 'number' || !Number.isFinite(wn.wasteRatio)) {
        wn.wasteRatio = 1;
      } else {
        wn.wasteRatio = Math.max(0, Math.min(1, wn.wasteRatio));
      }
      if (typeof wn.centers !== 'number' || !Number.isFinite(wn.centers) || wn.centers < 0) {
        wn.centers = 0;
      } else {
        wn.centers = Math.floor(wn.centers);
      }
      if (typeof wn.overflow !== 'boolean') {
        wn.overflow = wn.wasteRatio < 1;
      }
    }
  }
  if (state.construction && typeof state.construction === 'object') {
    const con = state.construction;
    if (con.jobs !== undefined && !Array.isArray(con.jobs)) con.jobs = [];
    if (Array.isArray(con.jobs)) {
      let maxJobId = 0;
      con.jobs = con.jobs.filter((j) => j && typeof j === 'object');
      for (let i = 0; i < con.jobs.length; i++) {
        const j = con.jobs[i];
        if (typeof j.id === 'number' && Number.isFinite(j.id) && j.id > maxJobId) {
          maxJobId = Math.floor(j.id);
        }
        if (typeof j.progress !== 'number' || !Number.isFinite(j.progress)) j.progress = 0;
        if (typeof j.elapsedTicks !== 'number' || !Number.isFinite(j.elapsedTicks)) j.elapsedTicks = 0;
      }
      if (con.nextId !== undefined || maxJobId > 0) {
        const curNextId = typeof con.nextId === 'number' && Number.isFinite(con.nextId) ? Math.floor(con.nextId) : 1;
        con.nextId = Math.max(1, curNextId, maxJobId + 1);
      }
      if (con.nextJobId !== undefined) {
        const curNextJobId = typeof con.nextJobId === 'number' && Number.isFinite(con.nextJobId) ? Math.floor(con.nextJobId) : 1;
        con.nextJobId = Math.max(1, curNextJobId, maxJobId + 1);
      }
    }
    if (!Array.isArray(con.offices)) con.offices = [];
    let maxOfficeId = 0;
    let maxVehicleId = 0;
    for (let i = 0; i < con.offices.length; i++) {
      const o = con.offices[i];
      if (!o) continue;
      if (typeof o.id === 'number' && Number.isFinite(o.id) && o.id > maxOfficeId) {
        maxOfficeId = Math.floor(o.id);
      }
      if (Array.isArray(o.vehicles)) {
        for (let j = 0; j < o.vehicles.length; j++) {
          const v = o.vehicles[j];
          if (v && typeof v.id === 'number' && Number.isFinite(v.id) && v.id > maxVehicleId) {
            maxVehicleId = Math.floor(v.id);
          }
        }
      }
    }
    const curNextOffice = typeof con.nextOfficeId === 'number' && Number.isFinite(con.nextOfficeId)
      ? Math.floor(con.nextOfficeId)
      : 1;
    con.nextOfficeId = Math.max(1, curNextOffice, maxOfficeId + 1);
    if (maxVehicleId > 0 || con.nextVehicleId !== undefined) {
      const curNextVehicle = typeof con.nextVehicleId === 'number' && Number.isFinite(con.nextVehicleId)
        ? Math.floor(con.nextVehicleId)
        : 1;
      con.nextVehicleId = Math.max(1, curNextVehicle, maxVehicleId + 1);
    }
    if (Array.isArray(con.railOffices) || con.nextRailOfficeId !== undefined) {
      if (!Array.isArray(con.railOffices)) con.railOffices = [];
      let maxRailOfficeId = 0;
      for (let i = 0; i < con.railOffices.length; i++) {
        const o = con.railOffices[i];
        if (o && typeof o.id === 'number' && Number.isFinite(o.id) && o.id > maxRailOfficeId) {
          maxRailOfficeId = Math.floor(o.id);
        }
      }
      const curNextRailOffice = typeof con.nextRailOfficeId === 'number' && Number.isFinite(con.nextRailOfficeId)
        ? Math.floor(con.nextRailOfficeId)
        : 1;
      con.nextRailOfficeId = Math.max(1, curNextRailOffice, maxRailOfficeId + 1);
    }
    if (Array.isArray(con.tracklayers) || con.nextTracklayerId !== undefined) {
      if (!Array.isArray(con.tracklayers)) con.tracklayers = [];
      let maxTracklayerId = 0;
      for (let i = 0; i < con.tracklayers.length; i++) {
        const u = con.tracklayers[i];
        if (u && typeof u.id === 'number' && Number.isFinite(u.id) && u.id > maxTracklayerId) {
          maxTracklayerId = Math.floor(u.id);
        }
      }
      const curNextTracklayer = typeof con.nextTracklayerId === 'number' && Number.isFinite(con.nextTracklayerId)
        ? Math.floor(con.nextTracklayerId)
        : 1;
      con.nextTracklayerId = Math.max(1, curNextTracklayer, maxTracklayerId + 1);
    }
  }
  if (state.utilityLinks !== undefined && state.utilityLinks !== null) {
    if (typeof state.utilityLinks !== 'object' || Array.isArray(state.utilityLinks)) {
      state.utilityLinks = { nextId: 1, links: [] };
    } else {
      const ul = state.utilityLinks;
      if (!Array.isArray(ul.links)) ul.links = [];
      let maxUlId = 0;
      for (let i = 0; i < ul.links.length; i++) {
        const l = ul.links[i];
        if (l && typeof l.id === 'number' && Number.isFinite(l.id) && l.id > maxUlId) {
          maxUlId = Math.floor(l.id);
        }
      }
      const curNextUl = typeof ul.nextId === 'number' && Number.isFinite(ul.nextId)
        ? Math.floor(ul.nextId)
        : 1;
      ul.nextId = Math.max(1, curNextUl, maxUlId + 1);
    }
  }
  if (state.factoryConduits !== undefined && state.factoryConduits !== null) {
    if (typeof state.factoryConduits !== 'object' || Array.isArray(state.factoryConduits)) {
      state.factoryConduits = { nextId: 1, links: [] };
    } else {
      const fc = state.factoryConduits;
      if (!Array.isArray(fc.links)) fc.links = [];
      const validBuildingIds = new Set();
      if (Array.isArray(state.cityBuildings)) {
        for (let i = 0; i < state.cityBuildings.length; i++) {
          const b = state.cityBuildings[i];
          if (b && b.id != null) validBuildingIds.add(b.id);
        }
      }
      let maxFcId = 0;
      const kept = [];
      for (let i = 0; i < fc.links.length; i++) {
        const l = fc.links[i];
        if (!l) continue;
        if (typeof l.id === 'number' && Number.isFinite(l.id) && l.id > maxFcId) {
          maxFcId = Math.floor(l.id);
        }
        if (validBuildingIds.has(l.fromId) && validBuildingIds.has(l.toId)) {
          kept.push(l);
        }
      }
      fc.links = kept;
      const curNextFc = typeof fc.nextId === 'number' && Number.isFinite(fc.nextId)
        ? Math.floor(fc.nextId)
        : 1;
      fc.nextId = Math.max(1, curNextFc, maxFcId + 1);
    }
  }
  if (state.mpVictory !== undefined && state.mpVictory !== null) {
    const validModes = ['sandbox', 'age5', 'age6', 'net_worth'];
    const mv = typeof state.mpVictory === 'object' && !Array.isArray(state.mpVictory)
      ? state.mpVictory
      : {};
    const mode = typeof mv.mode === 'string' && validModes.includes(mv.mode) ? mv.mode : 'sandbox';
    const target = typeof mv.target === 'number' && Number.isFinite(mv.target)
      ? Math.max(100_000, Math.min(1_000_000_000, Math.trunc(mv.target)))
      : 5_000_000;
    const winner = mv.winner && typeof mv.winner === 'object' && !Array.isArray(mv.winner)
      ? mv.winner
      : null;
    state.mpVictory = { mode, target, winner };
  }
  if (state.workforce && typeof state.workforce === 'object') {
    if (!state.workforce.deliveredByBuilding || typeof state.workforce.deliveredByBuilding !== 'object' || Array.isArray(state.workforce.deliveredByBuilding)) {
      state.workforce.deliveredByBuilding = {};
    }
  }
  if (state.supplyChain && typeof state.supplyChain === 'object') {
    const sc = state.supplyChain;
    if (!sc.stockpile || typeof sc.stockpile !== 'object') sc.stockpile = {};
    if (!sc.dailyIn || typeof sc.dailyIn !== 'object') sc.dailyIn = {};
    if (!sc.dailyOut || typeof sc.dailyOut !== 'object') sc.dailyOut = {};
    if (!sc.totalProduced || typeof sc.totalProduced !== 'object') sc.totalProduced = {};
    if (!Array.isArray(sc.shortages)) sc.shortages = [];
    if (typeof sc.lastCycleTick !== 'number' || !Number.isFinite(sc.lastCycleTick)) sc.lastCycleTick = 0;
    if (typeof sc.dailyRevenue !== 'number' || !Number.isFinite(sc.dailyRevenue)) sc.dailyRevenue = 0;
  }
  if (state.supplyFreight && typeof state.supplyFreight === 'object') {
    const sf = state.supplyFreight;
    if (typeof sf.bridgedStations !== 'number' || !Number.isFinite(sf.bridgedStations)) sf.bridgedStations = 0;
    if (typeof sf.totalLoadedToRail !== 'number' || !Number.isFinite(sf.totalLoadedToRail)) sf.totalLoadedToRail = 0;
    if (typeof sf.totalDeliveredFromRail !== 'number' || !Number.isFinite(sf.totalDeliveredFromRail)) sf.totalDeliveredFromRail = 0;
  }
  if (state.dispatchTrips !== undefined && state.dispatchTrips !== null) {
    if (typeof state.dispatchTrips !== 'object' || Array.isArray(state.dispatchTrips)) {
      state.dispatchTrips = { nextTripId: 1, trips: [] };
    } else {
      const dt = state.dispatchTrips;
      if (!Array.isArray(dt.trips)) dt.trips = [];
      let maxTripId = 0;
      for (let i = 0; i < dt.trips.length; i++) {
        const t = dt.trips[i];
        if (t && typeof t.id === 'number' && Number.isFinite(t.id) && t.id > maxTripId) {
          maxTripId = Math.trunc(t.id);
        }
      }
      const curNext = typeof dt.nextTripId === 'number' && Number.isFinite(dt.nextTripId)
        ? Math.trunc(dt.nextTripId)
        : 1;
      dt.nextTripId = Math.max(1, curNext, maxTripId + 1);
    }
  }
  function hardenResearch(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) {
      return { points: 0, totalEarned: 0, unlocked: [], activeTechId: null, dailyRp: 0, educationLevel: 0 };
    }
    if (typeof r.points !== 'number' || !Number.isFinite(r.points)) r.points = 0;
    if (typeof r.totalEarned !== 'number' || !Number.isFinite(r.totalEarned)) r.totalEarned = 0;
    if (!Array.isArray(r.unlocked)) r.unlocked = [];
    if (typeof r.activeTechId !== 'string') r.activeTechId = null;
    if (typeof r.dailyRp !== 'number' || !Number.isFinite(r.dailyRp)) r.dailyRp = 0;
    if (typeof r.educationLevel !== 'number' || !Number.isFinite(r.educationLevel)) r.educationLevel = 0;
    return r;
  }
  if (state.research !== undefined && state.research !== null) {
    state.research = hardenResearch(state.research);
  }
  if (Array.isArray(state.rivals)) {
    for (let i = 0; i < state.rivals.length; i++) {
      const rv = state.rivals[i];
      if (!rv || typeof rv !== 'object') continue;
      if (rv.research !== undefined && rv.research !== null) {
        rv.research = hardenResearch(rv.research);
      }
      if (rv.hardCurrency !== undefined && (typeof rv.hardCurrency !== 'number' || !Number.isFinite(rv.hardCurrency) || rv.hardCurrency < 0)) {
        rv.hardCurrency = 0;
      }
      if (rv.hardDebt !== undefined && (typeof rv.hardDebt !== 'number' || !Number.isFinite(rv.hardDebt) || rv.hardDebt < 0)) {
        rv.hardDebt = 0;
      }
      if (rv.playerShares !== undefined) {
        const ps = Number(rv.playerShares);
        rv.playerShares = Number.isFinite(ps) ? Math.max(0, Math.min(4, Math.trunc(ps))) : 0;
      }
      if (rv.sharesByOwner !== undefined) {
        if (!rv.sharesByOwner || typeof rv.sharesByOwner !== 'object' || Array.isArray(rv.sharesByOwner)) {
          delete rv.sharesByOwner;
        } else {
          for (const oid of Object.keys(rv.sharesByOwner)) {
            const cnt = Number(rv.sharesByOwner[oid]);
            if (!Number.isFinite(cnt) || Math.trunc(cnt) <= 0) delete rv.sharesByOwner[oid];
            else rv.sharesByOwner[oid] = Math.min(4, Math.trunc(cnt));
          }
          if (Object.keys(rv.sharesByOwner).length === 0) delete rv.sharesByOwner;
        }
      }
    }
  }

  // Lazy-present hardening for heatingNetwork, powerGrid, waterNetwork, technicalServices, stateBudget
  const hardenNumericMap = (obj, nonNegKeys, ratioKeys = []) => {
    for (let i = 0; i < nonNegKeys.length; i++) {
      const k = nonNegKeys[i];
      if (obj[k] !== undefined && (typeof obj[k] !== 'number' || !Number.isFinite(obj[k]) || obj[k] < 0)) {
        obj[k] = 0;
      }
    }
    for (let i = 0; i < ratioKeys.length; i++) {
      const k = ratioKeys[i];
      if (obj[k] !== undefined) {
        const v = Number(obj[k]);
        obj[k] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
      }
    }
  };
  if (state.heatingNetwork !== undefined && state.heatingNetwork !== null) {
    if (typeof state.heatingNetwork !== 'object' || Array.isArray(state.heatingNetwork)) {
      state.heatingNetwork = { supply: 0, demand: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.heatingNetwork, ['supply', 'demand', 'totalSupply', 'totalDemand', 'plants'], ['coverage', 'ratio']);
    }
  }
  if (state.powerGrid !== undefined && state.powerGrid !== null) {
    if (typeof state.powerGrid !== 'object' || Array.isArray(state.powerGrid)) {
      state.powerGrid = { totalSupplyMw: 0, totalDemandMw: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.powerGrid, ['totalSupplyMw', 'totalDemandMw', 'supply', 'demand', 'plants'], ['coverage', 'ratio']);
    }
  }
  if (state.waterNetwork !== undefined && state.waterNetwork !== null) {
    if (typeof state.waterNetwork !== 'object' || Array.isArray(state.waterNetwork)) {
      state.waterNetwork = { supply: 0, demand: 0, sewageLoad: 0, coverage: 1 };
    } else {
      hardenNumericMap(state.waterNetwork, ['supply', 'demand', 'totalSupply', 'totalDemand', 'sewageLoad', 'sewageCapacity'], ['coverage', 'ratio']);
    }
  }
  if (state.technicalServices !== undefined && state.technicalServices !== null) {
    if (typeof state.technicalServices !== 'object' || Array.isArray(state.technicalServices)) {
      state.technicalServices = { nextTripId: 1, trips: [] };
    } else {
      const ts = state.technicalServices;
      if (!Array.isArray(ts.trips)) ts.trips = [];
      let maxTsId = 0;
      for (let i = 0; i < ts.trips.length; i++) {
        const t = ts.trips[i];
        if (t && typeof t.id === 'number' && Number.isFinite(t.id) && t.id > maxTsId) {
          maxTsId = Math.trunc(t.id);
        }
      }
      if (ts.nextTripId !== undefined || maxTsId > 0) {
        const curNext = typeof ts.nextTripId === 'number' && Number.isFinite(ts.nextTripId) ? Math.trunc(ts.nextTripId) : 1;
        ts.nextTripId = Math.max(1, curNext, maxTsId + 1);
      }
    }
  }
  if (state.stateBudget !== undefined && state.stateBudget !== null) {
    if (typeof state.stateBudget !== 'object' || Array.isArray(state.stateBudget)) {
      state.stateBudget = { hardDebt: 0, bankrupt: false, hardBankrupt: false, bankruptMonths: 0, tradeAccum: 0, history: [] };
    } else {
      const sb = state.stateBudget;
      if (typeof sb.hardDebt !== 'number' || !Number.isFinite(sb.hardDebt) || sb.hardDebt < 0) sb.hardDebt = 0;
      if (typeof sb.bankruptMonths !== 'number' || !Number.isFinite(sb.bankruptMonths) || sb.bankruptMonths < 0) sb.bankruptMonths = 0;
      if (sb.tradeAccum !== undefined && (typeof sb.tradeAccum !== 'number' || !Number.isFinite(sb.tradeAccum))) sb.tradeAccum = 0;
      if (sb.bankrupt !== undefined && typeof sb.bankrupt !== 'boolean') sb.bankrupt = Boolean(sb.bankrupt);
      if (sb.hardBankrupt !== undefined && typeof sb.hardBankrupt !== 'boolean') sb.hardBankrupt = Boolean(sb.hardBankrupt);
      if (sb.history !== undefined && !Array.isArray(sb.history)) sb.history = [];
    }
  }

  // Prune orphaned path-signal reservations in state.resv and v.resv
  const validVehicleIds = new Set();
  for (let i = 0; i < state.vehicles.length; i++) {
    const v = state.vehicles[i];
    if (v && v.id != null) validVehicleIds.add(v.id);
  }
  const tileCount = state.map.tiles.length;
  if (state.resv !== undefined) {
    if (!state.resv || typeof state.resv !== 'object' || Array.isArray(state.resv)) {
      delete state.resv;
    } else {
      let keptResv = 0;
      for (const k of Object.keys(state.resv)) {
        const idx = Number(k);
        const vid = state.resv[k];
        if (!Number.isInteger(idx) || idx < 0 || idx >= tileCount || !validVehicleIds.has(vid)) {
          delete state.resv[k];
        } else {
          keptResv++;
        }
      }
      if (keptResv === 0) delete state.resv;
    }
  }
  for (let i = 0; i < state.vehicles.length; i++) {
    const v = state.vehicles[i];
    if (!v || v.resv === undefined) continue;
    if (!Array.isArray(v.resv)) {
      delete v.resv;
      continue;
    }
    const kept = v.resv.filter((idx) => (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx < tileCount &&
      (!state.resv || state.resv[idx] === v.id)
    ));
    if (kept.length > 0) v.resv = kept;
    else delete v.resv;
  }
  if (state.analyticsHistory !== undefined) {
    if (!Array.isArray(state.analyticsHistory)) {
      state.analyticsHistory = [];
    } else if (state.analyticsHistory.length > 60) {
      state.analyticsHistory = state.analyticsHistory.slice(-60);
    }
  }
  if (state.cityEvents !== undefined && state.cityEvents !== null) {
    const ce = typeof state.cityEvents === 'object' ? state.cityEvents : {};
    state.cityEvents = {
      active: ce.active ?? null,
      history: Array.isArray(ce.history) ? ce.history.slice(-20) : [],
      nextCheckTick: Number.isFinite(ce.nextCheckTick) ? ce.nextCheckTick : 0,
    };
  }
  // Harden Nation Mode state only when present (keeps classic/baseline saves byte-identical).
  const hasNation = Boolean(
    (state.nation && typeof state.nation === 'object') ||
    Array.isArray(state.nationBuildings) ||
    Array.isArray(state.nationConstructionSites) ||
    Array.isArray(state.nationConvoys)
  );
  if (hasNation) {
    for (const k of Object.keys(state)) {
      if (k.startsWith('_') && k !== '_cityBuildingSeq') delete state[k];
    }
    if (!state.nationPower || typeof state.nationPower !== 'object') {
      state.nationPower = { generatedMW: 0, demandMW: 0, ratio: 1 };
    } else {
      if (typeof state.nationPower.generatedMW !== 'number' || !Number.isFinite(state.nationPower.generatedMW)) {
        state.nationPower.generatedMW = 0;
      }
      if (typeof state.nationPower.demandMW !== 'number' || !Number.isFinite(state.nationPower.demandMW)) {
        state.nationPower.demandMW = 0;
      }
      if (typeof state.nationPower.ratio !== 'number' || !Number.isFinite(state.nationPower.ratio)) {
        state.nationPower.ratio = 1;
      }
    }
    const defaultNationServices = {
      waterSupply: 0,
      waterDemand: 0,
      waterRatio: 1,
      sewageCapacity: 0,
      sewageRatio: 1,
      heatingCapacity: 0,
      heatingRatio: 1,
      healthCapacity: 0,
      healthRatio: 1,
      fireCoverage: 0,
      marketCoverage: 0,
      storageCap: 500,
      fuelStationActive: false,
      customsExportPerDay: 0,
    };
    if (!state.nationServices || typeof state.nationServices !== 'object' || Array.isArray(state.nationServices)) {
      state.nationServices = { ...defaultNationServices };
    } else {
      const ratioKeys = ['waterRatio', 'sewageRatio', 'heatingRatio', 'healthRatio'];
      const nonNegKeys = [
        'waterSupply',
        'waterDemand',
        'sewageCapacity',
        'heatingCapacity',
        'healthCapacity',
        'fireCoverage',
        'marketCoverage',
        'customsExportPerDay',
      ];
      for (let i = 0; i < ratioKeys.length; i++) {
        const k = ratioKeys[i];
        const v = state.nationServices[k];
        state.nationServices[k] = typeof v === 'number' && Number.isFinite(v)
          ? Math.max(0, Math.min(1, v))
          : 1;
      }
      for (let i = 0; i < nonNegKeys.length; i++) {
        const k = nonNegKeys[i];
        const v = state.nationServices[k];
        state.nationServices[k] = typeof v === 'number' && Number.isFinite(v)
          ? Math.max(0, v)
          : 0;
      }
      const rawCap = state.nationServices.storageCap;
      state.nationServices.storageCap = typeof rawCap === 'number' && Number.isFinite(rawCap)
        ? Math.max(500, rawCap)
        : 500;
      state.nationServices.fuelStationActive = Boolean(state.nationServices.fuelStationActive);
    }
    if (!Array.isArray(state.nationBuildings)) state.nationBuildings = [];
    if (!Array.isArray(state.nationConstructionSites)) state.nationConstructionSites = [];
    if (!Array.isArray(state.nationConvoys)) state.nationConvoys = [];

    const parseIdNum = (id) => {
      if (typeof id === 'number' && Number.isFinite(id)) return Math.floor(id);
      if (typeof id === 'string') {
        const m = /(\d+)$/.exec(id);
        if (m) return parseInt(m[1], 10);
      }
      return 0;
    };

    let maxNbId = 0;
    for (let i = 0; i < state.nationBuildings.length; i++) {
      const b = state.nationBuildings[i];
      if (b) maxNbId = Math.max(maxNbId, parseIdNum(b.id));
    }
    for (let i = 0; i < state.nationConstructionSites.length; i++) {
      const s = state.nationConstructionSites[i];
      if (s) maxNbId = Math.max(maxNbId, parseIdNum(s.id));
    }
    const curNextNb = typeof state.nextNationBuildingId === 'number' && Number.isFinite(state.nextNationBuildingId)
      ? Math.floor(state.nextNationBuildingId)
      : 1;
    state.nextNationBuildingId = Math.max(1, curNextNb, maxNbId + 1);

    let maxNcId = 0;
    for (let i = 0; i < state.nationConvoys.length; i++) {
      const c = state.nationConvoys[i];
      if (c) maxNcId = Math.max(maxNcId, parseIdNum(c.id));
    }
    const curNextNc = typeof state.nextNationConvoyId === 'number' && Number.isFinite(state.nextNationConvoyId)
      ? Math.floor(state.nextNationConvoyId)
      : 1;
    state.nextNationConvoyId = Math.max(1, curNextNc, maxNcId + 1);

    const map = state.map;
    if (map && Array.isArray(map.tiles)) {
      const restoreFootprint = (item, type) => {
        if (!item || !Number.isInteger(item.x) || !Number.isInteger(item.y)) return;
        const def = item.buildingId ? NATION_BUILDING_BY_ID[item.buildingId] : null;
        const fp = Array.isArray(item.footprint) && item.footprint.length >= 2
          ? item.footprint
          : (def && Array.isArray(def.footprint) ? def.footprint : [1, 1]);
        const fw = Math.max(1, fp[0] | 0);
        const fh = Math.max(1, fp[1] | 0);
        for (let dy = 0; dy < fh; dy++) {
          for (let dx = 0; dx < fw; dx++) {
            const tx = item.x + dx;
            const ty = item.y + dy;
            if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) continue;
            const tile = map.tiles[ty * map.width + tx];
            const canUpgradeSite =
              type === 'nation' &&
              tile &&
              tile.building &&
              tile.building.type === 'nation_site' &&
              tile.building.id === item.id;
            if (tile && (!tile.building || canUpgradeSite)) {
              tile.building = {
                type,
                id: item.id,
                buildingId: item.buildingId,
                ox: item.x,
                oy: item.y,
                dx,
                dy,
                fw,
                fh,
              };
            }
          }
        }
      };
      for (let i = 0; i < state.nationBuildings.length; i++) {
        restoreFootprint(state.nationBuildings[i], 'nation');
      }
      for (let i = 0; i < state.nationConstructionSites.length; i++) {
        restoreFootprint(state.nationConstructionSites[i], 'nation_site');
      }
    }
  }
  if (!state.hasZones) {
    for (let i = 0; i < state.map.tiles.length; i++) {
      if (state.map.tiles[i].zone) { state.hasZones = true; break; }
    }
  }
  return state;
}
