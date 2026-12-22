/**
 * Pure Civ+RTS Victory Conditions & Progress Evaluator.
 *
 * Evaluates all 5 Rise of Nations + Singularity victory paths:
 *  - 'singularity': Reach `ai_singularity` era + complete `singularity_core_site` megastructure
 *                   (or research `singularity_core` tech + build the core).
 *  - 'conquest':    Eliminate all rival Civic Centers and rival military units.
 *  - 'territory':   Control >= 65% of claimable/owned land tiles in `state.civTerritory`.
 *  - 'economic':    Accumulate `gold >= 5000` + `civStats.transitDeliveries >= 50`
 *                   (or `science >= 3000` + era >= 6).
 *  - 'wonder':      Accumulate >= 8 Wonder Points (or >= 6 with `wonder_supercollider`).
 *
 * Zero DOM, zero `performance.now`, zero UI/renderer imports, zero circular imports.
 */

import { CIV_UNIT_BY_ID } from '../../../config/civ/civUnits.js';
import { CIV_ERA_BY_ID, getCivEraByIndex } from '../../../config/civ/civRtsEras.js';
import { getFactionWonderBonuses } from '../economy/civWonders.js';
import { ensureWarStats } from '../combat/civWarStats.js';
import { getDiplomacyState, recordCivChronicle } from './civDiplomacy.js';
import { campaignMatch, treasuryEarned } from '../../progression/campaignMatch.js';

export const VICTORY_TYPES = Object.freeze([
  'singularity',
  'conquest',
  'territory',
  'economic',
  'wonder',
]);

const TERRITORY_WIN_SHARE = 0.65;
const TERRITORY_MIN_TILES = 10;
const ECON_GOLD_TARGET = 5000;
const ECON_DELIVERIES_TARGET = 50;
const ECON_SCIENCE_TARGET = 3000;
const ECON_ERA_TARGET = 6;
const SINGULARITY_ERA_INDEX = 7;
const WONDER_POINTS_TARGET = 8;
const WONDER_POINTS_SUPERCOLLIDER_TARGET = 6;
const MAX_FLOATING_EVENTS = 40;
const MAX_CHRONICLE_EVENTS = 120;

/** Gold the economic targets compare with: the campaign player's EARNED treasury, else the stockpile gold. */
function economicGold(state, f) {
  return f.isPlayer && campaignMatch(state) ? treasuryEarned(state) : Number(f.stockpile?.gold) || 0;
}

/**
 * Clamp a numeric percentage into `[0, 100]` integer range.
 * @param {number} n
 * @returns {number}
 */
function clampPct(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Check whether a unit record counts as an alive military unit.
 * @param {object} u
 * @returns {boolean}
 */
function isAliveMilitaryUnit(u) {
  if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) return false;
  if (u.typeId === 'villager') return false;
  const def = CIV_UNIT_BY_ID[u.typeId];
  if (def && def.role === 'civilian') return false;
  return true;
}

/**
 * Check whether a tile is water/unclaimable.
 * @param {object|null|undefined} tile
 * @returns {boolean}
 */
function isWaterTile(tile) {
  if (!tile) return false;
  if (tile.water || tile.isWater || tile.terrain === 'water' || tile.terrain === 'ocean') return true;
  if (Number.isFinite(tile.height) && tile.height <= 0) return true;
  return false;
}

/**
 * Push a floating notification onto `state.civFloatingEvents`.
 * @param {object} state
 * @param {object} event
 */
function pushFloatingEvent(state, event) {
  if (!Array.isArray(state.civFloatingEvents)) state.civFloatingEvents = [];
  state.civFloatingEvents.push({
    ttl: 120,
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...event,
  });
  if (state.civFloatingEvents.length > MAX_FLOATING_EVENTS) {
    state.civFloatingEvents.splice(0, state.civFloatingEvents.length - MAX_FLOATING_EVENTS);
  }
}

/**
 * Append a victory record onto `state.civChronicle`.
 * @param {object} state
 * @param {object} entry
 */
