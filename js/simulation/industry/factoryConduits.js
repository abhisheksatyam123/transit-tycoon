/**
 * Wave 20 Track C2 — Explicit Factory Conduits (bulk conveyor belts & fluid pipelines).
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO renderer/UI imports,
 * and ZERO circular imports (leaf module imported by storage.js and distribution.js).
 *
 * State is stored lazily on `state.factoryConduits = { nextId: 1, links: [] }` and is NEVER
 * created unless `placeFactoryConduit` actually places a conduit, preserving byte-identical
 * Classic Mode determinism.
 */
import { CITY_BUILDING_BY_ID } from '../../config/city/cityBuildings.js';
import { BUILDING_RECIPES } from '../../config/industry/supplyChain.js';
import { FUEL_BUILDING_BY_ID, FUEL_DEPOT_ID, GAS_STATION_ID } from '../../config/city/fuelBuildings.js';
import { SERVICE_BUILDING_BY_ID, REPAIR_WORKSHOP_ID } from '../../config/city/serviceBuildings.js';
import { getSetting } from '../core/settings.js';
import { spend } from '../company/economy.js';
import { checkMoney } from '../transport/build/trackRules.js';
import { companyById, ownerMismatch, RIVAL_OWNED } from '../core/owner.js';

/** Maximum Manhattan span (tiles) between source and destination building footprints. */
export const CONDUIT_MAX_SPAN = 8;
/** Units transferred per supply cycle by a bulk conveyor belt. */
export const CONVEYOR_THROUGHPUT = 24;
/** Units transferred per supply cycle by a fluid pipeline. */
export const PIPELINE_THROUGHPUT = 36;
/** Construction cost per tile of span for a bulk conveyor belt. */
export const CONVEYOR_COST_PER_TILE = 600;
/** Construction cost per tile of span for a fluid pipeline. */
export const PIPELINE_COST_PER_TILE = 750;

/** Default per-building storage cap fallback (mirrors storage.js STORAGE_CAP). */
const DEFAULT_STORAGE_CAP = 100;

/** Valid explicit conduit kinds. */
export const CONDUIT_KINDS = Object.freeze(['conveyor', 'pipeline']);

/**
 * Mapping from physical storage class to allowed conduit kind:
 *   - 'aggregate', 'open', 'silo' -> 'conveyor' (bulk/dry solids)
 *   - 'liquid'                    -> 'pipeline' (fluids & chemicals)
 *   - 'covered'                   -> not eligible for open conveyors or fluid pipelines
 */
export const CONDUIT_KIND_BY_CLASS = Object.freeze({
  aggregate: 'conveyor',
  open: 'conveyor',
  silo: 'conveyor',
  liquid: 'pipeline',
});

/**
 * Resource -> physical storage class table (mirrors `RESOURCE_STORAGE_CLASS` in `storage.js`
 * so this module stays an acyclic leaf with zero import from `storage.js`).
 */
const RESOURCE_CLASS = Object.freeze({
  // aggregate
  coal: 'aggregate',
  iron_ore: 'aggregate',
  bauxite: 'aggregate',
  gravel: 'aggregate',
  asphalt: 'aggregate',
  // open
  steel: 'open',
  aluminum: 'open',
  concrete: 'open',
  vehicles: 'open',
  wood: 'open',
  boards: 'open',
  bricks: 'open',
  // covered
  electronics: 'covered',
  packaged_food: 'covered',
  consumer_goods: 'covered',
  clothes: 'covered',
  robotics: 'covered',
  // liquid
  fuel: 'liquid',
  water: 'liquid',
  sewage: 'liquid',
  crude_oil: 'liquid',
  chemicals: 'liquid',
  bitumen: 'liquid',
  // silo
  crops: 'silo',
  grain: 'silo',
  cement: 'silo',
});

const ALL_CLASSIFIED_RESOURCES = Object.freeze(Object.keys(RESOURCE_CLASS).sort());

/** Round to 3 decimal places to prevent floating-point drift in deterministic quantities. */
function round3(x) {
  return Math.round(x * 1000) / 1000;
}

