/**
 * Pure Civ+RTS unit, building, housing, training, order, and research simulation module.
 *
 * Zero DOM, zero renderer/UI imports, defensive against missing config lookups.
 */

import { materializeTreeResource } from '../economy/civTrees.js';
import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import {
  CIV_ERAS,
  CIV_TECH_BY_ID,
  getCivEraByIndex,
  getFactionTechModifiers,
} from '../../../config/civ/civRtsEras.js';
import { getDayHour, isNightHour } from '../../world/dayCycle.js';
import { findCivUnitPath, invalidateCivPathCache, deterministicCivPaths, blockedTileAhead } from './civPathfinder.js';
import { findConstructionJob, isGatedJobOpen, nearestJobReach, canAdvanceCivBuilding } from '../economy/campaignBuilders.js';
import { getSplineRoadSpeedMultiplier, getGatehouseTransitEffect, hasSplineBridgeAt } from '../../transport/spline/splineNet.js';
import { isLandFootDry } from './civSteering.js';
import { isDryFooting } from './tileWater.js';
export { getGatehouseTransitEffect };

export const MAX_SIM_CITIZENS = 2000; // campaign, skirmish and multiplayer
/** Battle Lab battles only (fits the 2000 v 2000 scenario, js/simulation/civ/battle/civBattleLab.js). */
export const BATTLE_LAB_MAX_SIM_CITIZENS = 5000;

/**
 * Living-unit limit for this world. The Battle Lab marks its own two factions (`faction.battleLab`) before it spawns;
 * every other world setup and every new or loaded game has its own unmarked factions, so the mark cannot carry over.
 */
export function simUnitCap(state) {
  return state.civFactions?.[0]?.battleLab === true ? Math.max(MAX_SIM_CITIZENS, BATTLE_LAB_MAX_SIM_CITIZENS) : MAX_SIM_CITIZENS;
}

export const UNIT_ACTIONS = Object.freeze([
  'idle',
  'walk',
  'chop',
  'mine',
  'forage',
  'build',
  'haul',
  'attack',
  'wait_transit',
  'riding',
  'sleep',
  'dead',
]);

export const UNIT_STANCES = Object.freeze(['aggressive', 'defensive', 'stand_ground']);

export const UNIT_FORMATIONS = Object.freeze(['line', 'wedge', 'box', 'scattered']);

const MAX_FLOATING_EVENTS = 40;
const DEAD_UNIT_TTL_TICKS = 60;
const DEFAULT_BASE_POP_CAP = 5;
const CIVILIAN_ROLES = new Set(['civilian', 'villager', 'worker', 'builder', 'gatherer']);
const TRADE_SHUTTLE_UNIT_TYPES = new Set(['trade_cart', 'bullock_cart', 'merchant_truck']);
const SCHOLAR_CAMPUS_RADIUS = 6;
const SCHOLAR_CAMPUS_MULT = 1.5;
const SCHOLAR_CAMPUS_BUILDINGS = new Set(['monastery', 'research_hall', 'wonder_supercollider']);

/**
 * Safely look up an entry by id from either a Map or a plain object.
 * @param {Map|object|null|undefined} collection
 * @param {string|number} id
 * @returns {object|null}
 */
function lookupById(collection, id) {
  if (!collection || id == null) return null;
  if (typeof collection.get === 'function') {
    return collection.get(id) ?? null;
  }
  return Object.prototype.hasOwnProperty.call(collection, id) ? collection[id] : null;
}

/**
 * Safely retrieve an era definition by index.
 * @param {number} index
 * @returns {object|null}
 */
function getEraSafe(index) {
  if (!Number.isFinite(index) || index < 0) return null;
  if (typeof getCivEraByIndex === 'function') {
    try {
      const era = getCivEraByIndex(index);
      if (era) return era;
    } catch {
      // Fall through to CIV_ERAS array lookup.
    }
  }
  return Array.isArray(CIV_ERAS) ? (CIV_ERAS[index] ?? null) : null;
}

/**
 * Return true if the unit role is a civilian/villager role.
 * @param {string} role
 * @returns {boolean}
 */
function isCivilianRole(role) {
  return CIVILIAN_ROLES.has(role);
}

/**
 * Deterministic per-unit wake offset in [-0.75, +0.75] hours so villagers do not
 * all enter/exit huts on the exact same tick.
 * @param {number} unitId
 * @returns {number}
 */
function computeWakeOffset(unitId) {
  const hash = (Math.imul(unitId | 0, 2654435761) >>> 0) / 4294967296;
  return (hash - 0.5) * 1.5;
}

/**
 * Push a floating UI event for the renderer, keeping the queue capped at 40 entries.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 60,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Recompute and store a faction's population cap from its completed buildings.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {number}
 */
function recomputeFactionPopCap(state, factionId) {
  const faction = getCivFaction(state, factionId);
  let cap = 0;
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
      const def = lookupById(CIV_BUILDING_BY_ID, b.typeId);
      const bonus = Number(def?.popCap ?? def?.popBonus ?? b.maxResidents) || 0;
      cap += Math.max(0, bonus);
    }
  }
  const finalCap = Math.max(cap, faction ? DEFAULT_BASE_POP_CAP : 0);
  if (faction) {
    faction.popCap = finalCap;
  }
  return finalCap;
}

/**
 * Remove a unit ID from its home building's resident list, if present.
 * @param {object} state
 * @param {object} unit
 */
function detachUnitFromHome(state, unit) {
  if (!unit || unit.homeBuildingId == null) return;
  const home = getCivBuilding(state, unit.homeBuildingId);
  if (home && Array.isArray(home.residentIds)) {
    const idx = home.residentIds.indexOf(unit.id);
    if (idx !== -1) home.residentIds.splice(idx, 1);
  }
  unit.homeBuildingId = null;
}

/**
 * Resolve the gather animation action for a resource type.
 * @param {string|null|undefined} resType
 * @returns {'chop'|'mine'|'forage'}
 */
function gatherActionForResource(resType) {
  if (resType === 'wood' || resType === 'timber' || resType === 'forest' || resType === 'tree') {
    return 'chop';
  }
  if (resType === 'stone' || resType === 'gold' || resType === 'iron' || resType === 'ore' || resType === 'coal') {
    return 'mine';
  }
  return 'forage';
}

/**
 * Apply a single order object to a unit immediately.
 * @param {object} state
 * @param {object} unit
 * @param {object} order
 */
function getUnitDomain(unit) {
  const def = lookupById(CIV_UNIT_BY_ID, unit?.typeId);
  const role = unit?.role || def?.role;
  if (role === 'naval') return 'naval';
  if (role === 'air_ai' || def?.animProfile === 'aircraft' || def?.animProfile === 'bomber' || def?.animProfile === 'drone') {
    return 'air';
  }
  return 'land';
}

const GUARD_WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea', 'canal']);

function isWaterTileAt(map, tx, ty) {
  const t = map.tiles[ty * map.width + tx];
  return !t || t.isWater === true || GUARD_WATER_TERRAINS.has(t.terrain);
}

/**
 * Land-unit water guard: if a non-naval/non-air unit's tile (floor convention) is water
 * (and not bridged), relocate it to the centre of the nearest dry tile. Returns true if moved.
 * @param {object} state
 * @param {object} u
 * @returns {boolean}
 */
export function snapLandUnitToLand(state, u) {
  const map = state && state.map;
  if (!u || !map || !Array.isArray(map.tiles) || map.tiles.length === 0) return false;
  // Almost every unit every tick: both tiles under its feet are dry, so nothing below would move it.
  if (isDryFooting(map, u.x, u.y)) return false;
  if (u.insideBuildingId != null || u.isNaval || u.isAir) return false;
  if (getUnitDomain(u) !== 'land') return false;
  const w = Number(map.width) || 0;
  const h = Number(map.height) || 0;
  if (w <= 0 || h <= 0 || !Number.isFinite(u.x) || !Number.isFinite(u.y)) return false;
  const tx = Math.floor(u.x);
  const ty = Math.floor(u.y);
  const inMap = tx >= 0 && ty >= 0 && tx < w && ty < h;
  const floorDry = inMap && !isWaterTileAt(map, tx, ty);
  if (floorDry && isLandFootDry(state, u.x, u.y)) return false;
  if (floorDry) {
    // Dry floor tile but feet/shadow would paint on the bank/water (renderer centres tiles on integers):
    // push to the nearest foot-safe point (<=1 tile) so movement rules stay unchanged.
    let best = null;
    let bestScore = -1;
    // Prefer the most inland (max clearance) safe point within 0.3 tile; widen to 1 tile only if none.
    for (const rMax of [0.3, 1.0]) {
      for (let r = 0.06; r <= rMax + 1e-9; r += 0.06) {
        for (let a = 0; a < 16; a++) {
          const px = u.x + Math.cos((a * Math.PI) / 8) * r;
          const py = u.y + Math.sin((a * Math.PI) / 8) * r;
          if (!isLandFootDry(state, px, py)) continue;
          let score = 0;
          for (let k = 0; k < 8; k++) {
            if (isLandFootDry(state, px + Math.cos((k * Math.PI) / 4) * 0.3, py + Math.sin((k * Math.PI) / 4) * 0.3)) score++;
          }
          if (score > bestScore) {
            bestScore = score;
            best = { x: px, y: py };
          }
        }
      }
      if (best) break;
    }
    if (best) {
      u.x = best.x;
      u.y = best.y;
      return true;
    }
  }
  if (inMap && hasSplineBridgeAt(state, u.x, u.y)) return false;
  const cx = Math.min(w - 1, Math.max(0, tx));
  const cy = Math.min(h - 1, Math.max(0, ty));
  for (let r = 1; r <= 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || isWaterTileAt(map, nx, ny)) continue;
        if (!isLandFootDry(state, nx + 0.5, ny + 0.5)) continue;
        u.x = nx + 0.5;
        u.y = ny + 0.5;
        u.vx = 0;
        u.vy = 0;
        u.waypoints = [];
        if (u.action === 'walk') u.action = 'idle';
        return true;
      }
    }
  }
  // No margin-safe tile anywhere nearby (thin isthmus): a dry floor tile is acceptable as-is.
  if (floorDry) return false;
  for (let r = 1; r <= 40; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || isWaterTileAt(map, nx, ny)) continue;
        u.x = nx + 0.5;
        u.y = ny + 0.5;
        u.vx = 0;
        u.vy = 0;
        u.waypoints = [];
        if (u.action === 'walk') u.action = 'idle';
        return true;
      }
    }
  }
  return false;
}