function pushChronicleEvent(state, entry) {
  if (!Array.isArray(state.civChronicle)) state.civChronicle = [];
  state.civChronicle.push({
    tick: Number.isFinite(state.tick) ? state.tick : 0,
    ...entry,
  });
  if (state.civChronicle.length > MAX_CHRONICLE_EVENTS) {
    state.civChronicle.splice(0, state.civChronicle.length - MAX_CHRONICLE_EVENTS);
  }
}

/**
 * Compute per-faction territory tile counts and the denominator of claimable/owned land tiles.
 * @param {object} state
 * @returns {{ countsByFaction: Map<number|string, number>, totalClaimable: number }}
 */
function computeTerritoryStats(state) {
  const countsByFaction = new Map();
  const territory = Array.isArray(state?.civTerritory) ? state.civTerritory : [];
  const tiles = Array.isArray(state?.map?.tiles) ? state.map.tiles : null;

  let ownedTotal = 0;
  let landTotal = 0;

  for (let i = 0; i < territory.length; i++) {
    const owner = territory[i];
    if (tiles && i < tiles.length) {
      if (!isWaterTile(tiles[i])) landTotal++;
    }
    if (owner) {
      ownedTotal++;
      countsByFaction.set(owner, (countsByFaction.get(owner) || 0) + 1);
    }
  }

  const totalClaimable = landTotal > 0 ? landTotal : ownedTotal;
  return { countsByFaction, totalClaimable };
}

/**
 * Build a concise human-readable victory summary string.
 * @param {object} faction
 * @param {'singularity'|'conquest'|'territory'|'economic'|'wonder'} victoryType
 * @returns {string}
 */
function buildVictorySummary(faction, victoryType) {
  const name = faction?.name || `Faction ${faction?.id}`;
  switch (victoryType) {
    case 'singularity':
      return `${name} achieved a Singularity Victory by igniting the Singularity Core!`;
    case 'conquest':
      return `${name} achieved a Conquest Victory by defeating all rival civilizations!`;
    case 'territory':
      return `${name} achieved a Territory Victory by controlling over 65% of the realm!`;
    case 'economic':
      return `${name} achieved an Economic Victory through transit & scientific supremacy!`;
    case 'wonder':
      return `${name} achieved a Wonder Victory through monumental World Wonders!`;
    default:
      return `${name} achieved Victory!`;
  }
}

/**
 * Evaluate all 5 Rise of Nations + Singularity victory conditions across all factions.
 * Sets `state.civVictory = { winnerFactionId, victoryType, tick, summary }` idempotently
 * once any faction satisfies a victory condition, and returns progress percentages for the HUD.
 *
 * @param {object} state
 * @returns {{
 *   singularityPct: number,
 *   conquestPct: number,
 *   territoryPct: number,
 *   economicPct: number,
 *   wonderPct: number,
 *   wonderPoints: number,
 *   wonderTarget: number,
 *   winner: object|null,
 *   byFaction: Record<string, {
 *     singularityPct: number,
 *     conquestPct: number,
 *     territoryPct: number,
 *     economicPct: number,
 *     wonderPct: number,
 *     wonderPoints: number,
 *     wonderTarget: number,
 *   }>
 * }}
 */
