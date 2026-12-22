/**
 * Pure Civ+RTS combat, projectile, AoE/RoN counter-multiplier, General/Monk auras,
 * stance, supply-penalty, diplomacy-hostility, and RoN city capture simulation module.
 *
 * O(N) spatial-hash-backed implementation for 1,000+ unit battles.
 * Zero DOM, zero `performance.now`, zero renderer/UI imports.
 */

import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID, GENERAL_AURA_RADIUS, GENERAL_DAMAGE_DEALT_MULT, GENERAL_DAMAGE_TAKEN_MULT, SHAMAN_HEALING_PULSE } from '../config/civUnits.js';
import { getFactionTechModifiers } from '../config/civRtsEras.js';
import {
  initCivState,
  allocCivId,
  getFactionTechMultipliers,
} from './civUnits.js';
import {
  CELL_SIZE,
  createCivSpatialHash,
  rebuildCivSpatialHash,
  queryUnitsInRadius,
} from './civSpatialHash.js';
import { FACTION_GRID_CELL_SIZE, createFactionGrid, rebuildFactionGrid } from './factionGrid.js';
import {
  recordWarDamage,
  recordWarHeal,
  recordCityCapture,
} from './civWarStats.js';
import { isUnitStealthedTo } from './civNaval.js';
import { invalidateCivPathCache } from './civPathfinder.js';

const MAX_SFX_QUEUE = 20;
const MAX_FLOATING_EVENTS = 40;
const MAX_VFX_EVENTS = 120;
const VFX_TICK_DT_SEC = 1 / 20;
const DEFENSIVE_PURSUIT_RADIUS = 5;
const UNSUPPLIED_ATTACK_MULT = 0.75;

// GENERAL_AURA_RADIUS / GENERAL_DAMAGE_*_MULT imported from config (single source for sim, renderer circles, HUD).

const MONK_HEAL_RADIUS = 4.5;
const MONK_HEAL_PER_TICK = 6 / 20; // +6 HP/sec at 20 ticks/sec

const WAR_ELEPHANT_SPLASH_RADIUS = 1.4;
const WAR_ELEPHANT_SPLASH_RATIO = 0.35;

const CITY_CAPTURE_RESTORE_RATIO = 0.35;

/** A civilian fighting back gives up when its attacker gets farther away than this (tiles). */
const CIVILIAN_RETALIATE_LEASH = 6;

/** Chieftain bodyguard behaviour (autonomous nearby fighters only; see assignment prepass in tickCivCombat). */
const CHIEF_GUARD_ASSIGN_RADIUS = 3.5;
const CHIEF_GUARD_RELEASE_RADIUS = 12;
const CHIEF_GUARD_THREAT_RADIUS = 4.5;
const CHIEF_GUARD_LEASH = 5;
const CHIEF_GUARD_MAX_PER_CHIEF = 10;
const CHIEF_GUARD_SLOT_RADIUS = 1.8;
const CHIEF_GUARD_SLOT_STEP = 0.4;
const CHIEF_GUARD_HOLD_DEADBAND = 0.5;
const GOLDEN_ANGLE = 2.399963229728653;
const EXPLOSIVE_UNITS = new Set([
  'trebuchet',
  'mangonel',
  'bombard_cannon',
  'field_cannon',
  'battle_tank',
  'artillery',
  'anti_tank_squad',
  'grenadier',
  'stealth_bomber',
  'attack_helicopter',
]);
const EXPLOSIVE_PROJECTILE_TYPES = new Set([
  'cannonball',
  'tank_shell',
  'artillery_shell',
  'bomb',
  'missile',
  'rocket',
]);

/**
 * Push a sound-effect cue onto `state.civSfxQueue`, keeping it capped at 20 entries.
 * @param {object} state
 * @param {string} sfx
 */
function queueSfx(state, sfx) {
  if (!Array.isArray(state.civSfxQueue)) state.civSfxQueue = [];
  state.civSfxQueue.push(sfx);
  if (state.civSfxQueue.length > MAX_SFX_QUEUE) {
    state.civSfxQueue.splice(0, state.civSfxQueue.length - MAX_SFX_QUEUE);
  }
}

/**
 * Push a floating event onto `state.civFloatingEvents`, keeping it capped at 40 entries.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 90,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Push a lightweight battle VFX event onto `state.civRts.vfxEvents`, capped at 120 entries.
 * @param {object} state
 * @param {'explosion'|'hit_spark'|'heal_pulse'|'city_capture'|'arrow'} kind
 * @param {number} x
 * @param {number} y
 * @param {string} color
 * @param {number} radius
 * @param {number} maxTtl
 */
function pushVfxEvent(state, kind, x, y, color, radius, maxTtl) {
  if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
  if (!Array.isArray(state.civRts.vfxEvents)) state.civRts.vfxEvents = [];
  if (state.civRts.vfxEvents.length >= MAX_VFX_EVENTS) return;
  state.civRts.vfxEvents.push({
    id: allocCivId(state),
    kind,
    x: Number.isFinite(x) ? x : 0,
    y: Number.isFinite(y) ? y : 0,
    color,
    radius,
    ttl: maxTtl,
    maxTtl,
  });
}

/**
 * Tick down and prune expired battle VFX events once per combat tick.
 * @param {object} state
 * @param {number} [dtSec=VFX_TICK_DT_SEC]
 */
function tickVfxEvents(state, dtSec = VFX_TICK_DT_SEC) {
  if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
  if (!Array.isArray(state.civRts.vfxEvents)) {
    state.civRts.vfxEvents = [];
    return;
  }
  const list = state.civRts.vfxEvents;
  for (let i = list.length - 1; i >= 0; i--) {
    const evt = list[i];
    if (!evt) {
      list.splice(i, 1);
      continue;
    }
    evt.ttl -= dtSec;
    if (evt.ttl <= 0) {
      list.splice(i, 1);
    }
  }
}

/**
 * Resolve the diplomatic relation between two factions directly from `state.civDiplomacy`
 * without importing `civDiplomacy.js` (prevents circular dependencies).
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {boolean} True if `factionA` may attack `factionB`.
 */
const hostilityCache = new WeakMap();
function hostileCached(state, factionA, factionB) {
  if (factionA === factionB) return false;
  const dip = state?.civDiplomacy;
  let per = hostilityCache.get(dip ?? state);
  const tick = state?.tick ?? 0;
  if (!per || per.tick !== tick) {
    // NaN sentinel never equals a faction id, so the fast path starts cold on every reset.
    per = { tick, m: new Map(), a: NaN, b: NaN, v: false };
    hostilityCache.set(dip ?? state, per);
  }
  // Hot path: combat repeatedly asks about the same attacker/defender faction pair in a tick.
  if (per.a === factionA && per.b === factionB) return per.v;
  const key = factionA + '\0' + factionB;
  let v = per.m.get(key);
  if (v === undefined) per.m.set(key, v = isHostileFactionRaw(state, factionA, factionB));
  per.a = factionA; per.b = factionB; per.v = v;
  return v;
}
function isHostileFaction(state, factionA, factionB) {
  return hostileCached(state, factionA, factionB);
}
function isHostileFactionRaw(state, factionA, factionB) {
  if (factionA === factionB) return false;
  const dip = state?.civDiplomacy;
  if (!dip || typeof dip !== 'object') return true;

  const a = String(factionA);
  const b = String(factionB);
  const entry =
    dip[`${a}:${b}`] ??
    dip[`${b}:${a}`] ??
    dip[`${a}-${b}`] ??
    dip[`${b}-${a}`] ??
    dip[`${a}_${b}`] ??
    dip[`${b}_${a}`] ??
    dip[`${a},${b}`] ??
    dip[`${b},${a}`] ??
    dip[a]?.[b] ??
    dip[b]?.[a] ??
    null;

  const status = typeof entry === 'string' ? entry : (entry?.status ?? entry?.state ?? null);
  return status !== 'peace' && status !== 'alliance' && status !== 'allied';
}

/**
 * Resolve the 8-way facing direction (0..7) from `(x0, y0)` toward `(x1, y1)`.
 * @param {number} x0
 * @param {number} y0
 * @param {number} x1
 * @param {number} y1
 * @returns {number}
 */
function facingDirection(x0, y0, x1, y1) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  if (dx === 0 && dy === 0) return 0;
  return ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
}

/**
 * Map a projectile type (and optional unit animation profile) to its combat SFX cue.
 * @param {string} projectileType
 * @param {string|null|undefined} animProfile
 * @returns {'arrow'|'cannon'|'tank_fire'|'laser'|'chariot'}
 */
function sfxForProjectile(projectileType, animProfile) {
  if (projectileType === 'laser') return 'laser';
  if (projectileType === 'tank_shell') return 'tank_fire';
  if (
    projectileType === 'cannonball' ||
    projectileType === 'artillery_shell' ||
    projectileType === 'bullet'
  ) {
    return 'cannon';
  }
  if (projectileType === 'javelin' || animProfile === 'chariot') return 'chariot';
  return 'arrow';
}

/**
 * Return projectile progress increment per tick by projectile type.
 * @param {string} projectileType
 * @returns {number}
 */
function projectileSpeedForType(projectileType) {
  switch (projectileType) {
    case 'laser':
      return 0.45;
    case 'bullet':
      return 0.35;
    case 'tank_shell':
      return 0.28;
    case 'cannonball':
      return 0.18;
    case 'artillery_shell':
      return 0.14;
    case 'javelin':
      return 0.16;
    case 'arrow':
    default:
      return 0.15;
  }
}

/**
 * Compute Euclidean distance from `(x, y)` to the nearest edge of a building footprint.
 * @param {number} x
 * @param {number} y
 * @param {object} b
 * @returns {number}
 */
function distanceToBuilding(x, y, b) {
  const bw = Number(b.w) || 1;
  const bh = Number(b.h) || 1;
  const cx = (Number(b.x) || 0) + bw * 0.5;
  const cy = (Number(b.y) || 0) + bh * 0.5;
  const centerDist = Math.hypot(cx - x, cy - y);
  return Math.max(0, centerDist - Math.max(bw, bh) * 0.5);
}

