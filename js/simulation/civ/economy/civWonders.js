/**
 * Pure Civ+RTS World Wonders Simulation Engine.
 *
 * Enforces Rise of Nations global 1-per-match Wonder uniqueness, aggregates
 * active Wonder empire bonuses, tracks faction Wonder Points, and handles
 * periodic Terracotta Army free infantry spawning.
 *
 * Zero DOM globals, zero `performance.now`, zero UI/renderer imports, zero cycles.
 */

import { CIV_BUILDING_BY_ID, CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { spawnCivUnit } from '../units/civUnits.js';
import { recordCivChronicle } from '../ai/civDiplomacy.js';

const TERRACOTTA_INTERVAL_SEC = 30;
const FACTION_UNIT_SAFETY_CAP = 250;
const MAX_FLOATING_EVENTS = 40;

/**
 * Push a floating map notification onto `state.civFloatingEvents`.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!state || typeof state !== 'object') return;
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 80,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Determine whether a building record represents a World Wonder.
 * @param {object} building
 * @returns {boolean}
 */
function isWonderBuilding(building) {
  if (!building) return false;
  if (building.isWonder) return true;
  const def = CIV_BUILDING_BY_ID[building.typeId];
  return Boolean(def && def.isWonder);
}

/**
 * Resolve the era-appropriate free infantry unit type for the Terracotta Army.
 * @param {number} eraIndex
 * @returns {string}
 */
function resolveTerracottaInfantryType(eraIndex) {
  const era = Number.isFinite(eraIndex) ? eraIndex : 0;
  if (era >= 6) {
    if (CIV_UNIT_BY_ID.infantry) return 'infantry';
    if (CIV_UNIT_BY_ID.mechanized_infantry) return 'mechanized_infantry';
    if (CIV_UNIT_BY_ID.rifleman) return 'rifleman';
    return 'spearman';
  }
  if (era >= 4) {
    if (CIV_UNIT_BY_ID.rifleman) return 'rifleman';
    if (CIV_UNIT_BY_ID.musketeer) return 'musketeer';
    return 'spearman';
  }
  if (era >= 2) {
    if (CIV_UNIT_BY_ID.swordsman) return 'swordsman';
    if (CIV_UNIT_BY_ID.champion) return 'champion';
    if (CIV_UNIT_BY_ID.pikeman) return 'pikeman';
    return 'spearman';
  }
  return 'spearman';
}

/**
 * Return `true` if any faction already owns a built or under-construction Wonder
 * of `buildingType` (enforcing Rise of Nations' global 1-per-match Wonder uniqueness).
 *
 * @param {object} state
 * @param {string} buildingType
 * @returns {boolean}
 */
export function isWonderAlreadyBuilt(state, buildingType) {
  if (!state || typeof buildingType !== 'string' || !buildingType) return false;
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.typeId !== buildingType) continue;
    if (b.hp !== undefined && (Number(b.hp) || 0) <= 0) continue;
    return true;
  }
  return false;
}

/**
 * Inspect all completed `isWonder` buildings owned by `factionId` and return
 * the aggregated empire bonus profile and Wonder Point total.
 *
 * @param {object} state
 * @param {number|string} factionId
 * @returns {{
 *   wonderPoints: number,
 *   wonders: string[],
 *   foodGatherMult: number,
 *   goldGatherMult: number,
 *   popCapBonus: number,
 *   borderRadiusBonus: number,
 *   enemyAttritionMult: number,
 *   researchCostMult: number,
 *   researchSpeedMult: number,
 *   supplyWagonHeal: boolean,
 * }}
 */
export function getFactionWonderBonuses(state, factionId) {
  const result = {
    wonderPoints: 0,
    wonders: [],
    foodGatherMult: 1.0,
    goldGatherMult: 1.0,
    popCapBonus: 0,
    borderRadiusBonus: 0,
    enemyAttritionMult: 1.0,
    researchCostMult: 1.0,
    researchSpeedMult: 1.0,
    supplyWagonHeal: false,
  };

  if (!state || factionId == null) return result;
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const seen = new Set();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== factionId || !b.completed) continue;
    if (b.hp !== undefined && (Number(b.hp) || 0) <= 0) continue;
    if (!isWonderBuilding(b)) continue;
    if (seen.has(b.typeId)) continue;

    seen.add(b.typeId);
    result.wonders.push(b.typeId);

    const def = CIV_BUILDING_BY_ID[b.typeId];
    const pts = Number(def?.wonderPoints ?? b.wonderPoints) || 0;
    result.wonderPoints += pts;

    switch (b.typeId) {
      case 'wonder_pyramids':
        result.foodGatherMult = 1.2;
        break;
      case 'wonder_colossus':
        result.goldGatherMult = 1.3;
        result.popCapBonus += 50;
        break;
      case 'wonder_colosseum':
        result.borderRadiusBonus += 3;
        result.enemyAttritionMult = 1.5;
        break;
      case 'wonder_versailles':
        result.researchCostMult = 0.75;
        result.supplyWagonHeal = true;
        break;
      case 'wonder_supercollider':
        result.researchSpeedMult = 2.0;
        break;
      default:
        break;
    }
  }

  return result;
}

/**
 * Advance World Wonder simulation by `dtSec` simulated seconds:
 *  - Syncs `faction.wonderPoints` for every faction.
 *  - Tracks `faction.wonderTimers.terracottaSec` for factions owning a completed
 *    `wonder_terracotta_army` and spawns a free era-appropriate infantry unit
 *    near the Wonder every 30 simulated seconds (within pop safety caps).
 *
 * @param {object} state
 * @param {number} [dtSec=0.05]
 * @returns {{ spawnedUnits: object[], wonderPointsByFaction: Record<string, number> }}
 */