function applyOrderToUnit(state, unit, order) {
  if (!unit || !order || typeof order.type !== 'string') return;

  if (unit.insideBuildingId != null && order.type !== 'return_home') {
    const inside = getCivBuilding(state, unit.insideBuildingId);
    if (inside) {
      unit.x = inside.x + inside.w * 0.5;
      unit.y = inside.y + inside.h + 0.5;
    }
    unit.insideBuildingId = null;
  }

  // U1a: a campaign job assignment is the only order that keeps targetJobId; any other order releases the job.
  if (!(order.type === 'build' && order.jobId != null)) unit.targetJobId = null;

  unit.attackMove = false;
  unit.forceMove = false; // only a 'move' order sets it (civCombat: no auto-targeting while walking it)
  unit.retaliating = false;
  const ordX = Number.isFinite(order.x) ? order.x : order.targetX;
  const ordY = Number.isFinite(order.y) ? order.y : order.targetY;

  switch (order.type) {
    case 'move': {
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetX = Number.isFinite(ordX) ? ordX : unit.x;
      unit.targetY = Number.isFinite(ordY) ? ordY : unit.y;
      unit.postX = unit.targetX;
      unit.postY = unit.targetY;
      unit.action = 'walk';
      unit.playerOrdered = true;
      unit.forceMove = true;
      break;
    }
    case 'gather': {
      const res =
        order.resourceId != null && Array.isArray(state.civResources)
          ? state.civResources.find((r) => r && r.id === order.resourceId) ?? null
          : null;
      let resolved = res;
      if (!resolved && order.treeTileX != null && order.treeTileY != null) {
        resolved = materializeTreeResource(state, order.treeTileX | 0, order.treeTileY | 0);
        if (resolved) order = { ...order, resourceId: resolved.id };
      }
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetDeerId = null;
      unit.targetResourceId = order.resourceId ?? null;
      unit.targetX = Number.isFinite(order.x) ? order.x : (resolved ? resolved.x : unit.x);
      unit.targetY = Number.isFinite(order.y) ? order.y : (resolved ? resolved.y : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'build': {
      if (order.jobId != null) {
        unit.targetBuildingId = null;
        unit.targetUnitId = null;
        unit.targetResourceId = null;
        unit.targetDeerId = null;
        const job = findConstructionJob(state, order.jobId);
        if (!isGatedJobOpen(job)) {
          unit.targetJobId = null;
          unit.action = 'idle';
          unit.playerOrdered = false;
          break;
        }
        const near = nearestJobReach(state, job, unit.x, unit.y);
        unit.targetJobId = job.id;
        unit.targetX = near ? near.x : unit.x;
        unit.targetY = near ? near.y : unit.y;
        unit.action = 'walk';
        unit.playerOrdered = true;
        break;
      }
      const b = order.buildingId != null ? getCivBuilding(state, order.buildingId) : null;
      if (b && !canAdvanceCivBuilding(state, unit, b)) {
        unit.targetBuildingId = null;
        unit.action = 'idle';
        unit.playerOrdered = false;
        break;
      }
      unit.targetUnitId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetBuildingId = order.buildingId ?? null;
      unit.targetX = Number.isFinite(order.x) ? order.x : (b ? b.x + b.w * 0.5 : unit.x);
      unit.targetY = Number.isFinite(order.y) ? order.y : (b ? b.y + b.h * 0.5 : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'attack': {
      const targetUnit = order.unitId != null ? getCivUnit(state, order.unitId) : null;
      const targetBldg = order.buildingId != null ? getCivBuilding(state, order.buildingId) : null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetUnitId = order.unitId ?? null;
      unit.targetBuildingId = order.buildingId ?? null;
      unit.targetX = Number.isFinite(order.x)
        ? order.x
        : targetUnit
          ? targetUnit.x
          : targetBldg
            ? targetBldg.x + targetBldg.w * 0.5
            : unit.x;
      unit.targetY = Number.isFinite(order.y)
        ? order.y
        : targetUnit
          ? targetUnit.y
          : targetBldg
            ? targetBldg.y + targetBldg.h * 0.5
            : unit.y;
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'hunt': {
      // Chase a deer (order.deerId) or the nearest living deer; the hunt
      // itself (striking, carcass) runs in tickCivGathering.
      const deerList = Array.isArray(state.civGame) ? state.civGame : [];
      let deer = order.deerId != null ? deerList.find((d) => d && d.id === order.deerId) ?? null : null;
      if (!deer || deer.state === 'dead' || !(deer.hp > 0)) {
        deer = null;
        let bestD = Infinity;
        for (let i = 0; i < deerList.length; i++) {
          const d = deerList[i];
          if (!d || d.state === 'dead' || !(d.hp > 0)) continue;
          const dist = Math.hypot(d.x - unit.x, d.y - unit.y);
          if (dist < bestD) {
            bestD = dist;
            deer = d;
          }
        }
      }
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      if (deer) {
        unit.targetDeerId = deer.id;
        unit.targetX = deer.x;
        unit.targetY = deer.y;
        unit.action = 'walk';
        unit.playerOrdered = true;
      } else {
        unit.targetDeerId = null;
        unit.action = 'idle';
        unit.playerOrdered = false;
      }
      break;
    }
    case 'attack_move': {
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetX = Number.isFinite(ordX) ? ordX : unit.x;
      unit.targetY = Number.isFinite(ordY) ? ordY : unit.y;
      unit.postX = unit.targetX;
      unit.postY = unit.targetY;
      unit.attackMove = true;
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'return_home': {
      const home = unit.homeBuildingId != null ? getCivBuilding(state, unit.homeBuildingId) : null;
      unit.targetUnitId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.targetBuildingId = home ? home.id : null;
      unit.targetX = home ? home.x + home.w * 0.5 : (Number.isFinite(order.x) ? order.x : unit.x);
      unit.targetY = home ? home.y + home.h * 0.5 : (Number.isFinite(order.y) ? order.y : unit.y);
      unit.action = 'walk';
      unit.playerOrdered = true;
      break;
    }
    case 'stop':
    default: {
      unit.action = 'idle';
      unit.vx = 0;
      unit.vy = 0;
      unit.targetX = null;
      unit.targetY = null;
      unit.waypoints = null;
      unit.targetUnitId = null;
      unit.targetBuildingId = null;
      unit.targetResourceId = null;
      unit.targetDeerId = null;
      unit.playerOrdered = false;
      break;
    }
  }

  delete unit.pathPending;
  delete unit.replanTile;
  if (unit.action === 'walk' && Number.isFinite(unit.targetX) && Number.isFinite(unit.targetY)) {
    planPath(state, unit);
  }
}

/**
 * Plan the walk to the unit's target. In the campaign and multiplayer a search deferred by the
 * per-tick budget is remembered on the unit (saved state) and retried on later ticks.
 */
function planPath(state, u) {
  const path = findCivUnitPath(state, u.x, u.y, u.targetX, u.targetY, {
    domain: getUnitDomain(u),
    factionId: u.factionId,
  });
  // Battle Lab issues its opening orders before `civRts.battleLab` exists, so its armies are
  // known by the faction flag: they keep the old straight-line behaviour (digest goldens).
  if (path.deferred && deterministicCivPaths(state) && !state.civFactions.some((f) => f.battleLab)) {
    u.pathPending = true;
    u.waypoints = null;
  } else {
    delete u.pathPending;
    u.waypoints = path;
  }
}

/**
 * Idempotently initialize Civ+RTS state containers on the game state object.
 * @param {object} state
 * @returns {object}
 */
export function initCivState(state) {
  if (!state || typeof state !== 'object') return state;
  if (!Array.isArray(state.civFactions)) state.civFactions = [];
  if (!Array.isArray(state.civBuildings)) state.civBuildings = [];
  if (!Array.isArray(state.civUnits)) state.civUnits = [];
  if (!Array.isArray(state.civResources)) state.civResources = [];
  if (!Array.isArray(state.civGame)) state.civGame = [];
  if (!Array.isArray(state.civProjectiles)) state.civProjectiles = [];
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  if (!Array.isArray(state.civSelectedUnitIds)) state.civSelectedUnitIds = [];
  if (!Number.isFinite(state.nextCivId) || state.nextCivId < 1) {
    state.nextCivId = 1;
  }
  return state;
}

/**
 * Allocate the next monotonic Civ+RTS entity identifier.
 * @param {object} state
 * @returns {number}
 */
export function allocCivId(state) {
  initCivState(state);
  const id = state.nextCivId;
  state.nextCivId = id + 1;
  return id;
}

/**
 * Find a Civ+RTS faction by ID.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {object|null}
 */
export function getCivFaction(state, factionId) {
  const list = state?.civFactions;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === factionId) return list[i];
  }
  return null;
}

/**
 * Find a Civ+RTS unit by ID.
 * @param {object} state
 * @param {number} unitId
 * @returns {object|null}
 */
export function getCivUnit(state, unitId) {
  const list = state?.civUnits;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === unitId) return list[i];
  }
  return null;
}

/**
 * Find a Civ+RTS building by ID.
 * @param {object} state
 * @param {number} buildingId
 * @returns {object|null}
 */
export function getCivBuilding(state, buildingId) {
  const list = state?.civBuildings;
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === buildingId) return list[i];
  }
  return null;
}