/**
 * Return a valid spatial hash for this tick, reusing `spatialHash` if valid or
 * building a cached non-enumerable hash on `state` once per tick (O(N)).
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 * @returns {{ cellSize: number, buckets: Map<string, object[]> }}
 */
function resolveSpatialHash(state, spatialHash) {
  if (spatialHash && spatialHash.buckets instanceof Map) {
    return spatialHash;
  }
  if (!state._combatSpatialHash || !(state._combatSpatialHash.buckets instanceof Map)) {
    Object.defineProperty(state, '_combatSpatialHash', {
      value: createCivSpatialHash(),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return rebuildCivSpatialHash(state._combatSpatialHash, state.civUnits);
}

/**
 * Rebuild this game's per-faction enemy grid (cached non-enumerable on `state`, so saves skip it).
 * Invariant for the rest of the combat loop: no indexed unit moves, changes faction, embarks, boards or
 * enters a building. Combat writes orders, hp and `action` ('dead' is re-checked per search; stealth is
 * checked per search). Its only write to `x`/`y` (applyBuildingDamage) ejects garrisoned units, which
 * were never indexed.
 * @param {object} state
 * @returns {import('./factionGrid.js').FactionGrid}
 */
function resolveFactionGrid(state) {
  if (!state._combatFactionGrid) {
    Object.defineProperty(state, '_combatFactionGrid', {
      value: createFactionGrid(),
      writable: true,
      configurable: true,
      enumerable: false,
    });
  }
  return rebuildFactionGrid(state._combatFactionGrid, state.civUnits);
}

/**
 * Best candidate of the search in progress (module scratch, reset by every search, no unit kept after it).
 * Equal distances are resolved by the larger (spatial-hash cell x, cell y, unit array index).
 */
const nearest = {
  unit: null, d2: 0, cellX: 0, cellY: 0, order: 0,
  x: 0, y: 0, factionId: 0, tieCellSize: CELL_SIZE, minCx: 0, maxCx: 0, minCy: 0, maxCy: 0,
};

/** Offer one unit of a hostile faction as the nearest enemy of the current search. */
function considerEnemy(state, other, order) {
  if (other.action === 'dead') return;
  const dx = other.x - nearest.x;
  const dy = other.y - nearest.y;
  const d2 = dx * dx + dy * dy;
  if (d2 > nearest.d2) return;
  const cellX = Math.floor(other.x / nearest.tieCellSize);
  const cellY = Math.floor(other.y / nearest.tieCellSize);
  // Only hash cells overlapped by the radius' bounding box count (matters at rounding edges).
  if (cellX < nearest.minCx || cellX > nearest.maxCx || cellY < nearest.minCy || cellY > nearest.maxCy) return;
  if (
    d2 === nearest.d2 && nearest.unit !== null &&
    (cellX < nearest.cellX ||
      (cellX === nearest.cellX && (cellY < nearest.cellY || (cellY === nearest.cellY && order <= nearest.order))))
  ) return;
  if (isUnitStealthedTo(other, nearest.factionId, state)) return;
  nearest.unit = other;
  nearest.d2 = d2;
  nearest.cellX = cellX;
  nearest.cellY = cellY;
  nearest.order = order;
}

/** Offer the units of faction cell `(cx, cy)` unless the whole cell is farther than the current best. */
function scanEnemyCell(state, f, cx, cy) {
  const cs = FACTION_GRID_CELL_SIZE;
  const x = nearest.x;
  const y = nearest.y;
  const cellMinX = cx * cs;
  const cellMinY = cy * cs;
  const dx = x < cellMinX ? cellMinX - x : x > cellMinX + cs ? x - (cellMinX + cs) : 0;
  const dy = y < cellMinY ? cellMinY - y : y > cellMinY + cs ? y - (cellMinY + cs) : 0;
  if (dx * dx + dy * dy > nearest.d2) return;
  const c = (cx - f.l) * f.h + cy - f.t;
  for (let p = f.start[c], end = f.start[c + 1]; p < end; p++) considerEnemy(state, f.units[p], f.order[p]);
}

/**
 * Find the nearest hostile, visible, living unit within `radius` (>= 0) of `(x, y)`.
 * @param {object} state
 * @param {import('./factionGrid.js').FactionGrid} grid Built from `state.civUnits` with no unit moved since.
 * @param {number} x
 * @param {number} y
 * @param {number} radius
 * @param {number|string} attackerFactionId
 * @param {number} [tieCellSize=CELL_SIZE] Cell size of the tick's spatial hash; orders equidistant enemies.
 * @returns {object|null}
 */
export function findNearestEnemyUnit(state, grid, x, y, radius, attackerFactionId, tieCellSize = CELL_SIZE) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cs = FACTION_GRID_CELL_SIZE;
  nearest.unit = null;
  nearest.d2 = radius * radius;
  nearest.x = x;
  nearest.y = y;
  nearest.factionId = attackerFactionId;
  nearest.tieCellSize = tieCellSize;
  nearest.minCx = Math.floor((x - radius) / tieCellSize);
  nearest.maxCx = Math.floor((x + radius) / tieCellSize);
  nearest.minCy = Math.floor((y - radius) / tieCellSize);
  nearest.maxCy = Math.floor((y + radius) / tieCellSize);
  // The slack covers float rounding in `x +/- radius`; the distance test decides.
  const reach = radius + 1e-6;
  const minCx = Math.floor((x - reach) / cs);
  const maxCx = Math.floor((x + reach) / cs);
  const minCy = Math.floor((y - reach) / cs);
  const maxCy = Math.floor((y + reach) / cs);
  const ownCx = Math.floor(x / cs);
  const ownCy = Math.floor(y / cs);

  for (let s = 0; s < grid.factionCount; s++) {
    const f = grid.factions[s];
    if (f.id === attackerFactionId || !hostileCached(state, attackerFactionId, f.id)) continue;
    for (let i = 0; i < f.far.length; i++) considerEnemy(state, f.far[i], f.farOrder[i]);
    if (!f.count) continue;
    // Skip the whole army when its bounding box is farther than the current best.
    const left = f.l * cs, right = (f.r + 1) * cs, top = f.t * cs, bottom = (f.b + 1) * cs;
    const dx = x < left ? left - x : x > right ? x - right : 0;
    const dy = y < top ? top - y : y > bottom ? y - bottom : 0;
    if (dx * dx + dy * dy > nearest.d2) continue;

    const x0 = Math.max(minCx, f.l), x1 = Math.min(maxCx, f.r);
    const y0 = Math.max(minCy, f.t), y1 = Math.min(maxCy, f.b);
    // Own cell first: a close hit early lets the distance test reject most other cells.
    const hasOwn = ownCx >= x0 && ownCx <= x1 && ownCy >= y0 && ownCy <= y1;
    if (hasOwn) scanEnemyCell(state, f, ownCx, ownCy);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        if (cx !== ownCx || cy !== ownCy) scanEnemyCell(state, f, cx, cy);
      }
    }
  }
  const best = nearest.unit;
  nearest.unit = null;
  return best;
}

/**
 * Find the nearest living hostile enemy building within `maxDist` of `(x, y)`.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} maxDist
 * @param {number|string} attackerFactionId
 * @returns {object|null}
 */
