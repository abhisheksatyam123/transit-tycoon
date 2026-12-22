/**
 * Construction Manager (pure, deterministic simulation subsystem).
 *
 * Manages:
 *  1. Queued and active infrastructure build jobs (roads, rail, bridges, flyovers, tunnels)
 *     with specialized animated construction vehicles.
 *  2. Construction Offices (`state.construction.offices`) that track assigned construction
 *     machinery/vehicles, crew workers, and staged materials, dispatching material + crew
 *     deliveries to active building sites and infrastructure jobs within road range.
 *     Build speed scales proportionally to available machinery + delivered workers, and
 *     stalls cleanly with a clear `stallReason` when out of materials, workers, or machinery.
 *
 * State lives lazily in state.construction = { nextId, jobs:[], completed:0, canceled:0 }.
 * When no jobs, no offices, and no strict physical construction exist, constructionTick() is
 * an O(1) no-op so baseline saves/hashes are untouched.
 */
import { CONSTRUCTION_VEHICLES, ROBOTIC_CONSTRUCTION_VEHICLES, CO_DISPATCH_VEHICLES, PHASE_MACHINERY_WEIGHTS, CONSTRUCTION_JOB_PROFILES } from '../../config/city/constructionVehicles.js';
import { isTechUnlocked } from '../progression/techTree.js';
import { buildLandBridge } from '../transport/build/landBridges.js';
import { buildViaduct as defaultBuildViaduct } from '../transport/build/viaduct.js';
import { tickRailConstruction, isRailLayerJob } from '../transport/rail/railConstruction.js';
import { linePath } from '../transport/build/network.js';
import { notify } from '../core/news.js';
import { dirBetween } from '../core/constants.js';
import { assignJobBuilders, presentJobBuilders } from '../civ/economy/campaignBuilders.js';
import { getSetting, infiniteMoney } from '../core/settings.js';
import { ownerMismatch, RIVAL_OWNED, companyById, isHumanOwner } from '../core/owner.js';
import { campaignActive } from '../industry/campaignIndustries.js';
import { spend, refundSpend } from '../company/economy.js';
import { transportGoodsFor } from '../../config/transport/infraGoods.js';
import { checkGoodsAffordable, payGoods, refundGoods, scaleGoods, PREPAID, FROM_JOB } from '../company/campaignEconomy.js';
import { sandboxPlan } from '../transport/build/buildPreview.js';
import { settleUndoJob } from '../transport/build/buildUndo.js';
import { tileOwnerId } from '../core/owner.js';
import { CUSTOMS_HOUSE_ID } from '../../config/city/customsBuildings.js';
import { BUILDING_RECIPES, SUPPLY_RESOURCE_BY_ID } from '../../config/industry/supplyChain.js';
import { isStorageBuilding } from '../industry/storage.js';
import { customsEnabled, customsBlocForTile, settleImport, maxAffordableImportUnits } from '../company/customs.js';
import { manhattan } from '../core/state.js';
import { WALK_RADIUS, workforceEnabled } from '../industry/workforce.js';
import {
  SITE_RESOURCES,
  activeSiteResources,
  strictPhysicalConstructionEnabled,
  siteAcceptsResource,
  creditSite,
  creditSiteLabor,
  siteMaterialFraction,
  syncSitePhase,
} from './constructionSites.js';
import {
  physicalDispatchEnabled,
  findRoadPath,
  spawnDispatchTrip,
  activeTripsForOffice,
  inFlightQtyForTarget,
} from '../transport/routing/dispatchTrips.js';
import { currentHistory10kEra } from '../../config/transport/historicalVehicles.js';

export const MAX_ACTIVE_JOBS = 12;
/** U1b: progress multiplier cap for builder-gated jobs (contributors beyond this add nothing). */
export const BUILDER_SPEED_CAP = 4;
/** U1b: job kinds that take builder gating (road layer only; rail and sandbox are never gated). */
const BUILDER_GATED_KINDS = new Set(['road', 'flyover', 'tunnel']);

/**
 * U1b: a job is builder-gated only when it is a campaign, human-owned, road-layer road/bridge/tunnel job
 * that carries opts.builderIds (an array, possibly empty). Stray builderIds elsewhere are ignored.
 * @returns {boolean}
 */
function isBuilderGated(state, kind, layer, opts) {
  return Array.isArray(opts && opts.builderIds) && layer === 'road' && BUILDER_GATED_KINDS.has(kind)
    && campaignActive(state) && isHumanOwner(state, (opts && opts.owner) ?? null);
}

/** U1b: villagers ordered onto a job (any physical state); used to tell 'en route' from 'nobody assigned'. */
function assignedBuilderCount(state, job) {
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  let n = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u && u.targetJobId === job.id && u.factionId === 1 && u.typeId === 'villager' && u.action !== 'dead') n++;
  }
  return n;
}

/** Profile for staged rail station construction jobs (kept local so CONSTRUCTION_JOB_PROFILES stays unchanged). */
const STATION_JOB_PROFILE = Object.freeze({
  kind: 'station',
  label: 'Rail Station',
  ticksPerTile: 36,
  crew: ['excavator', 'crane', 'track_layer'],
  phases: ['grading', 'structure', 'finishing'],
});

/** Profile for staged rail catenary electrification jobs (Wave 20 Track C3). */
export const CATENARY_JOB_PROFILE = Object.freeze({
  kind: 'catenary',
  label: 'Rail Electrification',
  ticksPerTile: 16,
  crew: ['track_layer'],
  phases: ['masts', 'wiring', 'energizing'],
});

/** Profile for staged rail viaduct construction jobs (Wave 20 Track C3). */
export const VIADUCT_JOB_PROFILE = Object.freeze({
  kind: 'viaduct',
  label: 'Rail Viaduct',
  ticksPerTile: 44,
  crew: ['pile_driver', 'crane', 'track_layer'],
  phases: ['piers', 'decking', 'laying_rail'],
});

/** Required construction materials per tile for staged infrastructure jobs in Realistic Construction mode. */
export const INFRA_MATERIAL_PER_TILE = Object.freeze({
  road:     Object.freeze({ steel: 1, concrete: 2 }),
  rail:     Object.freeze({ steel: 2, concrete: 1 }),
  bridge:   Object.freeze({ steel: 3, concrete: 3 }),
  flyover:  Object.freeze({ steel: 3, concrete: 3 }),
  tunnel:   Object.freeze({ steel: 2, concrete: 4 }),
  station:  Object.freeze({ steel: 3, concrete: 3 }),
  catenary: Object.freeze({ steel: 1, concrete: 1 }),
  viaduct:  Object.freeze({ steel: 3, concrete: 3 }),
});

/** Required multi-material quantities per tile for staged infrastructure jobs when `multiMaterialConstruction` is on. */
export const INFRA_MULTI_MATERIAL_PER_TILE = Object.freeze({
  road:     Object.freeze({ gravel: 2, asphalt: 2 }),
  rail:     Object.freeze({ gravel: 2, steel: 2, boards: 2 }),
  bridge:   Object.freeze({ gravel: 1, concrete: 3, steel: 3, cement: 1 }),
  flyover:  Object.freeze({ gravel: 1, concrete: 3, steel: 3, asphalt: 1 }),
  tunnel:   Object.freeze({ concrete: 4, steel: 2, cement: 2 }),
  station:  Object.freeze({ gravel: 1, bricks: 2, boards: 2, steel: 2, concrete: 2 }),
  catenary: Object.freeze({ steel: 1, electronics: 1 }),
  viaduct:  Object.freeze({ gravel: 1, concrete: 3, steel: 3 }),
});

/** Registered build command executors (populated by simulation/transport/build/cmdTrack.js / simulation/transport/stations/cmdStation.js to avoid circular imports). */
const _executors = {
  buildLine: null,
  buildTunnel: null,
  buildRailStation: null,
  buildRoadStop: null,
  buildDepot: null,
  convertRail: null,
  buildViaduct: null,
};

/** Register infrastructure build command executors without introducing circular module dependencies. */
export function registerConstructionExecutors(fns) {
  if (!fns || typeof fns !== 'object') return;
  if (typeof fns.buildLine === 'function') _executors.buildLine = fns.buildLine;
  if (typeof fns.buildTunnel === 'function') _executors.buildTunnel = fns.buildTunnel;
  if (typeof fns.buildRailStation === 'function') _executors.buildRailStation = fns.buildRailStation;
  if (typeof fns.buildRoadStop === 'function') _executors.buildRoadStop = fns.buildRoadStop;
  if (typeof fns.buildDepot === 'function') _executors.buildDepot = fns.buildDepot;
  if (typeof fns.convertRail === 'function') _executors.convertRail = fns.convertRail;
  if (typeof fns.buildViaduct === 'function') _executors.buildViaduct = fns.buildViaduct;
}

/** Resolve construction job profile by kind. */
function profileForKind(kind) {
  if (CONSTRUCTION_JOB_PROFILES[kind]) return CONSTRUCTION_JOB_PROFILES[kind];
  if (kind === 'station') return STATION_JOB_PROFILE;
  if (kind === 'catenary') return CATENARY_JOB_PROFILE;
  if (kind === 'viaduct') return VIADUCT_JOB_PROFILE;
  return null;
}

/** Compute deterministic material requirements scaled by tile count (multi-material when enabled). */
export function infraMaterialRequirements(kind, tileCount, state = null, opts = null) {
  const n = Math.max(1, Math.trunc(Number(tileCount) || 1));
  if (state && getSetting(state, 'multiMaterialConstruction') === true) {
    const perTile = (kind === 'road' && opts && opts.roadType === 'dirt')
      ? { gravel: 2 }
      : (INFRA_MULTI_MATERIAL_PER_TILE[kind] || INFRA_MULTI_MATERIAL_PER_TILE.road);
    const out = {};
    const keys = Object.keys(perTile);
    for (let i = 0; i < keys.length; i++) {
      const resId = keys[i];
      out[resId] = Math.max(1, Math.round((perTile[resId] || 1) * n));
    }
    return out;
  }
  const perTile = INFRA_MATERIAL_PER_TILE[kind] || INFRA_MATERIAL_PER_TILE.road;
  const out = {};
  for (let i = 0; i < SITE_RESOURCES.length; i++) {
    const resId = SITE_RESOURCES[i];
    out[resId] = Math.max(1, Math.round((perTile[resId] || 1) * n));
  }
  return out;
}

/** Fraction (0..1) of required materials delivered for an infrastructure job (1 when not material-backed). */
export function jobMaterialFraction(job) {
  const mats = job && job.materials;
  if (!mats || !mats.required) return 1;
  const required = mats.required;
  const delivered = mats.delivered || {};
  const keys = Object.keys(required);
  let min = 1;
  for (let i = 0; i < keys.length; i++) {
    const resId = keys[i];
    const need = required[resId] || 0;
    if (need <= 0) continue;
    const got = Math.min(need, delivered[resId] || 0) / need;
    if (got < min) min = got;
  }
  return Math.max(0, Math.min(1, min));
}

