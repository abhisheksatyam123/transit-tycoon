/**
 * Pure Civ+RTS rival AI macro, construction, research, training, Wonder building,
 * dynamic diplomacy, spy operations, amphibious naval raids, and land raiding module.
 *
 * Zero DOM, zero renderer/UI imports.
 */

import { CIV_UNIT_BY_ID, CIV_BUILDING_BY_ID } from '../../../config/civ/civUnits.js';
import {
  CIV_ERAS,
  CIV_ERA_BY_ID,
  CIV_TECHS,
  canResearchCivTech,
} from '../../../config/civ/civRtsEras.js';
import {
  initCivState,
  computeFactionPopStats,
  canAffordCost,
  spendCost,
  placeCivBuilding,
  trainCivUnit,
  issueUnitOrder,
  startCivResearch,
  advanceCivEra,
  checkEraTechGate,
} from '../units/civUnits.js';
import {
  initCivDiplomacy,
  getDiplomacyState,
  areFactionsHostile,
  setCivDiplomaticStance,
  sendCivTribute,
  toggleTradePact,
  executeSpyAction,
} from './civDiplomacy.js';
import {
  TRANSPORT_MAX_PASSENGERS,
  BOARDING_RANGE,
  embarkUnitIntoTransport,
  disembarkTransport,
} from '../combat/civNaval.js';
import { isWonderAlreadyBuilt } from '../economy/civWonders.js';
import { launchSiloMissile, launchCarrierSortie } from '../combat/civAirMissile.js';
import {
  buildUnifiedSplineRoad,
  buildUnifiedSplineRail,
  buildUnifiedBridgeSegment,
  spawnUnifiedTransitVehicle,
  spawnUnifiedAirOrNavalCraft,
} from '../../transport/spline/civTransitBridge.js';
import { hasSplineBridgeAt } from '../../transport/spline/splineNet.js';

const AI_TICK_INTERVAL = 20;
const AI_DIPLOMACY_INTERVAL = 60;
const DIPLO_CHANGE_COOLDOWN_TICKS = 120;
const TARGET_RIVAL_VILLAGERS = 8;
const SILO_SURPLUS_GOLD = 200;
const SILO_SURPLUS_IRON = 130;
const MIN_RAID_SQUAD_SIZE = 4;
const WATER_TERRAINS = new Set(['water', 'deep_water', 'river', 'ocean', 'sea']);
const AI_TRANSIT_SPAWN_COOLDOWN_TICKS = 60;
const AI_BRIDGE_BUILD_COOLDOWN_TICKS = 180;
const AI_MAX_UNIFIED_CRAFTS = 2;
const AI_TRANSIT_SPAWN_COST = Object.freeze({ gold: 50, wood: 30 });
const AI_BRIDGE_BUILD_COST = Object.freeze({ wood: 60, stone: 80 });

/**
 * Preferred housing buildings ordered from highest-era to earliest fallback.
 */
const HOUSING_BUILD_PRIORITY = Object.freeze([
  'arcology',
  'brick_apartment',
  'timber_house',
  'mud_hut',
]);

/**
 * Global 1-per-match World Wonders rival AI may attempt to build when unlocked and affordable.
 */
const WONDER_BUILD_PRIORITY = Object.freeze([
  'wonder_pyramids',
  'wonder_colossus',
  'wonder_colosseum',
  'wonder_terracotta_army',
  'wonder_versailles',
  'wonder_supercollider',
]);

/**
 * Preferred military unit rosters per land military production building, ordered from
 * highest-tier to earliest-era fallback. Covers Wave 10–15 firearms, mounted, siege,
 * and AoE/RoN units.
 */
const BUILDING_UNIT_PRIORITY = Object.freeze({
  drone_hangar: Object.freeze([
    'singularity_mech',
    'autonomous_drone',
    'hover_cavalry',
    'rail_sniper',
  ]),
  siege_tank_factory: Object.freeze([
    'artillery',
    'battle_tank',
    'mechanized_infantry',
    'aa_gun',
    'armored_car',
    'bombard_cannon',
    'field_cannon',
  ]),
  gunsmith_armory: Object.freeze([
    'rail_sniper',
    'commando',
    'anti_tank_squad',
    'machine_gunner',
    'sniper',
    'flamethrower',
    'rifleman',
    'grenadier',
    'musketeer',
    'hand_cannoneer',
  ]),
  chariot_stable: Object.freeze([
    'mounted_rifleman',
    'dragoon',
    'paladin',
    'hussar',
    'knight',
    'cavalry',
    'war_elephant',
    'camel_archer',
    'camel_rider',
    'horse_archer',
    'war_chariot',
  ]),
  siege_workshop: Object.freeze([
    'bombard_cannon',
    'field_cannon',
    'trebuchet',
    'mangonel',
    'battering_ram',
  ]),
  castle: Object.freeze([
    'paladin',
    'champion',
    'war_elephant',
    'trebuchet',
  ]),
  archery_range: Object.freeze([
    'crossbowman',
    'skirmisher',
    'archer',
  ]),
  barracks: Object.freeze([
    'rail_sniper',
    'anti_tank_squad',
    'machine_gunner',
    'sniper',
    'rifleman',
    'grenadier',
    'musketeer',
    'hand_cannoneer',
    'champion',
    'crossbowman',
    'pikeman',
    'skirmisher',
    'archer',
    'spearman',
    'clubman',
  ]),
});

const HOUSING_TYPE_SET = new Set(HOUSING_BUILD_PRIORITY);
const RANGED_THREAT_TYPES = new Set(['archer', 'crossbowman', 'musketeer', 'rifleman']);
const SIEGE_THREAT_TYPES = new Set(['trebuchet', 'mangonel', 'battering_ram', 'bombard_cannon']);

const COUNTER_CAVALRY = Object.freeze(['pikeman', 'camel_rider', 'anti_tank_squad']);
const COUNTER_RANGED = Object.freeze(['skirmisher', 'knight', 'hussar']);
const COUNTER_SIEGE = Object.freeze(['knight', 'hussar', 'paladin']);

const SABOTAGE_PRIORITY_TYPES = new Set([
  'gunsmith_armory',
  'siege_tank_factory',
  'drone_hangar',
  'castle',
  'chariot_stable',
  'barracks',
  'siege_workshop',
  'archery_range',
  'research_hall',
  'civic_center',
]);

/**
 * Build canonical sorted pair key matching `civDiplomacy.js`.
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {string|null}
 */
