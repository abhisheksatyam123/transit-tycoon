/**
 * Pure Civ+RTS Air & Missile Warfare simulation module.
 *
 * Implements:
 * - Strategic Missile Silo launches (`launchSiloMissile`) with stockpile cost & cooldown
 * - Aircraft Carrier air sortie launches (`launchCarrierSortie`) with cooldown & active cap
 * - Missile flight, Anti-Air interception (`air_defense_turret`, `aa_gun`), AoE impact
 *   damage, Civic Center capture, VFX emission, and War Stats telemetry (`tickCivAirMissile`)
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import {
  allocCivId,
  canAffordCost,
  getCivBuilding,
  getCivFaction,
  getCivUnit,
  issueUnitOrder,
  spawnCivUnit,
  spendCost,
} from '../units/civUnits.js';
import { areFactionsHostile } from '../ai/civDiplomacy.js';
import { recordCityCapture, recordWarDamage } from './civWarStats.js';
import { invalidateCivPathCache } from '../units/civPathfinder.js';

export const MISSILE_LAUNCH_COST = Object.freeze({ gold: 150, iron: 100 });
export const MISSILE_COOLDOWN_TICKS = 300;
export const MISSILE_SPEED_TILES_PER_TICK = 0.55;
export const MISSILE_SPLASH_RADIUS = 3.6;
export const MISSILE_DAMAGE = 260;

export const CARRIER_SORTIE_COOLDOWN_TICKS = 240;
export const CARRIER_MAX_ACTIVE_SORTIES = 4;
export const CARRIER_SORTIE_BATCH_SIZE = 2;

const AA_INTERCEPT_COOLDOWN_TICKS = 15;
const CITY_CAPTURE_RESTORE_RATIO = 0.35;
const MAX_VFX_EVENTS = 120;
const MAX_SFX_QUEUE = 20;
const MAX_FLOATING_EVENTS = 40;

/**
 * Ensure `state.civRts.missiles` exists as an array and return it.
 * @param {object} state
 * @returns {Array<object>}
 */
function ensureMissilesArray(state) {
  if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
  if (!Array.isArray(state.civRts.missiles)) state.civRts.missiles = [];
  return state.civRts.missiles;
}

/**
 * Push a sound-effect cue onto `state.civSfxQueue`, capped at 20 entries.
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
 * Push a floating event onto `state.civFloatingEvents`, capped at 40 entries.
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
 * @param {'explosion'|'hit_spark'|'heal_pulse'|'city_capture'} kind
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
 * Clamp a coordinate to map bounds if `state.map` dimensions are present.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
function clampToMap(state, x, y) {
  const maxW = Number.isFinite(state?.map?.width) && state.map.width > 0 ? state.map.width - 0.5 : Infinity;
  const maxH = Number.isFinite(state?.map?.height) && state.map.height > 0 ? state.map.height - 0.5 : Infinity;
  return {
    x: Math.max(0.5, Math.min(maxW, x)),
    y: Math.max(0.5, Math.min(maxH, y)),
  };
}

/**
 * Launch a strategic missile from a completed `missile_silo` toward `(targetX, targetY)`.
 *
 * Validates silo ownership/completion, faction stockpile cost (150 gold, 100 iron),
 * and launch cooldown (300 ticks), then spawns a tracked missile in `state.civRts.missiles`.
 *
 * @param {object} state
 * @param {number} siloId
 * @param {number} targetX
 * @param {number} targetY
 * @returns {{ ok: boolean, reason?: string, missile?: object, remainingTicks?: number, cost?: object }}
 */