function findNearestEnemyBuilding(state, x, y, maxDist, attackerFactionId) {
  const buildings = state.civBuildings;
  if (!Array.isArray(buildings)) return null;

  let best = null;
  let bestDist = maxDist;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    if (!hostileCached(state, attackerFactionId, b.factionId)) continue;
    const d = distanceToBuilding(x, y, b);
    if (d <= bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

/**
 * Apply damage to a unit, incorporating General Command Aura defense reduction (`0.75×`),
 * death cleanup, and O(1) attacker battle stats update.
 * @param {object} state
 * @param {object} targetUnit
 * @param {number} damage
 * @param {number|string} attackerFactionId
 * @param {Set<number>} generalAuraUnitIds
 * @param {Map<number|string, object>} factionById
 * @param {Map<number, object>} buildingById
 */
/**
 * Compute a unit's veterancy rank, label, attack multiplier, and max-HP bonus from `unit.kills`.
 * - 0..2 kills -> rank 0 (Recruit, 1.0x attack, +0% maxHp)
 * - 3..7 kills -> rank 1 (Veteran, 1.15x attack, +15% maxHp)
 * - 8+ kills   -> rank 2 (Elite, 1.30x attack, +30% maxHp)
 *
 * @param {object|null|undefined} unit
 * @returns {{ rank: 0|1|2, label: 'Recruit'|'Veteran'|'Elite', attackMult: number, hpBonus: number, kills: number }}
 */
export function getUnitVeterancy(unit) {
  const kills = Math.max(0, Math.floor(Number(unit?.kills) || 0));
  if (kills >= 8) {
    return { rank: 2, label: 'Elite', attackMult: 1.3, hpBonus: 0.3, kills };
  }
  if (kills >= 3) {
    return { rank: 1, label: 'Veteran', attackMult: 1.15, hpBonus: 0.15, kills };
  }
  return { rank: 0, label: 'Recruit', attackMult: 1.0, hpBonus: 0, kills };
}

/**
 * Increment `attackerUnit.kills`, promote veterancyRank on thresholds (3 and 8 kills),
 * apply maxHp/heal bump, and emit a floating promotion event.
 * @param {object} state
 * @param {object|null|undefined} attackerUnit
 */
function awardUnitKill(state, attackerUnit) {
  if (!attackerUnit || attackerUnit.action === 'dead' || (Number(attackerUnit.hp) || 0) <= 0) return;
  const prevRank = Math.max(0, Math.min(2, Math.floor(Number(attackerUnit.veterancyRank) || 0)));
  attackerUnit.kills = Math.max(0, Math.floor(Number(attackerUnit.kills) || 0)) + 1;
  const vet = getUnitVeterancy(attackerUnit);

  if (vet.rank > prevRank) {
    attackerUnit.veterancyRank = vet.rank;
    const prevMaxHp = Number(attackerUnit.maxHp) || 50;
    const prevBonus = prevRank === 2 ? 0.3 : prevRank === 1 ? 0.15 : 0;
    const newMaxHp = Math.max(prevMaxHp, Math.round(prevMaxHp * ((1 + vet.hpBonus) / (1 + prevBonus))));
    const hpBump = Math.max(1, newMaxHp - prevMaxHp);
    attackerUnit.maxHp = newMaxHp;
    attackerUnit.hp = Math.min(newMaxHp, (Number(attackerUnit.hp) || 0) + hpBump);

    pushFloatingEvent(state, {
      type: 'promotion',
      factionId: attackerUnit.factionId,
      unitId: attackerUnit.id,
      text: vet.rank === 2 ? '★★ Elite!' : '★ Veteran!',
      x: attackerUnit.x,
      y: attackerUnit.y,
      ttl: 90,
    });
  } else if (attackerUnit.veterancyRank === undefined) {
    attackerUnit.veterancyRank = vet.rank;
  }
}

function applyUnitDamage(
  state,
  targetUnit,
  damage,
  attackerFactionId,
  generalAuraUnitIds,
  factionById,
  buildingById,
  attackerUnit = null,
) {
  if (!targetUnit || targetUnit.action === 'dead') return;

  let effectiveDamage = Number(damage) || 1;
  if (generalAuraUnitIds && generalAuraUnitIds.has(targetUnit.id)) {
    effectiveDamage = Math.max(1, Math.round(effectiveDamage * GENERAL_DAMAGE_TAKEN_MULT));
  }

  const prevHp = Number(targetUnit.hp) || 0;
  const dealt = Math.min(prevHp, effectiveDamage);
  targetUnit.hp = prevHp - effectiveDamage;
  const isKill = prevHp > 0 && targetUnit.hp <= 0;
  // Render-only flinch timing (civUnitSprites.js plays the 'hit' clip for a few ticks after this).
  targetUnit.lastHitTick = Number.isFinite(state.tick) ? state.tick : 0;
  if (attackerUnit && attackerUnit.id != null) targetUnit.lastAttackerId = attackerUnit.id;

  recordWarDamage(
    state,
    attackerFactionId,
    targetUnit.factionId,
    dealt,
    isKill,
    targetUnit.role || targetUnit.typeId || 'unknown',
  );

  if (targetUnit.hp <= 0) {
    targetUnit.hp = 0;
    targetUnit.action = 'dead';
    targetUnit.deadTicks = 0;
    targetUnit.vx = 0;
    targetUnit.vy = 0;
    targetUnit.selected = false;
    targetUnit.insideBuildingId = null;

    if (targetUnit.homeBuildingId != null) {
      const home = buildingById.get(targetUnit.homeBuildingId);
      if (home && Array.isArray(home.residentIds)) {
        const idx = home.residentIds.indexOf(targetUnit.id);
        if (idx !== -1) home.residentIds.splice(idx, 1);
      }
      targetUnit.homeBuildingId = null;
    }

    if (isKill && attackerUnit) {
      awardUnitKill(state, attackerUnit);
    }

    const attackerFaction = factionById.get(attackerFactionId);
    if (attackerFaction) {
      attackerFaction.battlesWon = (Number(attackerFaction.battlesWon) || 0) + 1;
      if (attackerFaction.stats && typeof attackerFaction.stats === 'object') {
        attackerFaction.stats.battlesWon = (Number(attackerFaction.stats.battlesWon) || 0) + 1;
      }
    }
  } else if (attackerUnit) {
    maybeStartRetaliation(targetUnit, attackerUnit);
  }
}

/**
 * A civilian that can fight (config attack > 0: villager, general, spy, iron smith) turns on the unit that just
 * hit it, unless it is already fighting, on a Move order (fleeing), or inside a building / vehicle / ship.
 * Civilians never search for enemies on their own; this and a player Attack order are the only ways they fight.
 * @param {object} unit
 * @param {object} attacker
 */
function maybeStartRetaliation(unit, attacker) {
  if (!unit || !attacker || unit.role !== 'civilian') return;
  if (attacker.action === 'dead' || attacker.factionId === unit.factionId) return;
  if (unit.targetUnitId != null || unit.forceMove === true) return;
  if (unit.insideBuildingId != null || unit.embarkedIn != null || unit.action === 'riding') return;
  if (!((Number(CIV_UNIT_BY_ID[unit.typeId]?.attack) || 0) > 0)) return;
  unit.targetUnitId = attacker.id;
  unit.retaliating = true;
}

/**
 * End a civilian's fight (target dead, gone, or out of the leash): back to idle so civGathering resumes its job
 * (targetResourceId / construction target are left untouched while fighting).
 * @param {object} u
 */
function endCivilianFight(u) {
  if (!u.retaliating) u.playerOrdered = false;
  u.retaliating = false;
  u.targetUnitId = null;
  if (u.action === 'attack' || u.action === 'walk') {
    u.action = 'idle';
    u.targetX = null;
    u.targetY = null;
    u.vx = 0;
    u.vy = 0;
  }
}

/**
 * Apply War Elephant trample splash damage (`35%`) to other hostile living units within
 * `1.4` tiles of the primary target via spatial hash radius query.
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }} spatialHash
 * @param {object} primaryTarget
 * @param {number} baseDamage
 * @param {number|string} attackerFactionId
 * @param {Set<number>} generalAuraUnitIds
 * @param {Map<number|string, object>} factionById
 * @param {Map<number, object>} buildingById
 */
function applyWarElephantSplash(
  state,
  spatialHash,
  primaryTarget,
  baseDamage,
  attackerFactionId,
  generalAuraUnitIds,
  factionById,
  buildingById,
) {
  const splashDamage = Math.max(1, Math.round(baseDamage * WAR_ELEPHANT_SPLASH_RATIO));
  const nearby = queryUnitsInRadius(
    spatialHash,
    primaryTarget.x,
    primaryTarget.y,
    WAR_ELEPHANT_SPLASH_RADIUS,
    (other) =>
      other &&
      other.id !== primaryTarget.id &&
      other.action !== 'dead' &&
      hostileCached(state, attackerFactionId, other.factionId),
  );
  for (let i = 0; i < nearby.length; i++) {
    applyUnitDamage(
      state,
      nearby[i],
      splashDamage,
      attackerFactionId,
      generalAuraUnitIds,
      factionById,
      buildingById,
    );
  }
}

/**
 * Apply damage to a building, capturing Civic Centers (Rise of Nations style: flip
 * `factionId`, restore `35%` of `maxHp`, mark territory dirty) or removing destroyed structures.
 * @param {object} state
 * @param {object} building
 * @param {number} damage
 * @param {number|string} attackerFactionId
 * @param {Map<number, object>} buildingById
 */
function applyBuildingDamage(state, building, damage, attackerFactionId, buildingById) {
  if (!building || (Number(building.hp) || 0) <= 0) return;
  building.hp = (Number(building.hp) || 0) - damage;

  if (building.hp <= 0) {
    if (building.typeId === 'civic_center') {
      building.factionId = attackerFactionId;
      building.hp = Math.max(
        1,
        Math.round((Number(building.maxHp) || 1500) * CITY_CAPTURE_RESTORE_RATIO),
      );
      if (Array.isArray(building.trainQueue)) building.trainQueue.length = 0;
      state.civTerritoryDirty = true;
      if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
      state.civRts.territoryDirty = true;
      recordCityCapture(state, attackerFactionId);
      pushVfxEvent(
        state,
        'city_capture',
        (Number(building.x) || 0) + (Number(building.w) || 3) * 0.5,
        (Number(building.y) || 0) + (Number(building.h) || 3) * 0.5,
        '#38bdf8',
        4.5,
        1.4,
      );

      pushFloatingEvent(state, {
        type: 'capture',
        factionId: attackerFactionId,
        text: 'Civic Center Captured!',
        x: (Number(building.x) || 0) + (Number(building.w) || 3) * 0.5,
        y: (Number(building.y) || 0) + (Number(building.h) || 3) * 0.5,
        ttl: 90,
      });
    } else {
      buildingById.delete(building.id);
      const idx = state.civBuildings.indexOf(building);
      if (idx !== -1) {
        state.civBuildings.splice(idx, 1);
        invalidateCivPathCache(state);
      }
      for (let i = 0; i < state.civUnits.length; i++) {
        const u = state.civUnits[i];
        if (!u) continue;
        if (u.homeBuildingId === building.id) {
          u.homeBuildingId = null;
        }
        if (u.insideBuildingId === building.id) {
          u.insideBuildingId = null;
          u.x = Number(building.x) || u.x;
          u.y = Number(building.y) || u.y;
          if (u.action !== 'dead') u.action = 'idle';
        }
      }
      state.civTerritoryDirty = true;
      if (state.civRts && typeof state.civRts === 'object') {
        state.civRts.territoryDirty = true;
      }
    }
  }
}

/**
 * Return the rock-paper-scissors combat counter multiplier for an attacker unit type
 * fighting a target of `defenderRole` (and optional `defenderTypeId` for AoE/RoN
 * unit-specific counter rules).
 *
 * @param {string} attackerTypeId
 * @param {string} defenderRole
 * @param {string|null} [defenderTypeId=null]
 * @returns {number}
 */
export function getUnitCounterMultiplier(attackerTypeId, defenderRole, defenderTypeId = null) { // eslint-disable-line no-unused-vars
  // Single source: the attacker's config `bonusVs`, keyed by the defender's role ('building' for structures).
  return CIV_UNIT_BY_ID[attackerTypeId]?.bonusVs?.[defenderRole] ?? 1.0;
}

/**
 * Advance one simulation tick of Civ+RTS combat in O(N) time using spatial hashing
 * and per-tick O(1) entity/aura indices:
 * - Pre-indexes units, buildings, factions, Generals, and Monks once per tick
 * - Monk healing aura (+6 HP/sec within 4.5 tiles)
 * - General command aura (+15% dealt, 0.75× taken within 5 tiles)
 * - AoE/RoN counter multipliers, armor-piercing units, War Elephant splash
 * - Stances (`aggressive`, `defensive`, `stand_ground`), diplomacy hostility, supply penalty
 * - Projectile flight and Rise of Nations Civic Center capture
 *
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} spatialHash
 */
/** Shaman support positioning (stateless, one enemy query).
 *  Forward axis = shaman -> nearest threat (enemy relative to the shaman, never a combat-pair vector).
 *  No threat: follow the fighter centroid relative to the shaman (trailing hold, no fixed world side —
 *  so it is symmetric for both factions). With a threat: sit ~2.75 tiles behind the local melee line
 *  (nearest engaged/injured fighters) along that axis, clamped to >=3.5 tiles from the foe; if already
 *  inside 3.5, retreat directly away from the foe (safety over heal coverage, tighter deadband).
 *  Returns handled=false when no fighting escort exists (last-survivor falls through to normal combat). */
function shamanSupportAnchor(state, activeHash, enemyGrid, u) {
  const STANDOFF = 3.5, BEHIND = 2.75, DEADBAND = 0.35, RETREAT_DEADBAND = 0.15, SCAN = 10;
  const fighters = queryUnitsInRadius(activeHash, u.x, u.y, SCAN,
    (o) => o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' && o.insideBuildingId == null &&
      Number(o.maxHp) > 0 && o.typeId !== 'shaman' && (Number(CIV_UNIT_BY_ID[o.typeId]?.attack) || 0) > 0);
  if (!fighters.length) return { handled: false };
  // Local melee line: fighters that are engaged (have a target) or injured, nearest to the shaman;
  // fall back to all fighters. Archived/rear ranged types are not the line to hide behind.
  const engaged = fighters.filter((f) => f.targetUnitId != null || f.action === 'attack' || (Number(f.hp) || 0) < (Number(f.maxHp) || 0));
  const line = engaged.length ? engaged : fighters;
  let cx = 0, cy = 0;
  for (const f of line) { cx += f.x; cy += f.y; }
  cx /= line.length; cy /= line.length;
  const foe = findNearestEnemyUnit(state, enemyGrid, u.x, u.y, SCAN + 2, u.factionId, activeHash.cellSize);
  let gx, gy, deadband = DEADBAND;
  if (foe) {
    const dx = foe.x - u.x, dy = foe.y - u.y, d = Math.hypot(dx, dy) || 1;
    const fx = dx / d, fy = dy / d; // forward: shaman -> threat
    if (d < STANDOFF) {
      gx = foe.x - fx * STANDOFF; gy = foe.y - fy * STANDOFF; // direct retreat to the standoff ring
      deadband = RETREAT_DEADBAND;
    } else {
      gx = cx - fx * BEHIND; gy = cy - fy * BEHIND; // behind the melee-line centroid
      const gd = Math.hypot(gx - foe.x, gy - foe.y);
      if (gd < STANDOFF) { gx = foe.x - fx * STANDOFF; gy = foe.y - fy * STANDOFF; } // clamp: never closer than standoff
    }
  } else {
    // No threat scanned: hold trailing the fighter centroid (shaman->fighters vector, faction-symmetric).
    gx = cx; gy = cy;
    const d = Math.hypot(cx - u.x, cy - u.y);
    if (d > 1.2) { const k = (d - 1.2) / d; gx = u.x + (cx - u.x) * k; gy = u.y + (cy - u.y) * k; } // stop 1.2 short of centroid
  }
  const map = state.map;
  if (map && Number.isFinite(map.width) && Number.isFinite(map.height)) {
    gx = Math.max(0.6, Math.min(map.width - 0.6, gx)); gy = Math.max(0.6, Math.min(map.height - 0.6, gy));
  }
  if (Math.hypot(gx - u.x, gy - u.y) > deadband) {
    u.targetX = gx; u.targetY = gy; u.waypoints = null; u.action = 'walk'; u.dir = facingDirection(u.x, u.y, gx, gy);
  } else if (u.action === 'attack' || u.action === 'walk') { u.action = 'idle'; u.vx = 0; u.vy = 0; }
  return { handled: true };
}
/** Chieftain rear-line support positioning (stateless, two friendly queries + one enemy query).
 *  Trails the nearest independent (non-bodyguard) allied fighting line by ~2.5 tiles: behind the line's
 *  centroid relative to the nearest threat, backing away to a 3.5-tile standoff when a foe gets too close.
 *  Bodyguards are excluded from the line so the chief's own escort ring never anchors him to his own
 *  position (no stall/loop); no threat nearby -> trail the advancing line centroid. If no fighter is in
 *  scan range but friendly fighters still live, regroup toward the nearest one instead of charging.
 *  Returns handled=false when no friendly fighters remain, so the last survivor finishes the fight. */
function chieftainSupportAnchor(state, activeHash, enemyGrid, u) {
  const SCAN = 10, BEHIND = 2.5, STANDOFF = 3.5, RETREAT_TRIGGER = 3.0, DEADBAND = 0.35, RETREAT_DEADBAND = 0.15, RETARGET = 0.6;
  const isFighter = (o) =>
    o && o.id !== u.id && o.factionId === u.factionId && o.action !== 'dead' &&
    o.insideBuildingId == null && o.embarkedIn == null && o.action !== 'riding' &&
    o.role !== 'civilian' && o.typeId !== 'shaman' && o.typeId !== 'chieftain' &&
    Number(o.maxHp) > 0 && (Number(CIV_UNIT_BY_ID[o.typeId]?.attack) || 0) > 0;
  const isIndependent = (o) => isFighter(o) && o.guardChiefId == null;
  const fighters = queryUnitsInRadius(activeHash, u.x, u.y, SCAN, isIndependent);
  let far = null;
  if (!fighters.length) {
    // Nothing in scan: if independent fighters still live elsewhere, regroup toward the nearest instead of
    // charging. Bodyguards never count as the line (their ring tracks the chief, not the battle).
    let nearD2 = Infinity;
    for (let i = 0; i < state.civUnits.length; i++) {
      const o = state.civUnits[i];
      if (!isIndependent(o)) continue;
      const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
      if (d2 < nearD2 || (d2 === nearD2 && o.id < far.id)) { far = o; nearD2 = d2; }
    }
    if (!far) return { handled: false }; // last survivor: normal combat finishes the fight
  }
  const foe = findNearestEnemyUnit(state, enemyGrid, u.x, u.y, SCAN + 2, u.factionId, activeHash.cellSize);
  let gx, gy, deadband = DEADBAND;
  if (far) {
    const cd = foe ? Math.hypot(u.x - foe.x, u.y - foe.y) : Infinity;
    const d = Math.hypot(far.x - u.x, far.y - u.y);
    if (foe && cd < RETREAT_TRIGGER && cd > 1e-6) {
      gx = foe.x + ((u.x - foe.x) / cd) * STANDOFF;
      gy = foe.y + ((u.y - foe.y) / cd) * STANDOFF;
      deadband = RETREAT_DEADBAND;
    } else if (d > BEHIND) {
      const k = (d - BEHIND) / d;
      gx = u.x + (far.x - u.x) * k; gy = u.y + (far.y - u.y) * k;
    } else {
      gx = u.x; gy = u.y;
    }
  } else {
    // Local fighting line: prefer engaged/injured fighters, else the advancing body.
    const engaged = fighters.filter((f) =>
      f.targetUnitId != null || f.targetBuildingId != null || f.action === 'attack' ||
      (Number(f.hp) || 0) < (Number(f.maxHp) || 0));
    const line = engaged.length ? engaged : fighters;
    let cx = 0, cy = 0;
    for (const f of line) { cx += f.x; cy += f.y; }
    cx /= line.length; cy /= line.length;
    if (foe) {
      let fx = foe.x - cx, fy = foe.y - cy;
      let fd = Math.hypot(fx, fy);
      if (fd < 1e-6) { fx = foe.x - u.x; fy = foe.y - u.y; fd = Math.hypot(fx, fy) || 1; }
      fx /= fd; fy /= fd;
      const cdx = u.x - foe.x, cdy = u.y - foe.y, cd = Math.hypot(cdx, cdy);
      if (cd < RETREAT_TRIGGER) {
        // Foe too close: back directly away (safety first, tighter deadband). Hysteresis gap below the
        // STANDOFF ring keeps the chief from flapping between retreat and behind-line slots at the boundary.
        gx = foe.x + (cd > 1e-6 ? cdx / cd : -fx) * STANDOFF;
        gy = foe.y + (cd > 1e-6 ? cdy / cd : -fy) * STANDOFF;
        deadband = RETREAT_DEADBAND;
      } else {
        gx = cx - fx * BEHIND; gy = cy - fy * BEHIND; // behind the line centroid, away from the threat
        if (Math.hypot(gx - foe.x, gy - foe.y) < STANDOFF) { gx = foe.x - fx * STANDOFF; gy = foe.y - fy * STANDOFF; }
      }
    } else {
      // No threat in scan: trail the advancing line centroid by BEHIND along chief -> centroid.
      const d = Math.hypot(cx - u.x, cy - u.y);
      if (d > BEHIND) { const k = (d - BEHIND) / d; gx = u.x + (cx - u.x) * k; gy = u.y + (cy - u.y) * k; }
      else { gx = u.x; gy = u.y; }
    }
  }
  const map = state.map;
  if (map && Number.isFinite(map.width) && Number.isFinite(map.height)) {
    gx = Math.max(0.6, Math.min(map.width - 0.6, gx)); gy = Math.max(0.6, Math.min(map.height - 0.6, gy));
  }
  if (Math.hypot(gx - u.x, gy - u.y) > deadband) {
    if (!Number.isFinite(u.targetX) || !Number.isFinite(u.targetY) ||
      Math.hypot(u.targetX - gx, u.targetY - gy) > RETARGET) {
      u.waypoints = null; // drop stale A* waypoints from an old order/chase goal
      u.targetX = gx; u.targetY = gy;
    }
    u.action = 'walk'; u.dir = facingDirection(u.x, u.y, gx, gy);
  } else if (u.action === 'attack' || u.action === 'walk') {
    u.action = 'idle'; u.vx = 0; u.vy = 0;
  }
  return { handled: true };
}
/** Pick the hostile unit a bodyguard should defend against: enemies attacking or close to the chief. */
function findGuardTarget(state, activeHash, guard, chief) {
  const nearby = queryUnitsInRadius(activeHash, chief.x, chief.y, CHIEF_GUARD_THREAT_RADIUS, (o) =>
    o && o !== chief && o.action !== 'dead' && (Number(o.hp) || 0) > 0 && o.insideBuildingId == null &&
    hostileCached(state, guard.factionId, o.factionId) && o.factionId !== chief.factionId &&
    !isUnitStealthedTo(o, guard.factionId, state));
  let best = null;
  let bestPriority = 2;
  let bestD2 = Infinity;
  for (let i = 0; i < nearby.length; i++) {
    const o = nearby[i];
    const dx = o.x - chief.x;
    const dy = o.y - chief.y;
    const d2 = dx * dx + dy * dy;
    const reach = Number(CIV_UNIT_BY_ID[o.typeId]?.range) || 1.2;
    const priority = o.targetUnitId === chief.id || d2 <= (reach + 0.4) * (reach + 0.4) ? 0 : 1;
    if (
      priority < bestPriority ||
      (priority === bestPriority && (d2 < bestD2 || (d2 === bestD2 && o.id < best.id)))
    ) {
      best = o;
      bestPriority = priority;
      bestD2 = d2;
    }
  }
  return best;
}

/** Follow the chief: mirror its movement while it walks (equal speed, so chasing a moving slot would fall behind),
 *  and gather into a deterministic spread ring once it stops. Idle inside the deadband to avoid jitter/clumping. */
function holdGuardSlot(state, guard, chief) {
  const cvx = Number(chief.vx) || 0;
  const cvy = Number(chief.vy) || 0;
  const chiefSpeed = Math.hypot(cvx, cvy);
  let gx;
  let gy;
  if (chiefSpeed > 1e-6) {
    // Step parallel to the chief, keeping the escort's current relative offset (no late spawn drift).
    const lead = 0.5;
    gx = guard.x + (cvx / chiefSpeed) * lead;
    gy = guard.y + (cvy / chiefSpeed) * lead;
    guard.waypoints = null;
    guard.targetX = gx;
    guard.targetY = gy;
    guard.action = 'walk';
    guard.dir = facingDirection(guard.x, guard.y, gx, gy);
    return;
  }
  const angle = (guard.id * GOLDEN_ANGLE) % (Math.PI * 2);
  const radius = CHIEF_GUARD_SLOT_RADIUS + (guard.id % 3) * CHIEF_GUARD_SLOT_STEP;
  gx = chief.x + Math.cos(angle) * radius;
  gy = chief.y + Math.sin(angle) * radius;
  const map = state.map;
  if (map && Number.isFinite(map.width) && Number.isFinite(map.height)) {
    gx = Math.max(0.6, Math.min(map.width - 0.6, gx));
    gy = Math.max(0.6, Math.min(map.height - 0.6, gy));
  }
  if (Math.hypot(gx - guard.x, gy - guard.y) > CHIEF_GUARD_HOLD_DEADBAND) {
    if (!Number.isFinite(guard.targetX) || !Number.isFinite(guard.targetY) || Math.hypot(guard.targetX - gx, guard.targetY - gy) > 1) {
      guard.waypoints = null;
    }
    guard.targetX = gx;
    guard.targetY = gy;
    guard.action = 'walk';
    guard.dir = facingDirection(guard.x, guard.y, gx, gy);
  } else if (guard.action === 'attack' || guard.action === 'walk') {
    guard.action = 'idle';
    guard.vx = 0;
    guard.vy = 0;
  }
}

export function tickCivCombat(state, spatialHash) {
  initCivState(state);
  tickVfxEvents(state);
  if (!Array.isArray(state.civSfxQueue)) state.civSfxQueue = [];
  if (state.civSfxQueue.length > MAX_SFX_QUEUE) {
    state.civSfxQueue.splice(0, state.civSfxQueue.length - MAX_SFX_QUEUE);
  }

  const ctx = createCombatContext(state, spatialHash);
  collectCommandAura(ctx);
  assignChiefGuards(ctx);
  applyHealingAuras(ctx);

  // Finish each attacker before considering the next: deaths and retaliation are immediate.
  for (let i = 0; i < state.civUnits.length; i++) {
    tickCombatant(ctx, state.civUnits[i]);
  }

  // Watchtower, Castle & Civic Center defensive arrow volleys (their arrows fly this same tick).
  const nowTick = Number.isFinite(state.tick) ? state.tick : 0;
  tickDefensiveBuildingVolleys(state, ctx.activeHash, nowTick, ctx);
  // Advance all in-flight projectiles and resolve impacts.
  advanceCombatProjectiles(ctx);
}

// Builds the unit-by-id table and the per-faction support lists. Also MUTATES units: a dead, garrisoned,
// riding or embarked unit loses its shaman cast / heal-lock fields here.
function indexUnitsAndClearStaleShamanState(state) {
  const unitById = new Map();
  const generalsByFaction = new Map();
  const monksByFaction = new Map();
  const shamansByFaction = new Map();
  const chieftainsByFaction = new Map();
  const fightersByFaction = new Map();

  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u) continue;
    unitById.set(u.id, u);
    if (u.action === 'dead' || u.insideBuildingId != null || u.action === 'riding' || u.embarkedIn != null) {
      if ('shamanCastTick' in u) delete u.shamanCastTick;
      if ('shamanHealUntilTick' in u) delete u.shamanHealUntilTick;
      continue;
    }

    if (u.typeId === 'general' || u.typeId === 'chieftain') {
      let list = generalsByFaction.get(u.factionId);
      if (!list) {
        list = [];
        generalsByFaction.set(u.factionId, list);
      }
      list.push(u);
      if (u.typeId === 'chieftain') {
        let chiefs = chieftainsByFaction.get(u.factionId);
        if (!chiefs) {
          chiefs = [];
          chieftainsByFaction.set(u.factionId, chiefs);
        }
        chiefs.push(u);
      }
    } else if (u.typeId === 'monk') {
      let list = monksByFaction.get(u.factionId);
      if (!list) {
        list = [];
        monksByFaction.set(u.factionId, list);
      }
      list.push(u);
    } else if (u.typeId === 'shaman') {
      let list = shamansByFaction.get(u.factionId);
      if (!list) {
        list = [];
        shamansByFaction.set(u.factionId, list);
      }
      list.push(u);
    }
    if (
      u.role !== 'civilian' && u.typeId !== 'shaman' && u.typeId !== 'chieftain' &&
      (Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0) > 0
    ) {
      fightersByFaction.set(u.factionId, (fightersByFaction.get(u.factionId) || 0) + 1);
    }
  }
  return { unitById, generalsByFaction, monksByFaction, shamansByFaction, chieftainsByFaction, fightersByFaction };
}

