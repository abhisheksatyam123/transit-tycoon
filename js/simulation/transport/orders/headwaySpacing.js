import { ownerMismatch, RIVAL_OWNED } from '../../core/owner.js';
/**
 * Metro & Bus Auto-Headway Spacing (Round 20 Track 3).
 * Pure deterministic simulation module — no DOM, no Math.random, no UI/renderer/worker imports.
 *
 * Groups active transit vehicles sharing a line (by `v.groupId` or shared station-order signature),
 * measures loop headway & bunching deterministically from `(orderIndex, distance to next station)`,
 * and applies graduated, capped hold ticks (`headwayHoldTicks` / `waitTicks`) to trailing bunched
 * vehicles so they separate naturally at stations without teleporting or becoming lost.
 */
import { findStation, manhattan } from '../../core/state.js';

/** Bunching threshold: a line with >= 2 vehicles is bunched when bunchingRatio > 0.45. */
export const BUNCHING_THRESHOLD = 0.45;

/** Default maximum hold ticks assigned to any single vehicle during auto-spacing. */
export const MAX_HEADWAY_HOLD_TICKS = 60;

/** Fallback leg length (tiles) when station coordinates are unavailable. */
const DEFAULT_LEG_TILES = 10;

/** Fallback vehicle speed (tiles/tick) when `v.maxSpeed` is absent or non-positive. */
const DEFAULT_SPEED_TILES_PER_TICK = 0.2;

/** Estimated station dwell ticks per stop used when estimating loop cycle time. */
const EST_DWELL_TICKS_PER_STOP = 10;

const TRANSIT_KINDS = new Set(['train', 'bus', 'tram', 'metro']);

/** Clamp value to [min, max]. */
function clamp(value, min, max) {
  return value < min ? min : (value > max ? max : value);
}

/** Deterministic comparator for numeric or string IDs. */
function compareIds(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : (sa > sb ? 1 : 0);
}

/** Resolve transit kind ('metro' | 'bus' | 'tram' | 'train') or null for non-transit vehicles. */
function resolveTransitKind(v) {
  if (!v || typeof v !== 'object') return null;
  if (v.kind === 'metro' || v.isMetro || v.metro) return 'metro';
  if (v.kind === 'bus') return 'bus';
  if (v.kind === 'tram') return 'tram';
  if (v.kind === 'train') return 'train';
  if (v.kind === 'road') {
    if (v.roadType === 'bus') return 'bus';
    if (v.roadType === 'tram') return 'tram';
    if (!v.roadType && (v.cargoId === 'PASS' || v.cargoId == null)) return 'bus';
    return null;
  }
  return null;
}

/** Extract ordered station orders (excluding depot & conditional orders) for a vehicle. */
function stationOrdersOf(v) {
  if (!v || !Array.isArray(v.orders)) return [];
  const out = [];
  for (let i = 0; i < v.orders.length; i++) {
    const o = v.orders[i];
    if (o && o.stationId != null && !o.cond && o.depotId == null && o.depot !== 'nearest') {
      out.push(o);
    }
  }
  return out;
}

/** True when a vehicle is an active (non-depot, non-crashed) transit vehicle with >= 2 station orders. */
function isActiveTransitVehicle(v) {
  if (!v || typeof v !== 'object') return false;
  if (v.state === 'depot' || v.state === 'crashed') return false;
  if (stationOrdersOf(v).length < 2) return false;
  return resolveTransitKind(v) !== null;
}

/** Deterministic line key for a vehicle: `group:<groupId>` or `orders:<stationId,...>`. */
function lineKeyOf(v) {
  if (v.groupId != null) return `group:${v.groupId}`;
  const sig = stationOrdersOf(v).map((o) => o.stationId).join(',');
  return `orders:${sig}`;
}

/** Safe station lookup that handles partial/mock state objects without throwing. */
function lookupStation(state, stationId) {
  if (!state || !Array.isArray(state.stations) || stationId == null) return null;
  return findStation(state, stationId);
}

/** Extract station coordinates `{ x, y }` or null. */
function stationCoords(st) {
  if (!st || typeof st !== 'object') return null;
  if (typeof st.x === 'number' && typeof st.y === 'number') return { x: st.x, y: st.y };
  if (Array.isArray(st.tiles) && st.tiles.length > 0) {
    const t = st.tiles[0];
    if (t && typeof t.x === 'number' && typeof t.y === 'number') return { x: t.x, y: t.y };
  }
  return null;
}