/** Deliver up to `qty` units of `resId` directly to a material-backed infrastructure job. */
export function creditConstructionJobMaterials(state, jobId, resId, qty) {
  const job = state?.construction?.jobs?.find((j) => j && j.id === jobId);
  if (!job || !job.materials || !job.materials.required || !resId) return 0;
  const need = job.materials.required[resId] || 0;
  if (need <= 0) return 0;
  const add = Number(qty);
  if (!Number.isFinite(add) || add <= 0) return 0;
  if (!job.materials.delivered) job.materials.delivered = {};
  const have = job.materials.delivered[resId] || 0;
  const remaining = Math.max(0, need - have);
  if (remaining <= 0) return 0;
  const take = Math.min(remaining, add);
  job.materials.delivered[resId] = have + take;
  return take;
}

/** Default Manhattan road-dispatch range (tiles) for a Construction Office. */
export const CONSTRUCTION_OFFICE_DEFAULT_RANGE = 24;

/** Default worker capacity for a Construction Office. */
export const CONSTRUCTION_OFFICE_DEFAULT_WORKERS = 16;

/** Maximum assigned construction machinery vehicles per Construction Office. */
export const CONSTRUCTION_OFFICE_MAX_MACHINERY = 8;

/** Purchase cost ($) to assign a construction machinery vehicle to a Construction Office. */
export const MACHINERY_ASSIGN_COST = 5000;

/** Deterministic machinery efficiency weight contributed by each construction vehicle type. */
export const MACHINERY_EFFICIENCY_WEIGHTS = Object.freeze({
  excavator: 0.45,
  crane: 0.55,
  paver: 0.40,
  roller: 0.35,
  pile_driver: 0.50,
  track_layer: 0.50,
  tamper: 0.40,
});

const CARDINAL_DIRS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

/** Ensure lazy state.construction container exists. */
function ensureStore(state) {
  if (!state.construction) {
    state.construction = { nextId: 1, jobs: [], completed: 0, canceled: 0, offices: [], nextOfficeId: 1 };
  }
  return state.construction;
}

/** Ensure lazy state.construction.offices list exists. */
function ensureOffices(state) {
  const store = ensureStore(state);
  if (!Array.isArray(store.offices)) store.offices = [];
  if (typeof store.nextOfficeId !== 'number') store.nextOfficeId = 1;
  if (typeof store.nextVehicleId !== 'number') store.nextVehicleId = 1;
  return store;
}

/** Execute or dry-run the underlying simulation build command for a job spec. */
function runBuildCommand(ctx, job, dryRun) {
  const opts = { ...(job.opts || {}), dryRun, instant: true, staged: false, [FROM_JOB]: true };
  delete opts.plan;
  // Campaign direct-paid jobs were charged (money and goods) when queued; the finish must not charge again.
  // Old campaign jobs from saves before direct payment were never charged, so they pay on completion.
  if (job.directPay === true && job.paid === true) opts[PREPAID] = true;
  if (job.kind === 'station') {
    if (!_executors.buildRailStation) return { ok: false, error: 'Station build executor not registered' };
    return _executors.buildRailStation(ctx, job.x0, job.y0, job.axis || 'x', job.length || 1, opts);
  }
  if (job.kind === 'tunnel') {
    if (!_executors.buildTunnel) return { ok: false, error: 'Tunnel build executor not registered' };
    return _executors.buildTunnel(ctx, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'rail' });
  }
  if (job.kind === 'flyover') {
    return buildLandBridge(ctx, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'road' });
  }
  if (job.kind === 'catenary') {
    if (!_executors.convertRail) return { ok: false, error: 'Rail electrification executor not registered' };
    return _executors.convertRail(ctx, job.x0, job.y0, job.x1, job.y1, opts);
  }
  if (job.kind === 'viaduct') {
    if (_executors.buildViaduct) {
      return _executors.buildViaduct(ctx, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'rail' });
    }
    return defaultBuildViaduct(ctx.state, job.x0, job.y0, job.x1, job.y1, { ...opts, layer: job.layer || 'rail' });
  }
  if (!_executors.buildLine) return { ok: false, error: 'Track build executor not registered' };
  const layer = job.layer || (job.kind === 'rail' ? 'rail' : 'road');
  return _executors.buildLine(ctx, layer, job.x0, job.y0, job.x1, job.y1, opts);
}

/**
 * Tiles of a job, derived from the build arguments alone (they price the goods and set the duration,
 * so a caller's own tile list is never used).
 */
function jobTiles(state, job) {
  const opts = job.opts || {};
  if (job.kind === 'station') {
    const platforms = Math.max(1, Math.min(6, Math.floor(opts.platforms) || 1));
    const length = Math.max(1, Math.min(10, job.length));
    const out = [];
    for (let p = 0; p < platforms; p++) {
      for (let i = 0; i < length; i++) {
        out.push(job.axis === 'x' ? { x: job.x0 + i, y: job.y0 + p } : { x: job.x0 + p, y: job.y0 + i });
      }
    }
    return out;
  }
  if (job.kind === 'catenary') {
    const map = state.map;
    const owner = officeCallerOwner(state, opts);
    const out = [];
    for (let y = Math.min(job.y0, job.y1); y <= Math.max(job.y0, job.y1); y++) {
      for (let x = Math.min(job.x0, job.x1); x <= Math.max(job.x0, job.x1); x++) {
        const t = map.tiles[y * map.width + x];
        if (t && t.rail && !t.elec && (tileOwnerId(t) === undefined || tileOwnerId(t) === owner)) out.push({ x, y });
      }
    }
    return out;
  }
  if (Array.isArray(opts.path) && job.kind !== 'flyover') return opts.path.map((t) => ({ x: t.x, y: t.y }));
  return linePath(job.x0, job.y0, job.x1, job.y1);
}

/** Refund the fraction `frac` of what a direct-paid job was charged. The caller keeps it from being refunded again. */
function refundJobPayment(state, job, frac) {
  if (job.directPay !== true || job.paid !== true) return { money: 0, goods: null };
  const paidMoney = Math.max(0, Math.round(Number(job.moneyPaid ?? job.cost) || 0));
  const money = Math.round(paidMoney * frac);
  const payee = companyById(state, job.ownerId ?? null) || state.company;
  if (money > 0 && payee) refundSpend(payee, 'construction', money);
  let goods = null;
  if (job.goodsPaid) {
    goods = scaleGoods(job.goodsPaid, frac);
    refundGoods(state, goods);
  }
  return { money, goods };
}

/** Close a job that will never build: refund `frac` of its payment; its undo entry no longer refunds any of it. */
function closeUnbuiltJob(state, job, frac) {
  const paidMoney = job.directPay === true && job.paid === true ? Math.max(0, Math.round(Number(job.moneyPaid ?? job.cost) || 0)) : 0;
  const paidGoods = job.paid === true ? job.goodsPaid : null;
  const refund = refundJobPayment(state, job, frac);
  if (job.directPay === true && job.paid === true) {
    job.paid = false;
    settleUndoJob(state, job.id, paidMoney, paidGoods, true);
  }
  return refund;
}

/**
 * Before a paid job builds: return the share of its payment for tiles that something else has built since it
 * was queued (an overlapping job or an instant build).
 */
function refundAlreadyBuilt(ctx, job) {
  if (job.directPay !== true || job.paid !== true || !(job.paidUnits > 0)) return;
  const check = runBuildCommand(ctx, job, true);
  if (!check.ok || !(check.newTiles < job.paidUnits)) return;
  const refund = refundJobPayment(ctx.state, job, (job.paidUnits - check.newTiles) / job.paidUnits);
  job.paidUnits = check.newTiles;
  // from here the job holds only what was not returned
  job.moneyPaid = Math.max(0, Math.round(Number(job.moneyPaid ?? job.cost) || 0)) - refund.money;
  if (job.goodsPaid) {
    job.goodsPaid = Object.fromEntries(Object.entries(job.goodsPaid)
      .map(([resId, qty]) => [resId, qty - (refund.goods[resId] || 0)]).filter(([, qty]) => qty > 0));
  }
  settleUndoJob(ctx.state, job.id, refund.money, refund.goods, false);
}

/** Why `candidate` could no longer be built once the open paid jobs are done, or null. Runs on a shadow state. */
function coveredByOpenJobs(state, open, candidate) {
  if (!open.length) return null;
  const res = sandboxPlan(state, null, (c) => {
    for (const j of open) runBuildCommand(c, j, false);
    return runBuildCommand(c, candidate, true);
  });
  return res.ok ? null : res.error;
}

/** Resolve a construction vehicle spec from classic, CO dispatch, or Age VI robotic catalogs. */
function resolveConstructionVehicleSpec(vehicleType) {
  return CONSTRUCTION_VEHICLES[vehicleType]
    || (CO_DISPATCH_VEHICLES && CO_DISPATCH_VEHICLES[vehicleType])
    || ROBOTIC_CONSTRUCTION_VEHICLES[vehicleType]
    || null;
}

/** Count autonomous robotic construction units assigned to a Construction Office. */
export function countOfficeRoboticUnits(office) {
  if (!office || !Array.isArray(office.vehicles)) return 0;
  let count = 0;
  for (let i = 0; i < office.vehicles.length; i++) {
    const v = office.vehicles[i];
    if (!v || !v.vehicleType) continue;
    const spec = resolveConstructionVehicleSpec(v.vehicleType);
    if (spec && spec.autonomous === true) count++;
  }
  return count;
}

/** Effective crew count for an office, including the virtual robotic crew floor (`roboCount * 6`). */
function officeEffectiveWorkers(office) {
  const human = Math.max(0, office && office.workersAvailable ? office.workersAvailable : 0);
  const roboCount = countOfficeRoboticUnits(office);
  return roboCount >= 1 ? Math.max(human, roboCount * 6) : human;
}

/** Create deterministic worker vehicles assigned to a construction job. */
function createWorkers(jobId, kind, tiles) {
  const prof = profileForKind(kind) || CONSTRUCTION_JOB_PROFILES.road;
  const n = Math.max(1, tiles.length);
  return prof.crew.map((vehType, idx) => {
    const spec = resolveConstructionVehicleSpec(vehType) || CONSTRUCTION_VEHICLES.excavator;
    const tileIdx = Math.min(n - 1, Math.floor((idx / Math.max(1, prof.crew.length)) * n));
    const cur = tiles[tileIdx];
    const nxt = tiles[Math.min(n - 1, tileIdx + 1)];
    const dir = (cur && nxt && (cur.x !== nxt.x || cur.y !== nxt.y)) ? dirBetween(cur.x, cur.y, nxt.x, nxt.y) : 2;
    return {
      id: jobId * 10 + idx + 1,
      vehicleType: spec.id,
      anim: spec.anim,
      tileIdx,
      progress: 0,
      forward: true,
      x: cur.x,
      y: cur.y,
      dir,
      animFrame: idx * 7,
    };
  });
}