function createCombatContext(state, spatialHash) {
  const activeHash = resolveSpatialHash(state, spatialHash);
  const enemyGrid = resolveFactionGrid(state);

  // Build O(1) lookup tables and pre-index Generals & Monks once per tick.
  const {
    unitById, generalsByFaction, monksByFaction, shamansByFaction, chieftainsByFaction, fightersByFaction,
  } = indexUnitsAndClearStaleShamanState(state);

  const buildingById = new Map();
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (b) buildingById.set(b.id, b);
  }

  const factionById = new Map();
  for (let i = 0; i < state.civFactions.length; i++) {
    const f = state.civFactions[i];
    if (f) factionById.set(f.id, f);
  }

  const techModCache = new Map();
  const getTechMods = (factionId) => {
    let tm = techModCache.get(factionId);
    if (!tm) {
      tm = getFactionTechModifiers(factionById.get(factionId));
      techModCache.set(factionId, tm);
    }
    return tm;
  };
  const multCache = new Map();
  const getMults = (factionId) => {
    let m = multCache.get(factionId);
    if (!m) {
      m = getFactionTechMultipliers(state, factionId);
      multCache.set(factionId, m);
    }
    return m;
  };
  return {
    state, activeHash, enemyGrid, unitById, buildingById, factionById, getTechMods, getMults,
    generalsByFaction, monksByFaction, shamansByFaction, chieftainsByFaction, fightersByFaction,
    generalAuraUnitIds: new Set(),
    // Scratch fields overwritten for each attacker; never persist them on a unit.
    def: null, stance: null, range: 0, postX: 0, postY: 0,
    targetUnit: null, targetBuilding: null,
  };
}