/**
 * Resolve the index into `stationOrders` corresponding to `v.orderIndex`.
 * Handles mixed order lists containing depot or conditional orders.
 */
function currentStationOrderIndex(v, stationOrders) {
  const n = stationOrders.length;
  if (n === 0) return 0;
  const rawOrders = Array.isArray(v.orders) ? v.orders : [];
  if (rawOrders.length === 0) return 0;
  const rawIdx = ((Math.floor(v.orderIndex || 0) % rawOrders.length) + rawOrders.length) % rawOrders.length;
  // Walk forward from rawIdx until hitting a station order
  for (let step = 0; step < rawOrders.length; step++) {
    const o = rawOrders[(rawIdx + step) % rawOrders.length];
    if (o && o.stationId != null && !o.cond && o.depotId == null && o.depot !== 'nearest') {
      const idx = stationOrders.indexOf(o);
      if (idx >= 0) return idx;
    }
  }
  return rawIdx % n;
}

/**
 * Compute leg lengths and total loop distance (in tiles) for a list of station orders.
 */
function loopGeometry(state, stationOrders) {
  const n = stationOrders.length;
  const legLengths = new Array(n);
  const cumDist = new Array(n);
  let totalDist = 0;

  for (let k = 0; k < n; k++) {
    cumDist[k] = totalDist;
    const prevOrder = stationOrders[(k - 1 + n) % n];
    const nextOrder = stationOrders[k];
    const prevPos = stationCoords(lookupStation(state, prevOrder.stationId));
    const nextPos = stationCoords(lookupStation(state, nextOrder.stationId));
    const dist = (prevPos && nextPos)
      ? Math.max(1, manhattan(prevPos.x, prevPos.y, nextPos.x, nextPos.y))
      : DEFAULT_LEG_TILES;
    legLengths[k] = dist;
    totalDist += dist;
  }

  return { legLengths, cumDist, totalDist: Math.max(1, totalDist) };
}

/**
 * Measure a vehicle's normalized progress along its station loop in `[0, 1)`
 * deterministically from `(orderIndex, distance to next station)`.
 */
function vehicleLoopProgress(state, v) {
  const stationOrders = stationOrdersOf(v);
  const n = stationOrders.length;
  if (n === 0) return 0;

  const { legLengths, cumDist, totalDist } = loopGeometry(state, stationOrders);
  const k = currentStationOrderIndex(v, stationOrders);
  const legLen = legLengths[k];
  const nextPos = stationCoords(lookupStation(state, stationOrders[k].stationId));

  let legFrac = 0;
  if (nextPos && typeof v.tx === 'number' && typeof v.ty === 'number') {
    const distToNext = manhattan(v.tx, v.ty, nextPos.x, nextPos.y);
    legFrac = clamp(1 - distToNext / legLen, 0, 1);
  } else if (typeof v.progress === 'number') {
    legFrac = clamp(v.progress, 0, 1);
  }

  const posDist = cumDist[k] + legFrac * legLen;
  const normalized = (posDist / totalDist) % 1;
  return normalized < 0 ? normalized + 1 : normalized;
}

/**
 * Compute headway metrics from an array of normalized loop positions in `[0, 1)`.
 */
function computeHeadwayFromPositions(positions) {
  const count = positions.length;
  if (count === 0) {
    return { count: 0, avgGap: 0, minGap: 0, maxGap: 0, bunchingRatio: 0, bunched: false };
  }
  if (count === 1) {
    return { count: 1, avgGap: 1, minGap: 1, maxGap: 1, bunchingRatio: 0, bunched: false };
  }

  const sorted = positions.slice().sort((a, b) => a - b);
  let minGap = Infinity;
  let maxGap = -Infinity;

  for (let i = 0; i < count; i++) {
    const gap = i < count - 1
      ? sorted[i + 1] - sorted[i]
      : (1 - sorted[count - 1]) + sorted[0];
    if (gap < minGap) minGap = gap;
    if (gap > maxGap) maxGap = gap;
  }

  const avgGap = 1 / count;
  const bunchingRatio = clamp(1 - (minGap / avgGap), 0, 1);
  const bunched = count >= 2 && bunchingRatio > BUNCHING_THRESHOLD;

  return { count, avgGap, minGap, maxGap, bunchingRatio, bunched };
}