/**
 * Compute population, housing, role, and era-scale statistics for a faction.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ population: number, popCap: number, housed: number, homeless: number, civilianCount: number, militaryCount: number, idleVillagers: number, popScale: number }}
 */
export function computeFactionPopStats(state, factionId) {
  const faction = getCivFaction(state, factionId);
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];

  let population = 0;
  let housed = 0;
  let homeless = 0;
  let civilianCount = 0;
  let militaryCount = 0;
  let idleVillagers = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== factionId || u.action === 'dead') continue;
    population++;
    const isCiv = isCivilianRole(u.role);
    if (isCiv) {
      civilianCount++;
      if (u.homeBuildingId != null) {
        housed++;
      } else {
        homeless++;
      }
      if (u.action === 'idle' && !u.insideBuildingId) {
        idleVillagers++;
      }
    } else {
      militaryCount++;
      if (u.homeBuildingId != null) {
        housed++;
      }
    }
  }

  const popCap = recomputeFactionPopCap(state, factionId);
  const era = faction ? getEraSafe(faction.eraIndex || 0) : null;
  const popScale = Number(era?.popScale) > 0 ? Number(era.popScale) : 1;

  return {
    population,
    popCap,
    housed,
    homeless,
    civilianCount,
    militaryCount,
    idleVillagers,
    popScale,
  };
}

/**
 * Find a completed residential building belonging to `factionId` with open resident slots.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {object|null}
 */