export function launchSiloMissile(state, siloId, targetX, targetY) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  const silo = getCivBuilding(state, siloId);
  if (!silo || silo.typeId !== 'missile_silo' || (Number(silo.hp) || 0) <= 0) {
    return { ok: false, reason: 'invalid_silo' };
  }
  if (silo.completed === false) {
    return { ok: false, reason: 'silo_incomplete' };
  }
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
    return { ok: false, reason: 'invalid_target' };
  }

  const faction = getCivFaction(state, silo.factionId);
  if (!faction) return { ok: false, reason: 'invalid_faction' };

  const currentTick = Number.isFinite(state.tick) ? state.tick : 0;
  const readyTick = Number(silo.missileCooldownUntilTick) || 0;
  if (currentTick < readyTick) {
    return { ok: false, reason: 'cooldown', remainingTicks: readyTick - currentTick };
  }

  if (!canAffordCost(faction.stockpile, MISSILE_LAUNCH_COST)) {
    return { ok: false, reason: 'insufficient_resources', cost: MISSILE_LAUNCH_COST };
  }

  spendCost(faction.stockpile, MISSILE_LAUNCH_COST);
  silo.missileCooldownUntilTick = currentTick + MISSILE_COOLDOWN_TICKS;

  const startX = (Number(silo.x) || 0) + (Number(silo.w) || 3) * 0.5;
  const startY = (Number(silo.y) || 0) + (Number(silo.h) || 3) * 0.5;
  const clamped = clampToMap(state, targetX, targetY);

  const missile = {
    id: allocCivId(state),
    factionId: silo.factionId,
    siloId: silo.id,
    x: startX,
    y: startY,
    startX,
    startY,
    targetX: clamped.x,
    targetY: clamped.y,
    speed: MISSILE_SPEED_TILES_PER_TICK,
    damage: MISSILE_DAMAGE,
    splashRadius: MISSILE_SPLASH_RADIUS,
    hp: 100,
    maxHp: 100,
    launchedTick: currentTick,
    intercepted: false,
  };

  ensureMissilesArray(state).push(missile);
  queueSfx(state, 'missile_launch');

  return { ok: true, missile };
}

/**
 * Launch an air strike sortie of up to 2 air units from an alive `aircraft_carrier`
 * ordered `attack_move` toward `(targetX, targetY)`.
 *
 * Spawns `autonomous_drone` when the faction has unlocked `orbital_drone_swarms`,
 * otherwise `attack_helicopter`. Enforces carrier cooldown (240 ticks) and max active sorties cap.
 *
 * @param {object} state
 * @param {number} carrierId
 * @param {number} targetX
 * @param {number} targetY
 * @returns {{ ok: boolean, reason?: string, units?: Array<object>, unitType?: string, remainingTicks?: number, activeCount?: number }}
 */
export function launchCarrierSortie(state, carrierId, targetX, targetY) {
  if (!state || typeof state !== 'object') return { ok: false, reason: 'invalid_state' };
  const carrier = getCivUnit(state, carrierId);
  if (!carrier || carrier.typeId !== 'aircraft_carrier' || (Number(carrier.hp) || 0) <= 0) {
    return { ok: false, reason: 'invalid_carrier' };
  }
  if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) {
    return { ok: false, reason: 'invalid_target' };
  }

  const faction = getCivFaction(state, carrier.factionId);
  if (!faction) return { ok: false, reason: 'invalid_faction' };

  const currentTick = Number.isFinite(state.tick) ? state.tick : 0;
  const readyTick = Number(carrier.sortieCooldownUntilTick) || 0;
  if (currentTick < readyTick) {
    return { ok: false, reason: 'cooldown', remainingTicks: readyTick - currentTick };
  }

  let activeCount = 0;
  if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (u && (Number(u.hp) || 0) > 0 && u.carrierId === carrier.id) {
        activeCount += 1;
      }
    }
  }
  if (activeCount >= CARRIER_MAX_ACTIVE_SORTIES) {
    return { ok: false, reason: 'max_active_sorties', activeCount };
  }

  const hasDroneTech = Array.isArray(faction.unlockedTechs)
    && faction.unlockedTechs.includes('orbital_drone_swarms');
  const sortieType = hasDroneTech && CIV_UNIT_BY_ID.autonomous_drone
    ? 'autonomous_drone'
    : 'attack_helicopter';

  const spawnCount = Math.min(CARRIER_SORTIE_BATCH_SIZE, CARRIER_MAX_ACTIVE_SORTIES - activeCount);
  const clamped = clampToMap(state, targetX, targetY);
  const spawnedUnits = [];
  const spawnedIds = [];

  for (let i = 0; i < spawnCount; i++) {
    const offset = i === 0 ? -0.45 : 0.45;
    const pos = clampToMap(state, (Number(carrier.x) || 0) + offset, (Number(carrier.y) || 0) + offset);
    const unit = spawnCivUnit(state, { factionId: carrier.factionId, typeId: sortieType, x: pos.x, y: pos.y });
    if (unit) {
      unit.carrierId = carrier.id;
      spawnedUnits.push(unit);
      spawnedIds.push(unit.id);
    }
  }

  if (spawnedUnits.length === 0) {
    return { ok: false, reason: 'spawn_failed' };
  }

  issueUnitOrder(state, spawnedIds, { type: 'attack_move', x: clamped.x, y: clamped.y });
  carrier.sortieCooldownUntilTick = currentTick + CARRIER_SORTIE_COOLDOWN_TICKS;
  queueSfx(state, 'carrier_sortie');

  return { ok: true, units: spawnedUnits, unitType: sortieType };
}