function collectCommandAura(ctx) {
  const { activeHash, generalsByFaction, generalAuraUnitIds } = ctx;
  // Pre-compute General Command Aura buffed unit IDs via spatial hash (O(G * k)).
  for (const [factionId, generals] of generalsByFaction) {
    for (let g = 0; g < generals.length; g++) {
      const gen = generals[g];
      const buffed = queryUnitsInRadius(
        activeHash,
        gen.x,
        gen.y,
        GENERAL_AURA_RADIUS,
        (other) => other && other.factionId === factionId && other.action !== 'dead',
      );
      for (let j = 0; j < buffed.length; j++) {
        generalAuraUnitIds.add(buffed[j].id);
      }
    }
  }
}

function assignChiefGuards(ctx) {
  const { state, activeHash, unitById, chieftainsByFaction, fightersByFaction } = ctx;
  if (!chieftainsByFaction.size) return;
  // Chieftain bodyguard assignments: stable, capped and deterministic.
  // Autonomous nearby fighters (not shamans/civilians/other chieftains, no manual order, not stand_ground) are
  // assigned once to the nearest under-cap chief and keep that slot until released (chief dead, far away, or
  // ordered manually far off). This runs before the combat loop so assignment does not depend on unit order.
  // Reserve about half of a small army as an independent fighting line so bodyguard rings never leave the
  // chief/protection detail as the only fighters (which would stall the line); large armies keep the 10 cap.
  const guardCapByFaction = new Map();
  for (const [factionId, chiefs] of chieftainsByFaction) {
    const n = fightersByFaction.get(factionId) || 0;
    // Always leave at least one independent fighter per faction when any fighter lives, even with several
    // chiefs: split the reserved-guard budget fairly across living chiefs.
    const baseCap = n <= 1 ? 0 : Math.min(CHIEF_GUARD_MAX_PER_CHIEF, Math.floor(n / 2));
    const cap = Math.min(baseCap, Math.floor((n - 1) / Math.max(1, chiefs.length)));
    guardCapByFaction.set(factionId, Math.max(0, cap));
  }
  const guardsByChiefId = new Map();
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.guardChiefId == null) continue;
    const chief = unitById.get(u.guardChiefId);
    const valid =
      chief != null &&
      chief !== u &&
      chief.action !== 'dead' &&
      chief.factionId === u.factionId &&
      (Number(chief.hp) || 0) > 0 &&
      u.action !== 'dead' &&
      u.insideBuildingId == null &&
      u.action !== 'riding' &&
      u.embarkedIn == null &&
      u.role !== 'civilian' &&
      u.typeId !== 'chieftain' &&
      u.typeId !== 'shaman' &&
      u.stance !== 'stand_ground' &&
      (Number(CIV_UNIT_BY_ID[u.typeId]?.attack) || 0) > 0 &&
      Math.hypot(u.x - chief.x, u.y - chief.y) <= CHIEF_GUARD_RELEASE_RADIUS;
    if (!valid) {
      u.guardChiefId = null;
      continue;
    }
    const count = guardsByChiefId.get(chief.id) || 0;
    if (count >= (guardCapByFaction.get(u.factionId) ?? 0)) {
      u.guardChiefId = null;
      continue;
    }
    guardsByChiefId.set(chief.id, count + 1);
  }
  for (const [factionId, chiefs] of chieftainsByFaction) {
    for (let c = 0; c < chiefs.length; c++) {
      const chief = chiefs[c];
      let count = guardsByChiefId.get(chief.id) || 0;
      const cap = guardCapByFaction.get(factionId) ?? 0;
      if (count >= cap) continue;
      const candidates = queryUnitsInRadius(activeHash, chief.x, chief.y, CHIEF_GUARD_ASSIGN_RADIUS, (o) =>
        o && o !== chief && o.factionId === factionId && o.guardChiefId == null &&
        o.action !== 'dead' && o.insideBuildingId == null && o.action !== 'riding' && o.embarkedIn == null &&
        o.role !== 'civilian' && o.typeId !== 'chieftain' && o.typeId !== 'shaman' &&
        o.stance !== 'stand_ground' && (Number(CIV_UNIT_BY_ID[o.typeId]?.attack) || 0) > 0 &&
        o.targetUnitId == null && o.targetBuildingId == null && o.targetResourceId == null &&
        o.targetDeerId == null && o.forceMove !== true);
      if (!candidates.length) continue;
      candidates.sort((a, b) => {
        const da = Math.hypot(a.x - chief.x, a.y - chief.y);
        const db = Math.hypot(b.x - chief.x, b.y - chief.y);
        return da - db || a.id - b.id;
      });
      for (let k = 0; k < candidates.length && count < cap; k++) {
        candidates[k].guardChiefId = chief.id;
        count++;
      }
      guardsByChiefId.set(chief.id, count);
    }
  }
}

