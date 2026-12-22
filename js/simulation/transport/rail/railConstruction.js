/**
 * Wave 20 Track C3 — Rail Construction Office (RCO) & Deterministic Tracklayer Engine.
 * Pure deterministic simulation module — ZERO DOM, ZERO Math.random, ZERO circular imports.
 *
 * State lives lazily in `state.construction.railOffices` and `state.construction.tracklayers`
 * and is NEVER created unless an RCO is registered, keeping Classic Mode and inactive saves byte-identical.
 */
import {
  RAIL_CONSTRUCTION_DEFAULT_RANGE,
  RAIL_CONSTRUCTION_MAX_UNITS,
  RAIL_CONSTRUCTION_VEHICLES,
} from '../../../config/city/railConstructionBuildings.js';
import { DIRS, OPPOSITE, dirBetween } from '../../core/constants.js';
import { getTile, inBounds } from '../../world/map.js';
import { getSetting, infiniteMoney } from '../../core/settings.js';
import { companyById, ownerMismatch, RIVAL_OWNED } from '../../core/owner.js';
import { spend } from '../../company/economy.js';
import { customsEnabled, maxAffordableImportUnits, settleImport } from '../../company/customs.js';
import { SUPPLY_RESOURCE_BY_ID } from '../../../config/industry/supplyChain.js';

/** True when a construction job belongs to the rail layer and should be built by RCO tracklayers. */
export function isRailLayerJob(job) {
  if (!job || typeof job !== 'object') return false;
  if (job.kind === 'rail' || job.kind === 'catenary') return true;
  if (
    (job.kind === 'viaduct' || job.kind === 'bridge' || job.kind === 'flyover' || job.kind === 'tunnel') &&
    job.layer === 'rail'
  ) {
    return true;
  }
  return false;
}

/** Lazily initialize RCO storage ONLY when registering a Rail Construction Office. */
function ensureRailStore(state) {
  if (!state.construction) {
    state.construction = { nextId: 1, jobs: [], completed: 0, canceled: 0, offices: [], nextOfficeId: 1 };
  }
  if (!Array.isArray(state.construction.railOffices)) state.construction.railOffices = [];
  if (!Array.isArray(state.construction.tracklayers)) state.construction.tracklayers = [];
  if (typeof state.construction.nextRailOfficeId !== 'number') state.construction.nextRailOfficeId = 1;
  if (typeof state.construction.nextTracklayerId !== 'number') state.construction.nextTracklayerId = 1;
  return state.construction;
}

/** Extract footprint tile coordinates from a building record or `{ x, y, w?, h? }` descriptor. */
function footprintTilesOf(buildingOrPos) {
  if (!buildingOrPos || typeof buildingOrPos !== 'object') return [];
  if (Array.isArray(buildingOrPos.tiles) && buildingOrPos.tiles.length > 0) {
    const out = [];
    for (let i = 0; i < buildingOrPos.tiles.length; i++) {
      const t = buildingOrPos.tiles[i];
      if (t && Number.isInteger(t.x) && Number.isInteger(t.y)) {
        out.push({ x: t.x, y: t.y });
      }
    }
    if (out.length > 0) return out;
  }
  const ox = typeof buildingOrPos.originX === 'number'
    ? Math.trunc(buildingOrPos.originX)
    : (typeof buildingOrPos.x === 'number' ? Math.trunc(buildingOrPos.x) : null);
  const oy = typeof buildingOrPos.originY === 'number'
    ? Math.trunc(buildingOrPos.originY)
    : (typeof buildingOrPos.y === 'number' ? Math.trunc(buildingOrPos.y) : null);
  if (ox === null || oy === null) return [];
  const w = Number.isInteger(buildingOrPos.w) && buildingOrPos.w > 0 ? buildingOrPos.w : 1;
  const h = Number.isInteger(buildingOrPos.h) && buildingOrPos.h > 0 ? buildingOrPos.h : 1;
  const tiles = [];
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      tiles.push({ x: ox + dx, y: oy + dy });
    }
  }
  return tiles;
}