/**
 * Apply AoE impact damage from an exploding strategic missile to hostile units and buildings.
 * @param {object} state
 * @param {object} missile
 */
function detonateMissile(state, missile) {
  const tx = Number(missile.targetX) || 0;
  const ty = Number(missile.targetY) || 0;
  const radius = Number(missile.splashRadius) || MISSILE_SPLASH_RADIUS;
  const baseDamage = Number(missile.damage) || MISSILE_DAMAGE;
  const radiusSq = radius * radius;

  pushVfxEvent(state, 'explosion', tx, ty, '#f97316', radius, 0.95);
  queueSfx(state, 'missile_impact');

  // 1. Damage hostile units in splash radius
  if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const unit = state.civUnits[i];
      if (!unit || (Number(unit.hp) || 0) <= 0) continue;
      if (!areFactionsHostile(state, missile.factionId, unit.factionId)) continue;
      const dx = (Number(unit.x) || 0) - tx;
      const dy = (Number(unit.y) || 0) - ty;
      const distSq = dx * dx + dy * dy;
      if (distSq > radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.max(0.45, 1 - (dist / radius) * 0.55);
      const dmg = Math.max(1, Math.round(baseDamage * falloff));
      unit.hp = (Number(unit.hp) || 0) - dmg;
      const isKill = unit.hp <= 0;
      if (isKill) {
        unit.hp = 0;
        unit.action = 'dead';
      }
      const uDef = CIV_UNIT_BY_ID[unit.typeId];
      recordWarDamage(
        state,
        missile.factionId,
        unit.factionId,
        dmg,
        isKill,
        uDef?.unitClass || uDef?.role || 'unknown',
      );
    }
  }

  // 2. Damage hostile buildings in splash radius (iterate backwards for safe removal)
  let buildingDestroyed = false;
  if (Array.isArray(state.civBuildings)) {
    for (let i = state.civBuildings.length - 1; i >= 0; i--) {
      const b = state.civBuildings[i];
      if (!b || (Number(b.hp) || 0) <= 0) continue;
      if (!areFactionsHostile(state, missile.factionId, b.factionId)) continue;
      const bx = (Number(b.x) || 0) + (Number(b.w) || 1) * 0.5;
      const by = (Number(b.y) || 0) + (Number(b.h) || 1) * 0.5;
      const dx = bx - tx;
      const dy = by - ty;
      const distSq = dx * dx + dy * dy;
      if (distSq > radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.max(0.45, 1 - (dist / radius) * 0.55);
      const dmg = Math.max(1, Math.round(baseDamage * falloff));
      b.hp = (Number(b.hp) || 0) - dmg;
      recordWarDamage(state, missile.factionId, b.factionId, dmg, b.hp <= 0, 'building');

      if (b.hp <= 0) {
        if (b.typeId === 'civic_center') {
          b.factionId = missile.factionId;
          b.hp = Math.max(1, Math.round((Number(b.maxHp) || 1500) * CITY_CAPTURE_RESTORE_RATIO));
          if (Array.isArray(b.trainQueue)) b.trainQueue.length = 0;
          state.civTerritoryDirty = true;
          if (!state.civRts || typeof state.civRts !== 'object') state.civRts = {};
          state.civRts.territoryDirty = true;
          recordCityCapture(state, missile.factionId);
          pushVfxEvent(state, 'city_capture', bx, by, '#38bdf8', 4.5, 1.4);
          pushFloatingEvent(state, {
            type: 'capture',
            factionId: missile.factionId,
            text: 'Civic Center Captured!',
            x: bx,
            y: by,
            ttl: 90,
          });
        } else {
          state.civBuildings.splice(i, 1);
          buildingDestroyed = true;
          if (Array.isArray(state.civUnits)) {
            for (let j = 0; j < state.civUnits.length; j++) {
              const u = state.civUnits[j];
              if (!u) continue;
              if (u.homeBuildingId === b.id) u.homeBuildingId = null;
              if (u.insideBuildingId === b.id) u.insideBuildingId = null;
            }
          }
        }
      }
    }
  }
  if (buildingDestroyed) {
    invalidateCivPathCache(state);
  }
}