function makeDiploPairKey(factionA, factionB) {
  if (factionA == null || factionB == null || factionA === factionB) return null;
  const a = String(factionA);
  const b = String(factionB);
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * Read bilateral diplomacy state and relationScore for two factions.
 * @param {object} state
 * @param {number|string} factionA
 * @param {number|string} factionB
 * @returns {{ state: string, relationScore: number, lastChangedTick: number }}
 */
function readBilateralRelation(state, factionA, factionB) {
  const key = makeDiploPairKey(factionA, factionB);
  const rec = key && state?.civDiplomacy ? state.civDiplomacy[key] : null;
  const diploState = rec?.state || getDiplomacyState(state, factionA, factionB);
  const defaultScore =
    diploState === 'war' ? -50 : diploState === 'peace' ? 35 : diploState === 'alliance' ? 75 : 0;
  return {
    state: diploState,
    relationScore: Number.isFinite(rec?.relationScore) ? rec.relationScore : defaultScore,
    lastChangedTick: Number.isFinite(rec?.lastChangedTick) ? rec.lastChangedTick : -DIPLO_CHANGE_COOLDOWN_TICKS,
  };
}

/**
 * Check whether an axis-aligned rectangle `(x, y, w, h)` overlaps any existing Civ building
 * (with a 1-tile spacing margin) or falls outside map bounds.
 * @param {object} state
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {boolean}
 */
function canPlaceAt(state, x, y, w, h) {
  const mapW = Number(state?.map?.width ?? state?.width) || 0;
  const mapH = Number(state?.map?.height ?? state?.height) || 0;
  if (mapW > 0 && mapH > 0) {
    if (x < 1 || y < 1 || x + w >= mapW - 1 || y + h >= mapH - 1) {
      return false;
    }
  }

  const buildings = state.civBuildings;
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    const bw = Number(b.w) || 1;
    const bh = Number(b.h) || 1;
    if (x < b.x + bw + 1 && x + w + 1 > b.x && y < b.y + bh + 1 && y + h + 1 > b.y) {
      return false;
    }
  }
  return true;
}

/**
 * Deterministically search a spiral ring around `(cx, cy)` for an open building footprint.
 * @param {object} state
 * @param {number} cx
 * @param {number} cy
 * @param {number} w
 * @param {number} h
 * @returns {{ x: number, y: number } | null}
 */
function findBuildSpotNear(state, cx, cy, w, h) {
  const originX = Math.round(cx);
  const originY = Math.round(cy);

  for (let radius = 4; radius <= 16; radius += 2) {
    const steps = 8;
    for (let s = 0; s < steps; s++) {
      const angle = (s * Math.PI * 2) / steps;
      const tx = Math.round(originX + Math.cos(angle) * radius);
      const ty = Math.round(originY + Math.sin(angle) * radius);
      if (canPlaceAt(state, tx, ty, w, h)) {
        return { x: tx, y: ty };
      }
    }
  }
  return null;
}

/**
 * Return true if a unit or building definition is unlocked for the given faction.
 * Checks `eraId`, `eraMin`/`eraIndex`, and `techReq`/`techRequired`/`requiresTech` defensively.
 * @param {object|null|undefined} def
 * @param {number} eraIndex
 * @param {Set<string>} unlockedSet
 * @returns {boolean}
 */
function isDefUnlocked(def, eraIndex, unlockedSet) {
  if (!def) return false;
  if (typeof def.eraId === 'string') {
    const era = CIV_ERA_BY_ID[def.eraId];
    if (era && era.index > eraIndex) return false;
  }
  const minEra = def.eraMin ?? def.eraIndex;
  if (typeof minEra === 'number' && Number.isFinite(minEra) && minEra > eraIndex) {
    return false;
  }
  const reqTech = def.techReq ?? def.techRequired ?? def.requiresTech ?? null;
  if (reqTech && !unlockedSet.has(reqTech)) return false;
  return true;
}

/**
 * Pick an idle villager belonging to `factionId`, or null if none are free.
 * Excludes non-villager civilian/support units (e.g. monk, general, trade_cart, supply_wagon).
 * @param {object[]} units
 * @param {number|string} factionId
 * @returns {object|null}
 */
function findIdleVillager(units, factionId) {
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (
      u &&
      u.factionId === factionId &&
      u.typeId === 'villager' &&
      u.action === 'idle' &&
      u.insideBuildingId == null &&
      u.embarkedIn == null
    ) {
      return u;
    }
  }
  return null;
}

/**
 * Attempt to purchase, place, and assign an idle villager to construct a building near capital.
 * Enforces global 1-per-match World Wonder uniqueness when `def.isWonder` is true.
 * @param {object} state
 * @param {object} faction
 * @param {string} typeId
 * @param {number} capX
 * @param {number} capY
 * @param {Set<string>} unlockedSet
 * @returns {object|null}
 */
function tryBuildNearCapital(state, faction, typeId, capX, capY, unlockedSet) {
  const def = CIV_BUILDING_BY_ID[typeId];
  if (!def) return null;
  if (def.isWonder && isWonderAlreadyBuilt(state, typeId)) return null;
  if (!isDefUnlocked(def, Number(faction.eraIndex) || 0, unlockedSet)) return null;
  if (!canAffordCost(faction.stockpile, def.cost)) return null;

  const w = Number(def.footprint?.w ?? def.w) || 2;
  const h = Number(def.footprint?.h ?? def.h) || 2;
  const spot = findBuildSpotNear(state, capX, capY, w, h);
  if (!spot) return null;

  if (!spendCost(faction.stockpile, def.cost)) return null;
  const building = placeCivBuilding(state, {
    factionId: faction.id,
    typeId,
    x: spot.x,
    y: spot.y,
    completed: false,
  });

  const builder = findIdleVillager(state.civUnits, faction.id);
  if (builder) {
    issueUnitOrder(state, [builder.id], { type: 'build', buildingId: building.id });
  }

  return building;
}

/**
 * Evaluate bilateral relations and relative military strength for a rival AI faction,
 * offering/accepting peace or alliance when relations are warm, sending tribute when
 * severely outnumbered, or declaring war when relations deteriorate and army is ready.
 *
 * @param {object} state
 * @param {object} faction
 * @param {Map<string|number, number>} militaryCounts
 * @param {number} nowTick
 */
