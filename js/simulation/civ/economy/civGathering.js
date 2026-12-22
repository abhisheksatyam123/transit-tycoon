/**
 * Pure Civ+RTS villager gathering, hauling, construction, and daytime auto-gather simulation module.
 *
 * Zero DOM, zero renderer/UI imports, zero circular imports.
 */

import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import { getFactionTechModifiers } from '../../../config/civ/civRtsEras.js';
import {
  initCivState,
  getCivFaction,
  getCivBuilding,
  getFactionTechMultipliers,
  computeFactionPopStats,
  snapLandUnitToLand,
} from '../units/civUnits.js';
import { getDayHour, isNightHour } from '../../world/dayCycle.js';
import { getFactionWonderBonuses } from './civWonders.js';
import { findNearestTreeGrove, materializeTreeResource, syncHarvestedTree } from './civTrees.js';
import { invalidateCivPathCache, findCivUnitPath, blockedTileAhead } from '../units/civPathfinder.js';
import { hasLineOfSight, isLandFootDry } from '../units/civSteering.js';
import { findConstructionJob, isGatedJobOpen, isPlayerVillager, nearestJobReach, canAdvanceCivBuilding, resumeEarlierJob } from './campaignBuilders.js';
import { tickCivGame, getCivDeer, findNearestDeer, killCivDeer } from './civHerds.js';

const NON_GATHERING_CIVILIANS = new Set([
  'trade_cart',
  'bullock_cart',
  'merchant_truck',
  'iron_smith',
  'scholar',
]);

const MAX_FLOATING_EVENTS = 40;
const MAX_SFX_QUEUE = 20;
const BUILD_RANGE = 2.0;
const DROPOFF_RANGE = 2.2;
const WOOD_CHOP_RATE_MULT = 0.125; // 0.4/tick*0.125 = 0.05/tick -> 10 wood in ~200 ticks (~5s at 40 ticks/s)
const GATHER_RANGE = 0.95; // stand right next to the bush / tree (was 1.8: villagers idled ~2 tiles away)
const HUNT_RANGE = 1.8;
const AUTO_HUNT_RANGE = 18;
const AUTO_HUNT_FOOD_MAX = 200;
const IRON_SMITH_AURA_RADIUS = 6;
const IRON_SMITH_AURA_MULT = 1.25;

/**
 * Push a floating event into `state.civFloatingEvents`, capping length at 40.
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
 * Push a sound-effect cue into `state.civSfxQueue`, capping length at 20.
 * @param {object} state
 * @param {string} cue
 */
function pushSfxCue(state, cue) {
  if (!Array.isArray(state.civSfxQueue)) state.civSfxQueue = [];
  state.civSfxQueue.push(cue);
  if (state.civSfxQueue.length > MAX_SFX_QUEUE) {
    state.civSfxQueue.splice(0, state.civSfxQueue.length - MAX_SFX_QUEUE);
  }
}

/**
 * Compute the center coordinates of a building.
 * @param {object} b
 * @returns {{ cx: number, cy: number }}
 */
function buildingCenter(b) {
  const w = Number.isFinite(b.w) ? b.w : 1;
  const h = Number.isFinite(b.h) ? b.h : 1;
  return { cx: b.x + w * 0.5, cy: b.y + h * 0.5 };
}

/**
 * Advance a unit one simulation step toward `(tx, ty)` without leaving `targetX`/`targetY`
 * set (avoiding double-stepping when `tickCivUnits` also runs in the same tick).
 * @param {object} u
 * @param {number} tx
 * @param {number} ty
 * @param {number} speed
 * @param {string} action
 */