// ---------------------------------------------------------------------------
// Construction Offices, Machinery Efficiency & Road-Range Dispatch
// ---------------------------------------------------------------------------

/** Safe tile lookup on `state.map`. */
function tileAt(map, x, y) {
  if (!map || !Array.isArray(map.tiles)) return null;
  if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
  return map.tiles[y * map.width + x] || null;
}

/** Collect road tiles within Manhattan distance 2 of `(cx, cy)` in deterministic order. */
function nearbyRoadTiles(map, cx, cy) {
  const out = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 2) continue;
      const x = cx + dx;
      const y = cy + dy;
      const t = tileAt(map, x, y);
      if (t && t.road > 0) out.push({ x, y });
    }
  }
  return out;
}

/**
 * Determine whether target `(tx, ty)` is within road range `range` of office `(ox, oy)`.
 * Requires Manhattan distance `<= range`. When `requireRoad` is true and `state.map` exists,
 * verifies road connectivity via deterministic BFS along `tile.road > 0` tiles within `range * 2` steps.
 */
export function isWithinRoadRange(state, ox, oy, tx, ty, range = CONSTRUCTION_OFFICE_DEFAULT_RANGE, requireRoad = true) {
  if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(tx) || !Number.isFinite(ty)) return false;
  const maxRange = Number.isFinite(range) && range > 0 ? range : CONSTRUCTION_OFFICE_DEFAULT_RANGE;
  if (manhattan(ox, oy, tx, ty) > maxRange) return false;
  if (!requireRoad || !state || !state.map || !Array.isArray(state.map.tiles)) return true;

  const map = state.map;
  const starts = nearbyRoadTiles(map, Math.trunc(ox), Math.trunc(oy));
  const ends = nearbyRoadTiles(map, Math.trunc(tx), Math.trunc(ty));
  if (starts.length === 0 || ends.length === 0) return false;

  const endKeys = new Set(ends.map((p) => `${p.x},${p.y}`));
  const visited = new Set();
  const queue = [];
  for (let i = 0; i < starts.length; i++) {
    const p = starts[i];
    const key = `${p.x},${p.y}`;
    if (endKeys.has(key)) return true;
    visited.add(key);
    queue.push({ x: p.x, y: p.y, steps: 0 });
  }

  const maxSteps = Math.max(maxRange * 2, maxRange + 8);
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.steps >= maxSteps) continue;
    for (let d = 0; d < CARDINAL_DIRS.length; d++) {
      const nx = cur.x + CARDINAL_DIRS[d][0];
      const ny = cur.y + CARDINAL_DIRS[d][1];
      const key = `${nx},${ny}`;
      if (visited.has(key)) continue;
      const t = tileAt(map, nx, ny);
      if (!t || !(t.road > 0)) continue;
      if (endKeys.has(key)) return true;
      visited.add(key);
      queue.push({ x: nx, y: ny, steps: cur.steps + 1 });
    }
  }
  return false;
}

/**
 * Compute aggregate machinery efficiency from vehicles assigned to a Construction Office.
 * Returns 0 when no vehicles are assigned; capped at 2.5 for conventional fleets or 4.0
 * when at least one autonomous robotic unit is assigned.
 */
export function getOfficeMachineryEfficiency(office, phase = null) {
  if (!office || !Array.isArray(office.vehicles) || office.vehicles.length === 0) return 0;
  const phaseWeights = (phase && PHASE_MACHINERY_WEIGHTS && PHASE_MACHINERY_WEIGHTS[phase])
    ? PHASE_MACHINERY_WEIGHTS[phase]
    : null;
  let sum = 0;
  let hasAutonomous = false;
  for (let i = 0; i < office.vehicles.length; i++) {
    const v = office.vehicles[i];
    if (!v || !v.vehicleType) continue;
    const spec = resolveConstructionVehicleSpec(v.vehicleType);
    if (spec && spec.autonomous === true) hasAutonomous = true;
    let weight = (spec && typeof spec.efficiency === 'number' && Number.isFinite(spec.efficiency))
      ? spec.efficiency
      : (MACHINERY_EFFICIENCY_WEIGHTS[v.vehicleType] || 0.35);
    if (phaseWeights && typeof phaseWeights[v.vehicleType] === 'number' && Number.isFinite(phaseWeights[v.vehicleType])) {
      weight *= phaseWeights[v.vehicleType];
    }
    sum += weight;
  }
  const cap = hasAutonomous ? 4.0 : 2.5;
  return Number(Math.min(cap, sum).toFixed(4));
}

/**
 * Pure deterministic build-speed scaling from available machinery, delivered workers,
 * and material availability. Stalls cleanly (`speed: 0`) with a clear `stallReason`
 * when out of materials, workers, or machinery.
 * When `roboCount >= 1`, supplies a virtual robotic crew floor (`Math.max(workers, roboCount * 6)`)
 * and raises the machinery efficiency ceiling to 4.0.
 *
 * @param {{machineryEfficiency:number, workers:number, requiredWorkers?:number, materialFraction?:number, roboCount?:number}} params
 * @returns {{speed:number, stallReason:string|null}}
 */
export function computeBuildSpeedMultiplier({
  machineryEfficiency = 0,
  workers = 0,
  requiredWorkers = 8,
  materialFraction = 1,
  roboCount = 0,
} = {}) {
  if (!(materialFraction > 0)) {
    return { speed: 0, stallReason: 'out_of_materials' };
  }
  const rCount = Math.max(0, Math.trunc(Number(roboCount) || 0));
  const effectiveWorkers = rCount >= 1 ? Math.max(workers, rCount * 6) : workers;
  if (!(effectiveWorkers > 0)) {
    return { speed: 0, stallReason: 'out_of_workers' };
  }
  if (!(machineryEfficiency > 0)) {
    return { speed: 0, stallReason: 'out_of_machinery' };
  }
  const reqW = Math.max(1, Number(requiredWorkers) || 8);
  const workerFactor = Math.min(1.5, effectiveWorkers / reqW);
  const maxMachinery = rCount >= 1 ? 4.0 : 2.5;
  const machineryFactor = Math.max(0.25, Math.min(maxMachinery, machineryEfficiency));
  const speed = Number((workerFactor * machineryFactor).toFixed(4));
  return { speed, stallReason: null };
}

/**
 * Register a Construction Office in `state.construction.offices`.
 *
 * @param {object} state game state
 * @param {{x:number, y:number, name?:string, buildingId?:number|string|null, range?:number, workersAvailable?:number, workerCapacity?:number, vehicles?:Array<string|{vehicleType:string}>, materialStock?:Record<string,number>, requireRoad?:boolean}} spec
 * @returns {{ok:boolean, office?:object, error?:string}}
 */
export function registerConstructionOffice(state, spec) {
  if (!state || !spec || !Number.isFinite(spec.x) || !Number.isFinite(spec.y)) {
    return { ok: false, error: 'Invalid Construction Office coordinates' };
  }
  const store = ensureOffices(state);
  const id = store.nextOfficeId++;
  const workerCapacity = Math.max(1, Math.trunc(Number(spec.workerCapacity) || CONSTRUCTION_OFFICE_DEFAULT_WORKERS));
  const workersAvailable = spec.workersAvailable === undefined
    ? workerCapacity
    : Math.max(0, Math.min(workerCapacity, Math.trunc(Number(spec.workersAvailable) || 0)));

  const siteRes = activeSiteResources(state) || SITE_RESOURCES;
  const materialStock = {};
  for (let i = 0; i < siteRes.length; i++) {
    const resId = siteRes[i];
    const qty = spec.materialStock && Number(spec.materialStock[resId]);
    materialStock[resId] = Number.isFinite(qty) && qty > 0 ? qty : 0;
  }
  if (spec.materialStock && typeof spec.materialStock === 'object') {
    const extraKeys = Object.keys(spec.materialStock);
    for (let i = 0; i < extraKeys.length; i++) {
      const resId = extraKeys[i];
      if (resId in materialStock) continue;
      const qty = Number(spec.materialStock[resId]);
      if (Number.isFinite(qty) && qty > 0) materialStock[resId] = qty;
    }
  }

  const ownerId = spec.ownerId ?? (state.activeCompanyId ?? null);
  const srcCfg = spec.sourceConfig && typeof spec.sourceConfig === 'object' ? spec.sourceConfig : null;
  const sourceConfig = {
    autoSource: srcCfg ? srcCfg.autoSource !== false : (spec.autoSource !== false),
    allowCustomsImport: srcCfg ? srcCfg.allowCustomsImport !== false : (spec.allowCustomsImport !== false),
    preferLocal: srcCfg ? srcCfg.preferLocal !== false : (spec.preferLocal !== false),
  };
  const office = {
    id,
    buildingId: spec.buildingId ?? null,
    ownerId,
    name: spec.name || `Construction Office #${id}`,
    x: Math.trunc(spec.x),
    y: Math.trunc(spec.y),
    ...(Number.isInteger(spec.w) && spec.w > 1 ? { w: spec.w } : {}),
    ...(Number.isInteger(spec.h) && spec.h > 1 ? { h: spec.h } : {}),
    range: Number.isFinite(spec.range) && spec.range > 0 ? Math.trunc(spec.range) : CONSTRUCTION_OFFICE_DEFAULT_RANGE,
    requireRoad: spec.requireRoad !== false,
    ...(spec.handTools === true ? { handTools: true } : {}),
    vehicles: [],
    workersAvailable,
    workerCapacity,
    materialStock,
    sourceConfig,
    dispatchedCount: 0,
  };
  store.offices.push(office);

  if (Array.isArray(spec.vehicles)) {
    for (let i = 0; i < spec.vehicles.length; i++) {
      const entry = spec.vehicles[i];
      const vType = typeof entry === 'string' ? entry : (entry && entry.vehicleType);
      if (vType) assignMachineryToOffice(state, id, vType, { free: true, owner: ownerId });
    }
  }
  return { ok: true, office };
}

/** Resolve caller owner id for Construction Office mutation commands. */
function officeCallerOwner(state, opts) {
  if (opts && opts.owner !== undefined) return opts.owner ?? null;
  return state && state.activeCompanyId != null ? state.activeCompanyId : null;
}