/** Collect unique railhead tiles ON or orthogonally ADJACENT to `buildingOrPos`, sorted by tile index. */
function railAnchorTiles(map, buildingOrPos) {
  if (!map || !Array.isArray(map.tiles)) return [];
  const fp = footprintTilesOf(buildingOrPos);
  if (fp.length === 0) return [];
  const seen = new Set();
  const anchors = [];
  const addIfRail = (x, y) => {
    if (!inBounds(map, x, y)) return;
    const key = y * map.width + x;
    if (seen.has(key)) return;
    const t = getTile(map, x, y);
    if (t && t.rail > 0) {
      seen.add(key);
      anchors.push({ x, y, key });
    }
  };
  for (let i = 0; i < fp.length; i++) {
    const { x, y } = fp[i];
    addIfRail(x, y);
    for (let di = 0; di < DIRS.length; di++) {
      addIfRail(x + DIRS[di].dx, y + DIRS[di].dy);
    }
  }
  anchors.sort((a, b) => a.key - b.key);
  return anchors;
}

/** Resolve caller owner id for RCO commands. */
function callerOwnerOf(state, opts) {
  if (opts && opts.owner !== undefined) return opts.owner ?? null;
  return state && state.activeCompanyId != null ? state.activeCompanyId : null;
}

/**
 * Register a Rail Construction Office in `state.construction.railOffices`.
 *
 * @param {object} state
 * @param {object} building city building record or `{ x, y, w?, h?, buildingId?, ownerId?, name?, railRange?, vehicles? }`
 * @returns {{ok:boolean, office?:object, alreadyRegistered?:boolean, error?:string}}
 */
export function registerRailConstructionOffice(state, building) {
  if (!state || !building || typeof building !== 'object') {
    return { ok: false, error: 'Invalid Rail Construction Office spec' };
  }
  const ox = typeof building.originX === 'number' ? building.originX : building.x;
  const oy = typeof building.originY === 'number' ? building.originY : building.y;
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) {
    return { ok: false, error: 'Invalid Rail Construction Office coordinates' };
  }

  const store = ensureRailStore(state);
  const bId = (typeof building.buildingId === 'string' && typeof building.id === 'number')
    ? building.id
    : (building.buildingId !== undefined ? building.buildingId : (building.id ?? null));
  if (bId != null) {
    const existing = store.railOffices.find((o) => o && o.buildingId === bId);
    if (existing) return { ok: true, office: existing, alreadyRegistered: true };
  }

  const callerOwner = callerOwnerOf(state, null);
  if (bId != null && Array.isArray(state.cityBuildings)) {
    const cityRec = state.cityBuildings.find((b) => b && b.id === bId);
    if (cityRec && (cityRec.ownerId ?? null) !== callerOwner) {
      return { ok: false, error: RIVAL_OWNED };
    }
  }
  if (building.ownerId !== undefined && (building.ownerId ?? null) !== callerOwner) {
    return { ok: false, error: RIVAL_OWNED };
  }
  const id = store.nextRailOfficeId++;
  const ownerId = callerOwner;
  const railRange = Number.isFinite(building.railRange) && building.railRange > 0
    ? Math.trunc(building.railRange)
    : (Number.isFinite(building.range) && building.range > 0
      ? Math.trunc(building.range)
      : RAIL_CONSTRUCTION_DEFAULT_RANGE);
  const workerCapacity = Math.max(1, Math.trunc(Number(building.workerCapacity) || 32));
  const workersAvailable = building.workersAvailable === undefined
    ? workerCapacity
    : Math.max(0, Math.min(workerCapacity, Math.trunc(Number(building.workersAvailable) || 0)));

  const office = {
    id,
    buildingId: bId,
    ownerId,
    name: building.name || `Rail Construction Office #${id}`,
    x: Math.trunc(ox),
    y: Math.trunc(oy),
    w: Number.isInteger(building.w) && building.w > 0 ? building.w : 3,
    h: Number.isInteger(building.h) && building.h > 0 ? building.h : 2,
    railRange,
    workersAvailable,
    workerCapacity,
    dispatchedCount: 0,
  };
  store.railOffices.push(office);

  if (Array.isArray(building.vehicles)) {
    for (let i = 0; i < building.vehicles.length; i++) {
      const entry = building.vehicles[i];
      const vType = typeof entry === 'string' ? entry : (entry && entry.vehicleType);
      if (vType) assignTracklayerToOffice(state, id, vType, { free: true, owner: ownerId });
    }
  }

  return { ok: true, office };
}

/**
 * Assign a rail construction unit (`tracklayer_edk` or `catenary_car`) to a Rail Construction Office.
 *
 * @param {object} state
 * @param {number} officeId
 * @param {string} [vehicleType='tracklayer_edk']
 * @param {{free?:boolean, owner?:any}|null} [opts]
 * @returns {{ok:boolean, unit?:object, tracklayer?:object, office?:object, cost?:number, error?:string}}
 */