function evaluateRivalDiplomacy(state, faction, militaryCounts, nowTick) {
  initCivDiplomacy(state);
  const myMil = militaryCounts.get(faction.id) || 0;
  const locked = Boolean(state?.civRts?.lockedDiplomacy);

  for (let i = 0; i < state.civFactions.length; i++) {
    const other = state.civFactions[i];
    if (!other || other.id == null || other.id === faction.id) continue;

    const rel = readBilateralRelation(state, faction.id, other.id);
    if (rel.state === 'alliance') {
      const key = makeDiploPairKey(faction.id, other.id);
      const rec = key && state.civDiplomacy ? state.civDiplomacy[key] : null;
      if (rec && !rec.tradePact) {
        toggleTradePact(state, faction.id, other.id, true);
      }
    }
    if (locked) continue;
    if (nowTick - rel.lastChangedTick < DIPLO_CHANGE_COOLDOWN_TICKS) continue;

    const otherMil = militaryCounts.get(other.id) || 0;

    if (rel.relationScore >= 70 && rel.state !== 'alliance' && myMil >= otherMil * 0.5) {
      setCivDiplomaticStance(state, faction.id, other.id, 'ally');
      continue;
    }

    if (
      rel.relationScore >= 40 &&
      (rel.state === 'war' || rel.state === 'neutral') &&
      myMil >= otherMil * 0.6
    ) {
      setCivDiplomaticStance(state, faction.id, other.id, 'peace');
      continue;
    }

    if (rel.state === 'war' && otherMil > 0 && myMil < otherMil * 0.5) {
      const gold = Number(faction.stockpile?.gold) || 0;
      const food = Number(faction.stockpile?.food) || 0;
      if (gold >= 150) {
        sendCivTribute(state, faction.id, other.id, 'gold', 75);
        continue;
      }
      if (food >= 200) {
        sendCivTribute(state, faction.id, other.id, 'food', 100);
        continue;
      }
    }

    if (
      rel.relationScore <= -30 &&
      rel.state !== 'war' &&
      myMil >= MIN_RAID_SQUAD_SIZE &&
      myMil >= otherMil * 0.8
    ) {
      setCivDiplomaticStance(state, faction.id, other.id, 'war');
    }
  }
}

/**
 * Execute rival AI spy operations (`steal_tech` when behind in tech count, or `sabotage`
 * against an enemy military/production building) for any ready spy unit.
 *
 * @param {object} state
 * @param {object} faction
 * @param {number} nowTick
 */
function runRivalSpyOps(state, faction, nowTick) {
  const spies = [];
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (
      u &&
      u.factionId === faction.id &&
      (u.typeId === 'spy' || u.unitClass === 'spy') &&
      u.action !== 'dead' &&
      (Number(u.hp) || 0) > 0 &&
      u.embarkedIn == null
    ) {
      if (!Number.isFinite(u.spyCooldownUntilTick) || nowTick >= u.spyCooldownUntilTick) {
        spies.push(u);
      }
    }
  }
  if (spies.length === 0) return;

  const myTechCount = Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs.length : 0;
  const enemyFactions = [];
  for (let i = 0; i < state.civFactions.length; i++) {
    const other = state.civFactions[i];
    if (!other || other.id == null || other.id === faction.id) continue;
    if (areFactionsHostile(state, faction.id, other.id)) {
      enemyFactions.push(other);
    }
  }
  if (enemyFactions.length === 0) return;

  const enemyIds = new Set(enemyFactions.map((f) => f.id));

  for (let s = 0; s < spies.length; s++) {
    const spy = spies[s];
    let acted = false;

    // Prefer stealing tech from an enemy ahead in unlocked technologies.
    let bestTechTarget = null;
    let bestTechCount = myTechCount;
    for (let i = 0; i < enemyFactions.length; i++) {
      const ef = enemyFactions[i];
      const count = Array.isArray(ef.unlockedTechs) ? ef.unlockedTechs.length : 0;
      if (count > bestTechCount) {
        bestTechCount = count;
        bestTechTarget = ef;
      }
    }
    if (bestTechTarget) {
      const res = executeSpyAction(state, spy.id, 'steal_tech', bestTechTarget.id);
      if (res.ok) acted = true;
    }

    // Otherwise sabotage an active enemy military or production building.
    if (!acted) {
      let targetBuilding = null;
      for (let i = 0; i < state.civBuildings.length; i++) {
        const b = state.civBuildings[i];
        if (!b || !enemyIds.has(b.factionId) || (Number(b.hp) || 0) <= 0) continue;
        if (Number.isFinite(b.sabotagedUntilTick) && nowTick < b.sabotagedUntilTick) continue;
        if (SABOTAGE_PRIORITY_TYPES.has(b.typeId)) {
          targetBuilding = b;
          break;
        }
        if (!targetBuilding) targetBuilding = b;
      }
      if (targetBuilding) {
        executeSpyAction(state, spy.id, 'sabotage', targetBuilding.id);
      }
    }
  }
}

/**
 * Locate the nearest water tile to `(cx, cy)` on `state.map` for coastal transport
 * approach, or fall back to `(cx, cy)` if the state has no tile grid.
 * @param {object} state
 * @param {number} cx
 * @param {number} cy
 * @returns {{ x: number, y: number }}
 */
function findCoastalApproachPoint(state, cx, cy) {
  const grid = state?.map || state?.grid;
  const rx = Math.round(Number.isFinite(cx) ? cx : 0);
  const ry = Math.round(Number.isFinite(cy) ? cy : 0);
  if (!grid || !Number.isInteger(grid.width) || !Number.isInteger(grid.height) || !Array.isArray(grid.tiles)) {
    return { x: cx, y: cy };
  }

  let best = null;
  let bestDistSq = Infinity;
  for (let r = 1; r <= 14; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = rx + dx;
        const ty = ry + dy;
        if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) continue;
        const tile = grid.tiles[ty * grid.width + tx];
        if (!tile) continue;
        const isWater = Boolean(tile.isWater) || (typeof tile.terrain === 'string' && WATER_TERRAINS.has(tile.terrain));
        if (!isWater) continue;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = { x: tx, y: ty };
        }
      }
    }
    if (best) return best;
  }
  return { x: cx, y: cy };
}

/**
 * Coordinate amphibious naval raids using `transport_ship` units: embark nearby idle
 * land military units, sail to an enemy coastal target, disembark, and attack-move.
 *
 * @param {object} state
 * @param {object} faction
 * @param {object|null} raidTargetBuilding
 */