function stepUnitToward(state, u, tx, ty, speed, action) {
  const sea = u.role === 'naval' || u.isNaval || u.role === 'air_ai' || u.isAir;
  if (sea) {
    rawStepToward(u, tx, ty, speed, action);
    return;
  }
  const landOk = (x, y) => hasLineOfSight(state, x, y, x, y, 'land');
  // Clamp a water / off-map destination to the nearest land tile centre.
  if (!landOk(tx, ty)) {
    let best = null;
    let bestD = Infinity;
    const cx = Math.floor(tx);
    const cy = Math.floor(ty);
    for (let r = 1; r <= 8 && !best; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          const px = cx + ox + 0.5;
          const py = cy + oy + 0.5;
          if (!landOk(px, py)) continue;
          const d = Math.hypot(px - tx, py - ty);
          if (d < bestD) {
            bestD = d;
            best = { x: px, y: py };
          }
        }
      }
    }
    if (best) {
      tx = best.x;
      ty = best.y;
    }
  }
  // Already stranded on water: walk out directly.
  if (!landOk(u.x, u.y)) {
    rawStepToward(u, tx, ty, speed, action);
    return;
  }
  let gx = tx;
  let gy = ty;
  const stepOk = (x, y) => {
    const d = Math.hypot(x - u.x, y - u.y);
    if (d < 1e-6) return true;
    const k = Math.min(1, speed / d);
    return landOk(u.x + (x - u.x) * k, u.y + (y - u.y) * k);
  };
  if (!hasLineOfSight(state, u.x, u.y, tx, ty, 'land') || !stepOk(tx, ty)) {
    const key = Math.floor(tx) + ',' + Math.floor(ty);
    let gp = u.gatherPath;
    const ahead = gp && gp.key === key && gp.wps?.length
      ? blockedTileAhead(state, u, gp.wps[0].x, gp.wps[0].y, tx, ty)
      : -1;
    const replan = ahead >= 0 && ahead !== gp.replanTile;
    if (replan || !gp || gp.key !== key || !Array.isArray(gp.wps) || gp.wps.length === 0) {
      const wps = findCivUnitPath(state, u.x, u.y, tx, ty, { domain: 'land', factionId: u.factionId, maxNodes: 2500 });
      if (wps.deferred) {
        u.action = action;
        u.targetX = null;
        u.targetY = null;
        u.vx = 0;
        u.vy = 0;
        return;
      }
      gp = { key, wps: wps.slice() };
      if (replan) gp.replanTile = ahead;
      u.gatherPath = gp;
    }
    // Shoreline waypoints inside the dry-foot margin can never be stood on exactly (snap pushes the unit
    // inland), so treat them as reached when within ~0.55 tile.
    while (
      gp.wps.length > 1 &&
      Math.hypot(gp.wps[0].x - u.x, gp.wps[0].y - u.y) < (isLandFootDry(state, gp.wps[0].x, gp.wps[0].y) ? 0.2 : 0.55)
    ) gp.wps.shift();
    gx = gp.wps[0].x;
    gy = gp.wps[0].y;
    if (!landOk(gx, gy)) {
      gx = tx;
      gy = ty;
    } else if (!isLandFootDry(state, gx, gy)) {
      // Shoreline waypoint inside the dry-foot margin: aim at the nearest margin-safe point instead.
      let best = null;
      let bestScore = -1;
      for (let r = 0.25; r <= 1.01 && !best; r += 0.25) {
        for (let a = 0; a < 16; a++) {
          const nx = gx + Math.cos((a * Math.PI) / 8) * r;
          const ny = gy + Math.sin((a * Math.PI) / 8) * r;
          if (!isLandFootDry(state, nx, ny)) continue;
          let score = 0;
          for (let k = 0; k < 8; k++) {
            if (isLandFootDry(state, nx + Math.cos((k * Math.PI) / 4) * 0.4, ny + Math.sin((k * Math.PI) / 4) * 0.4)) score++;
          }
          if (score > bestScore) {
            bestScore = score;
            best = { x: nx, y: ny };
          }
        }
      }
      if (best) {
        gx = best.x;
        gy = best.y;
      }
    }
    if (!stepOk(gx, gy)) {
      // Slide along whichever axis stays on land (shoreline corner cutting).
      if (stepOk(gx, u.y)) gy = u.y;
      else if (stepOk(u.x, gy)) gx = u.x;
      else gp.wps = [];
    }
    if (Math.hypot(gx - u.x, gy - u.y) <= speed && gp.wps.length > 1) gp.wps.shift();
  } else {
    u.gatherPath = null;
  }
  const px = u.x;
  const py = u.y;
  rawStepToward(u, gx, gy, speed, action);
  if (!landOk(u.x, u.y)) {
    u.x = px;
    u.y = py;
    u.vx = 0;
    u.vy = 0;
    u.gatherPath = null;
  }
}

