/** Pure formatting and unit/faction predicates of the civ HUD. No DOM. */

import { CIV_ERAS, CIV_TECHS } from '../../../config/civ/civRtsEras.js';
import { CIV_UNIT_TYPES } from '../../../config/civ/civUnits.js';
import {
  BUILDING_BY_ID,
  FACTION_BADGE_META,
  FIREARMS_UNIT_IDS,
  MOUNTED_UNIT_IDS,
  PLAYER_FACTION_ID,
  RES_ICON_BY_ID,
  TECH_BY_ID,
  UNIT_BY_ID,
} from './data.js';

export function getFactionBadgeMeta(factionId, explicitColor = null) {
  const fid = Number(factionId) || 1;
  const base = FACTION_BADGE_META[fid] || { name: `Faction ${fid}`, badge: '🏳️', color: '#64748b' };
  return {
    name: base.name,
    badge: base.badge,
    color: explicitColor || base.color,
  };
}

export function formatVictoryDuration(ticks, durationSeconds) {
  const secs = Number.isFinite(durationSeconds)
    ? Math.max(0, Math.round(durationSeconds))
    : Math.max(0, Math.round((Number(ticks) || 0) / 20));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

export function isUnitDefMounted(uDef) {
  if (!uDef) return false;
  if (typeof uDef.mounted === 'boolean') return uDef.mounted;
  if (MOUNTED_UNIT_IDS.has(uDef.id)) return true;
  if (uDef.animProfile === 'mounted' || uDef.animProfile === 'chariot') return true;
  if (uDef.role === 'cavalry') return true;
  return false;
}

export function isUnitDefFirearms(uDef) {
  if (!uDef) return false;
  if (FIREARMS_UNIT_IDS.has(uDef.id)) return true;
  const cls = String(uDef.unitClass || '').toLowerCase();
  if (cls.includes('firearm') || cls.includes('sniper') || cls.includes('gun')) return true;
  if (uDef.projectileType === 'bullet' && uDef.role !== 'armor' && !uDef.isNaval && !uDef.isAir) return true;
  return false;
}

export function capitalize(str) {
  if (typeof str !== 'string' || !str) return '';
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/** Format a resource cost object compactly, e.g. "🪵60 🪨25". */
export function formatCostCompact(cost) {
  if (!cost || typeof cost !== 'object') return 'Free';
  const parts = [];
  for (const [resId, amt] of Object.entries(cost)) {
    const n = Number(amt);
    if (!Number.isFinite(n) || n <= 0) continue;
    const ic = RES_ICON_BY_ID[resId] || resId;
    parts.push(`${ic}${Math.round(n)}`);
  }
  return parts.length ? parts.join(' ') : 'Free';
}

/**
 * Map a building definition onto a campaign build-menu tab by its
 * category/role: housing -> Shelters, gathering/storage camps (economy
 * dropoffs) -> Forage & Hunt, military/defense -> Defense,
 * wonders/temples/monuments -> Ceremony, everything else (civic,
 * science and other production buildings) -> Workshops.
 */
export function campaignBuildCategoryFor(b) {
  if (!b) return 'workshops';
  const id = String(b.id || '');
  if (b.isWonder || b.category === 'wonder' || id.startsWith('wonder_') || b.triggersVictory) return 'ceremony';
  if (/(temple|monaster|shrine|altar|ceremon)/.test(id)) return 'ceremony';
  if (id === 'storage_pit') return 'shelters';
  // Bronze Age parity tiles: smithy/kiln are workshops (not forage camps),
  // the irrigation sluice is an economy drop-off like the granary/depot.
  if (id === 'bronze_smithy' || id === 'pottery_kiln') return 'workshops';
  if (id === 'irrigation_sluice') return 'forage';
  // Medieval Age parity tiles: the blacksmith is a workshop (not a forage
  // camp); the watermill is a food-processing drop-off like the irrigation
  // sluice. Manor House (housing), Stone Wall/Gatehouse/Watch Tower/
  // Barracks/Siege Workshop/Dock (defense/military), Granary/Storage Depot
  // (economy drop-offs) and Market (workshops) already map via category.
  if (id === 'blacksmith') return 'workshops';
  if (id === 'watermill') return 'forage';
  if (id === 'dock') return 'defense';
  if (b.category === 'housing') return 'shelters';
  if (b.category === 'defense' || b.category === 'military') return 'defense';
  if (b.category === 'economy' && id !== 'market') return 'forage';
  return 'workshops';
}

/** Check if a stockpile covers all entries in a cost map. */
export function canAfford(stockpile, cost) {
  if (!cost || typeof cost !== 'object') return true;
  if (!stockpile || typeof stockpile !== 'object') return false;
  for (const [resId, amt] of Object.entries(cost)) {
    const req = Number(amt) || 0;
    if (req > 0 && (Number(stockpile[resId]) || 0) < req) return false;
  }
  return true;
}

/** Format historical year (-8000 -> "8000 BCE", 1760 -> "1760 CE"). */
export function formatEraYear(year) {
  if (!Number.isFinite(year)) return '';
  return year < 0 ? `${Math.abs(year)} BCE` : `${year} CE`;
}

/** Format a human-readable live status string for a single selected unit. */
export function formatUnitAction(u) {
  if (!u) return 'Idle';
  const act = String(u.action || 'idle');
  if (u.targetDeerId != null) return 'Hunting Deer';
  switch (act) {
    case 'chop': return 'Chopping Wood';
    case 'mine': return 'Mining';
    case 'forage': return 'Foraging Food';
    case 'build': return 'Building';
    case 'haul': {
      const resLabel = u.carryType ? capitalize(String(u.carryType)) : 'Resources';
      return `Hauling ${resLabel}`;
    }
    case 'wait_transit': return 'Waiting at Bus Stop';
    case 'riding': {
      const vid = u.vehicleId ?? u.transit?.vehicleId;
      return vid != null ? `Riding Vehicle #${vid}` : 'Riding Vehicle';
    }
    case 'sleep': return 'Sleeping at Home';
    case 'attack': return 'Attacking';
    case 'walk': return 'Moving';
    case 'dead': return 'Fallen';
    default: return 'Idle';
  }
}

/** Check whether a unit is a military (non-civilian) unit. */
export function isMilitaryUnit(u) {
  if (!u) return false;
  const def = UNIT_BY_ID[u.typeId];
  const role = u.role || def?.role || '';
  return role !== 'civilian' && u.typeId !== 'villager';
}

/** Determine whether a unit is supplied or low on supply. */
export function isUnitLowSupply(u) {
  if (!u) return false;
  if (u.outOfSupply === true || u.supplied === false) return true;
  if (typeof u.supplyStatus === 'string' && u.supplyStatus.toLowerCase().includes('low')) return true;
  if (Number.isFinite(u.supply) && u.supply <= 0) return true;
  return false;
}

/** Find the best enemy target coordinates for Missile Silo or Aircraft Carrier strikes. */

/** Compute player population and pop cap from state without importing simulation internals. */
export function computePlayerPop(state, faction) {
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  const buildings = Array.isArray(state?.civBuildings) ? state.civBuildings : [];
  let pop = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.factionId !== PLAYER_FACTION_ID || u.action === 'dead') continue;
    const def = UNIT_BY_ID[u.typeId];
    pop += Number(def?.popCost) || 1;
  }

  let cap = 0;
  const eraIdx = Number(faction?.eraIndex) || 0;
  for (let i = 0; i <= eraIdx && i < CIV_ERAS.length; i++) {
    cap += Number(CIV_ERAS[i]?.popCapBonus) || 0;
  }
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId !== PLAYER_FACTION_ID || !b.completed) continue;
    if (b.hp !== undefined && b.hp <= 0) continue;
    const def = BUILDING_BY_ID[b.typeId];
    cap += Number(def?.popCap) || 0;
  }
  const unlocked = Array.isArray(faction?.unlockedTechs) ? faction.unlockedTechs : [];
  for (let i = 0; i < unlocked.length; i++) {
    const tech = TECH_BY_ID[unlocked[i]];
    if (tech?.effects?.popCapBonus) cap += Number(tech.effects.popCapBonus) || 0;
  }
  if (Number.isFinite(faction?.popCap) && faction.popCap > cap) {
    cap = faction.popCap;
  }
  return { pop, popCap: Math.max(10, Math.round(cap)) };
}