function runRivalAmphibiousRaids(state, faction, raidTargetBuilding) {
  if (!raidTargetBuilding) return;

  const transports = [];
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (
      u &&
      u.factionId === faction.id &&
      u.typeId === 'transport_ship' &&
      u.action !== 'dead' &&
      (Number(u.hp) || 0) > 0
    ) {
      transports.push(u);
    }
  }
  if (transports.length === 0) return;

  const enemyX = (Number(raidTargetBuilding.x) || 0) + (Number(raidTargetBuilding.w) || 3) * 0.5;
  const enemyY = (Number(raidTargetBuilding.y) || 0) + (Number(raidTargetBuilding.h) || 3) * 0.5;
  const coastSpot = findCoastalApproachPoint(state, enemyX, enemyY);

  for (let tIdx = 0; tIdx < transports.length; tIdx++) {
    const transport = transports[tIdx];
    const passengers = Array.isArray(transport.passengers) ? transport.passengers : [];

    // 1. Disembark if carrying passengers and arrived near the coastal target.
    if (passengers.length > 0) {
      const destX = Number.isFinite(transport.raidDestX) ? transport.raidDestX : coastSpot.x;
      const destY = Number.isFinite(transport.raidDestY) ? transport.raidDestY : coastSpot.y;
      const distToDest = Math.hypot(destX - transport.x, destY - transport.y);

      if (distToDest <= BOARDING_RANGE + 2) {
        const res = disembarkTransport(state, transport.id, enemyX, enemyY);
        if (res.ok && Array.isArray(res.disembarkedIds) && res.disembarkedIds.length > 0) {
          issueUnitOrder(state, res.disembarkedIds, {
            type: 'attack_move',
            x: enemyX,
            y: enemyY,
          });
          transport.raidDestX = null;
          transport.raidDestY = null;
        }
        continue;
      }

      if (transport.action === 'idle') {
        issueUnitOrder(state, [transport.id], { type: 'move', x: destX, y: destY });
      }
      continue;
    }

    // 2. Empty transport: embark nearby idle land military attackers.
    let boardedCount = passengers.length;
    const stagingOrders = [];
    for (let i = 0; i < state.civUnits.length; i++) {
      if (boardedCount >= TRANSPORT_MAX_PASSENGERS) break;
      const u = state.civUnits[i];
      if (
        !u ||
        u.factionId !== faction.id ||
        u.role === 'civilian' ||
        u.role === 'naval' ||
        u.role === 'air_ai' ||
        u.action !== 'idle' ||
        u.insideBuildingId != null ||
        u.embarkedIn != null
      ) {
        continue;
      }
      const dist = Math.hypot(u.x - transport.x, u.y - transport.y);
      if (dist <= BOARDING_RANGE) {
        const embarked = embarkUnitIntoTransport(state, u.id, transport.id);
        if (embarked.ok) boardedCount = embarked.passengerCount ?? boardedCount + 1;
      } else if (dist <= 14 && stagingOrders.length < TRANSPORT_MAX_PASSENGERS) {
        stagingOrders.push(u.id);
      }
    }

    if (boardedCount > 0 && (boardedCount >= MIN_RAID_SQUAD_SIZE || stagingOrders.length === 0)) {
      transport.raidDestX = coastSpot.x;
      transport.raidDestY = coastSpot.y;
      issueUnitOrder(state, [transport.id], {
        type: 'move',
        x: coastSpot.x,
        y: coastSpot.y,
      });
    } else if (stagingOrders.length > 0) {
      issueUnitOrder(state, stagingOrders, {
        type: 'move',
        x: transport.x,
        y: transport.y,
      });
    }
  }
}

/**
 * Fire strategic missiles from completed, off-cooldown `missile_silo` buildings when the
 * rival faction is at war and holds surplus gold (>= 200) and iron (>= 130).
 * Prioritizes hostile Wonders, then Civic Centers, then Missile Silos.
 *
 * @param {object} state
 * @param {object} faction
 * @param {object[]} factionBuildings
 * @param {number} nowTick
 */
function runRivalSiloStrikes(state, faction, factionBuildings, nowTick) {
  const readySilos = [];
  for (let i = 0; i < factionBuildings.length; i++) {
    const b = factionBuildings[i];
    if (!b || !b.completed || b.typeId !== 'missile_silo' || (Number(b.hp) || 0) <= 0) continue;
    const readyTick = Number(b.missileCooldownUntilTick) || 0;
    if (nowTick >= readyTick) readySilos.push(b);
  }
  if (readySilos.length === 0) return;

  let bestTarget = null;
  let bestPriority = 0;
  for (let i = 0; i < state.civBuildings.length; i++) {
    const b = state.civBuildings[i];
    if (!b || (Number(b.hp) || 0) <= 0 || b.factionId === faction.id) continue;
    if (!areFactionsHostile(state, faction.id, b.factionId)) continue;

    const bDef = CIV_BUILDING_BY_ID[b.typeId];
    const isWonder = Boolean(b.isWonder || bDef?.isWonder || b.typeId?.startsWith('wonder_'));
    const priority = isWonder
      ? 4
      : b.typeId === 'civic_center'
        ? 3
        : b.typeId === 'missile_silo'
          ? 2
          : 1;
    if (priority > bestPriority) {
      bestPriority = priority;
      bestTarget = b;
      if (priority === 4) break;
    }
  }
  if (!bestTarget) return;

  const targetX = (Number(bestTarget.x) || 0) + (Number(bestTarget.w) || 2) * 0.5;
  const targetY = (Number(bestTarget.y) || 0) + (Number(bestTarget.h) || 2) * 0.5;

  for (let i = 0; i < readySilos.length; i++) {
    const gold = Number(faction.stockpile?.gold) || 0;
    const iron = Number(faction.stockpile?.iron) || 0;
    if (gold < SILO_SURPLUS_GOLD || iron < SILO_SURPLUS_IRON) break;
    launchSiloMissile(state, readySilos[i].id, targetX, targetY);
  }
}

/**
 * Launch air sorties from alive, off-cooldown `aircraft_carrier` units when the rival
 * faction is at war, targeting the nearest hostile unit or building.
 *
 * @param {object} state
 * @param {object} faction
 * @param {number} nowTick
 */
function runRivalCarrierSorties(state, faction, nowTick) {
  const readyCarriers = [];
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (
      u &&
      u.factionId === faction.id &&
      u.typeId === 'aircraft_carrier' &&
      u.action !== 'dead' &&
      (Number(u.hp) || 0) > 0
    ) {
      const readyTick = Number(u.sortieCooldownUntilTick) || 0;
      if (nowTick >= readyTick) readyCarriers.push(u);
    }
  }
  if (readyCarriers.length === 0) return;

  for (let c = 0; c < readyCarriers.length; c++) {
    const carrier = readyCarriers[c];
    let bestX = null;
    let bestY = null;
    let bestDistSq = Infinity;

    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0 || u.factionId === faction.id) continue;
      if (!areFactionsHostile(state, faction.id, u.factionId)) continue;
      const dx = (Number(u.x) || 0) - (Number(carrier.x) || 0);
      const dy = (Number(u.y) || 0) - (Number(carrier.y) || 0);
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = Number(u.x) || 0;
        bestY = Number(u.y) || 0;
      }
    }

    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || (Number(b.hp) || 0) <= 0 || b.factionId === faction.id) continue;
      if (!areFactionsHostile(state, faction.id, b.factionId)) continue;
      const bx = (Number(b.x) || 0) + (Number(b.w) || 2) * 0.5;
      const by = (Number(b.y) || 0) + (Number(b.h) || 2) * 0.5;
      const dx = bx - (Number(carrier.x) || 0);
      const dy = by - (Number(carrier.y) || 0);
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = bx;
        bestY = by;
      }
    }

    if (bestX !== null && bestY !== null) {
      launchCarrierSortie(state, carrier.id, bestX, bestY);
    }
  }
}