function rawStepToward(u, tx, ty, speed, action) {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const dist = Math.hypot(dx, dy);
  u.action = action;
  u.targetX = null;
  u.targetY = null;

  if (dist <= speed || dist < 0.05) {
    u.x = tx;
    u.y = ty;
    u.vx = 0;
    u.vy = 0;
    return;
  }

  const nx = dx / dist;
  const ny = dy / dist;
  u.vx = nx * speed;
  u.vy = ny * speed;
  u.x += u.vx;
  u.y += u.vy;
  u.dir = ((Math.round(Math.atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8;
}

/**
 * Find a resource node by its ID in `state.civResources`.
 * @param {object} state
 * @param {number|string} resourceId
 * @returns {object|null}
 */
function getResourceById(state, resourceId) {
  const list = state?.civResources;
  if (!Array.isArray(list) || resourceId == null) return null;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === resourceId) return list[i];
  }
  return null;
}

/**
 * Find the nearest completed building owned by `factionId` that accepts `resourceType`
 * (or `'all'`) in its building config `dropoffResources`.
 * @param {object} state
 * @param {string|number} factionId
 * @param {number} x
 * @param {number} y
 * @param {string} resourceType
 * @returns {object|null}
 */
export function findNearestDropoff(state, factionId, x, y, resourceType) {
  const buildings = state?.civBuildings;
  if (!Array.isArray(buildings)) return null;

  let best = null;
  let bestDist = Infinity;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== factionId || !b.completed || b.hp <= 0) continue;
    const def = CIV_BUILDING_BY_ID[b.typeId];
    const dropoffs = def?.dropoffResources;
    if (!Array.isArray(dropoffs) || dropoffs.length === 0) continue;
    if (!dropoffs.includes('all') && (!resourceType || !dropoffs.includes(resourceType))) {
      continue;
    }

    const { cx, cy } = buildingCenter(b);
    const dist = Math.hypot(cx - x, cy - y);
    if (dist < bestDist) {
      bestDist = dist;
      best = b;
    }
  }

  return best;
}

/**
 * Find the nearest non-depleted resource node (`amount > 0`) in `state.civResources`
 * within `maxDist` tiles, optionally filtered by `resourceType`.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {string|null} [resourceType=null]
 * @param {number} [maxDist=30]
 * @returns {object|null}
 */
/**
 * Return true if `unit` is a friendly villager within 6 tiles of an alive
 * friendly `iron_smith` (dead, sleeping, or embarked smiths do not project the aura).
 * @param {object} state
 * @param {object} unit
 * @returns {boolean}
 */
function hasIronSmithMiningAura(state, unit) {
  if (!unit || unit.typeId !== 'villager') return false;
  const units = state?.civUnits;
  if (!Array.isArray(units)) return false;
  for (let i = 0; i < units.length; i++) {
    const s = units[i];
    if (
      !s ||
      s.typeId !== 'iron_smith' ||
      s.factionId !== unit.factionId ||
      s.hp <= 0 ||
      s.action === 'dead' ||
      s.action === 'sleep' ||
      s.insideBuildingId != null ||
      s.embarkedIn != null
    ) {
      continue;
    }
    if (Math.hypot(s.x - unit.x, s.y - unit.y) <= IRON_SMITH_AURA_RADIUS) {
      return true;
    }
  }
  return false;
}

