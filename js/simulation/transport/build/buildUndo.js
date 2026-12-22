/**
 * Deterministic build undo stack (Ctrl+Z) for construction commands.
 * Pure simulation module — no DOM, no Math.random, no UI/renderer imports.
 *
 * `state.undoStack` is created lazily on first `recordBuildUndo` call so baseline
 * world-hashes of untouched games remain completely unchanged.
 */
import { inBounds } from '../../world/map.js';
import { companyById, tileOwnerId, RIVAL_OWNED } from '../../core/owner.js';
import { invalidateBlocks } from '../signals/signals.js';
import { clearTileReservation } from '../signals/pathSignals.js';
import { refundGoods, scaleGoods } from '../../company/campaignEconomy.js';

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
export function recordBuildUndo(state, company, label, snapshot, cashBefore, extra = null) {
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
    companyId: state.activeCompanyId ?? null,
    peerId: state._activePeerId ?? null,
    cashBefore: typeof cashBefore === 'number' ? cashBefore : cashAfter,
    cashAfter,
    snapshot: tiles,
    // Staged infrastructure job queued by this command (campaign direct payment): undo cancels it and
    // returns the goods paid out of the faction stockpile.
    ...(extra && extra.jobId != null ? { jobId: extra.jobId } : {}),
    ...(extra && extra.jobIds && extra.jobIds.length > 1 ? { jobIds: [...extra.jobIds] } : {}),
    ...(extra && extra.goods ? { goods: { ...extra.goods } } : {}),
  };
  state.undoStack.push(entry);
  if (state.undoStack.length > MAX_UNDO_ENTRIES) {
    state.undoStack.splice(0, state.undoStack.length - MAX_UNDO_ENTRIES);
  }
  return entry;
}

/** Ids of the construction jobs an undo entry queued. */
function entryJobIds(entry) {
  return entry.jobIds || (entry.jobId != null ? [entry.jobId] : []);
}

/**
 * A job's payment was (partly) returned outside undo (cancel, failure, already built): take it off the undo
 * entry that queued the job so it is never returned twice. `closed` means the job will never build; an entry
 * with nothing else left to reverse is removed.
 *
 * @param {object} state
 * @param {number} jobId
 * @param {number} money amount no longer refundable by undo
 * @param {Record<string,number>|null|undefined} goods goods no longer refundable by undo
 * @param {boolean} closed
 */