function applyHealingAuras(ctx) {
  const { state, activeHash, shamansByFaction, monksByFaction } = ctx;
  // Shaman gradual regen: +1 HP per healIntervalTicks inside healRadius (no burst).
  // Single-claim per patient via shamanHealUntilTick lock set on heal (also blocks monk aura meanwhile): no stacking.
  const shamanNowTick = Number.isFinite(state.tick) ? state.tick : 0;
  for (const list of shamansByFaction.values()) for (const sh of list) if (Number.isFinite(sh.shamanCastTick) && shamanNowTick - sh.shamanCastTick >= SHAMAN_HEALING_PULSE.castTicks) delete sh.shamanCastTick;
  const patientLocked = (other) => Number.isFinite(other.shamanHealUntilTick) && shamanNowTick < other.shamanHealUntilTick;
  const eligiblePatient = (other, selfId, factionId) =>
    other && other.id !== selfId && other.factionId === factionId && other.action !== 'dead' &&
    other.insideBuildingId == null && (Number(other.maxHp) || 0) > 0 && (Number(other.hp) || 0) < Number(other.maxHp);
  if (shamanNowTick % SHAMAN_HEALING_PULSE.healIntervalTicks === 0) {
    for (const [factionId, shamans] of shamansByFaction) {
      for (const sh of shamans) {
        if (sh.action === 'dead' || sh.insideBuildingId != null) continue;
        if (Number.isFinite(sh.shamanCastTick) && shamanNowTick - sh.shamanCastTick >= SHAMAN_HEALING_PULSE.castTicks) delete sh.shamanCastTick;
        const patients = queryUnitsInRadius(activeHash, sh.x, sh.y, SHAMAN_HEALING_PULSE.healRadius,
          (other) => eligiblePatient(other, sh.id, factionId) && !patientLocked(other));
        let healedAny = false;
        for (const patient of patients) {
          if (patientLocked(patient) || !eligiblePatient(patient, sh.id, factionId)) continue;
          const prevHp = Number(patient.hp) || 0;
          const actual = Math.min(SHAMAN_HEALING_PULSE.healAmountPerInterval, Number(patient.maxHp) - prevHp);
          if (actual <= 0) continue;
          patient.hp = prevHp + actual;
          healedAny = true;
          patient.shamanHealUntilTick = shamanNowTick + SHAMAN_HEALING_PULSE.healIntervalTicks;
          recordWarHeal(state, factionId, actual);
        }
        if (healedAny) {
          if (!Number.isFinite(sh.shamanCastTick) || shamanNowTick - sh.shamanCastTick >= SHAMAN_HEALING_PULSE.castTicks) sh.shamanCastTick = shamanNowTick;
          pushVfxEvent(state, 'shaman_heal', sh.x, sh.y, '#4ade80', SHAMAN_HEALING_PULSE.healRadius, 0.55);
        }
      }
    }
  }
  // Monk healing aura (+6 HP/sec to injured friendly units within 4.5 tiles).
  const monkHealedThisTick = new Set();
  for (const [factionId, monks] of monksByFaction) {
    for (let i = 0; i < monks.length; i++) {
      const m = monks[i];
      const injured = queryUnitsInRadius(
        activeHash,
        m.x,
        m.y,
        MONK_HEAL_RADIUS,
        (other) =>
          other &&
          other.id !== m.id &&
          other.factionId === factionId &&
          other.action !== 'dead' &&
          other.insideBuildingId == null &&
          (Number(other.maxHp) || 0) > 0 &&
          (Number(other.hp) || 0) < Number(other.maxHp) &&
          !(Number.isFinite(other.shamanHealUntilTick) && shamanNowTick < other.shamanHealUntilTick),
      );
      for (let j = 0; j < injured.length; j++) {
        const patient = injured[j];
        if (monkHealedThisTick.has(patient.id)) continue;
        monkHealedThisTick.add(patient.id);
        const prevHp = Number(patient.hp) || 0;
        const nextHp = Math.min(Number(patient.maxHp), prevHp + MONK_HEAL_PER_TICK);
        patient.hp = nextHp;
        if (nextHp > prevHp) {
          recordWarHeal(state, factionId, nextHp - prevHp);
          pushVfxEvent(state, 'heal_pulse', patient.x, patient.y, '#4ade80', 1.1, 0.55);
        }
      }
    }
  }
}

function tickCombatant(ctx, u) {
  if (!u || u.action === 'dead') return;
  if (u.insideBuildingId != null || u.action === 'riding' || u.embarkedIn != null) return;
  const isCivilian = u.role === 'civilian';
  // Civilians never search for enemies: they fight only an explicit target (player Attack order or retaliation).
  // Their targetBuildingId is a construction / home target, so it is never treated as an attack target.
  if (isCivilian && u.targetUnitId == null) return;

  if (u.attackCooldown > 0) u.attackCooldown -= 1;

  // Move order = force move: no auto-targeting until the unit arrives (civUnits clears forceMove on arrival).
  if (u.forceMove === true) {
    if (u.action === 'walk' && u.targetUnitId == null && u.targetBuildingId == null) return;
    u.forceMove = false;
  }

  const def =
    CIV_UNIT_BY_ID[u.typeId] ??
    (u.typeId === 'submarine'
      ? { id: 'submarine', role: 'naval', attack: 58, range: 6.5, attackCooldown: 30, projectileType: 'torpedo' }
      : null);
  if ((Number(def?.attack) || 0) <= 0) return;

  const range = Number(def?.range) || 1.2;
  const stance = u.stance || 'aggressive';
  const postX = Number.isFinite(u.postX) ? u.postX : u.x;
  const postY = Number.isFinite(u.postY) ? u.postY : u.y;
  ctx.def = def;
  ctx.range = range;
  ctx.stance = stance;
  ctx.postX = postX;
  ctx.postY = postY;
  const aggroRadius =
    stance === 'stand_ground'
      ? range
      : stance === 'defensive'
        ? Math.max(range, DEFENSIVE_PURSUIT_RADIUS)
        : Math.max(range + 4, 7);

  if (!resolveAttackOrder(ctx, u, isCivilian)) return;
  acquireCombatTarget(ctx, u, isCivilian, aggroRadius);
}