export function findAvailableHousing(state, factionId) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;

  let best = null;
  let bestCount = Infinity;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
    const maxRes = Number(b.maxResidents) || 0;
    if (maxRes <= 0) continue;
    const count = Array.isArray(b.residentIds) ? b.residentIds.length : 0;
    if (count < maxRes && count < bestCount) {
      best = b;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Assign a unit as a resident of a residential building (hut/house).
 * @param {object} state
 * @param {object} unit
 * @param {object} building
 * @returns {boolean}
 */
export function assignResidentToHut(state, unit, building) {
  if (!unit || !building) return false;
  const maxRes = Number(building.maxResidents) || 0;
  if (maxRes <= 0) return false;
  if (!Array.isArray(building.residentIds)) building.residentIds = [];

  if (unit.homeBuildingId === building.id) {
    if (!building.residentIds.includes(unit.id)) {
      if (building.residentIds.length >= maxRes) return false;
      building.residentIds.push(unit.id);
    }
    return true;
  }

  if (building.residentIds.length >= maxRes) return false;
  if (unit.homeBuildingId != null) {
    detachUnitFromHome(state, unit);
  }
  building.residentIds.push(unit.id);
  unit.homeBuildingId = building.id;
  return true;
}

/**
 * Spawn a new Civ+RTS unit, assigning housing automatically if civilian.
 * @param {object} state
 * @param {{ factionId: string|number, typeId: string, x: number, y: number, homeBuildingId?: number|null }} spec
 * @returns {object|null}
 */
export function spawnCivUnit(state, { factionId, typeId, x, y, homeBuildingId = null }) {
  initCivState(state);

  let aliveCount = 0;
  for (let i = 0; i < state.civUnits.length; i++) {
    if (state.civUnits[i] && state.civUnits[i].action !== 'dead') aliveCount++;
  }
  if (aliveCount >= simUnitCap(state)) return null;

  const def = lookupById(CIV_UNIT_BY_ID, typeId);
  const role =
    def?.role ??
    (typeId === 'villager' || typeId === 'worker' || typeId === 'citizen'
      ? 'civilian'
      : 'military');
  const maxHp = Number(def?.hp ?? def?.maxHp) || 50;
  const id = allocCivId(state);

  const unit = {
    id,
    factionId,
    typeId,
    role,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    vx: 0,
    vy: 0,
    hp: maxHp,
    maxHp,
    action: 'idle',
    dir: 0,
    animTick: 0,
    animPhase: 0,
    targetX: null,
    targetY: null,
    targetUnitId: null,
    targetBuildingId: null,
    targetResourceId: null,
    targetDeerId: null,
    homeBuildingId: null,
    workBuildingId: null,
    insideBuildingId: null,
    vehicleId: null,
    transit: null,
    carryType: null,
    carryAmt: 0,
    attackCooldown: 0,
    forceMove: false,
    retaliating: false,
    lastHitTick: -1,
    lastAttackerId: null,
    wakeOffset: computeWakeOffset(id),
    selected: false,
    deadTicks: 0,
    stance: 'aggressive',
    postX: Number.isFinite(x) ? x : 0,
    postY: Number.isFinite(y) ? y : 0,
    supplied: true,
    orderQueue: [],
    playerOrdered: false,
  };

  snapLandUnitToLand(state, unit);
  state.civUnits.push(unit);

  if (homeBuildingId != null) {
    const home = getCivBuilding(state, homeBuildingId);
    if (home) assignResidentToHut(state, unit, home);
  } else if (isCivilianRole(role)) {
    const hut = findAvailableHousing(state, factionId);
    if (hut) assignResidentToHut(state, unit, hut);
  }

  return unit;
}

/**
 * Place a Civ+RTS building and update the owning faction's population cap.
 * @param {object} state
 * @param {{ factionId: string|number, typeId: string, x: number, y: number, completed?: boolean }} spec
 * @returns {object}
 */
export function placeCivBuilding(state, { factionId, typeId, x, y, completed = false }) {
  initCivState(state);

  const def = lookupById(CIV_BUILDING_BY_ID, typeId);
  const w = Math.max(1, Math.floor(Number(def?.w ?? def?.width ?? def?.footprint?.w) || 2));
  const h = Math.max(1, Math.floor(Number(def?.h ?? def?.height ?? def?.footprint?.h) || 2));
  const maxHp = Number(def?.hp ?? def?.maxHp) || 200;
  const buildWork = Number(def?.buildWork ?? def?.buildTime) || 60;
  const maxResidents = Number(def?.maxResidents ?? def?.housing ?? def?.popCap ?? def?.popBonus) || 0;
  const bx = Number.isFinite(x) ? x : 0;
  const by = Number.isFinite(y) ? y : 0;
  const isDone = Boolean(completed);

  const building = {
    id: allocCivId(state),
    factionId,
    typeId,
    x: bx,
    y: by,
    w,
    h,
    hp: isDone ? maxHp : Math.max(1, Math.round(maxHp * 0.15)),
    maxHp,
    completed: isDone,
    buildProgress: isDone ? buildWork : 0,
    buildWork,
    residentIds: [],
    maxResidents,
    trainQueue: [],
    rallyX: bx + w * 0.5,
    rallyY: by + h + 1,
  };

  state.civBuildings.push(building);
  invalidateCivPathCache(state);
  recomputeFactionPopCap(state, factionId);

  if (isDone && maxResidents > 0) {
    for (let i = 0; i < state.civUnits.length; i++) {
      if (building.residentIds.length >= maxResidents) break;
      const u = state.civUnits[i];
      if (
        u &&
        u.factionId === factionId &&
        u.action !== 'dead' &&
        isCivilianRole(u.role) &&
        u.homeBuildingId == null
      ) {
        assignResidentToHut(state, u, building);
      }
    }
  }

  return building;
}

/**
 * Return true if `stockpile` contains at least the amounts specified in `cost`.
 * @param {object} stockpile
 * @param {object|null|undefined} cost
 * @returns {boolean}
 */
export function canAffordCost(stockpile, cost) {
  if (!cost || typeof cost !== 'object') return true;
  if (!stockpile || typeof stockpile !== 'object') return false;
  const keys = Object.keys(cost);
  for (let i = 0; i < keys.length; i++) {
    const res = keys[i];
    const needed = Number(cost[res]) || 0;
    if (needed > 0 && (Number(stockpile[res]) || 0) < needed) {
      return false;
    }
  }
  return true;
}

/**
 * Deduct `cost` from `stockpile` if affordable. Returns true on success.
 * @param {object} stockpile
 * @param {object|null|undefined} cost
 * @returns {boolean}
 */
export function spendCost(stockpile, cost) {
  if (!canAffordCost(stockpile, cost)) return false;
  if (!cost || typeof cost !== 'object') return true;
  const keys = Object.keys(cost);
  for (let i = 0; i < keys.length; i++) {
    const res = keys[i];
    const needed = Number(cost[res]) || 0;
    if (needed > 0) {
      stockpile[res] = (Number(stockpile[res]) || 0) - needed;
    }
  }
  return true;
}

/**
 * Queue a unit for training at a completed building after validating era, tech, cost, and popCap.
 * @param {object} state
 * @param {number} buildingId
 * @param {string} typeId
 * @returns {{ ok: boolean, reason?: string, entry?: { typeId: string, remainingTicks: number, totalTicks: number } }}
 */
export function trainCivUnit(state, buildingId, typeId) {
  initCivState(state);
  const building = getCivBuilding(state, buildingId);
  if (!building || !building.completed || building.hp <= 0) {
    return { ok: false, reason: 'invalid_building' };
  }

  const faction = getCivFaction(state, building.factionId);
  if (!faction) {
    return { ok: false, reason: 'unknown_faction' };
  }

  const def = lookupById(CIV_UNIT_BY_ID, typeId);
  if (def?.battleLabOnly) return { ok: false, reason: 'battle_lab_only' };
  if (def) {
    const reqEra = def.eraIndex ?? def.era;
    if (typeof reqEra === 'number' && (faction.eraIndex || 0) < reqEra) {
      return { ok: false, reason: 'era_locked' };
    }
    const reqTech = def.requiresTech ?? def.requiredTech ?? def.tech ?? null;
    if (reqTech && (!Array.isArray(faction.unlockedTechs) || !faction.unlockedTechs.includes(reqTech))) {
      return { ok: false, reason: 'tech_locked' };
    }
  }

  const popStats = computeFactionPopStats(state, faction.id);
  let queuedForFaction = 0;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b && b.factionId === faction.id && Array.isArray(b.trainQueue)) {
      queuedForFaction += b.trainQueue.length;
    }
  }
  if (popStats.population + queuedForFaction >= popStats.popCap) {
    return { ok: false, reason: 'pop_cap' };
  }

  let totalAlive = 0;
  for (let i = 0; i < state.civUnits.length; i++) {
    if (state.civUnits[i] && state.civUnits[i].action !== 'dead') totalAlive++;
  }
  if (totalAlive + queuedForFaction >= simUnitCap(state)) {
    return { ok: false, reason: 'sim_cap' };
  }

  const cost = def?.cost ?? { food: 30 };
  if (!spendCost(faction.stockpile, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  const totalTicks = Math.max(1, Math.round(Number(def?.trainTicks ?? def?.trainTime) || 40));
  const entry = { typeId, remainingTicks: totalTicks, totalTicks };
  if (!Array.isArray(building.trainQueue)) building.trainQueue = [];
  building.trainQueue.push(entry);
  return { ok: true, entry };
}

/**
 * Set a building's unit spawn rally point.
 * @param {object} state
 * @param {number} buildingId
 * @param {number} rx
 * @param {number} ry
 * @returns {boolean}
 */
export function setBuildingRally(state, buildingId, rx, ry) {
  const building = getCivBuilding(state, buildingId);
  if (!building || !Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  building.rallyX = rx;
  building.rallyY = ry;
  return true;
}

/**
 * Set a completed production building's rally point `{ x, y }` clamped to map bounds.
 * Newly trained units march to this rally point upon completing production.
 * @param {object} state
 * @param {number} buildingId
 * @param {number} x
 * @param {number} y
 * @returns {boolean}
 */
export function setBuildingRallyPoint(state, buildingId, x, y) {
  const building = getCivBuilding(state, buildingId);
  if (!building || (Number(building.hp) || 0) <= 0 || building.completed === false) return false;
  const bDef = lookupById(CIV_BUILDING_BY_ID, building.typeId);
  if (!Array.isArray(bDef?.trainsUnits) || bDef.trainsUnits.length === 0) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

  const maxW = Number.isFinite(state?.map?.width) && state.map.width > 0 ? state.map.width - 0.5 : Infinity;
  const maxH = Number.isFinite(state?.map?.height) && state.map.height > 0 ? state.map.height - 0.5 : Infinity;
  const cx = Math.max(0.5, Math.min(maxW, x));
  const cy = Math.max(0.5, Math.min(maxH, y));

  building.rallyPoint = { x: cx, y: cy };
  return true;
}

/**
 * Compute a deterministic formation offset (dx, dy) for unit index `idx` of `count`
 * oriented along `heading` (radians).
 * Supports 'line', 'wedge', 'box', and 'scattered'.
 * @param {string} formation
 * @param {number} idx
 * @param {number} count
 * @param {number} heading
 * @returns {{ dx: number, dy: number }}
 */
function computeFormationOffset(formation, idx, count, heading) {
  if (count <= 1) return { dx: 0, dy: 0 };
  const spacing = 1.25;
  let localForward = 0;
  let localRight = 0;

  if (formation === 'line') {
    localForward = 0;
    localRight = (idx - (count - 1) * 0.5) * spacing;
  } else if (formation === 'wedge') {
    if (idx === 0) {
      localForward = 0;
      localRight = 0;
    } else {
      const rank = Math.floor((idx + 1) / 2);
      const side = idx % 2 === 1 ? -1 : 1;
      localForward = -rank * spacing;
      localRight = side * rank * spacing;
    }
  } else if (formation === 'scattered') {
    const goldenAngle = 2.399963229728653;
    const angle = idx * goldenAngle;
    const radius = spacing * 1.15 * Math.sqrt(idx + 0.5);
    localForward = Math.cos(angle) * radius;
    localRight = Math.sin(angle) * radius;
  } else {
    // Default 'box' formation
    const cols = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / cols);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    localForward = -(row - (rows - 1) * 0.5) * spacing;
    localRight = (col - (cols - 1) * 0.5) * spacing;
  }

  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  return {
    dx: localForward * cosH - localRight * sinH,
    dy: localForward * sinH + localRight * cosH,
  };
}

/**
 * Issue an RTS command to one or more units.
 * Supports order.type: 'move', 'gather', 'build', 'attack', 'attack_move', 'stop', 'return_home', 'hunt' (order.deerId).
 * When multiple units receive a 'move' or 'attack_move' order, applies clean formation offsets
 * (order.formation: 'line' | 'wedge' | 'box' | 'scattered', default 'box') around (order.x, order.y).
 * @param {object} state
 * @param {number[]} unitIds
 * @param {object} order
 * @returns {number} Number of units that received the order.
 */
export function issueUnitOrder(state, unitIds, order) {
  if (!state || !order || typeof order.type !== 'string' || !unitIds) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);

  const validUnits = [];
  for (let i = 0; i < ids.length; i++) {
    const unit = getCivUnit(state, ids[i]);
    if (!unit || unit.action === 'dead') continue;
    validUnits.push(unit);
  }
  if (validUnits.length === 0) return 0;

  const orderX = Number.isFinite(order.x) ? order.x : order.targetX;
  const orderY = Number.isFinite(order.y) ? order.y : order.targetY;
  const useFormation =
    validUnits.length > 1 &&
    (order.type === 'move' || order.type === 'attack_move') &&
    Number.isFinite(orderX) &&
    Number.isFinite(orderY);

  let heading = 0;
  const formation = UNIT_FORMATIONS.includes(order.formation) ? order.formation : 'box';
  if (useFormation) {
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < validUnits.length; i++) {
      sumX += validUnits[i].x;
      sumY += validUnits[i].y;
    }
    const cx = sumX / validUnits.length;
    const cy = sumY / validUnits.length;
    const dx = orderX - cx;
    const dy = orderY - cy;
    if (dx * dx + dy * dy > 1e-4) {
      heading = Math.atan2(dy, dx);
    }
  }

  for (let i = 0; i < validUnits.length; i++) {
    const unit = validUnits[i];
    if (!Array.isArray(unit.orderQueue)) unit.orderQueue = [];

    let unitOrder = order;
    if (useFormation) {
      const { dx, dy } = computeFormationOffset(formation, i, validUnits.length, heading);
      unitOrder = {
        ...order,
        x: orderX + dx,
        y: orderY + dy,
      };
    }

    if (unitOrder.queue && unit.action !== 'idle') {
      unit.orderQueue.push({ ...unitOrder, queue: false });
      unit.playerOrdered = true;
    } else {
      unit.orderQueue.length = 0;
      applyOrderToUnit(state, unit, unitOrder);
    }
  }
  return validUnits.length;
}

/**
 * Set the combat stance ('aggressive', 'defensive', or 'stand_ground') for one or more units.
 * Anchors postX/postY to each unit's current position for defensive/stand-ground behavior.
 * @param {object} state
 * @param {number[]} unitIds
 * @param {'aggressive'|'defensive'|'stand_ground'} stance
 * @returns {number} Number of units updated.
 */
export function setUnitStance(state, unitIds, stance) {
  if (!state || !unitIds || !UNIT_STANCES.includes(stance)) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);
  let count = 0;

  for (let i = 0; i < ids.length; i++) {
    const unit = getCivUnit(state, ids[i]);
    if (!unit || unit.action === 'dead') continue;
    unit.stance = stance;
    unit.postX = unit.x;
    unit.postY = unit.y;
    if (
      stance === 'stand_ground' &&
      unit.action === 'walk' &&
      (unit.targetUnitId != null || unit.targetBuildingId != null)
    ) {
      unit.action = 'idle';
      unit.vx = 0;
      unit.vy = 0;
      unit.targetX = null;
      unit.targetY = null;
    }
    count++;
  }
  return count;
}

/**
 * Set the tactical formation (`'line'`, `'wedge'`, `'box'`, or `'scattered'`) for one or more units.
 * @param {object} state
 * @param {number[]} unitIds
 * @param {'line'|'wedge'|'box'|'scattered'} formation
 * @returns {number} Number of units updated.
 */
export function setUnitFormation(state, unitIds, formation) {
  if (!state || !unitIds || !UNIT_FORMATIONS.includes(formation)) return 0;
  const ids = Array.isArray(unitIds) ? unitIds : Array.from(unitIds);
  let count = 0;
  for (let i = 0; i < ids.length; i++) {
    const unit = getCivUnit(state, ids[i]);
    if (!unit || unit.action === 'dead') continue;
    unit.formation = formation;
    count++;
  }
  return count;
}