/** Return the conduit kind ('conveyor' | 'pipeline') for a resource id, or `null` if ineligible. */
export function conduitKindForResource(resId) {
  if (!resId || typeof resId !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(RESOURCE_CLASS, resId)) return null;
  const cls = RESOURCE_CLASS[resId];
  return Object.prototype.hasOwnProperty.call(CONDUIT_KIND_BY_CLASS, cls)
    ? CONDUIT_KIND_BY_CLASS[cls]
    : null;
}

function isRepublicMode(state) {
  return getSetting(state, 'republicMode') === true;
}

function getSpec(building) {
  if (!building || !building.buildingId) return null;
  return CITY_BUILDING_BY_ID[building.buildingId] || null;
}

function getBuildingStorageClass(building, state = null) {
  if (!building) return null;
  const republic = isRepublicMode(state);
  if (building.buildingId === 'warehouse' && !republic && !building.storageClass) {
    return null;
  }
  if (typeof building.storageClass === 'string' && building.storageClass.length > 0) {
    return building.storageClass;
  }
  const spec = getSpec(building);
  if (spec && typeof spec.storageClass === 'string' && spec.storageClass.length > 0) {
    return spec.storageClass;
  }
  return null;
}

function isStorageBuilding(building, state = null) {
  if (!building) return false;
  if (building.buildingId === 'warehouse') return true;
  return getBuildingStorageClass(building, state) !== null;
}

function canStoreResource(building, resId, state = null) {
  if (!building || !resId) return false;
  const bClass = getBuildingStorageClass(building, state);
  if (!bClass) return true;
  const rClass = Object.prototype.hasOwnProperty.call(RESOURCE_CLASS, resId) ? RESOURCE_CLASS[resId] : null;
  return rClass !== null && rClass === bClass;
}

function totalStored(building) {
  if (!building || !building.storage || typeof building.storage !== 'object') return 0;
  let sum = 0;
  const keys = Object.keys(building.storage);
  for (let i = 0; i < keys.length; i++) {
    const qty = building.storage[keys[i]];
    if (typeof qty === 'number' && Number.isFinite(qty) && qty > 0) sum += qty;
  }
  return round3(sum);
}

function resolveStorageCap(building) {
  if (typeof building.totalStorageCap === 'number' && building.totalStorageCap > 0) return building.totalStorageCap;
  if (typeof building.storageCap === 'number' && building.storageCap > 0) return building.storageCap;
  const spec = getSpec(building);
  if (spec && typeof spec.totalStorageCap === 'number' && spec.totalStorageCap > 0) return spec.totalStorageCap;
  if (spec && typeof spec.storageCap === 'number' && spec.storageCap > 0) return spec.storageCap;
  return DEFAULT_STORAGE_CAP;
}

function freeStorageRoom(building, resId, state = null) {
  if (!building || !resId) return 0;
  if (!canStoreResource(building, resId, state)) return 0;

  const cap = resolveStorageCap(building);
  const republic = isRepublicMode(state);
  const spec = getSpec(building);
  const isTypedNonWarehouse = building.buildingId !== 'warehouse' && Boolean(
    (typeof building.storageClass === 'string' && building.storageClass.length > 0) ||
    (spec && typeof spec.storageClass === 'string' && spec.storageClass.length > 0),
  );

  if (republic || isTypedNonWarehouse) {
    return Math.max(0, round3(cap - totalStored(building)));
  }

  const current = (building.storage && typeof building.storage[resId] === 'number' && building.storage[resId] > 0)
    ? building.storage[resId]
    : 0;
  return Math.max(0, round3(cap - current));
}

function serviceBufferAccepts(building) {
  if (!building || !building.buildingId) return null;
  if (building.buildingId === REPAIR_WORKSHOP_ID) {
    const spec = SERVICE_BUILDING_BY_ID[REPAIR_WORKSHOP_ID];
    return spec && spec.accepts && typeof spec.accepts === 'object' ? spec.accepts : null;
  }
  if (building.buildingId === GAS_STATION_ID || building.buildingId === FUEL_DEPOT_ID) {
    const spec = FUEL_BUILDING_BY_ID[building.buildingId];
    return spec && spec.accepts && typeof spec.accepts === 'object' ? spec.accepts : null;
  }
  return null;
}