export function tickCivWonders(state, dtSec = 0.05) {
  const out = { spawnedUnits: [], wonderPointsByFaction: {} };
  if (!state || typeof state !== 'object') return out;

  const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
  if (factions.length === 0) return out;

  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];

  // Pre-count alive units per faction for safety cap checks
  const aliveUnitsByFaction = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
    aliveUnitsByFaction.set(u.factionId, (aliveUnitsByFaction.get(u.factionId) || 0) + 1);
  }

  // Locate completed Terracotta Army buildings by faction
  const terracottaByFaction = new Map();
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || !b.completed || b.typeId !== 'wonder_terracotta_army') continue;
    if (b.hp !== undefined && (Number(b.hp) || 0) <= 0) continue;
    if (!terracottaByFaction.has(b.factionId)) {
      terracottaByFaction.set(b.factionId, b);
    }
  }

  const mapW = Number(state?.map?.width) || 0;
  const mapH = Number(state?.map?.height) || 0;

  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f || f.id == null) continue;

    const bonuses = getFactionWonderBonuses(state, f.id);
    f.wonderPoints = bonuses.wonderPoints;
    out.wonderPointsByFaction[String(f.id)] = bonuses.wonderPoints;

    for (let j = 0; j < buildings.length; j++) {
      const b = buildings[j];
      if (!b || b.factionId !== f.id || !b.completed || b.wonderChronicleLogged) continue;
      if (b.hp !== undefined && (Number(b.hp) || 0) <= 0) continue;
      if (!isWonderBuilding(b)) continue;
      b.wonderChronicleLogged = true;
      const wDef = CIV_BUILDING_BY_ID[b.typeId];
      const wName = wDef?.name || b.typeId;
      const fName = f.name || `Faction ${f.id}`;
      recordCivChronicle(state, 'wonder', `${fName} completed ${wName}!`, f.id);
    }

    const terracotta = terracottaByFaction.get(f.id);
    if (!terracotta || safeDt <= 0) continue;

    if (!f.wonderTimers || typeof f.wonderTimers !== 'object') {
      f.wonderTimers = { terracottaSec: 0 };
    }
    if (!Number.isFinite(f.wonderTimers.terracottaSec)) {
      f.wonderTimers.terracottaSec = 0;
    }

    f.wonderTimers.terracottaSec += safeDt;

    if (f.wonderTimers.terracottaSec >= TERRACOTTA_INTERVAL_SEC) {
      f.wonderTimers.terracottaSec -= TERRACOTTA_INTERVAL_SEC;
      // Prevent runaway burst if a huge dtSec was supplied
      if (f.wonderTimers.terracottaSec > TERRACOTTA_INTERVAL_SEC) {
        f.wonderTimers.terracottaSec = 0;
      }

      const aliveCount = aliveUnitsByFaction.get(f.id) || 0;
      const effectiveCap = Math.min(
        FACTION_UNIT_SAFETY_CAP,
        Math.max(40, (Number(f.popCap) || 40) + bonuses.popCapBonus + 20),
      );

      if (aliveCount < effectiveCap) {
        const def = CIV_BUILDING_BY_ID.wonder_terracotta_army;
        const fw = Number(def?.footprint?.w ?? terracotta.w) || 4;
        const fh = Number(def?.footprint?.h ?? terracotta.h) || 4;

        let spawnX = (Number(terracotta.x) || 0) + fw + 0.5;
        let spawnY = (Number(terracotta.y) || 0) + fh * 0.5;
        if (mapW > 2) spawnX = Math.max(1, Math.min(mapW - 2, spawnX));
        if (mapH > 2) spawnY = Math.max(1, Math.min(mapH - 2, spawnY));

        const mapTiles = state?.map?.tiles;
        if (Array.isArray(mapTiles) && mapW > 0 && mapH > 0) {
          const isLand = (tx, ty) => {
            if (tx < 1 || ty < 1 || tx >= mapW - 1 || ty >= mapH - 1) return false;
            const tile = mapTiles[ty * mapW + tx];
            if (!tile) return true;
            const t = tile.terrain;
            return !tile.isWater && t !== 'water' && t !== 'deep_water' && t !== 'river' && t !== 'ocean' && t !== 'sea';
          };
          const bx = Math.round(spawnX);
          const by = Math.round(spawnY);
          if (!isLand(bx, by)) {
            let found = false;
            for (let r = 1; r <= 6 && !found; r++) {
              for (let dy = -r; dy <= r && !found; dy++) {
                for (let dx = -r; dx <= r && !found; dx++) {
                  if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
                  if (isLand(bx + dx, by + dy)) {
                    spawnX = bx + dx + 0.5;
                    spawnY = by + dy + 0.5;
                    found = true;
                  }
                }
              }
            }
          }
        }

        const unitType = resolveTerracottaInfantryType(f.eraIndex);
        const spawned = spawnCivUnit(state, {
          factionId: f.id,
          typeId: unitType,
          x: spawnX,
          y: spawnY,
        });

        if (spawned) {
          aliveUnitsByFaction.set(f.id, aliveCount + 1);
          out.spawnedUnits.push(spawned);
          pushFloatingEvent(state, {
            type: 'wonder_spawn',
            x: spawnX,
            y: spawnY,
            text: `Terracotta +1 ${unitType}`,
            color: '#f59e0b',
          });
        }
      }
    }
  }

  return out;
}