export function assignTracklayerToOffice(state, officeId, vehicleType = 'tracklayer_edk', opts = null) {
  const store = state && state.construction;
  const office = store && Array.isArray(store.railOffices)
    ? store.railOffices.find((o) => o && o.id === officeId)
    : null;
  if (!office) return { ok: false, error: 'Rail Construction Office not found' };

  const callerOwner = callerOwnerOf(state, opts);
  if (ownerMismatch(office, { owner: callerOwner })) return { ok: false, error: RIVAL_OWNED };

  const spec = RAIL_CONSTRUCTION_VEHICLES[vehicleType] || null;
  if (!spec) return { ok: false, error: `Unknown rail construction vehicle type: ${vehicleType}` };

  const tracklayers = Array.isArray(store.tracklayers) ? store.tracklayers : (store.tracklayers = []);
  const officeUnits = tracklayers.filter((u) => u && u.officeId === office.id);
  if (officeUnits.length >= RAIL_CONSTRUCTION_MAX_UNITS) {
    return { ok: false, error: `Rail Construction Office at max capacity (${RAIL_CONSTRUCTION_MAX_UNITS} units)` };
  }

  const isFree = !!(opts && opts.free === true) || Boolean(state && state.editor);
  const cost = isFree ? 0 : (Number.isFinite(spec.cost) ? spec.cost : 16000);
  const payer = companyById(state, callerOwner) || (state && state.company) || null;
  if (cost > 0 && payer && typeof payer.money === 'number') {
    if (!infiniteMoney(state) && payer.money < cost) {
      return { ok: false, error: `Insufficient funds ($${cost} required to purchase ${spec.name})` };
    }
    if (payer.ledger && payer.ledger.current) {
      spend(payer, 'construction', cost);
    } else {
      payer.money -= cost;
    }
  }

  if (typeof store.nextTracklayerId !== 'number') store.nextTracklayerId = 1;
  const unit = {
    id: store.nextTracklayerId++,
    officeId: office.id,
    ownerId: office.ownerId ?? null,
    vehicleType: spec.id,
    status: 'idle',
    jobId: null,
    railheadTile: null,
    entryEnd: null,
    path: [],
    pathIdx: 0,
    segProgress: 0,
    x: office.x,
    y: office.y,
    dir: 2,
    animFrame: 0,
  };
  tracklayers.push(unit);
  return { ok: true, unit, tracklayer: unit, office, cost };
}

/**
 * Deterministic N/E/S/W rail-bitmask BFS from railhead tiles on/adjacent to the RCO footprint
 * to any rail tile adjacent to or overlapping `job.tiles[0]` or `job.tiles[job.tiles.length - 1]`.
 *
 * @param {object} map `{ width, height, tiles }`
 * @param {object} officePos RCO record or `{ x, y, w?, h? }`
 * @param {object} job construction job with `tiles` (or `x0, y0, x1, y1`)
 * @param {number} [maxSteps=48]
 * @returns {{path:{x:number,y:number}[], entryEnd:'start'|'end', railheadTile:{x:number,y:number}}|null}
 */
