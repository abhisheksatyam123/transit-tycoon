/**
 * Save validation, revision migrations, and lazy-field hardening.
 */
import { SAVE_VERSION } from '../constants.js';
import { hashSeed } from '../rng.js';
import { SCENARIO_IDS } from '../scenarios.js';
import { OLD8_INDEX_TO_NEW, normalizeEraId, eraIndexForId, eraIdForIndex, eraIndexForYear } from '../../../config/progression/eraTable.js';
import { getDefaultUnitInventory, UNIT_INVENTORY_SLOTS } from '../../../config/civ/civUnitInventory.js';
import { installUnifiedWallet, installHistory10kViews } from '../../company/campaignEconomy.js';

/**
 * Save revision (OpenTTD SaveLoadVersion, simplified): bump SAVE_REVISION when a change needs an explicit
 * conversion of old saves, and append the step to MIGRATIONS (MIGRATIONS[r] upgrades revision r to r + 1).
 * Revision 0 is written as no field at all (lazy), so saves and hashes of existing games stay unchanged.
 * Additive lazy fields need no step: `migrate` below fills their defaults for every save.
 * A save with a higher revision than this build is refused with a clear message instead of loading wrongly.
 */
export const SAVE_REVISION = 2;

/** Resolve a legacy era record to a canonical index (strings first, then old 8-era index, then year). */
function legacyEraIndex(obj, year) {
  const strs = [obj.eraId, obj.era];
  for (const sv of strs) {
    if (typeof sv !== 'string' || sv.trim().toLowerCase() === 'bronze_iron_age') continue;
    const i = eraIndexForId(sv);
    if (i >= 0) return i;
  }
  if (Number.isFinite(obj.eraIndex)) return OLD8_INDEX_TO_NEW[Math.max(0, Math.min(7, obj.eraIndex | 0))];
  if (strs.some((sv) => typeof sv === 'string' && normalizeEraId(sv) === 'iron_classical')) {
    return Number.isFinite(year) ? eraIndexForYear(year) : 2;
  }
  return -1;
}

/** Rewrite eraIndex/era/eraId (and unlockedEras) of one record in place to the canonical 8-era table. */
function migrateLegacyEra(obj, year, keepEraId) {
  if (!obj || typeof obj !== 'object') return;
  const idx = legacyEraIndex(obj, year);
  if (idx >= 0) {
    const had = Number.isFinite(obj.eraIndex);
    if (had || !keepEraId) obj.eraIndex = idx;
    if (!keepEraId) {
      if (typeof obj.eraId === 'string') obj.eraId = eraIdForIndex(idx);
      if (typeof obj.era === 'string' && normalizeEraId(obj.era)) obj.era = eraIdForIndex(idx);
    }
  }
  if (Array.isArray(obj.unlockedEras)) {
    const out = [];
    for (const e of obj.unlockedEras) {
      const v = typeof e === 'number' ? OLD8_INDEX_TO_NEW[Math.max(0, Math.min(7, e | 0))] : (normalizeEraId(e) ?? e);
      if (!out.includes(v)) out.push(v);
    }
    obj.unlockedEras = out;
  }
}

/**
 * rev0 `horse_cart` was the passenger bus (the freight def of the same id was shadowed in simulation/transport/vehicles/vehicles.js); the bus is now
 * `horse_carriage`. Rewrite only vehicles whose own fields say passenger (cargoId PASS, roadType bus, or kind bus);
 * freight carts (any other cargo) keep `horse_cart`. Model-id keyed company tables (rev0 could only name the bus)
 * move with it. Idempotent: a migrated save no longer names the passenger cart `horse_cart`.
 */
function migrateLegacyPassengerCart(raw) {
  const isPass = (o) => o && (o.cargoId === 'PASS' || o.roadType === 'bus' || o.kind === 'bus');
  for (const v of Array.isArray(raw.vehicles) ? raw.vehicles : []) {
    if (!v || typeof v !== 'object') continue;
    if (v.modelId === 'horse_cart' && isPass(v)) v.modelId = 'horse_carriage';
    if (Array.isArray(v.consist)) {
      for (const w of v.consist) if (w && w.modelId === 'horse_cart' && isPass(w)) w.modelId = 'horse_carriage';
    }
  }
  const c = raw.company;
  if (!c || typeof c !== 'object') return;
  if (Array.isArray(c.hiddenEngines)) {
    const out = [];
    for (const m of c.hiddenEngines) { const n = m === 'horse_cart' ? 'horse_carriage' : m; if (!out.includes(n)) out.push(n); }
    c.hiddenEngines = out;
  }
  const rekey = (t) => {
    if (!t || typeof t !== 'object') return;
    for (const [k, val] of Object.entries(t)) {
      if (k === 'horse_cart') { delete t[k]; if (!('horse_carriage' in t)) t.horse_carriage = val === 'horse_cart' ? 'horse_carriage' : val; }
      else if (val === 'horse_cart') t[k] = 'horse_carriage';
    }
  };
  rekey(c.autoreplace);
  rekey(c.autoreplaceWhenOld);
  for (const g of Object.values(c.groupAutoreplace || {})) rekey(g);
  for (const g of Object.values(c.groupAutoreplaceWhenOld || {})) rekey(g);
}