/** Assign a construction vehicle/machinery unit from `CONSTRUCTION_VEHICLES` or `ROBOTIC_CONSTRUCTION_VEHICLES` to an office. */
export function assignMachineryToOffice(state, officeId, vehicleType, opts = null) {
  const store = state && state.construction;
  const office = store && Array.isArray(store.offices)
    ? store.offices.find((o) => o && o.id === officeId)
    : null;
  if (!office) return { ok: false, error: 'Construction Office not found' };
  const callerOwner = officeCallerOwner(state, opts);
  if (ownerMismatch(office, { owner: callerOwner })) return { ok: false, error: RIVAL_OWNED };
  const spec = resolveConstructionVehicleSpec(vehicleType);
  if (!spec) return { ok: false, error: `Unknown construction vehicle type: ${vehicleType}` };
  if (spec.techRequired && (getSetting(state, 'techTreeGating') === true || getSetting(state, 'techDrivenAges') === true)) {
    if (!isTechUnlocked(state, spec.techRequired, callerOwner)) {
      return { ok: false, error: `Requires technology: ${spec.techRequired}` };
    }
  }
  if (office.vehicles.length >= CONSTRUCTION_OFFICE_MAX_MACHINERY) {
    return { ok: false, error: `Construction Office at max capacity (${CONSTRUCTION_OFFICE_MAX_MACHINERY} vehicles)` };
  }
  const isFree = !!(opts && opts.free === true);
  const baseCost = typeof spec.cost === 'number' && Number.isFinite(spec.cost) ? spec.cost : MACHINERY_ASSIGN_COST;
  const cost = isFree ? 0 : baseCost;
  if (cost > 0 && state && state.company && typeof state.company.money === 'number') {
    if (!infiniteMoney(state) && state.company.money < cost) {
      return { ok: false, error: `Insufficient funds ($${cost} required to purchase machinery)` };
    }
    state.company.money -= cost;
  }
  ensureOffices(state);
  const vehicle = {
    id: store.nextVehicleId++,
    vehicleType: spec.id,
    status: 'idle',
    assignedSiteId: null,
  };
  office.vehicles.push(vehicle);
  return { ok: true, vehicle, office, cost };
}

/** Remove an assigned construction vehicle from an office. */
export function removeMachineryFromOffice(state, officeId, vehicleId, opts = null) {
  const office = state?.construction?.offices?.find((o) => o && o.id === officeId);
  if (!office) return { ok: false, error: 'Construction Office not found' };
  if (ownerMismatch(office, { owner: officeCallerOwner(state, opts) })) return { ok: false, error: RIVAL_OWNED };
  const idx = office.vehicles.findIndex((v) => v && v.id === vehicleId);
  if (idx < 0) return { ok: false, error: 'Construction vehicle not found' };
  const [removed] = office.vehicles.splice(idx, 1);
  return { ok: true, vehicle: removed, office };
}

/** Update available construction crew workers for an office. */
export function setOfficeWorkers(state, officeId, workers, opts = null) {
  const office = state?.construction?.offices?.find((o) => o && o.id === officeId);
  if (!office) return { ok: false, error: 'Construction Office not found' };
  if (ownerMismatch(office, { owner: officeCallerOwner(state, opts) })) return { ok: false, error: RIVAL_OWNED };
  const n = Math.max(0, Math.min(office.workerCapacity || CONSTRUCTION_OFFICE_DEFAULT_WORKERS, Math.trunc(Number(workers) || 0)));
  office.workersAvailable = n;
  return { ok: true, office };
}

/** Stage construction materials (`steel`, `concrete`) at a Construction Office for site dispatch. */
export function stockOfficeMaterials(state, officeId, resId, qty, opts = null) {
  const office = state?.construction?.offices?.find((o) => o && o.id === officeId);
  if (!office) return { ok: false, error: 'Construction Office not found' };
  if (ownerMismatch(office, { owner: officeCallerOwner(state, opts) })) return { ok: false, error: RIVAL_OWNED };
  const add = Number(qty);
  if (!resId || !Number.isFinite(add) || add <= 0) return { ok: false, error: 'Invalid material quantity' };
  if (!office.materialStock) office.materialStock = {};
  office.materialStock[resId] = (office.materialStock[resId] || 0) + add;
  return { ok: true, stock: office.materialStock[resId], office };
}

/** Configure automatic material sourcing (local storage/producers & border customs import) for a Construction Office. */
export function setOfficeSourceConfig(state, officeId, config, opts = null) {
  const office = state?.construction?.offices?.find((o) => o && o.id === officeId);
  if (!office) return { ok: false, error: 'Construction Office not found' };
  if (ownerMismatch(office, { owner: officeCallerOwner(state, opts) })) return { ok: false, error: RIVAL_OWNED };
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return { ok: false, error: 'Invalid source config' };
  }
  const prev = office.sourceConfig && typeof office.sourceConfig === 'object'
    ? office.sourceConfig
    : { autoSource: true, allowCustomsImport: true, preferLocal: true };
  office.sourceConfig = {
    autoSource: config.autoSource !== undefined ? Boolean(config.autoSource) : prev.autoSource !== false,
    allowCustomsImport: config.allowCustomsImport !== undefined ? Boolean(config.allowCustomsImport) : prev.allowCustomsImport !== false,
    preferLocal: config.preferLocal !== undefined ? Boolean(config.preferLocal) : prev.preferLocal !== false,
  };
  return { ok: true, sourceConfig: office.sourceConfig, office };
}

/** Resolve full footprint position `{ x, y, w?, h? }` of a Construction Office for road-path anchoring. */
function officeFootprintPos(state, office) {
  const pos = { x: office.x, y: office.y };
  if (Number.isInteger(office.w) && office.w > 1) pos.w = office.w;
  if (Number.isInteger(office.h) && office.h > 1) pos.h = office.h;
  if (!pos.w && !pos.h && office.buildingId != null && Array.isArray(state && state.cityBuildings)) {
    const b = state.cityBuildings.find((cb) => cb && cb.id === office.buildingId);
    if (b) {
      if (Number.isInteger(b.w) && b.w > 1) pos.w = b.w;
      if (Number.isInteger(b.h) && b.h > 1) pos.h = b.h;
    }
  }
  return pos;
}

/** Extract anchor coordinates `(x, y)` of a city building record. */
function buildingAnchorPos(b) {
  if (!b || typeof b !== 'object') return null;
  const x = typeof b.originX === 'number' ? Math.trunc(b.originX) : (typeof b.x === 'number' ? Math.trunc(b.x) : null);
  const y = typeof b.originY === 'number' ? Math.trunc(b.originY) : (typeof b.y === 'number' ? Math.trunc(b.y) : null);
  if (x === null || y === null) return null;
  return { x, y };
}

/** Total planned pickup quantity of `resId` already reserved by in-flight `to_source`/`loading` trips from `buildingId`. */
function inFlightPickupFromSource(state, buildingId, resId) {
  const trips = state && state.dispatchTrips && Array.isArray(state.dispatchTrips.trips)
    ? state.dispatchTrips.trips
    : null;
  if (!trips || trips.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < trips.length; i++) {
    const t = trips[i];
    if (!t || (t.phase !== 'to_source' && t.phase !== 'loading')) continue;
    if (!t.source || t.source.kind !== 'building' || t.source.id !== buildingId) continue;
    if (t.resId !== resId) continue;
    sum += Math.max(0, Number(t.qty) || 0);
  }
  return sum;
}

/** Charge border import cost for `wantQty` units of `resId` pulled from a `customs_house` by a Construction Office. */
function chargeConstructionCustomsImport(state, office, resId, wantQty, bloc) {
  const qty = Math.max(0, Math.floor(Number(wantQty) || 0));
  if (qty <= 0) return { ok: false, qty: 0, cost: 0 };
  const ownerId = office && office.ownerId != null ? office.ownerId : null;
  if (infiniteMoney(state)) {
    return { ok: true, qty, cost: 0 };
  }
  if (customsEnabled(state)) {
    const affordable = maxAffordableImportUnits(state, resId, qty, { bloc }, ownerId);
    if (affordable <= 0) return { ok: false, qty: 0, cost: 0 };
    const res = settleImport(state, resId, affordable, { bloc }, ownerId);
    if (!res || !res.ok) return { ok: false, qty: 0, cost: 0 };
    return { ok: true, qty: affordable, cost: res.cost || 0 };
  }
  const spec = SUPPLY_RESOURCE_BY_ID[resId];
  const unitCost = Math.max(1, Math.round(((spec && spec.unitValue) || 50) * 1.25));
  const company = companyById(state, ownerId) || (state && state.company) || null;
  if (!company || typeof company.money !== 'number') return { ok: true, qty, cost: 0 };
  const affordable = Math.min(qty, Math.floor(Math.max(0, company.money) / unitCost));
  if (affordable <= 0) return { ok: false, qty: 0, cost: 0 };
  const cost = affordable * unitCost;
  company.money -= cost;
  return { ok: true, qty: affordable, cost };
}

/**
 * Find the best deterministic material source for `resId` reachable from `office` (and to `targetPos`).
 * Priority order:
 *  1. Local completed producer or storage building with available `resId` stock (shortest road distance, then id).
 *  2. Completed border `customs_house` when customs/money allows (shortest road distance, then id).
 */
export function findConstructionMaterialSource(state, office, resId, targetPos = null, maxSteps = 96) {
  if (!state || !office || !resId) return null;
  const cfg = office.sourceConfig && typeof office.sourceConfig === 'object' ? office.sourceConfig : null;
  if (cfg && cfg.autoSource === false) return null;
  const allowCustoms = !(cfg && cfg.allowCustomsImport === false);
  const preferLocal = !(cfg && cfg.preferLocal === false);

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  if (buildings.length === 0) return null;

  const officePos = officeFootprintPos(state, office);
  const officeOwner = office.ownerId ?? null;
  const map = state.map && Array.isArray(state.map.tiles) ? state.map : null;
  const requireRoad = office.requireRoad !== false && Boolean(map);
  const searchSteps = Math.max(Number.isFinite(maxSteps) ? maxSteps : 0, 96);

  const routeDistance = (b, pos) => {
    if (!requireRoad) {
      return manhattan(officePos.x, officePos.y, pos.x, pos.y)
        + (targetPos ? manhattan(pos.x, pos.y, targetPos.x, targetPos.y) : 0);
    }
    const p1 = findRoadPath(map, officePos, b, searchSteps);
    if (!p1) return null;
    if (targetPos) {
      const p2 = findRoadPath(map, b, targetPos, searchSteps);
      if (!p2) return null;
      return (p1.length - 1) + (p2.length - 1);
    }
    return p1.length - 1;
  };

  let bestLocal = null;
  if (preferLocal) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.stage !== 3 || b.buildingId === CUSTOMS_HOUSE_ID) continue;
      if (b.ownerId != null && officeOwner != null && b.ownerId !== officeOwner) continue;
      if (!b.storage || typeof b.storage !== 'object') continue;
      const rawStock = Number(b.storage[resId]) || 0;
      if (!(rawStock > 0)) continue;
      const recipe = BUILDING_RECIPES[b.buildingId];
      const isProducer = Boolean(recipe && recipe.outputs && recipe.outputs[resId] > 0);
      const isStorage = isStorageBuilding(b, state);
      if (!isProducer && !isStorage) continue;
      const reserved = inFlightPickupFromSource(state, b.id, resId);
      const avail = Math.max(0, rawStock - reserved);
      if (!(avail > 0)) continue;
      const pos = buildingAnchorPos(b);
      if (!pos) continue;
      const dist = routeDistance(b, pos);
      if (dist === null) continue;
      const id = typeof b.id === 'number' ? b.id : Infinity;
      if (!bestLocal || dist < bestLocal.dist || (dist === bestLocal.dist && (id < bestLocal.id || (id === bestLocal.id && i < bestLocal.order)))) {
        bestLocal = {
          kind: 'building',
          building: b,
          x: pos.x,
          y: pos.y,
          w: b.w,
          h: b.h,
          available: avail,
          isCustoms: false,
          bloc: null,
          dist,
          id,
          order: i,
        };
      }
    }
  }
  if (bestLocal) return bestLocal;

  if (!allowCustoms) return null;
  const company = companyById(state, officeOwner) || state.company || null;
  const spec = SUPPLY_RESOURCE_BY_ID[resId];
  const fallbackUnitCost = Math.max(1, Math.round(((spec && spec.unitValue) || 50) * 1.25));
  let bestCustoms = null;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage !== 3 || b.buildingId !== CUSTOMS_HOUSE_ID) continue;
    const pos = buildingAnchorPos(b);
    if (!pos) continue;
    const bloc = b.customsBloc || (map ? customsBlocForTile(map, pos.x, pos.y) : 'east') || 'east';
    let canAfford = infiniteMoney(state);
    if (!canAfford) {
      if (customsEnabled(state)) {
        canAfford = maxAffordableImportUnits(state, resId, 1, { bloc }, officeOwner) >= 1;
      } else {
        canAfford = !company || typeof company.money !== 'number' || company.money >= fallbackUnitCost;
      }
    }
    if (!canAfford) continue;
    const dist = routeDistance(b, pos);
    if (dist === null) continue;
    const id = typeof b.id === 'number' ? b.id : Infinity;
    if (!bestCustoms || dist < bestCustoms.dist || (dist === bestCustoms.dist && (id < bestCustoms.id || (id === bestCustoms.id && i < bestCustoms.order)))) {
      bestCustoms = {
        kind: 'customs',
        building: b,
        x: pos.x,
        y: pos.y,
        w: b.w,
        h: b.h,
        available: Infinity,
        isCustoms: true,
        bloc,
        dist,
        id,
        order: i,
      };
    }
  }
  return bestCustoms;
}

