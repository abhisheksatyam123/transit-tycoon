import io, sys
p = 'js/simulation/supplyFreightBridge.js'
src = io.open(p, encoding='utf-8').read()

def rep(old, new, count=1):
    global src
    n = src.count(old)
    assert n == count, 'expected %d occurrences, found %d for:\n%s' % (count, n, old[:200])
    src = src.replace(old, new, count)

# 1. imports
rep(
"""import { addWaiting } from './stations.js';
""",
"""import { LOGISTICS_BUILDING_BY_ID, WAREHOUSE_CAP } from '../config/supplyBuildings.js';
import {
  SITE_RESOURCES,
  creditSite,
  findSiteNear,
  materialConstructionEnabled,
  siteAcceptsResource,
} from './constructionSites.js';
import { distributionEnabled } from './distribution.js';
import { addWaiting } from './stations.js';
""")

# 2. warehouse id constant
rep(
"""/** Maximum waiting cargo units pushed onto a bridged station per cargo type. */
export const MAX_BRIDGE_WAITING = 240;
""",
"""/** Maximum waiting cargo units pushed onto a bridged station per cargo type. */
export const MAX_BRIDGE_WAITING = 240;

/** City building id of a storage warehouse (js/config/supplyBuildings.js LOGISTICS_BUILDINGS). */
const WAREHOUSE_ID = 'warehouse';
""")

# 3. helpers after stationManhattanDist
rep(
"""  return Infinity;
}

/**
 * Deterministically sync completed supply-chain city buildings""",
"""  return Infinity;
}

/**
 * Nearest bridged freight station to a building anchor, within `BRIDGE_RADIUS`.
 * Deterministic tie-break: shorter distance, then lower station id, then lower array index.
 */
function nearestFreightEntry(freightStations, anchor) {
  let bestEntry = null;
  let bestDist = Infinity;
  for (let j = 0; j < freightStations.length; j++) {
    const entry = freightStations[j];
    const d = stationManhattanDist(entry.st, anchor.x, anchor.y, entry.kinds);
    if (d > BRIDGE_RADIUS) continue;
    if (
      d < bestDist ||
      (d === bestDist && bestEntry &&
        (((entry.st.id ?? Infinity) < (bestEntry.st.id ?? Infinity)) ||
         ((entry.st.id ?? Infinity) === (bestEntry.st.id ?? Infinity) && entry.order < bestEntry.order)))
    ) {
      bestDist = d;
      bestEntry = entry;
    }
  }
  return bestEntry;
}

/**
 * Tile points of a station that count for a bridge mode. With `kinds` null the classic rail/truck
 * filter applies; the station anchor is the fallback when no tile matches (as in
 * `stationManhattanDist`).
 */
function stationTilePoints(st, kinds) {
  const out = [];
  if (st && Array.isArray(st.tiles)) {
    for (let i = 0; i < st.tiles.length; i++) {
      const t = st.tiles[i];
      if (!t || typeof t.x !== 'number' || typeof t.y !== 'number') continue;
      if (kinds ? !kinds.includes(t.kind) : (t.kind && t.kind !== 'rail' && t.kind !== 'truck')) continue;
      out.push(t);
    }
  }
  if (out.length === 0 && st && typeof st.x === 'number' && typeof st.y === 'number') {
    out.push({ x: st.x, y: st.y });
  }
  return out;
}

/**
 * Call `findAt(x, y)` once per relevant station tile and keep the building nearest to the station,
 * using the min-over-tiles metric of `stationManhattanDist` (a multi-tile station is as close as its
 * closest tile). Deterministic: lower station distance wins, then lower building id.
 */
function findNearestToStation(station, radius, kinds, findAt) {
  const pts = stationTilePoints(station, kinds);
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const found = findAt(pts[i].x, pts[i].y);
    if (!found) continue;
    const anchor = buildingAnchor(found);
    if (!anchor) continue;
    const d = stationManhattanDist(station, anchor.x, anchor.y, kinds);
    if (d > radius) continue;
    const id = typeof found.id === 'number' ? found.id : Infinity;
    if (d < bestDist || (d === bestDist && id < bestId)) {
      best = found;
      bestDist = d;
      bestId = id;
    }
  }
  return best;
}

/** Per-resource storage cap of a warehouse (`spec.storageCap`, WAREHOUSE_CAP by default). */
function warehouseCap(building) {
  const spec = LOGISTICS_BUILDING_BY_ID[building.buildingId];
  const cap = spec && Number.isFinite(spec.storageCap) ? spec.storageCap : WAREHOUSE_CAP;
  return cap > 0 ? cap : WAREHOUSE_CAP;
}

/** Stored quantity of `resId` in a warehouse's own storage (0 when absent). */
function warehouseStored(building, resId) {
  const s = building && building.storage;
  if (!s || typeof s !== 'object') return 0;
  const qty = s[resId];
  return typeof qty === 'number' && qty > 0 ? qty : 0;
}

/**
 * Nearest completed warehouse with free room for `resId`, within `radius` Manhattan tiles of the
 * reference point `(x, y)` measured from the building origin. Ties go to the lower building id.
 * Warehouses are plain `buildingId === 'warehouse'` records with per-resource `storageCap`.
 *
 * @param {object} state game state
 * @param {number|null} x reference tile x (null = lowest id)
 * @param {number|null} y reference tile y
 * @param {string} resId supply-chain resource id
 * @param {number} [radius=Infinity] maximum Manhattan distance
 * @returns {object|null} the matching warehouse building record
 */
export function findWarehouseNear(state, x, y, resId, radius = Infinity) {
  const buildings = state && Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (!buildings.length || !resId) return null;
  const hasPoint = typeof x === 'number' && typeof y === 'number';
  const limit = typeof radius === 'number' ? radius : Infinity;
  let best = null;
  let bestDist = Infinity;
  let bestId = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== WAREHOUSE_ID) continue;
    if (warehouseStored(b, resId) >= warehouseCap(b)) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (!hasPoint) {
      if (id < bestId || (id === bestId && i < bestOrder)) {
        best = b;
        bestId = id;
        bestOrder = i;
      }
      continue;
    }
    const anchor = buildingAnchor(b);
    if (!anchor) continue;
    const d = Math.abs(anchor.x - x) + Math.abs(anchor.y - y);
    if (d > limit) continue;
    if (d < bestDist || (d === bestDist && (id < bestId || (id === bestId && i < bestOrder)))) {
      best = b;
      bestDist = d;
      bestId = id;
      bestOrder = i;
    }
  }
  return best;
}

/**
 * Add up to `qty` units of `resId` to a warehouse's own storage, capped at its `storageCap`
 * (WAREHOUSE_CAP for the standard warehouse). Returns the units actually stored.
 *
 * @param {object} building warehouse building record
 * @param {string} resId supply-chain resource id
 * @param {number} qty units offered
 * @returns {number} units accepted
 */
export function creditWarehouseStorage(building, resId, qty) {
  if (!building || !resId) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  const prev = warehouseStored(building, resId);
  const cap = warehouseCap(building);
  if (prev >= cap) return 0;
  const next = Math.min(cap, prev + add);
  if (!building.storage || typeof building.storage !== 'object') building.storage = {};
  building.storage[resId] = next;
  return next - prev;
}

/**
 * Deterministically sync completed supply-chain city buildings""")