export function findNearestResource(state, x, y, resourceType = null, maxDist = 30) {
  const resources = state?.civResources;
  if (!Array.isArray(resources)) return null;

  let best = null;
  let bestDist = Number.isFinite(maxDist) ? maxDist : 30;

  for (let i = 0; i < resources.length; i++) {
    const r = resources[i];
    if (!r || !(r.amount > 0)) continue;
    if (resourceType && r.type !== resourceType) continue;

    const dist = Math.hypot(r.x - x, r.y - y);
    if (dist <= bestDist) {
      bestDist = dist;
      best = r;
    }
  }

  if (!best && resourceType === 'wood') {
    const g = findNearestTreeGrove(state, x, y, Math.min(18, bestDist));
    if (g) return materializeTreeResource(state, g.tx, g.ty);
  }
  return best;
}

/**
 * Advance villager construction, hauling/drop-off, resource gathering, and lively
 * daytime auto-gather for one simulation tick.
 * @param {object} state
 */
export function tickCivGathering(state) {
  tickCivGatheringInner(state);
  // Keep feet/shadows on dry ground behind the bank after gatherers moved this tick.
  const us = state.civUnits || [];
  for (let i = 0; i < us.length; i++) {
    const u = us[i];
    if (u && u.action !== 'dead') snapLandUnitToLand(state, u);
  }
}