/** Extract axis-aligned tile bounding box `[x1, x2) x [y1, y2)` for a building. */
export function buildingBounds(b) {
  if (!b) return null;
  const x = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : null);
  const y = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : null);
  if (x === null || y === null) return null;
  const spec = getSpec(b);
  const w = (typeof b.w === 'number' && b.w > 0) ? b.w : (spec && spec.w > 0 ? spec.w : 1);
  const h = (typeof b.h === 'number' && b.h > 0) ? b.h : (spec && spec.h > 0 ? spec.h : 1);
  return { x1: x, y1: y, x2: x + w, y2: y + h };
}

/**
 * Compute the closest pair of footprint tiles `(fromTile, toTile)` between two buildings,
 * the Manhattan span between them, and the orthogonal L-path tile list (X-first, then Y).
 *
 * @param {object} from
 * @param {object} to
 * @returns {{fromTile:{x:number,y:number}, toTile:{x:number,y:number}, span:number, tiles:{x:number,y:number}[]}|null}
 */
export function buildConduitPath(from, to) {
  const ba = buildingBounds(from);
  const bb = buildingBounds(to);
  if (!ba || !bb) return null;

  let bestDist = Infinity;
  let fromTile = null;
  let toTile = null;

  for (let ay = ba.y1; ay < ba.y2; ay++) {
    for (let ax = ba.x1; ax < ba.x2; ax++) {
      for (let by = bb.y1; by < bb.y2; by++) {
        for (let bx = bb.x1; bx < bb.x2; bx++) {
          const d = Math.abs(bx - ax) + Math.abs(by - ay);
          if (d < bestDist) {
            bestDist = d;
            fromTile = { x: ax, y: ay };
            toTile = { x: bx, y: by };
          }
        }
      }
    }
  }

  if (!fromTile || !toTile) return null;

  const tiles = [];
  const sx = Math.sign(toTile.x - fromTile.x);
  const sy = Math.sign(toTile.y - fromTile.y);
  let x = fromTile.x;
  tiles.push({ x, y: fromTile.y });
  while (x !== toTile.x) {
    x += sx;
    tiles.push({ x, y: fromTile.y });
  }
  let y = fromTile.y;
  while (y !== toTile.y) {
    y += sy;
    tiles.push({ x: toTile.x, y });
  }

  return { fromTile, toTile, span: bestDist, tiles };
}

/** Return true if `src` can supply `resId` (recipe output, matching storage, or fuel depot). */
function canSupplyResource(state, src, resId) {
  if (!src || !resId) return false;
  const recipe = BUILDING_RECIPES[src.buildingId];
  if (recipe && recipe.outputs && recipe.outputs[resId] > 0) return true;
  if (isStorageBuilding(src, state) && canStoreResource(src, resId, state)) return true;
  if (src.buildingId === FUEL_DEPOT_ID && resId === 'fuel') return true;
  return false;
}

/** Return true if `dst` can receive `resId` (recipe input, matching storage, or service/fuel buffer). */
function canReceiveResource(state, dst, resId) {
  if (!dst || !resId) return false;
  const recipe = BUILDING_RECIPES[dst.buildingId];
  if (recipe && recipe.inputs && recipe.inputs[resId] > 0) return true;
  if (isStorageBuilding(dst, state) && canStoreResource(dst, resId, state)) return true;
  const svc = serviceBufferAccepts(dst);
  if (svc && svc[resId] > 0) return true;
  return false;
}

/**
 * Deterministically return the sorted list of resource IDs compatible with a conduit of `kind`
 * running from `from` to `to`.
 *
 * @param {object} state
 * @param {'conveyor'|'pipeline'} kind
 * @param {object} from
 * @param {object} to
 * @returns {string[]}
 */
export function compatibleResourcesForConduit(state, kind, from, to) {
  if (!from || !to || from === to) return [];
  if (kind !== 'conveyor' && kind !== 'pipeline') return [];
  const out = [];
  for (let i = 0; i < ALL_CLASSIFIED_RESOURCES.length; i++) {
    const resId = ALL_CLASSIFIED_RESOURCES[i];
    if (conduitKindForResource(resId) !== kind) continue;
    if (!canSupplyResource(state, from, resId)) continue;
    if (!canReceiveResource(state, to, resId)) continue;
    out.push(resId);
  }
  return out;
}