# 4. use nearestFreightEntry inside the recipe loop
rep(
"""    // Find nearest freight station within BRIDGE_RADIUS (deterministic tie-break by id then index)
    let bestEntry = null;
    let bestDist = Infinity;
    for (let j = 0; j < freightStations.length; j++) {
      const entry = freightStations[j];
      const d = stationManhattanDist(entry.st, anchor.x, anchor.y, entry.kinds);
      if (d > BRIDGE_RADIUS) continue;
      if (
        d < bestDist ||
        (d === bestDist && bestEntry &&
          (((entry.st.id ?? Infinity) < (bestEntry.st.id ?? Infinity)) ||
           ((entry.st.id ?? Infinity) === (bestEntry.st.id ?? Infinity) && entry.order < bestEntry.order)))
      ) {
        bestDist = d;
        bestEntry = entry;
      }
    }

    if (!bestEntry) continue;
""",
"""    // Find nearest freight station within BRIDGE_RADIUS (deterministic tie-break by id then index)
    const bestEntry = nearestFreightEntry(freightStations, anchor);
    if (!bestEntry) continue;
""")

# 5. sites + warehouses acceptance pass before the empty-bridge early return
rep(
"""  if (bridgedSet.size === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: true, bridgedStations: 0, loaded: 0 };
  }
""",
"""  // Physical resources: nearby construction sites and warehouses also make a station accept the
  // cargos they can take, so freight trains/trucks unload there (sites first in delivery priority;
  // see onStationSupplyDelivery). Warehouses are never *loaded* onto stations here: their stock is
  // moved to consumers by `tickDistribution`, so pushing it to a station would ping-pong the goods.
  if (useStorage) {
    const sitesOn = materialConstructionEnabled(state);
    const warehousesOn = distributionEnabled(state);
    if (sitesOn || warehousesOn) {
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        if (!b) continue;
        const isWarehouse = warehousesOn && b.stage === 3 && b.buildingId === WAREHOUSE_ID;
        const isSite = sitesOn && b.stage !== 3 && !!b.site;
        if (!isWarehouse && !isSite) continue;
        const anchor = buildingAnchor(b);
        if (!anchor) continue;
        const bestEntry = nearestFreightEntry(freightStations, anchor);
        if (!bestEntry) continue;

        const st = bestEntry.st;
        const air = bestEntry.mode === 'air';
        if (!st.accepts || typeof st.accepts !== 'object') st.accepts = {};
        let usesStation = false;

        if (isWarehouse) {
          // A warehouse can store every supply resource, up to its own cap (checked on delivery).
          const resKeys = Object.keys(toCargo);
          for (let k = 0; k < resKeys.length; k++) {
            const resId = resKeys[k];
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            st.accepts[toCargo[resId]] = true;
            usesStation = true;
          }
        } else {
          // Only the resources the site still needs, in the fixed SITE_RESOURCES order.
          for (let k = 0; k < SITE_RESOURCES.length; k++) {
            const resId = SITE_RESOURCES[k];
            if (!siteAcceptsResource(state, b, resId)) continue;
            if (air && !AIR_FREIGHT_RESOURCES.includes(resId)) continue;
            const cargoId = toCargo[resId];
            if (!cargoId) continue;
            st.accepts[cargoId] = true;
            usesStation = true;
          }
        }

        if (usesStation) bridgedSet.add(st.id != null ? st.id : `idx:${bestEntry.order}`);
      }
    }
  }

  if (bridgedSet.size === 0) {
    if (state.supplyFreight) state.supplyFreight.bridgedStations = 0;
    return { ran: true, bridgedStations: 0, loaded: 0 };
  }
""")

io.open(p, 'w', encoding='utf-8').write(src)
print('patched part 1 ok')