/** @type {Array<(state: object) => void>} */
export const MIGRATIONS = [
  // rev 0 -> 1: pre-Gunpowder-&-Maritime saves (6-epoch / old 8-era) onto the canonical 8-era table. civTrees untouched.
  (raw) => {
    migrateLegacyPassengerCart(raw);
    const year = raw.date && Number.isFinite(raw.date.year) ? raw.date.year : undefined;
    for (const f of Array.isArray(raw.civFactions) ? raw.civFactions : []) migrateLegacyEra(f, year, false);
    if (raw.civRts && typeof raw.civRts === 'object') migrateLegacyEra(raw.civRts, year, false);
    for (const k of ['civBuildings', 'civUnits']) {
      for (const e of Array.isArray(raw[k]) ? raw[k] : []) migrateLegacyEra(e, year, false);
    }
    // history10k keeps its epoch eraId for the history engine; only a stored numeric eraIndex is remapped.
    if (raw.history10k && typeof raw.history10k === 'object') migrateLegacyEra(raw.history10k, year, true);
  },
  // rev 1 -> 2 (R13, D6): one goods store and one wallet in the campaign (human_history_10k).
  //  - history10k.timberStock / stoneStock were mirrors of wood/stone deliveries that the faction stockpile
  //    already holds (every WOOD/STON settlement delivery credits the stockpile once); they are dropped and
  //    re-exposed as non-enumerable getters over the stockpile (see campaignEconomy.installHistory10kViews).
  //  - the player's stockpile.gold is folded into company.money 1:1 (one wallet; migrate() below installs
  //    the accessor, so stockpile.gold reads/writes company.money and is not saved twice).
  (raw) => {
    const h = raw.history10k;
    if (h && typeof h === 'object' && h.enabled === true) {
      delete h.timberStock;
      delete h.stoneStock;
    }
  },
];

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
  // R13 D6 (campaign): one wallet (stockpile.gold <-> company.money accessor) and derived timber/stone views.
  installUnifiedWallet(state);
  installHistory10kViews(state);
  // Strip transient _* keys unconditionally (except persistent _cityBuildingSeq)
  for (const k of Object.keys(state)) {
    if (k.startsWith('_') && k !== '_cityBuildingSeq') delete state[k];
  }
  delete state._civSpatialHash;
  delete state._civTransitGraph;
  delete state._civPathCache;
  delete state._civPathBudget;
  // private-car traffic was removed: drop its state and the settings that only drove it (old saves carry them)
  delete state.traffic;
  if (state.settings && typeof state.settings === 'object') {
    for (const k of REMOVED_SETTINGS) delete state.settings[k];
  }
  state.news ??= [];
  state.depots ??= [];
  state.company.negativeMonths ??= 0;
  if (state.scenario && state.scenario !== 'random' && !SCENARIO_IDS.includes(state.scenario)) throw new Error('Unsupported save: city scenarios (' + state.scenario + ') were removed from the game');
  if (state.editor) throw new Error('Unsupported save: scenario editor maps were removed from the game');
  // curveLimit is NO_LIMIT (Infinity) on a straight path (simulation/transport/vehicles/trainRealistic.js); JSON.stringify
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
  // Harden Civ+RTS state only when present (keeps classic/City/Republic saves byte-identical).
  const hasCivRts = Boolean(
    state.settings?.civRtsMode ||
    (state.civRts && typeof state.civRts === 'object') ||
    Array.isArray(state.civFactions) ||
    Array.isArray(state.civBuildings) ||
    Array.isArray(state.civUnits) ||
    Array.isArray(state.civResources) ||
    Array.isArray(state.civGame) ||
    Array.isArray(state.civProjectiles) ||
    Array.isArray(state.civTerritory) ||
    (state.civStats && typeof state.civStats === 'object') ||
    (state.civDiplomacy && typeof state.civDiplomacy === 'object') ||
    (state.civVictory && typeof state.civVictory === 'object') ||
    Array.isArray(state.civChronicle)
  );
  // Pre-collect valid spline vehicle IDs if splineNet is present for cross-reference validation.
  const validSplineVehIds = new Set();
  const hasSplineNet = state.splineNet !== undefined && state.splineNet !== null;
  if (hasSplineNet && typeof state.splineNet === 'object' && !Array.isArray(state.splineNet) && Array.isArray(state.splineNet.vehicles)) {
    for (let i = 0; i < state.splineNet.vehicles.length; i++) {
      const v = state.splineNet.vehicles[i];
      if (v && (typeof v.id === 'number' ? Number.isFinite(v.id) : typeof v.id === 'string' && v.id.length > 0)) {
        validSplineVehIds.add(v.id);
      }
    }
  }
  if (hasCivRts) {
    if (!Array.isArray(state.civFactions)) state.civFactions = [];
    if (!Array.isArray(state.civBuildings)) state.civBuildings = [];
    if (!Array.isArray(state.civUnits)) state.civUnits = [];
    if (!Array.isArray(state.civResources)) state.civResources = [];
    if (!Array.isArray(state.civGame)) state.civGame = [];
    if (state.civGameSeeded !== undefined) state.civGameSeeded = Boolean(state.civGameSeeded);
    if (!Array.isArray(state.civProjectiles)) state.civProjectiles = [];
    if (!state.civRts || typeof state.civRts !== 'object' || Array.isArray(state.civRts)) {
      state.civRts = {};
    }
    if (!state.civRts.wonderTimers || typeof state.civRts.wonderTimers !== 'object' || Array.isArray(state.civRts.wonderTimers)) {
      state.civRts.wonderTimers = {};
    } else {
      for (const wk of Object.keys(state.civRts.wonderTimers)) {
        const val = state.civRts.wonderTimers[wk];
        if (typeof val === 'number') {
          if (!Number.isFinite(val) || val < 0) state.civRts.wonderTimers[wk] = 0;
        } else if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (const tk of Object.keys(val)) {
            if (typeof val[tk] === 'number' && (!Number.isFinite(val[tk]) || val[tk] < 0)) {
              val[tk] = 0;
            }
          }
        } else if (val === null || val === undefined) {
          delete state.civRts.wonderTimers[wk];
        }
      }
    }
    if (state.civFloatingEvents !== undefined && !Array.isArray(state.civFloatingEvents)) {
      state.civFloatingEvents = [];
    }
    if (state.civSelectedUnitIds !== undefined && !Array.isArray(state.civSelectedUnitIds)) {
      state.civSelectedUnitIds = [];
    }
    if (typeof state.civRts.activePreset === 'string' && state.civRts.activePreset.trim().length > 0) {
      state.civRts.activePreset = state.civRts.activePreset.trim();
    } else {
      state.civRts.activePreset = null;
    }
    if (state.civDiplomacy !== undefined && (state.civDiplomacy === null || typeof state.civDiplomacy !== 'object' || Array.isArray(state.civDiplomacy))) {
      state.civDiplomacy = {};
    } else if (state.civDiplomacy && typeof state.civDiplomacy === 'object' && !Array.isArray(state.civDiplomacy)) {
      for (const dk of Object.keys(state.civDiplomacy)) {
        const rec = state.civDiplomacy[dk];
        if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
        if (rec.relationScore !== undefined) {
          if (typeof rec.relationScore === 'number' && Number.isFinite(rec.relationScore)) {
            rec.relationScore = Math.max(-100, Math.min(100, rec.relationScore));
          } else {
            rec.relationScore = 0;
          }
        }
      }
    }
    if (state.civVictory !== undefined && state.civVictory !== null && (typeof state.civVictory !== 'object' || Array.isArray(state.civVictory))) {
      state.civVictory = null;
    }
    if (state.civChronicle !== undefined && !Array.isArray(state.civChronicle)) {
      state.civChronicle = [];
    }
    if (state.civRts.chronicle !== undefined) {
      if (!Array.isArray(state.civRts.chronicle)) {
        state.civRts.chronicle = [];
      } else {
        const cleanedChronicle = [];
        for (let i = 0; i < state.civRts.chronicle.length; i++) {
          const c = state.civRts.chronicle[i];
          if (!c || typeof c !== 'object') continue;
          const kind = typeof c.kind === 'string' && c.kind.trim() ? c.kind.trim() : null;
          const text = typeof c.text === 'string' && c.text.trim() ? c.text : null;
          if (!kind || !text) continue;
          const tick = typeof c.tick === 'number' && Number.isFinite(c.tick) && c.tick >= 0
            ? Math.floor(c.tick)
            : 0;
          const factionId = c.factionId !== undefined ? c.factionId : null;
          cleanedChronicle.push({ tick, kind, text, factionId });
        }
        state.civRts.chronicle = cleanedChronicle.length > 50
          ? cleanedChronicle.slice(cleanedChronicle.length - 50)
          : cleanedChronicle;
      }
    }
    if (state.civRts.missiles !== undefined && !Array.isArray(state.civRts.missiles)) {
      state.civRts.missiles = [];
    } else if (Array.isArray(state.civRts.missiles)) {
      state.civRts.missiles = state.civRts.missiles.filter(
        (m) => m && typeof m === 'object' && Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.targetX) && Number.isFinite(m.targetY),
      );
    }
    if (state.civRts.lockedDiplomacy !== undefined) {
      state.civRts.lockedDiplomacy = Boolean(state.civRts.lockedDiplomacy);
    }
    if (state.civRts.unifiedCrafts !== undefined) {
      if (!Array.isArray(state.civRts.unifiedCrafts)) {
        state.civRts.unifiedCrafts = [];
      } else {
        const cleanedCrafts = [];
        for (let i = 0; i < state.civRts.unifiedCrafts.length; i++) {
          const c = state.civRts.unifiedCrafts[i];
          if (!c || typeof c !== 'object') continue;
          if (
            !Number.isFinite(c.x) ||
            !Number.isFinite(c.y) ||
            !c.origin || typeof c.origin !== 'object' || !Number.isFinite(c.origin.x) || !Number.isFinite(c.origin.y) ||
            !c.dest || typeof c.dest !== 'object' || !Number.isFinite(c.dest.x) || !Number.isFinite(c.dest.y)
          ) {
            continue;
          }
          c.z = Number.isFinite(c.z) ? c.z : 0;
          c.speed = Number.isFinite(c.speed) && c.speed > 0 ? c.speed : 0.25;
          c.leg = c.leg === 'return' ? 'return' : 'outbound';
          c.totalTrips = typeof c.totalTrips === 'number' && Number.isFinite(c.totalTrips) && c.totalTrips >= 0
            ? Math.floor(c.totalTrips)
            : 0;
          cleanedCrafts.push(c);
        }
        state.civRts.unifiedCrafts = cleanedCrafts;
      }
    }
    if (state.civRts.controlGroups !== undefined) {
      if (!state.civRts.controlGroups || typeof state.civRts.controlGroups !== 'object' || Array.isArray(state.civRts.controlGroups)) {
        state.civRts.controlGroups = {};
      } else {
        const aliveUnitIds = new Set();
        for (let i = 0; i < state.civUnits.length; i++) {
          const u = state.civUnits[i];
          if (u && u.action !== 'dead' && (Number(u.hp) || 0) > 0 && u.id != null) {
            aliveUnitIds.add(u.id);
          }
        }
        const cleanedGroups = {};
        for (let g = 1; g <= 9; g++) {
          const key = String(g);
          const list = state.civRts.controlGroups[key];
          if (Array.isArray(list)) {
            const filtered = [];
            const seen = new Set();
            for (let j = 0; j < list.length; j++) {
              const uid = list[j];
              if (aliveUnitIds.has(uid) && !seen.has(uid)) {
                seen.add(uid);
                filtered.push(uid);
              }
            }
            if (filtered.length > 0) cleanedGroups[key] = filtered;
          }
        }
        state.civRts.controlGroups = cleanedGroups;
      }
    }
    // Deer herds (hunting): keep only well-formed entries, capped at 20.
    const validDeerIds = new Set();
    {
      const cleanedDeer = [];
      const seenDeer = new Set();
      for (let i = 0; i < state.civGame.length && cleanedDeer.length < 20 + 4; i++) {
        const d = state.civGame[i];
        if (!d || typeof d !== 'object' || Array.isArray(d)) continue;
        if (typeof d.id !== 'number' || !Number.isFinite(d.id)) continue;
        const did = Math.floor(d.id);
        if (seenDeer.has(did) || !Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
        seenDeer.add(did);
        validDeerIds.add(did);
        d.id = did;
        d.maxHp = typeof d.maxHp === 'number' && Number.isFinite(d.maxHp) && d.maxHp > 0 ? d.maxHp : 30;
        d.hp = typeof d.hp === 'number' && Number.isFinite(d.hp) ? Math.max(0, d.hp) : d.maxHp;
        if (d.state !== 'graze' && d.state !== 'walk' && d.state !== 'flee' && d.state !== 'dead') d.state = 'graze';
        if (!(d.hp > 0)) d.state = 'dead';
        d.timer = typeof d.timer === 'number' && Number.isFinite(d.timer) && d.timer >= 0 ? Math.floor(d.timer) : 0;
        d.homeX = Number.isFinite(d.homeX) ? d.homeX : d.x;
        d.homeY = Number.isFinite(d.homeY) ? d.homeY : d.y;
        d.herdId = typeof d.herdId === 'number' && Number.isFinite(d.herdId) && d.herdId >= 0 ? Math.floor(d.herdId) : 0;
        d.targetX = Number.isFinite(d.targetX) ? d.targetX : d.x;
        d.targetY = Number.isFinite(d.targetY) ? d.targetY : d.y;
        d.fleeX = Number.isFinite(d.fleeX) ? d.fleeX : 1;
        d.fleeY = Number.isFinite(d.fleeY) ? d.fleeY : 0;
        if (d.fleeX === 0 && d.fleeY === 0) { d.fleeX = 1; d.fleeY = 0; }
        d.vx = Number.isFinite(d.vx) ? d.vx : 0;
        d.vy = Number.isFinite(d.vy) ? d.vy : 0;
        d.dir = typeof d.dir === 'number' && Number.isFinite(d.dir) ? ((Math.floor(d.dir) % 8) + 8) % 8 : 0;
        d.screenFace = d.screenFace === -1 ? -1 : 1;
        d.walkDist = typeof d.walkDist === 'number' && Number.isFinite(d.walkDist) && d.walkDist >= 0 ? d.walkDist : 0;
        d.rng = typeof d.rng === 'number' && Number.isFinite(d.rng) ? d.rng | 0 : (Math.imul(did + 1, 0x9e3779b1) | 0);
        d.species = d.species === 'lion' || d.species === 'lioness' || d.species === 'tiger' || d.species === 'tigress' ? d.species : 'deer';
        if (d.species !== 'deer') {
          d.defensiveSwipeTicks = typeof d.defensiveSwipeTicks === 'number' && Number.isFinite(d.defensiveSwipeTicks) && d.defensiveSwipeTicks > 0 ? Math.min(18, Math.floor(d.defensiveSwipeTicks)) : 0;
          d.swipeDir = typeof d.swipeDir === 'number' && Number.isFinite(d.swipeDir) ? ((Math.floor(d.swipeDir) % 8) + 8) % 8 : 0;
          d.swipeFace = d.swipeFace === -1 ? -1 : 1;
        } else {
          delete d.defensiveSwipeTicks; delete d.swipeDir; delete d.swipeFace;
        }
        d.antlers = Boolean(d.antlers);
        d.size = typeof d.size === 'number' && Number.isFinite(d.size) ? Math.max(0.5, Math.min(1.5, d.size)) : 1;
        d.seed01 = typeof d.seed01 === 'number' && Number.isFinite(d.seed01) ? Math.max(0, Math.min(1, d.seed01)) : 0;
        d.carcassResourceId = typeof d.carcassResourceId === 'number' && Number.isFinite(d.carcassResourceId)
          ? Math.floor(d.carcassResourceId)
          : null;
        cleanedDeer.push(d);
      }
      state.civGame = cleanedDeer;
    }
    const factionEraById = new Map();
    for (let i = 0; i < state.civFactions.length; i++) {
      const f = state.civFactions[i];
      if (!f || typeof f !== 'object') continue;
      const eraIdx = typeof f.eraIndex === 'number' && Number.isFinite(f.eraIndex) && f.eraIndex >= 0
        ? Math.floor(f.eraIndex)
        : 0;
      factionEraById.set(f.id, eraIdx);
      if (!f.stockpile || typeof f.stockpile !== 'object' || Array.isArray(f.stockpile)) {
        f.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
      } else {
        for (const rk of ['wood', 'food', 'stone', 'gold', 'iron', 'oil', 'science', 'compute']) {
          if (typeof f.stockpile[rk] !== 'number' || !Number.isFinite(f.stockpile[rk]) || f.stockpile[rk] < 0) {
            f.stockpile[rk] = 0;
          }
        }
      }
      if (typeof f.transitDeliveries !== 'number' || !Number.isFinite(f.transitDeliveries) || f.transitDeliveries < 0) {
        f.transitDeliveries = 0;
      } else {
        f.transitDeliveries = Math.max(0, Math.floor(f.transitDeliveries));
      }
      if (typeof f.wonderPoints !== 'number' || !Number.isFinite(f.wonderPoints) || f.wonderPoints < 0) {
        f.wonderPoints = 0;
      }
      if (!f.wonderTimers || typeof f.wonderTimers !== 'object' || Array.isArray(f.wonderTimers)) {
        f.wonderTimers = { terracottaSec: 0 };
      } else {
        if (typeof f.wonderTimers.terracottaSec !== 'number' || !Number.isFinite(f.wonderTimers.terracottaSec) || f.wonderTimers.terracottaSec < 0) {
          f.wonderTimers.terracottaSec = 0;
        }
      }
    }
    const validAliveCivUnitIdsInSim = new Set();
    const validAliveTransportIds = new Set();
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || typeof u !== 'object' || u.id == null) continue;
      const alive = u.action !== 'dead' && (typeof u.hp !== 'number' || u.hp > 0);
      if (alive) {
        validAliveCivUnitIdsInSim.add(u.id);
        if (u.typeId === 'transport_ship') validAliveTransportIds.add(u.id);
      }
    }
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || typeof u !== 'object') continue;
      if (u.formation !== undefined && u.formation !== 'line' && u.formation !== 'wedge' && u.formation !== 'box' && u.formation !== 'scattered') {
        u.formation = 'box';
      }
      if (u.targetDeerId === undefined) {
        u.targetDeerId = null;
      } else if (u.targetDeerId !== null && !validDeerIds.has(u.targetDeerId)) {
        u.targetDeerId = null;
        if (u.action === 'attack') u.action = 'idle';
      }
      if (!u.inventory || typeof u.inventory !== 'object' || Array.isArray(u.inventory)) {
        const eraIdx = factionEraById.get(u.factionId) ?? 0;
        u.inventory = getDefaultUnitInventory(u.typeId, eraIdx);
      } else {
        for (let s = 0; s < UNIT_INVENTORY_SLOTS.length; s++) {
          const slot = UNIT_INVENTORY_SLOTS[s];
          if (u.inventory[slot] !== undefined && u.inventory[slot] !== null && typeof u.inventory[slot] !== 'string') {
            delete u.inventory[slot];
          }
        }
      }
      if (u.typeId === 'transport_ship') {
        if (!Array.isArray(u.passengers)) {
          u.passengers = [];
        } else {
          const seenP = new Set();
          const cleanedP = [];
          for (let p = 0; p < u.passengers.length; p++) {
            const pid = u.passengers[p];
            const okId = (typeof pid === 'number' && Number.isFinite(pid)) || (typeof pid === 'string' && pid.length > 0);
            if (!okId || pid === u.id || seenP.has(pid) || !validAliveCivUnitIdsInSim.has(pid)) continue;
            seenP.add(pid);
            cleanedP.push(pid);
          }
          u.passengers = cleanedP;
        }
      }
      if (u.embarkedIn === undefined) {
        u.embarkedIn = null;
      } else if (u.embarkedIn !== null && !validAliveTransportIds.has(u.embarkedIn)) {
        u.embarkedIn = null;
        if (u.action === 'riding' && u.vehicleId == null && u.ridingSplineVehicleId == null) {
          u.action = 'idle';
        }
      }
      if (u.kills !== undefined) {
        u.kills = typeof u.kills === 'number' && Number.isFinite(u.kills) && u.kills >= 0 ? Math.floor(u.kills) : 0;
      }
      if (u.veterancyRank !== undefined) {
        u.veterancyRank =
          typeof u.veterancyRank === 'number' && Number.isFinite(u.veterancyRank)
            ? Math.max(0, Math.min(2, Math.floor(u.veterancyRank)))
            : 0;
      }
      if (u.ridingSplineVehicleId === undefined) {
        u.ridingSplineVehicleId = null;
      } else if (u.ridingSplineVehicleId !== null) {
        const idValid =
          (typeof u.ridingSplineVehicleId === 'number' && Number.isFinite(u.ridingSplineVehicleId)) ||
          (typeof u.ridingSplineVehicleId === 'string' && u.ridingSplineVehicleId.length > 0);
        if (!idValid || (hasSplineNet && !validSplineVehIds.has(u.ridingSplineVehicleId))) {
          u.ridingSplineVehicleId = null;
          if (u.action === 'riding' && u.vehicleId == null && u.embarkedIn == null) {
            u.action = 'idle';
          }
        }
      }
      if (u.tradeRoute !== undefined && u.tradeRoute !== null) {
        if (typeof u.tradeRoute !== 'object' || Array.isArray(u.tradeRoute)) {
          u.tradeRoute = null;
        } else {
          const tr = u.tradeRoute;
          const fromOk = (typeof tr.fromId === 'number' && Number.isFinite(tr.fromId)) || (typeof tr.fromId === 'string' && tr.fromId.length > 0);
          const toOk = (typeof tr.toId === 'number' && Number.isFinite(tr.toId)) || (typeof tr.toId === 'string' && tr.toId.length > 0);
          if (!fromOk || !toOk) {
            u.tradeRoute = null;
          } else {
            u.tradeRoute = {
              fromId: tr.fromId,
              toId: tr.toId,
              leg: tr.leg === 'return' ? 'return' : 'outbound',
              goldEarned: typeof tr.goldEarned === 'number' && Number.isFinite(tr.goldEarned) && tr.goldEarned >= 0 ? tr.goldEarned : 0,
            };
          }
        }
      }
      if (u.isSubmerged !== undefined) {
        u.isSubmerged = Boolean(u.isSubmerged);
      }
      for (const tk of ['revealedUntilTick', 'spyCooldownUntilTick', 'sortieCooldownUntilTick']) {
        if (u[tk] !== undefined) {
          u[tk] = typeof u[tk] === 'number' && Number.isFinite(u[tk]) && u[tk] >= 0 ? Math.floor(u[tk]) : 0;
        }
      }
    }
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || typeof b !== 'object') continue;
      for (const bk of ['sabotagedUntilTick', 'productionStunTicks', 'missileCooldownUntilTick']) {
        if (b[bk] !== undefined) {
          b[bk] = typeof b[bk] === 'number' && Number.isFinite(b[bk]) && b[bk] >= 0 ? Math.floor(b[bk]) : 0;
        }
      }
      if (b.rallyPoint !== undefined) {
        if (
          b.rallyPoint &&
          typeof b.rallyPoint === 'object' &&
          Number.isFinite(b.rallyPoint.x) &&
          Number.isFinite(b.rallyPoint.y)
        ) {
          b.rallyPoint = { x: b.rallyPoint.x, y: b.rallyPoint.y };
        } else {
          delete b.rallyPoint;
        }
      }
    }
    const expectedTerrLen = state.map && Number.isInteger(state.map.width) && Number.isInteger(state.map.height)
      ? state.map.width * state.map.height
      : 0;
    if (state.civTerritory !== undefined) {
      if (!Array.isArray(state.civTerritory) || (expectedTerrLen > 0 && state.civTerritory.length !== expectedTerrLen)) {
        state.civTerritory = null;
        state.civTerritoryDirty = true;
      }
    }
    if (state.civStats !== undefined && state.civStats !== null) {
      if (typeof state.civStats !== 'object' || Array.isArray(state.civStats)) {
        state.civStats = {
          transitBoardings: 0,
          transitDeliveries: 0,
          transitCommerceGold: 0,
          transitCargoDelivered: 0,
          resourcesGathered: 0,
          unitsTrained: 0,
          battlesWon: 0,
          tradeGoldEarned: 0,
          deerHunted: 0,
        };
      } else {
        for (const sk of [
          'transitBoardings',
          'transitDeliveries',
          'transitCommerceGold',
          'transitCargoDelivered',
          'resourcesGathered',
          'unitsTrained',
          'battlesWon',
          'tradeGoldEarned',
          'deerHunted',
        ]) {
          if (state.civStats[sk] !== undefined && (typeof state.civStats[sk] !== 'number' || !Number.isFinite(state.civStats[sk]) || state.civStats[sk] < 0)) {
            state.civStats[sk] = 0;
          }
        }
      }
    }
    let maxCivId = 0;
    // Resource nodes are numbered apart from nextCivId (a fresh campaign has trees above it). Counting them when the
    // save has its own counter made every unit born after a load get another id than without the save, so the two
    // games drifted apart. Only a save without a counter needs them.
    const hasCounter = Number.isInteger(state.nextCivId) && state.nextCivId > 0;
    const idSources = [state.civFactions, state.civBuildings, state.civUnits, hasCounter ? [] : state.civResources, state.civGame, state.civProjectiles];
    if (Array.isArray(state.civRts.unifiedCrafts)) idSources.push(state.civRts.unifiedCrafts);
    for (const arr of idSources) {
      for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (item && typeof item.id === 'number' && Number.isFinite(item.id) && item.id > maxCivId) {
          maxCivId = Math.floor(item.id);
        }
      }
    }
    const curNextCivId = typeof state.nextCivId === 'number' && Number.isFinite(state.nextCivId)
      ? Math.floor(state.nextCivId)
      : 1;
    state.nextCivId = Math.max(1, curNextCivId, maxCivId + 1);
  }
  // Harden Layer 2 free-form spline road/rail network only when present.
  if (hasSplineNet) {
    if (typeof state.splineNet !== 'object' || Array.isArray(state.splineNet)) {
      state.splineNet = { nodes: [], segments: [], vehicles: [], nextNodeId: 1, nextSegId: 1, nextVehId: 1 };
    } else {
      const sn = state.splineNet;
      if (!Array.isArray(sn.nodes)) sn.nodes = [];
      if (!Array.isArray(sn.segments)) sn.segments = [];
      if (!Array.isArray(sn.vehicles)) sn.vehicles = [];
      let maxNodeId = 0;
      const validNodeIds = new Set();
      const cleanNodes = [];
      for (let i = 0; i < sn.nodes.length; i++) {
        const n = sn.nodes[i];
        if (!n || typeof n !== 'object') continue;
        if (typeof n.id !== 'number' || !Number.isFinite(n.id)) continue;
        if (typeof n.x !== 'number' || !Number.isFinite(n.x)) continue;
        if (typeof n.y !== 'number' || !Number.isFinite(n.y)) continue;
        const nid = Math.floor(n.id);
        if (validNodeIds.has(nid)) continue;
        n.id = nid;
        n.z = typeof n.z === 'number' && Number.isFinite(n.z) ? n.z : 0;
        if (!Array.isArray(n.segIds)) n.segIds = [];
        validNodeIds.add(nid);
        cleanNodes.push(n);
        if (nid > maxNodeId) maxNodeId = nid;
      }
      sn.nodes = cleanNodes;

      let maxSegId = 0;
      const validSegIds = new Set();
      const cleanSegments = [];
      for (let i = 0; i < sn.segments.length; i++) {
        const s = sn.segments[i];
        if (!s || typeof s !== 'object') continue;
        if (typeof s.id !== 'number' || !Number.isFinite(s.id)) continue;
        const sid = Math.floor(s.id);
        if (validSegIds.has(sid)) continue;
        const fromId = s.fromNodeId ?? s.a;
        const toId = s.toNodeId ?? s.b;
        if (!validNodeIds.has(fromId) || !validNodeIds.has(toId) || fromId === toId) continue;
        s.id = sid;
        s.fromNodeId = fromId;
        s.toNodeId = toId;
        if (s.isBridge !== undefined) s.isBridge = Boolean(s.isBridge);
        if (s.elevated !== undefined) s.elevated = Boolean(s.elevated);
        validSegIds.add(sid);
        cleanSegments.push(s);
        if (sid > maxSegId) maxSegId = sid;
      }
      sn.segments = cleanSegments;

      for (let i = 0; i < sn.nodes.length; i++) {
        sn.nodes[i].segIds = sn.nodes[i].segIds.filter((sid) => validSegIds.has(sid));
      }

      let validAliveCivUnitIds = null;
      if (hasCivRts && Array.isArray(state.civUnits)) {
        validAliveCivUnitIds = new Set();
        for (let i = 0; i < state.civUnits.length; i++) {
          const u = state.civUnits[i];
          if (u && u.action !== 'dead' && u.id != null) validAliveCivUnitIds.add(u.id);
        }
      }
      let maxVehId = 0;
      const cleanVehicles = [];
      for (let i = 0; i < sn.vehicles.length; i++) {
        const v = sn.vehicles[i];
        if (!v || typeof v !== 'object') continue;
        if (typeof v.id === 'number' && Number.isFinite(v.id) && v.id > maxVehId) maxVehId = Math.floor(v.id);
        v.x = typeof v.x === 'number' && Number.isFinite(v.x) ? v.x : 0;
        v.y = typeof v.y === 'number' && Number.isFinite(v.y) ? v.y : 0;
        v.speed = typeof v.speed === 'number' && Number.isFinite(v.speed) && v.speed > 0 ? v.speed : 0.12;
        v.distOnHop = typeof v.distOnHop === 'number' && Number.isFinite(v.distOnHop) && v.distOnHop >= 0 ? v.distOnHop : 0;
        v.hopIndex = typeof v.hopIndex === 'number' && Number.isFinite(v.hopIndex) && v.hopIndex >= 0 ? Math.floor(v.hopIndex) : 0;
        if (Array.isArray(v.routeNodeIds)) {
          v.routeNodeIds = v.routeNodeIds.filter((nid) => validNodeIds.has(nid));
        } else {
          v.routeNodeIds = [];
        }
        if (Array.isArray(v.hops)) {
          const hasBrokenHop = v.hops.some((h) => !h || typeof h !== 'object' || !validSegIds.has(h.segmentId));
          if (hasBrokenHop) {
            v.hops = [];
            v.hopIndex = 0;
            v.distOnHop = 0;
          }
        } else {
          v.hops = [];
          v.hopIndex = 0;
          v.distOnHop = 0;
        }
        if (v._arrivalsPending !== undefined) {
          v._arrivalsPending =
            typeof v._arrivalsPending === 'number' && Number.isFinite(v._arrivalsPending) && v._arrivalsPending >= 0
              ? Math.floor(v._arrivalsPending)
              : 0;
        }
        if (v.factionId !== undefined && v.factionId !== null) {
          const okFid =
            (typeof v.factionId === 'number' && Number.isFinite(v.factionId)) ||
            (typeof v.factionId === 'string' && v.factionId.length > 0);
          if (!okFid) v.factionId = 1;
        }
        if (!Array.isArray(v.passengers)) {
          v.passengers = [];
        } else {
          const seen = new Set();
          const cleaned = [];
          for (let p = 0; p < v.passengers.length; p++) {
            const pid = v.passengers[p];
            const validId =
              (typeof pid === 'number' && Number.isFinite(pid)) ||
              (typeof pid === 'string' && pid.length > 0);
            if (!validId || seen.has(pid)) continue;
            if (validAliveCivUnitIds && !validAliveCivUnitIds.has(pid)) continue;
            seen.add(pid);
            cleaned.push(pid);
          }
          v.passengers = cleaned;
        }
        cleanVehicles.push(v);
      }
      sn.vehicles = cleanVehicles;
      sn.nextNodeId = Math.max(1, Number.isFinite(sn.nextNodeId) ? Math.floor(sn.nextNodeId) : 1, maxNodeId + 1);
      sn.nextSegId = Math.max(1, Number.isFinite(sn.nextSegId) ? Math.floor(sn.nextSegId) : 1, maxSegId + 1);
      sn.nextVehId = Math.max(1, Number.isFinite(sn.nextVehId) ? Math.floor(sn.nextVehId) : 1, maxVehId + 1);
    }
  }
  if (!state.hasZones) {
    for (let i = 0; i < state.map.tiles.length; i++) {
      if (state.map.tiles[i].zone) { state.hasZones = true; break; }
    }
  }
  return state;
}