/**
 * Advance tracked strategic missiles in `state.civRts.missiles`, check AA interception
 * against hostile `air_defense_turret` buildings and `aa_gun` units, and detonate on impact.
 *
 * @param {object} state
 */
export function tickCivAirMissile(state) {
  if (!state || typeof state !== 'object') return;
  const missiles = ensureMissilesArray(state);
  if (missiles.length === 0) return;

  const currentTick = Number.isFinite(state.tick) ? state.tick : 0;

  // Gather active AA defenders once per tick
  const aaDefenders = [];
  const turretRange = Number(CIV_BUILDING_BY_ID.air_defense_turret?.attackRange) || 9.5;
  const aaGunRange = Number(CIV_UNIT_BY_ID.aa_gun?.range) || 8.5;

  if (Array.isArray(state.civBuildings)) {
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || b.typeId !== 'air_defense_turret' || b.completed === false || (Number(b.hp) || 0) <= 0) {
        continue;
      }
      aaDefenders.push({
        entity: b,
        factionId: b.factionId,
        x: (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5,
        y: (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5,
        rangeSq: turretRange * turretRange,
      });
    }
  }

  if (Array.isArray(state.civUnits)) {
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || u.typeId !== 'aa_gun' || (Number(u.hp) || 0) <= 0) continue;
      aaDefenders.push({
        entity: u,
        factionId: u.factionId,
        x: Number(u.x) || 0,
        y: Number(u.y) || 0,
        rangeSq: aaGunRange * aaGunRange,
      });
    }
  }

  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i];
    if (!m) {
      missiles.splice(i, 1);
      continue;
    }

    const tx = Number(m.targetX) || 0;
    const ty = Number(m.targetY) || 0;
    const speed = Number(m.speed) || MISSILE_SPEED_TILES_PER_TICK;
    const dx = tx - (Number(m.x) || 0);
    const dy = ty - (Number(m.y) || 0);
    const dist = Math.hypot(dx, dy);

    if (dist <= speed || dist === 0) {
      m.x = tx;
      m.y = ty;
    } else {
      m.x += (dx / dist) * speed;
      m.y += (dy / dist) * speed;
    }

    // Check AA interception
    let intercepted = false;
    for (let d = 0; d < aaDefenders.length; d++) {
      const def = aaDefenders[d];
      if (!areFactionsHostile(state, def.factionId, m.factionId)) continue;
      const readyTick = Number(def.entity.aaInterceptCooldownUntilTick) || 0;
      if (currentTick < readyTick) continue;

      const adx = m.x - def.x;
      const ady = m.y - def.y;
      if (adx * adx + ady * ady <= def.rangeSq) {
        def.entity.aaInterceptCooldownUntilTick = currentTick + AA_INTERCEPT_COOLDOWN_TICKS;
        m.hp = (Number(m.hp) || 100) - 100;
        pushVfxEvent(state, 'hit_spark', m.x, m.y, '#fbbf24', 1.6, 0.45);
        queueSfx(state, 'aa_intercept');

        if (m.hp <= 0) {
          m.intercepted = true;
          intercepted = true;
          recordWarDamage(state, def.factionId, m.factionId, 100, true, 'missile');
          pushFloatingEvent(state, {
            type: 'intercept',
            factionId: def.factionId,
            text: 'Missile Intercepted!',
            x: m.x,
            y: m.y,
            ttl: 70,
          });
          break;
        }
      }
    }

    if (intercepted) {
      missiles.splice(i, 1);
      continue;
    }

    if (dist <= speed || dist === 0) {
      detonateMissile(state, m);
      missiles.splice(i, 1);
    }
  }
}