/**
 * Analyze hostile alive military unit composition (`cavalry`, `ranged`, `siege`) and
 * select the best unlocked, affordable AoE counter unit from `availableUnitTypes`.
 * Returns `null` when no counter threshold is met or no matching counter is ready.
 *
 * @param {object} state
 * @param {object} faction
 * @param {string[]} availableUnitTypes
 * @returns {string|null}
 */
export function pickCounterUnitType(state, faction, availableUnitTypes) {
  if (!state || !faction || !Array.isArray(availableUnitTypes) || availableUnitTypes.length === 0) {
    return null;
  }

  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  let totalHostile = 0;
  let cavalryCount = 0;
  let rangedCount = 0;
  let siegeCount = 0;

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0 || u.factionId === faction.id) continue;
    if (u.role === 'civilian') continue;
    if (!areFactionsHostile(state, faction.id, u.factionId)) continue;

    const uDef = CIV_UNIT_BY_ID[u.typeId];
    const role = u.role || uDef?.role;
    const isSiege = SIEGE_THREAT_TYPES.has(u.typeId) || role === 'siege';
    const isMounted = Boolean(uDef?.mounted || role === 'cavalry') && !isSiege;
    const isRanged = RANGED_THREAT_TYPES.has(u.typeId) || role === 'ranged';

    totalHostile++;
    if (isMounted) cavalryCount++;
    if (isRanged) rangedCount++;
    if (isSiege) siegeCount++;
  }

  if (totalHostile === 0) return null;

  const cavRatio = cavalryCount / totalHostile;
  const rangedRatio = rangedCount / totalHostile;
  const siegeRatio = siegeCount / totalHostile;

  const triggered = [];
  if (cavRatio >= 0.30) triggered.push({ ratio: cavRatio, counters: COUNTER_CAVALRY });
  if (rangedRatio >= 0.35) triggered.push({ ratio: rangedRatio, counters: COUNTER_RANGED });
  if (siegeRatio >= 0.20) triggered.push({ ratio: siegeRatio, counters: COUNTER_SIEGE });
  if (triggered.length === 0) return null;

  triggered.sort((a, b) => b.ratio - a.ratio);

  const eraIndex = Number(faction.eraIndex) || 0;
  const unlockedSet = new Set(Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : []);
  const availableSet = new Set(availableUnitTypes);

  for (let t = 0; t < triggered.length; t++) {
    const { counters } = triggered[t];
    for (let c = 0; c < counters.length; c++) {
      const unitTypeId = counters[c];
      if (!availableSet.has(unitTypeId)) continue;
      const uDef = CIV_UNIT_BY_ID[unitTypeId];
      if (!uDef || !isDefUnlocked(uDef, eraIndex, unlockedSet)) continue;
      if (!canAffordCost(faction.stockpile, uDef.cost)) continue;
      return unitTypeId;
    }
  }

  return null;
}

/**
 * Advance rival (non-player) Civ+RTS AI decision-making: dynamic diplomacy, spy
 * operations, housing expansion, military production buildings, World Wonders
 * (respecting global uniqueness), technology research, era advancement, unit
 * training, amphibious naval raids, and land raids.
 * Runs every 20 simulation ticks.
 *
 * @param {object} state
 */
/**
 * Era-gated unified transit/trade craft spawning and water-crossing spline bridge construction.
 */