export function findRailPathToJob(map, officePos, job, maxSteps = RAIL_CONSTRUCTION_DEFAULT_RANGE) {
  if (!map || !Array.isArray(map.tiles) || !officePos || !job) return null;
  const limit = Number.isFinite(maxSteps) && maxSteps >= 0
    ? Math.trunc(maxSteps)
    : RAIL_CONSTRUCTION_DEFAULT_RANGE;

  const starts = railAnchorTiles(map, officePos);
  if (starts.length === 0) return null;

  const jobTiles = Array.isArray(job.tiles) && job.tiles.length > 0
    ? job.tiles
    : (Number.isFinite(job.x0) && Number.isFinite(job.y0)
      ? [{ x: Math.trunc(job.x0), y: Math.trunc(job.y0) }, ...(Number.isFinite(job.x1) && Number.isFinite(job.y1) ? [{ x: Math.trunc(job.x1), y: Math.trunc(job.y1) }] : [])]
      : []);
  if (jobTiles.length === 0) return null;

  const startEnd = jobTiles[0];
  const lastEnd = jobTiles[jobTiles.length - 1];
  const width = map.width;

  const goalMap = new Map();
  const addGoalRail = (x, y, entryEnd) => {
    if (!inBounds(map, x, y)) return;
    const t = getTile(map, x, y);
    if (!t || !(t.rail > 0)) return;
    const key = y * width + x;
    if (!goalMap.has(key)) goalMap.set(key, entryEnd);
  };
  const allowRampGap = job.kind === 'viaduct';
  const addEndpointGoals = (pt, entryEnd) => {
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return;
    const px = Math.trunc(pt.x);
    const py = Math.trunc(pt.y);
    addGoalRail(px, py, entryEnd);
    for (let di = 0; di < DIRS.length; di++) {
      addGoalRail(px + DIRS[di].dx, py + DIRS[di].dy, entryEnd);
      if (allowRampGap) {
        addGoalRail(px + DIRS[di].dx * 2, py + DIRS[di].dy * 2, entryEnd);
      }
    }
  };

  addEndpointGoals(startEnd, 'start');
  addEndpointGoals(lastEnd, 'end');
  if (goalMap.size === 0) return null;

  // Immediate match: railhead tile is already overlapping or adjacent to a job endpoint
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (goalMap.has(s.key)) {
      return {
        path: [{ x: s.x, y: s.y }],
        entryEnd: goalMap.get(s.key),
        railheadTile: { x: s.x, y: s.y },
      };
    }
  }

  const dist = new Map();
  const parent = new Map();
  const queue = [];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    dist.set(s.key, 0);
    parent.set(s.key, -1);
    queue.push(s);
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const curDist = dist.get(cur.key);
    if (curDist >= limit) continue;

    const tile = getTile(map, cur.x, cur.y);
    if (!tile || !(tile.rail > 0)) continue;

    for (let di = 0; di < DIRS.length; di++) {
      const d = DIRS[di];
      if (!(tile.rail & d.bit)) continue;
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (!inBounds(map, nx, ny)) continue;
      const nt = getTile(map, nx, ny);
      if (!nt || !(nt.rail > 0) || !(nt.rail & OPPOSITE[d.bit])) continue;
      const nKey = ny * width + nx;
      if (dist.has(nKey)) continue;

      dist.set(nKey, curDist + 1);
      parent.set(nKey, cur.key);

      if (goalMap.has(nKey)) {
        const rev = [];
        let k = nKey;
        while (k !== -1 && k !== undefined) {
          rev.push({ x: k % width, y: Math.floor(k / width) });
          k = parent.get(k);
        }
        rev.reverse();
        return {
          path: rev,
          entryEnd: goalMap.get(nKey),
          railheadTile: { x: rev[0].x, y: rev[0].y },
        };
      }

      queue.push({ x: nx, y: ny, key: nKey });
    }
  }

  return null;
}

/** Advance a tracklayer along its current `unit.path` by `speed` tiles. Returns true when destination reached. */
function advanceAlongRailPath(unit, speed) {
  const path = unit.path;
  if (!Array.isArray(path) || path.length <= 1 || unit.pathIdx >= path.length - 1) {
    if (Array.isArray(path) && path.length > 0) {
      const last = path[path.length - 1];
      unit.x = last.x;
      unit.y = last.y;
    }
    unit.segProgress = 0;
    return true;
  }

  unit.segProgress = (unit.segProgress || 0) + speed;
  while (unit.segProgress >= 1 && unit.pathIdx < path.length - 1) {
    unit.segProgress -= 1;
    unit.pathIdx++;
  }

  if (unit.pathIdx >= path.length - 1) {
    const last = path[path.length - 1];
    unit.x = last.x;
    unit.y = last.y;
    unit.segProgress = 0;
    return true;
  }

  const a = path[unit.pathIdx];
  const b = path[unit.pathIdx + 1];
  unit.x = Number((a.x + (b.x - a.x) * unit.segProgress).toFixed(4));
  unit.y = Number((a.y + (b.y - a.y) * unit.segProgress).toFixed(4));
  if (a.x !== b.x || a.y !== b.y) {
    unit.dir = dirBetween(a.x, a.y, b.x, b.y);
  }
  return false;
}

/** Switch a tracklayer into `returning_rail` along the reversed traveled path back to its railhead. */
function startReturnTrip(unit) {
  const traveled = Array.isArray(unit.path) && unit.path.length > 0
    ? unit.path.slice(0, Math.max(1, Math.min(unit.path.length, (unit.pathIdx || 0) + 1)))
    : [];
  const rev = traveled.length > 0
    ? traveled.reverse().map((p) => ({ x: p.x, y: p.y }))
    : (unit.railheadTile ? [{ x: unit.railheadTile.x, y: unit.railheadTile.y }] : []);
  unit.status = 'returning_rail';
  unit.jobId = null;
  unit.path = rev;
  unit.pathIdx = 0;
  unit.segProgress = 0;
  if (rev.length > 0) {
    unit.x = rev[0].x;
    unit.y = rev[0].y;
    if (rev.length > 1) {
      unit.dir = dirBetween(rev[0].x, rev[0].y, rev[1].x, rev[1].y);
    }
  }
}