/**
 * Group active (non-depot) transit vehicles (`train`, `bus`, `tram`, `metro` with >= 2 station orders)
 * either by `v.groupId` or by shared order station-ID signature (`orders.map(o => o.stationId).join(',')`).
 *
 * @param {object} state
 * @returns {Record<string, object[]>}
 */
export function groupLineVehicles(state) {
  const vehicles = state && Array.isArray(state.vehicles) ? state.vehicles : [];
  const buckets = new Map();

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!isActiveTransitVehicle(v)) continue;
    const key = lineKeyOf(v);
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(v);
  }

  const result = {};
  const sortedKeys = Array.from(buckets.keys()).sort();
  for (let i = 0; i < sortedKeys.length; i++) {
    const k = sortedKeys[i];
    const list = buckets.get(k);
    list.sort((a, b) => compareIds(a.id, b.id));
    result[k] = list;
  }
  return result;
}

/**
 * Compute headway & bunching metrics for a set of vehicles on a line.
 * Progress along the loop is measured deterministically from `(orderIndex, distance to next station)`.
 *
 * @param {object} state
 * @param {object[]} vehicles
 * @returns {{ count: number, avgGap: number, minGap: number, maxGap: number, bunchingRatio: number, bunched: boolean }}
 */
export function computeLineHeadway(state, vehicles) {
  const list = Array.isArray(vehicles) ? vehicles.filter(Boolean) : [];
  const positions = list.map((v) => vehicleLoopProgress(state, v));
  return computeHeadwayFromPositions(positions);
}

/** Estimate total loop duration in ticks for a line of vehicles. */
function estimateLoopTicks(state, vehicles, opts) {
  if (opts && typeof opts.loopTicks === 'number' && opts.loopTicks > 0) {
    return opts.loopTicks;
  }
  const ref = vehicles[0];
  const stationOrders = stationOrdersOf(ref);
  const { totalDist } = loopGeometry(state, stationOrders);

  let speedSum = 0;
  let speedCount = 0;
  for (let i = 0; i < vehicles.length; i++) {
    const s = vehicles[i].maxSpeed;
    if (typeof s === 'number' && s > 0) {
      speedSum += s;
      speedCount++;
    }
  }
  const avgSpeed = speedCount > 0 ? speedSum / speedCount : DEFAULT_SPEED_TILES_PER_TICK;
  const travelTicks = totalDist / avgSpeed;
  const dwellTicks = stationOrders.length * EST_DWELL_TICKS_PER_STOP;
  return Math.max(vehicles.length * 10, Math.round(travelTicks + dwellTicks));
}

/** Resolve target vehicles for `autoSpaceLine` from a lineKey or array of vehicle IDs. */
function resolveLineVehicles(state, lineKeyOrVehicleIds) {
  const allVehicles = state && Array.isArray(state.vehicles) ? state.vehicles : [];

  if (Array.isArray(lineKeyOrVehicleIds)) {
    const byId = new Map();
    for (let i = 0; i < allVehicles.length; i++) {
      byId.set(allVehicles[i].id, allVehicles[i]);
    }
    const seen = new Set();
    const out = [];
    for (let i = 0; i < lineKeyOrVehicleIds.length; i++) {
      const item = lineKeyOrVehicleIds[i];
      const v = (item && typeof item === 'object') ? item : byId.get(item);
      if (!v || seen.has(v.id)) continue;
      if (v.state === 'depot' || v.state === 'crashed') continue;
      seen.add(v.id);
      out.push(v);
    }
    out.sort((a, b) => compareIds(a.id, b.id));
    return out;
  }

  if (lineKeyOrVehicleIds == null) return [];
  const groups = groupLineVehicles(state);
  const keyStr = String(lineKeyOrVehicleIds);

  if (groups[keyStr]) return groups[keyStr].slice();
  if (groups[`group:${keyStr}`]) return groups[`group:${keyStr}`].slice();
  if (groups[`orders:${keyStr}`]) return groups[`orders:${keyStr}`].slice();
  return [];
}