function runRivalUnifiedTransitAndBridge(
  state,
  faction,
  factionBuildings,
  capX,
  capY,
  raidTargetBuilding,
  nowTick,
) {
  const eraIndex = Number(faction.eraIndex) || 0;

  // A. Unified Transit / Air / Naval Craft Spawning
  if (nowTick >= (Number(faction._aiTransitCooldownUntilTick) || 0)) {
    let activeCount = 0;
    const vehicles = state.splineNet?.vehicles;
    if (Array.isArray(vehicles)) {
      for (let i = 0; i < vehicles.length; i++) {
        if (vehicles[i] && vehicles[i].factionId === faction.id) activeCount++;
      }
    }
    const crafts = state.civRts?.unifiedCrafts;
    if (Array.isArray(crafts)) {
      for (let i = 0; i < crafts.length; i++) {
        if (crafts[i] && crafts[i].factionId === faction.id) activeCount++;
      }
    }

    if (activeCount < AI_MAX_UNIFIED_CRAFTS && canAffordCost(faction.stockpile, AI_TRANSIT_SPAWN_COST)) {
      let hasAirfield = false;
      let hasShipyard = false;
      let hasTrainStation = false;
      let hasBusDepot = false;
      let hasMarket = false;

      for (let i = 0; i < factionBuildings.length; i++) {
        const b = factionBuildings[i];
        if (!b || !b.completed) continue;
        if (b.typeId === 'military_airfield') hasAirfield = true;
        else if (b.typeId === 'shipyard') hasShipyard = true;
        else if (b.typeId === 'train_station') hasTrainStation = true;
        else if (b.typeId === 'bus_depot') hasBusDepot = true;
        else if (b.typeId === 'market') hasMarket = true;
      }

      let candidate = null;
      if (hasAirfield && eraIndex >= 6) {
        candidate = { kind: 'craft', type: 'cargo_plane' };
      } else if (hasShipyard && eraIndex >= 2) {
        candidate = { kind: 'craft', type: 'cargo_ship' };
      } else if (hasTrainStation && eraIndex >= 3) {
        candidate = { kind: 'vehicle', type: 'train', splineKind: 'rail' };
      } else if (hasBusDepot && eraIndex >= 3) {
        candidate = { kind: 'vehicle', type: 'bus', splineKind: 'road' };
      } else if (hasMarket && eraIndex >= 1) {
        candidate = { kind: 'vehicle', type: 'truck', splineKind: 'road' };
      }

      if (candidate) {
        let spawned = null;
        if (candidate.kind === 'craft') {
          spawned = spawnUnifiedAirOrNavalCraft(state, candidate.type, faction.id);
        } else {
          const segments = state.splineNet?.segments;
          const hasMatchingSegment =
            Array.isArray(segments) &&
            segments.some(
              (s) => s && (s.kind || 'road') === candidate.splineKind && s.factionId === faction.id,
            );
          if (!hasMatchingSegment) {
            const w = Number(state.map?.width || state.grid?.width) || 64;
            const h = Number(state.map?.height || state.grid?.height) || 64;
            const x1 = Math.max(2, Math.min(w - 3, Math.round(capX) - 4));
            const x2 = Math.max(2, Math.min(w - 3, Math.round(capX) + 4));
            const y1 = Math.max(2, Math.min(h - 3, Math.round(capY)));
            if (x2 - x1 >= 2) {
              if (candidate.splineKind === 'rail') {
                buildUnifiedSplineRail(state, [{ x: x1, y: y1 }, { x: x2, y: y1 }], { factionId: faction.id });
              } else {
                buildUnifiedSplineRoad(state, [{ x: x1, y: y1 }, { x: x2, y: y1 }], { factionId: faction.id });
              }
            }
          }
          spawned = spawnUnifiedTransitVehicle(state, {
            vehicleType: candidate.type,
            factionId: faction.id,
          });
        }

        if (spawned) {
          spendCost(faction.stockpile, AI_TRANSIT_SPAWN_COST);
          faction._aiTransitCooldownUntilTick = nowTick + AI_TRANSIT_SPAWN_COOLDOWN_TICKS;
        }
      }
    }
  }

  // B. Water-Crossing Spline Bridge Building toward Raid Target
  if (
    raidTargetBuilding &&
    eraIndex >= 1 &&
    nowTick >= (Number(faction._aiBridgeCooldownUntilTick) || 0) &&
    canAffordCost(faction.stockpile, AI_BRIDGE_BUILD_COST) &&
    state.map &&
    Array.isArray(state.map.tiles)
  ) {
    const mapW = Number(state.map.width) || 64;
    const mapH = Number(state.map.height) || 64;
    const targetX = (Number(raidTargetBuilding.x) || 0) + (Number(raidTargetBuilding.w) || 3) * 0.5;
    const targetY = (Number(raidTargetBuilding.y) || 0) + (Number(raidTargetBuilding.h) || 3) * 0.5;
    const dx = targetX - capX;
    const dy = targetY - capY;
    const dist = Math.hypot(dx, dy);

    if (dist >= 4) {
      const steps = Math.max(8, Math.ceil(dist / 1.5));
      let waterFirst = null;
      let waterLast = null;

      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const sx = Math.max(0, Math.min(mapW - 1, Math.round(capX + dx * t)));
        const sy = Math.max(0, Math.min(mapH - 1, Math.round(capY + dy * t)));
        const tile = state.map.tiles[sy * mapW + sx];
        const isWater = Boolean(tile && (tile.isWater || WATER_TERRAINS.has(tile.terrain)));
        if (isWater) {
          if (!waterFirst) waterFirst = { x: sx, y: sy, t };
          waterLast = { x: sx, y: sy, t };
        } else if (waterFirst) {
          break;
        }
      }

      if (waterFirst && waterLast) {
        const midX = (waterFirst.x + waterLast.x) * 0.5;
        const midY = (waterFirst.y + waterLast.y) * 0.5;
        if (!hasSplineBridgeAt(state, midX, midY, 3.5)) {
          const ux = dx / dist;
          const uy = dy / dist;
          const start = {
            x: Math.max(1, Math.min(mapW - 2, Math.round(waterFirst.x - ux * 1.5))),
            y: Math.max(1, Math.min(mapH - 2, Math.round(waterFirst.y - uy * 1.5))),
          };
          const end = {
            x: Math.max(1, Math.min(mapW - 2, Math.round(waterLast.x + ux * 1.5))),
            y: Math.max(1, Math.min(mapH - 2, Math.round(waterLast.y + uy * 1.5))),
          };
          if (Math.hypot(end.x - start.x, end.y - start.y) >= 2) {
            const bridgeRes = buildUnifiedBridgeSegment(state, start, end, { kind: 'road', factionId: faction.id });
            if (bridgeRes?.ok) {
              spendCost(faction.stockpile, AI_BRIDGE_BUILD_COST);
              faction._aiBridgeCooldownUntilTick = nowTick + AI_BRIDGE_BUILD_COOLDOWN_TICKS;
            }
          }
        }
      }
    }
  }
}