/**
 * Begin researching a technology for a faction after validating era, prerequisites, and cost.
 * @param {object} state
 * @param {string|number} factionId
 * @param {string} techId
 * @returns {{ ok: boolean, reason?: string, activeResearch?: { techId: string, progress: number, required: number } }}
 */
export function startCivResearch(state, factionId, techId) {
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  const tech = lookupById(CIV_TECH_BY_ID, techId);
  if (!tech) return { ok: false, reason: 'unknown_tech' };

  if (!Array.isArray(faction.unlockedTechs)) faction.unlockedTechs = [];
  if (faction.unlockedTechs.includes(techId)) {
    return { ok: false, reason: 'already_unlocked' };
  }

  const reqEra = tech.eraIndex ?? tech.era;
  if (typeof reqEra === 'number' && (faction.eraIndex || 0) < reqEra) {
    return { ok: false, reason: 'era_locked' };
  }

  const prereqs = Array.isArray(tech.requires)
    ? tech.requires
    : Array.isArray(tech.prereqs)
      ? tech.prereqs
      : [];
  for (let i = 0; i < prereqs.length; i++) {
    if (!faction.unlockedTechs.includes(prereqs[i])) {
      return { ok: false, reason: 'missing_prereq' };
    }
  }

  let researchCostMult = 1.0;
  if (Array.isArray(state?.civBuildings)) {
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (
        b &&
        b.factionId === faction.id &&
        b.typeId === 'wonder_versailles' &&
        b.completed &&
        (b.hp === undefined || (Number(b.hp) || 0) > 0)
      ) {
        researchCostMult = 0.75;
        break;
      }
    }
  }

  if (tech.cost && typeof tech.cost === 'object') {
    let effectiveCost = tech.cost;
    if (researchCostMult < 1 && Number(tech.cost.science) > 0) {
      effectiveCost = {
        ...tech.cost,
        science: Math.max(1, Math.round(Number(tech.cost.science) * researchCostMult)),
      };
    }
    if (!spendCost(faction.stockpile, effectiveCost)) {
      return { ok: false, reason: 'insufficient_resources' };
    }
  }

  const rawRequired = Math.max(
    1,
    Number(tech.scienceCost ?? tech.rpCost ?? tech.researchCost) || 50,
  );
  const required = researchCostMult < 1 ? Math.max(1, Math.round(rawRequired * researchCostMult)) : rawRequired;
  faction.activeResearch = {
    techId,
    progress: 0,
    required,
  };
  return { ok: true, activeResearch: faction.activeResearch };
}

/**
 * Advance a faction to the next era if requirements and costs are met.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ ok: boolean, reason?: string, eraIndex?: number, eraId?: string, era?: object }}
 */
/**
 * Evaluate whether `faction` satisfies `nextEra`'s tech gate (`requiredTechs` numeric
 * threshold counting unlocked techs in current/prior eras, plus any explicit `requiresTechs` IDs).
 * @param {object} faction
 * @param {object} nextEra
 * @returns {{ ok: boolean, required: number, have: number }}
 */
export function checkEraTechGate(faction, nextEra) {
  const unlocked = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  const currentEraIdx = Number(faction?.eraIndex) || 0;

  if (Array.isArray(nextEra?.requiresTechs)) {
    for (let i = 0; i < nextEra.requiresTechs.length; i++) {
      if (!unlocked.includes(nextEra.requiresTechs[i])) {
        return { ok: false, required: nextEra.requiresTechs.length, have: unlocked.length };
      }
    }
  }

  const required = Math.max(0, Number(nextEra?.requiredTechs) || 0);
  if (required <= 0) {
    return { ok: true, required: 0, have: unlocked.length };
  }

  const seen = new Set();
  let have = 0;
  for (let i = 0; i < unlocked.length; i++) {
    const techId = unlocked[i];
    if (!techId || seen.has(techId)) continue;
    seen.add(techId);
    const techDef = lookupById(CIV_TECH_BY_ID, techId);
    if (!techDef) {
      have++;
      continue;
    }
    let techEraIdx = currentEraIdx;
    if (typeof techDef.eraIndex === 'number') {
      techEraIdx = techDef.eraIndex;
    } else if (typeof techDef.eraId === 'string') {
      const idx = Array.isArray(CIV_ERAS) ? CIV_ERAS.findIndex((e) => e && e.id === techDef.eraId) : -1;
      if (idx >= 0) techEraIdx = idx;
    }
    if (techEraIdx <= currentEraIdx) {
      have++;
    }
  }

  return { ok: have >= required, required, have };
}

export function advanceCivEra(state, factionId, opts = {}) {
  initCivState(state);
  const faction = getCivFaction(state, factionId);
  if (!faction) return { ok: false, reason: 'unknown_faction' };

  const nextIndex = (Number(faction.eraIndex) || 0) + 1;
  const nextEra = getEraSafe(nextIndex);
  if (!nextEra) return { ok: false, reason: 'max_era' };

  const ignoreTechGate = Boolean(opts && (opts.ignoreTechGate || opts.free));
  if (!ignoreTechGate) {
    const gate = checkEraTechGate(faction, nextEra);
    if (!gate.ok) {
      return { ok: false, reason: 'missing_tech', required: gate.required, have: gate.have };
    }
  }

  const cost = nextEra.advanceCost ?? nextEra.cost ?? null;
  if (!opts?.free && cost && !spendCost(faction.stockpile, cost)) {
    return { ok: false, reason: 'insufficient_resources' };
  }

  faction.eraIndex = nextIndex;
  faction.eraId = nextEra.id ?? `era_${nextIndex}`;

  pushFloatingEvent(state, {
    type: 'era',
    factionId: faction.id,
    text: nextEra.name ?? faction.eraId,
    x: Number.isFinite(faction.capitalX) ? faction.capitalX : 0,
    y: Number.isFinite(faction.capitalY) ? faction.capitalY : 0,
    ttl: 90,
  });

  return {
    ok: true,
    eraIndex: faction.eraIndex,
    eraId: faction.eraId,
    era: nextEra,
  };
}

/**
 * Combine a multiplier bonus that may be expressed either as an additive delta (e.g. 0.25)
 * or a multiplicative factor (e.g. 1.25).
 * @param {number} current
 * @param {number} val
 * @returns {number}
 */
function applyMultiplierBonus(current, val) {
  if (!Number.isFinite(val) || val === 0) return current;
  if (val > 1) return current * val;
  return current + val;
}

/**
 * Aggregate all unlocked technology multipliers and armor bonuses for a faction.
 * @param {object} state
 * @param {string|number} factionId
 * @returns {{ gatherSpeedMult: number, buildSpeedMult: number, moveSpeedMult: number, attackMult: number, armorBonus: number, scienceRateMult: number }}
 */
export { getFactionTechModifiers };

export function getFactionTechMultipliers(state, factionId) {
  const result = {
    gatherSpeedMult: 1,
    buildSpeedMult: 1,
    moveSpeedMult: 1,
    attackMult: 1,
    armorBonus: 0,
    scienceRateMult: 1,
  };

  const faction = getCivFaction(state, factionId);
  if (!faction || !Array.isArray(faction.unlockedTechs)) return result;

  for (let i = 0; i < faction.unlockedTechs.length; i++) {
    const tech = lookupById(CIV_TECH_BY_ID, faction.unlockedTechs[i]);
    const eff = tech?.effects ?? tech?.multipliers ?? tech?.bonuses;
    if (!eff || typeof eff !== 'object') continue;

    if (typeof eff.gatherSpeedMult === 'number') {
      result.gatherSpeedMult = applyMultiplierBonus(result.gatherSpeedMult, eff.gatherSpeedMult);
    }
    if (typeof eff.buildSpeedMult === 'number') {
      result.buildSpeedMult = applyMultiplierBonus(result.buildSpeedMult, eff.buildSpeedMult);
    }
    if (typeof eff.moveSpeedMult === 'number') {
      result.moveSpeedMult = applyMultiplierBonus(result.moveSpeedMult, eff.moveSpeedMult);
    }
    if (typeof eff.attackMult === 'number') {
      result.attackMult = applyMultiplierBonus(result.attackMult, eff.attackMult);
    }
    if (typeof eff.armorBonus === 'number') {
      result.armorBonus += eff.armorBonus;
    }
    if (typeof eff.scienceRateMult === 'number') {
      result.scienceRateMult = applyMultiplierBonus(result.scienceRateMult, eff.scienceRateMult);
    }
  }

  return result;
}

/**
 * Compute center coordinates of a building footprint.
 * @param {object} b
 * @returns {{ x: number, y: number }}
 */