/** Return all registered Construction Offices in deterministic ascending id order. */
export function listConstructionOffices(state) {
  const offices = state?.construction?.offices;
  if (!Array.isArray(offices)) return [];
  return [...offices].sort((a, b) => a.id - b.id);
}

/** Local walkable residential workforce near `(tx, ty)` when `workforce` is enabled. */
function localWalkableWorkers(state, tx, ty) {
  if (!workforceEnabled(state) || !Array.isArray(state.cityBuildings)) return 0;
  let total = 0;
  for (let i = 0; i < state.cityBuildings.length; i++) {
    const b = state.cityBuildings[i];
    if (!b || b.stage !== 3 || !(b.pop > 0)) continue;
    const bx = typeof b.originX === 'number' ? b.originX : b.x;
    const by = typeof b.originY === 'number' ? b.originY : b.y;
    if (!Number.isFinite(bx) || !Number.isFinite(by)) continue;
    if (manhattan(bx, by, tx, ty) <= WALK_RADIUS) {
      total += Math.max(1, Math.round(b.pop * 0.4));
    }
  }
  return total;
}

/** Find all offices within road range of `(tx, ty)`, ordered by ascending office id. */
function officesInRangeOf(state, tx, ty) {
  const offices = listConstructionOffices(state);
  const matched = [];
  for (let i = 0; i < offices.length; i++) {
    const o = offices[i];
    if (isWithinRoadRange(state, o.x, o.y, tx, ty, o.range, o.requireRoad !== false)) {
      matched.push(o);
    }
  }
  return matched;
}

/**
 * Dispatch material + crew deliveries from Construction Offices within road range to all active
 * city-building construction sites (`stage < 3 && building.site`).
 * Scales build speed proportionally to available machinery + delivered workers and sets a clear
 * `site.stallReason` when out of materials, workers, machinery, or office range.
 *
 * @param {object} state game state
 * @returns {{dispatchedSites:number, stalledSites:number, materialsDelivered:number, laborDelivered:number}}
 */
/** Pick an idle vehicle from `office.vehicles` suitable for material hauling or worker shuttling. */
function pickIdleOfficeVehicle(office, purpose, resId = null) {
  if (!office || !Array.isArray(office.vehicles) || office.vehicles.length === 0) return null;
  const idle = [];
  for (let i = 0; i < office.vehicles.length; i++) {
    const v = office.vehicles[i];
    if (v && v.status === 'idle') idle.push(v);
  }
  if (idle.length === 0) return null;
  if (purpose === 'workers') {
    const bus = idle.find((v) => {
      const spec = resolveConstructionVehicleSpec(v.vehicleType);
      return (spec && (spec.role === 'workers' || spec.role === 'shuttle' || spec.workerCapacity > 0))
        || v.vehicleType === 'worker_bus' || v.vehicleType === 'microbus';
    });
    return bus || idle[0];
  }
  const matched = idle.find((v) => {
    const spec = resolveConstructionVehicleSpec(v.vehicleType);
    if (!spec) return false;
    if (Array.isArray(spec.cargoTypes) && resId && spec.cargoTypes.includes(resId)) return true;
    return spec.role === 'cargo' || spec.role === 'mixer' || spec.capacity > 0;
  });
  return matched || idle[0];
}