/** Count unlocked techs belonging to a specific era id. */
export function countUnlockedInEra(unlockedSet, eraId) {
  let n = 0;
  for (let i = 0; i < CIV_TECHS.length; i++) {
    const t = CIV_TECHS[i];
    if (t.eraId === eraId && unlockedSet.has(t.id)) n++;
  }
  return n;
}

/** Read the diplomatic status and trade pact state between the player and a rival faction. */

export const getBuildingTrainNames = (b) => {
  const ids = [];
  if (Array.isArray(b?.trainsUnits)) {
    for (let ti = 0; ti < b.trainsUnits.length; ti++) {
      if (b.trainsUnits[ti] && !ids.includes(b.trainsUnits[ti])) ids.push(b.trainsUnits[ti]);
    }
  }
  for (let ti = 0; ti < CIV_UNIT_TYPES.length; ti++) {
    const u = CIV_UNIT_TYPES[ti];
    if (u && u.trainBuilding === b?.id && !ids.includes(u.id)) ids.push(u.id);
  }
  return ids.map((uid) => UNIT_BY_ID[uid]?.name || uid);
};

export const isBuildingDefWonder = (b) => Boolean(
  b?.isWonder || b?.category === 'wonder' || String(b?.id || '').startsWith('wonder_'),
);