function getBuildingCenter(b) {
  return {
    x: (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5,
    y: (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5,
  };
}

/**
 * Check whether `unitFactionId` can trade with a hub owned by `hubFactionId`
 * (same faction, or allied / bilateral trade pact in `state.civDiplomacy`).
 * @param {object} state
 * @param {number|string} unitFactionId
 * @param {number|string} hubFactionId
 * @returns {boolean}
 */
function canTradeWithHub(state, unitFactionId, hubFactionId) {
  if (unitFactionId === hubFactionId) return true;
  const dip = state?.civDiplomacy;
  if (!dip || typeof dip !== 'object') return false;
  const a = String(unitFactionId);
  const b = String(hubFactionId);
  const key = a < b ? `${a}:${b}` : `${b}:${a}`;
  const rec = dip[key] ?? dip[`${a}:${b}`] ?? dip[`${b}:${a}`] ?? null;
  if (!rec || typeof rec !== 'object') return false;
  return rec.state === 'alliance' || rec.tradePact === true;
}

/**
 * Return true if `factionId` has an allied/trade-pact partner OR a completed `wonder_colossus`.
 * @param {object} state
 * @param {number|string} factionId
 * @returns {boolean}
 */
function hasTradeBonus(state, factionId) {
  const buildings = state?.civBuildings;
  if (Array.isArray(buildings)) {
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        b &&
        b.factionId === factionId &&
        b.typeId === 'wonder_colossus' &&
        b.completed &&
        (Number(b.hp) || 0) > 0
      ) {
        return true;
      }
    }
  }
  const dip = state?.civDiplomacy;
  if (dip && typeof dip === 'object') {
    const fStr = String(factionId);
    const keys = Object.keys(dip);
    for (let i = 0; i < keys.length; i++) {
      const rec = dip[keys[i]];
      if (!rec || typeof rec !== 'object') continue;
      const involves =
        rec.factionA === factionId ||
        rec.factionB === factionId ||
        String(rec.factionA) === fStr ||
        String(rec.factionB) === fStr;
      if (involves && (rec.state === 'alliance' || rec.tradePact === true)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Find the best pair of distinct accessible trade hubs (`market` or `civic_center`,
 * preferring markets and longer route distances) for a `trade_cart`.
 * @param {object} state
 * @param {object} unit
 * @returns {{ from: object, to: object } | null}
 */
function findBestTradeHubPair(state, unit) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;

  const hubs = [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (b.typeId !== 'market' && b.typeId !== 'civic_center') continue;
    if (!canTradeWithHub(state, unit.factionId, b.factionId)) continue;
    hubs.push(b);
  }
  if (hubs.length < 2) return null;

  let bestA = null;
  let bestB = null;
  let bestScore = -Infinity;

  for (let i = 0; i < hubs.length; i++) {
    const a = hubs[i];
    const ca = getBuildingCenter(a);
    for (let j = i + 1; j < hubs.length; j++) {
      const b = hubs[j];
      const cb = getBuildingCenter(b);
      const dist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
      const marketBonus =
        (a.typeId === 'market' ? 1000 : 0) + (b.typeId === 'market' ? 1000 : 0);
      const allyBonus =
        a.factionId !== unit.factionId || b.factionId !== unit.factionId ? 250 : 0;
      const score = marketBonus + allyBonus + dist;
      if (score > bestScore) {
        bestScore = score;
        bestA = a;
        bestB = b;
      }
    }
  }

  if (!bestA || !bestB) return null;
  const ca = getBuildingCenter(bestA);
  const cb = getBuildingCenter(bestB);
  const da = Math.hypot(ca.x - unit.x, ca.y - unit.y);
  const db = Math.hypot(cb.x - unit.x, cb.y - unit.y);
  return da <= db ? { from: bestA, to: bestB } : { from: bestB, to: bestA };
}

/**
 * Assign or resume a shuttle route for an idle `trade_cart`.
 * @param {object} state
 * @param {object} u
 */
function assignTradeCartRoute(state, u) {
  let fromHub = u.tradeRoute?.fromId != null ? getCivBuilding(state, u.tradeRoute.fromId) : null;
  let toHub = u.tradeRoute?.toId != null ? getCivBuilding(state, u.tradeRoute.toId) : null;

  const validHub = (b) =>
    b &&
    b.completed &&
    (Number(b.hp) || 0) > 0 &&
    (b.typeId === 'market' || b.typeId === 'civic_center') &&
    canTradeWithHub(state, u.factionId, b.factionId);

  if (!validHub(fromHub) || !validHub(toHub) || fromHub.id === toHub.id) {
    const pair = findBestTradeHubPair(state, u);
    if (!pair) return;
    fromHub = pair.from;
    toHub = pair.to;
    u.tradeRoute = {
      fromId: fromHub.id,
      toId: toHub.id,
      leg: 'outbound',
      goldEarned: Number(u.tradeRoute?.goldEarned) || 0,
    };
  }

  const targetHub = u.tradeRoute.leg === 'return' ? fromHub : toHub;
  const center = getBuildingCenter(targetHub);
  u.targetBuildingId = targetHub.id;
  u.targetX = center.x;
  u.targetY = center.y;
  u.waypoints = null;
  u.action = 'walk';
  u.playerOrdered = false;
}

/**
 * Advance all Civ+RTS units, building training queues, research progress, day/night
 * civilian routines, and cleanup for one simulation tick.
 * @param {object} state
 */
/**
 * Return true if `scholar` is within 6 tiles of a completed friendly
 * `monastery`, `research_hall`, or `wonder_supercollider`.
 * @param {object} state
 * @param {object} scholar
 * @returns {boolean}
 */
function hasScholarCampusBonus(state, scholar) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings) || !scholar) return false;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (
      !b ||
      b.factionId !== scholar.factionId ||
      !b.completed ||
      (Number(b.hp) || 0) <= 0 ||
      !SCHOLAR_CAMPUS_BUILDINGS.has(b.typeId)
    ) {
      continue;
    }
    const center = getBuildingCenter(b);
    if (Math.hypot(center.x - scholar.x, center.y - scholar.y) <= SCHOLAR_CAMPUS_RADIUS) {
      return true;
    }
  }
  return false;
}

/** Faction tech modifiers, cached for the current tick. */
function getTechMods(ctx, factionId) {
  let tm = ctx.techMods.get(factionId);
  if (!tm) {
    tm = getFactionTechModifiers(getCivFaction(ctx.state, factionId));
    ctx.techMods.set(factionId, tm);
  }
  return tm;
}

/** Faction tech multipliers, cached for the current tick. */
function getMults(ctx, factionId) {
  let m = ctx.mults.get(factionId);
  if (!m) {
    m = getFactionTechMultipliers(ctx.state, factionId);
    ctx.mults.set(factionId, m);
  }
  return m;
}

/** Advance the head of a building's training queue, spawning the unit when ready. */
function advanceTrainingQueue(state, b) {
  if (Array.isArray(b.trainQueue) && b.trainQueue.length > 0) {
    const head = b.trainQueue[0];
    head.remainingTicks -= 1;
    if (head.remainingTicks <= 0) {
      b.trainQueue.shift();
      const sx = Number.isFinite(b.rallyX) ? b.rallyX : b.x + b.w * 0.5;
      const sy = Number.isFinite(b.rallyY) ? b.rallyY : b.y + b.h + 1;
      const spawned = spawnCivUnit(state, {
        factionId: b.factionId,
        typeId: head.typeId,
        x: sx,
        y: sy,
      });
      if (spawned && b.rallyPoint && Number.isFinite(b.rallyPoint.x) && Number.isFinite(b.rallyPoint.y)) {
        issueUnitOrder(state, [spawned.id], {
          type: 'attack_move',
          x: b.rallyPoint.x,
          y: b.rallyPoint.y,
        });
      }
    }
  }
}

/** Add a building's science and compute output to the tick's faction totals. */
function accumulateBuildingOutput(ctx, b) {
  const { scienceByFaction, computeByFaction } = ctx;
  const bDef = lookupById(CIV_BUILDING_BY_ID, b.typeId);
  let sciRate = Number(bDef?.sciencePerTick) || 0;
  if (sciRate === 0) {
    if (b.typeId === 'research_hall') sciRate = 0.25;
    else if (b.typeId === 'civic_center') sciRate = 0.08;
  }
  if (sciRate > 0) {
    scienceByFaction.set(b.factionId, (scienceByFaction.get(b.factionId) || 0) + sciRate);
  }

  let compRate = Number(bDef?.computePerTick) || 0;
  if (compRate === 0) {
    if (b.typeId === 'research_hall') compRate = 0.35;
    else if (b.typeId === 'civic_center') compRate = 0.15;
    else if (b.typeId === 'wonder_supercollider') compRate = 0.8;
  }
  if (compRate > 0) {
    computeByFaction.set(b.factionId, (computeByFaction.get(b.factionId) || 0) + compRate);
  }
}

/** Training queues, sabotage stun and building science/compute. */
function tickBuildingProduction(ctx) {
  const { state } = ctx;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || !b.completed || b.hp <= 0) continue;
    const isSabotaged =
      Number.isFinite(b.sabotagedUntilTick) &&
      (Number.isFinite(state.tick) ? state.tick : 0) < b.sabotagedUntilTick;
    if (isSabotaged) {
      b.productionStunTicks = Math.max(0, b.sabotagedUntilTick - (Number(state.tick) || 0));
      continue;
    }
    if (b.productionStunTicks) b.productionStunTicks = 0;

    advanceTrainingQueue(state, b);
    accumulateBuildingOutput(ctx, b);
  }
}

/** Steady science & compute generation from active Scholar specialists. */
function accumulateScholarOutput(ctx) {
  const { state, scienceByFaction, computeByFaction } = ctx;
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.typeId !== 'scholar' || u.action === 'dead' || u.action === 'sleep' || u.hp <= 0 || u.embarkedIn != null) {
      continue;
    }
    const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
    const campusMult = hasScholarCampusBonus(state, u) ? SCHOLAR_CAMPUS_MULT : 1;
    const scholarSci = (Number(sDef?.sciencePerTick) || 0.2) * campusMult;
    if (scholarSci > 0) {
      scienceByFaction.set(u.factionId, (scienceByFaction.get(u.factionId) || 0) + scholarSci);
    }
    const scholarComp = Number(sDef?.computePerTick) || 0.25;
    if (scholarComp > 0) {
      computeByFaction.set(u.factionId, (computeByFaction.get(u.factionId) || 0) + scholarComp);
    }
  }
}