export function dispatchConstructionOffices(state, opts = null) {
  const summary = { dispatchedSites: 0, stalledSites: 0, materialsDelivered: 0, laborDelivered: 0 };
  if (!state) return summary;

  const usePhysical = physicalDispatchEnabled(state) && !(opts && opts.instant === true);
  const siteResources = activeSiteResources(state) || SITE_RESOURCES;
  const offices = listConstructionOffices(state);

  // Reset idle/completed vehicle dispatch status deterministically before each dispatch pass;
  // in physical dispatch mode, keep vehicles locked while their dispatch trip is en route.
  for (let i = 0; i < offices.length; i++) {
    const office = offices[i];
    const vehs = office.vehicles || [];
    const busyVehicleIds = usePhysical
      ? new Set(activeTripsForOffice(state, 'co', office.id).map((t) => t && t.officeVehicleId).filter((id) => id != null))
      : null;
    for (let j = 0; j < vehs.length; j++) {
      if (busyVehicleIds && busyVehicleIds.has(vehs[j].id)) {
        vehs[j].status = 'dispatched';
      } else {
        vehs[j].status = 'idle';
        vehs[j].assignedSiteId = null;
      }
    }
  }

  const buildings = Array.isArray(state.cityBuildings) ? state.cityBuildings : [];
  const strict = strictPhysicalConstructionEnabled(state);
  const sites = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.stage >= 3 || !b.site) continue;
    sites.push(b);
  }
  sites.sort((a, b) => (a.id || 0) - (b.id || 0));

  for (let i = 0; i < sites.length; i++) {
    const b = sites[i];
    if (strict) b.site.requireLabor = true;

    const tx = typeof b.originX === 'number' ? b.originX : b.x;
    const ty = typeof b.originY === 'number' ? b.originY : b.y;
    const bOwner = b.ownerId ?? null;
    const reachable = officesInRangeOf(state, tx, ty).filter((office) => (office.ownerId ?? null) === bOwner);

    // 1. Material dispatch from in-range Construction Offices that have vehicles + crew (or autonomous robots)
    for (let k = 0; k < reachable.length; k++) {
      const office = reachable[k];
      const eff = getOfficeMachineryEfficiency(office);
      if (!(eff > 0) || !(officeEffectiveWorkers(office) > 0)) continue;
      const batchSize = Math.max(1, Math.floor(2 * eff));
      const maxSteps = Math.max((office.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) * 2, (office.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) + 8);
      for (let r = 0; r < siteResources.length; r++) {
        const resId = siteResources[r];
        if (!siteAcceptsResource(state, b, resId)) continue;
        const req = (b.site.required && b.site.required[resId]) || 0;
        const del = (b.site.delivered && b.site.delivered[resId]) || 0;
        const inFlight = usePhysical ? inFlightQtyForTarget(state, 'site', b.id, resId) : 0;
        const remaining = Math.max(0, req - del - inFlight);
        if (remaining <= 0) continue;
        const avail = (office.materialStock && office.materialStock[resId]) || 0;
        if (usePhysical) {
          const veh = pickIdleOfficeVehicle(office, 'material', resId);
          if (!veh) break;
          const vehSpec = resolveConstructionVehicleSpec(veh.vehicleType);
          const cap = (vehSpec && Number.isFinite(vehSpec.capacity) && vehSpec.capacity > 0)
            ? vehSpec.capacity
            : Math.max(batchSize, 4);
          if (avail > 0) {
            const send = Math.min(avail, cap, remaining);
            if (send <= 0) continue;
            const res = spawnDispatchTrip(state, {
              domain: 'co',
              officeId: office.id,
              officeVehicleId: veh.id,
              ownerId: office.ownerId ?? null,
              vehicleType: veh.vehicleType,
              role: (vehSpec && vehSpec.role) || 'cargo',
              officePos: officeFootprintPos(state, office),
              target: { kind: 'site', id: b.id, x: tx, y: ty, w: b.w, h: b.h },
              resId,
              qty: send,
              loadedQty: send,
              alreadyLoaded: true,
              maxSteps,
            });
            if (res && res.ok) {
              office.materialStock[resId] = avail - send;
              veh.status = 'dispatched';
              veh.assignedSiteId = b.id;
              office.dispatchedCount = (office.dispatchedCount || 0) + 1;
            }
            continue;
          }
          // Auto-fetch from local producer/storage or border customs_house via a `to_source` trip
          const src = findConstructionMaterialSource(state, office, resId, { x: tx, y: ty, w: b.w, h: b.h }, Math.max(maxSteps, 96));
          if (!src) continue;
          let send = Math.min(cap, remaining, src.isCustoms ? remaining : src.available);
          if (send <= 0) continue;
          if (src.isCustoms) {
            const paid = chargeConstructionCustomsImport(state, office, resId, send, src.bloc);
            if (!paid.ok || paid.qty <= 0) continue;
            send = paid.qty;
          }
          const res = spawnDispatchTrip(state, {
            domain: 'co',
            officeId: office.id,
            officeVehicleId: veh.id,
            ownerId: office.ownerId ?? null,
            vehicleType: veh.vehicleType,
            role: (vehSpec && vehSpec.role) || 'cargo',
            officePos: officeFootprintPos(state, office),
            source: { kind: src.kind, id: src.building.id, x: src.x, y: src.y, w: src.w, h: src.h },
            target: { kind: 'site', id: b.id, x: tx, y: ty, w: b.w, h: b.h },
            resId,
            qty: send,
            loadedQty: src.isCustoms ? send : 0,
            alreadyLoaded: false,
            maxSteps: Math.max(maxSteps, 96),
          });
          if (res && res.ok) {
            veh.status = 'dispatched';
            veh.assignedSiteId = b.id;
            office.dispatchedCount = (office.dispatchedCount || 0) + 1;
          } else if (src.isCustoms) {
            if (!office.materialStock) office.materialStock = {};
            office.materialStock[resId] = (office.materialStock[resId] || 0) + send;
          }
          continue;
        }
        if (avail > 0) {
          const send = Math.min(avail, batchSize, remaining);
          const accepted = creditSite(state, b, resId, send);
          if (accepted > 0) {
            office.materialStock[resId] = avail - accepted;
            office.dispatchedCount = (office.dispatchedCount || 0) + 1;
            summary.materialsDelivered += accepted;
          }
          continue;
        }
        const src = findConstructionMaterialSource(state, office, resId, { x: tx, y: ty, w: b.w, h: b.h }, Math.max(maxSteps, 96));
        if (!src) continue;
        let send = Math.min(batchSize, remaining, src.isCustoms ? remaining : src.available);
        if (send <= 0) continue;
        if (src.isCustoms) {
          const paid = chargeConstructionCustomsImport(state, office, resId, send, src.bloc);
          if (!paid.ok || paid.qty <= 0) continue;
          send = paid.qty;
        }
        const accepted = creditSite(state, b, resId, send);
        if (accepted > 0) {
          if (!src.isCustoms && src.building && src.building.storage) {
            src.building.storage[resId] = Math.max(0, (src.building.storage[resId] || 0) - accepted);
          }
          office.dispatchedCount = (office.dispatchedCount || 0) + 1;
          summary.materialsDelivered += accepted;
        } else if (src.isCustoms) {
          if (!office.materialStock) office.materialStock = {};
          office.materialStock[resId] = (office.materialStock[resId] || 0) + send;
        }
      }
    }

    // 2. Crew + machinery dispatch & build speed scaling
    let totalMachinery = 0;
    let totalWorkers = 0;
    let totalRoboCount = 0;
    let primaryOffice = null;
    for (let k = 0; k < reachable.length; k++) {
      const office = reachable[k];
      const eff = getOfficeMachineryEfficiency(office);
      const effWorkers = officeEffectiveWorkers(office);
      totalMachinery += eff;
      totalWorkers += Math.max(0, office.workersAvailable || 0);
      totalRoboCount += countOfficeRoboticUnits(office);
      if (!primaryOffice && eff > 0 && effWorkers > 0) primaryOffice = office;
    }
    if (totalWorkers === 0) {
      totalWorkers = localWalkableWorkers(state, tx, ty);
    }

    const matFrac = siteMaterialFraction(b);
    if (reachable.length === 0 && totalMachinery <= 0) {
      if (strict) {
        b.site.machineryEfficiency = 0;
        b.site.workersOnSite = 0;
        b.site.assignedOfficeId = null;
        syncSitePhase(b, state);
        b.site.stallReason = matFrac <= 0 ? 'out_of_materials' : 'no_construction_office_in_range';
        summary.stalledSites++;
      }
      continue;
    }

    const effectiveWorkersOnSite = totalRoboCount >= 1
      ? Math.max(totalWorkers, totalRoboCount * 6)
      : totalWorkers;

    const speedInfo = computeBuildSpeedMultiplier({
      machineryEfficiency: totalMachinery,
      workers: totalWorkers,
      requiredWorkers: 8,
      materialFraction: matFrac,
      roboCount: totalRoboCount,
    });

    if (speedInfo.speed <= 0) {
      b.site.machineryEfficiency = totalMachinery;
      b.site.workersOnSite = effectiveWorkersOnSite;
      b.site.assignedOfficeId = primaryOffice ? primaryOffice.id : null;
      if (strict) b.speedMultiplier = 0;
      syncSitePhase(b, state);
      b.site.stallReason = speedInfo.stallReason;
      summary.stalledSites++;
      continue;
    }

    if (usePhysical) {
      const shuttleOffice = primaryOffice || reachable[0];
      if (shuttleOffice) {
        const activeCo = activeTripsForOffice(state, 'co', shuttleOffice.id);
        const alreadyShuttling = activeCo.some(
          (t) => t && t.target && t.target.kind === 'site' && t.target.id === b.id && (t.role === 'workers' || t.workers > 0)
        );
        if (!alreadyShuttling) {
          const veh = pickIdleOfficeVehicle(shuttleOffice, 'workers');
          if (veh) {
            const maxSteps = Math.max((shuttleOffice.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) * 2, (shuttleOffice.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) + 8);
            const eff = getOfficeMachineryEfficiency(shuttleOffice, b.site.phase || null);
            const res = spawnDispatchTrip(state, {
              domain: 'co',
              officeId: shuttleOffice.id,
              officeVehicleId: veh.id,
              ownerId: shuttleOffice.ownerId ?? null,
              vehicleType: veh.vehicleType,
              role: 'workers',
              officePos: officeFootprintPos(state, shuttleOffice),
              target: { kind: 'site', id: b.id, x: tx, y: ty, w: b.w, h: b.h },
              workers: effectiveWorkersOnSite,
              machineryEfficiency: eff,
              workUnits: speedInfo.speed,
              alreadyLoaded: true,
              maxSteps,
            });
            if (res && res.ok) {
              veh.status = 'dispatched';
              veh.assignedSiteId = b.id;
              shuttleOffice.dispatchedCount = (shuttleOffice.dispatchedCount || 0) + 1;
            }
          }
        }
      }
      b.speedMultiplier = speedInfo.speed;
      b.site.workersOnSite = effectiveWorkersOnSite;
      b.site.assignedOfficeId = primaryOffice ? primaryOffice.id : (reachable[0] ? reachable[0].id : null);
      syncSitePhase(b, state);
      b.site.stallReason = null;
      summary.dispatchedSites++;
      continue;
    }

    const creditedLabor = creditSiteLabor(state, b, speedInfo.speed, totalMachinery);
    b.speedMultiplier = speedInfo.speed;
    b.site.workersOnSite = effectiveWorkersOnSite;
    b.site.assignedOfficeId = primaryOffice ? primaryOffice.id : (reachable[0] ? reachable[0].id : null);
    syncSitePhase(b, state);
    b.site.stallReason = null;

    // Mark vehicles on the dispatching office as active on this site
    const activeOffice = primaryOffice || reachable[0];
    if (activeOffice && Array.isArray(activeOffice.vehicles)) {
      for (let v = 0; v < activeOffice.vehicles.length; v++) {
        if (activeOffice.vehicles[v].status === 'idle') {
          activeOffice.vehicles[v].status = 'dispatched';
          activeOffice.vehicles[v].assignedSiteId = b.id;
        }
      }
      activeOffice.dispatchedCount = (activeOffice.dispatchedCount || 0) + 1;
    }

    summary.dispatchedSites++;
    summary.laborDelivered = Number((summary.laborDelivered + creditedLabor).toFixed(4));
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Infrastructure Construction Jobs
// ---------------------------------------------------------------------------

/**
 * Queue a new construction job (validates with dryRun first).
 * @param {{state:any, emit?:Function}} ctx
 * @param {{kind:'road'|'rail'|'bridge'|'flyover'|'tunnel', x0:number, y0:number, x1:number, y1:number, layer?:'road'|'rail', opts?:object}} spec
 * @returns {{ok:true, job:any, cost:number}|{ok:false, error:string}}
 */
export function queueConstructionJob(ctx, spec) {
  const { state } = ctx;
  const kind = spec && spec.kind;
  const prof = profileForKind(kind);
  if (!prof) return { ok: false, error: `Unknown construction job kind: ${kind}` };
  const store = ensureStore(state);
  const openCount = store.jobs.filter((j) => j.status === 'active' || j.status === 'paused').length;
  if (openCount >= MAX_ACTIVE_JOBS) return { ok: false, error: `Maximum ${MAX_ACTIVE_JOBS} active construction jobs` };

  // road/rail/station/catenary kinds fix their layer (it decides the price); bridges and tunnels take either
  const fixedLayer = kind === 'road' ? 'road' : (kind === 'rail' || kind === 'station' || kind === 'catenary' ? 'rail' : null);
  const layer = fixedLayer || ((spec.layer === 'rail' || spec.layer === 'road') ? spec.layer : (kind === 'viaduct' ? 'rail' : 'road'));
  const candidate = {
    kind, layer,
    x0: spec.x0, y0: spec.y0, x1: spec.x1, y1: spec.y1,
    opts: spec.opts ? { ...spec.opts } : {},
  };
  if (kind === 'station') {
    candidate.axis = spec.axis === 'y' ? 'y' : 'x';
    candidate.length = Math.max(1, Math.trunc(Number(spec.length) || 1));
  }
  const check = runBuildCommand(ctx, candidate, true);
  if (!check.ok) return check;

  const tiles = jobTiles(state, candidate);
  if (!tiles.length) return { ok: false, error: 'Empty construction path' };

  const id = store.nextId++;
  const builderGated = isBuilderGated(state, kind, layer, spec.opts);
  const totalTicks = Math.max(24, tiles.length * prof.ticksPerTile);
  const jobOwnerId = officeCallerOwner(state, spec.opts);
  const job = {
    id, kind, layer,
    ...(jobOwnerId != null ? { ownerId: jobOwnerId } : {}),
    label: `${prof.label} (${spec.x0},${spec.y0}→${spec.x1},${spec.y1})`,
    x0: spec.x0, y0: spec.y0, x1: spec.x1, y1: spec.y1,
    opts: candidate.opts,
    tiles,
    cost: check.cost || 0,
    totalTicks,
    elapsedTicks: 0,
    progress: 0,
    status: 'active',
    phase: prof.phases[0],
    // U1b: gated jobs get no decorative crew; only real assigned villagers build them.
    workers: builderGated ? [] : createWorkers(id, kind, tiles),
  };
  if (kind === 'station') {
    job.axis = candidate.axis;
    job.length = candidate.length;
  }
  // U1b: campaign manual roads pass opts.builderIds (possibly empty); progress then needs present villagers.
  if (builderGated) {
    job.builderGated = true;
    job.builderIds = spec.opts.builderIds.map(Number);
  }
  // Singularity campaign (D1): transport infrastructure is paid directly when queued (money + goods from the
  // faction stockpile) and attaches no office-delivered materials. Other modes keep their material rules.
  const h10Era = currentHistory10kEra(state);
  const directPay = campaignActive(state) && isHumanOwner(state, jobOwnerId);
  let goodsPaid = null;
  if (directPay) {
    job.directPay = true;
    const open = store.jobs.filter((j) => (j.status === 'active' || j.status === 'paused') && j.directPay === true && j.paid === true);
    const covered = coveredByOpenJobs(state, open, { ...candidate, directPay: false });
    if (covered) return { ok: false, error: 'Already covered by a queued construction job: ' + covered, reason: 'queued' };
    const eraIndex = h10Era ? h10Era.index : 0;
    // goods are charged for the tiles this job really adds (existing road is not paid again)
    const units = check.newTiles ?? tiles.length;
    if (check.newTiles !== undefined) job.paidUnits = check.newTiles;
    const goods = units > 0 ? transportGoodsFor(eraIndex, kind, layer, units) : {};
    const afford = checkGoodsAffordable(state, goods);
    if (!afford.ok) return { ok: false, error: afford.error, reason: 'goods' };
    const payee = companyById(state, jobOwnerId) || state.company;
    let moneyPaid = 0;
    if (payee && typeof payee.money === 'number' && !infiniteMoney(state)) {
      const cost = Math.max(0, Math.round(Number(job.cost) || 0));
      if (cost > 0) {
        if (payee.money < cost) return { ok: false, error: 'Not enough money' };
        spend(payee, 'construction', cost);
        moneyPaid = cost;
      }
    }
    job.moneyPaid = moneyPaid;
    goodsPaid = goods;
    payGoods(state, goods);
    job.paid = true;
    job.goodsPaid = goodsPaid;
  } else {
    // Before the Industrial Revolution villagers build from local timber and stone, so no factory materials
    // (steel/concrete) are required; from the Industrial era on the normal rules apply.
    const preIndustrial = !!h10Era && h10Era.index < 2;
    const needsMaterials = (!preIndustrial && (spec.requireMaterials === true || getSetting(state, 'realisticConstruction') === true))
      || (spec.materials && typeof spec.materials === 'object');
    if (needsMaterials) {
      const required = (spec.materials && typeof spec.materials === 'object')
        ? { ...spec.materials }
        : infraMaterialRequirements(kind, tiles.length, state, candidate.opts);
      const delivered = {};
      const reqKeys = Object.keys(required);
      for (let i = 0; i < reqKeys.length; i++) {
        delivered[reqKeys[i]] = 0;
      }
      job.materials = { required, delivered };
    }
  }
  store.jobs.push(job);
  if (job.builderGated && job.builderIds.length) assignJobBuilders(state, job, job.builderIds);
  notify(ctx, `Construction started: ${job.label}`, 'info', 'general');
  if (ctx.emit) ctx.emit('construction', { status: 'started', job });
  return { ok: true, job, cost: job.cost, ...(goodsPaid ? { goodsPaid } : {}) };
}

/** Pause an active job. */
export function pauseConstructionJob(ctx, jobId, opts = null) {
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'active') return { ok: false, error: 'Active job not found' };
  if (ownerMismatch(job, { owner: officeCallerOwner(ctx.state, opts) })) return { ok: false, error: RIVAL_OWNED };
  job.status = 'paused';
  return { ok: true, job };
}