// False means a civilian's fight ended and no automatic targeting may follow.
function resolveAttackOrder(ctx, u, isCivilian) {
  const { state, unitById, buildingById } = ctx;
  let targetUnit = null;
  let targetBuilding = null;

  if (u.targetUnitId != null) {
    const explicitUnit = unitById.get(u.targetUnitId);
    if (
      explicitUnit &&
      explicitUnit.action !== 'dead' &&
      hostileCached(state, u.factionId, explicitUnit.factionId) &&
      explicitUnit.insideBuildingId == null &&
      !isUnitStealthedTo(explicitUnit, u.factionId, state)
    ) {
      targetUnit = explicitUnit;
    } else {
      u.targetUnitId = null;
    }
  }

  if (isCivilian) {
    if (!targetUnit) {
      endCivilianFight(u);
      return false;
    }
  } else if (!targetUnit && u.targetBuildingId != null) {
    const explicitBuilding = buildingById.get(u.targetBuildingId);
    if (
      explicitBuilding &&
      (Number(explicitBuilding.hp) || 0) > 0 &&
      hostileCached(state, u.factionId, explicitBuilding.factionId)
    ) {
      targetBuilding = explicitBuilding;
    } else {
      u.targetBuildingId = null;
    }
  }
  ctx.targetUnit = targetUnit;
  ctx.targetBuilding = targetBuilding;
  return true;
}

function acquireCombatTarget(ctx, u, isCivilian, aggroRadius) {
  const { state, activeHash, enemyGrid, stance, range, unitById } = ctx;
  let { targetUnit, targetBuilding } = ctx;
  // Shaman support: manual orders win. 'move' orders set forceMove+playerOrdered and 'attackMove' sets
  // attackMove+playerOrdered (civUnits.issueUnitOrder); battle-lab AI reissues attackMove every reorder tick.
  // Suppress support only for a genuine single-step 'move' (forceMove && playerOrdered && !attackMove) so a
  // player walk command is never overridden, while battle-lab attackMove reissues do not self-disable support:
  // when support handles the shaman it sets action walk without touching playerOrdered, and next tick we treat
  // playerOrdered+attackMove (not forceMove) as AI-managed. stand_ground fighters never get support pushes.
  const genuineMoveOrder = u.forceMove === true && u.playerOrdered && !u.attackMove;
  if (u.typeId === 'shaman' && stance !== 'stand_ground' && !genuineMoveOrder && u.targetUnitId == null && u.targetBuildingId == null) {
    if (shamanSupportAnchor(state, activeHash, enemyGrid, u).handled) return;
  }
  // Chieftain rear support: explicit unit/building attacks, force-move and stand-ground win; battle-lab
  // attack-move is AI-managed (same rule as shaman support). Falls through to normal combat when no
  // friendly fighters remain, so the last chief can finish the fight.
  if (
    u.typeId === 'chieftain' && stance !== 'stand_ground' && !genuineMoveOrder && u.forceMove !== true &&
    u.targetUnitId == null && u.targetBuildingId == null
  ) {
    if (chieftainSupportAnchor(state, activeHash, enemyGrid, u).handled) return;
  }

  const guardChief =
    !isCivilian && u.guardChiefId != null && u.targetUnitId == null && u.targetBuildingId == null
      ? unitById.get(u.guardChiefId)
      : null;
  const guarding =
    guardChief != null &&
    guardChief.action !== 'dead' &&
    (Number(guardChief.hp) || 0) > 0 &&
    guardChief.factionId === u.factionId &&
    u.typeId !== 'chieftain' &&
    u.typeId !== 'shaman' &&
    stance !== 'stand_ground' &&
    !genuineMoveOrder;
  if (guarding) {
    targetUnit = findGuardTarget(state, activeHash, u, guardChief);
  } else if (!isCivilian && !targetUnit && !targetBuilding) {
    targetUnit = findNearestEnemyUnit(state, enemyGrid, u.x, u.y, aggroRadius, u.factionId, activeHash.cellSize);
    if (!targetUnit && (u.attackMove || u.action === 'idle' || !u.playerOrdered)) {
      targetBuilding = findNearestEnemyBuilding(
        state,
        u.x,
        u.y,
        u.attackMove ? aggroRadius : range,
        u.factionId,
      );
    }
  }

  if (!targetUnit && !targetBuilding) {
    if (guarding) {
      holdGuardSlot(state, u, guardChief);
      return;
    }
    resumeCombatOrders(ctx, u);
    return;
  }

  ctx.targetUnit = targetUnit;
  ctx.targetBuilding = targetBuilding;
  engageCombatTarget(ctx, u, isCivilian, guarding ? guardChief : null);
}

function resumeCombatOrders(ctx, u) {
  const { postX, postY, stance } = ctx;
  // Nothing left to fight: stop swinging. Attack-move resumes its walk to the ordered point (postX/postY).
  if (u.attackMove) {
    const offCourse = u.targetX !== postX || u.targetY !== postY || u.action !== 'walk';
    if (offCourse) {
      if (Math.hypot(u.x - postX, u.y - postY) > 0.75) {
        u.targetX = postX;
        u.targetY = postY;
        u.waypoints = null; // chase waypoints are stale; movement re-paths to the ordered point
        u.action = 'walk';
      } else {
        u.action = 'idle';
        u.attackMove = false;
        u.vx = 0;
        u.vy = 0;
      }
    }
  } else if (u.action === 'attack') {
    u.action = 'idle';
    u.vx = 0;
    u.vy = 0;
  }
  if (stance === 'defensive' && u.action === 'idle') {
    const distFromPost = Math.hypot(u.x - postX, u.y - postY);
    if (distFromPost > 0.75) {
      u.targetX = postX;
      u.targetY = postY;
      u.action = 'walk';
    }
  }
}

function engageCombatTarget(ctx, u, isCivilian, guardChief) {
  const { state, targetUnit, targetBuilding, range } = ctx;
  let tx;
  let ty;
  let dist;
  if (targetUnit) {
    tx = targetUnit.x;
    ty = targetUnit.y;
    dist = Math.hypot(tx - u.x, ty - u.y);
  } else {
    tx = (Number(targetBuilding.x) || 0) + (Number(targetBuilding.w) || 1) * 0.5;
    ty = (Number(targetBuilding.y) || 0) + (Number(targetBuilding.h) || 1) * 0.5;
    dist = distanceToBuilding(u.x, u.y, targetBuilding);
  }

  if (guardChief && Math.hypot(u.x - guardChief.x, u.y - guardChief.y) > CHIEF_GUARD_LEASH) {
    holdGuardSlot(state, u, guardChief);
    return;
  }

  if (dist > range) {
    pursueCombatTarget(ctx, u, isCivilian, tx, ty, dist);
    return;
  }

  u.dir = facingDirection(u.x, u.y, tx, ty);
  if (u.attackCooldown <= 0) resolveCombatAttack(ctx, u, tx, ty);
}

function pursueCombatTarget(ctx, u, isCivilian, tx, ty, dist) {
  const { stance, postX, postY } = ctx;
  if (isCivilian && u.retaliating && dist > CIVILIAN_RETALIATE_LEASH) {
    endCivilianFight(u);
    return;
  }
  if (stance === 'stand_ground') {
    return;
  }
  if (stance === 'defensive') {
    const targetDistFromPost = Math.hypot(tx - postX, ty - postY);
    const unitDistFromPost = Math.hypot(u.x - postX, u.y - postY);
    if (
      targetDistFromPost > DEFENSIVE_PURSUIT_RADIUS ||
      unitDistFromPost > DEFENSIVE_PURSUIT_RADIUS
    ) {
      u.targetUnitId = null;
      u.targetBuildingId = null;
      if (unitDistFromPost > 0.75) {
        u.targetX = postX;
        u.targetY = postY;
        u.action = 'walk';
      } else {
        u.action = 'idle';
      }
      return;
    }
  }
  u.dir = facingDirection(u.x, u.y, tx, ty);
  // New chase goal: drop the old order's A* waypoints, which would otherwise keep steering the unit
  // to its previous destination (civUnits.js movement follows waypoints before targetX/targetY).
  if (!Number.isFinite(u.targetX) || !Number.isFinite(u.targetY) || Math.hypot(u.targetX - tx, u.targetY - ty) > 1) {
    u.waypoints = null;
  }
  u.targetX = tx;
  u.targetY = ty;
  u.action = 'walk';
}

function calculateAttackDamage(ctx, u) {
  const { getMults, getTechMods, generalAuraUnitIds, def, targetUnit, targetBuilding } = ctx;
  const attackerMult = getMults(u.factionId);
  const baseAttack = Number(def?.attack) || 5;
  const counterMult = targetUnit
    ? getUnitCounterMultiplier(u.typeId, targetUnit.role, targetUnit.typeId)
    : getUnitCounterMultiplier(u.typeId, 'building', null);
  const supplyMult = u.supplied === false ? UNSUPPLIED_ATTACK_MULT : 1.0;
  const generalOffenseMult = generalAuraUnitIds.has(u.id) ? GENERAL_DAMAGE_DEALT_MULT : 1.0;
  const veterancyMult = getUnitVeterancy(u).attackMult;

  const armorPiercing = def?.armorPiercing === true;
  let targetArmor = 0;
  if (!armorPiercing) {
    if (targetUnit) {
      const targetDef = CIV_UNIT_BY_ID[targetUnit.typeId];
      targetArmor = (Number(targetDef?.armor) || 0) + getMults(targetUnit.factionId).armorBonus;
    } else if (targetBuilding) {
      targetArmor = getMults(targetBuilding.factionId).armorBonus;
    }
  }

  const attackerTechMods = getTechMods(u.factionId);
  const defenderTechMods = targetUnit ? getTechMods(targetUnit.factionId) : getTechMods(targetBuilding?.factionId);
  const armorMitigation = armorPiercing ? 1 : (defenderTechMods?.militaryArmorMult || 1);
  return Math.max(
    1,
    Math.round(
      (baseAttack *
        attackerMult.attackMult *
        attackerTechMods.militaryAttackMult *
        counterMult *
        supplyMult *
        generalOffenseMult *
        veterancyMult -
        targetArmor) /
        armorMitigation,
    ),
  );
}