/**
 * Deterministically space vehicles sharing a line evenly by assigning graduated
 * `headwayHoldTicks` / `waitTicks` (capped at `<= 60` ticks) to trailing bunched vehicles
 * so they separate naturally at stations without teleporting or becoming lost.
 *
 * @param {object} state
 * @param {string|number|Array<number|string|object>} lineKeyOrVehicleIds
 * @param {object} [opts]
 * @returns {{ ok: boolean, spaced: number, targetGapTicks: number, vehicleIds: Array<number|string>, before: object, after: object }}
 */
export function autoSpaceLine(state, lineKeyOrVehicleIds, opts = {}) {
  const vehicles = resolveLineVehicles(state, lineKeyOrVehicleIds);
  const vehicleIds = vehicles.map((v) => v.id);
  const before = computeLineHeadway(state, vehicles);
  const callerOwner = opts && opts.owner !== undefined ? opts.owner : (state && state.activeCompanyId != null ? state.activeCompanyId : null);
  if (vehicles.some((v) => ownerMismatch(v, { owner: callerOwner }))) {
    return { ok: false, error: RIVAL_OWNED, spaced: 0, targetGapTicks: 0, vehicleIds, before, after: before };
  }

  if (vehicles.length < 2) {
    return {
      ok: false,
      spaced: 0,
      targetGapTicks: 0,
      vehicleIds,
      before,
      after: before,
    };
  }

  const maxHoldTicks = clamp(
    opts && typeof opts.maxHoldTicks === 'number' ? Math.floor(opts.maxHoldTicks) : MAX_HEADWAY_HOLD_TICKS,
    1,
    MAX_HEADWAY_HOLD_TICKS
  );

  const loopTicks = estimateLoopTicks(state, vehicles, opts);
  const count = vehicles.length;
  const targetGapTicks = Math.max(1, Math.min(maxHoldTicks, Math.round(loopTicks / count)));

  // If already evenly spaced and not forced, leave vehicles untouched.
  if (!before.bunched && !(opts && opts.force)) {
    return {
      ok: true,
      spaced: 0,
      targetGapTicks,
      vehicleIds,
      before,
      after: before,
    };
  }

  // Sort vehicles clockwise by loop progress (tie-break deterministically by ID).
  const entries = vehicles.map((v) => ({
    v,
    pos: vehicleLoopProgress(state, v),
  }));
  entries.sort((a, b) => (a.pos !== b.pos ? a.pos - b.pos : compareIds(a.v.id, b.v.id)));

  // The lead vehicle is the one immediately before the largest forward gap around the loop.
  let leadIdx = 0;
  let largestForwardGap = -1;
  for (let i = 0; i < count; i++) {
    const nextPos = i < count - 1 ? entries[i + 1].pos : entries[0].pos + 1;
    const forwardGap = nextPos - entries[i].pos;
    if (forwardGap > largestForwardGap + 1e-12) {
      largestForwardGap = forwardGap;
      leadIdx = i;
    }
  }

  // Build trailing order: rank 0 = lead, rank 1 = closest behind lead, ..., rank n-1 = furthest behind lead.
  const ordered = [];
  for (let r = 0; r < count; r++) {
    const idx = (leadIdx - r + count) % count;
    ordered.push(entries[idx]);
  }

  const leadPos = ordered[0].pos;
  const rawHolds = new Array(count).fill(0);
  const deficits = new Array(count).fill(0);
  let maxRawHold = 0;

  for (let r = 1; r < count; r++) {
    const actualLag = ((leadPos - ordered[r].pos) % 1 + 1) % 1;
    const idealLag = r / count;
    const deficit = Math.max(0, idealLag - actualLag);
    deficits[r] = deficit;
    const rawHold = deficit * loopTicks;
    rawHolds[r] = rawHold;
    if (rawHold > maxRawHold) maxRawHold = rawHold;
  }

  // Scale proportionally if the largest needed hold exceeds maxHoldTicks so holds stay graduated and <= maxHoldTicks.
  const scale = maxRawHold > maxHoldTicks ? maxHoldTicks / maxRawHold : 1;
  const assignedHolds = new Array(count).fill(0);
  let spaced = 0;

  for (let r = 0; r < count; r++) {
    const v = ordered[r].v;
    let hold = 0;
    if (r > 0 && deficits[r] > 1e-6) {
      hold = clamp(Math.round(rawHolds[r] * scale), 1, maxHoldTicks);
    }
    assignedHolds[r] = hold;
    if (hold > 0) {
      v.headwayHoldTicks = hold;
      const existingWait = typeof v.waitTicks === 'number' && v.waitTicks > 0 ? v.waitTicks : 0;
      v.waitTicks = Math.min(maxHoldTicks, Math.max(existingWait, hold));
      spaced++;
    } else if (v.headwayHoldTicks) {
      v.headwayHoldTicks = 0;
    }
  }

  // Project effective loop headway once the assigned hold ticks take effect.
  const projectedPositions = ordered.map((entry, r) => {
    const shift = assignedHolds[r] / Math.max(1, loopTicks);
    const shifted = (entry.pos - shift) % 1;
    return shifted < 0 ? shifted + 1 : shifted;
  });
  const after = computeHeadwayFromPositions(projectedPositions);

  return {
    ok: true,
    spaced,
    targetGapTicks,
    vehicleIds,
    before,
    after,
  };
}