/** Find a city building by numeric id. */
function findBuildingById(state, id) {
  if (!state || !Array.isArray(state.cityBuildings) || id == null) return null;
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (b && b.id === id) return b;
  }
  return null;
}

/**
 * Place an explicit factory conduit (`'conveyor'` or `'pipeline'`) from `fromId` to `toId`.
 * Validates:
 *   - valid `kind` (`'conveyor'` | `'pipeline'`)
 *   - both buildings exist and are completed (`stage === 3`), and `fromId !== toId`
 *   - ownership check (not rival-owned)
 *   - Manhattan span `1 <= span <= CONDUIT_MAX_SPAN` (8 tiles)
 *   - cargo class compatibility (`conveyor` for bulk/dry, `pipeline` for fluids)
 *   - no duplicate conduit of the same kind between `(fromId, toId)`
 *   - sufficient funds (deducted via `spend` unless `opts.dryRun`)
 *
 * Lazily initializes `state.factoryConduits = { nextId: 1, links: [] }` only on actual placement.
 *
 * @param {{state:object}|object} ctx
 * @param {'conveyor'|'pipeline'} kind
 * @param {number} fromId
 * @param {number} toId
 * @param {{dryRun?:boolean, owner?:number|null}|null} [opts=null]
 * @returns {{ok:boolean, cost?:number, link?:object, tiles?:{x:number,y:number}[], span?:number, resources?:string[], error?:string}}
 */
export function placeFactoryConduit(ctx, kind, fromId, toId, opts = null) {
  const state = ctx && ctx.state ? ctx.state : ctx;
  if (!state || typeof state !== 'object') {
    return { ok: false, error: 'Invalid game state' };
  }
  if (kind !== 'conveyor' && kind !== 'pipeline') {
    return { ok: false, error: `Invalid conduit kind: ${kind}` };
  }
  if (fromId == null || toId == null || fromId === toId) {
    return { ok: false, error: 'Select two distinct buildings' };
  }

  const from = findBuildingById(state, fromId);
  const to = findBuildingById(state, toId);
  if (!from || !to) {
    return { ok: false, error: 'Building not found' };
  }
  if (from.stage !== 3 || to.stage !== 3) {
    return { ok: false, error: 'Both buildings must be completed' };
  }

  const owner = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state.activeCompanyId != null ? state.activeCompanyId : null);
  const company = companyById(state, owner) || state.company;
  if (!company) {
    return { ok: false, error: 'Unknown company' };
  }
  if (ownerMismatch(from, { owner }) || ownerMismatch(to, { owner })) {
    return { ok: false, error: RIVAL_OWNED };
  }

  const existing = state.factoryConduits && Array.isArray(state.factoryConduits.links)
    ? state.factoryConduits.links
    : null;
  if (existing) {
    for (let i = 0; i < existing.length; i++) {
      const l = existing[i];
      if (
        l &&
        l.kind === kind &&
        ((l.fromId === from.id && l.toId === to.id) || (l.fromId === to.id && l.toId === from.id))
      ) {
        return { ok: false, error: 'Conduit already exists between these buildings' };
      }
    }
  }

  const path = buildConduitPath(from, to);
  if (!path || path.span <= 0) {
    return { ok: false, error: 'Buildings overlap or have invalid footprints' };
  }
  if (path.span > CONDUIT_MAX_SPAN) {
    return {
      ok: false,
      error: `Conduit span (${path.span}) exceeds maximum (${CONDUIT_MAX_SPAN} tiles)`,
      tiles: path.tiles,
      span: path.span,
    };
  }

  const resources = compatibleResourcesForConduit(state, kind, from, to);
  if (resources.length === 0) {
    const altKind = kind === 'conveyor' ? 'pipeline' : 'conveyor';
    const altResources = compatibleResourcesForConduit(state, altKind, from, to);
    const error = altResources.length > 0
      ? (kind === 'conveyor'
        ? 'Fluid cargo requires a pipeline, not a conveyor'
        : 'Bulk cargo requires a conveyor, not a pipeline')
      : `Incompatible cargo class for ${kind}`;
    return { ok: false, error, tiles: path.tiles, span: path.span };
  }

  const costPerTile = kind === 'pipeline' ? PIPELINE_COST_PER_TILE : CONVEYOR_COST_PER_TILE;
  const cost = path.span * costPerTile;
  if (!state.editor && cost > 0) {
    const moneyErr = checkMoney(state, cost, company);
    if (moneyErr) {
      return {
        ok: false,
        error: moneyErr.error || 'Not enough money',
        cost,
        tiles: path.tiles,
        span: path.span,
      };
    }
  }

  if (opts && opts.dryRun) {
    return {
      ok: true,
      cost,
      tiles: path.tiles,
      span: path.span,
      kind,
      fromId: from.id,
      toId: to.id,
      resources,
    };
  }

  if (!state.editor && cost > 0) {
    if (company.ledger && company.ledger.current) {
      spend(company, 'construction', cost);
    } else if (typeof company.money === 'number') {
      company.money -= cost;
    }
  }

  if (!state.factoryConduits || typeof state.factoryConduits !== 'object') {
    state.factoryConduits = { nextId: 1, links: [] };
  }
  if (!Array.isArray(state.factoryConduits.links)) {
    state.factoryConduits.links = [];
  }
  if (typeof state.factoryConduits.nextId !== 'number' || state.factoryConduits.nextId < 1) {
    state.factoryConduits.nextId = 1;
  }

  const link = {
    id: state.factoryConduits.nextId++,
    kind,
    fromId: from.id,
    toId: to.id,
    tiles: path.tiles,
    throughput: kind === 'pipeline' ? PIPELINE_THROUGHPUT : CONVEYOR_THROUGHPUT,
    ownerId: owner,
    lastMoved: 0,
    lastResId: null,
  };
  state.factoryConduits.links.push(link);

  return {
    ok: true,
    cost,
    link,
    tiles: path.tiles,
    span: path.span,
    resources,
  };
}