/** Apply one faction's science and Era 6+ compute gain to its stockpile and active research. */
function applyFactionScience(ctx, f) {
  if (!f.stockpile || typeof f.stockpile !== 'object') {
    f.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
  }
  if (!Number.isFinite(f.stockpile.compute)) {
    f.stockpile.compute = Number(f.stockpile.compute) || 0;
  }

  const sciMult = getMults(ctx, f.id).scienceRateMult * getTechMods(ctx, f.id).scienceRateMult;
  const unlocked = Array.isArray(f.unlockedTechs) ? f.unlockedTechs : [];
  const computeEligible =
    (Number(f.eraIndex) || 0) >= 6 ||
    unlocked.includes('semiconductors') ||
    unlocked.includes('cloud_computing');
  if (computeEligible) {
    const baseComp = ctx.computeByFaction.get(f.id) || 0;
    if (baseComp > 0) {
      f.stockpile.compute = (Number(f.stockpile.compute) || 0) + baseComp * sciMult;
    }
  }

  const baseSci = ctx.scienceByFaction.get(f.id) || 0;
  if (baseSci <= 0) return;

  const gain = baseSci * sciMult;
  f.stockpile.science = (Number(f.stockpile.science) || 0) + gain;

  if (f.activeResearch) {
    f.activeResearch.progress += gain;
    if (f.activeResearch.progress >= f.activeResearch.required) {
      const completedId = f.activeResearch.techId;
      if (!Array.isArray(f.unlockedTechs)) f.unlockedTechs = [];
      if (!f.unlockedTechs.includes(completedId)) {
        f.unlockedTechs.push(completedId);
      }
      const techDef = lookupById(CIV_TECH_BY_ID, completedId);
      pushFloatingEvent(ctx.state, {
        type: 'tech',
        factionId: f.id,
        text: techDef?.name ?? completedId,
        x: Number.isFinite(f.capitalX) ? f.capitalX : 0,
        y: Number.isFinite(f.capitalY) ? f.capitalY : 0,
        ttl: 90,
      });
      f.activeResearch = null;
      ctx.mults.delete(f.id);
      ctx.techMods.delete(f.id);
    }
  }
}

/** Trickle crafted-goods revenue from an active Iron Smith. */
function tickIronSmith(ctx, u) {
  const { state } = ctx;
  if (u.typeId === 'iron_smith' && u.action !== 'sleep') {
    const smithFaction = getCivFaction(state, u.factionId);
    if (smithFaction) {
      if (!smithFaction.stockpile || typeof smithFaction.stockpile !== 'object') {
        smithFaction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
      }
      const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
      const gatherMult = getMults(ctx, u.factionId).gatherSpeedMult * getTechMods(ctx, u.factionId).gatherRateMult;
      const goldGain = (Number(sDef?.goldPerTick) || 0.14) * gatherMult;
      const ironGain = (Number(sDef?.ironPerTick) || 0.08) * gatherMult;
      smithFaction.stockpile.gold = (Number(smithFaction.stockpile.gold) || 0) + goldGain;
      smithFaction.stockpile.iron = (Number(smithFaction.stockpile.iron) || 0) + ironGain;
      if (u.animTick > 0 && u.animTick % 180 === 0) {
        pushFloatingEvent(state, {
          type: 'trade',
          factionId: u.factionId,
          text: '+' + Math.round(goldGain * 180) + 'g +' + Math.round(ironGain * 180) + 'Fe',
          x: u.x,
          y: u.y,
          ttl: 45,
        });
      }
    }
  }
}

/** Periodic research indicator for active Scholars (science itself is applied per faction). */
function showScholarProgress(ctx, u) {
  const { state } = ctx;
  if (u.typeId === 'scholar' && u.action !== 'sleep' && u.animTick > 0 && u.animTick % 200 === 0) {
    const sDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
    const campusMult = hasScholarCampusBonus(state, u) ? SCHOLAR_CAMPUS_MULT : 1;
    const sciGain = (Number(sDef?.sciencePerTick) || 0.2) * campusMult * getMults(ctx, u.factionId).scienceRateMult * getTechMods(ctx, u.factionId).scienceRateMult;
    pushFloatingEvent(state, {
      type: 'tech',
      factionId: u.factionId,
      text: '+' + Math.round(sciGain * 200) + ' sci',
      x: u.x,
      y: u.y,
      ttl: 45,
    });
  }
}

/**
 * Night half of the civilian routine: go home and sleep.
 * @returns {boolean} true when the unit is finished for this tick
 */
function sleepAtNight(state, u) {
  if (u.insideBuildingId != null) {
    u.action = 'sleep';
    u.vx = 0;
    u.vy = 0;
    return true;
  }
  const home = u.homeBuildingId != null ? getCivBuilding(state, u.homeBuildingId) : null;
  if (home && home.completed && home.hp > 0) {
    const hx = home.x + home.w * 0.5;
    const hy = home.y + home.h * 0.5;
    const distHome = Math.hypot(hx - u.x, hy - u.y);
    if (distHome <= 1.2) {
      u.insideBuildingId = home.id;
      u.x = hx;
      u.y = hy;
      u.vx = 0;
      u.vy = 0;
      u.targetX = null;
      u.targetY = null;
      u.action = 'sleep';
      return true;
    }
    u.targetX = hx;
    u.targetY = hy;
    u.targetBuildingId = home.id;
    u.action = 'walk';
  } else {
    u.action = 'sleep';
    u.vx = 0;
    u.vy = 0;
    return true;
  }

  return false;
}

/** Morning half of the civilian routine: leave home and become idle. */
function wakeUp(state, u) {
  if (u.insideBuildingId != null) {
    const home = getCivBuilding(state, u.insideBuildingId);
    if (home) {
      u.x = home.x + home.w * 0.5;
      u.y = home.y + home.h + 0.5;
    }
    u.insideBuildingId = null;
  }
  u.action = 'idle';
}

/** Request an A* path when the unit has none and its target is far. */
function requestPathIfFar(state, u) {
  if (u.pathPending || ((!Array.isArray(u.waypoints) || u.waypoints.length === 0) && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 3)) {
    planPath(state, u);
  }
}

/** Re-plan when the next leg of a held path has become impassable (once per offending tile). */
function replanIfBlocked(state, u) {
  const wp = u.waypoints?.[0];
  if (!wp) return;
  const tile = blockedTileAhead(state, u, wp.x, wp.y, u.targetX, u.targetY, getUnitDomain(u));
  if (tile >= 0 && tile !== u.replanTile) {
    u.replanTile = tile;
    planPath(state, u);
  }
}