/** Resume a paused job. */
export function resumeConstructionJob(ctx, jobId, opts = null) {
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId);
  if (!job || job.status !== 'paused') return { ok: false, error: 'Paused job not found' };
  if (ownerMismatch(job, { owner: officeCallerOwner(ctx.state, opts) })) return { ok: false, error: RIVAL_OWNED };
  job.status = 'active';
  return { ok: true, job };
}

/** Cancel an active or paused job without committing infrastructure. */
export function cancelConstructionJob(ctx, jobId, opts = null) {
  const store = ctx.state.construction;
  if (!store) return { ok: false, error: 'No construction jobs' };
  const idx = store.jobs.findIndex((j) => j.id === jobId && (j.status === 'active' || j.status === 'paused'));
  if (idx < 0) return { ok: false, error: 'Job not found' };
  if (ownerMismatch(store.jobs[idx], { owner: officeCallerOwner(ctx.state, opts) })) return { ok: false, error: RIVAL_OWNED };
  const [removed] = store.jobs.splice(idx, 1);
  store.canceled++;
  // Campaign direct payment: refund in proportion to the work not yet done (money + goods).
  const frac = Math.max(0, Math.min(1, 1 - (Number(removed.progress) || 0)));
  const { money: refunded, goods: goodsRefund } = closeUnbuiltJob(ctx.state, removed, frac);
  notify(ctx, 'Construction canceled: ' + removed.label, 'info', 'general');
  return { ok: true, job: removed, ...(refunded || goodsRefund ? { refund: { money: refunded, goods: goodsRefund } } : {}) };
}

/** Commit a job immediately (used on natural completion and rush-complete). */
function finishJob(ctx, job) {
  refundAlreadyBuilt(ctx, job);
  const res = runBuildCommand(ctx, job, false);
  const store = ctx.state.construction;
  if (res.ok) {
    job.elapsedTicks = job.totalTicks;
    job.progress = 1;
    job.status = 'done';
    store.completed++;
    notify(ctx, `Construction completed: ${job.label}`, 'good', 'general');
    if (ctx.emit) ctx.emit('construction', { status: 'completed', job, cost: res.cost });
  } else {
    job.status = 'failed';
    job.error = res.error;
    closeUnbuiltJob(ctx.state, job, 1);
    notify(ctx, `Construction halted (${job.label}): ${res.error}`, 'bad', 'general');
    if (ctx.emit) ctx.emit('construction', { status: 'failed', job, error: res.error });
  }
  // Remove finished/failed job from active list
  store.jobs = store.jobs.filter((j) => j.id !== job.id);
  return res;
}

/** Immediately complete an active/paused job and commit its infrastructure. */
export function rushConstructionJob(ctx, jobId, opts = null) {
  if (ctx && ctx.state && getSetting(ctx.state, 'noInstantConstruction') === true) {
    const msg = 'Instant construction rush disabled in Realistic Mode';
    return { ok: false, error: msg, reason: msg };
  }
  const job = ctx.state.construction?.jobs.find((j) => j.id === jobId && (j.status === 'active' || j.status === 'paused'));
  if (!job) return { ok: false, error: 'Job not found' };
  if (ownerMismatch(job, { owner: officeCallerOwner(ctx.state, opts) })) return { ok: false, error: RIVAL_OWNED };
  // U1b: rushing is an instant finish, so it still needs a real villager on site (no builder bypass).
  if (job.builderGated && presentJobBuilders(ctx.state, job).length === 0) {
    return { ok: false, error: 'Rush needs assigned villagers on site', reason: 'no_builders' };
  }
  return finishJob(ctx, job);
}

/** Find Construction Offices within road range of either endpoint of an infrastructure job. */
function officesInRangeOfJob(state, job) {
  const offices = listConstructionOffices(state);
  const jobOwner = job.ownerId ?? null;
  const anchors = [{ x: job.x0, y: job.y0 }];
  if (job.x1 !== job.x0 || job.y1 !== job.y0) anchors.push({ x: job.x1, y: job.y1 });
  const matched = [];
  for (let i = 0; i < offices.length; i++) {
    const o = offices[i];
    if ((o.ownerId ?? null) !== jobOwner) continue;
    const reqRoad = o.requireRoad !== false;
    let inRange = false;
    for (let a = 0; a < anchors.length; a++) {
      if (isWithinRoadRange(state, o.x, o.y, anchors[a].x, anchors[a].y, o.range, reqRoad)) {
        inRange = true;
        break;
      }
    }
    if (inRange) matched.push(o);
  }
  return matched;
}

/** Resolve a road-reachable target coordinate for an infrastructure construction job. */
function resolveJobRoadTarget(state, office, job, maxSteps) {
  const p0 = { x: job.x0, y: job.y0 };
  const p1 = { x: job.x1, y: job.y1 };
  const map = state && state.map && Array.isArray(state.map.tiles) ? state.map : null;
  if (!map) return p0;
  const oPos = officeFootprintPos(state, office);
  if (findRoadPath(map, oPos, p0, maxSteps)) return p0;
  if ((p1.x !== p0.x || p1.y !== p0.y) && findRoadPath(map, oPos, p1, maxSteps)) return p1;
  const anchors = p1.x !== p0.x || p1.y !== p0.y ? [p0, p1] : [p0];
  for (let a = 0; a < anchors.length; a++) {
    const roads = nearbyRoadTiles(map, Math.trunc(anchors[a].x), Math.trunc(anchors[a].y));
    for (let i = 0; i < roads.length; i++) {
      if (findRoadPath(map, oPos, roads[i], maxSteps)) return roads[i];
    }
  }
  return p0;
}