/**
 * Remove an explicit factory conduit by numeric `linkId` or by tile position `{ x, y }`.
 *
 * @param {{state:object}|object} ctx
 * @param {number|{x:number,y:number}} linkIdOrPos
 * @param {{dryRun?:boolean, owner?:number|null}|null} [opts=null]
 * @returns {{ok:boolean, removed?:object, error?:string}}
 */
export function removeFactoryConduit(ctx, linkIdOrPos, opts = null) {
  const state = ctx && ctx.state ? ctx.state : ctx;
  const fc = state && state.factoryConduits;
  if (!fc || !Array.isArray(fc.links) || fc.links.length === 0) {
    return { ok: false, error: 'Conduit not found' };
  }

  let idx = -1;
  if (typeof linkIdOrPos === 'number') {
    idx = fc.links.findIndex((l) => l && l.id === linkIdOrPos);
  } else if (
    linkIdOrPos &&
    typeof linkIdOrPos === 'object' &&
    typeof linkIdOrPos.x === 'number' &&
    typeof linkIdOrPos.y === 'number'
  ) {
    const tx = linkIdOrPos.x;
    const ty = linkIdOrPos.y;
    idx = fc.links.findIndex(
      (l) => l && Array.isArray(l.tiles) && l.tiles.some((p) => p && p.x === tx && p.y === ty),
    );
  }

  if (idx < 0) {
    return { ok: false, error: 'Conduit not found' };
  }

  const target = fc.links[idx];
  const owner = (opts && opts.owner !== undefined)
    ? (opts.owner ?? null)
    : (state.activeCompanyId != null ? state.activeCompanyId : null);
  if (ownerMismatch(target, { owner })) {
    return { ok: false, error: RIVAL_OWNED };
  }

  if (opts && opts.dryRun) {
    return { ok: true, removed: target };
  }

  fc.links.splice(idx, 1);
  return { ok: true, removed: target };
}