export function evaluateCivVictory(state) {
  const empty = {
    singularityPct: 0,
    conquestPct: 0,
    territoryPct: 0,
    economicPct: 0,
    wonderPct: 0,
    wonderPoints: 0,
    wonderTarget: WONDER_POINTS_TARGET,
    winner: state?.civVictory ?? null,
    byFaction: {},
  };

  if (!state || typeof state !== 'object') return empty;
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
  if (factions.length === 0) return empty;

  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  const { countsByFaction, totalClaimable } = computeTerritoryStats(state);
  const transitDeliveries = Number(state?.civStats?.transitDeliveries) || 0;

  // Pre-aggregate building & military counts per faction
  const civicCentersByFaction = new Map();
  const militaryByFaction = new Map();
  const hasSingularityCoreByFaction = new Map();
  const hasAnyCoreSiteByFaction = new Map();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || b.factionId == null || (Number(b.hp) || 0) <= 0) continue;
    if (b.typeId === 'civic_center') {
      civicCentersByFaction.set(b.factionId, (civicCentersByFaction.get(b.factionId) || 0) + 1);
    }
    if (b.typeId === 'singularity_core_site' || b.typeId === 'singularity_core') {
      hasAnyCoreSiteByFaction.set(b.factionId, true);
      if (b.completed) {
        hasSingularityCoreByFaction.set(b.factionId, true);
      }
    }
  }

  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!isAliveMilitaryUnit(u) || u.factionId == null) continue;
    militaryByFaction.set(u.factionId, (militaryByFaction.get(u.factionId) || 0) + 1);
  }

  const byFaction = {};
  let detectedWinner = null;
  // Rival-relative victories (conquest, territory) are only contested when another
  // faction exists. A solo world must never be declared won just because there is
  // no rival to defeat or out-claim.
  const validFactionCount = factions.filter((other) => other && other.id != null).length;
  const hasRivalWorld = validFactionCount > 1;

  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f || f.id == null) continue;

    const eraIndex = Number(f.eraIndex) || 0;
    const isSingularityEra = f.eraId === 'ai_singularity' || eraIndex >= SINGULARITY_ERA_INDEX;
    const unlockedTechs = Array.isArray(f.unlockedTechs) ? f.unlockedTechs : [];
    const hasSingularityTech = unlockedTechs.includes('singularity_core');
    const hasCompletedCore = Boolean(hasSingularityCoreByFaction.get(f.id));
    const hasStartedCore = Boolean(hasAnyCoreSiteByFaction.get(f.id));

    // 1. Singularity Victory
    const singularityWon =
      (isSingularityEra && hasCompletedCore) ||
      (hasSingularityTech && hasCompletedCore);
    const eraPart = Math.min(1, eraIndex / SINGULARITY_ERA_INDEX) * 60;
    const techPart = hasSingularityTech ? 20 : 0;
    const corePart = hasCompletedCore ? 20 : hasStartedCore ? 10 : 0;
    const singularityPct = singularityWon ? 100 : clampPct(eraPart + techPart + corePart);

    // 2. Conquest Victory (requires at least 1 rival faction)
    let rivalCount = 0;
    let defeatedRivals = 0;
    for (let j = 0; j < factions.length; j++) {
      const other = factions[j];
      if (!other || other.id == null || other.id === f.id) continue;
      const diplo = getDiplomacyState(state, f.id, other.id);
      if (diplo === 'alliance' || diplo === 'allied') continue;
      rivalCount++;
      const otherCC = civicCentersByFaction.get(other.id) || 0;
      const otherMil = militaryByFaction.get(other.id) || 0;
      if (otherCC === 0 && otherMil === 0) defeatedRivals++;
    }
    const conquestWon = hasRivalWorld && rivalCount > 0 && defeatedRivals === rivalCount;
    const conquestPct = rivalCount > 0 ? clampPct((defeatedRivals / rivalCount) * 100) : 0;

    // 3. Territory Victory (>= 65% of claimable/owned land tiles; requires a rival world)
    const ownedTiles = countsByFaction.get(f.id) || 0;
    const share = totalClaimable > 0 ? ownedTiles / totalClaimable : 0;
    const territoryWon = hasRivalWorld && ownedTiles >= TERRITORY_MIN_TILES && share >= TERRITORY_WIN_SHARE;
    const territoryPct = !hasRivalWorld ? 0 : territoryWon ? 100 : clampPct((share / TERRITORY_WIN_SHARE) * 100);

    // 4. Economic Victory (gold >= 5000 & transitDeliveries >= 50, OR science >= 3000 & era >= 6)
    const gold = economicGold(state, f);
    const science = Number(f.stockpile?.science) || 0;
    const factionDeliveries = f.isPlayer
      ? transitDeliveries
      : Number(f.transitDeliveries) || 0;

    const tradePathWon = gold >= ECON_GOLD_TARGET && factionDeliveries >= ECON_DELIVERIES_TARGET;
    const sciencePathWon = science >= ECON_SCIENCE_TARGET && eraIndex >= ECON_ERA_TARGET;
    const economicWon = tradePathWon || sciencePathWon;

    const tradePathPct =
      Math.min(1, gold / ECON_GOLD_TARGET) * 50 +
      Math.min(1, factionDeliveries / ECON_DELIVERIES_TARGET) * 50;
    const sciencePathPct =
      Math.min(1, science / ECON_SCIENCE_TARGET) * 60 +
      Math.min(1, eraIndex / ECON_ERA_TARGET) * 40;
    const economicPct = economicWon ? 100 : clampPct(Math.max(tradePathPct, sciencePathPct));

    // 5. Wonder Victory (>= 8 Wonder Points, or >= 6 with Supercollider)
    const wonderBonuses = getFactionWonderBonuses(state, f.id);
    const wonderPoints = wonderBonuses.wonderPoints;
    const hasSupercollider = wonderBonuses.wonders.includes('wonder_supercollider');
    const effectiveWonderThreshold = hasSupercollider
      ? WONDER_POINTS_SUPERCOLLIDER_TARGET
      : WONDER_POINTS_TARGET;
    const wonderWon = wonderPoints >= effectiveWonderThreshold;
    const wonderPct = wonderWon
      ? 100
      : clampPct((wonderPoints / effectiveWonderThreshold) * 100);

    byFaction[String(f.id)] = {
      singularityPct,
      conquestPct,
      territoryPct,
      economicPct,
      wonderPct,
      wonderPoints,
      wonderTarget: effectiveWonderThreshold,
    };

    if (!state.civVictory && !detectedWinner) {
      let victoryType = null;
      if (singularityWon) victoryType = 'singularity';
      else if (conquestWon) victoryType = 'conquest';
      else if (territoryWon) victoryType = 'territory';
      else if (economicWon) victoryType = 'economic';
      else if (wonderWon) victoryType = 'wonder';

      if (victoryType) {
        detectedWinner = {
          winnerFactionId: f.id,
          victoryType,
          tick: Number.isFinite(state.tick) ? state.tick : 0,
          summary: buildVictorySummary(f, victoryType),
        };
      }
    }
  }

  // Record winner idempotently once achieved
  if (!state.civVictory && detectedWinner) {
    state.civVictory = detectedWinner;
    const winnerFaction = factions.find((f) => f && f.id === detectedWinner.winnerFactionId);
    pushFloatingEvent(state, {
      type: 'victory',
      x: Number.isFinite(winnerFaction?.capitalX) ? winnerFaction.capitalX : 0,
      y: Number.isFinite(winnerFaction?.capitalY) ? winnerFaction.capitalY : 0,
      text: `VICTORY: ${detectedWinner.victoryType.toUpperCase()}!`,
      color: '#fde047',
    });
    pushChronicleEvent(state, {
      type: 'civ_victory',
      winnerFactionId: detectedWinner.winnerFactionId,
      victoryType: detectedWinner.victoryType,
      text: detectedWinner.summary,
    });
    recordCivChronicle(
      state,
      'victory',
      detectedWinner.summary,
      detectedWinner.winnerFactionId,
    );
  }

  const primaryFaction = factions.find((f) => f && f.isPlayer) || factions[0];
  const primaryProgress = (primaryFaction && byFaction[String(primaryFaction.id)]) || {
    singularityPct: 0,
    conquestPct: 0,
    territoryPct: 0,
    economicPct: 0,
    wonderPct: 0,
    wonderPoints: 0,
    wonderTarget: WONDER_POINTS_TARGET,
  };

  return {
    singularityPct: primaryProgress.singularityPct,
    conquestPct: primaryProgress.conquestPct,
    territoryPct: primaryProgress.territoryPct,
    economicPct: primaryProgress.economicPct,
    wonderPct: primaryProgress.wonderPct,
    wonderPoints: primaryProgress.wonderPoints,
    wonderTarget: primaryProgress.wonderTarget ?? WONDER_POINTS_TARGET,
    winner: state.civVictory ?? null,
    byFaction,
  };
}