/** Pull up to `want` units of `resId` from RCO/office stock, nearby storages, or customs/market. */
function pullRcoMaterial(state, office, ownerId, resId, want) {
  let remaining = Math.max(0, Number(want) || 0);
  if (!(remaining > 0)) return 0;
  let pulled = 0;
  const normOwner = ownerId ?? null;

  // 1. RCO's own materialStock
  if (office && office.materialStock && typeof office.materialStock[resId] === 'number' && office.materialStock[resId] > 0) {
    const take = Math.min(remaining, office.materialStock[resId]);
    office.materialStock[resId] -= take;
    pulled += take;
    remaining -= take;
  }

  // 2. Same-owner Construction Offices' materialStock (sorted deterministically by id)
  if (remaining > 0 && state.construction && Array.isArray(state.construction.offices)) {
    const offices = state.construction.offices
      .filter((o) => o && (o.ownerId ?? null) === normOwner && o.materialStock && o.materialStock[resId] > 0)
      .sort((a, b) => (a.id || 0) - (b.id || 0));
    for (let i = 0; i < offices.length && remaining > 0; i++) {
      const avail = offices[i].materialStock[resId] || 0;
      if (!(avail > 0)) continue;
      const take = Math.min(remaining, avail);
      offices[i].materialStock[resId] = avail - take;
      pulled += take;
      remaining -= take;
    }
  }

  // 3. Nearby completed storages/producers owned by the same company (within railRange, deterministic order)
  if (remaining > 0 && Array.isArray(state.cityBuildings) && state.cityBuildings.length > 0) {
    const ox = office ? office.x : 0;
    const oy = office ? office.y : 0;
    const maxDist = Math.max(RAIL_CONSTRUCTION_DEFAULT_RANGE, (office && office.railRange) || RAIL_CONSTRUCTION_DEFAULT_RANGE);
    const candidates = [];
    for (let i = 0; i < state.cityBuildings.length; i++) {
      const b = state.cityBuildings[i];
      if (!b || b.stage !== 3 || !b.storage || !(b.storage[resId] > 0)) continue;
      if ((b.ownerId ?? null) !== normOwner) continue;
      const bx = typeof b.originX === 'number' ? b.originX : (typeof b.x === 'number' ? b.x : ox);
      const by = typeof b.originY === 'number' ? b.originY : (typeof b.y === 'number' ? b.y : oy);
      const dist = Math.abs(bx - ox) + Math.abs(by - oy);
      if (office && dist > maxDist) continue;
      candidates.push({ b, dist, id: typeof b.id === 'number' ? b.id : Infinity, order: i });
    }
    candidates.sort((a, b) => (a.dist - b.dist) || (a.id - b.id) || (a.order - b.order));
    for (let i = 0; i < candidates.length && remaining > 0; i++) {
      const b = candidates[i].b;
      const avail = b.storage[resId] || 0;
      if (!(avail > 0)) continue;
      const take = Math.min(remaining, avail);
      b.storage[resId] = Math.max(0, avail - take);
      pulled += take;
      remaining -= take;
    }
  }

  // 4. Global supplyChain stockpile (when physicalResources is off)
  if (
    remaining > 0 &&
    getSetting(state, 'physicalResources') !== true &&
    state.supplyChain &&
    state.supplyChain.stockpile &&
    state.supplyChain.stockpile[resId] > 0
  ) {
    const avail = state.supplyChain.stockpile[resId];
    const take = Math.min(remaining, avail);
    state.supplyChain.stockpile[resId] = Math.max(0, avail - take);
    pulled += take;
    remaining -= take;
  }

  // 5. Customs import (when customs is enabled and company can afford it)
  if (remaining > 0 && customsEnabled(state)) {
    const intWant = Math.ceil(remaining);
    if (infiniteMoney(state) || state.editor) {
      pulled += remaining;
      remaining = 0;
    } else {
      const affordable = maxAffordableImportUnits(state, resId, intWant, { bloc: 'east' }, normOwner);
      if (affordable > 0) {
        const res = settleImport(state, resId, affordable, { bloc: 'east' }, normOwner);
        if (res && res.ok) {
          const used = Math.min(remaining, affordable);
          pulled += used;
          remaining -= used;
        }
      }
    }
  } else if (
    remaining > 0 &&
    getSetting(state, 'physicalResources') !== true &&
    getSetting(state, 'republicMode') !== true
  ) {
    // Non-physical / non-republic market purchase fallback when company can afford it
    const company = companyById(state, normOwner) || (state && state.company) || null;
    if (infiniteMoney(state) || state.editor || !company || typeof company.money !== 'number') {
      pulled += remaining;
      remaining = 0;
    } else {
      const spec = SUPPLY_RESOURCE_BY_ID[resId];
      const unitCost = Math.max(1, Math.round(((spec && spec.unitValue) || 50) * 1.25));
      const intWant = Math.ceil(remaining);
      const affordable = Math.min(intWant, Math.floor(Math.max(0, company.money) / unitCost));
      if (affordable > 0) {
        const cost = affordable * unitCost;
        if (company.ledger && company.ledger.current) {
          spend(company, 'construction', cost);
        } else {
          company.money -= cost;
        }
        const used = Math.min(remaining, affordable);
        pulled += used;
        remaining -= used;
      }
    }
  }

  return pulled;
}