function tickCivGatheringInner(state) {
  initCivState(state);
  // Deer AI first, so hunters chase this tick's deer positions.
  tickCivGame(state);

  const hour = getDayHour(state);
  const night = isNightHour(hour);
  const tick = Number.isFinite(state.tick) ? state.tick : 0;

  const multCache = new Map();
  const getMults = (factionId) => {
    let m = multCache.get(factionId);
    if (!m) {
      m = getFactionTechMultipliers(state, factionId);
      multCache.set(factionId, m);
    }
    return m;
  };

  const techModCache = new Map();
  const getTechMods = (factionId) => {
    let tm = techModCache.get(factionId);
    if (!tm) {
      tm = getFactionTechModifiers(getCivFaction(state, factionId));
      techModCache.set(factionId, tm);
    }
    return tm;
  };

  const wonderCache = new Map();
  const getWonderBonuses = (factionId) => {
    let w = wonderCache.get(factionId);
    if (!w) {
      w = getFactionWonderBonuses(state, factionId) || {};
      wonderCache.set(factionId, w);
    }
    return w;
  };

  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.role !== 'civilian' || NON_GATHERING_CIVILIANS.has(u.typeId)) continue;
    if (
      u.hp <= 0 ||
      u.action === 'dead' ||
      u.action === 'riding' ||
      u.action === 'wait_transit' ||
      u.action === 'sleep' ||
      u.insideBuildingId != null ||
      u.embarkedIn != null ||
      // Fighting (retaliation or a player Attack order; simulation/civ/combat/civCombat.js): the job resumes when the fight ends.
      u.targetUnitId != null
    ) {
      continue;
    }
    // Walking home to sleep (tickCivUnits night routine): leave it alone. Treating the home as a finished
    // construction target cleared it and stepped the villager back to its resource, so every night villagers
    // jittered in place, alternating one step home and one step back.
    if (
      !u.playerOrdered &&
      u.homeBuildingId != null &&
      u.targetBuildingId === u.homeBuildingId &&
      isNightHour(hour + (u.wakeOffset || 0))
    ) {
      continue;
    }

    const uDef = CIV_UNIT_BY_ID[u.typeId];
    const mult = getMults(u.factionId);
    const carryCap = Number(uDef?.carryCap) || 10;
    const gatherRate = Number(uDef?.gatherRate) || 0.4;
    const speed = (Number(uDef?.speed) || 0.055) * mult.moveSpeedMult;

    // 0. Campaign job (U1a): a player villager walks to the nearest reachable job tile and builds there only
    // while present in range. Stale job ids (cancelled, done, or unreachable) are cleared, never reused.
    if (u.targetJobId != null) {
      const job = findConstructionJob(state, u.targetJobId);
      const near = isGatedJobOpen(job) && isPlayerVillager(u) ? nearestJobReach(state, job, u.x, u.y) : null;
      if (!near) {
        u.targetJobId = null;
        u.targetX = null;
        u.targetY = null;
        if (u.action === 'build' || u.action === 'walk') {
          u.action = 'idle';
          u.playerOrdered = false;
        }
        if (!job) resumeEarlierJob(state, u);
      } else if (near.d <= BUILD_RANGE) {
        u.action = 'build';
        u.vx = 0;
        u.vy = 0;
        u.targetX = null;
        u.targetY = null;
      } else {
        u.action = 'walk';
        stepUnitToward(state, u, near.x, near.y, speed, 'walk');
      }
      continue;
    }

    // 1. Construction
    if (u.targetBuildingId != null) {
      const b = getCivBuilding(state, u.targetBuildingId);
      if (b && !b.completed && b.hp > 0 && !canAdvanceCivBuilding(state, u, b)) {
        // Wrong faction, or a non-villager on a campaign player site: no progress, release the site.
        u.targetBuildingId = null;
        if (u.action === 'build' || u.action === 'walk') {
          u.action = 'idle';
          u.playerOrdered = false;
        }
        continue;
      }
      if (b && !b.completed && b.hp > 0) {
        const { cx, cy } = buildingCenter(b);
        const dist = Math.hypot(cx - u.x, cy - u.y);
        if (dist <= BUILD_RANGE) {
          u.action = 'build';
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;

          const work = Math.max(1, Number(b.buildWork) || 60);
          b.buildProgress = (Number(b.buildProgress) || 0) + 1 * mult.buildSpeedMult;
          if (b.maxHp > 0) {
            const frac = Math.min(1, b.buildProgress / work);
            b.hp = Math.max(b.hp, Math.round(b.maxHp * (0.15 + 0.85 * frac)));
          }

          if (b.buildProgress >= work) {
            b.buildProgress = work;
            b.completed = true;
            if (b.maxHp > 0) b.hp = b.maxHp;
            state.civTerritoryDirty = true;
            invalidateCivPathCache(state);
            computeFactionPopStats(state, b.factionId);
            const def = CIV_BUILDING_BY_ID[b.typeId];
            pushFloatingEvent(state, {
              kind: 'build',
              text: 'Built ' + (def?.name || b.typeId),
              x: b.x,
              y: b.y,
              tick,
            });
            u.targetBuildingId = null;
            u.playerOrdered = false;
            u.action = 'idle';
          }
        } else {
          stepUnitToward(state, u, cx, cy, speed, 'walk');
        }
        continue;
      }

      if (!b || b.completed || b.hp <= 0) {
        u.targetBuildingId = null;
        if (u.action === 'build') {
          u.action = 'idle';
          u.playerOrdered = false;
        }
      }
    }

    // 1b. Hunting: chase the target deer, strike it (action 'attack'), and
    // turn the kill into a food carcass to gather/haul below.
    if (u.targetDeerId != null && !(u.carryAmt >= carryCap || (u.action === 'haul' && u.carryAmt > 0))) {
      const deer = getCivDeer(state, u.targetDeerId);
      if (!deer || deer.state === 'dead' || !(deer.hp > 0)) {
        u.targetDeerId = null;
        const carcass = deer && deer.carcassResourceId != null ? getResourceById(state, deer.carcassResourceId) : null;
        if (carcass && carcass.amount > 0) {
          u.targetResourceId = carcass.id;
          u.action = 'walk';
        } else if (u.carryAmt > 0) {
          u.action = 'haul';
        } else {
          u.action = 'idle';
          u.playerOrdered = false;
        }
        // Fall through: the hauling/gathering/auto sections below take over.
      } else {
        if (u.attackCooldown > 0) u.attackCooldown -= 1;
        const dist = Math.hypot(deer.x - u.x, deer.y - u.y);
        if (dist <= HUNT_RANGE) {
          u.action = 'attack';
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;
          u.dir = ((Math.round(Math.atan2(deer.y - u.y, deer.x - u.x) / (Math.PI / 4)) % 8) + 8) % 8;
          if (u.attackCooldown <= 0) {
            const damage = Math.max(1, Math.round((Number(uDef?.attack) || 3) * mult.attackMult));
            deer.hp -= damage;
            u.attackCooldown = Math.max(1, Number(uDef?.attackCooldown) || 30);
            if (deer.hp <= 0) {
              deer.hp = 0;
              const carcass = killCivDeer(state, deer);
              pushFloatingEvent(state, {
                kind: 'hunt',
                text: 'Deer hunted',
                x: deer.x,
                y: deer.y,
                tick,
              });
              u.targetDeerId = null;
              if (carcass) {
                u.targetResourceId = carcass.id;
                u.action = 'walk';
              } else {
                u.action = 'idle';
              }
            }
          }
        } else {
          stepUnitToward(state, u, deer.x, deer.y, speed, 'walk');
        }
        continue;
      }
    }

    // 2. Hauling & Drop-off
    if (u.carryAmt >= carryCap || (u.action === 'haul' && u.carryAmt > 0)) {
      const resType = u.carryType || 'wood';
      const dropoff = findNearestDropoff(state, u.factionId, u.x, u.y, resType);
      if (dropoff) {
        const { cx, cy } = buildingCenter(dropoff);
        const dist = Math.hypot(cx - u.x, cy - u.y);
        if (dist <= DROPOFF_RANGE) {
          const wonderBonuses = getWonderBonuses(u.factionId);
          const wonderDepositMult =
            resType === 'food'
              ? Number(wonderBonuses.foodGatherMult) || 1
              : resType === 'gold'
                ? Number(wonderBonuses.goldGatherMult) || 1
                : 1;
          const deposited = Math.round(u.carryAmt * wonderDepositMult);
          const faction = getCivFaction(state, u.factionId);
          if (faction) {
            if (!faction.stockpile || typeof faction.stockpile !== 'object') {
              faction.stockpile = {
                wood: 0,
                food: 0,
                stone: 0,
                gold: 0,
                iron: 0,
                oil: 0,
                science: 0,
                compute: 0,
              };
            }
            faction.stockpile[resType] = (Number(faction.stockpile[resType]) || 0) + deposited;
          }
          if (state.civStats && typeof state.civStats === 'object') {
            state.civStats.resourcesGathered =
              (Number(state.civStats.resourcesGathered) || 0) + deposited;
          }

          // Only float a dropoff label for a visible (>0) deposit; "+0" text fell through
          // to raw canvas text in civWorldLayer when civMarkers filtered it out.
          if (deposited > 0) {
            pushFloatingEvent(state, {
              kind: 'dropoff',
              resource: resType,
              amount: deposited,
              text: '+' + deposited + ' ' + resType,
              x: cx,
              y: cy,
              tick,
            });
          }
          pushSfxCue(state, 'dropoff');

          u.carryAmt = 0;
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;

          const existingRes = getResourceById(state, u.targetResourceId);
          if (existingRes && existingRes.amount > 0) {
            u.action = 'walk';
          } else {
            const nextRes = findNearestResource(state, u.x, u.y, resType);
            if (nextRes) {
              u.targetResourceId = nextRes.id;
              u.action = 'walk';
            } else {
              u.targetResourceId = null;
              u.action = 'idle';
              u.playerOrdered = false;
            }
          }
        } else {
          stepUnitToward(state, u, cx, cy, speed, 'haul');
        }
      } else {
        u.vx = 0;
        u.vy = 0;
        u.action = 'idle';
      }
      continue;
    }

    // 3. Gathering
    if (u.targetResourceId != null) {
      const res = getResourceById(state, u.targetResourceId);
      if (res && res.amount > 0) {
        const dist = Math.hypot(res.x - u.x, res.y - u.y);
        if (dist <= GATHER_RANGE) {
          u.action = res.type === 'wood' ? 'chop' : res.type === 'food' ? 'forage' : 'mine';
          // Face the tree / bush being worked (8-way dir read by civUnitSprites).
          u.dir = ((Math.round(Math.atan2(res.y - u.y, res.x - u.x) / (Math.PI / 4)) % 8) + 8) % 8;
          u.vx = 0;
          u.vy = 0;
          u.targetX = null;
          u.targetY = null;

          if (u.carryType && u.carryType !== res.type && u.carryAmt > 0) {
            u.carryAmt = 0;
          }
          u.carryType = res.type;

          const ironSmithMult =
            (res.type === 'iron' || res.type === 'gold') && hasIronSmithMiningAura(state, u)
              ? IRON_SMITH_AURA_MULT
              : 1;
          const techGatherMult = getTechMods(u.factionId).gatherRateMult;
          const stepAmt = gatherRate * (res.type === 'wood' ? WOOD_CHOP_RATE_MULT : 1) * mult.gatherSpeedMult * techGatherMult * ironSmithMult;
          const room = Math.max(0, carryCap - u.carryAmt);
          const harvested = Math.min(res.amount, stepAmt, room);
          u.carryAmt += harvested;
          res.amount = Math.max(0, res.amount - harvested);
          if (res.isTreeGrove) syncHarvestedTree(state, res);

          if (res.amount <= 0 || u.carryAmt >= carryCap) {
            u.action = 'haul';
          }
        } else {
          // Fan gatherers around a resource ring inside GATHER_RANGE instead of converging on the exact centre.
          const slotAngle = ((((Number(u.id) || 0) * 2.399963229728653) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
          const ringR = GATHER_RANGE * 0.72;
          const sx = res.x + Math.cos(slotAngle) * ringR;
          const sy = res.y + Math.sin(slotAngle) * ringR;
          const tx = hasLineOfSight(state, sx, sy, sx, sy, 'land') ? sx : res.x;
          const ty = hasLineOfSight(state, sx, sy, sx, sy, 'land') ? sy : res.y;
          stepUnitToward(state, u, tx, ty, speed, 'walk');
        }
        continue;
      }

      const prevType = u.carryType || (res ? res.type : null);
      u.targetResourceId = null;
      if (u.carryAmt > 0) {
        u.action = 'haul';
        continue;
      }
      u.carryType = null;
      if (prevType) {
        const nextRes = findNearestResource(state, u.x, u.y, prevType);
        if (nextRes) {
          u.targetResourceId = nextRes.id;
          u.action = 'walk';
          continue;
        }
      }
      u.action = 'idle';
      u.playerOrdered = false;
    }

    // 4. Lively Daytime Auto-Gather (auto-hunt first while food is low)
    if (
      !night &&
      !u.playerOrdered &&
      u.action === 'idle' &&
      !u.targetBuildingId &&
      !u.targetResourceId &&
      !u.targetDeerId &&
      !u.transit
    ) {
      const faction = getCivFaction(state, u.factionId);
      const foodStock = Number(faction?.stockpile?.food) || 0;
      if (foodStock < AUTO_HUNT_FOOD_MAX) {
        const deer = findNearestDeer(state, u.x, u.y, AUTO_HUNT_RANGE, true);
        if (deer) {
          u.targetDeerId = deer.id;
          u.action = 'walk';
        }
      }
      if (!u.targetDeerId) {
        const primaryType = u.id % 2 === 0 ? 'wood' : 'food';
        const fallbackType = primaryType === 'wood' ? 'food' : 'wood';
        const res =
          findNearestResource(state, u.x, u.y, primaryType) ||
          findNearestResource(state, u.x, u.y, fallbackType);
        if (res) {
          u.targetResourceId = res.id;
          u.action = 'walk';
        }
      }
    }
  }
}