/**
 * Determine whether a unit belongs to the naval/sea domain.
 * @param {object} u
 * @returns {boolean}
 */
function isNavalUnit(u) {
  if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) return false;
  const def = CIV_UNIT_BY_ID[u.typeId];
  if (def && def.domain === 'sea') return true;
  return (
    u.typeId === 'transport_ship' ||
    u.typeId === 'war_galley' ||
    u.typeId === 'frigate' ||
    u.typeId === 'ironclad' ||
    u.typeId === 'battleship' ||
    u.typeId === 'gunboat'
  );
}

/**
 * Return structured scenario & victory objectives tailored to `state.civRts.activePreset`
 * (`continental_divide`, `archipelago_straits`, `highland_crossroads`, `mass_war_arena`,
 * or standard Civ-RTS) plus general Rise of Nations + Singularity victory paths.
 *
 * @param {object} state
 * @param {number|string} [factionId]
 * @returns {Array<{ id: string, label: string, done: boolean, progressText: string }>}
 */
export function getCivScenarioObjectives(state, factionId) {
  if (!state || typeof state !== 'object') return [];
  const factions = Array.isArray(state.civFactions) ? state.civFactions : [];
  if (factions.length === 0) return [];

  const targetFaction =
    (factionId != null ? factions.find((f) => f && f.id === factionId) : null) ||
    factions.find((f) => f && f.isPlayer) ||
    factions[0];
  if (!targetFaction) return [];

  const fid = targetFaction.id;
  const preset = state?.civRts?.activePreset || state?.civRts?.activeSkirmishPreset || 'standard';
  const buildings = Array.isArray(state.civBuildings) ? state.civBuildings : [];
  const units = Array.isArray(state.civUnits) ? state.civUnits : [];
  const warStats = ensureWarStats(state);
  const fStats = warStats.byFaction[String(fid)] || {};
  const { countsByFaction, totalClaimable } = computeTerritoryStats(state);

  let ownBuildings = 0;
  let ownShipyards = 0;
  let hasCompletedCore = false;
  const enemyCCByFaction = new Map();
  const enemyMilByFaction = new Map();

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!b || (Number(b.hp) || 0) <= 0) continue;
    if (b.factionId === fid) {
      ownBuildings++;
      if (b.typeId === 'shipyard' && b.completed) ownShipyards++;
      if ((b.typeId === 'singularity_core_site' || b.typeId === 'singularity_core') && b.completed) {
        hasCompletedCore = true;
      }
    } else if (b.factionId != null && b.typeId === 'civic_center') {
      enemyCCByFaction.set(b.factionId, (enemyCCByFaction.get(b.factionId) || 0) + 1);
    }
  }

  let ownNavalUnits = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0) continue;
    if (u.factionId === fid) {
      if (isNavalUnit(u)) ownNavalUnits++;
    } else if (u.factionId != null && isAliveMilitaryUnit(u)) {
      enemyMilByFaction.set(u.factionId, (enemyMilByFaction.get(u.factionId) || 0) + 1);
    }
  }

  let rivalCount = 0;
  let defeatedRivals = 0;
  let enemyCCRemaining = 0;
  let enemyMilRemaining = 0;
  for (let i = 0; i < factions.length; i++) {
    const other = factions[i];
    if (!other || other.id == null || other.id === fid) continue;
    const diplo = getDiplomacyState(state, fid, other.id);
    if (diplo === 'alliance' || diplo === 'allied') continue;
    rivalCount++;
    const cc = enemyCCByFaction.get(other.id) || 0;
    const mil = enemyMilByFaction.get(other.id) || 0;
    enemyCCRemaining += cc;
    enemyMilRemaining += mil;
    if (cc === 0 && mil === 0) defeatedRivals++;
  }

  const ownedTiles = countsByFaction.get(fid) || 0;
  const territoryShare = totalClaimable > 0 ? ownedTiles / totalClaimable : 0;
  const territoryPctNum = Math.round(territoryShare * 100);
  const splineSegs = Array.isArray(state.splineNet?.segments) ? state.splineNet.segments.length : 0;
  const kills = Number(fStats.kills) || 0;
  const gold = economicGold(state, targetFaction);
  const eraIndex = Number(targetFaction.eraIndex) || 0;
  const isSingularityEra = targetFaction.eraId === 'ai_singularity' || eraIndex >= SINGULARITY_ERA_INDEX;
  const hasSingularityTech =
    Array.isArray(targetFaction.unlockedTechs) &&
    targetFaction.unlockedTechs.includes('singularity_core');

  const wonderBonuses = getFactionWonderBonuses(state, fid);
  const wonderPoints = wonderBonuses.wonderPoints;
  const wonderThreshold = wonderBonuses.wonders.includes('wonder_supercollider')
    ? WONDER_POINTS_SUPERCOLLIDER_TARGET
    : WONDER_POINTS_TARGET;

  const objectives = [];

  if (preset === 'continental_divide') {
    objectives.push({
      id: 'preset_naval_crossing',
      label: 'Build a Shipyard & Naval Fleet to cross the channel',
      done: ownShipyards >= 1 && ownNavalUnits >= 1,
      progressText: `${ownShipyards} shipyard, ${ownNavalUnits} ships`,
    });
    objectives.push({
      id: 'preset_divide_conquest',
      label: 'Capture or destroy enemy Civic Centers across the divide',
      done: rivalCount > 0 && enemyCCRemaining === 0,
      progressText: `${enemyCCRemaining} enemy CC left`,
    });
  } else if (preset === 'archipelago_straits') {
    objectives.push({
      id: 'preset_straits_armada',
      label: 'Command a naval fleet (3+ ships) across the straits',
      done: ownNavalUnits >= 3,
      progressText: `${Math.min(ownNavalUnits, 3)}/3 ships`,
    });
    objectives.push({
      id: 'preset_island_conquest',
      label: 'Capture or neutralize all rival island Civic Centers',
      done: rivalCount > 0 && enemyCCRemaining === 0,
      progressText: `${enemyCCRemaining} enemy CC left`,
    });
  } else if (preset === 'highland_crossroads') {
    objectives.push({
      id: 'preset_highland_roads',
      label: 'Expand highland Spline Road/Rail network (4+ links)',
      done: splineSegs >= 4,
      progressText: `${Math.min(splineSegs, 4)}/4 links`,
    });
    objectives.push({
      id: 'preset_highland_territory',
      label: 'Claim >= 65% of highland territory',
      done: rivalCount > 0 && ownedTiles >= TERRITORY_MIN_TILES && territoryShare >= TERRITORY_WIN_SHARE,
      progressText: `${territoryPctNum}%/65%`,
    });
  } else if (preset === 'mass_war_arena') {
    objectives.push({
      id: 'preset_mass_war_kills',
      label: 'Win the 500v500 combined-arms clash (50+ kills)',
      done: kills >= 50,
      progressText: `${Math.min(kills, 50)}/50 kills`,
    });
    objectives.push({
      id: 'preset_mass_war_sweep',
      label: 'Eliminate all rival Civic Centers & field armies',
      done: rivalCount > 0 && enemyCCRemaining === 0 && enemyMilRemaining === 0,
      progressText: `${enemyCCRemaining} CC, ${enemyMilRemaining} units left`,
    });
  } else {
    objectives.push({
      id: 'preset_standard_foundation',
      label: 'Grow treasury & settlement (500+ Gold, 2+ buildings)',
      done: gold >= 500 && ownBuildings >= 2,
      progressText: `${Math.round(gold)}/500g, ${ownBuildings} bldgs`,
    });
  }

  // General Rise of Nations + Singularity Victory paths
  objectives.push({
    id: 'victory_wonder',
    label: `Wonder Victory: Reach ${wonderThreshold} Wonder Points`,
    done: wonderPoints >= wonderThreshold,
    progressText: `${wonderPoints}/${wonderThreshold} pts`,
  });

  objectives.push({
    id: 'victory_singularity',
    label: 'Singularity Victory: Reach AI & Singularity Era & build Core',
    done: hasCompletedCore && (isSingularityEra || hasSingularityTech),
    progressText: `Era ${eraIndex}/${SINGULARITY_ERA_INDEX}${hasCompletedCore ? ' (Core Ready)' : ''}`,
  });

  objectives.push({
    id: 'victory_conquest',
    label: 'Conquest Victory: Defeat all enemy Civic Centers & armies',
    done: rivalCount > 0 && defeatedRivals === rivalCount,
    progressText: rivalCount > 0 ? `${defeatedRivals}/${rivalCount} rivals` : '0 rivals',
  });

  return objectives;
}