export function tickCivRivalAi(state) {
  if (!state || typeof state !== 'object') return;
  const nowTick = Number(state.tick) || 0;
  if (nowTick % AI_TICK_INTERVAL !== 0) return;

  // No rival faction (fresh Stone Age start): nothing for the rival AI to drive.
  // Mass-war / skirmish presets spawn their own opposing faction, after which this runs again.
  if (!Array.isArray(state.civFactions) || !state.civFactions.some((f) => f && !f.isPlayer)) return;

  initCivState(state);

  // Pre-compute military and total alive unit counts per faction.
  const militaryCounts = new Map();
  const aliveUnitCounts = new Map();
  for (let i = 0; i < state.civUnits.length; i++) {
    const u = state.civUnits[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
    aliveUnitCounts.set(u.factionId, (aliveUnitCounts.get(u.factionId) || 0) + 1);
    if (u.role !== 'civilian') {
      militaryCounts.set(u.factionId, (militaryCounts.get(u.factionId) || 0) + 1);
    }
  }

  for (let fi = 0; fi < state.civFactions.length; fi++) {
    const faction = state.civFactions[fi];
    if (!faction || faction.isPlayer) continue;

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

    const eraIndex = Number(faction.eraIndex) || 0;
    const unlockedSet = new Set(Array.isArray(faction.unlockedTechs) ? faction.unlockedTechs : []);

    const factionBuildings = [];
    let civicCenter = null;
    let hasHousingUnderConstruction = false;
    let hasWonderUnderConstruction = false;
    let hasBarracks = false;
    let hasArcheryRange = false;
    let hasChariotStable = false;
    let hasSiegeWorkshop = false;
    let hasGunsmithArmory = false;
    let hasCastle = false;
    let hasSiegeFactory = false;
    let hasDroneHangar = false;
    let hasResearchHall = false;
    let hasMarket = false;
    let hasShipyard = false;
    let hasMilitaryAirfield = false;
    let hasAirDefenseTurret = false;
    let hasMissileSilo = false;
    let hasSingularityCoreSite = false;
    let queuedVillagers = 0;

    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (!b || b.factionId !== faction.id || (Number(b.hp) || 0) <= 0) continue;
      factionBuildings.push(b);

      const bDef = CIV_BUILDING_BY_ID[b.typeId];
      if (b.typeId === 'civic_center' && !civicCenter) civicCenter = b;
      if (HOUSING_TYPE_SET.has(b.typeId) && !b.completed) hasHousingUnderConstruction = true;
      if ((b.isWonder || bDef?.isWonder) && !b.completed) hasWonderUnderConstruction = true;
      if (b.typeId === 'barracks') hasBarracks = true;
      if (b.typeId === 'archery_range') hasArcheryRange = true;
      if (b.typeId === 'chariot_stable') hasChariotStable = true;
      if (b.typeId === 'siege_workshop') hasSiegeWorkshop = true;
      if (b.typeId === 'gunsmith_armory') hasGunsmithArmory = true;
      if (b.typeId === 'castle') hasCastle = true;
      if (b.typeId === 'siege_tank_factory') hasSiegeFactory = true;
      if (b.typeId === 'drone_hangar') hasDroneHangar = true;
      if (b.typeId === 'research_hall') hasResearchHall = true;
      if (b.typeId === 'market') hasMarket = true;
      if (b.typeId === 'shipyard') hasShipyard = true;
      if (b.typeId === 'military_airfield') hasMilitaryAirfield = true;
      if (b.typeId === 'air_defense_turret') hasAirDefenseTurret = true;
      if (b.typeId === 'missile_silo') hasMissileSilo = true;
      if (b.typeId === 'singularity_core_site') hasSingularityCoreSite = true;

      if (Array.isArray(b.trainQueue)) {
        for (let q = 0; q < b.trainQueue.length; q++) {
          if (b.trainQueue[q]?.typeId === 'villager') queuedVillagers++;
        }
      }
    }

    const aliveFactionUnits = aliveUnitCounts.get(faction.id) || 0;
    if (factionBuildings.length === 0 && aliveFactionUnits === 0) {
      continue;
    }

    // 0. Dynamic Diplomacy (every 60 ticks, only for alive factions).
    if (nowTick % AI_DIPLOMACY_INTERVAL === 0) {
      evaluateRivalDiplomacy(state, faction, militaryCounts, nowTick);
    }

    const capX = Number.isFinite(faction.capitalX)
      ? faction.capitalX
      : civicCenter
        ? civicCenter.x
        : 20;
    const capY = Number.isFinite(faction.capitalY)
      ? faction.capitalY
      : civicCenter
        ? civicCenter.y
        : 20;

    // Assign idle villagers to any uncompleted faction buildings.
    for (let i = 0; i < factionBuildings.length; i++) {
      const b = factionBuildings[i];
      if (b.completed) continue;
      const builder = findIdleVillager(state.civUnits, faction.id);
      if (!builder) break;
      issueUnitOrder(state, [builder.id], { type: 'build', buildingId: b.id });
    }

    // 1. Housing expansion when near popCap (picks highest unlocked era housing).
    const popStats = computeFactionPopStats(state, faction.id);
    if (popStats.population >= popStats.popCap - 2 && !hasHousingUnderConstruction) {
      for (let h = 0; h < HOUSING_BUILD_PRIORITY.length; h++) {
        const houseType = HOUSING_BUILD_PRIORITY[h];
        if (tryBuildNearCapital(state, faction, houseType, capX, capY, unlockedSet)) {
          break;
        }
      }
    }

    // 2. Era-progressive military infrastructure (including Wave 10–15 firearms, mounted, siege & AoE/RoN buildings).
    if (!hasBarracks) {
      tryBuildNearCapital(state, faction, 'barracks', capX, capY, unlockedSet);
    }
    if (eraIndex >= 1 && !hasArcheryRange) {
      tryBuildNearCapital(state, faction, 'archery_range', capX, capY, unlockedSet);
    }
    if (eraIndex >= 1 && !hasChariotStable) {
      tryBuildNearCapital(state, faction, 'chariot_stable', capX, capY, unlockedSet);
    }
    if (eraIndex >= 2 && !hasSiegeWorkshop) {
      tryBuildNearCapital(state, faction, 'siege_workshop', capX, capY, unlockedSet);
    }
    if (eraIndex >= 4 && !hasGunsmithArmory) {
      tryBuildNearCapital(state, faction, 'gunsmith_armory', capX, capY, unlockedSet);
    }
    if (eraIndex >= 3 && !hasCastle) {
      tryBuildNearCapital(state, faction, 'castle', capX, capY, unlockedSet);
    }
    if (eraIndex >= 5 && !hasSiegeFactory) {
      tryBuildNearCapital(state, faction, 'siege_tank_factory', capX, capY, unlockedSet);
    }
    if (eraIndex >= 1 && !hasResearchHall) {
      tryBuildNearCapital(state, faction, 'research_hall', capX, capY, unlockedSet);
    }
    if (eraIndex >= 1 && !hasMarket) {
      tryBuildNearCapital(state, faction, 'market', capX, capY, unlockedSet);
    }
    if (eraIndex >= 1 && !hasShipyard) {
      tryBuildNearCapital(state, faction, 'shipyard', capX, capY, unlockedSet);
    }
    if (eraIndex >= 6 && !hasMilitaryAirfield) {
      tryBuildNearCapital(state, faction, 'military_airfield', capX, capY, unlockedSet);
    }
    if (eraIndex >= 6 && !hasAirDefenseTurret) {
      tryBuildNearCapital(state, faction, 'air_defense_turret', capX, capY, unlockedSet);
    }
    if (eraIndex >= 6 && !hasMissileSilo) {
      tryBuildNearCapital(state, faction, 'missile_silo', capX, capY, unlockedSet);
    }
    if (eraIndex >= 7 && !hasDroneHangar) {
      tryBuildNearCapital(state, faction, 'drone_hangar', capX, capY, unlockedSet);
    }
    if (eraIndex >= 7 && !hasSingularityCoreSite) {
      tryBuildNearCapital(state, faction, 'singularity_core_site', capX, capY, unlockedSet);
    }

    // 2b. Opportunistic World Wonder construction (strictly respects global 1-per-match uniqueness).
    if (eraIndex >= 1 && !hasWonderUnderConstruction) {
      for (let w = 0; w < WONDER_BUILD_PRIORITY.length; w++) {
        const wonderId = WONDER_BUILD_PRIORITY[w];
        if (isWonderAlreadyBuilt(state, wonderId)) continue;
        if (tryBuildNearCapital(state, faction, wonderId, capX, capY, unlockedSet)) {
          break;
        }
      }
    }

    // 3. Research & Era advancement.
    if (!faction.activeResearch) {
      for (let t = 0; t < CIV_TECHS.length; t++) {
        const tech = CIV_TECHS[t];
        if (!tech || !canResearchCivTech(tech.id, unlockedSet, eraIndex)) continue;
        if (!canAffordCost(faction.stockpile, tech.cost)) continue;
        const res = startCivResearch(state, faction.id, tech.id);
        if (res.ok) break;
      }
    }

    const nextEra = CIV_ERAS[eraIndex + 1] ?? null;
    if (
      nextEra &&
      checkEraTechGate(faction, nextEra).ok &&
      canAffordCost(faction.stockpile, nextEra.advanceCost)
    ) {
      advanceCivEra(state, faction.id);
    }

    // 4. Train villagers up to 8 at Civic Center.
    if (
      civicCenter &&
      civicCenter.completed &&
      popStats.civilianCount + queuedVillagers < TARGET_RIVAL_VILLAGERS &&
      (!Array.isArray(civicCenter.trainQueue) || civicCenter.trainQueue.length < 2)
    ) {
      trainCivUnit(state, civicCenter.id, 'villager');
    }

    // 5. Train scholars (cap 2) at completed research_hall, plus era-appropriate military units (and 1 spy when unlocked).
    let spyCount = 0;
    let scholarCount = 0;
    for (let i = 0; i < state.civUnits.length; i++) {
      const u = state.civUnits[i];
      if (!u || u.factionId !== faction.id || u.action === 'dead') continue;
      if (u.typeId === 'spy') spyCount++;
      else if (u.typeId === 'scholar') scholarCount++;
    }
    if (scholarCount < 2) {
      const scholarDef = CIV_UNIT_BY_ID.scholar;
      if (scholarDef && isDefUnlocked(scholarDef, eraIndex, unlockedSet) && canAffordCost(faction.stockpile, scholarDef.cost)) {
        for (let i = 0; i < factionBuildings.length; i++) {
          const b = factionBuildings[i];
          if (!b || !b.completed || b.typeId !== 'research_hall') continue;
          if (Array.isArray(b.trainQueue) && b.trainQueue.length >= 2) continue;
          const res = trainCivUnit(state, b.id, 'scholar');
          if (res.ok) {
            scholarCount++;
            break;
          }
        }
      }
    }

    for (let i = 0; i < factionBuildings.length; i++) {
      const b = factionBuildings[i];
      if (!b.completed) continue;
      const roster = BUILDING_UNIT_PRIORITY[b.typeId];
      if (!roster) continue;
      if (Array.isArray(b.trainQueue) && b.trainQueue.length >= 2) continue;

      const bDef = CIV_BUILDING_BY_ID[b.typeId];
      const allowedUnits = Array.isArray(bDef?.trainsUnits) ? bDef.trainsUnits : null;

      if (b.typeId === 'castle' && spyCount === 0) {
        const spyDef = CIV_UNIT_BY_ID.spy;
        if (
          spyDef &&
          (!allowedUnits || allowedUnits.includes('spy')) &&
          isDefUnlocked(spyDef, eraIndex, unlockedSet) &&
          canAffordCost(faction.stockpile, spyDef.cost)
        ) {
          const trainedSpy = trainCivUnit(state, b.id, 'spy');
          if (trainedSpy.ok) {
            spyCount++;
            continue;
          }
        }
      }

      const availableForBuilding = allowedUnits
        ? roster.filter((id) => allowedUnits.includes(id))
        : roster;
      const counterUnitId = pickCounterUnitType(state, faction, availableForBuilding);
      if (counterUnitId) {
        const trainedCounter = trainCivUnit(state, b.id, counterUnitId);
        if (trainedCounter.ok) continue;
      }

      for (let r = 0; r < roster.length; r++) {
        const unitTypeId = roster[r];
        if (allowedUnits && !allowedUnits.includes(unitTypeId)) continue;
        const uDef = CIV_UNIT_BY_ID[unitTypeId];
        if (!uDef || !isDefUnlocked(uDef, eraIndex, unlockedSet)) continue;
        if (!canAffordCost(faction.stockpile, uDef.cost)) continue;
        const trained = trainCivUnit(state, b.id, unitTypeId);
        if (trained.ok) break;
      }
    }

    // 5b. Rival Spy Operations.
    runRivalSpyOps(state, faction, nowTick);

    // 6. Locate nearest hostile Civic Center for amphibious and land raids (respecting alliances).
    let raidTargetBuilding = null;
    let bestRaidDistSq = Infinity;
    for (let i = 0; i < state.civBuildings.length; i++) {
      const b = state.civBuildings[i];
      if (
        b &&
        b.typeId === 'civic_center' &&
        (Number(b.hp) || 0) > 0 &&
        b.factionId !== faction.id &&
        areFactionsHostile(state, faction.id, b.factionId)
      ) {
        const dx = (Number(b.x) || 0) - capX;
        const dy = (Number(b.y) || 0) - capY;
        const dSq = dx * dx + dy * dy;
        if (dSq < bestRaidDistSq) {
          bestRaidDistSq = dSq;
          raidTargetBuilding = b;
        }
      }
    }

    // 6a. Strategic Silo Strikes & Carrier Air Sorties.
    runRivalSiloStrikes(state, faction, factionBuildings, nowTick);
    runRivalCarrierSorties(state, faction, nowTick);

    // 6b. Unified Transit/Trade Craft Spawning & Water-Crossing Bridges.
    runRivalUnifiedTransitAndBridge(
      state,
      faction,
      factionBuildings,
      capX,
      capY,
      raidTargetBuilding,
      nowTick,
    );

    // 6c. Amphibious Naval Transport Raids.
    runRivalAmphibiousRaids(state, faction, raidTargetBuilding);

    // 6b. Dispatch land attack-move raid when >= 4 idle land/air military units are ready.
    if (raidTargetBuilding) {
      const idleMilitaryIds = [];
      for (let i = 0; i < state.civUnits.length; i++) {
        const u = state.civUnits[i];
        if (
          u &&
          u.factionId === faction.id &&
          u.role !== 'civilian' &&
          u.role !== 'naval' &&
          u.action === 'idle' &&
          u.insideBuildingId == null &&
          u.embarkedIn == null
        ) {
          idleMilitaryIds.push(u.id);
        }
      }

      if (idleMilitaryIds.length >= MIN_RAID_SQUAD_SIZE) {
        const targetX =
          (Number(raidTargetBuilding.x) || 0) + (Number(raidTargetBuilding.w) || 3) * 0.5;
        const targetY =
          (Number(raidTargetBuilding.y) || 0) + (Number(raidTargetBuilding.h) || 3) * 0.5;
        issueUnitOrder(state, idleMilitaryIds, {
          type: 'attack_move',
          x: targetX,
          y: targetY,
        });
      }
    }
  }
}