/** Leg finished at a trade hub: pay out and turn around, or drop a broken route. */
function completeTradeLeg(ctx, u, uDef) {
  const { state } = ctx;
  const fromHub = getCivBuilding(state, u.tradeRoute.fromId);
  const toHub = getCivBuilding(state, u.tradeRoute.toId);
  if (fromHub && toHub && fromHub.hp > 0 && toHub.hp > 0) {
    const ca = getBuildingCenter(fromHub);
    const cb = getBuildingCenter(toHub);
    const routeDist = Math.hypot(cb.x - ca.x, cb.y - ca.y);
    const shuttleMult = (Number(uDef?.tradePayoutMult) || 1.0) * getTechMods(ctx, u.factionId).tradePayoutMult;
    let gold = Math.round((15 + Math.min(45, Math.round(routeDist * 1.5))) * shuttleMult);
    if (hasTradeBonus(state, u.factionId)) {
      gold = Math.round(gold * 1.25);
    }
    const foodYield = uDef?.tradeFoodWoodYield ? Math.max(6, Math.round(gold * 0.45)) : 0;
    const woodYield = uDef?.tradeFoodWoodYield ? Math.max(5, Math.round(gold * 0.35)) : 0;
    const faction = getCivFaction(state, u.factionId);
    if (faction) {
      if (!faction.stockpile || typeof faction.stockpile !== 'object') {
        faction.stockpile = { wood: 0, food: 0, stone: 0, gold: 0, iron: 0, oil: 0, science: 0, compute: 0 };
      }
      faction.stockpile.gold = (Number(faction.stockpile.gold) || 0) + gold;
      if (foodYield > 0) {
        faction.stockpile.food = (Number(faction.stockpile.food) || 0) + foodYield;
      }
      if (woodYield > 0) {
        faction.stockpile.wood = (Number(faction.stockpile.wood) || 0) + woodYield;
      }
    }
    u.tradeRoute.goldEarned = (Number(u.tradeRoute.goldEarned) || 0) + gold;
    pushFloatingEvent(state, {
      type: 'trade',
      factionId: u.factionId,
      text: uDef?.tradeFoodWoodYield ? `+${gold}g +${foodYield}f +${woodYield}w` : `+${gold}g`,
      x: u.x,
      y: u.y,
      ttl: 45,
    });
    u.tradeRoute.leg = u.tradeRoute.leg === 'outbound' ? 'return' : 'outbound';
    const nextHub = u.tradeRoute.leg === 'outbound' ? toHub : fromHub;
    const nextCenter = getBuildingCenter(nextHub);
    u.targetBuildingId = nextHub.id;
    u.targetX = nextCenter.x;
    u.targetY = nextCenter.y;
    u.waypoints = null;
    u.action = 'walk';
    u.playerOrdered = false;
  } else {
    u.targetBuildingId = null;
    u.tradeRoute = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

/** Arrived at `targetBuildingId`: trade, build, sleep or idle. */
function arriveAtBuilding(ctx, u, uDef) {
  const { state, hour } = ctx;
  const tb = getCivBuilding(state, u.targetBuildingId);
  if (
    TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) &&
    u.tradeRoute &&
    tb &&
    tb.completed &&
    tb.hp > 0 &&
    (tb.id === u.tradeRoute.toId || tb.id === u.tradeRoute.fromId)
  ) {
    completeTradeLeg(ctx, u, uDef);
    return;
  }

  if (tb && !tb.completed && tb.hp > 0) {
    u.action = 'build';
  } else if (
    tb &&
    tb.completed &&
    tb.id === u.homeBuildingId &&
    isNightHour(hour + (u.wakeOffset || 0))
  ) {
    u.insideBuildingId = tb.id;
    u.action = 'sleep';
    u.playerOrdered = false;
  } else {
    u.targetBuildingId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtResource(state, u) {
  const res = state.civResources.find((r) => r && r.id === u.targetResourceId) ?? null;
  if (res && res.amount > 0) {
    u.action = gatherActionForResource(res.type);
  } else {
    u.targetResourceId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtUnit(state, u) {
  const targetUnit = getCivUnit(state, u.targetUnitId);
  if (targetUnit && targetUnit.action !== 'dead') {
    u.action = 'attack';
  } else {
    u.targetUnitId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

function arriveAtDeer(state, u) {
  // Arrived at the deer's (moving) stale position: keep hunting —
  // tickCivGathering re-steps toward the live deer each tick.
  const deerList = Array.isArray(state.civGame) ? state.civGame : [];
  const deer = deerList.find((d) => d && d.id === u.targetDeerId) ?? null;
  if (deer && deer.state !== 'dead' && deer.hp > 0) {
    u.action = 'walk';
  } else {
    u.targetDeerId = null;
    u.action = 'idle';
    u.playerOrdered = false;
  }
}

/** The unit reached its final destination: pick the follow-up action. */
function arriveAtTarget(ctx, u, uDef) {
  const { state } = ctx;
  u.vx = 0;
  u.vy = 0;
  u.targetX = null;
  u.targetY = null;

  if (u.targetBuildingId != null) {
    arriveAtBuilding(ctx, u, uDef);
  } else if (u.targetResourceId != null) {
    arriveAtResource(state, u);
  } else if (u.targetUnitId != null) {
    arriveAtUnit(state, u);
  } else if (u.targetDeerId != null) {
    arriveAtDeer(state, u);
  } else if (Array.isArray(u.orderQueue) && u.orderQueue.length > 0) {
    const nextOrder = u.orderQueue.shift();
    applyOrderToUnit(state, u, nextOrder);
  } else if (u.targetJobId != null) {
    // U1a: arrived at a job's stand point; civGathering flips to 'build' on the next tick while in range.
    u.action = 'walk';
  } else {
    u.action = 'idle';
    u.playerOrdered = false;
    u.attackMove = false;
    u.forceMove = false;
  }
}

/** Movement toward targetX/targetY (with A* waypoints for longer paths) and 8-direction facing (0..7). */
function moveUnit(ctx, u) {
  const { state } = ctx;
  const uDef = lookupById(CIV_UNIT_BY_ID, u.typeId);
  const roadSpeedMult = getSplineRoadSpeedMultiplier(state, u.x, u.y, u);
  const gateEffect = getGatehouseTransitEffect(state, u.x, u.y, u.factionId);
  const speed = (Number(uDef?.speed) || 0.14) * getMults(ctx, u.factionId).moveSpeedMult * roadSpeedMult * gateEffect.speedMult;

  requestPathIfFar(state, u);
  replanIfBlocked(state, u);
  // Wait for a deferred search instead of walking straight at whatever lies between.
  if (u.pathPending) return;

  let stepX = u.targetX;
  let stepY = u.targetY;
  let usingWaypoint = false;
  if (Array.isArray(u.waypoints) && u.waypoints.length > 0) {
    const wp = u.waypoints[0];
    if (wp && Number.isFinite(wp.x) && Number.isFinite(wp.y)) {
      stepX = wp.x;
      stepY = wp.y;
      usingWaypoint = true;
    } else {
      u.waypoints.shift();
    }
  }

  const dx = stepX - u.x;
  const dy = stepY - u.y;
  const dist = Math.hypot(dx, dy);

  if (dist <= speed || dist < 0.05) {
    u.x = stepX;
    u.y = stepY;
    if (usingWaypoint) {
      u.waypoints.shift();
      if (u.waypoints.length > 0) {
        return;
      }
      u.waypoints = null;
    }
    arriveAtTarget(ctx, u, uDef);
  } else {
    const nx = dx / dist;
    const ny = dy / dist;
    u.vx = nx * speed;
    u.vy = ny * speed;
    u.x += u.vx;
    u.y += u.vy;
    u.dir = ((Math.round(Math.atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8;
  }
}

/** One unit's whole update. Phases are interleaved per unit, so their order here matters. */
function updateUnit(ctx, u) {
  const { state, hour } = ctx;

  if (u.action === 'dead') {
    u.deadTicks = (u.deadTicks || 0) + 1;
    if (u.deadTicks >= DEAD_UNIT_TTL_TICKS) ctx.hasExpiredDead = true;
    return;
  }

  if (u.hp <= 0) {
    u.action = 'dead';
    u.deadTicks = 0;
    u.vx = 0;
    u.vy = 0;
    u.selected = false;
    u.insideBuildingId = null;
    detachUnitFromHome(state, u);
    return;
  }

  u.animTick = (u.animTick || 0) + 1;
  u.animPhase = (u.animTick % 16) / 16;

  if (u.action === 'riding' || u.action === 'wait_transit' || u.embarkedIn != null) {
    return;
  }

  // Active Trade Shuttle (trade_cart, bullock_cart, merchant_truck) dispatch when idle.
  if (TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) && u.action === 'idle' && !u.playerOrdered) {
    assignTradeCartRoute(state, u);
  }

  tickIronSmith(ctx, u);
  showScholarProgress(ctx, u);

  // Automatic day/night sleep routine for non-player-ordered civilians (excluding trade shuttles).
  if (!u.playerOrdered && !TRADE_SHUTTLE_UNIT_TYPES.has(u.typeId) && isCivilianRole(u.role)) {
    if (isNightHour(hour + (u.wakeOffset || 0))) {
      if (sleepAtNight(state, u)) return;
    } else if (u.insideBuildingId != null || u.action === 'sleep') {
      wakeUp(state, u);
    }
  }

  if (u.action === 'walk' && Number.isFinite(u.targetX) && Number.isFinite(u.targetY)) {
    moveUnit(ctx, u);
  }
}

/** Land-unit water guard: no land unit may end a tick on a water tile. */
function keepLandUnitsDry(state) {
  for (let i = 0; i < state.civUnits.length; i++) {
    const gu = state.civUnits[i];
    if (gu && gu.action !== 'dead') snapLandUnitToLand(state, gu);
  }
}

/** Clean up expired dead units. */
function removeExpiredDeadUnits(state) {
  state.civUnits = state.civUnits.filter(
    (u) => u && !(u.action === 'dead' && (u.deadTicks || 0) >= DEAD_UNIT_TTL_TICKS),
  );
}

/** Drop dead or missing units from the selection list. */
function pruneSelection(state) {
  if (state.civSelectedUnitIds.length > 0) {
    const aliveIds = new Set();
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && u.action !== 'dead') aliveIds.add(u.id);
    }
    state.civSelectedUnitIds = state.civSelectedUnitIds.filter((id) => aliveIds.has(id));
  }
}

/** Age and prune floating events (capped at MAX_FLOATING_EVENTS). */
function ageFloatingEvents(state) {
  if (state.civFloatingEvents.length > 0) {
    for (let i = state.civFloatingEvents.length - 1; i >= 0; i--) {
      const evt = state.civFloatingEvents[i];
      if (!evt) {
        state.civFloatingEvents.splice(i, 1);
        continue;
      }
      evt.ttl = (Number.isFinite(evt.ttl) ? evt.ttl : 60) - 1;
      if (evt.ttl <= 0) {
        state.civFloatingEvents.splice(i, 1);
      }
    }
    if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
      state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
    }
  }
}

export function tickCivUnits(state) {
  initCivState(state);

  // Shared by every helper this tick; allocated once per tick, never per unit.
  const ctx = {
    state,
    hour: getDayHour(state),
    techMods: new Map(),
    mults: new Map(),
    scienceByFaction: new Map(),
    computeByFaction: new Map(),
    hasExpiredDead: false,
  };

  // 1. Building training queues and science generation, then Scholar specialists.
  tickBuildingProduction(ctx);
  accumulateScholarOutput(ctx);

  // 2. Faction stockpiles and active research.
  for (let i = 0; i < state.civFactions.length; i++) {
    const f = state.civFactions[i];
    if (f) applyFactionScience(ctx, f);
  }

  // 3. Per-unit movement, animation, and day/night routines.
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (u) updateUnit(ctx, u);
  }
  keepLandUnitsDry(state);

  // 4. Dead-unit and selection cleanup.
  if (ctx.hasExpiredDead) removeExpiredDeadUnits(state);
  pruneSelection(state);

  // 5. Floating events.
  ageFloatingEvents(state);
}