/**
 * Return a complete victory & replay summary combining `civWarStats` (kills, deaths,
 * damage, heals, interceptions, captures), Wonder Points, and current era/population
 * for every faction.
 *
 * @param {object} state
 * @returns {{
 *   over: boolean,
 *   winnerId: number|string|null,
 *   winnerName: string|null,
 *   victoryType: string|null,
 *   durationTicks: number,
 *   factions: Array<{
 *     factionId: number|string,
 *     name: string,
 *     isPlayer: boolean,
 *     color: string,
 *     eraIndex: number,
 *     eraName: string,
 *     population: number,
 *     wonderPoints: number,
 *     kills: number,
 *     deaths: number,
 *     damage: number,
 *     heals: number,
 *     interceptions: number,
 *     captures: number,
 *   }>
 * }}
 */
export function getCivVictorySummary(state) {
  const victory = state?.civVictory || null;
  const factions = Array.isArray(state?.civFactions) ? state.civFactions : [];
  const units = Array.isArray(state?.civUnits) ? state.civUnits : [];
  const warStats = ensureWarStats(state);

  const popByFaction = new Map();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u || u.action === 'dead' || (Number(u.hp) || 0) <= 0 || u.factionId == null) continue;
    popByFaction.set(u.factionId, (popByFaction.get(u.factionId) || 0) + 1);
  }

  let totalInterceptedMissiles = 0;
  const missiles = Array.isArray(state?.civRts?.missiles) ? state.civRts.missiles : [];
  for (let i = 0; i < missiles.length; i++) {
    if (missiles[i]?.intercepted) totalInterceptedMissiles++;
  }

  const factionRows = [];
  let winnerName = null;

  for (let i = 0; i < factions.length; i++) {
    const f = factions[i];
    if (!f || f.id == null) continue;

    if (victory && victory.winnerFactionId === f.id) {
      winnerName = f.name || `Faction ${f.id}`;
    }

    const eraIndex = Number(f.eraIndex) || 0;
    const eraDef =
      (typeof f.eraId === 'string' ? CIV_ERA_BY_ID[f.eraId] : null) ||
      getCivEraByIndex(eraIndex);
    const s = warStats.byFaction[String(f.id)] || {};
    const wonderBonuses = getFactionWonderBonuses(state, f.id);
    const interceptions = Number(s.interceptions) || (f.isPlayer ? totalInterceptedMissiles : 0);

    factionRows.push({
      factionId: f.id,
      name: f.name || `Faction ${f.id}`,
      isPlayer: Boolean(f.isPlayer),
      color: f.color || '#3b82f6',
      eraIndex,
      eraName: eraDef?.name || f.eraId || `Era ${eraIndex}`,
      population: popByFaction.get(f.id) || 0,
      wonderPoints: wonderBonuses.wonderPoints,
      kills: Number(s.kills) || 0,
      deaths: Number(s.deaths) || 0,
      damage: Math.round(Number(s.damageDealt) || 0),
      heals: Math.round((Number(s.healingDone) || 0) * 10) / 10,
      interceptions,
      captures: Number(s.buildingsCaptured) || 0,
    });
  }

  if (victory && !winnerName && victory.winnerFactionId != null) {
    winnerName = `Faction ${victory.winnerFactionId}`;
  }

  return {
    over: Boolean(victory),
    winnerId: victory?.winnerFactionId ?? null,
    winnerName,
    victoryType: victory?.victoryType ?? null,
    durationTicks: Number.isFinite(victory?.tick)
      ? victory.tick
      : Number.isFinite(state?.tick)
        ? state.tick
        : 0,
    factions: factionRows,
  };
}