/** Build a deterministic human-readable label for a grouped line. */
function buildLineLabel(state, lineKey, vehicles) {
  if (lineKey.startsWith('group:')) {
    const rawId = lineKey.slice('group:'.length);
    const groups = state && state.company && Array.isArray(state.company.groups)
      ? state.company.groups
      : [];
    const match = groups.find((g) => String(g.id) === rawId);
    if (match && match.name) return String(match.name);
    return `Group ${rawId}`;
  }

  const ref = vehicles[0];
  const stOrders = stationOrdersOf(ref);
  if (stOrders.length >= 2) {
    const firstSt = lookupStation(state, stOrders[0].stationId);
    const lastSt = lookupStation(state, stOrders[stOrders.length - 1].stationId);
    const firstName = firstSt && firstSt.name ? firstSt.name : `Station ${stOrders[0].stationId}`;
    const lastName = lastSt && lastSt.name ? lastSt.name : `Station ${stOrders[stOrders.length - 1].stationId}`;
    return `${firstName} - ${lastName}`;
  }

  return lineKey;
}

/** Pick deterministic primary transit kind for a line's vehicles. */
function primaryLineKind(vehicles) {
  const counts = new Map();
  for (let i = 0; i < vehicles.length; i++) {
    const k = resolveTransitKind(vehicles[i]);
    if (!k || !TRANSIT_KINDS.has(k)) continue;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let bestKind = 'train';
  let bestCount = -1;
  const keys = Array.from(counts.keys()).sort();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const c = counts.get(k);
    if (c > bestCount) {
      bestCount = c;
      bestKind = k;
    }
  }
  return bestKind;
}

/**
 * Return headway summaries for all active transit lines, sorted deterministically
 * with bunched lines first (then highest bunchingRatio, highest count, lineKey).
 *
 * @param {object} state
 * @returns {Array<{ lineKey: string, label: string, kind: string, count: number, bunched: boolean, bunchingRatio: number, vehicleIds: Array<number|string> }>}
 */
export function getAllLineHeadways(state) {
  const groups = groupLineVehicles(state);
  const entries = [];

  for (const lineKey of Object.keys(groups)) {
    const vehicles = groups[lineKey];
    const hw = computeLineHeadway(state, vehicles);
    entries.push({
      lineKey,
      label: buildLineLabel(state, lineKey, vehicles),
      kind: primaryLineKind(vehicles),
      count: hw.count,
      bunched: hw.bunched,
      bunchingRatio: hw.bunchingRatio,
      vehicleIds: vehicles.map((v) => v.id),
    });
  }

  entries.sort((a, b) => {
    if (a.bunched !== b.bunched) return a.bunched ? -1 : 1;
    if (Math.abs(b.bunchingRatio - a.bunchingRatio) > 1e-12) {
      return b.bunchingRatio - a.bunchingRatio;
    }
    if (b.count !== a.count) return b.count - a.count;
    return a.lineKey < b.lineKey ? -1 : (a.lineKey > b.lineKey ? 1 : 0);
  });

  return entries;
}