/** Dispatch staged or auto-fetched materials from in-range Construction Offices to a material-backed infrastructure job. */
function dispatchMaterialsToJob(reachable, job, state = null, opts = null) {
  if (!job || !job.materials || !job.materials.required) return 0;
  const required = job.materials.required;
  const delivered = job.materials.delivered || (job.materials.delivered = {});
  const resKeys = Object.keys(required);
  const usePhysical = Boolean(state && physicalDispatchEnabled(state) && !(opts && opts.instant === true));
  let totalDelivered = 0;
  for (let k = 0; k < reachable.length; k++) {
    const office = reachable[k];
    const eff = getOfficeMachineryEfficiency(office);
    if (!(eff > 0) || !(officeEffectiveWorkers(office) > 0)) continue;
    const batchSize = Math.max(1, Math.floor(2 * eff));
    const maxSteps = Math.max((office.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) * 2, (office.range || CONSTRUCTION_OFFICE_DEFAULT_RANGE) + 8);
    const sourceMaxSteps = Math.max(maxSteps, 96);
    const targetPos = resolveJobRoadTarget(state, office, job, maxSteps);
    for (let r = 0; r < resKeys.length; r++) {
      const resId = resKeys[r];
      const need = required[resId] || 0;
      const have = delivered[resId] || 0;
      const inFlight = usePhysical ? inFlightQtyForTarget(state, 'infra_job', job.id, resId) : 0;
      const remaining = Math.max(0, need - have - inFlight);
      if (remaining <= 0) continue;
      const avail = (office.materialStock && office.materialStock[resId]) || 0;
      if (usePhysical) {
        const veh = pickIdleOfficeVehicle(office, 'material', resId);
        if (!veh) break;
        const vehSpec = resolveConstructionVehicleSpec(veh.vehicleType);
        const cap = (vehSpec && Number.isFinite(vehSpec.capacity) && vehSpec.capacity > 0)
          ? vehSpec.capacity
          : Math.max(batchSize, 4);
        if (avail > 0) {
          const send = Math.min(avail, cap, remaining);
          if (send <= 0) continue;
          const res = spawnDispatchTrip(state, {
            domain: 'co',
            officeId: office.id,
            officeVehicleId: veh.id,
            ownerId: office.ownerId ?? null,
            vehicleType: veh.vehicleType,
            role: (vehSpec && vehSpec.role) || 'cargo',
            officePos: officeFootprintPos(state, office),
            target: { kind: 'infra_job', id: job.id, x: targetPos.x, y: targetPos.y },
            resId,
            qty: send,
            loadedQty: send,
            alreadyLoaded: true,
            maxSteps,
          });
          if (res && res.ok) {
            office.materialStock[resId] = avail - send;
            veh.status = 'dispatched';
            veh.assignedSiteId = job.id;
            office.dispatchedCount = (office.dispatchedCount || 0) + 1;
          }
          continue;
        }
        const src = findConstructionMaterialSource(state, office, resId, targetPos, sourceMaxSteps);
        if (!src) continue;
        let send = Math.min(cap, remaining, src.isCustoms ? remaining : src.available);
        if (send <= 0) continue;
        if (src.isCustoms) {
          const paid = chargeConstructionCustomsImport(state, office, resId, send, src.bloc);
          if (!paid.ok || paid.qty <= 0) continue;
          send = paid.qty;
        }
        const res = spawnDispatchTrip(state, {
          domain: 'co',
          officeId: office.id,
          officeVehicleId: veh.id,
          ownerId: office.ownerId ?? null,
          vehicleType: veh.vehicleType,
          role: (vehSpec && vehSpec.role) || 'cargo',
          officePos: officeFootprintPos(state, office),
          source: { kind: src.kind, id: src.building.id, x: src.x, y: src.y, w: src.w, h: src.h },
          target: { kind: 'infra_job', id: job.id, x: targetPos.x, y: targetPos.y },
          resId,
          qty: send,
          loadedQty: src.isCustoms ? send : 0,
          alreadyLoaded: false,
          maxSteps: sourceMaxSteps,
        });
        if (res && res.ok) {
          veh.status = 'dispatched';
          veh.assignedSiteId = job.id;
          office.dispatchedCount = (office.dispatchedCount || 0) + 1;
        } else if (src.isCustoms) {
          if (!office.materialStock) office.materialStock = {};
          office.materialStock[resId] = (office.materialStock[resId] || 0) + send;
        }
        continue;
      }
      if (avail > 0) {
        const send = Math.min(avail, batchSize, remaining);
        const accepted = state
          ? creditConstructionJobMaterials(state, job.id, resId, send)
          : Math.min(remaining, send);
        if (!state && accepted > 0) delivered[resId] = have + accepted;
        if (accepted > 0) {
          office.materialStock[resId] = avail - accepted;
          office.dispatchedCount = (office.dispatchedCount || 0) + 1;
          totalDelivered += accepted;
        }
        continue;
      }
      if (!state) continue;
      const src = findConstructionMaterialSource(state, office, resId, targetPos, sourceMaxSteps);
      if (!src) continue;
      let send = Math.min(batchSize, remaining, src.isCustoms ? remaining : src.available);
      if (send <= 0) continue;
      if (src.isCustoms) {
        const paid = chargeConstructionCustomsImport(state, office, resId, send, src.bloc);
        if (!paid.ok || paid.qty <= 0) continue;
        send = paid.qty;
      }
      const accepted = creditConstructionJobMaterials(state, job.id, resId, send);
      if (accepted > 0) {
        if (!src.isCustoms && src.building && src.building.storage) {
          src.building.storage[resId] = Math.max(0, (src.building.storage[resId] || 0) - accepted);
        }
        office.dispatchedCount = (office.dispatchedCount || 0) + 1;
        totalDelivered += accepted;
      } else if (src.isCustoms) {
        if (!office.materialStock) office.materialStock = {};
        office.materialStock[resId] = (office.materialStock[resId] || 0) + send;
      }
    }
  }
  return totalDelivered;
}

/** Evaluate Construction Office speed scaling and material supply for an infrastructure job. */
function evaluateJobOfficeSupport(state, job) {
  const reachable = officesInRangeOfJob(state, job);
  if (reachable.length === 0) {
    return { speed: 0, stallReason: 'no_construction_office_in_range', matFrac: jobMaterialFraction(job) };
  }
  if (job.materials) {
    dispatchMaterialsToJob(reachable, job, state);
  }
  let totalMachinery = 0;
  let totalWorkers = 0;
  let totalRoboCount = 0;
  for (let i = 0; i < reachable.length; i++) {
    // handTools offices (the Singularity campaign's settlers' camp) work without machines at the slowest rate
    totalMachinery += Math.max(getOfficeMachineryEfficiency(reachable[i]), reachable[i].handTools ? 0.25 : 0);
    totalWorkers += Math.max(0, reachable[i].workersAvailable || 0);
    totalRoboCount += countOfficeRoboticUnits(reachable[i]);
  }
  if (totalWorkers === 0) {
    totalWorkers = localWalkableWorkers(state, job.x0, job.y0);
  }
  const matFrac = jobMaterialFraction(job);
  const speedInfo = computeBuildSpeedMultiplier({
    machineryEfficiency: totalMachinery,
    workers: totalWorkers,
    requiredWorkers: 8,
    materialFraction: matFrac,
    roboCount: totalRoboCount,
  });
  return { ...speedInfo, matFrac };
}

/** Advance all active construction jobs by one tick, animating crews along job tiles. */
export function constructionTick(ctx) {
  const state = ctx && ctx.state;
  if (!state) return;
  const store = state.construction;
  const hasJobs = Boolean(store && Array.isArray(store.jobs) && store.jobs.length > 0);
  const hasOffices = Boolean(store && Array.isArray(store.offices) && store.offices.length > 0);
  const hasRailOffices = Boolean(store && Array.isArray(store.railOffices) && store.railOffices.length > 0);
  const hasTracklayers = Boolean(store && Array.isArray(store.tracklayers) && store.tracklayers.length > 0);
  const strict = strictPhysicalConstructionEnabled(state);
  const realisticInfra = getSetting(state, 'realisticConstruction') === true;
  if (!hasJobs && !hasOffices && !hasRailOffices && !hasTracklayers && !strict) return;

  // Dispatch Construction Offices to active city-building sites when offices exist or strict mode is on
  if (hasOffices || strict) {
    dispatchConstructionOffices(state);
  }

  const useRco = Boolean(state.settings?.railConstructionOffice === true || hasRailOffices);
  if (useRco || hasTracklayers) {
    tickRailConstruction(ctx, {
      finishJob,
      profileForKind,
      jobMaterialFraction,
      creditConstructionJobMaterials,
    });
  }

  if (!hasJobs) return;
  // Snapshot array because finishJob removes completed jobs
  const active = store.jobs.filter((j) => j.status === 'active');
  for (const job of active) {
    if (useRco && isRailLayerJob(job)) continue;
    // Old saves: campaign transport jobs stalled on steel/concrete materials now resume (materials are not
    // office-delivered in the campaign; they pay on completion, or were already paid when queued).
    if (job.materials && campaignActive(state) && isHumanOwner(state, job.ownerId ?? null)) {
      delete job.materials;
      job.directPay = true;
      job.stalled = false;
      job.stallReason = null;
    }
    let tickStep = 1;
    let maxAllowedTicks = job.totalTicks;
    if (job.builderGated) {
      // U1b: no present villager, no progress. 'builders_en_route' when assigned but not yet on site.
      const present = presentJobBuilders(state, job).length;
      job.presentBuilders = present;
      if (present <= 0) {
        job.stalled = true;
        job.stallReason = assignedBuilderCount(state, job) > 0 ? 'builders_en_route' : 'no_builders';
        continue;
      }
      tickStep = Math.min(present, BUILDER_SPEED_CAP);
    }
    const needsOffice = job.directPay !== true && (strict || realisticInfra || Boolean(job.materials));
    if (!needsOffice) {
      // Progress resumes with no office gating: clear any earlier stall so the job is not shown as stuck.
      job.stalled = false;
      job.stallReason = null;
    }
    if (needsOffice) {
      const support = evaluateJobOfficeSupport(state, job);
      job.buildSpeed = support.speed;
      if (support.speed <= 0) {
        job.stalled = true;
        job.stallReason = support.stallReason;
        continue;
      }
      if (job.materials && support.matFrac < 1) {
        maxAllowedTicks = Number((job.totalTicks * support.matFrac).toFixed(4));
        if (job.elapsedTicks >= maxAllowedTicks) {
          job.stalled = true;
          job.stallReason = 'out_of_materials';
          continue;
        }
      }
      job.stalled = false;
      job.stallReason = null;
      tickStep = support.speed * tickStep;
    }

    const nextElapsed = tickStep === 1
      ? job.elapsedTicks + 1
      : Number((job.elapsedTicks + tickStep).toFixed(4));
    job.elapsedTicks = job.materials && maxAllowedTicks < job.totalTicks
      ? Math.min(maxAllowedTicks, nextElapsed)
      : nextElapsed;
    job.progress = Math.min(1, job.elapsedTicks / job.totalTicks);
    const prof = profileForKind(job.kind) || CONSTRUCTION_JOB_PROFILES.road;
    const pIdx = Math.min(prof.phases.length - 1, Math.floor(job.progress * prof.phases.length));
    job.phase = prof.phases[pIdx];

    const tiles = job.tiles;
    const maxIdx = tiles.length - 1;
    for (const w of job.workers) {
      w.animFrame = (w.animFrame + 1) & 0x3fff;
      if (maxIdx <= 0) continue;
      const spec = resolveConstructionVehicleSpec(w.vehicleType) || CONSTRUCTION_VEHICLES.excavator;
      w.progress += spec.speed;
      if (w.progress >= 1) {
        w.progress -= 1;
        if (w.forward) {
          if (w.tileIdx < maxIdx) w.tileIdx++;
          else { w.forward = false; if (w.tileIdx > 0) w.tileIdx--; }
        } else {
          if (w.tileIdx > 0) w.tileIdx--;
          else { w.forward = true; if (w.tileIdx < maxIdx) w.tileIdx++; }
        }
      }
      const nextIdx = w.forward ? Math.min(maxIdx, w.tileIdx + 1) : Math.max(0, w.tileIdx - 1);
      const a = tiles[w.tileIdx], b = tiles[nextIdx];
      w.x = a.x + (b.x - a.x) * w.progress;
      w.y = a.y + (b.y - a.y) * w.progress;
      if (a.x !== b.x || a.y !== b.y) w.dir = dirBetween(a.x, a.y, b.x, b.y);
    }

    if (job.elapsedTicks >= job.totalTicks && (!job.materials || jobMaterialFraction(job) >= 1)) {
      finishJob(ctx, job);
    }
  }
}

/** Return summary of queued/active construction jobs and counts. */
export function listConstructionJobs(state) {
  const s = state.construction;
  if (!s) return { jobs: [], completed: 0, canceled: 0 };
  return { jobs: s.jobs, completed: s.completed || 0, canceled: s.canceled || 0 };
}

/** Return all active construction vehicle sprites for rendering on the isometric map. */
export function constructionWorkers(state) {
  const s = state.construction;
  if (!s || !s.jobs.length) return [];
  const out = [];
  for (const job of s.jobs) {
    if (job.status !== 'active' && job.status !== 'paused') continue;
    for (const w of job.workers) {
      out.push({
        id: w.id,
        jobId: job.id,
        kind: job.kind,
        phase: job.phase,
        paused: job.status === 'paused',
        vehicleType: w.vehicleType,
        anim: w.anim,
        x: w.x,
        y: w.y,
        dir: w.dir,
        animFrame: w.animFrame,
      });
    }
  }
  return out;
}