/** Deliver materials from a tracklayer/catenary car to its active job. */
function deliverJobMaterials(state, office, job, qtyPerResource, helpers) {
  if (!job || !job.materials || !job.materials.required) return 0;
  const required = job.materials.required;
  const delivered = job.materials.delivered || (job.materials.delivered = {});
  const keys = Object.keys(required);
  const enforceRealMaterials = Boolean(
    state && (getSetting(state, 'realisticConstruction') === true || getSetting(state, 'multiMaterialConstruction') === true),
  );
  const jobOwner = (job.opts && job.opts.owner !== undefined ? job.opts.owner : null)
    ?? (office ? (office.ownerId ?? null) : null);
  let totalCredited = 0;

  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = required[resId] || 0;
    const have = delivered[resId] || 0;
    const stillNeed = Math.max(0, need - have);
    if (stillNeed <= 0) continue;

    const want = Math.min(stillNeed, qtyPerResource);
    const amount = enforceRealMaterials
      ? pullRcoMaterial(state, office, jobOwner, resId, want)
      : want;
    if (!(amount > 0)) continue;

    if (helpers && typeof helpers.creditConstructionJobMaterials === 'function') {
      totalCredited += helpers.creditConstructionJobMaterials(state, job.id, resId, amount);
    } else {
      const next = Math.min(need, have + amount);
      totalCredited += Math.max(0, next - have);
      delivered[resId] = next;
    }
  }
  return totalCredited;
}

/** Compute material completion fraction fallback if helper not provided. */
function materialFractionFallback(job) {
  const mats = job && job.materials;
  if (!mats || !mats.required) return 1;
  const keys = Object.keys(mats.required);
  let min = 1;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const need = mats.required[k] || 0;
    if (need <= 0) continue;
    const got = Math.min(need, (mats.delivered && mats.delivered[k]) || 0) / need;
    if (got < min) min = got;
  }
  return Math.max(0, Math.min(1, min));
}

/**
 * Advance all Rail Construction Offices, tracklayers, and rail-layer construction jobs by one tick.
 *
 * @param {{state:any, emit?:Function}} ctx
 * @param {{finishJob?:Function, profileForKind?:Function, jobMaterialFraction?:Function, creditConstructionJobMaterials?:Function}} [helpers]
 */
