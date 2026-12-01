/**
 * Deterministic build undo stack (Ctrl+Z) for construction commands.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.undoStack` is created lazily on first `recordBuildUndo` call so baseline
 * world-hashes of untouched games remain completely unchanged.
 */
import { inBounds } from './map.js';

/** Maximum number of undo entries retained on `state.undoStack`. */
export const MAX_UNDO_ENTRIES = 30;

/** Deterministic deep clone for plain tile field values (primitives, arrays, plain objects). */
function cloneValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map(cloneValue);
  const out = {};
  const keys = Object.keys(val);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    out[k] = cloneValue(val[k]);
  }
  return out;
}

/** Read current company cash (supports both repo `company.money` and `company.cash`). */
function readCompanyCash(company) {
  if (!company) return 0;
  if (typeof company.money === 'number') return company.money;
  if (typeof company.cash === 'number') return company.cash;
  return 0;
}

/** Refund `amount` to `company` and reconcile current monthly ledger if present. */
function refundCompanyCash(company, amount) {
  if (!company || amount <= 0) return;
  if (typeof company.money === 'number') {
    company.money += amount;
    if (company.ledger && company.ledger.current) {
      const cur = company.ledger.current;
      if (typeof cur.expenses === 'number') cur.expenses = Math.max(0, cur.expenses - amount);
      if (cur.byType && typeof cur.byType.construction === 'number') {
        cur.byType.construction = Math.max(0, cur.byType.construction - amount);
      }
    }
  } else if (typeof company.cash === 'number') {
    company.cash += amount;
  }
}

/**
 * Capture a reversible snapshot of all tile fields (road, rail, signals, terrain,
 * building, highway, roundabout, trafficControl, oneWay, owner, etc.) for the given coordinates.
 * Deduplicates coordinates and skips out-of-bounds entries.
 *
 * @param {object} state game state containing `map`
 * @param {{x:number,y:number}[]} coords affected tile coordinates
 * @returns {{x:number,y:number,idx:number,data:object}[]} snapshot entries
 */
export function captureTileRegion(state, coords) {
  const map = state && state.map;
  if (!map || !Array.isArray(coords) || coords.length === 0) return [];
  const seen = new Set();
  const snapshot = [];
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    if (!c || !inBounds(map, c.x, c.y)) continue;
    const idx = c.y * map.width + c.x;
    if (seen.has(idx)) continue;
    seen.add(idx);
    const tile = map.tiles[idx];
    snapshot.push({
      x: c.x,
      y: c.y,
      idx,
      data: cloneValue(tile),
    });
  }
  return snapshot;
}

/**
 * Record a reversible build action on `state.undoStack` (lazily created on first call).
 * Trims oldest entries beyond `MAX_UNDO_ENTRIES`.
 *
 * @param {object} state game state
 * @param {object} company company that performed the build
 * @param {string} label human-readable action label (e.g. 'Build 3x3 Roundabout')
 * @param {Array|{tiles:Array}} snapshot snapshot from `captureTileRegion`
 * @param {number} cashBefore company cash/money immediately before the build
 * @returns {object} the recorded undo entry
 */
export function recordBuildUndo(state, company, label, snapshot, cashBefore) {
  if (!state) return null;
  if (!Array.isArray(state.undoStack)) state.undoStack = [];
  const comp = company || state.company;
  const cashAfter = readCompanyCash(comp);
  const tiles = Array.isArray(snapshot) ? snapshot : (snapshot && Array.isArray(snapshot.tiles) ? snapshot.tiles : []);
  const prev = state.undoStack.length > 0 ? state.undoStack[state.undoStack.length - 1] : null;
  const entry = {
    id: prev ? prev.id + 1 : 1,
    label: label || 'Build',
    tick: state.tick || 0,
    cashBefore: typeof cashBefore === 'number' ? cashBefore : cashAfter,
    cashAfter,
    snapshot: tiles,
  };
  state.undoStack.push(entry);
  if (state.undoStack.length > MAX_UNDO_ENTRIES) {
    state.undoStack.splice(0, state.undoStack.length - MAX_UNDO_ENTRIES);
  }
  return entry;
}

/**
 * Undo the most recent build action: restores all captured tiles in-place and refunds
 * the build's own cost (`cashBefore - cashAfter` of the entry, clamped to >= 0).
 *
 * @param {object} state game state
 * @param {object} [company] company to refund (defaults to `state.company`)
 * @returns {{ok:boolean,label:string|null,restoredTiles:number,refunded:number,error?:string}}
 */
export function undoLastBuild(state, company) {
  if (!state || !Array.isArray(state.undoStack) || state.undoStack.length === 0) {
    return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: 'Nothing to undo' };
  }
  const entry = state.undoStack.pop();
  const map = state.map;
  let restoredTiles = 0;
  const removedCityIds = new Set();

  if (map && Array.isArray(entry.snapshot)) {
    for (let i = 0; i < entry.snapshot.length; i++) {
      const rec = entry.snapshot[i];
      const tile = map.tiles[rec.idx];
      if (!tile) continue;
      if (tile.building && tile.building.type === 'city' && tile.building.id != null) {
        const snapB = rec.data && rec.data.building;
        if (!snapB || snapB.type !== 'city' || snapB.id !== tile.building.id) {
          removedCityIds.add(tile.building.id);
        }
      }
      // Remove any keys added after the snapshot was captured
      const existingKeys = Object.keys(tile);
      for (let k = 0; k < existingKeys.length; k++) {
        if (!(existingKeys[k] in rec.data)) delete tile[existingKeys[k]];
      }
      // Restore all snapshotted fields
      const snapKeys = Object.keys(rec.data);
      for (let k = 0; k < snapKeys.length; k++) {
        const key = snapKeys[k];
        tile[key] = cloneValue(rec.data[key]);
      }
      restoredTiles++;
    }
  }

  if (removedCityIds.size > 0 && Array.isArray(state.cityBuildings)) {
    state.cityBuildings = state.cityBuildings.filter((b) => b && !removedCityIds.has(b.id));
  }

  const comp = company || state.company;
  // Refund exactly what this build cost (cash before -> after the build). Using the cash NOW would refund every
  // purchase made since (build $450, buy a $50,000 vehicle, undo -> $50,450) and swallow income earned since.
  // Entries saved before cashAfter existed keep the old rule.
  const spent = typeof entry.cashAfter === 'number'
    ? entry.cashBefore - entry.cashAfter
    : entry.cashBefore - readCompanyCash(comp);
  const refunded = Math.max(0, spent);
  if (refunded > 0) refundCompanyCash(comp, refunded);

  return {
    ok: true,
    label: entry.label,
    restoredTiles,
    refunded,
  };
}

/**
 * Return lightweight metadata for UI display without mutating `state`.
 *
 * @param {object} state game state
 * @returns {{index:number,id:number,label:string,tick:number,tileCount:number,cost:number}[]}
 */
export function getUndoHistory(state) {
  if (!state || !Array.isArray(state.undoStack)) return [];
  return state.undoStack.map((entry, index) => ({
    index,
    id: entry.id,
    label: entry.label,
    tick: entry.tick,
    tileCount: Array.isArray(entry.snapshot) ? entry.snapshot.length : 0,
    cost: Math.max(0, (entry.cashBefore || 0) - (entry.cashAfter || 0)),
  }));
}