/**
 * Deterministically tick all explicit factory conduits in ascending `id` order.
 * Transfers up to `link.throughput` units per cycle from `fromId` to `toId`, respecting
 * destination storage caps and cargo class compatibility. Updates `link.lastMoved` and
 * `link.lastResId`.
 *
 * No-op (does not mutate `state`) when `state.factoryConduits?.links` is absent or empty.
 *
 * @param {object} state
 * @returns {{transferred:number, moves:{linkId:number, fromId:number, toId:number, resId:string, amount:number}[]}}
 */
export function tickExplicitFactoryConduits(state) {
  const links = state && state.factoryConduits && Array.isArray(state.factoryConduits.links)
    ? state.factoryConduits.links
    : null;
  if (!links || links.length === 0 || !Array.isArray(state.cityBuildings)) {
    return { transferred: 0, moves: [] };
  }

  const completedById = new Map();
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (b && b.stage === 3 && b.id != null) {
      completedById.set(b.id, b);
    }
  }

  const ordered = links.slice().sort((a, b) => (a.id - b.id));
  const moves = [];
  let transferred = 0;

  for (let i = 0; i < ordered.length; i++) {
    const link = ordered[i];
    if (!link) continue;
    link.lastMoved = 0;

    const src = completedById.get(link.fromId);
    const dst = completedById.get(link.toId);
    if (!src || !dst || !src.storage || typeof src.storage !== 'object') continue;

    const resources = compatibleResourcesForConduit(state, link.kind, src, dst);
    if (resources.length === 0) continue;

    let remaining = Number.isFinite(link.throughput) && link.throughput > 0
      ? link.throughput
      : (link.kind === 'pipeline' ? PIPELINE_THROUGHPUT : CONVEYOR_THROUGHPUT);
    let movedOnLink = 0;
    let lastRes = null;

    for (let k = 0; k < resources.length && remaining > 0; k++) {
      const resId = resources[k];
      const avail = typeof src.storage[resId] === 'number' && src.storage[resId] > 0 ? src.storage[resId] : 0;
      if (!(avail > 0)) continue;
      const room = freeStorageRoom(dst, resId, state);
      if (!(room > 0)) continue;
      const qty = round3(Math.min(avail, room, remaining));
      if (!(qty > 0)) continue;

      src.storage[resId] = round3(Math.max(0, avail - qty));
      if (!dst.storage || typeof dst.storage !== 'object') dst.storage = {};
      dst.storage[resId] = round3((dst.storage[resId] || 0) + qty);

      remaining = round3(remaining - qty);
      movedOnLink = round3(movedOnLink + qty);
      lastRes = resId;
      transferred = round3(transferred + qty);
      moves.push({
        linkId: link.id,
        fromId: src.id,
        toId: dst.id,
        resId,
        amount: qty,
      });
    }

    link.lastMoved = movedOnLink;
    if (lastRes !== null) link.lastResId = lastRes;
  }

  return { transferred: round3(transferred), moves };
}

/**
 * Return `true` when an active explicit conduit feeds `dstId` with `resId` from a completed
 * source building that currently holds `resId > 0`.
 * Used by `distribution.js` to avoid duplicating belt/pipe deliveries with DO trucks.
 *
 * @param {object} state
 * @param {number} dstId
 * @param {string} resId
 * @returns {boolean}
 */
export function isConduitSupplied(state, dstId, resId) {
  const links = state && state.factoryConduits && Array.isArray(state.factoryConduits.links)
    ? state.factoryConduits.links
    : null;
  if (!links || links.length === 0 || dstId == null || !resId) return false;

  const resKind = conduitKindForResource(resId);
  if (!resKind) return false;

  const dst = findBuildingById(state, dstId);
  if (!dst || dst.stage !== 3) return false;
  if (!canReceiveResource(state, dst, resId)) return false;

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    if (!link || link.toId !== dstId || link.kind !== resKind) continue;
    const src = findBuildingById(state, link.fromId);
    if (!src || src.stage !== 3) continue;
    if (!canSupplyResource(state, src, resId)) continue;
    if (src.storage && typeof src.storage[resId] === 'number' && src.storage[resId] > 0) {
      return true;
    }
  }
  return false;
}