export function tickRailConstruction(ctx, helpers = null) {
  const state = ctx && ctx.state;
  const store = state && state.construction;
  if (!store) return;

  const railOffices = Array.isArray(store.railOffices) ? store.railOffices : [];
  const tracklayers = Array.isArray(store.tracklayers) ? store.tracklayers : [];
  const allJobs = Array.isArray(store.jobs) ? store.jobs : [];
  const railJobs = allJobs.filter((j) => j && j.status === 'active' && isRailLayerJob(j));

  const hasBusyUnit = tracklayers.some((u) => u && u.status !== 'idle');
  if (railJobs.length === 0 && !hasBusyUnit) return;

  const officeById = new Map();
  for (let i = 0; i < railOffices.length; i++) {
    const o = railOffices[i];
    if (o) officeById.set(o.id, o);
  }

  const jobById = new Map();
  for (let i = 0; i < railJobs.length; i++) {
    jobById.set(railJobs[i].id, railJobs[i]);
  }

  // 1. Advance active tracklayers in deterministic ascending id order
  const sortedUnits = [...tracklayers].sort((a, b) => (a.id || 0) - (b.id || 0));
  for (let i = 0; i < sortedUnits.length; i++) {
    const unit = sortedUnits[i];
    if (!unit || unit.status === 'idle') continue;

    const spec = RAIL_CONSTRUCTION_VEHICLES[unit.vehicleType] || RAIL_CONSTRUCTION_VEHICLES.tracklayer_edk;
    const speed = Number.isFinite(spec.speed) && spec.speed > 0 ? spec.speed : 0.25;
    unit.animFrame = ((unit.animFrame || 0) + 1) & 0x3fff;

    if (unit.status === 'outbound_rail') {
      const job = jobById.get(unit.jobId);
      if (!job || job.status !== 'active') {
        startReturnTrip(unit);
        continue;
      }
      const arrived = advanceAlongRailPath(unit, speed);
      if (arrived) {
        unit.status = 'laying';
        unit.segProgress = 0;
        const n = Array.isArray(job.tiles) ? job.tiles.length : 0;
        if (n > 0) {
          const anchor = unit.entryEnd === 'end' ? job.tiles[n - 1] : job.tiles[0];
          unit.x = anchor.x;
          unit.y = anchor.y;
        }
      }
      continue;
    }

    if (unit.status === 'laying') {
      const job = jobById.get(unit.jobId);
      if (!job || job.status !== 'active') {
        startReturnTrip(unit);
        continue;
      }

      // Advance materials & elapsed ticks deterministically
      const office = officeById.get(unit.officeId) || null;
      const matRate = Number.isFinite(spec.materialRate) && spec.materialRate > 0 ? spec.materialRate : 2;
      deliverJobMaterials(state, office, job, matRate, helpers);

      const curMatFrac = helpers && typeof helpers.jobMaterialFraction === 'function'
        ? helpers.jobMaterialFraction(job)
        : materialFractionFallback(job);
      const enforceRealMaterials = Boolean(
        job.materials && (getSetting(state, 'realisticConstruction') === true || getSetting(state, 'multiMaterialConstruction') === true),
      );
      let maxAllowedTicks = job.totalTicks;
      if (enforceRealMaterials && curMatFrac < 1) {
        maxAllowedTicks = Number((job.totalTicks * curMatFrac).toFixed(4));
        if ((job.elapsedTicks || 0) >= maxAllowedTicks) {
          job.stalled = true;
          job.stallReason = 'out_of_materials';
          job.buildSpeed = 0;
          continue;
        }
      }

      job.stalled = false;
      job.stallReason = null;

      const layStep = Number.isFinite(spec.layRate) && spec.layRate > 0 ? spec.layRate : 1.5;
      job.buildSpeed = layStep;
      const nextElapsed = Number(((job.elapsedTicks || 0) + layStep).toFixed(4));
      job.elapsedTicks = Math.min(maxAllowedTicks, job.totalTicks, nextElapsed);
      job.progress = Math.min(1, job.elapsedTicks / Math.max(1, job.totalTicks));

      if (helpers && typeof helpers.profileForKind === 'function') {
        const prof = helpers.profileForKind(job.kind);
        if (prof && Array.isArray(prof.phases) && prof.phases.length > 0) {
          const pIdx = Math.min(prof.phases.length - 1, Math.floor(job.progress * prof.phases.length));
          job.phase = prof.phases[pIdx];
        }
      }

      // Position tracklayer smoothly along job tiles from its entry end
      const tiles = Array.isArray(job.tiles) ? job.tiles : [];
      if (tiles.length === 1) {
        unit.x = tiles[0].x;
        unit.y = tiles[0].y;
      } else if (tiles.length > 1) {
        const maxIdx = tiles.length - 1;
        const fIdx = unit.entryEnd === 'end' ? (1 - job.progress) * maxIdx : job.progress * maxIdx;
        const i0 = Math.max(0, Math.min(maxIdx, Math.floor(fIdx)));
        const i1 = Math.max(0, Math.min(maxIdx, Math.ceil(fIdx)));
        const frac = fIdx - i0;
        const a = tiles[i0];
        const b = tiles[i1];
        unit.x = Number((a.x + (b.x - a.x) * frac).toFixed(4));
        unit.y = Number((a.y + (b.y - a.y) * frac).toFixed(4));
        if (a.x !== b.x || a.y !== b.y) {
          unit.dir = dirBetween(a.x, a.y, b.x, b.y);
        }
      }

      const matFrac = helpers && typeof helpers.jobMaterialFraction === 'function'
        ? helpers.jobMaterialFraction(job)
        : materialFractionFallback(job);
      if (job.elapsedTicks >= job.totalTicks && matFrac >= 1) {
        if (helpers && typeof helpers.finishJob === 'function') {
          helpers.finishJob(ctx, job);
        }
        jobById.delete(job.id);
        startReturnTrip(unit);
      }
      continue;
    }

    if (unit.status === 'returning_rail') {
      const done = advanceAlongRailPath(unit, speed);
      if (done) {
        unit.status = 'idle';
        unit.jobId = null;
        unit.path = [];
        unit.pathIdx = 0;
        unit.segProgress = 0;
        const office = officeById.get(unit.officeId);
        if (office) {
          unit.x = office.x;
          unit.y = office.y;
        }
      }
    }
  }

  // 2. Dispatch idle tracklayers/catenary cars to unassigned active rail jobs
  const sortedOffices = [...railOffices].sort((a, b) => (a.id || 0) - (b.id || 0));
  const sortedJobs = [...railJobs].sort((a, b) => (a.id || 0) - (b.id || 0));

  for (let i = 0; i < sortedJobs.length; i++) {
    const job = sortedJobs[i];
    if (!jobById.has(job.id)) continue;

    // Already served by an active tracklayer
    const assigned = sortedUnits.find(
      (u) => u && u.jobId === job.id && (u.status === 'outbound_rail' || u.status === 'laying'),
    );
    if (assigned) {
      if (job.stallReason !== 'out_of_materials') {
        job.stalled = false;
        job.stallReason = null;
      }
      continue;
    }

    const neededType = job.kind === 'catenary' ? 'catenary_car' : 'tracklayer_edk';
    const jobOwner = job.opts && job.opts.owner !== undefined ? job.opts.owner : null;

    let anyConnected = false;
    let best = null;
    for (let oi = 0; oi < sortedOffices.length; oi++) {
      const office = sortedOffices[oi];
      if (!office) continue;
      if ((office.ownerId ?? null) !== (jobOwner ?? null)) continue;
      const route = findRailPathToJob(state.map, office, job, office.railRange || RAIL_CONSTRUCTION_DEFAULT_RANGE);
      if (!route) continue;
      anyConnected = true;

      const idleUnit = sortedUnits.find(
        (u) => u && u.officeId === office.id && u.vehicleType === neededType && u.status === 'idle',
      );
      if (!idleUnit) continue;

      const dist = route.path.length;
      if (!best || dist < best.dist || (dist === best.dist && office.id < best.office.id)) {
        best = { office, unit: idleUnit, route, dist };
      }
    }

    if (best) {
      const { office, unit, route } = best;
      unit.status = 'outbound_rail';
      unit.jobId = job.id;
      unit.path = route.path;
      unit.entryEnd = route.entryEnd;
      unit.railheadTile = route.railheadTile;
      unit.pathIdx = 0;
      unit.segProgress = 0;
      unit.x = route.path[0].x;
      unit.y = route.path[0].y;
      if (route.path.length > 1) {
        unit.dir = dirBetween(route.path[0].x, route.path[0].y, route.path[1].x, route.path[1].y);
      }
      office.dispatchedCount = (office.dispatchedCount || 0) + 1;
      job.assignedRailOfficeId = office.id;
      job.assignedTracklayerId = unit.id;
      job.stalled = false;
      job.stallReason = null;
    } else {
      job.stalled = true;
      job.stallReason = !anyConnected
        ? 'no_rail_connection_to_rco'
        : (neededType === 'catenary_car' ? 'no_catenary_car_available' : 'no_tracklayer_available');
    }
  }
}

/**
 * Return all active (non-idle) tracklayer & catenary car units for rendering on the map.
 * Never mutates `state`.
 *
 * @param {object} state
 * @returns {Array<{id:number, officeId:number, jobId:number|null, vehicleType:string, status:string, x:number, y:number, dir:number, animFrame:number}>}
 */
export function getActiveTracklayers(state) {
  const list = state && state.construction && Array.isArray(state.construction.tracklayers)
    ? state.construction.tracklayers
    : null;
  if (!list || list.length === 0) return [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (!u || u.status === 'idle') continue;
    out.push({
      id: u.id,
      officeId: u.officeId,
      jobId: u.jobId ?? null,
      vehicleType: u.vehicleType,
      status: u.status,
      x: u.x,
      y: u.y,
      dir: u.dir ?? 2,
      animFrame: u.animFrame ?? 0,
    });
  }
  return out;
}