function resolveCombatAttack(ctx, u, tx, ty) {
  const { state, activeHash, def, targetUnit, targetBuilding, generalAuraUnitIds, factionById, buildingById } = ctx;
  u.action = 'attack';
  u.vx = 0;
  u.vy = 0;
  u.attackCooldown = Math.max(1, Number(def?.attackCooldown) || 24);
  if (u.typeId === 'submarine') {
    u.revealedUntilTick = (Number.isFinite(state.tick) ? state.tick : 0) + 45;
  }

  const damage = calculateAttackDamage(ctx, u);
  if (def?.projectileType) {
    state.civProjectiles.push({
      id: allocCivId(state),
      factionId: u.factionId,
      attackerId: u.id,
      attackerTypeId: u.typeId,
      type: def.projectileType,
      fromX: u.x,
      fromY: u.y,
      toX: tx,
      toY: ty,
      progress: 0,
      speed: projectileSpeedForType(def.projectileType),
      damage,
      targetUnitId: targetUnit ? targetUnit.id : null,
      targetBuildingId: targetBuilding ? targetBuilding.id : null,
    });
    queueSfx(state, sfxForProjectile(def.projectileType, def.animProfile));
  } else {
    if (targetUnit) {
      applyUnitDamage(
        state,
        targetUnit,
        damage,
        u.factionId,
        generalAuraUnitIds,
        factionById,
        buildingById,
        u,
      );
      if (EXPLOSIVE_UNITS.has(u.typeId)) {
        pushVfxEvent(state, 'explosion', targetUnit.x, targetUnit.y, '#f97316', 1.6, 0.45);
      } else {
        pushVfxEvent(state, 'hit_spark', targetUnit.x, targetUnit.y, '#fde047', 0.65, 0.25);
      }
      if (u.typeId === 'war_elephant') {
        applyWarElephantSplash(
          state,
          activeHash,
          targetUnit,
          damage,
          u.factionId,
          generalAuraUnitIds,
          factionById,
          buildingById,
        );
      }
    } else if (targetBuilding) {
      applyBuildingDamage(state, targetBuilding, damage, u.factionId, buildingById);
      if (EXPLOSIVE_UNITS.has(u.typeId)) {
        pushVfxEvent(state, 'explosion', tx, ty, '#f97316', 1.6, 0.45);
      } else {
        pushVfxEvent(state, 'hit_spark', tx, ty, '#fde047', 0.65, 0.25);
      }
    }
    queueSfx(state, 'melee');
  }
}

function advanceCombatProjectiles(ctx) {
  const { state, unitById, generalAuraUnitIds, factionById, buildingById } = ctx;
  for (let i = state.civProjectiles.length - 1; i >= 0; i--) {
    const p = state.civProjectiles[i];
    if (!p) {
      state.civProjectiles.splice(i, 1);
      continue;
    }

    const speed = Number(p.speed) > 0 ? Number(p.speed) : 0.15;
    p.progress = (Number(p.progress) || 0) + speed;

    if (p.targetUnitId != null) {
      const tu = unitById.get(p.targetUnitId);
      if (tu && tu.action !== 'dead') {
        p.toX = tu.x;
        p.toY = tu.y;
      }
    }

    if (p.progress >= 1) {
      let didHit = false;
      if (p.targetUnitId != null) {
        const tu = unitById.get(p.targetUnitId);
        if (tu && tu.action !== 'dead') {
          const attackerUnit = p.attackerId != null ? unitById.get(p.attackerId) : null;
          applyUnitDamage(
            state,
            tu,
            Number(p.damage) || 1,
            p.factionId,
            generalAuraUnitIds,
            factionById,
            buildingById,
            attackerUnit,
          );
          didHit = true;
        }
      } else if (p.targetBuildingId != null) {
        const tb = buildingById.get(p.targetBuildingId);
        if (tb && (Number(tb.hp) || 0) > 0) {
          applyBuildingDamage(state, tb, Number(p.damage) || 1, p.factionId, buildingById);
          didHit = true;
        }
      }
      if (didHit) {
        const isExplosive =
          EXPLOSIVE_UNITS.has(p.attackerTypeId) || EXPLOSIVE_PROJECTILE_TYPES.has(p.type);
        if (isExplosive) {
          pushVfxEvent(state, 'explosion', p.toX, p.toY, '#f97316', 1.8, 0.45);
        } else {
          pushVfxEvent(state, 'hit_spark', p.toX, p.toY, '#fde047', 0.65, 0.25);
        }
      }
      state.civProjectiles.splice(i, 1);
    }
  }
}


/** Default volley interval when a volley building's config has no `attackCooldown`. */
const DEFENSIVE_VOLLEY_INTERVAL_TICKS = 24;
const GARRISON_SUPPORT_RADIUS = 3.5;

/**
 * Fire defensive arrow volleys from completed, alive, non-sabotaged `watchtower`,
 * `castle`, and `civic_center` buildings using the O(N) `unitGrid` spatial hash.
 *
 * Nearby friendly `villager` or `archer`/ranged units within 3.5 tiles grant +1 to +2
 * bonus garrison arrows. Emits `'arrow'` VFX events and queues `'arrow'` projectiles
 * whose impacts record damage and kills in `civWarStats`.
 *
 * @param {object} state
 * @param {{ cellSize: number, buckets: Map<string, object[]> }|null|undefined} unitGrid
 * @param {number} [nowTick]
 * @param {{ getMults?: (factionId: number|string) => object }} [opts]
 */
export function tickDefensiveBuildingVolleys(state, unitGrid, nowTick, opts) {
  if (!state || !Array.isArray(state.civBuildings) || state.civBuildings.length === 0) return;
  initCivState(state);

  const tick = Number.isFinite(nowTick) ? nowTick : (Number.isFinite(state.tick) ? state.tick : 0);
  const grid = resolveSpatialHash(state, unitGrid);

  let getMultsFn = opts?.getMults;
  if (typeof getMultsFn !== 'function') {
    const factionById = new Map();
    for (let i = 0; i < state.civFactions.length; i++) {
      const f = state.civFactions[i];
      if (f) factionById.set(f.id, f);
    }
    const multCache = new Map();
    getMultsFn = (fid) => {
      let cached = multCache.get(fid);
      if (!cached) {
        cached = getFactionTechMultipliers(state, fid);
        multCache.set(fid, cached);
      }
      return cached;
    };
  }

  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || !b.completed || (Number(b.hp) || 0) <= 0) continue;
    if (Number.isFinite(b.sabotagedUntilTick) && tick < b.sabotagedUntilTick) continue;

    // Single source: config `volleyArrows`, `attack`, `attackRange`, `attackCooldown` (js/config/civUnits.js).
    // Buildings without volleyArrows (missile silo, AA turret) never fire arrow volleys.
    const bDef = CIV_BUILDING_BY_ID[b.typeId] ?? null;
    const baseArrows = Math.max(0, Math.floor(Number(bDef?.volleyArrows) || 0));
    const baseAttack = Number(bDef?.attack) || 0;
    if (baseArrows <= 0 || baseAttack <= 0) continue;

    if (b.attackCooldown > 0) b.attackCooldown -= 1;
    if ((Number(b.attackCooldown) || 0) > 0) continue;

    const bx = (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5;
    const by = (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5;
    const range = Number(bDef?.attackRange) || 6.0;

    const enemies = queryUnitsInRadius(grid, bx, by, range, (u) => {
      if (!u || u.action === 'dead' || u.insideBuildingId != null || u.action === 'riding' || u.embarkedIn != null) {
        return false;
      }
      return (Number(u.hp) || 0) > 0 && hostileCached(state, b.factionId, u.factionId);
    });
    if (enemies.length === 0) continue;

    // Sort enemies closest-first so volleys prioritize nearest threats
    enemies.sort((a, c) => {
      const da = (a.x - bx) * (a.x - bx) + (a.y - by) * (a.y - by);
      const dc = (c.x - bx) * (c.x - bx) + (c.y - by) * (c.y - by);
      return da - dc;
    });

    let totalArrows = baseArrows;
    {
      const garrisonUnits = queryUnitsInRadius(grid, bx, by, GARRISON_SUPPORT_RADIUS, (u) => {
        if (!u || u.action === 'dead' || u.insideBuildingId != null || u.action === 'riding' || u.embarkedIn != null) {
          return false;
        }
        if ((Number(u.hp) || 0) <= 0 || u.factionId !== b.factionId) return false;
        const uDef = CIV_UNIT_BY_ID[u.typeId];
        return (
          u.typeId === 'villager' ||
          u.role === 'villager' ||
          u.typeId === 'archer' ||
          uDef?.unitClass === 'ranged' ||
          uDef?.role === 'ranged'
        );
      });
      const bonusArrows = garrisonUnits.length >= 3 ? 2 : garrisonUnits.length >= 1 ? 1 : 0;
      totalArrows += bonusArrows;
    }

    b.attackCooldown = Math.max(1, Number(bDef?.attackCooldown) || DEFENSIVE_VOLLEY_INTERVAL_TICKS);

    const attackerMult = getMultsFn(b.factionId);
    for (let a = 0; a < totalArrows; a++) {
      const targetUnit = enemies[a % enemies.length];
      const targetDef = CIV_UNIT_BY_ID[targetUnit.typeId];
      const targetArmor = (Number(targetDef?.armor) || 0) + getMultsFn(targetUnit.factionId).armorBonus;
      const damage = Math.max(1, Math.round(baseAttack * attackerMult.attackMult - targetArmor));

      state.civProjectiles.push({
        id: allocCivId(state),
        factionId: b.factionId,
        type: 'arrow',
        fromX: bx,
        fromY: by,
        toX: targetUnit.x,
        toY: targetUnit.y,
        progress: 0,
        speed: projectileSpeedForType('arrow'),
        damage,
        targetUnitId: targetUnit.id,
        targetBuildingId: null,
      });
    }

    pushVfxEvent(state, 'arrow', bx, by, '#fde047', 1.2, 0.32);
    queueSfx(state, 'arrow');
  }
}