export function settleUndoJob(state, jobId, money, goods, closed) {
  const stack = state && state.undoStack;
  if (!Array.isArray(stack)) return;
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    const ids = entry ? entryJobIds(entry) : [];
    if (!ids.includes(jobId)) continue;
    entry.cashAfter = (typeof entry.cashAfter === 'number' ? entry.cashAfter : entry.cashBefore) + (money || 0);
    if (entry.goods && goods) {
      for (const [resId, qty] of Object.entries(goods)) {
        const rest = (entry.goods[resId] || 0) - qty;
        if (rest > 0) entry.goods[resId] = rest;
        else delete entry.goods[resId];
      }
      if (!Object.keys(entry.goods).length) delete entry.goods;
    }
    if (!closed) continue;
    const rest = ids.filter((id) => id !== jobId);
    delete entry.jobId;
    delete entry.jobIds;
    if (rest.length) {
      entry.jobId = rest[0];
      if (rest.length > 1) entry.jobIds = rest;
    } else if (entry.cashBefore - entry.cashAfter <= 0 && !entry.goods) {
      stack.splice(i, 1);
    }
  }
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
  const callerCompanyId = state.activeCompanyId ?? null;
  const callerPeerId = state._activePeerId ?? null;
  let matchIdx = -1;
  for (let i = state.undoStack.length - 1; i >= 0; i--) {
    const cand = state.undoStack[i];
    if (!cand) continue;
    if ((cand.companyId ?? null) !== callerCompanyId) continue;
    if (callerPeerId !== null && (cand.peerId ?? null) !== callerPeerId) continue;
    matchIdx = i;
    break;
  }
  if (matchIdx < 0) {
    return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: 'Nothing to undo' };
  }
  const entry = state.undoStack[matchIdx];
  const map = state.map;

  if (map && Array.isArray(entry.snapshot) && entry.snapshot.length > 0) {
    const snapIdxSet = new Set();
    for (let i = 0; i < entry.snapshot.length; i++) {
      const rec = entry.snapshot[i];
      if (!rec) continue;
      snapIdxSet.add(rec.idx);
      const tile = map.tiles[rec.idx];
      if (!tile) continue;
      const tOwner = tileOwnerId(tile);
      if ((tile.owner === 'rival' && tile.rivalId == null && callerCompanyId == null) || (tOwner !== undefined && tOwner !== callerCompanyId)) {
        return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: RIVAL_OWNED };
      }
    }
    const vehicles = Array.isArray(state.vehicles) ? state.vehicles : [];
    const W = map.width;
    const H = map.height;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v) continue;
      const vx = Math.floor(v.x);
      const vy = Math.floor(v.y);
      if (vx >= 0 && vy >= 0 && vx < W && vy < H && snapIdxSet.has(vy * W + vx)) {
        return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: 'Cannot undo while a vehicle occupies these tiles' };
      }
      if (Number.isInteger(v.tileIdx) && snapIdxSet.has(v.tileIdx)) {
        return { ok: false, label: null, restoredTiles: 0, refunded: 0, error: 'Cannot undo while a vehicle occupies these tiles' };
      }
    }
  }

  state.undoStack.splice(matchIdx, 1);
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

  if (map && Array.isArray(entry.snapshot)) {
    for (let i = 0; i < entry.snapshot.length; i++) {
      const rec = entry.snapshot[i];
      if (rec && Number.isInteger(rec.idx)) clearTileReservation(state, rec.idx);
    }
    invalidateBlocks(state);
  }

  if (removedCityIds.size > 0) {
    if (Array.isArray(state.cityBuildings)) {
      state.cityBuildings = state.cityBuildings.filter((b) => b && !removedCityIds.has(b.id));
    }
    if (state.factoryConduits && Array.isArray(state.factoryConduits.links)) {
      state.factoryConduits.links = state.factoryConduits.links.filter(
        (l) => l && !removedCityIds.has(l.fromId) && !removedCityIds.has(l.toId)
      );
    }
    if (state.construction && Array.isArray(state.construction.offices)) {
      state.construction.offices = state.construction.offices.filter(
        (o) => o && (o.buildingId == null || !removedCityIds.has(o.buildingId))
      );
    }
    if (state.construction && Array.isArray(state.construction.railOffices)) {
      state.construction.railOffices = state.construction.railOffices.filter(
        (o) => o && (o.buildingId == null || !removedCityIds.has(o.buildingId))
      );
    }
  }

  // Staged jobs queued by this command: undo cancels the open ones and refunds their price and goods in
  // proportion to the work not yet done. Completed jobs had their tiles restored above and are refunded in full.
  // (Cancelled and failed jobs were already taken off the entry by settleUndoJob.)
  const comp = companyById(state, callerCompanyId) || company || state.company;
  // Refund exactly what this build cost (cash before -> after the build). Using the cash NOW would refund every
  // purchase made since (build $450, buy a $50,000 vehicle, undo -> $50,450) and swallow income earned since.
  // Entries saved before cashAfter existed keep the old rule.
  const spent = typeof entry.cashAfter === 'number'
    ? entry.cashBefore - entry.cashAfter
    : entry.cashBefore - readCompanyCash(comp);
  let refunded = Math.max(0, spent);
  const goodsBack = entry.goods ? { ...entry.goods } : null;
  const jobs = state.construction && Array.isArray(state.construction.jobs) ? state.construction.jobs : null;
  for (const jobId of jobs ? entryJobIds(entry) : []) {
    const jIdx = state.construction.jobs.findIndex((j) => j && j.id === jobId && (j.status === 'active' || j.status === 'paused'));
    if (jIdx < 0) continue;
    const [job] = state.construction.jobs.splice(jIdx, 1);
    state.construction.canceled = (state.construction.canceled || 0) + 1;
    const done = 1 - Math.max(0, Math.min(1, 1 - (Number(job.progress) || 0)));
    const paid = Math.max(0, Number(job.moneyPaid ?? refunded) || 0);
    refunded -= paid - Math.round(paid * (1 - done));
    if (goodsBack && job.goodsPaid) {
      const back = scaleGoods(job.goodsPaid, 1 - done);
      for (const [resId, qty] of Object.entries(job.goodsPaid)) goodsBack[resId] = (goodsBack[resId] || 0) - (qty - (back[resId] || 0));
    }
  }
  refunded = Math.round(Math.max(0, refunded));
  if (refunded > 0) refundCompanyCash(comp, refunded);
  let goodsRefunded = null;
  if (goodsBack) {
    goodsRefunded = scaleGoods(goodsBack, 1);
    refundGoods(state, goodsRefunded);
  }

  return {
    ok: true,
    label: entry.label,
    restoredTiles,
    refunded,
    ...(goodsRefunded ? { goodsRefunded } : {}),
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
